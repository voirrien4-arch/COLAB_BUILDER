import type { Agent, AgentContext, AgentResult } from "./types.js";

// ColabAI — rôle interne "Testing/Debug". Inspecte le projet, détecte la
// stack, exécute les vérifications ADAPTÉES dans la sandbox et rapporte des
// résultats réels (exit code, stdout, stderr) — jamais de statut simulé.
// En cas d'échec, le résultat est structuré pour que l'orchestrateur puisse
// renvoyer au Developer Agent un diagnostic exploitable.
//
// Détection de stack (§54 du cahier des charges : pas de "npm install" codé
// en dur pour tous les projets) :
//   - package.json présent → projet Node : install (best-effort), build,
//     tests — les exit codes réels décident
//   - sinon, index.html présent → site statique : vérification structurelle
//     minimale (présence du fichier, HTML non vide) — il n'y a rien à builder
//   - sinon → échec diagnostic : le projet ne ressemble à rien d'exécutable

async function fileExists(ctx: AgentContext, path: string): Promise<boolean> {
  try {
    await ctx.sandbox.readFile(ctx.sandboxHandle, path);
    return true;
  } catch {
    return false;
  }
}

async function verifyStaticSite(ctx: AgentContext): Promise<AgentResult> {
  const indexHtml = await ctx.sandbox.readFile(ctx.sandboxHandle, "index.html");
  const looksLikeHtml = /<html[\s>]/i.test(indexHtml) || /<!doctype html/i.test(indexHtml);

  if (!looksLikeHtml) {
    return {
      success: false,
      output: { stack: "static", file: "index.html" },
      error: "index.html existe mais ne ressemble pas à un document HTML valide",
    };
  }

  return {
    success: true,
    output: { stack: "static", checks: ["index.html présent et non vide"] },
  };
}

export const testingAgent: Agent = {
  role: "testing",

  async run(ctx: AgentContext): Promise<AgentResult> {
    await ctx.reportProgress(10);

    const hasPackageJson = await fileExists(ctx, "package.json");

    if (!hasPackageJson) {
      const hasIndexHtml = await fileExists(ctx, "index.html");
      await ctx.reportProgress(60);
      if (hasIndexHtml) {
        const result = await verifyStaticSite(ctx);
        await ctx.reportProgress(100);
        return result;
      }
      await ctx.reportProgress(100);
      return {
        success: false,
        output: { stack: "unknown" },
        error:
          "projet sans package.json ni index.html — aucune stack reconnue, rien à tester. Le Developer doit produire au moins un point d'entrée.",
      };
    }

    // Projet Node : installation des dépendances déclarées (best-effort —
    // un échec d'install sera de toute façon rattrapé par le build/test).
    await ctx.reportProgress(30);
    await ctx.sandbox.execute(ctx.sandboxHandle, "npm install", { timeoutMs: 10 * 60_000 });

    const buildResult = await ctx.sandbox.build(ctx.sandboxHandle);
    await ctx.reportProgress(60);

    if (buildResult.exitCode !== 0) {
      return {
        success: false,
        output: { stack: "node", build: buildResult },
        error: `build échoué (exit code ${buildResult.exitCode}): ${(buildResult.stdout || buildResult.stderr).slice(0, 500)}`,
      };
    }

    const testResult = await ctx.sandbox.test(ctx.sandboxHandle);
    await ctx.reportProgress(100);

    return {
      success: testResult.exitCode === 0,
      output: { stack: "node", build: buildResult, test: testResult },
      error:
        testResult.exitCode !== 0
          ? `tests échoués (exit code ${testResult.exitCode}): ${(testResult.stdout || testResult.stderr).slice(0, 500)}`
          : undefined,
    };
  },
};
