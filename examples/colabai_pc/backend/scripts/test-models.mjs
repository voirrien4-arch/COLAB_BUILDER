#!/usr/bin/env node
// ColabAI — validation RÉELLE du catalogue et des modèles du provider
// OpenAI-compatible configuré dans .env (point 2/3/12 du cahier des charges).
//
// Usage : npm run test:models
//
// Pour chaque modèle : un appel chat/completions court réel, avec mesure
// de latence et code d'erreur. AUCUN modèle n'est déclaré disponible sans
// avoir répondu. Respecte la casse exacte des IDs du catalogue.
// La clé API n'est jamais affichée.

import { config } from "dotenv";
config();

const BASE_RAW = process.env.GENERIC_PROVIDER_BASE_URL;
const API_KEY = process.env.GENERIC_PROVIDER_API_KEY;
const ENABLED = (process.env.GENERIC_PROVIDER_ENABLED ?? "").toLowerCase();

if (ENABLED !== "true" && ENABLED !== "1") {
  console.error("GENERIC_PROVIDER_ENABLED n'est pas true — rien à tester.");
  process.exit(1);
}
if (!BASE_RAW || !API_KEY) {
  console.error("GENERIC_PROVIDER_BASE_URL / GENERIC_PROVIDER_API_KEY manquants dans .env");
  process.exit(1);
}

// /v1 exactement une fois (même règle que core/providers/openai-compatible.ts)
let base = BASE_RAW.replace(/\/+$/, "");
if (!base.endsWith("/v1")) base = `${base}/v1`;

const headers = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${API_KEY}`,
};

const TIMEOUT_MS = 30_000;

async function fetchJson(url, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* corps non-JSON */ }
    return { status: res.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

// 1. Catalogue réel
console.log(`\n=== Catalogue ${base}/models ===`);
const catalog = await fetchJson(`${base}/models`, { headers });
if (catalog.status !== 200) {
  console.error(`Échec catalogue : HTTP ${catalog.status} — ${catalog.text.slice(0, 200)}`);
  process.exit(1);
}
const ids = (catalog.json?.data ?? []).map((m) => m.id).filter(Boolean);
console.log(`${ids.length} modèle(s) dans le catalogue :`);
for (const id of ids) console.log(`  - ${id}`);

// 2. Test individuel de chaque modèle
console.log(`\n=== Test de complétion individuel ===`);
const results = [];
for (const id of ids) {
  if (/embed/i.test(id)) {
    console.log(`  ${id.padEnd(28)} → ignoré (modèle d'embeddings, pas de chat)`);
    results.push({ id, status: "skipped_embedding" });
    continue;
  }
  const start = Date.now();
  const r = await fetchJson(`${base}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: id,
      messages: [{ role: "user", content: "Reply with exactly: COLABAI_MODEL_TEST_OK" }],
      max_tokens: 16,
      stream: false,
    }),
  });
  const latencyMs = Date.now() - start;
  const content = r.json?.choices?.[0]?.message?.content ?? "";
  const ok = r.status === 200 && typeof content === "string" && content.length > 0;
  results.push({ id, status: r.status, ok, latencyMs });
  console.log(
    `  ${id.padEnd(28)} → HTTP ${r.status} · ${String(latencyMs).padStart(6)} ms · ${ok ? "OK" : "ÉCHEC"}${ok ? ` · "${content.slice(0, 40)}"` : ` · ${r.text.slice(0, 120)}`}`
  );
}

// 3. Résumé — c'est CE tableau qui doit piloter les alias/fallbacks
const working = results.filter((r) => r.ok).map((r) => r.id);
console.log(`\n=== Résumé ===`);
console.log(`Modèles réellement fonctionnels (${working.length}) : ${working.join(", ") || "aucun"}`);
console.log(`\nSuggestion GENERIC_PROVIDER_DEFAULT_MODEL=${working[0] ?? "auto"}`);
console.log(`Suggestion GENERIC_PROVIDER_FALLBACK_MODELS=${working.slice(1).join(",")}`);
process.exit(working.length > 0 ? 0 : 2);
