import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, getUserId } from "../middleware/auth.js";
import { usingDevMemory, storageMeta } from "../db/storage.js";
import { memoryInsert, memoryList, memoryUpdate } from "../db/dev-memory-store.js";
import { supabaseAdmin } from "../db/supabase.js";

// ColabAI — notifications (module M, additif Round 2).
// Boîte de réception simple : liste, création, marquage lu. Les notifications
// de fin de tâche seront émises par le worker à partir de ces mêmes tables ;
// en repli DEV_STORAGE_MOCK, anneau volatil explicitement non persistant.

const createNotificationSchema = z.object({
  title: z.string().min(1).max(160),
  body: z.string().max(4000).optional().default(""),
  level: z.enum(["info", "success", "warning", "error"]).default("info"),
  project_id: z.string().uuid().optional().nullable(),
  link: z.string().max(300).optional().nullable(),
});

export async function notificationRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.get("/", async (request, reply) => {
    const userId = getUserId(request);
    if (usingDevMemory()) {
      const items = memoryList("notification_items", (r) => r.user_id === userId, { limit: 100 });
      return { notifications: items, unread: items.filter((n) => !n.read).length, storage: "dev-memory", ...storageMeta() };
    }
    const { data, error } = await supabaseAdmin
      .from("notification_items")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) return reply.code(503).send({ error: "dependency_unavailable", detail: "notifications_read_failed" });
    const rows = (data ?? []) as Array<Record<string, unknown>>;
    return { notifications: rows, unread: rows.filter((n) => !n.read).length, storage: "supabase" };
  });

  app.post("/", async (request, reply) => {
    const userId = getUserId(request);
    const parsed = createNotificationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }
    if (usingDevMemory()) {
      const item = memoryInsert("notification_items", { user_id: userId, read: false, ...parsed.data });
      return reply.code(201).send({ notification: item, storage: "dev-memory", ...storageMeta() });
    }
    const { data, error } = await supabaseAdmin
      .from("notification_items")
      .insert({ user_id: userId, read: false, ...parsed.data })
      .select("*")
      .single();
    if (error) return reply.code(503).send({ error: "dependency_unavailable", detail: "notifications_write_failed" });
    return reply.code(201).send({ notification: data, storage: "supabase" });
  });

  app.patch<{ Params: { id: string } }>("/:id/read", async (request, reply) => {
    const userId = getUserId(request);
    const { id } = request.params;
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: "invalid_id", message: "id doit être un UUID" });
    }
    if (usingDevMemory()) {
      const item = memoryList("notification_items", (r) => r.id === id && r.user_id === userId)[0];
      if (!item) return reply.code(404).send({ error: "not_found" });
      memoryUpdate("notification_items", id, { read: true, read_at: new Date().toISOString() });
      return { ok: true, storage: "dev-memory" };
    }
    const { data, error } = await supabaseAdmin
      .from("notification_items")
      .update({ read: true, read_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();
    if (error) return reply.code(503).send({ error: "dependency_unavailable", detail: "notification_update_failed" });
    if (!data) return reply.code(404).send({ error: "not_found" });
    return { ok: true, storage: "supabase" };
  });

  app.patch("/read-all", async (request, reply) => {
    const userId = getUserId(request);
    if (usingDevMemory()) {
      for (const n of memoryList("notification_items", (r) => r.user_id === userId && !r.read)) {
        memoryUpdate("notification_items", n.id as string, { read: true, read_at: new Date().toISOString() });
      }
      return { ok: true, storage: "dev-memory" };
    }
    const { error } = await supabaseAdmin
      .from("notification_items")
      .update({ read: true, read_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("read", false);
    if (error) return reply.code(503).send({ error: "dependency_unavailable", detail: "notifications_bulk_update_failed" });
    return { ok: true, storage: "supabase" };
  });
}
