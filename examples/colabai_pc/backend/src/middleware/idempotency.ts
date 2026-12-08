import type { FastifyReply, FastifyRequest } from "fastify";
import { supabaseAdmin } from "../db/supabase.js";
import { usingDevMemory } from "../db/storage.js";
import { getUserId } from "./auth.js";

// ColabAI — garde-fou d'idempotence pour les routes qui réservent des
// crédits/créent des tâches. Le client (mobile en particulier, réseau
// instable) doit envoyer un header `Idempotency-Key` unique par intention
// utilisateur. Un double envoi avec la même clé renvoie la réponse déjà
// produite au lieu de relancer l'opération une deuxième fois.
//
// Usage dans une route :
//   const idem = await checkIdempotency(request, reply, "/tasks/generate");
//   if (idem.shortCircuit) return; // réponse déjà envoyée par le helper
//   ... logique normale ...
//   await recordIdempotencyResult(idem.key!, userId, "/tasks/generate", responseBody);

interface IdempotencyCheck {
  key: string | null;
  shortCircuit: boolean;
}

export async function checkIdempotency(
  request: FastifyRequest,
  reply: FastifyReply,
  endpoint: string
): Promise<IdempotencyCheck> {
  const key = request.headers["idempotency-key"];

  if (!key || typeof key !== "string") {
    // Pas de clé fournie : on laisse passer sans garantie d'idempotence.
    // Les routes critiques peuvent choisir de l'exiger strictement (voir
    // requireIdempotencyKey ci-dessous) plutôt que de la rendre optionnelle.
    return { key: null, shortCircuit: false };
  }

  const userId = getUserId(request);

  // Tente de créer la ligne — si elle existe déjà, on sait qu'une requête
  // avec cette clé a déjà été traitée (ou est en cours).
  const { error: insertError } = await supabaseAdmin
    .from("idempotency_keys")
    .insert({ key, user_id: userId, endpoint, status: "processing" });

  if (!insertError) {
    // Première fois qu'on voit cette clé : traitement normal.
    return { key, shortCircuit: false };
  }

  // 23505 = violation de contrainte unique Postgres = vraie clé dupliquée.
  // Toute autre erreur (connexion, etc.) ne doit PAS être traitée comme un
  // doublon — sinon une panne réseau transitoire bloquerait la requête
  // légitime avec un faux "duplicate_request".
  if (insertError.code !== "23505") {
    // En repli mémoire de développement (pas de base), on laisse passer sans
    // garantie plutôt que de renvoyer une 500 locale sans signification.
    if (usingDevMemory()) {
      request.log.warn({ error: insertError }, "idempotence indisponible en repli mémoire — requête laissée passer");
      return { key, shortCircuit: false };
    }
    request.log.error({ error: insertError }, "idempotency_keys insert failed (non-conflict)");
    reply.code(500).send({ error: "internal_error" });
    return { key, shortCircuit: true };
  }

  // Conflit (clé déjà présente) → on relit son état pour décider quoi renvoyer.
  const { data: existing, error: readError } = await supabaseAdmin
    .from("idempotency_keys")
    .select("status, response")
    .eq("key", key)
    .maybeSingle();
  if (readError && usingDevMemory()) {
    request.log.warn({ error: readError }, "lecture idempotence indisponible en repli mémoire");
    return { key, shortCircuit: false };
  }

  if (existing?.status === "completed" && existing.response) {
    reply.code(200).send(existing.response);
    return { key, shortCircuit: true };
  }

  // 'processing' encore en cours (requête concurrente pas terminée) ou
  // 'failed' (la tentative précédente a échoué) : dans les deux cas, on
  // refuse la nouvelle tentative immédiate plutôt que de risquer une double
  // exécution — le client peut réessayer avec une nouvelle clé s'il le faut.
  reply.code(409).send({ error: "duplicate_request", message: "Requête déjà en cours de traitement" });
  return { key, shortCircuit: true };
}

export async function recordIdempotencyResult(
  key: string,
  status: "completed" | "failed",
  response: Record<string, unknown>
): Promise<void> {
  // Best-effort : une erreur d'écriture de la table d'idempotence ne doit
  // jamais faire échouer une requête métier déjà traitée (P0 robustesse).
  try {
    await supabaseAdmin.from("idempotency_keys").update({ status, response }).eq("key", key);
  } catch (err) {
    console.error("[idempotency] échec d'enregistrement du résultat:", err);
  }
}
