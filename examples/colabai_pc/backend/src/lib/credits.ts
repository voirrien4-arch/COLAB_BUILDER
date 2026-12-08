import { supabaseAdmin } from "../db/supabase.js";

// ColabAI — débit réel des crédits pour le chat (route /api/v1/chat).
// Même discipline que les tâches : réserver AVANT le travail, débiter
// (commit) seulement si la réponse a réellement été produite, libérer
// (release) si elle a échoué — l'utilisateur ne paie jamais une panne.
// Tout passe par les fonctions SQL transactionnelles (reserve/commit/
// release_credits) : jamais d'UPDATE direct depuis Node, la concurrence
// est gérée en base.

/** Coût d'un message de chat, décidé côté serveur uniquement. */
export const CHAT_MESSAGE_COST = 1;

export type ReserveResult =
  | { ok: true }
  | { ok: false; reason: "insufficient_credits"; required: number }
  | { ok: false; reason: "error" };

export async function reserveChatCredits(userId: string, amount: number = CHAT_MESSAGE_COST): Promise<ReserveResult> {
  const { data: reserved, error } = await supabaseAdmin.rpc("reserve_credits", {
    p_user_id: userId,
    p_amount: amount,
  });

  if (error) {
    // "no credits record" = utilisateur sans ligne credits (compte créé
    // hors trigger) — on tente de la créer puis on réessaie une fois.
    if (typeof error.message === "string" && error.message.includes("no credits record")) {
      await supabaseAdmin.from("credits").insert({ user_id: userId, balance: 100, reserved: 0 });
      const retry = await supabaseAdmin.rpc("reserve_credits", { p_user_id: userId, p_amount: amount });
      if (retry.error) return { ok: false, reason: "error" };
      return retry.data ? { ok: true } : { ok: false, reason: "insufficient_credits", required: amount };
    }
    return { ok: false, reason: "error" };
  }

  return reserved ? { ok: true } : { ok: false, reason: "insufficient_credits", required: amount };
}

export async function commitChatCredits(userId: string, amount: number = CHAT_MESSAGE_COST): Promise<void> {
  // p_task_id : le chat n'a pas de tâche associée — NULL (la colonne
  // credit_transactions.task_id est nullable, FK "on delete set null").
  // Le cast reflète simplement le typage généré qui exige string.
  const { error } = await supabaseAdmin.rpc("commit_credits", {
    p_user_id: userId,
    p_amount: amount,
    p_task_id: null as unknown as string,
    p_reason: "chat_message",
  });
  if (error) {
    // Un échec de commit ne doit pas casser la réponse déjà produite —
    // on libère la réservation pour ne pas bloquer les crédits à vie.
    console.error("[credits] commit échoué, libération de la réservation:", error.message);
    await releaseChatCredits(userId, amount);
  }
}

export async function releaseChatCredits(userId: string, amount: number = CHAT_MESSAGE_COST): Promise<void> {
  const { error } = await supabaseAdmin.rpc("release_credits", { p_user_id: userId, p_amount: amount });
  if (error) {
    console.error("[credits] release échoué:", error.message);
  }
}
