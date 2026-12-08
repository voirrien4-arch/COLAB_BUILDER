import { z } from "zod";
import type { FastifyReply, FastifyRequest } from "fastify";

// ColabAI — validation additive des paramètres d'URL (P0 robustesse).
// Aucune route existante ne supprime son comportement : un identifiant non
// UUID reçoit simplement un 400 explicatif avant la requête en base, au lieu
// d'un filtre qui ne matchera jamais (404 ambigu).

export const uuidParamSchema = z.string().uuid();

/**
 * Valide un paramètre d'UUID de la requête. En cas d'échec, la réponse 400
 * est envoyée et la fonction renvoie null : le handler doit faire `return`.
 */
export function validateUuidParam(
  request: FastifyRequest,
  reply: FastifyReply,
  key = "id"
): string | null {
  const raw = (request.params as Record<string, unknown>)[key];
  const parsed = uuidParamSchema.safeParse(raw);
  if (!parsed.success) {
    reply.code(400).send({
      error: "invalid_id",
      message: `Le paramètre \`${key}\` doit être un UUID valide.`,
    });
    return null;
  }
  return parsed.data;
}
