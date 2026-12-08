import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { supabaseAdmin } from "../db/supabase.js";
import { requireAuth, getUserId } from "../middleware/auth.js";
import { estimateTaskCost } from "../orchestrator/cost.js";
import { startGenerationChain } from "../orchestrator/chain.js";
import { checkIdempotency, recordIdempotencyResult } from "../middleware/idempotency.js";
import { getAgentDefinition } from "../core/agent-registry.js";
import { validateUuidParam } from "../lib/validate.js";
import { usingDevMemory, sendDependencyUnavailable, storageMeta } from "../db/storage.js";
import { recordAuditEvent } from "../lib/audit.js";

// ColabAI — routes /api/v1/tasks
// Flux d'une création de tâche :
//   1. vérifier que le projet appartient bien à l'utilisateur
//   2. estimer le coût en crédits (règles serveur, jamais envoyées par le client)
//   3. réserver les crédits de façon atomique (reserve_credits)
//   4. insérer la tâche en 'pending'
//   5. retourner task_id immédiatement — le worker s'occupe du reste en tâche de fond
// Si l'étape 3 échoue (solde insuffisant), on ne crée jamais la tâche.
//
// agent_id (optionnel) bascule la tâche vers le nouveau système
// AgentRegistry/runGenericAgent (voir jobs/task-executor.ts) ; absent, la
// tâche reste sur l'ancien chemin (agents/index.ts, 5 rôles fixes).

const createTaskSchema = z.object({
  project_id: z.string().uuid(),
  agent_role: z.enum(["architect", "developer", "research", "testing", "apk_builder"]),
  agent_id: z.string().min(1).max(80).optional(),
  type: z.string().min(1).max(60),
  input: z.record(z.unknown()).default({}),
  priority: z.union([z.literal(0), z.literal(1), z.literal(2)]).default(0),
  parent_task_id: z.string().uuid().optional(),
});

export async function tasksRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  // POST /api/v1/tasks — crée et enfile une tâche
  app.post("/", async (request, reply) => {
    const userId = getUserId(request);

    const idem = await checkIdempotency(request, reply, "/tasks");
    if (idem.shortCircuit) return;

    const parsed = createTaskSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }
    const body = parsed.data;

    // 1. Le projet appartient-il bien à cet utilisateur ?
    const { data: project, error: projectError } = await supabaseAdmin
      .from("projects")
      .select("id")
      .eq("id", body.project_id)
      .eq("user_id", userId)
      .maybeSingle();

    if (projectError) {
      request.log.error({ error: projectError }, "failed to verify project ownership");
      return reply.code(500).send({ error: "internal_error" });
    }
    if (!project) {
      return reply.code(404).send({ error: "project_not_found" });
    }

    // Si agent_id est fourni, valider qu'il existe vraiment dans le
    // registre AVANT de réserver des crédits — sinon on réserverait pour
    // rien sur une tâche qui échouerait immédiatement au worker.
    if (body.agent_id) {
      try {
        getAgentDefinition(body.agent_id);
      } catch {
        return reply.code(400).send({ error: "unknown_agent_id", agent_id: body.agent_id });
      }
    }

    // 2. Coût déterminé côté serveur uniquement (jamais par le client)
    const cost = estimateTaskCost(body.agent_role, body.type);

    // 3. Réservation atomique — échoue proprement si solde insuffisant.
    // Note : la tâche n'existe pas encore à ce stade (on ne connaît pas son
    // id), donc p_task_id n'est pas transmis — la fonction SQL le traite
    // comme optionnel (voir schéma : `p_task_id uuid default null`).
    const { data: reserved, error: reserveError } = await supabaseAdmin.rpc("reserve_credits", {
      p_user_id: userId,
      p_amount: cost,
    });

    if (reserveError) {
      request.log.error({ error: reserveError }, "failed to reserve credits");
      return reply.code(500).send({ error: "internal_error" });
    }
    if (!reserved) {
      return reply.code(402).send({ error: "insufficient_credits", required: cost });
    }

    // 4. Création de la tâche
    const { data: task, error: taskError } = await supabaseAdmin
      .from("agent_tasks")
      .insert({
        project_id: body.project_id,
        user_id: userId,
        parent_task_id: body.parent_task_id ?? null,
        agent_role: body.agent_role,
        agent_id: body.agent_id ?? null,
        type: body.type,
        input: body.input,
        priority: body.priority,
        credits_cost: cost,
        status: "pending",
      })
      .select("*")
      .single();

    if (taskError || !task) {
      request.log.error({ error: taskError }, "failed to create task — releasing reserved credits");
      // La réservation a réussi mais l'insertion a échoué : on libère pour
      // ne jamais laisser un utilisateur avec des crédits bloqués à tort.
      await supabaseAdmin.rpc("release_credits", { p_user_id: userId, p_amount: cost });
      if (idem.key) await recordIdempotencyResult(idem.key, "failed", { error: "internal_error" });
      return reply.code(500).send({ error: "internal_error" });
    }

    const responseBody = { task };
    if (idem.key) await recordIdempotencyResult(idem.key, "completed", responseBody);

    return reply.code(201).send(responseBody);
  });

  // POST /api/v1/tasks/generate — démarre une chaîne complète (architect →
  // developer → testing, avec corrections automatiques) à partir d'une
  // description en langage naturel. C'est le point d'entrée principal du
  // flux "décris ton idée" du cahier des charges (point 1).
  app.post(
    "/generate",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
    const userId = getUserId(request);

    const idem = await checkIdempotency(request, reply, "/tasks/generate");
    if (idem.shortCircuit) return;

    const schema = z.object({
      project_id: z.string().uuid(),
      prompt: z.string().min(1).max(5000),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }

    const { data: project, error: projectError } = await supabaseAdmin
      .from("projects")
      .select("id")
      .eq("id", parsed.data.project_id)
      .eq("user_id", userId)
      .maybeSingle();

    if (projectError) {
      request.log.error({ error: projectError }, "failed to verify project ownership");
      return reply.code(500).send({ error: "internal_error" });
    }
    if (!project) {
      return reply.code(404).send({ error: "project_not_found" });
    }

    const result = await startGenerationChain({
      projectId: parsed.data.project_id,
      userId,
      userPrompt: parsed.data.prompt,
    });

    if ("error" in result) {
      const statusByError: Record<string, number> = {
        insufficient_credits: 402,
        generation_already_running: 409,
      };
      const statusCode = statusByError[result.error] ?? 500;
      if (idem.key) await recordIdempotencyResult(idem.key, "failed", { error: result.error });
      return reply.code(statusCode).send({ error: result.error });
    }

    await supabaseAdmin.from("projects").update({ status: "planning" }).eq("id", parsed.data.project_id);

    const responseBody = { task_id: result.taskId };
    if (idem.key) await recordIdempotencyResult(idem.key, "completed", responseBody);

    return reply.code(201).send(responseBody);
  });

  // GET /api/v1/tasks/center — agrégat du centre des tâches (module I, additif).
  app.get("/center", async (request, reply) => {
    const userId = getUserId(request);
    if (usingDevMemory()) {
      // La file vit en Postgres ; en repli local on expose un agrégat zéro
      // explicite et le mode de stockage, jamais de fausses tâches.
      return {
        counts: { pending: 0, running: 0, completed: 0, failed: 0, cancelled: 0 },
        totals: { reserved_credits: 0 },
        queue: "dev-memory",
        ...storageMeta(),
      };
    }
    const { data, error } = await supabaseAdmin
      .from("agent_tasks")
      .select("status, credits_cost")
      .eq("user_id", userId)
      .limit(1000);
    if (error) return sendDependencyUnavailable(reply, "task_queue_unavailable");
    const counts = { pending: 0, running: 0, completed: 0, failed: 0, cancelled: 0 };
    let reservedCredits = 0;
    for (const t of data ?? []) {
      if (t.status in counts) counts[t.status as keyof typeof counts] += 1;
      if (t.status === "pending" || t.status === "running") reservedCredits += t.credits_cost ?? 0;
    }
    return { counts, totals: { reserved_credits: reservedCredits }, queue: "postgres", storage: "supabase" };
  });

  // GET /api/v1/tasks/:id/events — journal de cycle de vie dérivé de la tâche
  // (module I). Le worker alimentera ensuite une table dédiée ; en l'état, les
  // horodatages officiels de la file sont exposés honnêtement.
  app.get<{ Params: { id: string } }>("/:id/events", async (request, reply) => {
    const userId = getUserId(request);
    const id = validateUuidParam(request, reply, "id");
    if (!id) return;
    if (usingDevMemory()) {
      return sendDependencyUnavailable(reply, "task_queue_persistent_store_required", {
        hint: "Le cycle de vie des tâches est stocké en Postgres ; le repli mémoire ne contient aucune tâche.",
      });
    }
    const { data, error } = await supabaseAdmin
      .from("agent_tasks")
      .select("*")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) return sendDependencyUnavailable(reply, "task_read_failed");
    if (!data) return reply.code(404).send({ error: "not_found" });
    const events: Array<{ at: string | null; type: string; detail: string }> = [
      { at: data.created_at, type: "created", detail: `Tâche ${data.type} (${data.agent_role}) en file` },
    ];
    if (data.started_at) events.push({ at: data.started_at, type: "started", detail: "Worker a claimé la tâche" });
    if (data.status === "running") events.push({ at: null, type: "running", detail: `Progression ${data.progress}%` });
    if (data.completed_at) {
      events.push({ at: data.completed_at, type: data.status, detail: data.error ?? "Tâche terminée" });
    }
    return { task_id: data.id, status: data.status, events, storage: "supabase" };
  });

  // GET /api/v1/tasks/:id — statut/polling
  app.get<{ Params: { id: string } }>("/:id", async (request, reply) => {
    const userId = getUserId(request);
    const id = validateUuidParam(request, reply, "id");
    if (!id) return;

    const { data, error } = await supabaseAdmin
      .from("agent_tasks")
      .select("*")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      request.log.error({ error }, "failed to fetch task");
      return reply.code(500).send({ error: "internal_error" });
    }
    if (!data) {
      return reply.code(404).send({ error: "not_found" });
    }

    return { task: data };
  });

  // POST /api/v1/tasks/:id/cancel — annule une tâche encore en attente.
  // Une tâche déjà 'running' ne peut PAS être annulée proprement ici :
  // Node n'offre pas d'annulation d'un travail en cours (voir note dans
  // jobs/task-executor.ts) — la vraie annulation viendra de la sandbox.
  // L'UPDATE conditionnel garantit qu'une tâche claim entre la lecture et
  // l'écriture n'est jamais annulée par erreur (zéro ligne → 409).
  app.post<{ Params: { id: string } }>("/:id/cancel", async (request, reply) => {
    const userId = getUserId(request);
    const id = validateUuidParam(request, reply, "id");
    if (!id) return;

    const { data, error } = await supabaseAdmin
      .from("agent_tasks")
      .update({ status: "cancelled", completed_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", userId)
      .eq("status", "pending")
      .select("id, status, credits_cost, project_id")
      .maybeSingle();

    if (error) {
      request.log.error({ error }, "failed to cancel task");
      return reply.code(500).send({ error: "internal_error" });
    }
    if (!data) {
      // Soit la tâche n'existe pas/n'est pas à l'utilisateur, soit elle
      // n'est plus en attente — on distingue pour un message honnête.
      const { data: existing } = await supabaseAdmin
        .from("agent_tasks")
        .select("status")
        .eq("id", id)
        .eq("user_id", userId)
        .maybeSingle();
      if (!existing) {
        return reply.code(404).send({ error: "not_found" });
      }
      return reply.code(409).send({ error: "task_not_cancellable", status: existing.status });
    }

    // Les crédits réservés d'une tâche annulée AVANT exécution sont libérés
    // — l'utilisateur ne paie jamais un travail qui n'a pas commencé.
    let creditsReleased = false;
    if (data.credits_cost > 0) {
      const release = await supabaseAdmin.rpc("release_credits", {
        p_user_id: userId,
        p_amount: data.credits_cost,
      });
      creditsReleased = !release.error;
    }
    // Journal d'audit additif (module R) — best-effort, jamais bloquant.
    await recordAuditEvent({
      actorUserId: userId,
      action: "task.cancel",
      resourceType: "agent_task",
      resourceId: data.id,
      projectId: data.project_id ?? null,
      metadata: { credits_cost: data.credits_cost, credits_released: creditsReleased },
    }).catch(() => undefined);

    return { task_id: data.id, status: data.status, credits_released: creditsReleased };
  });

  // GET /api/v1/tasks?project_id=... — liste des tâches d'un projet
  app.get<{ Querystring: { project_id?: string } }>("/", async (request, reply) => {
    const userId = getUserId(request);
    const { project_id } = request.query;

    let query = supabaseAdmin.from("agent_tasks").select("*").eq("user_id", userId);
    if (project_id) {
      query = query.eq("project_id", project_id);
    }

    const { data, error } = await query.order("created_at", { ascending: false }).limit(100);

    if (error) {
      request.log.error({ error }, "failed to list tasks");
      return reply.code(500).send({ error: "internal_error" });
    }

    return { tasks: data };
  });
}
