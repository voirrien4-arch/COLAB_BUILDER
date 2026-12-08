import type { AgentRole } from "../types/database.js";

// ColabAI — barème de coûts. Seule cette fonction décide combien coûte une
// tâche ; le frontend ne fait qu'afficher ce que l'API lui renvoie après coup.
// À terme, ce barème peut varier par type de tâche, par plan d'abonnement,
// ou par consommation réelle de tokens (ajustement post-exécution via
// commit_credits avec un montant différent de la réservation initiale).

const BASE_COST_BY_ROLE: Record<AgentRole, number> = {
  architect: 5,
  developer: 8,
  research: 2,
  testing: 10,
  apk_builder: 20,
};

export function estimateTaskCost(role: AgentRole, _type: string): number {
  return BASE_COST_BY_ROLE[role];
}
