import assert from "node:assert/strict";
import { test, before, after, beforeEach } from "node:test";
import type { FastifyInstance } from "fastify";
import { SignJWT } from "jose";

// ColabAI — Round 2 : routes additives en repli DEV_STORAGE_MOCK.
// Chaque route répond 200/201 avec `storage: "dev-memory"` ; aucun envoi de
// donnée n'est présenté comme persistant en base.

const PROJECT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const JWT_SECRET = "test-jwt-secret-round2";

let app: FastifyInstance;
let token: string;

async function authHeaders(extra: Record<string, string> = {}) {
  return { authorization: `Bearer ${token}`, "content-type": "application/json", ...extra };
}

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.DEV_STORAGE_MOCK = "true";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  process.env.SUPABASE_JWT_SECRET = JWT_SECRET;
  process.env.SANDBOX_PROVIDER = "mock";
  process.env.GENERIC_PROVIDER_ENABLED = "false";
  process.env.GEMINI_PROVIDER_ENABLED = "false";
  const { buildApp } = await import("../../app.js");
  app = await buildApp();
  token = await new SignJWT({ sub: USER_ID })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setExpirationTime("+2h")
    .sign(new TextEncoder().encode(JWT_SECRET));
});

beforeEach(async () => {
  const { memoryReset } = await import("../../db/dev-memory-store.js");
  memoryReset();
});

after(async () => {
  await app.close();
});

test("B — mémoire projet : CRUD repli mémoire", async () => {
  let res = await app.inject({
    method: "GET",
    url: `/api/v1/projects/${PROJECT_ID}/memory`,
    headers: await authHeaders(),
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().storage, "dev-memory");

  res = await app.inject({
    method: "POST",
    url: `/api/v1/projects/${PROJECT_ID}/memory`,
    headers: await authHeaders(),
    payload: { content: "Le thème bleu est requis", status: "hypothesis", tags: ["ui"] },
  });
  assert.equal(res.statusCode, 201);
  const entry = res.json().entry;
  assert.equal(entry.status, "hypothesis");

  res = await app.inject({
    method: "PATCH",
    url: `/api/v1/projects/${PROJECT_ID}/memory/${entry.id}`,
    headers: await authHeaders(),
    payload: { status: "confirmed" },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().entry.status, "confirmed");

  res = await app.inject({
    method: "GET",
    url: `/api/v1/projects/${PROJECT_ID}/memory`,
    headers: await authHeaders(),
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().entries.length, 1);
});

test("C — checkpoints : création, 422 sans confirm, restauration", async () => {
  let res = await app.inject({
    method: "POST",
    url: `/api/v1/projects/${PROJECT_ID}/checkpoints`,
    headers: await authHeaders(),
    payload: { label: "Étape 1", manifest: [{ path: "index.html" }] },
  });
  assert.equal(res.statusCode, 201);
  const cp = res.json().checkpoint;

  res = await app.inject({
    method: "POST",
    url: `/api/v1/projects/${PROJECT_ID}/checkpoints/${cp.id}/restore`,
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.statusCode, 422);
  assert.equal(res.json().error, "confirmation_required");

  res = await app.inject({
    method: "POST",
    url: `/api/v1/projects/${PROJECT_ID}/checkpoints/${cp.id}/restore?confirm=true`,
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().restored, true);

  res = await app.inject({
    method: "GET",
    url: `/api/v1/projects/${PROJECT_ID}/checkpoints/${cp.id}/diff`,
    headers: await authHeaders(),
  });
  assert.equal(res.statusCode, 200);
  assert.ok("diff" in res.json());
});

test("D — estimateur de crédits : estimation sans débit", async () => {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/credits/estimate",
    headers: await authHeaders(),
    payload: { agent_role: "developer", count: 2 },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.estimation, true);
  assert.equal(body.charged, false);
  assert.equal(body.estimate, 16);
});

test("D — budgets : lecture défaut et écriture repli", async () => {
  let res = await app.inject({
    method: "GET",
    url: `/api/v1/budgets/${PROJECT_ID}`,
    headers: await authHeaders(),
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().budget.monthly_limit, 500);

  res = await app.inject({
    method: "PUT",
    url: `/api/v1/budgets/${PROJECT_ID}`,
    headers: await authHeaders(),
    payload: { monthly_limit: 800, warn_threshold: 75 },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().budget.monthly_limit, 800);
});

test("M — notifications : création, liste, lecture", async () => {
  let res = await app.inject({
    method: "POST",
    url: "/api/v1/notifications",
    headers: await authHeaders(),
    payload: { title: "Tâche terminée", level: "success", project_id: PROJECT_ID },
  });
  assert.equal(res.statusCode, 201);
  const note = res.json().notification;

  res = await app.inject({ method: "GET", url: "/api/v1/notifications", headers: await authHeaders() });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().unread, 1);

  res = await app.inject({
    method: "PATCH",
    url: `/api/v1/notifications/${note.id}/read`,
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.statusCode, 200);

  res = await app.inject({ method: "GET", url: "/api/v1/notifications", headers: await authHeaders() });
  assert.equal(res.json().unread, 0);
});

test("Recherche et export en repli (aucun secret dans le bundle)", async () => {
  let res = await app.inject({
    method: "GET",
    url: `/api/v1/search?q=bleu&project_id=${PROJECT_ID}`,
    headers: await authHeaders(),
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().storage, "dev-memory");

  res = await app.inject({
    method: "POST",
    url: `/api/v1/exports/projects/${PROJECT_ID}`,
    headers: await authHeaders(),
    payload: { format: "json" },
  });
  assert.equal(res.statusCode, 201);
  const job = res.json().job;

  res = await app.inject({ method: "GET", url: `/api/v1/exports/jobs/${job.id}`, headers: await authHeaders() });
  assert.equal(res.statusCode, 200);

  res = await app.inject({
    method: "GET",
    url: `/api/v1/exports/jobs/${job.id}/download`,
    headers: await authHeaders(),
  });
  assert.equal(res.statusCode, 200);
  const raw = JSON.stringify(res.json());
  assert.equal(/api[_-]?key|secret|password|authorization/i.test(raw), false);
});

test("I — centre des tâches agrégat zéro ; événements honnêtes sans base", async () => {
  const center = await app.inject({ method: "GET", url: "/api/v1/tasks/center", headers: await authHeaders() });
  assert.equal(center.statusCode, 200);
  assert.equal(center.json().queue, "dev-memory");
  assert.equal(center.json().counts.pending, 0);

  const events = await app.inject({
    method: "GET",
    url: `/api/v1/tasks/33333333-3333-3333-3333-333333333333/events`,
    headers: await authHeaders(),
  });
  assert.equal(events.statusCode, 503);
  assert.equal(events.json().error, "dependency_unavailable");
});

test("R — journal d'audit additif repli mémoire", async () => {
  let res = await app.inject({
    method: "POST",
    url: "/api/v1/audit/events",
    headers: await authHeaders(),
    payload: { action: "project.delete", resource_type: "project", project_id: PROJECT_ID, metadata: { demo: true } },
  });
  assert.equal(res.statusCode, 201);

  res = await app.inject({ method: "GET", url: "/api/v1/audit/events", headers: await authHeaders() });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().events.length, 1);
});
