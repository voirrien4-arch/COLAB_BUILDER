import { supabaseAdmin } from "../db/supabase.js";
import type { Handoff, TaskContext } from "./task.js";

// ColabAI — Handoff Manager (cahier des charges section 7/26). Transfère une
// tâche d'un agent à un autre en préservant tout le contexte accumulé,
// jamais un simple "recommence à zéro". Enregistre chaque transfert pour
// observabilité (Agent Monitor, section 25).
//
// STATUT : structure prête (types, fonction de fusion de contexte, log en
// base), pas encore branchée au worker — le worker actuel continue
// d'utiliser orchestrator/chain.ts (chaîne fixe à 3 étapes). Le branchement
// réel du handoff dynamique fait partie de l'étape 6 du plan validé, après
// le multi-provider et les agents dynamiques.

export function mergeTaskContext(base: TaskContext, addition: Partial<TaskContext>): TaskContext {
  return {
    filesModified: [...base.filesModified, ...(addition.filesModified ?? [])],
    requirements: [...base.requirements, ...(addition.requirements ?? [])],
    priorErrors: [...base.priorErrors, ...(addition.priorErrors ?? [])],
    decisions: [...base.decisions, ...(addition.decisions ?? [])],
    constraints: [...base.constraints, ...(addition.constraints ?? [])],
    extra: { ...base.extra, ...addition.extra },
  };
}

export async function recordHandoff(handoff: Handoff, projectId: string): Promise<void> {
  // Réutilise agent_messages (déjà en base, RLS en place) plutôt que de
  // créer une table dédiée tant que le volume ne le justifie pas — chaque
  // handoff devient un message de rôle "system" horodaté, consultable pour
  // reconstituer l'historique d'une tâche dans l'Agent Monitor.
  // projectId est un paramètre explicite (pas déduit de context.extra) car
  // agent_messages.project_id est un uuid NOT NULL — le laisser optionnel
  // ici aurait permis une insertion silencieusement invalide.
  const { error } = await supabaseAdmin.from("agent_messages").insert({
    task_id: handoff.taskId,
    project_id: projectId,
    agent_role: handoff.toAgentId,
    role: "system",
    content: {
      type: "handoff",
      from: handoff.fromAgentId,
      to: handoff.toAgentId,
      reason: handoff.reason,
      context: handoff.context,
    },
  });

  if (error) {
    console.error(`[handoff] échec d'enregistrement pour tâche ${handoff.taskId}:`, error);
  }
}
