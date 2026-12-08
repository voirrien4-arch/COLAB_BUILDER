import type {
  Provider,
  CompletionRequest,
  ProviderCompletionResult,
  ProviderStreamChunk,
  ProviderHealthStatus,
} from "./provider.js";

// ColabAI — Provider générique pour tout endpoint respectant le format
// /v1/chat/completions (standard largement adopté : OpenAI, et la plupart
// des passerelles/fournisseurs compatibles). Aucun fournisseur n'est nommé
// en dur ici : baseUrl, apiKey et modèle par défaut sont entièrement
// fournis par la configuration (voir core/providers/registry.ts), jamais
// codés en dur dans ce fichier. Le choix du endpoint réel appartient
// entièrement à l'opérateur de ColabAI au moment du déploiement.

export interface OpenAICompatibleConfig {
  providerId: string; // identifiant choisi par l'opérateur, ex. "primary-gateway"
  baseUrl: string; // ex. "https://api.openai.com" ou "https://api.exemple.com/v1"
  apiKey: string;
  defaultHeaders?: Record<string, string>;
  connectTimeoutMs?: number; // délai max pour obtenir les premiers octets
  totalTimeoutMs?: number; // délai max pour la réponse complète (hors stream)
}

/**
 * Erreur provider typée : le statut HTTP et la nature transitoire de
 * l'erreur pilotent la politique de retry/failover (core/providers/
 * resilient.ts). 401/403 ne sont JAMAIS retentés (clé/droits), 429/5xx/
 * timeouts/réseau le sont avec backoff.
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly retryable: boolean
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export function classifyHttpError(status: number): boolean {
  // retryable = erreur transitoire plausible ; 401/403 = droits → inutile
  // de retenter, 400/404/422 = requête invalide → idem.
  return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: { content?: string };
    finish_reason?: string;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

const DEFAULT_CONNECT_TIMEOUT_MS = 15_000;
const DEFAULT_TOTAL_TIMEOUT_MS = 120_000;

export class OpenAICompatibleProvider implements Provider {
  readonly providerId: string;
  private readonly baseUrl: string; // normalisée, contient /v1 exactement une fois
  private readonly apiKey: string;
  private readonly defaultHeaders: Record<string, string>;
  private readonly connectTimeoutMs: number;
  private readonly totalTimeoutMs: number;

  constructor(config: OpenAICompatibleConfig) {
    this.providerId = config.providerId;
    // La base URL doit contenir /v1 EXACTEMENT une fois. L'opérateur peut
    // configurer "https://hote" ou "https://hote/v1" (voire un slash final) :
    // dans tous les cas on aboutit à "<base>/v1" et on ajoute ensuite
    // "/chat/completions" ou "/models" — jamais de double /v1.
    let base = config.baseUrl.replace(/\/+$/, "");
    if (!base.endsWith("/v1")) base = `${base}/v1`;
    this.baseUrl = base;
    this.apiKey = config.apiKey;
    this.defaultHeaders = config.defaultHeaders ?? {};
    this.connectTimeoutMs = config.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
    this.totalTimeoutMs = config.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
  }

  private buildHeaders(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.apiKey}`,
      ...this.defaultHeaders,
    };
  }

  /**
   * fetch simple avec un délai global — utilisé pour les requêtes courtes
   * (/models : health check et catalogue). Les complétions et streams ont
   * leur propre logique de délais distincts dans complete()/stream().
   */
  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    totalMs: number
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), totalMs);

    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new ProviderError(
          `[${this.providerId}] délai dépassé (${totalMs} ms sans réponse)`,
          null,
          true // un timeout est transitoire par nature
        );
      }
      throw new ProviderError(
        `[${this.providerId}] erreur réseau: ${err instanceof Error ? err.message : String(err)}`,
        null,
        true // DNS/socket/reset : transitoire
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async throwForBadStatus(response: Response, op: string): Promise<never> {
    const bodyText = await response.text().catch(() => "");
    throw new ProviderError(
      `[${this.providerId}] ${op} échouée (HTTP ${response.status}): ${bodyText.slice(0, 500)}`,
      response.status,
      classifyHttpError(response.status)
    );
  }

  async complete(request: CompletionRequest): Promise<ProviderCompletionResult> {
    const start = Date.now();
    const controller = new AbortController();
    const connectTimer = setTimeout(() => controller.abort(), this.connectTimeoutMs);
    const totalTimer = setTimeout(() => controller.abort(), this.totalTimeoutMs);

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: this.buildHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          model: request.model,
          messages: request.messages,
          max_tokens: request.maxTokens,
          temperature: request.temperature,
          stream: false,
        }),
      });
      clearTimeout(connectTimer); // headers reçus : la connexion est établie
    } catch (err) {
      clearTimeout(connectTimer);
      clearTimeout(totalTimer);
      if (err instanceof ProviderError) throw err;
      if (err instanceof Error && err.name === "AbortError") {
        throw new ProviderError(`[${this.providerId}] délai dépassé sur complétion`, null, true);
      }
      throw new ProviderError(
        `[${this.providerId}] erreur réseau: ${err instanceof Error ? err.message : String(err)}`,
        null,
        true
      );
    }

    try {
      if (!response.ok) {
        await this.throwForBadStatus(response, "complétion");
      }

      let data: ChatCompletionResponse;
      try {
        data = (await response.json()) as ChatCompletionResponse;
      } catch {
        throw new ProviderError(`[${this.providerId}] JSON invalide dans la réponse`, null, true);
      }

      const choice = data.choices?.[0];
      const content = choice?.message?.content;
      if (!choice || typeof content !== "string" || content.length === 0) {
        throw new ProviderError(`[${this.providerId}] réponse vide ou sans choix exploitable`, null, true);
      }

      return {
        content,
        inputTokens: data.usage?.prompt_tokens ?? 0,
        outputTokens: data.usage?.completion_tokens ?? 0,
        stopReason: choice.finish_reason,
        totalDurationMs: Date.now() - start,
      };
    } finally {
      clearTimeout(totalTimer);
    }
  }

  async *stream(request: CompletionRequest): AsyncIterable<ProviderStreamChunk> {
    const controller = new AbortController();
    // En streaming, le timeout de connexion couvre l'attente du premier
    // octet ; ensuite le flux peut durer — on réarme le même délai entre
    // chunks (un flux qui se tait > connectTimeoutMs est considéré mort).
    let chunkTimer = setTimeout(() => controller.abort(), this.connectTimeoutMs);
    const rearm = () => {
      clearTimeout(chunkTimer);
      chunkTimer = setTimeout(() => controller.abort(), this.connectTimeoutMs);
    };

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: this.buildHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          model: request.model,
          messages: request.messages,
          max_tokens: request.maxTokens,
          temperature: request.temperature,
          stream: true,
        }),
      });
    } catch (err) {
      clearTimeout(chunkTimer);
      if (err instanceof Error && err.name === "AbortError") {
        throw new ProviderError(`[${this.providerId}] délai dépassé à l'ouverture du stream`, null, true);
      }
      throw new ProviderError(
        `[${this.providerId}] erreur réseau: ${err instanceof Error ? err.message : String(err)}`,
        null,
        true
      );
    }

    rearm();

    if (!response.ok) {
      clearTimeout(chunkTimer);
      await this.throwForBadStatus(response, "stream");
    }
    if (!response.body) {
      clearTimeout(chunkTimer);
      throw new ProviderError(`[${this.providerId}] stream sans corps de réponse`, null, true);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        let readResult: { done?: boolean; value?: Uint8Array };
        try {
          readResult = await reader.read();
        } catch (err) {
          if (err instanceof Error && err.name === "AbortError") {
            throw new ProviderError(
              `[${this.providerId}] stream interrompu (silence > ${this.connectTimeoutMs} ms)`,
              null,
              true
            );
          }
          throw new ProviderError(
            `[${this.providerId}] stream interrompu: ${err instanceof Error ? err.message : String(err)}`,
            null,
            true
          );
        }
        rearm();
        const { done, value } = readResult;
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;

          const payload = trimmed.slice("data:".length).trim();
          if (payload === "[DONE]") {
            yield { delta: "", done: true };
            return;
          }

          try {
            const parsed = JSON.parse(payload);
            const delta: string | undefined = parsed.choices?.[0]?.delta?.content;
            if (delta) {
              yield { delta, done: false };
            }
          } catch {
            // Ligne SSE non-JSON (keep-alive, commentaire...) — ignorée
            // silencieusement, ce n'est pas une erreur de flux.
          }
        }
      }
    } finally {
      clearTimeout(chunkTimer);
      reader.releaseLock();
    }

    yield { delta: "", done: true };
  }

  async healthCheck(): Promise<ProviderHealthStatus> {
    const start = Date.now();
    try {
      const response = await this.fetchWithTimeout(
        `${this.baseUrl}/models`,
        { headers: this.buildHeaders() },
        this.connectTimeoutMs
      );
      const latencyMs = Date.now() - start;
      await response.arrayBuffer().catch(() => undefined); // consomme le body

      if (!response.ok) {
        return { healthy: false, latencyMs, error: `HTTP ${response.status}` };
      }
      return { healthy: true, latencyMs };
    } catch (err) {
      return {
        healthy: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /**
   * Récupère le catalogue réel des modèles du fournisseur (GET /v1/models).
   * Utilisé par le script de validation des modèles — jamais supposé,
   * toujours mesuré depuis la clé configurée.
   */
  async listModels(): Promise<string[]> {
    const response = await this.fetchWithTimeout(
      `${this.baseUrl}/models`,
      { headers: this.buildHeaders() },
      this.connectTimeoutMs
    );
    if (!response.ok) {
      await this.throwForBadStatus(response, "liste des modèles");
    }
    const data = (await response.json()) as { data?: Array<{ id?: string }> };
    return (data.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === "string");
  }
}
