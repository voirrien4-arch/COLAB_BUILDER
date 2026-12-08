// ColabAI — point d'accès unique au modèle IA. Un seul modèle peut jouer
// plusieurs rôles (Architect, Developer, Research, Testing, APK Builder) en
// changeant simplement le system prompt. Cette interface reste stable même
// si le modèle/fournisseur change plus tard (Anthropic, OpenAI, Gemini,
// Qwen, Mistral, un modèle local...) — seule getModelClient() change,
// jamais les agents qui consomment ModelClient.

import type { MeasuringProvider } from "../core/providers/measuring-provider.js";
import { getProvider, hasProvider } from "../core/providers/registry.js";

export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ModelResponse {
  content: string;
  inputTokens: number;
  outputTokens: number;
  stopReason?: string;
}

export interface ModelStreamChunk {
  delta: string;
  done: boolean;
}

export interface StructuredOutputOptions<T> {
  schemaName: string;
  schemaDescription: string;
  // Validateur fourni par l'appelant (ex. un schéma Zod .parse) plutôt que
  // JSON Schema générique ici — garde l'interface simple, chaque agent sait
  // déjà quelle forme il attend et peut valider avec son propre outil.
  parse: (raw: unknown) => T;
}

export interface ModelClient {
  /** Complétion simple, réponse entière attendue avant retour. */
  generate(messages: ModelMessage[]): Promise<ModelResponse>;

  /** Complétion en streaming — pour un futur affichage progressif côté UI. */
  stream(messages: ModelMessage[]): AsyncIterable<ModelStreamChunk>;

  /**
   * Complétion avec sortie structurée validée. Utilisé par exemple par
   * l'Architect Agent pour obtenir un plan JSON fiable plutôt que du texte
   * libre à parser à la main.
   */
  structuredOutput<T>(messages: ModelMessage[], options: StructuredOutputOptions<T>): Promise<T>;
}

export class NotConfiguredModelClient implements ModelClient {
  async generate(): Promise<ModelResponse> {
    throw new Error(
      "ModelClient non configuré — aucun provider actif (vérifier GENERIC_PROVIDER_ENABLED ou GEMINI_PROVIDER_ENABLED dans .env)."
    );
  }

  async *stream(): AsyncIterable<ModelStreamChunk> {
    throw new Error("ModelClient non configuré — stream() indisponible.");
    yield { delta: "", done: true }; // rend le générateur syntaxiquement valide (jamais atteint)
  }

  async structuredOutput<T>(): Promise<T> {
    throw new Error("ModelClient non configuré — structuredOutput() indisponible.");
  }
}

/**
 * Implémentation réelle de ModelClient, qui délègue à un Provider du
 * registre (core/providers/registry.ts). C'est le pont entre le vocabulaire
 * "modèle" que voient les agents (generate/stream/structuredOutput) et le
 * vocabulaire "provider" bas niveau (complete/stream avec CompletionRequest).
 */
export class ProviderModelClient implements ModelClient {
  constructor(
    private readonly provider: MeasuringProvider,
    private readonly modelId: string,
    private readonly agentId?: string
  ) {}

  async generate(messages: ModelMessage[]): Promise<ModelResponse> {
    const result = await this.provider.complete(
      { model: this.modelId, messages },
      { agentId: this.agentId }
    );
    return {
      content: result.content,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      stopReason: result.stopReason,
    };
  }

  async *stream(messages: ModelMessage[]): AsyncIterable<ModelStreamChunk> {
    // MeasuringProvider expose désormais stream() avec métriques (TTFT,
    // durée, succès/échec) — le streaming mesuré est réel, pas simulé.
    for await (const chunk of this.provider.stream(
      { model: this.modelId, messages },
      { agentId: this.agentId }
    )) {
      yield { delta: chunk.delta, done: chunk.done };
    }
  }

  async structuredOutput<T>(messages: ModelMessage[], options: StructuredOutputOptions<T>): Promise<T> {
    // Pas de function-calling/JSON mode natif uniforme entre providers à ce
    // stade (OpenAICompatible et GeminiProvider n'exposent pas ça encore) —
    // on demande explicitement du JSON par prompt, puis on valide avec le
    // parseur fourni par l'appelant. Fragile par nature (dépend du modèle),
    // mais honnête : aucun provider actuel ne garantit un JSON Schema strict.
    const jsonInstruction: ModelMessage = {
      role: "system",
      content: `Réponds UNIQUEMENT avec un JSON valide correspondant à "${options.schemaName}" (${options.schemaDescription}). Pas de texte avant/après, pas de balises markdown \`\`\`.`,
    };

    const response = await this.generate([jsonInstruction, ...messages]);

    let raw: unknown;
    try {
      raw = JSON.parse(response.content);
    } catch {
      throw new Error(
        `structuredOutput: réponse du modèle non-JSON pour le schéma "${options.schemaName}": ${response.content.slice(0, 200)}`
      );
    }

    return options.parse(raw);
  }
}

export function getModelClient(agentId: string, providerId: string, modelId: string): ModelClient {
  if (!hasProvider(providerId)) {
    return new NotConfiguredModelClient();
  }
  return new ProviderModelClient(getProvider(providerId), modelId, agentId);
}
