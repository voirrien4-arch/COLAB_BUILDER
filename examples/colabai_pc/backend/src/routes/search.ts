import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, getUserId } from "../middleware/auth.js";
import { usingDevMemory, sendDependencyUnavailable } from "../db/storage.js";
import { memoryList } from "../db/dev-memory-store.js";
import { supabaseAdmin } from "../db/supabase.js";

// ColabAI — recherche légère (additif Round 2).
// Portée volontairement bornée : projets de l'utilisateur + entrées de
// mémoire projet. Pas d'index de texte intégral tiers (l'index local frontend
// relève d'une autre vague). En repli DEV_STORAGE_MOCK, on cherche dans
// l'anneau mémoire ; sans base répondante, 503 honnête.

const searchQuerySchema = z.object({
  q: z.string().min(1).max(200),
  project_id: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

export async function searchRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.get("/", async (request, reply) => {
    const userId = getUserId(request);
    const parsed = searchQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_query", details: parsed.error.flatten() });
    }
    const { q, project_id, limit } = parsed.data;
    const needle = q.toLowerCase();
    // Le motif PostgREST (.or/ilike) n'accepte pas les opérateurs ni les
    // wildcards fournis par l'utilisateur : on neutralise les caractères
    // spéciaux avant toute injection dans la chaîne de filtre.
    const safeNeedle = needle.replace(/[,()%\\:*]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

    if (usingDevMemory()) {
      const memoryHits = memoryList(
        "project_memory_entries",
        (r) =>
          r.user_id === userId &&
          (!project_id || r.project_id === project_id) &&
          typeof r.content === "string" &&
          (r.content as string).toLowerCase().includes(needle),
        { limit }
      ).map((r) => ({ type: "memory", id: r.id, project_id: r.project_id, snippet: String(r.content).slice(0, 240) }));
      return { query: q, results: memoryHits, total: memoryHits.length, storage: "dev-memory" };
    }

    const projectsQuery = supabaseAdmin
      .from("projects")
      .select("id, name, description, status, updated_at")
      .eq("user_id", userId)
      .or(`name.ilike.%${safeNeedle}%,description.ilike.%${safeNeedle}%`)
      .limit(limit);
    const { data: projects, error: projectsError } = await projectsQuery;
    if (projectsError) return sendDependencyUnavailable(reply, "search_projects_unavailable");

    let memoryHits: Array<Record<string, unknown>> = [];
    const memoryQuery = supabaseAdmin
      .from("project_memory_entries")
      .select("id, project_id, content, status, updated_at")
      .eq("user_id", userId)
      .ilike("content", `%${safeNeedle}%`)
      .limit(limit);
    const scoped = project_id ? memoryQuery.eq("project_id", project_id) : memoryQuery;
    const { data: memoryRows, error: memoryError } = await scoped;
    if (memoryError) return sendDependencyUnavailable(reply, "search_memory_unavailable");
    memoryHits = (memoryRows ?? []).map((r) => ({
      type: "memory",
      id: r.id,
      project_id: r.project_id,
      status: r.status,
      snippet: String(r.content).slice(0, 240),
    }));

    const results = [
      ...(projects ?? []).map((p) => ({ type: "project", ...p })),
      ...memoryHits,
    ].slice(0, limit);
    return { query: q, results, total: results.length, storage: "supabase" };
  });
}
