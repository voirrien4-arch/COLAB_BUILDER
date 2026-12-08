import { supabaseAdmin } from "../db/supabase.js";
import { usingDevMemory } from "../db/storage.js";

// ColabAI — vérification d'appartenance additive partagée par les nouvelles
// routes rattachées à un projet. En repli DEV_STORAGE_MOCK (pas de table
// projects), l'appartenance n'est pas vérifiable en base : on accepte l'UUID
// fourni mais chaque réponse porte explicitement `storage: "dev-memory"`.

export interface OwnedProject {
  id: string;
  name?: string | null;
  current_version_id: string | null;
}

export async function findOwnedProject(
  projectId: string,
  userId: string
): Promise<OwnedProject | null> {
  if (usingDevMemory()) {
    return { id: projectId, current_version_id: null };
  }
  const { data, error } = await supabaseAdmin
    .from("projects")
    .select("id, name, current_version_id")
    .eq("id", projectId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}
