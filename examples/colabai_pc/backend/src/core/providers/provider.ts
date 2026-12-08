// ColabAI — Provider : implémentation technique d'un fournisseur de modèle
// (Gemini, endpoint OpenAI-compatible, modèle local...). C'est la couche la
// plus basse de l'abstraction modèle. Ne pas confondre avec ModelClient
// (lib/model-client.ts) : un ModelClient encapsule UN modèle précis chez UN
// provider ; un Provider sait parler à PLUSIEURS modèles chez un même
// fournisseur et expose la primitive brute utilisée par les ModelClients.
//
// Hiérarchie : Provider (parle à un fournisseur) → ModelClient (un modèle
// précis chez ce provider) → Agent (un rôle qui utilise un ModelClient).

export interface ProviderMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ProviderCompletionResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
  stopReason?: string;
  // Métriques brutes pour le futur ModelRouter (étape 7/8) — mesurées ici,
  // à la source, jamais estimées ou supposées plus haut dans la pile.
  ttftMs?: number;
  totalDurationMs: number;
}

export interface ProviderStreamChunk {
  delta: string;
  done: boolean;
}

export interface ProviderHealthStatus {
  healthy: boolean;
  latencyMs?: number;
  error?: string;
}

export interface CompletionRequest {
  model: string;
  messages: ProviderMessage[];
  maxTokens?: number;
  temperature?: number;
}

export interface Provider {
  /** Identifiant stable du provider (ex. "gemini", "openai-compatible", "local"). */
  readonly providerId: string;

  complete(request: CompletionRequest): Promise<ProviderCompletionResult>;
  stream(request: CompletionRequest): AsyncIterable<ProviderStreamChunk>;

  /** Vérifie que le provider répond — utilisé par le Model Manager (étape 8/30
   * du cahier des charges) pour afficher un statut réel, jamais supposé. */
  healthCheck(): Promise<ProviderHealthStatus>;
}
