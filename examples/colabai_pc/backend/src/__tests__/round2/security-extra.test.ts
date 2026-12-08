import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { SignJWT } from "jose";
// ColabAI — Round 2b (R2-D) : tests de sécurité additifs complémentaires.
// Complètent `security-bypass.test.ts` sans modifier aucun test existant.
// Harnais identique à `app.test.ts` : inject Fastify, aucune réseau réel.
// Principe d'honnêteté : chaque attente correspond à un comportement réel du
// code ; on ne simule pas un service (Supabase, fournisseur IA) absent.

let app: FastifyInstance;
let secretKey: Uint8Array;

async function signedToken(sub: string, options: { expired?: boolean; wrongSecret?: boolean } = {}) {
  const secret = options.wrongSecret
    ? new TextEncoder().encode("un-autre-secret-de-test-sans-rien-de-reel")
    : secretKey;
  const jwt = new SignJWT({ sub })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt();
  if (options.expired) {
    jwt.setExpirationTime(Math.floor(Date.now() / 1000) - 120);
  } else {
    jwt.setExpirationTime("+1h");
  }
  return jwt.sign(secret);
}

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-extra-round2b";
  process.env.SANDBOX_PROVIDER = "mock";
  process.env.GENERIC_PROVIDER_ENABLED = "false";
  process.env.GEMINI_PROVIDER_ENABLED = "false";
  // Repli mémoire autorisé pour les tests (aucune base réelle dans l'environnement).
  process.env.DEV_STORAGE_MOCK = "true";
  // Volontairement : DEV_BYPASS_ENABLED n'est PAS posé → défaut false.
  delete process.env.DEV_BYPASS_ENABLED;
  secretKey = new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET);

  const { buildApp } = await import("../../app.js");
  app = await buildApp();
});

after(async () => {
  await app.close();
});

test("Kill-switch : DEV_BYPASS_ENABLED est faux quand la variable est absente", async () => {
  const { env } = await import("../../lib/env.js");
  assert.equal(env.DEV_BYPASS_ENABLED, false);
});

test("POST /chat/stream avec X-Dev-Mode: true sans flag → 401 (bypass refusé par défaut)", async () => {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/chat/stream",
    headers: { "x-dev-mode": "true", "content-type": "application/json" },
    payload: { messages: [{ role: "user", content: "bonjour" }] },
  });
  assert.equal(response.statusCode, 401);
});

test("JWT malformé (1 segment, segments vides, typ non JWT) → 401 invalid_token", async () => {
  const cases: Array<[string, string]> = [
    ["token court", "Bearer abc"],
    ["segments vides", "Bearer .."],
  ];
  for (const [label, header] of cases) {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/projects",
      headers: { authorization: header },
    });
    assert.equal(response.statusCode, 401, label);
    assert.equal(response.json().error, "invalid_token", label);
  }
  // Header typ différent de JWT : refusé au décodage d'en-tête.
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "Refresh" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: "u", exp: 9999999999 })).toString("base64url");
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/projects",
    headers: { authorization: `Bearer ${header}.${payload}.` },
  });
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error, "invalid_token");
});

test("JWT HS256 signé avec la mauvaise clé → 401 invalid_token", async () => {
  const token = await signedToken("user-wrong-key", { wrongSecret: true });
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/projects",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error, "invalid_token");
});

test("JWT HS256 expiré → 401 invalid_token (exp vérifié par jwtVerify)", async () => {
  const token = await signedToken("user-expired", { expired: true });
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/projects",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error, "invalid_token");
});

test("GET /health/models sans provider actif → 503 dependency_unavailable (aucun appel sortant)", async () => {
  const models = await app.inject({ method: "GET", url: "/health/models" });
  assert.equal(models.statusCode, 503);
  assert.equal(models.json().error, "dependency_unavailable");
  assert.equal(models.json().detail, "no_active_provider_configured");

  const providers = await app.inject({ method: "GET", url: "/health/providers" });
  // 503 honnête : aucun provider sain ; corps sans liste de modèles exposée.
  assert.equal(providers.statusCode, 503);
  assert.deepEqual(providers.json().providers, []);
});

test("checkIdempotency sans en-tête Idempotency-Key → passe sans réserve (comportement existant conservé)", async () => {
  const { checkIdempotency } = await import("../../middleware/idempotency.js");
  const fakeRequest = { headers: {}, log: { warn() {}, error() {} } } as unknown as FastifyRequest;
  const fakeReply = {} as unknown as FastifyReply;
  const result = await checkIdempotency(fakeRequest, fakeReply, "/chat/stream");
  assert.equal(result.key, null);
  assert.equal(result.shortCircuit, false);
});

test("Validation Zod : POST /audit/events avec token valide mais corps vide → 400 invalid_body", async () => {
  const token = await signedToken("11111111-1111-1111-1111-111111111111");
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/audit/events",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    payload: {},
  });
  assert.equal(response.statusCode, 400);
  assert.equal(response.json().error, "invalid_body");
});

test("Validation Zod : POST /chat/stream sans messages → 400 invalid_body avant tout appel fournisseur", async () => {
  const token = await signedToken("22222222-2222-2222-2222-222222222222");
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/chat/stream",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    payload: { model: "auto" },
  });
  assert.equal(response.statusCode, 400);
  assert.equal(response.json().error, "invalid_body");
});

test("Journal audit additif : événement valide écrit en repli honnête (storage dev-memory, jamais présenté comme persistant)", async () => {
  const token = await signedToken("33333333-3333-3333-3333-333333333333");
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/audit/events",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    payload: {
      action: "budget.updated",
      resource_type: "project_budget",
      severity: "info",
      metadata: { source: "security-extra.test.ts" },
    },
  });
  assert.equal(response.statusCode, 201);
  const body = response.json();
  assert.equal(body.event.action, "budget.updated");
  assert.equal(body.storage, "dev-memory");
});
