import { ProviderError } from "./openai-compatible.js";
import type { MeasuringProvider } from "./measuring-provider.js";
import type { CompletionRequest, ProviderStreamChunk } from "./provider.js";

// ColabAI — sélection et remplacement centralisés des modèles (point 6 du
// cahier des charges). Une seule couche décide :
//   - du retry limité avec backoff sur les erreurs TRANSITOIRES uniquement
//     (429, 5xx, 524, timeout, réseau, réponse vide, JSON invalide) ;
//   - de l'absence de retry sur les erreurs de droits (401/403) — retenter
//     la même clé en boucle ne changerait rien ;
//   - du failover vers le modèle suivant de la liste après épuisement des
//     tentatives ;
//   - d'un circuit breaker par modèle : après MAX_FAILURES_BEFORE_OPEN
//     échecs consécutifs, le modèle est mis en refroidissement
//     (COOLDOWN_MS) puis testé à nouveau (half-open implicite : une seule
//     tentative est laissée passer pendant le refroidissement écoulé).
//
// Journalisation : provider, modèle, durée, code d'erreur, résultat du
// failover — JAMAIS de clé API, de prompt complet ni de donnée personnelle.

const MAX_RETRIES_PER_MODEL = 2; // 3 tentatives au total par modèle
const BACKOFF_BASE_MS = 500;
const MAX_FAILURES_BEFORE_OPEN = 3;
const COOLDOWN_MS = 60_000;

interface CircuitState {
  consecutiveFailures: number;
  openUntil: number; // timestamp ms ; 0 = circuit fermé
}

const circuits = new Map<string, CircuitState>();

function circuitFor(modelId: string): CircuitState {
  let c = circuits.get(modelId);
  if (!c) {
    c = { consecutiveFailures: 0, openUntil: 0 };
    circuits.set(modelId, c);
  }
  return c;
}

function isCircuitOpen(modelId: string): boolean {
  const c = circuitFor(modelId);
  return c.openUntil > Date.now();
}

function recordSuccess(modelId: string): void {
  const c = circuitFor(modelId);
  c.consecutiveFailures = 0;
  c.openUntil = 0;
}

function recordFailure(modelId: string): void {
  const c = circuitFor(modelId);
  c.consecutiveFailures++;
  if (c.consecutiveFailures >= MAX_FAILURES_BEFORE_OPEN) {
    c.openUntil = Date.now() + COOLDOWN_MS;
  }
}

function isRetryable(err: unknown): boolean {
  if (err instanceof ProviderError) return err.retryable;
  // Erreurs non typées (bug interne, etc.) : pas de retry aveugle.
  return false;
}

function errorStatus(err: unknown): number | null {
  return err instanceof ProviderError ? err.status : null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

type LogFn = (obj: object, msg: string) => void;
const noopLog: LogFn = () => {};

export interface ResilientCallOptions {
  agentId?: string;
  taskId?: string;
  log?: LogFn;
}

export interface FailoverReport {
  modelId: string; // modèle qui a finalement répondu
  attempts: Array<{ modelId: string; status: number | null; error: string }>;
  failedOver: boolean; // true si le modèle final n'est pas le premier demandé
}

/**
 * Complétion avec retry + failover sur une liste ordonnée de modèles
 * candidats. Le premier modèle qui répond gagne ; les erreurs de chaque
 * tentative sont consignées dans le rapport pour transparence.
 * Ne prétend JAMAIS qu'un secours a fonctionné : si tout échoue, lève
 * une erreur claire avec le détail des tentatives (sans secret).
 */
export async function completeWithFailover(
  provider: MeasuringProvider,
  modelIds: string[],
  request: Omit<CompletionRequest, "model">,
  options: ResilientCallOptions = {}
): Promise<{ result: Awaited<ReturnType<MeasuringProvider["complete"]>>; report: FailoverReport }> {
  const log = options.log ?? noopLog;
  const attempts: FailoverReport["attempts"] = [];
  let lastError: Error | null = null;

  for (const modelId of modelIds) {
    if (isCircuitOpen(modelId)) {
      log({ modelId }, "failover: modèle en refroidissement (circuit ouvert), ignoré");
      attempts.push({ modelId, status: null, error: "circuit_open" });
      continue;
    }

    for (let attempt = 0; attempt <= MAX_RETRIES_PER_MODEL; attempt++) {
      const start = Date.now();
      try {
        const result = await provider.complete(
          { ...request, model: modelId },
          { agentId: options.agentId, taskId: options.taskId }
        );
        recordSuccess(modelId);
        log(
          { modelId, durationMs: Date.now() - start, attempt, failedOver: attempts.length > 0 },
          "failover: complétion réussie"
        );
        return {
          result,
          report: { modelId, attempts, failedOver: attempts.length > 0 },
        };
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        const retryable = isRetryable(err);
        log(
          { modelId, status: errorStatus(err), retryable, attempt, durationMs: Date.now() - start },
          "failover: tentative échouée"
        );

        if (!retryable) {
          // 401/403/requête invalide : inutile de retenter CE modèle, et
          // 401/403 invalide probablement toute la liste (même clé) — on
          // sort immédiatement avec une erreur claire.
          recordFailure(modelId);
          attempts.push({ modelId, status: errorStatus(err), error: lastError.message.slice(0, 200) });
          if (errorStatus(err) === 401 || errorStatus(err) === 403) {
            throw lastError;
          }
          break; // modèle suivant
        }

        if (attempt === MAX_RETRIES_PER_MODEL) {
          recordFailure(modelId);
          attempts.push({ modelId, status: errorStatus(err), error: lastError.message.slice(0, 200) });
          break; // tentatives épuisées → modèle suivant
        }

        await sleep(BACKOFF_BASE_MS * 2 ** attempt + Math.floor(Math.random() * 200));
      }
    }
  }

  const summary = attempts.map((a) => `${a.modelId}: ${a.status ?? "réseau"}`).join(" · ");
  throw new Error(
    `Tous les modèles candidats ont échoué (${modelIds.length} testé(s)) — ${summary}. ` +
      `Dernière erreur : ${lastError?.message.slice(0, 200) ?? "inconnue"}`
  );
}

/**
 * Streaming avec failover. Contrainte honnête : le failover n'est possible
 * qu'AVANT le premier token — une fois des deltas émis vers le client, on
 * ne peut plus changer de modèle sans risquer de mélanger deux réponses.
 * Un stream qui meurt à 0 token est retenté sur le modèle suivant ; un
 * stream qui meurt après N tokens lève une erreur (le client affiche ce
 * qui a été reçu + l'erreur).
 */
export async function* streamWithFailover(
  provider: MeasuringProvider,
  modelIds: string[],
  request: Omit<CompletionRequest, "model">,
  options: ResilientCallOptions = {}
): AsyncGenerator<ProviderStreamChunk & { failoverModelId?: string }> {
  const log = options.log ?? noopLog;
  const attempts: FailoverReport["attempts"] = [];
  let lastError: Error | null = null;

  for (const modelId of modelIds) {
    if (isCircuitOpen(modelId)) {
      attempts.push({ modelId, status: null, error: "circuit_open" });
      continue;
    }

    let emittedAny = false;
    let signalled = false;
    try {
      for await (const chunk of provider.stream(
        { ...request, model: modelId },
        { agentId: options.agentId, taskId: options.taskId }
      )) {
        if (chunk.delta) emittedAny = true;
        // Le modèle effectif est signalé une fois, au premier token, pour
        // que le client sache si un secours a pris le relais.
        if (chunk.delta && !signalled) {
          signalled = true;
          yield { ...chunk, failoverModelId: modelId };
        } else {
          yield chunk;
        }
        if (chunk.done) {
          recordSuccess(modelId);
          return;
        }
      }
      recordSuccess(modelId);
      return;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      log({ modelId, status: errorStatus(err), emittedAny }, "failover: stream échoué");
      recordFailure(modelId);

      if (emittedAny) {
        // Des tokens sont déjà partis au client : pas de failover possible.
        throw lastError;
      }
      attempts.push({ modelId, status: errorStatus(err), error: lastError.message.slice(0, 200) });

      if (!isRetryable(err) && (errorStatus(err) === 401 || errorStatus(err) === 403)) {
        throw lastError; // droits : inutile d'essayer les autres modèles
      }
      // sinon : modèle suivant
    }
  }

  const summary = attempts.map((a) => `${a.modelId}: ${a.status ?? "réseau"}`).join(" · ");
  throw new Error(
    `Streaming impossible sur tous les modèles candidats — ${summary}. ` +
      `Dernière erreur : ${lastError?.message.slice(0, 200) ?? "inconnue"}`
  );
}

/** État instantané des circuits — exposé pour le diagnostic (/health). */
export function circuitSnapshot(): Record<string, { open: boolean; consecutiveFailures: number }> {
  const out: Record<string, { open: boolean; consecutiveFailures: number }> = {};
  for (const [modelId, c] of circuits) {
    out[modelId] = { open: c.openUntil > Date.now(), consecutiveFailures: c.consecutiveFailures };
  }
  return out;
}
