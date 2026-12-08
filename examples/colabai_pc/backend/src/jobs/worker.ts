import { supabaseAdmin } from "../db/supabase.js";
import { env } from "../lib/env.js";
import { executeTask } from "./task-executor.js";

// ColabAI — worker séparé du serveur HTTP Fastify (voir server.ts pour l'API).
// Ce process poll la queue Postgres via claim_next_task() et exécute les
// tâches une par une. Pour scaler, on lance simplement plusieurs instances
// de ce process avec des WORKER_ID différents — le "for update skip locked"
// de claim_next_task garantit qu'elles ne se marchent jamais dessus.

let shuttingDown = false;

async function pollOnce(): Promise<boolean> {
  const { data, error } = await supabaseAdmin.rpc("claim_next_task", {
    worker_id: env.WORKER_ID,
  });

  if (error) {
    console.error("[worker] claim_next_task a échoué:", error);
    return false;
  }

  const task = data?.[0];
  if (!task) {
    return false; // rien à faire ce tour-ci
  }

  console.log(`[worker ${env.WORKER_ID}] tâche ${task.id} (${task.agent_role}/${task.type}) claim — exécution`);
  await executeTask(task, env.WORKER_ID);
  console.log(`[worker ${env.WORKER_ID}] tâche ${task.id} terminée`);

  return true;
}

async function loop() {
  console.log(`[worker ${env.WORKER_ID}] démarré — poll toutes les ${env.WORKER_POLL_INTERVAL_MS}ms`);

  while (!shuttingDown) {
    let claimedSomething = false;
    try {
      claimedSomething = await pollOnce();
    } catch (err) {
      console.error("[worker] erreur inattendue dans la boucle de poll:", err);
    }

    // Si on vient d'exécuter une tâche, on reboucle immédiatement pour
    // vérifier s'il y en a d'autres en attente ; sinon on attend l'intervalle.
    if (!claimedSomething) {
      await new Promise((resolve) => setTimeout(resolve, env.WORKER_POLL_INTERVAL_MS));
    }
  }

  console.log(`[worker ${env.WORKER_ID}] arrêté proprement`);
}

function handleShutdown(signal: string) {
  console.log(`[worker ${env.WORKER_ID}] signal ${signal} reçu — arrêt après la tâche en cours`);
  shuttingDown = true;
}

process.on("SIGTERM", () => handleShutdown("SIGTERM"));
process.on("SIGINT", () => handleShutdown("SIGINT"));

loop();
