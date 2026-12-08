import { OpenAICompatibleProvider } from "./openai-compatible.js";
import { GeminiProvider } from "./gemini.js";
import { MeasuringProvider } from "./measuring-provider.js";
import { env } from "../../lib/env.js";

// ColabAI — construit la liste des providers réellement actifs à partir de
// la configuration d'environnement. Aucun fournisseur n'est câblé en dur :
// si l'opérateur n'a pas configuré de clé pour un provider, il n'apparaît
// simplement pas dans le registre. Chaque provider est enveloppé dans un
// MeasuringProvider une seule fois, ici, pour que les métriques soient
// mesurées de façon uniforme sans dupliquer cette logique dans les agents.

const providers = new Map<string, MeasuringProvider>();

function buildProviders(): void {
  if (env.GENERIC_PROVIDER_ENABLED && env.GENERIC_PROVIDER_BASE_URL && env.GENERIC_PROVIDER_API_KEY) {
    const raw = new OpenAICompatibleProvider({
      providerId: env.GENERIC_PROVIDER_ID,
      baseUrl: env.GENERIC_PROVIDER_BASE_URL,
      apiKey: env.GENERIC_PROVIDER_API_KEY,
      connectTimeoutMs: env.GENERIC_PROVIDER_CONNECT_TIMEOUT_MS,
      totalTimeoutMs: env.GENERIC_PROVIDER_TOTAL_TIMEOUT_MS,
    });
    providers.set(env.GENERIC_PROVIDER_ID, new MeasuringProvider(raw));
  }

  if (env.GEMINI_PROVIDER_ENABLED && env.GEMINI_PROXY_BASE_URL) {
    const raw = new GeminiProvider({ baseUrl: env.GEMINI_PROXY_BASE_URL, timeoutMs: env.GEMINI_PROXY_TIMEOUT_MS });
    providers.set("gemini", new MeasuringProvider(raw));
  }
}

buildProviders();

export function getProvider(providerId: string): MeasuringProvider {
  const provider = providers.get(providerId);
  if (!provider) {
    throw new Error(
      `Provider "${providerId}" introuvable ou non configuré. Providers actifs : ${
        [...providers.keys()].join(", ") || "aucun"
      }`
    );
  }
  return provider;
}

export function listActiveProviders(): string[] {
  return [...providers.keys()];
}

export function hasProvider(providerId: string): boolean {
  return providers.has(providerId);
}
