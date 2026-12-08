import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { GeminiProvider } from "../gemini.js";

// ColabAI — tests de GeminiProvider contre le contrat vérifié du proxy
// (server.js fourni par l'opérateur, analysé ligne par ligne avant d'écrire
// ce provider). Utilise node:test (natif Node ≥18, aucune dépendance à
// installer) et mock global.fetch — pas d'appel réseau réel dans ces tests.
//
// NOTE HONNÊTE : ces tests n'ont pas pu être exécutés dans l'environnement
// de développement (pas d'accès réseau pour npm install/node --test ici).
// Ils sont écrits pour tourner via `node --test` une fois le projet installé
// localement ou en CI. À lancer avant tout déploiement en confiance.

function mockFetchOnce(response: { ok: boolean; status: number; json?: unknown; text?: string }) {
  return mock.fn(async () => ({
    ok: response.ok,
    status: response.status,
    json: async () => response.json,
    text: async () => response.text ?? "",
  })) as unknown as typeof fetch;
}

test("1. requête simple — construit bien le payload proxy (question/context/system)", async () => {
  let capturedBody: string | undefined;
  global.fetch = mock.fn(async (_url: string, init?: RequestInit) => {
    capturedBody = init?.body as string;
    return {
      ok: true,
      status: 200,
      json: async () => ({ answer: "réponse test" }),
    };
  }) as unknown as typeof fetch;

  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test" });
  await provider.complete({
    model: "auto",
    messages: [
      { role: "system", content: "Tu es un assistant." },
      { role: "user", content: "Bonjour ?" },
    ],
  });

  assert.ok(capturedBody);
  const parsed = JSON.parse(capturedBody!);
  assert.equal(parsed.question, "Bonjour ?");
  assert.equal(parsed.system, "Tu es un assistant.");
});

test("2. réponse normale — extrait bien 'answer' et mesure la durée", async () => {
  global.fetch = mockFetchOnce({ ok: true, status: 200, json: { answer: "42" } });

  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test" });
  const result = await provider.complete({ model: "auto", messages: [{ role: "user", content: "?" }] });

  assert.equal(result.content, "42");
  assert.equal(result.inputTokens, 0); // le proxy ne renvoie pas de compte de tokens — jamais inventé
  assert.equal(result.outputTokens, 0);
  assert.ok(result.totalDurationMs >= 0);
});

test("3. erreur HTTP — propage un message exploitant le code d'erreur du proxy", async () => {
  global.fetch = mockFetchOnce({ ok: false, status: 429, json: { error: "RATE_LIMITED" } });

  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test" });
  await assert.rejects(
    provider.complete({ model: "auto", messages: [{ role: "user", content: "?" }] }),
    /RATE_LIMITED/
  );
});

test("4. timeout — abandonne après timeoutMs et le signale clairement", async () => {
  global.fetch = mock.fn(async (_url: string, init?: RequestInit) => {
    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        reject(err);
      });
    });
  }) as unknown as typeof fetch;

  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test", timeoutMs: 50 });
  await assert.rejects(
    provider.complete({ model: "auto", messages: [{ role: "user", content: "?" }] }),
    /timeout/
  );
});

test("5. réponse invalide — rejette si 'answer' est absent plutôt que de retourner du vide silencieusement", async () => {
  global.fetch = mockFetchOnce({ ok: true, status: 200, json: {} });

  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test" });
  await assert.rejects(
    provider.complete({ model: "auto", messages: [{ role: "user", content: "?" }] }),
    /answer/
  );
});

test("6. absence de configuration — pas de messages user rejette avant tout appel réseau", async () => {
  // Mock volontairement incomplet (pas de .json/.text) : le test vérifie
  // justement que fetch n'est JAMAIS appelé, donc un mock qui planterait
  // s'il était invoqué est un signal supplémentaire que le test est correct.
  const fetchSpy = mock.fn();
  global.fetch = fetchSpy as unknown as typeof fetch;

  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test" });
  await assert.rejects(provider.complete({ model: "auto", messages: [] }));
  assert.equal(fetchSpy.mock.callCount(), 0); // aucun appel réseau gaspillé sur une requête invalide
});

test("7. streaming — refuse explicitement plutôt que de simuler un faux stream", async () => {
  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test" });
  const iterator = provider.stream({ model: "auto", messages: [{ role: "user", content: "?" }] });
  await assert.rejects(async () => {
    for await (const _chunk of iterator) {
      // ne devrait jamais itérer
    }
  }, /streaming non supporté/);
});

test("8. sélection du modèle — avertit sans planter si un modèle non pris en charge est demandé", async () => {
  global.fetch = mockFetchOnce({ ok: true, status: 200, json: { answer: "ok" } });
  const warnSpy = mock.method(console, "warn", () => {});

  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test" });
  const result = await provider.complete({
    model: "gemini-1.5-pro", // le proxy ignore ce paramètre, fixé côté serveur
    messages: [{ role: "user", content: "?" }],
  });

  assert.equal(result.content, "ok");
  assert.ok(warnSpy.mock.callCount() >= 1);
  warnSpy.mock.restore();
});

test("9. TTFT — non mesurable sans streaming, reste undefined plutôt qu'estimé", async () => {
  global.fetch = mockFetchOnce({ ok: true, status: 200, json: { answer: "ok" } });

  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test" });
  const result = await provider.complete({ model: "auto", messages: [{ role: "user", content: "?" }] });

  assert.equal(result.ttftMs, undefined);
});

test("10. durée totale — mesurée réellement autour de l'appel fetch", async () => {
  global.fetch = mock.fn(async () => {
    await new Promise((r) => setTimeout(r, 20));
    return { ok: true, status: 200, json: async () => ({ answer: "ok" }) };
  }) as unknown as typeof fetch;

  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test" });
  const result = await provider.complete({ model: "auto", messages: [{ role: "user", content: "?" }] });

  assert.ok(result.totalDurationMs >= 20);
});

test("11. comptage des tokens — explicitement à 0, jamais inventé (le proxy ne les fournit pas)", async () => {
  global.fetch = mockFetchOnce({ ok: true, status: 200, json: { answer: "ok" } });

  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test" });
  const result = await provider.complete({ model: "auto", messages: [{ role: "user", content: "?" }] });

  assert.equal(result.inputTokens, 0);
  assert.equal(result.outputTokens, 0);
});

test("healthCheck — reflète l'état réel du GET / du proxy", async () => {
  global.fetch = mockFetchOnce({ ok: true, status: 200, json: { status: "ok" } });

  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test" });
  const health = await provider.healthCheck();

  assert.equal(health.healthy, true);
  assert.ok(typeof health.latencyMs === "number");
});

test("healthCheck — signale un échec réseau sans lancer d'exception", async () => {
  global.fetch = mock.fn(async () => {
    throw new Error("ECONNREFUSED");
  }) as unknown as typeof fetch;

  const provider = new GeminiProvider({ baseUrl: "https://example-proxy.test" });
  const health = await provider.healthCheck();

  assert.equal(health.healthy, false);
  assert.match(health.error ?? "", /ECONNREFUSED/);
});
