/** Module I (cahier §6-I) — contrats alignés sur `agent_tasks` backend. */

export type TaskStatus = "pending" | "running" | "completed" | "failed" | "cancelled";

export interface AgentTask {
  id: string;
  title: string;
  status: TaskStatus;
  /** ISO 8601 de création */
  createdAt: string;
  updatedAt?: string;
  /** 0–100, si le backend publie une progression */
  progress?: number;
  summary?: string;
  errorMessage?: string;
  agentName?: string;
}

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  pending: "En attente",
  running: "En cours",
  completed: "Réussie",
  failed: "Échouée",
  cancelled: "Annulée",
};
