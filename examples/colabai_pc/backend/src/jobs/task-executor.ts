import { supabaseAdmin } from "../db/supabase.js";
import { getAgent } from "../agents/index.js";
import { getSandboxManager, getSandboxProvider } from "../sandbox/index.js";
import type { AgentTaskRow } from "../types/database.js";
import type { SandboxHandle, SandboxProvider } from "../sandbox/provider.js";
import { onTaskSettled } from "../orchestrator/chain.js";
import { getAgentDefinition } from "../core/agent-registry.js";
import { runGenericAgent } from "../core/generic-agent-executor.js";
import { emptyTaskContext } from "../core/task.js";
import type { AgentTask } from "../core/task.js";
import { sanitizeProjectPath } from "../lib/paths.js";

// ColabAI — exécution d'une tâche déjà "claim"-ée par ce worker.
// Responsabilités :
//   - lancer un heartbeat périodique pendant toute la durée du travail
//     (empêche qu'une tâche longue soit reprise à tort par un autre worker)
//   - déléguer le travail réel à l'agent correspondant au rôle de la tâche
//   - régler le sort final via complete_task/fail_task (transactionnel,
//     inclut le settlement des crédits)

const HEARTBEAT_INTERVAL_MS = 60_000; // bien en dessous du timeout de 10 min

// Limite de temps GLOBALE par tâche — distincte du heartbeat. Le heartbeat
// empêche qu'un autre worker reprenne une tâche encore active ; cette limite
// empêche qu'une tâche active depuis trop longtemps continue à consommer des
// ressources indéfiniment (ex. agent bloqué en boucle malgré des heartbeats
// réguliers). Voir cahier des charges point 24.
const MAX_TASK_DURATION_MS = 20 * 60_000; // 20 minutes

class TaskTimeoutError extends Error {
  constructor() {
    super(`Tâche interrompue après dépassement de la durée maximale (${MAX_TASK_DURATION_MS / 60_000} min)`);
  }
}

// NOTE : le Promise.race ci-dessous fait échouer la tâche côté ColabAI au
// bout de MAX_TASK_DURATION_MS, mais n'annule pas réellement l'exécution en
// arrière-plan de agent.run() — Node n'offre pas d'annulation native pour du
// code arbitraire. C'est suffisant pour ne jamais laisser une tâche bloquée
// en statut 'running', mais si l'isolation stricte des ressources compte
// (CPU/mémoire consommés après le timeout), il faudra déléguer l'exécution
// réelle à la sandbox elle-même (E2B/Daytona ont leurs propres timeouts
// process) plutôt qu'au process worker Node.

// Règle un échec de tâche : appelle fail_task, puis ne déclenche la suite
// de la chaîne (onTaskSettled) que si l'échec est définitif (relecture de
// l'état réel — fail_task peut avoir remis la tâche en 'pending' pour un
// retry, auquel cas il ne faut PAS chaîner une correction ici).
async function settleFailure(task: AgentTaskRow, workerId: string, errorMessage: string): Promise<void> {
  const { error } = await supabaseAdmin.rpc("fail_task", {
    p_task_id: task.id,
    p_worker_id: workerId,
    p_error: errorMessage,
  });

  if (error) {
    console.error(`[worker] fail_task échoué pour tâche ${task.id}:`, error);
    return;
  }

  const { data: freshTask } = await supabaseAdmin
    .from("agent_tasks")
    .select("*")
    .eq("id", task.id)
    .maybeSingle();

  if (freshTask?.status === "failed") {
    await onTaskSettled({ ...freshTask, error: errorMessage }, false).catch((chainErr) => {
      console.error(`[worker] onTaskSettled (échec) échoué pour tâche ${task.id}:`, chainErr);
    });
  }
}

// Persiste dans project_versions/project_files le résultat d'une tâche du
// nouveau chemin (agent_id présent) — sans ça, les fichiers écrits dans la
// sandbox mock disparaîtraient sans trace à sa destruction (voir finally
// plus bas), et il n'y aurait aucun moyen de voir le résultat d'une
// génération. Best-effort : une erreur ici ne fait PAS échouer la tâche
// déjà marquée completed (le code a bien été généré, juste pas encore
// visible côté projet) — juste loguée par l'appelant.
async function persistGeneratedFiles(
  task: AgentTaskRow,
  sandbox: SandboxProvider,
  sandboxHandle: SandboxHandle,
  output: Record<string, unknown>
): Promise<void> {
  const rawPaths = Array.isArray(output.files) ? (output.files as unknown[]).filter((f) => typeof f === "string") as string[] : [];
  // Les chemins viennent de la sortie d'un modèle — filtrés par le même
  // validateur anti path-traversal que l'écriture sandbox.
  const filePaths = rawPaths
    .map((p) => sanitizeProjectPath(p))
    .filter((p): p is string => p !== null);
  if (filePaths.length === 0) return;

  const { data: lastVersion } = await supabaseAdmin
    .from("project_versions")
    .select("version_number")
    .eq("project_id", task.project_id)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextVersionNumber = (lastVersion?.version_number ?? 0) + 1;

  const { data: version, error: versionError } = await supabaseAdmin
    .from("project_versions")
    .insert({
      project_id: task.project_id,
      version_number: nextVersionNumber,
      description: `Généré par l'agent "${task.agent_id}" (tâche ${task.id})`,
      created_by: task.agent_id ?? "system",
    })
    .select("id")
    .single();

  if (versionError || !version) {
    throw new Error(`création de project_versions échouée: ${versionError?.message}`);
  }

  for (const path of filePaths) {
    const content = await sandbox.readFile(sandboxHandle, path);
    const { error: fileError } = await supabaseAdmin.from("project_files").insert({
      project_id: task.project_id,
      version_id: version.id,
      path,
      content,
    });
    if (fileError) {
      console.error(`[worker] échec insertion project_files pour ${path}:`, fileError);
    }
  }

  await supabaseAdmin.from("projects").update({ current_version_id: version.id }).eq("id", task.project_id);
}

export async function executeTask(task: AgentTaskRow, workerId: string): Promise<void> {
  const sandbox = getSandboxProvider();
  const sandboxManager = getSandboxManager();
  let sandboxHandle: SandboxHandle | undefined;

  const heartbeat = setInterval(() => {
    supabaseAdmin
      .rpc("heartbeat_task", { p_task_id: task.id, p_worker_id: workerId })
      .then(({ error }) => {
        if (error) {
          console.error(`[worker] heartbeat échoué pour tâche ${task.id}:`, error);
        }
      });
  }, HEARTBEAT_INTERVAL_MS);

  try {
    // SandboxManager.ensure = persistance + réutilisation + restauration :
    // la même sandbox sert toutes les tâches d'un projet (developer écrit,
    // testing vérifie DANS la même sandbox), et si elle a expiré elle est
    // recréée puis restaurée depuis project_files (source de vérité).
    sandboxHandle = await sandboxManager.ensure(task.project_id);

    const reportProgress = async (percent: number) => {
      await supabaseAdmin.rpc("heartbeat_task", {
        p_task_id: task.id,
        p_worker_id: workerId,
        p_progress: percent,
      });
    };

    // sandboxHandle! est sûr dans runNewPath/runLegacyPath ci-dessous : les
    // deux closures ne sont appelées qu'après la ligne sandbox.create()
    // au-dessus, qui vient d'assigner sandboxHandle ou de lancer une
    // exception (auquel cas on n'atteint jamais ce point, catch plus bas).

    // Deux chemins d'exécution cohabitent volontairement (étape 4 du plan
    // de migration progressive) :
    //   - task.agent_id présent → nouveau système, AgentRegistry +
    //     runGenericAgent (un seul exécuteur générique, config-driven)
    //   - task.agent_id absent → ancien système, agents/index.ts (5 rôles
    //     câblés en dur) — reste actif tant que le nouveau chemin n'a pas
    //     prouvé qu'il fonctionne de bout en bout sur un cas réel.
    // Les deux chemins produisent un résultat de même forme
    // ({success, output, error}) pour que tout le reste (settlement,
    // onTaskSettled) soit identique quel que soit le chemin emprunté.
    const runNewPath = async () => {
      const definition = getAgentDefinition(task.agent_id!);
      // Contexte structuré transmis à l'agent : le prompt d'origine, le
      // livrable de l'étape précédente (summary du plan, fichiers écrits)
      // et les erreurs à corriger (corrections automatiques de la chaîne).
      // Sans ça, une tâche "fix" recevrait un contexte vide et le modèle
      // ne saurait pas QUOI corriger.
      const context = emptyTaskContext();
      if (typeof task.input.previousError === "string" && task.input.previousError.length > 0) {
        context.priorErrors.push(task.input.previousError);
      }
      if (typeof task.input.previousSummary === "string" && task.input.previousSummary.length > 0) {
        context.decisions.push(task.input.previousSummary);
      }
      const agentTask: AgentTask = {
        taskId: task.id,
        projectId: task.project_id,
        userId: task.user_id,
        parentTaskId: task.parent_task_id,
        agentId: definition.agentId,
        status: "running",
        objective:
          (task.input.objective as string | undefined) ??
          (task.input.userPrompt as string | undefined) ??
          task.type,
        context,
        result: null,
        error: null,
      };

      const result = await runGenericAgent({
        definition,
        task: agentTask,
        sandbox,
        sandboxHandle: sandboxHandle!,
        reportProgress,
      });

      return { success: result.success, output: result.output, error: result.error };
    };

    const runLegacyPath = async () => {
      const agent = getAgent(task.agent_role);
      return agent.run({
        projectId: task.project_id,
        taskId: task.id,
        userId: task.user_id,
        input: task.input,
        sandbox,
        sandboxHandle: sandboxHandle!,
        reportProgress,
      });
    };

    const result = await Promise.race([
      task.agent_id ? runNewPath() : runLegacyPath(),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new TaskTimeoutError()), MAX_TASK_DURATION_MS);
      }),
    ]);

    if (result.success) {
      const { error } = await supabaseAdmin.rpc("complete_task", {
        p_task_id: task.id,
        p_worker_id: workerId,
        p_result: result.output,
      });
      if (error) {
        console.error(`[worker] complete_task échoué pour tâche ${task.id}:`, error);
      } else {
        if (task.agent_id && sandboxHandle) {
          await persistGeneratedFiles(task, sandbox, sandboxHandle, result.output).catch((persistErr) => {
            console.error(`[worker] persistance des fichiers générés échouée pour tâche ${task.id}:`, persistErr);
          });
        }
        // Chaîne l'étape suivante si cette tâche fait partie d'une chaîne
        // de génération (voir orchestrator/chain.ts). Le résultat le plus
        // à jour (avec .result rempli) doit être relu pour transmettre le
        // bon contexte à l'étape suivante.
        await onTaskSettled({ ...task, result: result.output, status: "completed" }, true).catch((err) => {
          console.error(`[worker] onTaskSettled (succès) échoué pour tâche ${task.id}:`, err);
        });
      }
    } else {
      await settleFailure(task, workerId, result.error ?? "échec inconnu");
    }
  } catch (err) {
    // Erreur non gérée (bug agent, exception sandbox, timeout global...) :
    // on traite comme un échec de tâche, jamais un crash silencieux qui
    // laisserait le statut à 'running' indéfiniment.
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[worker] exception non gérée pour tâche ${task.id}:`, err);
    await settleFailure(task, workerId, message);
  } finally {
    clearInterval(heartbeat);
    if (sandboxHandle) {
      // RELEASE, pas destroy : la sandbox est arrêtée (ou laissée à
      // l'auto-stop Daytona) mais conservée pour la tâche suivante du
      // projet. La destruction n'a lieu qu'à la suppression du projet ou
      // au remplacement d'une sandbox en erreur (SandboxManager).
      await sandboxManager.release(sandboxHandle);
    }
  }
}
