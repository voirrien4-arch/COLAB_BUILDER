import type {
  Provider,
  CompletionRequest,
  ProviderCompletionResult,
  ProviderStreamChunk,
  ProviderHealthStatus,
  ProviderMessage,
} from "./provider.js";
import { ProviderError, classifyHttpError } from "./openai-compatible.js";

// ColabAI — Provider pour Gemini via un proxy personnel de l'opérateur
// (contrat vérifié directement depuis le code source réel du proxy, pas
// deviné). Le proxy expose POST /api/ai avec un format question/context/
// system à plat — PAS un format chat multi-tour comme l'interface Provider
// l'attend. Ce fichier fait l'adaptation ; le reste de ColabAI ne voit
// jamais cette différence de format.
//
// Contrat vérifié du proxy (cbg-gemini-proxy, Express, server.js fourni par
// l'opérateur) :
//   POST {baseUrl}/api/ai
//   body    : { question: string (requis), context?: string, system?: string, expiresAt?: string(ISO) }
//   succès  : 200 { answer: string }
//   erreurs : 400 EMPTY_QUESTION · 410 INTEGRATION_EXPIRED · 429 RATE_LIMITED (20/min/IP)
//             500 GEMINI_API_KEY_NOT_CONFIGURED · 500 INTERNAL_ERROR
//             502 GEMINI_UPSTREAM_ERROR · 502 GEMINI_EMPTY_RESPONSE
//   auth    : AUCUNE — la clé Gemini réelle reste côté proxy, jamais transmise ici
//   modèle  : fixé côté proxy (GEMINI_MODEL), PAS paramétrable par requête —
//             le paramètre `model` de CompletionRequest est donc ignoré ici
//             et un avertissement est loggué s'il diffère de "auto"/"default"
//   stream  : NON supporté (le proxy appelle generateContent, pas streamGenerateContent)
//   cold start : hébergé sur Render free tier — jusqu'à ~50s après 15 min
//             d'inactivité ; le timeout par défaut ci-dessous en tient compte

export interface GeminiProxyConfig {
  baseUrl: string; // ex. "https://cbg-gemini-proxy.onrender.com" (sans /api/ai)
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 60_000; // couvre le cold start Render free tier (~50s) + marge

/**
 * Convertit le format chat (messages[]) attendu par l'interface Provider
 * commune vers le format plat (system/context/question) attendu par ce
 * proxy spécifique. Règles d'adaptation, documentées ici pour que le choix
 * ne soit pas mystérieux :
 *   - le(s) message(s) "system" sont concaténés → `system`
 *   - tous les messages sauf le dernier "user" deviennent le `context`
 *     (historique de conversation aplati en texte, faute de support natif
 *     multi-tour côté proxy)
 *   - le dernier message "user" devient `question`
 */
function toProxyPayload(messages: ProviderMessage[]): {
  question: string;
  context?: string;
  system?: string;
} {
  const systemParts = messages.filter((m) => m.role === "system").map((m) => m.content);
  const nonSystem = messages.filter((m) => m.role !== "system");

  if (nonSystem.length === 0) {
    throw new Error("GeminiProvider: aucun message user/assistant fourni — impossible de construire une question");
  }

  const lastUserIndex = [...nonSystem].reverse().findIndex((m) => m.role === "user");
  if (lastUserIndex === -1) {
    throw new Error("GeminiProvider: aucun message role=user trouvé pour servir de question");
  }
  const questionIndex = nonSystem.length - 1 - lastUserIndex;
  const question = nonSystem[questionIndex].content;

  const historyParts = nonSystem
    .slice(0, questionIndex)
    .map((m) => `[${m.role}] ${m.content}`);
  const trailingParts = nonSystem
    .slice(questionIndex + 1)
    .map((m) => `[${m.role}] ${m.content}`);
  const contextParts = [...historyParts, ...trailingParts];

  return {
    question,
    context: contextParts.length > 0 ? contextParts.join("\n") : undefined,
    system: systemParts.length > 0 ? systemParts.join("\n") : undefined,
  };
}

interface ProxySuccessResponse {
  answer: string;
}
interface ProxyErrorResponse {
  error: string;
}

export class GeminiProvider implements Provider {
  readonly providerId = "gemini";
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(config: GeminiProxyConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, "");
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async complete(request: CompletionRequest): Promise<ProviderCompletionResult> {
    if (request.model && !["auto", "default", "gemini"].includes(request.model)) {
      console.warn(
        `[gemini] modèle "${request.model}" demandé mais ignoré — ce proxy fixe le modèle côté serveur (GEMINI_MODEL), non paramétrable par requête.`
      );
    }

    const payload = toProxyPayload(request.messages);
    const start = Date.now();

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/ai`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new ProviderError(
          `[gemini] timeout après ${this.timeoutMs}ms — le proxy Render est peut-être en cold start (jusqu'à ~50s après inactivité), réessayer.`,
          null,
          true // timeout/cold start : transitoire
        );
      }
      throw new ProviderError(
        `[gemini] échec réseau vers le proxy: ${err instanceof Error ? err.message : String(err)}`,
        null,
        true
      );
    } finally {
      clearTimeout(timeout);
    }

    const totalDurationMs = Date.now() - start;

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as ProxyErrorResponse | null;
      const code = body?.error ?? `HTTP_${response.status}`;
      throw new ProviderError(
        `[gemini] proxy a renvoyé une erreur (${response.status} ${code})`,
        response.status,
        classifyHttpError(response.status)
      );
    }

    const data = (await response.json()) as ProxySuccessResponse;
    if (!data.answer) {
      throw new ProviderError("[gemini] réponse du proxy sans champ 'answer' exploitable", null, true);
    }

    // Le proxy ne renvoie aucune métrique de tokens (voir server.js analysé :
    // seul { answer } est retourné) — on ne peut pas inventer ces chiffres.
    // inputTokens/outputTokens restent à 0, explicitement, plutôt que de
    // laisser croire à une mesure réelle. Le TTFT n'est pas mesurable non
    // plus sans streaming : ttftMs reste absent (undefined), pas estimé.
    return {
      content: data.answer,
      inputTokens: 0,
      outputTokens: 0,
      totalDurationMs,
    };
  }

  async *stream(_request: CompletionRequest): AsyncIterable<ProviderStreamChunk> {
    // Non supporté par ce proxy (voir note de contrat en tête de fichier).
    // On ne simule PAS un faux streaming token-par-token à partir d'une
    // réponse complète — ça donnerait une fausse impression de TTFT bas.
    throw new Error(
      "[gemini] streaming non supporté par ce proxy (utilise generateContent, pas streamGenerateContent) — utiliser complete() à la place."
    );
    // eslint-disable-next-line no-unreachable
    yield { delta: "", done: true };
  }

  async healthCheck(): Promise<ProviderHealthStatus> {
    const start = Date.now();
    try {
      // Le proxy expose GET / → {status:"ok", service:"cbg-gemini-proxy"}
      // (vérifié dans server.js) — c'est un healthcheck du proxy lui-même,
      // PAS une garantie que GEMINI_API_KEY est valide côté proxy (cette
      // erreur-là ne se voit qu'au premier vrai appel à /api/ai).
      const response = await fetch(`${this.baseUrl}/`);
      const latencyMs = Date.now() - start;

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
}
