import { supabaseAdmin } from "../db/supabase.js";

// ColabAI — longs prompts : fichiers .promt (point 9 du cahier des charges).
// Règle : au-delà de LONG_PROMPT_THRESHOLD_CHARS, le prompt utilisateur est
// conservé INTÉGRALEMENT en base (UTF-8, jamais tronqué silencieusement)
// dans la table prompt_files — le format de stockage ColabAI ".promt".
// L'orchestrateur reçoit une référence sécurisée ; le contenu reste une
// DONNÉE UTILISATEUR non privilégiée : il ne peut jamais écraser les
// règles système, et il n'est relu que par le propriétaire (RLS + filtre
// user_id vérifié côté serveur).

export interface StoredPrompt {
  id: string;
  charCount: number;
}

/**
 * Stocke un prompt long dans prompt_files. Retourne null si l'écriture
 * échoue — l'appelant décide alors de poursuivre sans référence (le prompt
 * voyage quand même dans la requête, le service n'est pas bloqué par un
 * problème de journalisation).
 */
export async function storeLongPrompt(params: {
  userId: string;
  projectId?: string | null;
  content: string;
}): Promise<StoredPrompt | null> {
  const { data, error } = await supabaseAdmin
    .from("prompt_files")
    .insert({
      user_id: params.userId,
      project_id: params.projectId ?? null,
      char_count: params.content.length,
      content: params.content,
    })
    .select("id, char_count")
    .single();

  if (error) {
    console.error("[prompts] échec de stockage .promt:", error.message);
    return null;
  }
  return { id: data.id, charCount: data.char_count };
}

/**
 * Relit un .promt — uniquement pour son propriétaire (double protection :
 * RLS côté base + filtre explicite user_id ici, car supabaseAdmin contourne
 * la RLS).
 */
export async function readLongPrompt(promptId: string, userId: string): Promise<{
  id: string;
  char_count: number;
  content: string;
  created_at: string;
} | null> {
  const { data, error } = await supabaseAdmin
    .from("prompt_files")
    .select("id, char_count, content, created_at")
    .eq("id", promptId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !data) return null;
  return data;
}
