import type { Agent, AgentContext, AgentResult } from "./types.js";

// ColabAI — rôle interne "APK Builder". Deux modes :
//   - universal : configure l'APK générique préconstruit via un endpoint de
//     config (pas de rebuild Gradle) — rapide, pour la majorité des cas.
//   - custom : lance un vrai build Android/Capacitor à partir d'un template
//     préconfiguré (icône, package ID, permissions spécifiques).
export const apkBuilderAgent: Agent = {
  role: "apk_builder",

  async run(ctx: AgentContext): Promise<AgentResult> {
    await ctx.reportProgress(10);

    const mode = (ctx.input.mode as string | undefined) ?? "universal";

    if (mode === "universal") {
      // TODO : écrire la config dans app_configs / servir via GET /app-config/:project_id
      // pour que l'APK universel (déjà publié) récupère l'URL du projet.
      await ctx.reportProgress(100);
      return {
        success: true,
        output: { mode: "universal", config: { url: ctx.input.projectUrl ?? null } },
      };
    }

    if (mode === "custom") {
      // TODO : brancher le Build Worker séparé (Gradle/Capacitor) — ne doit
      // jamais tourner sur le même service que l'API Fastify (voir notes
      // d'infra : build APK = ressources trop lourdes pour Render standard).
      await ctx.reportProgress(100);
      return {
        success: false,
        output: { mode: "custom" },
        error: "apk_builder_agent: build worker Android non encore branché",
      };
    }

    return { success: false, output: {}, error: `apk_builder_agent: mode inconnu "${mode}"` };
  },
};
