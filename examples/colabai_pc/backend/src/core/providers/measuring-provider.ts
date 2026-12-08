import { randomUUID } from "node:crypto";
import type { Provider, CompletionRequest, ProviderCompletionResult, ProviderStreamChunk } from "./provider.js";
import { supabaseAdmin } from "../../db/supabase.js";

// ColabAI — enveloppe n'importe quel Provider pour mesurer et persister les
// métriques réelles de chaque appel (TTFT, durée, tokens, succès/erreur,
// retries) dans provider_calls. Alimente le futur ModelRouter (étape 8) avec
// des données mesurées, jamais des suppositions sur la vitesse d'un modèle.
//
// Usage : envelopper une seule fois au moment de la construction du
// provider (voir registry.ts), jamais à chaque appel — pour que
// providerId/modelId soient cohérents entre l'appel et la métrique enregistrée.

export interface MeasuredCallOptions {
  taskId?: string;
  agentId?: string;
  maxRetries?: number;
}

export class MeasuringProvider {
  constructor(private readonly inner: Provider) {}

  get providerId(): string {
    return this.inner.providerId;
  }

  /** Santé réelle du provider interne — mesurée, jamais supposée. */
  healthCheck() {
    return this.inner.healthCheck();
  }

  /** Catalogue réel des modèles si le provider interne sait le fournir. */
  async listModels(): Promise<string[]> {
    const inner = this.inner as unknown as { listModels?: () => Promise<string[]> };
    if (typeof inner.listModels !== "function") {
      throw new Error(`[${this.inner.providerId}] catalogue de modèles non supporté`);
    }
    return inner.listModels();
  }

  async complete(request: CompletionRequest, options: MeasuredCallOptions = {}): Promise<ProviderCompletionResult> {
    const requestId = randomUUID();
    const maxRetries = options.maxRetries ?? 0;
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const result = await this.inner.complete(request);

        await this.record({
          requestId,
          taskId: options.taskId,
          agentId: options.agentId,
          modelId: request.model,
          success: true,
          retryCount: attempt,
          ttftMs: result.ttftMs,
          totalDurationMs: result.totalDurationMs,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
        });

        return result;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt === maxRetries) {
          await this.record({
            requestId,
            taskId: options.taskId,
            agentId: options.agentId,
            modelId: request.model,
            success: false,
            error: lastError.message,
            retryCount: attempt,
            totalDurationMs: 0, // échec avant mesure fiable — pas de durée inventée
            inputTokens: 0,
            outputTokens: 0,
          });
        }
      }
    }

    throw lastError ?? new Error(`[${this.inner.providerId}] échec sans erreur capturée`);
  }

  /**
   * Streaming mesuré : délègue au provider interne, mesure TTFT et durée
   * totale réelles, et enregistre le résultat (succès ou erreur) exactement
   * comme complete(). Un stream interrompu en cours de route est enregistré
   * comme un échec — jamais comme un succès partiel silencieux.
   */
  async *stream(
    request: CompletionRequest,
    options: MeasuredCallOptions = {}
  ): AsyncIterable<ProviderStreamChunk> {
    const requestId = randomUUID();
    const start = Date.now();
    let ttftMs: number | undefined;
    let chunkCount = 0;

    try {
      for await (const chunk of this.inner.stream(request)) {
        if (chunk.delta && ttftMs === undefined) {
          ttftMs = Date.now() - start;
        }
        if (chunk.delta) chunkCount++;
        yield chunk;
        if (chunk.done) break;
      }

      await this.record({
        requestId,
        taskId: options.taskId,
        agentId: options.agentId,
        modelId: request.model,
        success: true,
        retryCount: 0,
        ttftMs,
        totalDurationMs: Date.now() - start,
        inputTokens: 0, // usage non fourni par le stream — 0 honnête, pas d'estimation
        outputTokens: 0,
      });
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      await this.record({
        requestId,
        taskId: options.taskId,
        agentId: options.agentId,
        modelId: request.model,
        success: false,
        error: `stream après ${chunkCount} chunk(s): ${error.message}`,
        retryCount: 0,
        ttftMs,
        totalDurationMs: Date.now() - start,
        inputTokens: 0,
        outputTokens: 0,
      });
      throw error;
    }
  }

  private async record(entry: {
    requestId: string;
    taskId?: string;
    agentId?: string;
    modelId: string;
    success: boolean;
    error?: string;
    retryCount: number;
    ttftMs?: number;
    totalDurationMs: number;
    inputTokens: number;
    outputTokens: number;
  }): Promise<void> {
    const { error: dbError } = await supabaseAdmin.from("provider_calls").insert({
      request_id: entry.requestId,
      task_id: entry.taskId ?? null,
      agent_id: entry.agentId ?? null,
      provider_id: this.inner.providerId,
      model_id: entry.modelId,
      success: entry.success,
      error: entry.error ?? null,
      retry_count: entry.retryCount,
      ttft_ms: entry.ttftMs ?? null,
      total_duration_ms: entry.totalDurationMs,
      input_tokens: entry.inputTokens,
      output_tokens: entry.outputTokens,
    });

    if (dbError) {
      // Un échec d'enregistrement de métrique ne doit JAMAIS faire échouer
      // l'appel modèle lui-même — juste un log, l'appelant a déjà sa réponse.
      console.error("[metrics] échec d'enregistrement provider_calls:", dbError);
    }
  }
}
