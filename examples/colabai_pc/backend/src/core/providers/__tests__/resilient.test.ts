import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { OpenAICompatibleProvider, ProviderError } from "../openai-compatible.js";
import { completeWithFailover, streamWithFailover, circuitSnapshot } from "../resilient.js";
import type { MeasuringProvider } from "../measuring-provider.js";
import type { CompletionRequest } from "../provider.js";

// Tests du failover et de la normalisation d'URL — sans réseau : le fetch
// global est remplacé par un stub contrôlé.

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("normalisation de la base URL (/v1 exactement une fois)", () => {
  const cases: Array<[string, string]> = [
    ["https://api.exemple.com", "https://api.exemple.com/v1/chat/completions"],
    ["https://api.exemple.com/", "https://api.exemple.com/v1/chat/completions"],
    ["https://api.exemple.com/v1", "https://api.exemple.com/v1/chat/completions"],
    ["https://api.exemple.com/v1/", "https://api.exemple.com/v1/chat/completions"],
  ];

  for (const [input, expected] of cases) {
    test(`${input} → ${expected}`, async () => {
      let calledUrl = "";
      globalThis.fetch = (async (url: unknown) => {
        calledUrl = String(url);
        return new Response(
          JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch;

      const provider = new OpenAICompatibleProvider({
        providerId: "test",
        baseUrl: input,
        apiKey: "cle-factice",
      });
      await provider.complete({ model: "m", messages: [{ role: "user", content: "hi" }] });
      assert.equal(calledUrl, expected);
      assert.ok(!calledUrl.includes("/v1/v1"), "jamais de double /v1");
    });
  }
});

describe("classification des erreurs", () => {
  test("401/403 non retryable, 429/5xx retryable", async () => {
    const statuses: Array<[number, boolean]> = [
      [401, false],
      [403, false],
      [400, false],
      [404, false],
      [429, true],
      [500, true],
      [524, true],
    ];
    for (const [status, retryable] of statuses) {
      globalThis.fetch = (async () =>
        new Response("erreur", { status })) as typeof fetch;
      const provider = new OpenAICompatibleProvider({
        providerId: "test",
        baseUrl: "https://api.exemple.com/v1",
        apiKey: "cle-factice",
      });
      try {
        await provider.complete({ model: "m", messages: [{ role: "user", content: "hi" }] });
        assert.fail("devait lever");
      } catch (err) {
        assert.ok(err instanceof ProviderError);
        assert.equal(err.status, status);
        assert.equal(err.retryable, retryable);
      }
    }
  });

  test("timeout → ProviderError retryable", async () => {
    globalThis.fetch = ((_url: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      })) as typeof fetch;

    const provider = new OpenAICompatibleProvider({
      providerId: "test",
      baseUrl: "https://api.exemple.com/v1",
      apiKey: "cle-factice",
      connectTimeoutMs: 50,
      totalTimeoutMs: 50,
    });
    try {
      await provider.complete({ model: "m", messages: [{ role: "user", content: "hi" }] });
      assert.fail("devait lever");
    } catch (err) {
      assert.ok(err instanceof ProviderError);
      assert.equal(err.retryable, true);
    }
  });
});

// Faux MeasuringProvider pour tester le failover sans réseau ni base.
function fakeProvider(behavior: (model: string) => Promise<string>): MeasuringProvider {
  return {
    providerId: "fake",
    complete: async (req: CompletionRequest) => {
      const content = await behavior(req.model);
      return { content, inputTokens: 1, outputTokens: 1, totalDurationMs: 1 };
    },
    stream: async function* () {
      yield { delta: "", done: true };
    },
  } as unknown as MeasuringProvider;
}

describe("failover centralisé", () => {
  beforeEach(() => {
    // Réinitialise les circuits entre tests en attendant le cooldown —
    // circuitSnapshot() est en lecture seule, on utilise des IDs de modèles
    // uniques par test pour éviter toute fuite d'état.
  });

  test("le premier modèle qui répond gagne", async () => {
    const provider = fakeProvider(async (model) => `réponse de ${model}`);
    const { result, report } = await completeWithFailover(
      provider,
      ["modele-a", "modele-b"],
      { messages: [{ role: "user", content: "hi" }] }
    );
    assert.equal(result.content, "réponse de modele-a");
    assert.equal(report.modelId, "modele-a");
    assert.equal(report.failedOver, false);
  });

  test("bascule sur le secours après échec transitoire du principal", async () => {
    const provider = fakeProvider(async (model) => {
      if (model === "modele-x") throw new ProviderError("HTTP 500", 500, true);
      return `réponse de ${model}`;
    });
    const { result, report } = await completeWithFailover(
      provider,
      ["modele-x", "modele-y"],
      { messages: [{ role: "user", content: "hi" }] }
    );
    assert.equal(result.content, "réponse de modele-y");
    assert.equal(report.failedOver, true);
    assert.ok(report.attempts.some((a) => a.modelId === "modele-x"));
  });

  test("401 interrompt immédiatement — pas de boucle de retries", async () => {
    let calls = 0;
    const provider = fakeProvider(async () => {
      calls++;
      throw new ProviderError("HTTP 401", 401, false);
    });
    await assert.rejects(
      completeWithFailover(provider, ["m1", "m2", "m3"], { messages: [{ role: "user", content: "hi" }] }),
      /401/
    );
    assert.equal(calls, 1, "une seule tentative : inutile de retenter une erreur de droits");
  });

  test("échec global → erreur claire listant les tentatives", async () => {
    const provider = fakeProvider(async () => {
      throw new ProviderError("HTTP 503", 503, true);
    });
    await assert.rejects(
      completeWithFailover(provider, ["m-a", "m-b"], { messages: [{ role: "user", content: "hi" }] }),
      /Tous les modèles candidats ont échoué/
    );
  });

  test("stream : failover possible avant le premier token", async () => {
    let attempt = 0;
    const provider = {
      providerId: "fake",
      stream: async function* (req: CompletionRequest) {
        attempt++;
        if (req.model === "s-1") throw new ProviderError("HTTP 502", 502, true);
        yield { delta: `ok-${req.model}`, done: false };
        yield { delta: "", done: true };
      },
    } as unknown as MeasuringProvider;

    const chunks: string[] = [];
    let signalled: string | undefined;
    for await (const chunk of streamWithFailover(provider, ["s-1", "s-2"], {
      messages: [{ role: "user", content: "hi" }],
    })) {
      if (chunk.delta) chunks.push(chunk.delta);
      if (chunk.failoverModelId) signalled = chunk.failoverModelId;
    }
    assert.deepEqual(chunks, ["ok-s-2"]);
    assert.equal(signalled, "s-2");
  });

  test("circuit breaker : les échecs consécutifs sont suivis par modèle", async () => {
    const provider = fakeProvider(async () => {
      throw new ProviderError("HTTP 500", 500, true);
    });
    for (let i = 0; i < 3; i++) {
      await assert.rejects(
        completeWithFailover(provider, ["modele-circuit-unique"], {
          messages: [{ role: "user", content: "hi" }],
        })
      );
    }
    const snapshot = circuitSnapshot();
    // Le modèle est suivi par le circuit breaker, avec des échecs comptés.
    assert.ok("modele-circuit-unique" in snapshot);
    assert.ok(snapshot["modele-circuit-unique"].consecutiveFailures >= 1);
  });
});
