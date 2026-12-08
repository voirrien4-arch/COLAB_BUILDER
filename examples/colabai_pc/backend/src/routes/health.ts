import type { FastifyInstance } from "fastify";
import { listActiveProviders, getProvider } from "../core/providers/registry.js";
import { circuitSnapshot } from "../core/providers/resilient.js";
import { storageMeta, sendDependencyUnavailable } from "../db/storage.js";

// ColabAI — santé du service.
// /health reste léger (load balancers) mais honnête : il dit "le process
// tourne", rien de plus. La vraie santé des providers est sur
// /health/providers, mesurée par un appel réel — jamais supposée. C'est la
// correction directe du problème historique "/health répondait 200 alors
// que les conversations échouaient".

// Cache court des checks providers (30 s) : un health check appelle déjà
// /v1/models chez le fournisseur, inutile de le marteler si la plateforme
// de déploiement sonde souvent.
const PROVIDER_CHECK_CACHE_MS = 30_000;
let providerCheckCache: { at: number; result: unknown } | null = null;

export async function healthRoutes(app: FastifyInstance) {
  app.get("/health", async () => {
    return {
      status: "ok",
      service: "colabai-backend",
      time: new Date().toISOString(),
      // Additif Round 2 : mode de stockage réel + fournisseurs actifs, sans
      // aucun appel sortant facturant (lecture d'état uniquement).
      ...storageMeta(),
      providers: {
        active: listActiveProviders(),
        circuits: circuitSnapshot(),
      },
    };
  });

  app.get("/health/providers", async (_request, reply) => {
    if (providerCheckCache && Date.now() - providerCheckCache.at < PROVIDER_CHECK_CACHE_MS) {
      return providerCheckCache.result;
    }

    const ids = listActiveProviders();
    const providers = await Promise.all(
      ids.map(async (id) => {
        const status = await getProvider(id).healthCheck();
        return { id, ...status };
      })
    );

    const allHealthy = providers.length > 0 && providers.every((p) => p.healthy);
    const result = {
      status: providers.length === 0 ? "no_provider_configured" : allHealthy ? "ok" : "degraded",
      providers,
      circuits: circuitSnapshot(),
      time: new Date().toISOString(),
    };
    providerCheckCache = { at: Date.now(), result };

    // 503 si aucun provider n'est sain : un sondeur externe doit le voir.
    if (!allHealthy) return reply.code(503).send(result);
    return result;
  });

  // GET /health/models — catalogue RÉEL du provider, récupéré depuis la
  // clé configurée (jamais une liste codée en dur). Sert à valider les IDs
  // avant de les activer dans les alias/fallbacks.
  app.get("/health/models", async (_request, reply) => {
    const ids = listActiveProviders();
    // Aucun fournisseur actif : ne jamais déclencher d'appel sortant ni
    // renvoyer un catalogue inventé. 503 honnête, documentée comme dépendance
    // manquante (redaction P0 sécurité).
    if (ids.length === 0) {
      return sendDependencyUnavailable(reply, "no_active_provider_configured", {
        configured_via: ["GENERIC_PROVIDER_ENABLED", "GEMINI_PROVIDER_ENABLED"],
      });
    }
    for (const id of ids) {
      try {
        const models = await getProvider(id).listModels();
        return { provider: id, models };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes("non supporté")) continue; // provider sans catalogue
        return reply.code(502).send({ error: "catalog_fetch_failed", message: message.slice(0, 200) });
      }
    }
    return sendDependencyUnavailable(reply, "catalog_unsupported", {
      providers: ids,
    });
  });
}
