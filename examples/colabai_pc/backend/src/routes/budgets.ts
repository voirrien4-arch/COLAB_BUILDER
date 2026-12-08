import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, getUserId } from "../middleware/auth.js";
import { findOwnedProject } from "../lib/project-access.js";
import { usingDevMemory, storageMeta } from "../db/storage.js";
import { memoryList, memoryGet, memoryInsert, memoryUpdate } from "../db/dev-memory-store.js";
import { supabaseAdmin } from "../db/supabase.js";
import { recordAuditEvent } from "../lib/audit.js";

// ColabAI — budgets de projet (module D, additif Round 2).
// Lecture/écriture du plafond mensuel et des seuils d'alerte ; aucune écriture
// de crédit réelle ici (l'autorité de débit reste exclusivement les RPC
// reserve/commit/release_credits). Estimation de coût côté `/credits/estimate`.

const FREE_MONTHLY_LIMIT = 500;
const DEFAULT_WARN = 80; // % du plafond avant alerte
const DEFAULT_CRITICAL = 95;

const putBudgetSchema = z.object({
  monthly_limit: z.coerce.number().int().min(1).max(100_000),
  warn_threshold: z.coerce.number().int().min(1).max(99).optional(),
  critical_threshold: z.coerce.number().int().min(2).max(100).optional(),
});

interface BudgetView {
  project_id: string;
  monthly_limit: number;
  used: number;
  reserved: number;
  warn_threshold: number;
  critical_threshold: number;
  status: "ok" | "near_limit" | "over_limit";
}

function defaultBudget(projectId: string): BudgetView {
  return {
    project_id: projectId,
    monthly_limit: FREE_MONTHLY_LIMIT,
    used: 0,
    reserved: 0,
    warn_threshold: DEFAULT_WARN,
    critical_threshold: DEFAULT_CRITICAL,
    status: "ok",
  };
}

export async function budgetRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.get<{ Params: { projectId: string } }>("/:projectId", async (request, reply) => {
    const userId = getUserId(request);
    const { projectId } = request.params;
    if (!z.string().uuid().safeParse(projectId).success) {
      return reply.code(400).send({ error: "invalid_id", message: "projectId doit être un UUID" });
    }
    try {
      const project = await findOwnedProject(projectId, userId);
      if (!project) return reply.code(404).send({ error: "not_found" });
    } catch {
      return reply.code(503).send({ error: "dependency_unavailable", detail: "projects_unavailable" });
    }
    if (usingDevMemory()) {
      const row = memoryGet("project_budgets", projectId);
      const view: BudgetView = row
        ? {
            ...defaultBudget(projectId),
            monthly_limit: (row.monthly_limit as number) ?? FREE_MONTHLY_LIMIT,
            warn_threshold: (row.warn_threshold as number) ?? DEFAULT_WARN,
            critical_threshold: (row.critical_threshold as number) ?? DEFAULT_CRITICAL,
          }
        : defaultBudget(projectId);
      return { budget: view, storage: "dev-memory", ...storageMeta() };
    }
    const { data: budgetRow } = await supabaseAdmin
      .from("project_budgets")
      .select("*")
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .maybeSingle();
    const { data: creditRow } = await supabaseAdmin
      .from("credits")
      .select("balance, reserved")
      .eq("user_id", userId)
      .maybeSingle();
    const budget = budgetRow as Record<string, unknown> | null;
    const credits = creditRow as Record<string, unknown> | null;
    const view: BudgetView = {
      project_id: projectId,
      monthly_limit: (budget?.monthly_limit as number) ?? FREE_MONTHLY_LIMIT,
      used: Math.max(0, FREE_MONTHLY_LIMIT - ((credits?.balance as number) ?? FREE_MONTHLY_LIMIT)),
      reserved: (credits?.reserved as number) ?? 0,
      warn_threshold: (budget?.warn_threshold as number) ?? DEFAULT_WARN,
      critical_threshold: (budget?.critical_threshold as number) ?? DEFAULT_CRITICAL,
      status: "ok",
    };
    const ratio = view.monthly_limit > 0 ? view.used / view.monthly_limit : 0;
    view.status = ratio >= view.critical_threshold / 100 ? "over_limit" : ratio >= view.warn_threshold / 100 ? "near_limit" : "ok";
    return { budget: view, storage: "supabase" };
  });

  app.put<{ Params: { projectId: string } }>("/:projectId", async (request, reply) => {
    const userId = getUserId(request);
    const { projectId } = request.params;
    const parsed = putBudgetSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }
    try {
      const project = await findOwnedProject(projectId, userId);
      if (!project) return reply.code(404).send({ error: "not_found" });
    } catch {
      return reply.code(503).send({ error: "dependency_unavailable", detail: "projects_unavailable" });
    }
    const payload = {
      monthly_limit: parsed.data.monthly_limit,
      warn_threshold: parsed.data.warn_threshold ?? DEFAULT_WARN,
      critical_threshold: parsed.data.critical_threshold ?? DEFAULT_CRITICAL,
    };
    if (usingDevMemory()) {
      const existing = memoryList("project_budgets", (r) => r.project_id === projectId)[0];
      const row = existing
        ? memoryUpdate("project_budgets", existing.id as string, { ...payload, user_id: userId })
        : memoryInsert("project_budgets", { project_id: projectId, user_id: userId, ...payload });
      await recordAuditEvent({
        actorUserId: userId,
        action: "budget.updated",
        resourceType: "project_budget",
        projectId,
        metadata: { storage: "dev-memory", monthly_limit: payload.monthly_limit },
      });
      return reply.code(200).send({ budget: row, storage: "dev-memory", ...storageMeta() });
    }
    const { data, error } = await supabaseAdmin
      .from("project_budgets")
      .upsert({ project_id: projectId, user_id: userId, ...payload, updated_at: new Date().toISOString() })
      .select("*")
      .single();
    if (error) return reply.code(503).send({ error: "dependency_unavailable", detail: "budget_write_failed" });
    await recordAuditEvent({
      actorUserId: userId,
      action: "budget.updated",
      resourceType: "project_budget",
      projectId,
      metadata: { monthly_limit: payload.monthly_limit },
    });
    return reply.code(200).send({ budget: data, storage: "supabase" });
  });
}
