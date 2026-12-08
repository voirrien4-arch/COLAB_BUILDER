import Fastify from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { env } from "./lib/env.js";
import { registerRoutes } from "./routes/index.js";

// ColabAI — construction de l'app Fastify, séparée du démarrage du serveur
// pour pouvoir être réutilisée dans des tests d'intégration plus tard.
export async function buildApp() {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === "production" ? "info" : "debug",
      transport: env.NODE_ENV === "production" ? undefined : { target: "pino-pretty" },
      // Redaction additive (sécurité) : jamais de jeton, clé API, mot de
      // passe ou clé d'autorisation dans les logs, quel que soit l'objet
      // journalisé (requête, erreur, métrique fournisseur).
      redact: {
        paths: [
          "headers.authorization",
          "headers.apikey",
          "headers['x-api-key']",
          "*.apiKey",
          "*.api_key",
          "*.service_role_key",
          "*.password",
          "*.token",
          "*.access_token",
          "*.jwt_secret",
        ],
        censor: "[redacted]",
      },
    },
    trustProxy: true, // Render est derrière un proxy
  });

  await app.register(helmet, {
    // CSP gérée explicitement par route (voir routes/preview.ts) : l'API ne
    // sert que du JSON, la preview a besoin d'une politique sur mesure pour
    // les apps générées (scripts inline) — le défaut helmet serait soit trop
    // restrictif pour la preview, soit appliqué en double avec le nôtre.
    contentSecurityPolicy: false,
    // require-corp casserait les images/scripts externes des apps générées
    // servies par la preview.
    crossOriginEmbedderPolicy: false,
  });

  // Origines CORS. Production : uniquement la liste de ALLOWED_ORIGINS
  // (jamais de wildcard, credentials conservés). Développement : ajout
  // additif des origines Vite de recette si absentes de la variable —
  // 127.0.0.1:3000 n'est pas équivalent à localhost:3000 pour le navigateur.
  const configuredOrigins = env.ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean);
  const DEV_RECIPE_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"];
  const allowedOrigins =
    env.NODE_ENV === "production"
      ? configuredOrigins
      : Array.from(new Set([...configuredOrigins, ...DEV_RECIPE_ORIGINS]));
  await app.register(cors, {
    origin: allowedOrigins,
    credentials: true,
  });

  // Rate limit global — protection de base contre l'abus, avant même
  // d'arriver aux vérifications de crédits/auth applicatives.
  await app.register(rateLimit, {
    max: 100,
    timeWindow: "1 minute",
  });

  await registerRoutes(app);

  app.setErrorHandler((err: unknown, request, reply) => {
    request.log.error({ err }, "unhandled error");
    // err est typé unknown par Fastify ici — on extrait prudemment
    // statusCode/message sans jamais exposer d'internals en production.
    const anyErr = err as { statusCode?: number; message?: string };
    reply.code(anyErr.statusCode ?? 500).send({
      error: "internal_error",
      message: env.NODE_ENV === "production" ? "Une erreur est survenue" : (anyErr.message ?? "erreur inconnue"),
    });
  });

  return app;
}
