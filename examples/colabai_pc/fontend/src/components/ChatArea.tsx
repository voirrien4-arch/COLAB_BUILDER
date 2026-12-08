import { useEffect, useRef } from 'react';
import { Hammer, Globe2, Code2, PenLine, Wifi, AlertTriangle, RefreshCw } from 'lucide-react';
import type { Message } from '@/types';
import { MessageItem } from './MessageItem';
import { ColabLogo } from './Logo';
import { makeT } from '@/lib/i18n';
import { useApp } from '@/lib/app-context';
import type { Phase, ChatErrorState } from '@/hooks/useChat';
interface Props {
  messages: Message[];
  phase: Phase;
  isGenerating: boolean;
  onAnswerQuiz: (blockId: string, answer: string) => void;
  onOpenSandbox: () => void;
  onStopProject: () => void;
  onSuggestion: (text: string) => void;
  backendStatus?: 'checking' | 'online' | 'offline';
  error?: ChatErrorState | null;
  onRetry?: () => void;
}
const phaseLabel: Record<NonNullable<Phase>, string> = {
  thinking: 'ColabAI réfléchit…',
  searching: 'Recherche sur Internet…',
  coding: 'Exécution dans la sandbox IPython…',
  agents: 'Les agents travaillent sur votre projet…',
};
export function ChatArea({ messages, phase, isGenerating, onAnswerQuiz, onOpenSandbox, onStopProject, onSuggestion, backendStatus, error, onRetry }: Props) {
  const { state } = useApp();
  const t = makeT(state.settings.language);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: state.settings.reduceMotion ? 'auto' : 'smooth' });
  }, [messages, phase, error, state.settings.reduceMotion]);
  const suggestions = [
    { icon: Hammer, label: 'Crée-moi un site portfolio moderne', desc: 'Build de projet par agents' },
    { icon: Code2, label: 'Écris et teste un script Python', desc: 'Sandbox IPython intégrée' },
    { icon: Globe2, label: 'Recherche les dernières actualités IA', desc: 'Recherche web en direct' },
    { icon: PenLine, label: 'Rédige un email professionnel', desc: 'Rédaction assistée' },
  ];
  const statusLabel = backendStatus === 'offline'
    ? 'Backend inaccessible — la connexion sera réessayée'
    : backendStatus === 'checking'
      ? 'Vérification du serveur…'
      : t('online');
  return (
    <div ref={scrollRef} className="flex-1 overflow-y-auto">
      {messages.length === 0 ? (
        <div className="h-full flex flex-col items-center justify-center px-6 pb-16">
          <div className="float-slow mb-5">
            <ColabLogo size={64} />
          </div>
          <h1 className="text-[26px] font-semibold tracking-tight text-center">{t('emptyTitle')}</h1>
          <p className="mt-2 text-[13.5px] text-muted-foreground text-center max-w-md">{t('emptySub')}</p>
          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-xl">
            {suggestions.map(s => (
              <button
                key={s.label}
                onClick={() => onSuggestion(s.label)}
                className="flex items-start gap-3 rounded-md border border-border bg-card p-3.5 text-left hover:border-primary/50 hover:shadow-[0_8px_24px_hsl(var(--foreground)/0.06)] transition-all duration-200 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                <s.icon className="mt-0.5 shrink-0 h-[18px] w-[18px] text-primary" />
                <span>
                  <span className="block text-[13px] font-medium leading-snug">{s.label}</span>
                  <span className="block text-[11px] text-muted-foreground mt-0.5">{s.desc}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="mt-6 flex items-center gap-1.5 text-[11px] text-muted-foreground" role="status">
            <Wifi className="h-3 w-3" style={{ color: backendStatus === 'offline' ? 'hsl(var(--destructive))' : 'hsl(var(--success))' }} /> {statusLabel} · Digital LAB GN
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-3xl px-4 py-6 space-y-6">
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2.5 msg-in">
              <AlertTriangle className="h-4 w-4 shrink-0 text-destructive mt-0.5" />
              <p className="flex-1 text-[12.5px] leading-snug text-foreground/90">{error.message}</p>
              {error.retryable && onRetry && (
                <button
                  onClick={onRetry}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-[12px] font-medium hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 min-h-[40px]"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Réessayer
                </button>
              )}
            </div>
          )}
          {messages.map(m => (
            <MessageItem
              key={m.id}
              message={m}
              onAnswerQuiz={onAnswerQuiz}
              onOpenSandbox={onOpenSandbox}
              onStopProject={onStopProject}
              isGenerating={isGenerating}
            />
          ))}
          {phase && (
            <div className="flex items-center gap-2.5 pl-10 text-[12.5px] text-muted-foreground msg-in" role="status" aria-live="polite">
              <span className="flex gap-1">
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-primary" />
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-primary" />
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-primary" />
              </span>
              {phaseLabel[phase]}
            </div>
          )}
          <div ref={bottomRef} className="h-2" />
        </div>
      )}
    </div>
  );
}
