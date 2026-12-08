import type { Agent, AgentContext, AgentResult } from "./types.js";

// ColabAI — rôle interne "Research". Recherche de la documentation externe
// pour informer le Developer Agent. Ne reçoit JAMAIS le code source complet
// du projet — uniquement la question technique extraite — pour limiter le
// risque de fuite de données vers des sites tiers.
//
// Garde-fou explicite : ce module ne doit jamais transmettre à un service
// externe des secrets d'infrastructure (service_role keys, tokens, mots de
// passe, JWT secrets, clés de paiement).

const FORBIDDEN_PATTERNS = [
  /service_role/i,
  /SUPABASE_SERVICE_ROLE_KEY/i,
  /sk-[a-zA-Z0-9]{20,}/, // motifs de clés API génériques
  /-----BEGIN[ A-Z]*PRIVATE KEY-----/,
];

function assertNoSecrets(query: string) {
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(query)) {
      throw new Error("research_agent: la requête contient un motif ressemblant à un secret — bloquée");
    }
  }
}

export const researchAgent: Agent = {
  role: "research",

  async run(ctx: AgentContext): Promise<AgentResult> {
    await ctx.reportProgress(10);

    const query = ctx.input.query as string | undefined;
    if (!query) {
      return { success: false, output: {}, error: "research_agent: aucune requête fournie" };
    }

    assertNoSecrets(query);

    // TODO : brancher un vrai outil de recherche web ici. Squelette pour
    // valider le flux ; ne fait aucun appel réseau réel pour l'instant.
    await ctx.reportProgress(100);

    return {
      success: true,
      output: { query, summary: "[recherche non encore branchée]" },
    };
  },
};
