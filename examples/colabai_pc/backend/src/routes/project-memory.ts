import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, getUserId } from "../middleware/auth.js";
import { findOwnedProject } from "../lib/project-access.js";
import { usingDevMemory, storageMeta } from "../db/storage.js";
import { memoryInsert, memoryList, memoryGet, memoryUpdate, memoryDelete } from "../db/dev-memory-store.js";
import { supabaseAdmin } from "../db/supabase.js";
import { recordAuditEvent } from "../lib/audit.js";

// ColabAI — mémoire projet (module B, additif Round 2).
// Entrigues structurées rattachées à un projet, avec un statut de confiance
// permettant au pipeline de distinguer un fait confirmé d'une hypothèse en
// validation. Persistance réelle dans `project_memory_entries` ; repli anneau
// mémoire en DEV_STORAGE_MOCK.

const MEMORY_STATUSES = ["confirmed", "hypothesis", "obsolete", "to_validate"] as const;

const createMemorySchema = z.object({
  content: z.string().min(1).max(8000),
  status: z.enum(MEMORY_STATUSES).default("to_validate"),
  source: z.string().max(60).optional(),
  tags: z.array(z.string().max(40)).optional().default([]),
});

const patchMemorySchema = z.object({
  content: z.string().min(1).max(8000).optional(),
  status: z.enum(MEMORY_STATUSES).optional(),
  tags: z.array(z.string().max(40)).optional(),
});

export async function projectMemoryRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.get<{ Params: { projectId: string }; Querystring: { status?: string } }>(
    "/:projectId/memory",
    async (request, reply) => {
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
        const filter = (r: Record<string, unknown>) =>
          r.project_id === projectId && (!request.query.status || r.status === request.query.status);
        return { entries: memoryList("project_memory_entries", filter), storage: "dev-memory", ...storageMeta() };
      }
      let query = supabaseAdmin
        .from("project_memory_entries")
        .select("*")
        .eq("project_id", projectId)
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (request.query.status) query = query.eq("status", request.query.status);
      const { data, error } = await query;
      if (error) return reply.code(503).send({ error: "dependency_unavailable", detail: "memory_read_failed" });
      return { entries: data, storage: "supabase" };
    }
  );

  app.post<{ Params: { projectId: string } }>("/:projectId/memory", async (request, reply) => {
    const userId = getUserId(request);
    const { projectId } = request.params;
    const parsed = createMemorySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }
    try {
      const project = await findOwnedProject(projectId, userId);
      if (!project) return reply.code(404).send({ error: "not_found" });
    } catch {
      return reply.code(503).send({ error: "dependency_unavailable", detail: "projects_unavailable" });
    }
    if (usingDevMemory()) {
      const entry = memoryInsert("project_memory_entries", { project_id: projectId, user_id: userId, ...parsed.data });
      return reply.code(201).send({ entry, storage: "dev-memory", ...storageMeta() });
    }
    const { data, error } = await supabaseAdmin
      .from("project_memory_entries")
      .insert({ project_id: projectId, user_id: userId, ...parsed.data })
      .select("*")
      .single();
    if (error) return reply.code(503).send({ error: "dependency_unavailable", detail: "memory_write_failed" });
    await recordAuditEvent({
      actorUserId: userId,
      action: "memory.entry_written",
      resourceType: "project_memory",
      projectId,
      metadata: { status: parsed.data.status },
    });
    return reply.code(201).send({ entry: data, storage: "supabase" });
  });

  app.patch<{ Params: { projectId: string; entryId: string } }>(
    "/:projectId/memory/:entryId",
    async (request, reply) => {
      const userId = getUserId(request);
      const { projectId, entryId } = request.params;
      const parsed = patchMemorySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
      }
      if (usingDevMemory()) {
        const existing = memoryGet("project_memory_entries", entryId);
        if (!existing || existing.project_id !== projectId) return reply.code(404).send({ error: "not_found" });
        const entry = memoryUpdate("project_memory_entries", entryId, parsed.data);
        return { entry, storage: "dev-memory" };
      }
      const { data, error } = await supabaseAdmin
        .from("project_memory_entries")
        .update({ ...parsed.data, updated_at: new Date().toISOString() })
        .eq("id", entryId)
        .eq("project_id", projectId)
        .eq("user_id", userId)
        .select("*")
        .maybeSingle();
      if (error) return reply.code(503).send({ error: "dependency_unavailable", detail: "memory_update_failed" });
      if (!data) return reply.code(404).send({ error: "not_found" });
      return { entry: data, storage: "supabase" };
    }
  );

  app.delete<{ Params: { projectId: string; entryId: string } }>(
    "/:projectId/memory/:entryId",
    async (request, reply) => {
      const userId = getUserId(request);
      const { projectId, entryId } = request.params;
      if (usingDevMemory()) {
        const existing = memoryGet("project_memory_entries", entryId);
        if (!existing || existing.project_id !== projectId) return reply.code(404).send({ error: "not_found" });
        memoryDelete("project_memory_entries", entryId);
        return { deleted: true, storage: "dev-memory" };
      }
      const { data, error } = await supabaseAdmin
        .from("project_memory_entries")
        .delete()
        .eq("id", entryId)
        .eq("project_id", projectId)
        .eq("user_id", userId)
        .select("id")
        .maybeSingle();
      if (error) return reply.code(503).send({ error: "dependency_unavailable", detail: "memory_delete_failed" });
      if (!data) return reply.code(404).send({ error: "not_found" });
      return { deleted: true, storage: "supabase" };
    }
  );
}
