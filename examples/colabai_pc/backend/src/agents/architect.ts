import type { Agent, AgentContext, AgentResult } from "./types.js";

// ColabAI — rôle interne "Architect". Transforme la demande utilisateur en
// plan technique (pages, composants, dépendances, stratégie de déploiement).
// N'écrit pas de code : produit un plan que le Developer Agent consommera.
export const architectAgent: Agent = {
  role: "architect",

  async run(ctx: AgentContext): Promise<AgentResult> {
    await ctx.reportProgress(10);

    // TODO : appeler le ModelClient avec un system prompt "Architect" une
    // fois le modèle branché (voir lib/model-client.ts). Pour l'instant,
    // structure de retour attendue par le Developer Agent en aval.
    const plan = {
      pages: [],
      components: [],
      dependencies: [],
      database: {},
      auth: {},
      deploymentStrategy: "web+apk-optional",
    };

    await ctx.reportProgress(100);

    return {
      success: true,
      output: { plan },
    };
  },
};
