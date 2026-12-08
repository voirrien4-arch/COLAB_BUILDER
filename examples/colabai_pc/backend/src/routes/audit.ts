import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, getUserId } from "../middleware/auth.js";
import { recordAuditEvent, AUDIT_ACTIONS } from "../lib/audit.js";
import { usingDevMemory, sendDependencyUnavailable } from "../db/storage.js";
import { memoryList } from "../db/dev-memory-store.js";
import { supabaseAdmin } from "../db/supabase.js";

// ColabAI — routes additives du journal d'audit (module R).
// POST /api/v1/audit/events : enregistre un événement sensible (appelé en
// interne par les actions critiques + usage direct administrateur léger).
// GET  /api/v1/audit/events : liste les événements de l'utilisateur courant.
// La persistance réelle vit dans la table additive `audit_logs` ; en repli
// DEV_STORAGE_MOCK, l'anneau mémoire est explicitement marqué non persistant.

const createAuditEventSchema = z.object({
  action: z.enum(AUDIT_ACTIONS),
  resource_type: z.string().min(1).max(60),
  resource_id: z.string().max(100).optional().nullable(),
  project_id: z.string().uuid().optional().nullable(),
  severity: z.enum(["info", "warn", "critical"]).default("info"),
  metadata: z.record(z.unknown()).optional().default({}),
});

export async function auditRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.post("/events", async (request, reply) => {
    const userId = getUserId(request);
    const parsed = createAuditEventSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }
    const result = await recordAuditEvent({
      actorUserId: userId,
      action: parsed.data.action,
      resourceType: parsed.data.resource_type,
      resourceId: parsed.data.resource_id ?? null,
      projectId: parsed.data.project_id ?? null,
      severity: parsed.data.severity,
      metadata: parsed.data.metadata,
    });
    if (!result.stored) {
      return sendDependencyUnavailable(reply, "audit_logs_unavailable", { action: parsed.data.action });
    }
    return reply.code(201).send({ event: result.event, storage: result.via });
  });

  app.get("/events", async (request, reply) => {
    const userId = getUserId(request);
    if (usingDevMemory()) {
      const events = memoryList("audit_logs", (row) => row.actor_user_id === userId, { limit: 100 });
      return {
        events,
        storage: "dev-memory",
        note: "Anneau volatil DEV_STORAGE_MOCK — aucune persistance Supabase.",
      };
    }
    const { data, error } = await supabaseAdmin
      .from("audit_logs")
      .select("*")
      .eq("actor_user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      return sendDependencyUnavailable(reply, "audit_logs_read_unavailable");
    }
    return { events: data, storage: "supabase" };
  });
}
