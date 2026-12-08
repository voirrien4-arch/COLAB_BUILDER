import type { Agent, AgentContext, AgentResult } from "./types.js";

// ColabAI — rôle interne "Developer". Crée/modifie réellement les fichiers
// du projet dans la sandbox isolée. Ne touche jamais au système du worker
// directement : toute action passe par ctx.sandbox (SandboxProvider).
export const developerAgent: Agent = {
  role: "developer",

  async run(ctx: AgentContext): Promise<AgentResult> {
    await ctx.reportProgress(10);

    const plan = ctx.input.plan as Record<string, unknown> | undefined;
    if (!plan) {
      return {
        success: false,
        output: {},
        error: "developer_agent: aucun plan reçu de l'Architect Agent",
      };
    }

    // TODO : boucle réelle de génération de fichiers via ModelClient, puis
    // ctx.sandbox.writeFile(ctx.sandboxHandle, path, content) pour chaque
    // fichier généré. Squelette ici pour valider le flux worker complet.
    await ctx.sandbox.writeFile(
      ctx.sandboxHandle,
      "README.md",
      `# Projet généré par ColabAI\n\nProjet : ${ctx.projectId}\n`
    );

    await ctx.reportProgress(100);

    return {
      success: true,
      output: { filesWritten: ["README.md"] },
    };
  },
};
