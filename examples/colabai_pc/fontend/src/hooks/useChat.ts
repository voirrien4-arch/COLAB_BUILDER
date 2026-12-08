import { useCallback, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useApp } from '@/lib/app-context';
import { MODEL_COSTS, MODEL_LABELS } from '@/lib/models';
import { ColabEngine, type EngineEvent } from '@/lib/aiEngine';
import type { Attachment, Conversation, Message, ToolBlock } from '@/types';
import { uiBlip } from '@/lib/speech';
import { getCredits, isAuthenticated } from '@/lib/api';
import { describeApiError } from '@/lib/errorReport';

export interface ChatErrorState {
  code: string;
  message: string;
  retryable: boolean;
}

export type Phase = 'thinking' | 'searching' | 'coding' | 'agents' | null;

export function useChat(onNeedCredits: () => void) {
  const { state, dispatch } = useApp();
  const [isGenerating, setIsGenerating] = useState(false);
  const [phase, setPhase] = useState<Phase>(null);
  const [draft, setDraft] = useState<Message | null>(null); // message assistant en cours
  const [lastError, setLastError] = useState<ChatErrorState | null>(null);
  const engineRef = useRef<ColabEngine | null>(null);
  const draftRef = useRef<Message | null>(null);
  const convRef = useRef<Conversation | null>(null);
  // Dernière demande conservée pour le bouton « Réessayer » (brouillon et pièces gardés).
  const lastRequestRef = useRef<{ text: string; attachments: Attachment[] } | null>(null);

  const activeConversation = state.conversations.find(c => c.id === state.activeConversationId) || null;

  const patchDraft = useCallback((fn: (m: Message) => Message) => {
    if (!draftRef.current) return;
    draftRef.current = fn(draftRef.current);
    setDraft({ ...draftRef.current });
  }, []);

  const handleEvent = useCallback((e: EngineEvent) => {
    switch (e.type) {
      case 'phase':
        setPhase(e.phase);
        break;
      case 'text':
        patchDraft(m => ({ ...m, content: m.content + e.delta, streaming: true }));
        break;
      case 'search':
        patchDraft(m => ({
          ...m,
          blocks: [...(m.blocks || []), { id: crypto.randomUUID(), kind: 'search', search: { query: e.query, results: e.results, status: 'done' } }],
        }));
        break;
      case 'code':
        patchDraft(m => ({
          ...m,
          blocks: [...(m.blocks || []), { id: crypto.randomUUID(), kind: 'code', code: e.execution }],
        }));
        break;
      case 'code_update':
        patchDraft(m => ({
          ...m,
          blocks: (m.blocks || []).map(b => (b.kind === 'code' && b.code?.status === 'running' ? { ...b, code: e.execution } : b)),
        }));
        break;
      case 'agents':
        patchDraft(m => ({
          ...m,
          blocks: [...(m.blocks || []), { id: crypto.randomUUID(), kind: 'agents', agents: e.tasks }],
        }));
        break;
      case 'agent_update':
        patchDraft(m => ({
          ...m,
          blocks: (m.blocks || []).map(b => {
            if (b.kind !== 'agents' || !b.agents) return b;
            return {
              ...b,
              agents: b.agents.map(a => {
                if (a.id !== e.taskId) return a;
                return { ...a, ...e.patch, logs: e.log ? [...a.logs, e.log] : a.logs };
              }),
            };
          }),
        }));
        break;
      case 'project':
        patchDraft(m => {
          const blocks = m.blocks || [];
          const existing = blocks.find(b => b.kind === 'project');
          if (existing) {
            return {
              ...m,
              blocks: blocks.map(b => b.kind === 'project' ? { ...b, project: { name: e.name, files: e.files.length ? e.files : b.project?.files || [], status: b.project?.status || 'running' } } : b),
            };
          }
          return { ...m, blocks: [...blocks, { id: crypto.randomUUID(), kind: 'project', project: { name: e.name, files: e.files, status: 'running' } }] };
        });
        break;
      case 'project_update':
        patchDraft(m => ({
          ...m,
          blocks: (m.blocks || []).map(b => {
            if (b.kind !== 'project' || !b.project) return b;
            return { ...b, project: { ...b.project, files: b.project.files.map(f => f.name === e.file ? { ...f, ...e.patch } : f) } };
          }),
        }));
        break;
      case 'project_status':
        patchDraft(m => ({
          ...m,
          blocks: (m.blocks || []).map(b => {
            if (b.kind === 'project' && b.project) return { ...b, project: { ...b.project, status: e.status } };
            if (b.kind === 'agents' && b.agents && (e.status === 'stopped')) {
              return { ...b, agents: b.agents.map(a => a.status === 'running' || a.status === 'waiting' ? { ...a, status: 'stopped' as const } : a) };
            }
            return b;
          }),
        }));
        break;
      case 'quiz':
        patchDraft(m => ({
          ...m,
          blocks: [...(m.blocks || []), { id: crypto.randomUUID(), kind: 'quiz', quiz: e.quiz }],
        }));
        break;
      case 'agent_state':
        patchDraft(m => ({
          ...m,
          agentStates: [...(m.agentStates || []), e.state],
        }));
        break;
      case 'error': {
        // Erreur réelle : affichée dans le message, jamais masquée ; toast FR
        // compréhensible et état « réessaierable » exposé à l'UI.
        const friendly = describeApiError(null, e.code, e.message);
        setLastError({ code: e.code, message: friendly.description, retryable: friendly.retryable });
        toast.error(friendly.title, { description: friendly.description });
        patchDraft(m => ({
          ...m,
          content:
            m.content ||
            (e.code === 'insufficient_credits'
              ? '⚠️ Crédits insuffisants côté serveur. Rechargez votre solde pour continuer.'
              : `⚠️ La génération a échoué : ${friendly.description}`),
          streaming: false,
        }));
        break;
      }
      case 'done':
        break;
    }
  }, [patchDraft]);

  const sendMessage = useCallback(async (text: string, attachments?: Attachment[], done?: (ok: boolean) => void) => {
    const trimmed = text.trim();
    if (!trimmed && !attachments?.length) return;
    if (isGenerating) return;
    const readyAttachments = attachments?.filter(a => a.status === 'done') ?? [];
    lastRequestRef.current = { text: trimmed, attachments: readyAttachments };
    setLastError(null);

    const cost = MODEL_COSTS[state.settings.model];
    if (state.credits < cost) {
      onNeedCredits();
      done?.(false);
      return;
    }

    uiBlip(700, 0.06, state.settings.sounds);
    dispatch({ type: 'SPEND_CREDITS', amount: cost, label: `Message · ${MODEL_LABELS[state.settings.model]}` });

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: trimmed,
      attachments: readyAttachments,
      createdAt: Date.now(),
    };

    let conv = activeConversation;
    if (!conv) {
      conv = {
        id: crypto.randomUUID(),
        title: trimmed.slice(0, 48) || 'Fichiers joints',
        messages: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      dispatch({ type: 'SET_ACTIVE', id: conv.id });
    }
    conv = { ...conv, messages: [...conv.messages, userMsg], updatedAt: Date.now() };
    dispatch({ type: 'UPSERT_CONVERSATION', conversation: conv });
    convRef.current = conv;

    const assistantMsg: Message = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: '',
      streaming: true,
      blocks: [],
      creditsUsed: cost,
      model: MODEL_LABELS[state.settings.model],
      createdAt: Date.now(),
    };
    draftRef.current = assistantMsg;
    setDraft(assistantMsg);
    setIsGenerating(true);

    const engine = new ColabEngine(handleEvent, state.settings);
    engineRef.current = engine;
    await engine.run(trimmed, userMsg.attachments);
    const failed = engine.failed;

    // Si la génération a échoué côté backend, les crédits locaux dépensés
    // à l'envoi sont remboursés — l'utilisateur ne paie jamais une panne.
    if (failed) {
      dispatch({ type: 'ADD_CREDITS', amount: cost, label: `Remboursement · ${MODEL_LABELS[state.settings.model]}` });
    }

    // Solde réel : le serveur est la source de vérité quand on est connecté.
    // Une erreur réseau n'empêche pas l'UI de fonctionner en mode local.
    if (isAuthenticated()) {
      try {
        const balance = await getCredits();
        if (balance) dispatch({ type: 'SYNC_CREDITS', balance: balance.available });
      } catch {
        /* pastille de statut et solde local conservés */
      }
    }

    // Commit final (le modèle affiché est celui réellement utilisé, même
    // si un secours a pris le relais après failover)
    const finalMsg: Message = {
      ...draftRef.current!,
      streaming: false,
      model: engine.effectiveModel ?? MODEL_LABELS[state.settings.model],
    };
    draftRef.current = null;
    setDraft(null);
    setIsGenerating(false);
    setPhase(null);
    if (convRef.current) {
      const updated = { ...convRef.current, messages: [...convRef.current.messages, finalMsg], updatedAt: Date.now() };
      dispatch({ type: 'UPSERT_CONVERSATION', conversation: updated });
      convRef.current = updated;
    }
    uiBlip(880, 0.08, state.settings.sounds);
    done?.(!failed);
  }, [activeConversation, dispatch, handleEvent, isGenerating, onNeedCredits, state.credits, state.settings]);

  const stop = useCallback(() => {
    engineRef.current?.stop();
  }, []);

  /** Relance la dernière demande (texte + pièces) après une erreur. */
  const retryLast = useCallback(() => {
    const last = lastRequestRef.current;
    if (!last || isGenerating) return;
    void sendMessage(last.text, last.attachments);
  }, [isGenerating, sendMessage]);

  const answerQuiz = useCallback((blockId: string, answer: string) => {
    // Marque le quiz comme répondu dans le draft
    patchDraft(m => ({
      ...m,
      blocks: (m.blocks || []).map(b => {
        if (b.id === blockId && b.quiz) return { ...b, quiz: { ...b.quiz, answered: true, answer } };
        return b;
      }),
    }));
    engineRef.current?.answerQuiz(answer);
  }, [patchDraft]);

  const newChat = useCallback(() => {
    dispatch({ type: 'SET_ACTIVE', id: null });
  }, [dispatch]);

  // Derniers blocs agents / projet / code de la conversation (pour le panneau droit)
  const allMessages = [...(activeConversation?.messages || []), ...(draft ? [draft] : [])];
  let agentsBlock: ToolBlock | null = null;
  let projectBlock: ToolBlock | null = null;
  let lastCodeBlock: ToolBlock | null = null;
  for (const m of allMessages) {
    for (const b of m.blocks || []) {
      if (b.kind === 'agents') agentsBlock = b;
      if (b.kind === 'project') projectBlock = b;
      if (b.kind === 'code') lastCodeBlock = b;
    }
  }

  return {
    messages: allMessages,
    isGenerating,
    phase,
    sendMessage,
    stop,
    answerQuiz,
    newChat,
    activeConversation,
    agentsBlock,
    projectBlock,
    lastCodeBlock,
    lastError,
    retryLast,
  };
}
