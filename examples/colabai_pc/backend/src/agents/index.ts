import type { Agent } from "./types.js";
import type { AgentRole } from "../types/database.js";
import { architectAgent } from "./architect.js";
import { developerAgent } from "./developer.js";
import { researchAgent } from "./research.js";
import { testingAgent } from "./testing.js";
import { apkBuilderAgent } from "./apk-builder.js";

// ColabAI — registre central : un rôle → un agent. C'est l'orchestrateur qui
// décide quel rôle appeler pour une tâche donnée ; ce fichier ne fait que
// résoudre le rôle vers son implémentation.
const registry: Record<AgentRole, Agent> = {
  architect: architectAgent,
  developer: developerAgent,
  research: researchAgent,
  testing: testingAgent,
  apk_builder: apkBuilderAgent,
};

export function getAgent(role: AgentRole): Agent {
  const agent = registry[role];
  if (!agent) {
    throw new Error(`Aucun agent enregistré pour le rôle "${role}"`);
  }
  return agent;
}
