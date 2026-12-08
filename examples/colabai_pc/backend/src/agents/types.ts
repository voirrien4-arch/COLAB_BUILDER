import type { AgentRole } from "../types/database.js";
import type { SandboxProvider, SandboxHandle } from "../sandbox/provider.js";

// ColabAI — contrat commun à tous les rôles d'agent. Tous les rôles utilisent
// le même modèle IA sous-jacent (voir lib/model-client.ts) ; seul le prompt/
// contexte change selon le rôle. C'est ce qui permet de garder "ColabAI"
// comme identité unique côté utilisateur, quel que soit le rôle qui agit.

export interface AgentContext {
  projectId: string;
  taskId: string;
  userId: string;
  input: Record<string, unknown>;
  sandbox: SandboxProvider;
  sandboxHandle: SandboxHandle;
  reportProgress: (percent: number) => Promise<void>;
}

export interface AgentResult {
  success: boolean;
  output: Record<string, unknown>;
  error?: string;
}

export interface Agent {
  role: AgentRole;
  run(ctx: AgentContext): Promise<AgentResult>;
}
