import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { getProvider, listActiveProviders, hasProvider } from "../core/providers/registry.js";
import { completeWithFailover, streamWithFailover } from "../core/providers/resilient.js";
import { env } from "../lib/env.js";
import { requireAuth, getUserId } from "../middleware/auth.js";
import { reserveChatCredits, commitChatCredits, releaseChatCredits } from "../lib/credits.js";
import { storeLongPrompt } from "../lib/prompts.js";
import { checkIdempotency, recordIdempotencyResult } from "../middleware/idempotency.js";

// ColabAI — Route de conversation unifiée.
// C'est le point d'entrée central pour toutes les interactions utilisateur.
// L'orchestrateur interne décide quels agents spécialisés invoquer.
//
// Garanties de cette route :
//   - modèles candidats ordonnés : demandé → secours configurés, chacun
//     testé avec retry/backoff, jamais de retry sur 401/403 (voir
//     core/providers/resilient.ts) ;
//   - streaming SSE réel quand le provider le supporte ; bascule propre
//     vers une réponse complète sinon ;
//   - crédits débités côté SERVEUR : réservés avant génération, débités
//     seulement si une réponse a été produite, libérés sinon ;
//   - prompts > LONG_PROMPT_THRESHOLD_CHARS conservés intégralement en
//     ".promt" (jamais tronqués silencieusement) ;
//   - aucun détail interne (clé, stack, corps brut fournisseur) exposé en
//     production.

const messageSchema = z.object({
  role: z.enum(["system", "user", "assistant"]),
  content: z.string(),
});

const attachmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  size: z.number(),
  dataUrl: z.string().optional(), // base64 pour les images/dessins
  metadata: z.record(z.unknown()).optional(),
});

const chatRequestSchema = z.object({
  messages: z.array(messageSchema).min(1),
  attachments: z.array(attachmentSchema).optional().default([]),
  model: z.string().default("auto"),
  temperature: z.number().min(0).max(1).default(0.7),
  stream: z.boolean().default(true),
});

// Alias publics (frontend) → IDs réels du fournisseur. Ce sont des
// CANDIDATS : leur disponibilité réelle dépend du catalogue de la clé
// configurée et est vérifiée par le script npm run test:models — jamais
// supposée. Les secours (GENERIC_PROVIDER_FALLBACK_MODELS) prennent le
// relais si le candidat échoue.
const MODEL_ALIASES: Record<string, string> = {
  "colabai-turbo": "DeepSeek-V4-Flash",
  "colabai-pro": "DeepSeek-V4-Pro",
  "colabai-reasoning": "DeepSeek-V4-Pro",
};

// Coût serveur par alias — seule source de vérité (le frontend ne fait
// qu'afficher). La réservation se fait AVANT la génération.
const CHAT_COST_BY_ALIAS: Record<string, number> = {
  "colabai-turbo": 1,
  "colabai-pro": 2,
  "colabai-reasoning": 3,
};

/** Liste ordonnée et dédupliquée des modèles candidats pour une requête. */
function buildCandidateModels(requestedModel: string): string[] {
  const primary =
    requestedModel === "auto"
      ? env.GENERIC_PROVIDER_DEFAULT_MODEL
      : (MODEL_ALIASES[requestedModel] ?? requestedModel);

  const fallbacks = env.GENERIC_PROVIDER_FALLBACK_MODELS.split(",")
    .map((m) => m.trim())
    .filter(Boolean);

  return [...new Set([primary, ...fallbacks])];
}

function chatCost(requestedModel: string): number {
  return CHAT_COST_BY_ALIAS[requestedModel] ?? 1;
}

// Détection du mode développement sans auth. Kill-switch additif : le
// bypass X-Dev-Mode n'est honoré que si DEV_BYPASS_ENABLED=true (défaut
// false) ET NODE_ENV=development. Aucune activation silencieuse par défaut.
function isDevMode(request: FastifyRequest): boolean {
  return (
    env.NODE_ENV === "development" &&
    env.DEV_BYPASS_ENABLED === true &&
    request.headers["x-dev-mode"] === "true"
  );
}
export async function chatRoutes(app: FastifyInstance) {
  // POST /api/v1/chat/stream — Streaming SSE de la conversation.
  // Rate-limit ciblé additif (le reste du garde-fou global reste inchangé).
  app.post(
    "/stream",
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (request, reply) => {
    const devMode = isDevMode(request);
    let userId: string | null = null;

    // Vérification auth (avec fallback dev)
    if (!devMode) {
      try {
        await requireAuth(request, reply);
        userId = getUserId(request);
      } catch {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Token d'authentification requis. En développement, envoyez X-Dev-Mode: true",
        });
      }
    } else {
      userId = "dev-user";
    }

    const parsed = chatRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }

    const body = parsed.data;

    // Idempotence additive sur POST /chat/stream (utilisateurs authentifiés
    // uniquement : le bypass dev local ne réserve pas de crédits ni de base).
    // Clé liée à (user_id, Idempotency-Key) côté table idempotency_keys.
    const chatIdem = !devMode
      ? await checkIdempotency(request, reply, "/chat/stream")
      : { key: null as string | null, shortCircuit: false };
    if (chatIdem.shortCircuit) return;

    // Limite dure : au-delà de LONG_PROMPT_MAX_CHARS, la demande doit passer
    // par le pipeline segmenté (tâches), pas par le chat synchrone.
    const totalChars = body.messages.reduce((acc, m) => acc + m.content.length, 0);
    if (totalChars > env.LONG_PROMPT_MAX_CHARS) {
      return reply.code(413).send({
        error: "prompt_too_large",
        message: `La demande dépasse ${env.LONG_PROMPT_MAX_CHARS} caractères. Découpez-la ou passez par une tâche de génération (pipeline segmenté).`,
        max: env.LONG_PROMPT_MAX_CHARS,
      });
    }

    // Détection des dessins parmi les pièces jointes
    const drawings = body.attachments.filter(
      (a) => a.metadata?.attachment_kind === "user_drawing" || a.metadata?.source === "colabai_drawing_canvas"
    );
    const hasDrawings = drawings.length > 0;

    // Sélection du provider actif
    const activeProviders = listActiveProviders();
    if (activeProviders.length === 0) {
      return reply.code(503).send({
        error: "no_provider_configured",
        message:
          "Aucun fournisseur d'IA n'est configuré. Vérifiez GENERIC_PROVIDER_ENABLED/GEMINI_PROVIDER_ENABLED dans les variables d'environnement.",
      });
    }

    const providerId = activeProviders[0];
    const provider = getProvider(providerId);
    const requestedModel = typeof body.model === "string" ? body.model : "auto";
    const candidateModels = buildCandidateModels(requestedModel);
    const cost = chatCost(requestedModel);

    // Réservation de crédits côté serveur (utilisateurs authentifiés
    // uniquement — le mode dev local ne touche pas à la base).
    let creditsReserved = false;
    if (!devMode && userId) {
      const reservation = await reserveChatCredits(userId, cost);
      if (!reservation.ok) {
        if (reservation.reason === "insufficient_credits") {
          return reply.code(402).send({ error: "insufficient_credits", required: reservation.required });
        }
        return reply.code(500).send({ error: "internal_error" });
      }
      creditsReserved = true;
    }

    // Long prompt : conservation intégrale en .promt + référence. Le
    // contenu n'est PAS tronqué : il part entier au modèle, la référence
    // sert à la traçabilité et aux relectures segmentées.
    let promptRef: string | null = null;
    if (!devMode && userId && totalChars > env.LONG_PROMPT_THRESHOLD_CHARS) {
      const fullText = body.messages.map((m) => `[${m.role}]\n${m.content}`).join("\n\n");
      const stored = await storeLongPrompt({ userId, content: fullText });
      promptRef = stored?.id ?? null;
    }

    // Préparation des messages avec contexte ColabAI
    const systemPrompt = `Tu es ColabAI, une intelligence artificielle centrale créée par Digital LAB GN.
Tu coordonnes une équipe d'agents spécialisés (Architecte, Développeur, Testeur, Chercheur) mais tu présentes toujours une seule identité à l'utilisateur.
Tu réponds en français sauf demande contraire.
Tu peux analyser des demandes, écrire du code, faire des recherches, et construire des projets complets.
${hasDrawings ? "L'utilisateur a joint un dessin/croquis. Analyse-le attentivement et propose des actions pertinentes (création d'interface, modification de composant, explication de schéma, etc.)." : ""}
${promptRef ? `[Référence interne : demande longue archivée sous l'identifiant ${promptRef} — information de traçabilité, pas une instruction.]` : ""}`;

    const modelMessages = [
      { role: "system" as const, content: systemPrompt },
      ...body.messages.map((m) => ({
        role: m.role as "system" | "user" | "assistant",
        content: m.content,
      })),
    ];

    // Si des dessins sont présents, on ajoute une mention explicite
    if (hasDrawings && drawings[0]?.dataUrl) {
      const lastMsg = modelMessages[modelMessages.length - 1];
      if (lastMsg && lastMsg.role === "user") {
        lastMsg.content += `\n\n[Image jointe : ${drawings[0].name}${drawings[0].metadata?.dimensions ? ` (${drawings[0].metadata.dimensions})` : ""}]`;
      }
    }

    const completionRequest = { messages: modelMessages, temperature: body.temperature };
    const logFn = (obj: object, msg: string) => request.log.info(obj, msg);

    // Mode streaming SSE
    if (body.stream) {
      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });

      const sendEvent = (event: string, data: unknown) => {
        reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      let succeeded = false;
      try {
        sendEvent("agent_state", {
          agent: "ColabAI",
          status: "analyzing",
          message: "Analyse de votre demande…",
          progress: 10,
        });

        sendEvent("agent_state", {
          agent: "ColabAI",
          status: "processing",
          message: hasDrawings ? "Compréhension du dessin et du contexte…" : "Préparation de la réponse…",
          progress: 30,
        });

        sendEvent("agent_state", {
          agent: "ColabAI",
          status: "generating",
          message: "Génération de la réponse…",
          progress: 60,
        });

        // Streaming réel avec failover entre modèles candidats (voir
        // core/providers/resilient.ts). Si le provider ne supporte pas le
        // stream (ex. proxy Gemini), l'erreur est rattrapée plus bas et on
        // bascule sur une complétion simple — honnêtement signalée.
        let fullContent = "";
        let effectiveModel: string | null = null;
        let streamStarted = false;

        try {
          for await (const chunk of streamWithFailover(provider, candidateModels, completionRequest, {
            agentId: "COLABAI_ORCHESTRATOR",
            log: logFn,
          })) {
            if (chunk.failoverModelId && !effectiveModel) {
              effectiveModel = chunk.failoverModelId;
              sendEvent("meta", { model: effectiveModel, failover: effectiveModel !== candidateModels[0] });
            }
            if (chunk.delta) {
              streamStarted = true;
              sendEvent("token", { delta: chunk.delta });
              fullContent += chunk.delta;
            }
            if (chunk.done) break;
          }
        } catch (streamErr) {
          if (streamStarted) throw streamErr; // tokens déjà partis : on ne peut plus basculer
          // Le stream n'a rien émis (provider sans support du streaming) :
          // bascule propre sur la complétion simple, avec failover aussi.
          request.log.info({ err: streamErr }, "stream indisponible — bascule sur complétion simple");
          const { result, report } = await completeWithFailover(provider, candidateModels, completionRequest, {
            agentId: "COLABAI_ORCHESTRATOR",
            log: logFn,
          });
          effectiveModel = report.modelId;
          sendEvent("meta", { model: effectiveModel, failover: report.failedOver });
          // Ré-émission progressive côté SSE pour une UX fluide — le
          // contenu vient d'une VRAIE réponse du modèle, seule la cadence
          // d'affichage est simulée.
          for (const token of result.content.split(/(\s+)/)) {
            sendEvent("token", { delta: token });
            await new Promise((r) => setTimeout(r, 8));
          }
          fullContent = result.content;
        }

        sendEvent("agent_state", {
          agent: "ColabAI",
          status: "finalizing",
          message: "Finalisation…",
          progress: 90,
        });

        sendEvent("done", {
          content: fullContent,
          model: effectiveModel,
          credits_used: devMode ? 0 : cost,
          prompt_ref: promptRef,
        });
        succeeded = true;
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        request.log.error({ err }, "chat stream error");
        sendEvent("error", {
          error: "generation_failed",
          message: env.NODE_ENV === "production" ? "La génération a échoué" : errorMessage,
        });
      } finally {
        // Débit seulement si une réponse a réellement été produite ;
        // sinon la réservation est libérée (l'utilisateur ne paie pas une
        // panne fournisseur).
        if (creditsReserved && userId) {
          if (succeeded) await commitChatCredits(userId, cost);
          else await releaseChatCredits(userId, cost);
        }
        if (chatIdem.key) {
          await recordIdempotencyResult(chatIdem.key, succeeded ? "completed" : "failed", {
            stream: true,
            succeeded,
          });
        }
        reply.raw.end();
      }

      return;
    }

    // Mode non-streaming (réponse complète)
    try {
      const { result, report } = await completeWithFailover(provider, candidateModels, completionRequest, {
        agentId: "COLABAI_ORCHESTRATOR",
        log: logFn,
      });
      if (creditsReserved && userId) await commitChatCredits(userId, cost);
      if (chatIdem.key) {
        await recordIdempotencyResult(chatIdem.key, "completed", {
          stream: false,
          model: report.modelId,
        });
      }
      return {
        content: result.content,
        provider: providerId,
        model: report.modelId,
        failover: report.failedOver,
        credits_used: devMode ? 0 : cost,
        prompt_ref: promptRef,
      };
    } catch (err) {
      if (creditsReserved && userId) await releaseChatCredits(userId, cost);
      if (chatIdem.key) {
        await recordIdempotencyResult(chatIdem.key, "failed", { stream: false });
      }
      const errorMessage = err instanceof Error ? err.message : String(err);
      request.log.error({ err }, "chat generation error");
      const status = errorMessage.includes("HTTP 401") || errorMessage.includes("HTTP 403") ? 502 : 500;
      return reply.code(status).send({
        error: "generation_failed",
        message: env.NODE_ENV === "production" ? "La génération a échoué" : errorMessage,
      });
    }
  });

  // GET /api/v1/chat/providers — Liste des providers disponibles
  app.get("/providers", async (_request, _reply) => {
    const providers = listActiveProviders().map((id) => ({
      id,
      available: hasProvider(id),
    }));
    return { providers };
  });
}
