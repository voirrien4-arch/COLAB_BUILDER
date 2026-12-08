// ColabAI — vocabulaire métier de l'architecture multi-agents (distinct du
// typage SQL brut dans types/database.ts, qui reste le miroir exact des
// tables). Ces types structurent comment Gemini (orchestrateur), les agents
// dynamiques et le TaskManager communiquent entre eux.

export type TaskExecutionStatus =
  | "queued"
  | "planning"
  | "running"
  | "waiting"
  | "handoff"
  | "testing"
  | "debugging"
  | "completed"
  | "failed"
  | "cancelled";

/**
 * Une unité de travail assignée à un agent. Correspond à une ligne
 * agent_tasks en base, mais porte le vocabulaire métier plutôt que les
 * noms de colonnes SQL — c'est ce que l'orchestrateur et les agents
 * manipulent en mémoire.
 */
export interface AgentTask {
  taskId: string;
  projectId: string;
  userId: string;
  parentTaskId: string | null;
  agentId: string; // référence un Agent du AgentRegistry, pas un rôle fixe
  status: TaskExecutionStatus;
  objective: string; // ce que l'agent doit accomplir, en langage naturel
  context: TaskContext;
  result: Record<string, unknown> | null;
  error: string | null;
}

/**
 * Contexte transmis à un agent pour accomplir sa tâche — inclut tout ce
 * qu'un handoff doit transporter pour que l'agent receveur ne reparte pas
 * de zéro (cahier des charges section 7).
 */
export interface TaskContext {
  filesModified: string[];
  requirements: string[];
  priorErrors: string[];
  decisions: string[];
  constraints: string[];
  // Extension libre pour des besoins spécifiques à un agent, sans casser
  // la forme commune ci-dessus.
  extra?: Record<string, unknown>;
}

export function emptyTaskContext(): TaskContext {
  return { filesModified: [], requirements: [], priorErrors: [], decisions: [], constraints: [] };
}

/**
 * Transfert explicite d'une tâche d'un agent à un autre, avec la raison et
 * le contexte accumulé. Enregistré pour observabilité (qui a fait quoi,
 * pourquoi) et pour que l'agent receveur reçoive tout ce qu'il faut.
 */
export interface Handoff {
  taskId: string;
  fromAgentId: string;
  toAgentId: string;
  reason: string;
  context: TaskContext;
  createdAt: string;
}
