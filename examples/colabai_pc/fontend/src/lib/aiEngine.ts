// ColabAI — Moteur connecté au backend réel.
// Remplace la simulation frontend par des appels API au backend via SSE.
// Les erreurs sont remontées à l'UI, jamais avalées silencieusement.

import type { Attachment, CodeExecution, ProjectFile, Quiz, SearchResult, Settings, AgentStateEvent } from '@/types';
import { streamChat, type ChatMessage, type ChatAttachment } from './api';

export type EngineEvent =
  | { type: 'phase'; phase: 'thinking' | 'searching' | 'coding' | 'agents' | null }
  | { type: 'text'; delta: string }
  | { type: 'search'; query: string; results: SearchResult[] }
  | { type: 'code'; execution: CodeExecution }
  | { type: 'code_update'; execution: CodeExecution }
  | { type: 'agents'; tasks: AgentTask[] }
  | { type: 'agent_update'; taskId: string; patch: Partial<AgentTask>; log?: string }
  | { type: 'project'; name: string; files: ProjectFile[] }
  | { type: 'project_update'; file: string; patch: Partial<ProjectFile> }
  | { type: 'project_status'; status: 'running' | 'waiting' | 'done' | 'stopped' }
  | { type: 'quiz'; quiz: Quiz }
  | { type: 'agent_state'; state: AgentStateEvent }
  | { type: 'error'; code: string; message: string }
  | { type: 'done' };

export interface AgentTask {
  id: string;
  agent: string;
  agentIcon: string;
  title: string;
  status: 'pending' | 'running' | 'waiting' | 'done' | 'stopped';
  progress: number;
  logs: string[];
}

type Emit = (e: EngineEvent) => void;

export class ColabEngine {
  private stopped = false;
  private quizResolver: ((answer: string) => void) | null = null;
  private emit: Emit;
  private settings: Settings;
  private conversation: ChatMessage[] = [];
  /** true si le backend a renvoyé une erreur — l'UI rembourse les crédits. */
  failed = false;
  /** Modèle réellement utilisé (peut être un secours après failover). */
  effectiveModel: string | null = null;

  constructor(emit: Emit, settings: Settings) {
    this.emit = emit;
    this.settings = settings;
  }

  stop() {
    this.stopped = true;
    if (this.quizResolver) {
      this.quizResolver('__stopped__');
      this.quizResolver = null;
    }
  }

  answerQuiz(answer: string) {
    if (this.quizResolver) {
      this.quizResolver(answer);
      this.quizResolver = null;
    }
  }

  async run(prompt: string, attachments: Attachment[] = []) {
    this.stopped = false;
    this.failed = false;
    this.effectiveModel = null;

    // Ajouter le message utilisateur à la conversation
    this.conversation.push({ role: 'user', content: prompt });

    // Conversion des attachments avec métadonnées de dessin
    const chatAttachments: ChatAttachment[] = attachments.map(a => ({
      id: a.id,
      name: a.name,
      type: a.type,
      size: a.size,
      dataUrl: a.previewUrl || undefined,
      metadata: {
        attachment_kind: a.metadata?.attachment_kind || 'file',
        source: a.metadata?.source || 'user_upload',
        width: a.metadata?.width,
        height: a.metadata?.height,
      },
    }));

    this.emit({ type: 'phase', phase: 'thinking' });

    try {
      await streamChat(
        this.conversation,
        chatAttachments,
        {
          onToken: (delta) => {
            if (this.stopped) return;
            this.emit({ type: 'text', delta });
          },
          onAgentState: (state) => {
            if (this.stopped) return;
            this.emit({ type: 'agent_state', state });
            // Mapper les états vers les phases visuelles
            if (state.status === 'analyzing' || state.status === 'processing') {
              this.emit({ type: 'phase', phase: 'thinking' });
            } else if (state.status === 'generating') {
              this.emit({ type: 'phase', phase: null });
            } else if (state.status === 'done') {
              this.emit({ type: 'phase', phase: null });
            }
          },
          onMeta: (meta) => {
            if (this.stopped) return;
            if (meta.model) this.effectiveModel = meta.model;
          },
          onError: (error) => {
            // Erreur réelle du backend — remontée à l'UI, jamais avalée :
            // l'utilisateur doit voir qu'elle a échoué (et être remboursé).
            this.failed = true;
            this.emit({ type: 'phase', phase: null });
            this.emit({ type: 'error', code: error.error, message: error.message });
            this.emit({ type: 'done' });
          },
          onDone: (content) => {
            if (this.stopped) return;
            // Ajouter la réponse à l'historique
            this.conversation.push({ role: 'assistant', content });
            this.emit({ type: 'phase', phase: null });
            this.emit({ type: 'done' });
          },
        },
        {
          model: this.settings.model,
          temperature: this.settings.temperature,
        }
      );
    } catch (err) {
      this.failed = true;
      this.emit({ type: 'phase', phase: null });
      this.emit({
        type: 'error',
        code: 'network_error',
        message: err instanceof Error ? err.message : 'Erreur réseau inattendue',
      });
      this.emit({ type: 'done' });
    }
  }
}
