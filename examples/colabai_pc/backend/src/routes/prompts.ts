import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, getUserId } from "../middleware/auth.js";
import { readLongPrompt } from "../lib/prompts.js";

// ColabAI — routes /api/v1/prompts : relecture sécurisée des fichiers
// .promt (longs prompts). Lecture réservée au propriétaire, authentifiée.

export async function promptsRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  // GET /api/v1/prompts/:id — relit un .promt (propriétaire uniquement)
  app.get<{ Params: { id: string } }>("/:id", async (request, reply) => {
    const userId = getUserId(request);

    const idParsed = z.string().uuid().safeParse(request.params.id);
    if (!idParsed.success) {
      return reply.code(400).send({ error: "invalid_id" });
    }

    const prompt = await readLongPrompt(idParsed.data, userId);
    if (!prompt) {
      // 404 générique : on ne révèle pas l'existence d'un .promt qui
      // appartiendrait à quelqu'un d'autre.
      return reply.code(404).send({ error: "not_found" });
    }

    return { prompt };
  });
}
