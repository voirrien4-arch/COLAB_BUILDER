import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import type { FastifyInstance } from "fastify";

// ColabAI — Round 2 : sécurité additive (kill-switch bypass, JWT strict,
// observation honnête des providers). Aucun appel réseau : inject Fastify.

let app: FastifyInstance;

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-round2";
  process.env.SANDBOX_PROVIDER = "mock";
  process.env.GENERIC_PROVIDER_ENABLED = "false";
  process.env.GEMINI_PROVIDER_ENABLED = "false";
  process.env.DEV_BYPASS_ENABLED = "false";
  const { buildApp } = await import("../../app.js");
  app = await buildApp();
});

after(async () => {
  await app.close();
});

test("X-Dev-Mode ignoré quand DEV_BYPASS_ENABLED=false → 401", async () => {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/chat/stream",
    headers: { "x-dev-mode": "true", "content-type": "application/json" },
    payload: { messages: [{ role: "user", content: "bonjour" }], stream: false },
  });
  assert.equal(response.statusCode, 401);
  assert.ok(["missing_authorization", "unauthorized", "invalid_token"].includes(response.json().error));
});

test("JWT alg=none rejeté (aucun algorithme non prévu accepté)", async () => {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: "user-1", exp: 9999999999 })).toString("base64url");
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/projects",
    headers: { authorization: `Bearer ${header}.${payload}.` },
  });
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error, "invalid_token");
});

test("GET /health enrichi du mode de stockage et des providers actifs", async () => {
  const response = await app.inject({ method: "GET", url: "/health" });
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.status, "ok");
  assert.equal(typeof body.storage_mode, "string");
  assert.ok(Array.isArray(body.providers.active));
});

test("GET /health/models sans provider actif → 503 dependency_unavailable (aucun appel sortant)", async () => {
  const response = await app.inject({ method: "GET", url: "/health/models" });
  assert.equal(response.statusCode, 503);
  const body = response.json();
  assert.equal(body.error, "dependency_unavailable");
  assert.equal(body.detail, "no_active_provider_configured");
});

test("Routes protégées sans token → 401 missing_authorization (P0 additif)", async () => {
  for (const [method, url] of [
    ["GET", "/api/v1/notifications"],
    ["GET", "/api/v1/search?q=test"],
    ["GET", "/api/v1/audit/events"],
    ["POST", "/api/v1/exports/projects/11111111-1111-1111-1111-111111111111"],
  ] as const) {
    const response = await app.inject({ method, url });
    assert.equal(response.statusCode, 401, `${method} ${url} doit exiger un token`);
  }
});
