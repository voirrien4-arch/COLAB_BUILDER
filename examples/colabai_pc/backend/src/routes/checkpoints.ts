import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, getUserId } from "../middleware/auth.js";
import { findOwnedProject } from "../lib/project-access.js";
import { usingDevMemory, sendDependencyUnavailable, storageMeta } from "../db/storage.js";
import { memoryInsert, memoryList, memoryGet, memoryUpdate } from "../db/dev-memory-store.js";
import { supabaseAdmin } from "../db/supabase.js";
import { recordAuditEvent } from "../lib/audit.js";

// ColabAI — checkpoints de projet (module C, additif Round 2).
// Un checkpoint fige la version courante + un manifeste de fichiers à un
// instant T. Restauration exige une confirmation explicite (confirm=true) :
// sans elle, 422 et aucune mutation. Persistance réelle dans
// `project_checkpoints` ; repli anneau mémoire en DEV_STORAGE_MOCK.

const createCheckpointSchema = z.object({
  label: z.string().min(1).max(120).optional(),
  note: z.string().max(2000).optional(),
});

const checkpointIdParam = z.string().uuid();

export async function checkpointRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  // GET /projects/:projectId/checkpoints
  app.get<{ Params: { projectId: string } }>("/:projectId/checkpoints", async (request, reply) => {
    const userId = getUserId(request);
    const projectId = request.params.projectId;
    if (!checkpointIdParam.safeParse(projectId).success) {
      return reply.code(400).send({ error: "invalid_id", message: "projectId doit être un UUID" });
    }
    try {
      const project = await findOwnedProject(projectId, userId);
      if (!project) return reply.code(404).send({ error: "not_found" });
    } catch (err) {
      return sendDependencyUnavailable(reply, "projects_unavailable", { cause: String(err).slice(0, 200) });
    }
    if (usingDevMemory()) {
      const checkpoints = memoryList("project_checkpoints", (r) => r.project_id === projectId);
      return { checkpoints, storage: "dev-memory", ...storageMeta() };
    }
    const { data, error } = await supabaseAdmin
      .from("project_checkpoints")
      .select("*")
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    if (error) return sendDependencyUnavailable(reply, "checkpoints_unavailable");
    return { checkpoints: data, storage: "supabase" };
  });

  // POST /projects/:projectId/checkpoints — fige un instantané (manifeste)
  app.post<{ Params: { projectId: string } }>("/:projectId/checkpoints", async (request, reply) => {
    const userId = getUserId(request);
    const { projectId } = request.params;
    const parsedBody = createCheckpointSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsedBody.error.flatten() });
    }
    let versionId: string | null = null;
    let manifest: Array<{ path: string; version_id: string | null }> = [];
    if (!usingDevMemory()) {
      const project = await findOwnedProject(projectId, userId).catch(() => null);
      if (!project) return reply.code(404).send({ error: "not_found" });
      versionId = project.current_version_id;
      if (versionId) {
        const { data: files, error } = await supabaseAdmin
          .from("project_files")
          .select("path, version_id")
          .eq("project_id", projectId)
          .eq("version_id", versionId);
        if (error) return sendDependencyUnavailable(reply, "files_unavailable");
        manifest = (files ?? []).map((f) => ({ path: f.path, version_id: f.version_id }));
      }
      const { data, error } = await supabaseAdmin
        .from("project_checkpoints")
        .insert({
          project_id: projectId,
          user_id: userId,
          label: parsedBody.data.label ?? `Checkpoint ${new Date().toISOString()}`,
          note: parsedBody.data.note ?? null,
          version_id: versionId,
          manifest,
        })
        .select("*")
        .single();
      if (error) return sendDependencyUnavailable(reply, "checkpoint_create_failed");
      return reply.code(201).send({ checkpoint: data, storage: "supabase" });
    }
    const checkpoint = memoryInsert("project_checkpoints", {
      project_id: projectId,
      user_id: userId,
      label: parsedBody.data.label ?? "Checkpoint (repli mémoire)",
      note: parsedBody.data.note ?? null,
      version_id: null,
      manifest,
    });
    return reply.code(201).send({ checkpoint, storage: "dev-memory", ...storageMeta() });
  });

  // POST /projects/:projectId/checkpoints/:id/restore?confirm=true
  app.post<{ Params: { projectId: string; id: string }; Querystring: { confirm?: string } }>(
    "/:projectId/checkpoints/:id/restore",
    async (request, reply) => {
      const userId = getUserId(request);
      const { projectId, id } = request.params;
      if (!checkpointIdParam.safeParse(id).success) {
        return reply.code(400).send({ error: "invalid_id", message: "id doit être un UUID" });
      }
      if (request.query.confirm !== "true") {
        return reply.code(422).send({
          error: "confirmation_required",
          message: "La restauration remplace la version courante. Renvoie la requête avec ?confirm=true.",
          accepted: { method: "POST", url: `/projects/${projectId}/checkpoints/${id}/restore`, query: "confirm=true" },
        });
      }
      if (usingDevMemory()) {
        const checkpoint = memoryGet("project_checkpoints", id);
        if (!checkpoint || checkpoint.project_id !== projectId) {
          return reply.code(404).send({ error: "not_found" });
        }
        memoryUpdate("project_checkpoints", id, { restored_at: new Date().toISOString() });
        await recordAuditEvent({
          actorUserId: userId,
          action: "checkpoint.restore",
          resourceType: "checkpoint",
          resourceId: id,
          projectId,
          metadata: { storage: "dev-memory" },
        });
        return { restored: true, checkpoint, storage: "dev-memory", note: "Repli local : aucune version Supabase modifiée." };
      }
      const { data: checkpoint, error: readError } = await supabaseAdmin
        .from("project_checkpoints")
        .select("*")
        .eq("id", id)
        .eq("project_id", projectId)
        .eq("user_id", userId)
        .maybeSingle();
      if (readError) return sendDependencyUnavailable(reply, "checkpoint_read_failed");
      if (!checkpoint) return reply.code(404).send({ error: "not_found" });
      const cp = checkpoint as Record<string, unknown>;
      if (cp.version_id) {
        const { error: updateError } = await supabaseAdmin
          .from("projects")
          .update({ current_version_id: cp.version_id as string })
          .eq("id", projectId)
          .eq("user_id", userId);
        if (updateError) return sendDependencyUnavailable(reply, "project_update_failed");
      }
      await recordAuditEvent({
        actorUserId: userId,
        action: "checkpoint.restore",
        resourceType: "checkpoint",
        resourceId: id,
        projectId,
        metadata: { version_id: cp.version_id ?? null },
      });
      return { restored: true, version_id: cp.version_id ?? null, storage: "supabase" };
    }
  );

  // GET /projects/:projectId/checkpoints/:id/diff — comparaison sommaire au courant
  app.get<{ Params: { projectId: string; id: string } }>(
    "/:projectId/checkpoints/:id/diff",
    async (request, reply) => {
      const userId = getUserId(request);
      const { projectId, id } = request.params;
      if (!checkpointIdParam.safeParse(id).success) {
        return reply.code(400).send({ error: "invalid_id", message: "id doit être un UUID" });
      }
      if (usingDevMemory()) {
        const checkpoint = memoryGet("project_checkpoints", id);
        if (!checkpoint || checkpoint.project_id !== projectId) {
          return reply.code(404).send({ error: "not_found" });
        }
        return {
          diff: { baseline: (checkpoint.manifest as string[] | undefined) ?? [], current: [], added: [], removed: [], counts: { added: 0, removed: 0, common: 0 } },
          storage: "dev-memory",
        };
      }
      const { data: checkpoint, error: readError } = await supabaseAdmin
        .from("project_checkpoints")
        .select("*")
        .eq("id", id)
        .eq("project_id", projectId)
        .eq("user_id", userId)
        .maybeSingle();
      if (readError) return sendDependencyUnavailable(reply, "checkpoint_read_failed");
      if (!checkpoint) return reply.code(404).send({ error: "not_found" });
      const cp = checkpoint as Record<string, unknown>;
      const baselinePaths = new Set(
        ((cp.manifest as Array<{ path: string }> | null) ?? []).map((f) => f.path)
      );
      const { data: project } = await supabaseAdmin
        .from("projects")
        .select("current_version_id")
        .eq("id", projectId)
        .eq("user_id", userId)
        .maybeSingle();
      const currentPaths = new Set<string>();
      if (project?.current_version_id) {
        const { data: files } = await supabaseAdmin
          .from("project_files")
          .select("path")
          .eq("project_id", projectId)
          .eq("version_id", project.current_version_id);
        (files ?? []).forEach((f) => currentPaths.add(f.path));
      }
      const added = [...currentPaths].filter((p) => !baselinePaths.has(p));
      const removed = [...baselinePaths].filter((p) => !currentPaths.has(p));
      const common = [...currentPaths].filter((p) => baselinePaths.has(p)).length;
      return {
        diff: {
          baseline_count: baselinePaths.size,
          current_count: currentPaths.size,
          added,
          removed,
          counts: { added: added.length, removed: removed.length, common },
        },
        storage: "supabase",
      };
    }
  );
}
