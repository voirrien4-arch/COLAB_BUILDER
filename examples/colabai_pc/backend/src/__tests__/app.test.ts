import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import type { FastifyInstance } from "fastify";

// ColabAI — tests d'intégration HTTP de l'app Fastify (via inject, sans
// réseau ni base). Couvre ce qui est testable sans Supabase : démarrage de
// l'app, health check, et la barrière d'authentification (aucune route
// protégée ne doit être accessible sans JWT valide).
//
// Les variables d'environnement sont posées AVANT l'import dynamique de
// l'app : lib/env.ts valide process.env au moment de son import.

let app: FastifyInstance;

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-pour-les-tests-uniquement";
  process.env.SANDBOX_PROVIDER = "mock";
  process.env.GEMINI_PROVIDER_ENABLED = "false";
  process.env.GENERIC_PROVIDER_ENABLED = "false";

  const { buildApp } = await import("../app.js");
  app = await buildApp();
});

after(async () => {
  await app.close();
});

test("GET /health — répond 200 avec le statut du service", async () => {
  const response = await app.inject({ method: "GET", url: "/health" });
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.status, "ok");
  assert.equal(body.service, "colabai-backend");
});

test("routes protégées sans token — 401 missing_authorization", async () => {
  const protectedRoutes: Array<[string, string]> = [
    ["GET", "/api/v1/projects"],
    ["POST", "/api/v1/projects"],
    ["GET", "/api/v1/credits"],
    ["GET", "/api/v1/credits/transactions"],
    ["GET", "/api/v1/tasks"],
    ["POST", "/api/v1/tasks"],
    ["POST", "/api/v1/tasks/generate"],
  ];

  for (const [method, url] of protectedRoutes) {
    const response = await app.inject({ method: method as "GET" | "POST", url });
    assert.equal(response.statusCode, 401, `${method} ${url} devrait exiger un token`);
    assert.equal(response.json().error, "missing_authorization");
  }
});

test("routes protégées avec token invalide — 401 invalid_token", async () => {
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/projects",
    headers: { authorization: "Bearer nimporte.quoi.ici" },
  });
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error, "invalid_token");
});

test("token avec algorithme non prévu — rejeté proprement (jamais accepté)", async () => {
  // alg "none" encodé : ne doit JAMAIS passer, même avec un payload valide.
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: "user-1", exp: 9999999999 })).toString("base64url");
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/projects",
    headers: { authorization: `Bearer ${header}.${payload}.` },
  });
  assert.equal(response.statusCode, 401);
});

test("route inconnue — 404", async () => {
  const response = await app.inject({ method: "GET", url: "/api/v1/nexiste-pas" });
  assert.equal(response.statusCode, 404);
});
