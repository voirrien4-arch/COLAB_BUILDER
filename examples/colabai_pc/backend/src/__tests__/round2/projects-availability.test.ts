import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import type { FastifyInstance } from "fastify";
import { SignJWT } from "jose";

// ColabAI — Phase 10 : corrections additives B1 (503 honnête liste projets
// sans base) et B3 (origines CORS de recette). Processus séparé, variables
// posées avant l'import dynamique de buildApp.

const PROJECT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const JWT_SECRET = "test-jwt-secret-round2";

let app: FastifyInstance;
let token: string;

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.DEV_STORAGE_MOCK = "true";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  process.env.SUPABASE_JWT_SECRET = JWT_SECRET;
  process.env.SANDBOX_PROVIDER = "mock";
  process.env.GENERIC_PROVIDER_ENABLED = "false";
  process.env.GEMINI_PROVIDER_ENABLED = "false";
  process.env.ALLOWED_ORIGINS = "http://localhost:5173";
  const { buildApp } = await import("../../app.js");
  app = await buildApp();
  token = await new SignJWT({ sub: USER_ID })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setExpirationTime("+2h")
    .sign(new TextEncoder().encode(JWT_SECRET));
});

after(async () => {
  await app.close();
});

test("B1 — GET /api/v1/projects sans token → 401 (gardée)", async () => {
  const res = await app.inject({ method: "GET", url: "/api/v1/projects" });
  assert.equal(res.statusCode, 401);
  assert.equal(res.json().error, "missing_authorization");
});

test("B1 — GET /api/v1/projects en repli sans base → 503 dependency_unavailable (plus 500)", async () => {
  const res = await app.inject({
    method: "GET",
    url: "/api/v1/projects",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.statusCode, 503);
  const body = res.json();
  assert.equal(body.error, "dependency_unavailable");
  assert.equal(body.detail, "supabase_unavailable");
  assert.equal(body.storage_mode, "dev-memory");
});

test("B3 — origine de recette http://127.0.0.1:3000 acceptée en préflight, credentials conservés", async () => {
  const res = await app.inject({
    method: "OPTIONS",
    url: "/api/v1/projects",
    headers: {
      origin: "http://127.0.0.1:3000",
      "access-control-request-method": "GET",
      "access-control-request-headers": "authorization,content-type",
    },
  });
  assert.ok([200, 204].includes(res.statusCode));
  assert.equal(res.headers["access-control-allow-origin"], "http://127.0.0.1:3000");
  assert.equal(res.headers["access-control-allow-credentials"], "true");
  assert.match(String(res.headers.vary ?? ""), /Origin/i);
});

test("B3 — origine inconnue refusée (pas d'ACAO, pas de wildcard)", async () => {
  const res = await app.inject({
    method: "OPTIONS",
    url: "/api/v1/projects",
    headers: {
      origin: "http://evil.example",
      "access-control-request-method": "GET",
    },
  });
  assert.notEqual(res.headers["access-control-allow-origin"], "*");
  assert.ok(!res.headers["access-control-allow-origin"] || res.headers["access-control-allow-origin"] !== "http://evil.example");
});
