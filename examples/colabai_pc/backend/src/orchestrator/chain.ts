import { supabaseAdmin } from "../db/supabase.js";
import { estimateTaskCost } from "./cost.js";
import type { AgentRole, AgentTaskRow, ProjectStatus } from "../types/database.js";

// ColabAI — Orchestrateur. Système logiciel, PAS un 6e modèle : il décide
// quelle étape suit quelle étape, crée les sous-tâches correspondantes, et
// laisse le worker (task-executor) exécuter chacune indépendamment.
//
// Boucle du cahier des charges (point 4/24) :
//   OBJECTIF → PLAN → ACTION → OBSERVATION → ANALYSE → NOUVELLE ACTION → VALIDATION
//
// Concrètement pour une demande "crée une app X" :
//   architect (plan) → developer (code) → testing (vérifie)
//     ├── testing échoue → developer (correction) → testing (revalidation)
//     │     └── répété jusqu'à MAX_CORRECTION_ATTEMPTS, puis NEEDS_ATTENTION
//     └── testing réussit → fin de chaîne (publication = étape séparée,
//         déclenchée explicitement par l'utilisateur, pas automatique)

const MAX_CORRECTION_ATTEMPTS = 5; // point 24 : limite de corrections auto par étape

interface ChainStep {
  role: AgentRole;
  type: string;
  // agent_id présent → nouveau chemin (AgentRegistry + modèle IA réel) ;
  // absent → ancien chemin (agents/index.ts). Le testing reste sur l'ancien
  // chemin VOLONTAIREMENT : il exécute réellement build/test dans la sandbox
  // (exit codes mesurés), ce qu'un appel modèle ne peut pas faire à sa place.
  agentId?: string;
}

const GENERATION_CHAIN: ChainStep[] = [
  { role: "architect", type: "plan", agentId: "ARCHITECT_AGENT" },
  { role: "developer", type: "generate", agentId: "DEVELOPER_AGENT" },
  { role: "testing", type: "verify" },
];

/**
 * Crée la première tâche d'une chaîne de génération pour un projet.
 * Les étapes suivantes sont enchaînées par onTaskSettled (voir plus bas),
 * pas ici — l'orchestrateur ne bloque jamais sur toute la durée de la chaîne.
 */
export async function startGenerationChain(params: {
  projectId: string;
  userId: string;
  userPrompt: string;
}): Promise<{ taskId: string } | { error: string }> {
  const firstStep = GENERATION_CHAIN[0];
  const cost = estimateTaskCost(firstStep.role, firstStep.type);

  const { data: reserved, error: reserveError } = await supabaseAdmin.rpc("reserve_credits", {
    p_user_id: params.userId,
    p_amount: cost,
  });

  if (reserveError) {
    return { error: "internal_error" };
  }
  if (!reserved) {
    return { error: "insufficient_credits" };
  }

  const { data: task, error: taskError } = await supabaseAdmin
    .from("agent_tasks")
    .insert({
      project_id: params.projectId,
      user_id: params.userId,
      agent_role: firstStep.role,
      agent_id: firstStep.agentId ?? null,
      type: firstStep.type,
      input: { userPrompt: params.userPrompt, chainIndex: 0 },
      credits_cost: cost,
      status: "pending",
      metadata: { chain: "generation", chainIndex: 0 },
    })
    .select("id")
    .single();

  // La contrainte unique partielle idx_one_active_generation_chain renvoie
  // 23505 si une chaîne tourne déjà sur ce projet — le message remonté à
  // l'appelant doit être métier, pas SQL.
  if (taskError && (taskError as { code?: string }).code === "23505") {
    await supabaseAdmin.rpc("release_credits", { p_user_id: params.userId, p_amount: cost });
    return { error: "generation_already_running" };
  }

  if (taskError || !task) {
    await supabaseAdmin.rpc("release_credits", { p_user_id: params.userId, p_amount: cost });
    return { error: "internal_error" };
  }

  return { taskId: task.id };
}

/**
 * Appelée par le worker juste après le règlement (complete_task/fail_task)
 * d'une tâche appartenant à une chaîne. Décide de la suite :
 *   - succès + étape suivante existe → crée la tâche suivante
 *   - succès + dernière étape → chaîne terminée, statut projet mis à jour
 *   - échec (testing) + tentatives restantes → recrée une tâche "developer"
 *     de correction, avec le contexte de l'erreur
 *   - échec + tentatives épuisées → NEEDS_ATTENTION, chaîne arrêtée
 */
export async function onTaskSettled(task: AgentTaskRow, success: boolean): Promise<void> {
  const chain = task.metadata?.chain as string | undefined;
  if (chain !== "generation") {
    return; // tâche isolée, hors chaîne — rien à enchaîner
  }

  const chainIndex = (task.metadata?.chainIndex as number | undefined) ?? 0;
  const correctionAttempts = (task.metadata?.correctionAttempts as number | undefined) ?? 0;
  // Seule une correction de type "fix" (créée par handleFailure suite à un
  // échec de testing) doit forcer un retour à testing en cas de succès. Un
  // simple retry d'architect/developer après leur propre échec garde son
  // type original et suit la progression normale de la chaîne.
  const isTestingFixCorrection = task.type === "fix";

  if (!success) {
    await handleFailure(task, chainIndex, correctionAttempts);
    return;
  }

  if (isTestingFixCorrection) {
    // Une correction "fix" du Developer vient de réussir : on ne reprend
    // JAMAIS la chaîne au prochain index fixe (GENERATION_CHAIN[chainIndex+1])
    // — ce serait sauter l'étape testing qui a justement motivé la
    // correction. On revalide systématiquement via testing avant de
    // continuer, quel que soit le chainIndex d'origine.
    //
    // Important : on PROPAGE correctionAttempts (pas de reset à 0) — sinon
    // un cycle testing→fix→testing→fix... répété ne fait jamais grandir le
    // compteur et MAX_CORRECTION_ATTEMPTS ne s'applique jamais, créant une
    // boucle potentiellement infinie (violation directe du point 24 du
    // cahier des charges).
    const testingIndex = GENERATION_CHAIN.findIndex((step) => step.role === "testing");
    await createChainedTask(task, GENERATION_CHAIN[testingIndex], testingIndex, { correctionAttempts });
    return;
  }

  const nextIndex = chainIndex + 1;
  const nextStep = GENERATION_CHAIN[nextIndex];

  if (!nextStep) {
    // Chaîne terminée avec succès
    await supabaseAdmin.from("projects").update({ status: "ready" }).eq("id", task.project_id);
    return;
  }

  await createChainedTask(task, nextStep, nextIndex, { correctionAttempts: 0 });
}

async function handleFailure(task: AgentTaskRow, chainIndex: number, correctionAttempts: number) {
  if (correctionAttempts >= MAX_CORRECTION_ATTEMPTS) {
    await supabaseAdmin
      .from("projects")
      .update({ status: "failed", metadata: { needsAttention: true, lastError: task.error } })
      .eq("id", task.project_id);
    return;
  }

  // Le rôle vers lequel on retourne dépend de QUI a échoué :
  //   - testing échoue → le code a un problème → retour au Developer avec
  //     le contexte de l'erreur, pour qu'il corrige
  //   - architect ou developer échouent eux-mêmes (ex. erreur du modèle,
  //     sortie invalide) → on retente le MÊME rôle, pas un rôle en aval qui
  //     n'a rien à corriger puisqu'il n'a pas encore tourné
  //   - research échoue → non bloquant dans la chaîne actuelle, mais si un
  //     jour il devient une étape de la chaîne, même logique de retry propre
  //
  // Note : chainIndex reste figé à l'index de l'étape "testing" d'origine
  // pendant tout un cycle fix→testing→fix→testing... Sans impact fonctionnel
  // (isTestingFixCorrection court-circuite toute navigation dans
  // GENERATION_CHAIN basée sur chainIndex), mais à garder en tête si on
  // affiche un jour "étape N/3" côté utilisateur à partir de cette valeur.
  const correctionStep: ChainStep =
    task.agent_role === "testing"
      ? { role: "developer", type: "fix", agentId: "DEVELOPER_AGENT" }
      : { role: task.agent_role, type: task.type, agentId: task.agent_id ?? undefined };

  await createChainedTask(task, correctionStep, chainIndex, {
    correctionAttempts: correctionAttempts + 1,
    previousError: task.error,
  });
}

async function createChainedTask(
  previousTask: AgentTaskRow,
  step: ChainStep,
  chainIndex: number,
  extraMetadata: Record<string, unknown>
) {
  const cost = estimateTaskCost(step.role, step.type);

  const { data: reserved, error: reserveError } = await supabaseAdmin.rpc("reserve_credits", {
    p_user_id: previousTask.user_id,
    p_amount: cost,
  });

  if (reserveError || !reserved) {
    // Solde insuffisant pour continuer la chaîne : on arrête proprement et
    // on le signale sur le projet plutôt que d'échouer silencieusement.
    await supabaseAdmin
      .from("projects")
      .update({ status: "failed", metadata: { needsAttention: true, lastError: "insufficient_credits" } })
      .eq("id", previousTask.project_id);
    return;
  }

  // Propagation du contexte d'une étape à l'autre : le prompt d'origine
  // (sinon le Developer recevrait pour objectif le résumé du plan, ou pire,
  // rien du tout) et le summary de l'étape précédente (plan de l'Architect
  // pour le Developer, diagnostic pour une correction).
  const userPrompt =
    (previousTask.input?.userPrompt as string | undefined) ??
    (previousTask.result?.userPrompt as string | undefined) ??
    null;
  const previousSummary =
    (previousTask.result?.summary as string | undefined) ??
    (extraMetadata.previousError as string | undefined) ??
    null;

  const { error: insertError } = await supabaseAdmin.from("agent_tasks").insert({
    project_id: previousTask.project_id,
    user_id: previousTask.user_id,
    parent_task_id: previousTask.parent_task_id ?? previousTask.id,
    agent_role: step.role,
    agent_id: step.agentId ?? null,
    type: step.type,
    input: {
      ...previousTask.result,
      ...(userPrompt ? { userPrompt } : {}),
      ...(previousSummary ? { previousSummary } : {}),
      chainIndex,
      ...extraMetadata,
    },
    credits_cost: cost,
    status: "pending",
    metadata: { chain: "generation", chainIndex, ...extraMetadata },
  });

  if (insertError) {
    await supabaseAdmin.rpc("release_credits", { p_user_id: previousTask.user_id, p_amount: cost });
    return;
  }

  // Statut projet aligné sur l'étape qui démarre (machine à états §36).
  const statusByRole: Partial<Record<AgentRole, ProjectStatus>> = {
    developer: "generating",
    testing: "testing",
  };
  const nextStatus = statusByRole[step.role];
  if (nextStatus) {
    await supabaseAdmin.from("projects").update({ status: nextStatus }).eq("id", previousTask.project_id);
  }
}
