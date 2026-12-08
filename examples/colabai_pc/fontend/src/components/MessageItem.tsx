import { Copy, Check, Coins, FileText, Image as ImageIcon, File as FileIcon, Pencil, Activity, Brain, Zap, Loader2, CheckCircle, X, ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import type { Message, AgentStateEvent } from '@/types';
import { Markdown } from './Markdown';
import { SearchCard, CodeCard, QuizCard, AgentsCard, ProjectCard } from './ToolBlocks';
import { ColabLogo } from './Logo';
import { cn } from '@/lib/utils';

interface Props {
  message: Message;
  onAnswerQuiz: (blockId: string, answer: string) => void;
  onOpenSandbox: () => void;
  onStopProject: () => void;
  isGenerating: boolean;
}

export function MessageItem({ message, onAnswerQuiz, onOpenSandbox, onStopProject, isGenerating }: Props) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';

  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message.content);
      } else {
        // Contexte non sécurisé (HTTP) : fallback par champ masqué.
        const ta = document.createElement('textarea');
        ta.value = message.content;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  if (isUser) {
    return (
      <div className="flex justify-end msg-in">
        <div className="max-w-[78%]">
          {message.attachments && message.attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 justify-end mb-1.5">
              {message.attachments.map(a => {
                const IconEl = a.type.startsWith('image/') ? ImageIcon : (a.type.includes('pdf') || a.type.includes('text')) ? FileText : FileIcon;
                const chip = (
                  <>
                    <IconEl className="h-3 w-3 text-primary" />
                    {a.name}
                    {a.metadata?.attachment_kind === 'user_drawing' && (
                      <span className="text-[9px] px-1 rounded bg-primary/10 text-primary flex items-center gap-0.5">
                        <Pencil className="h-2 w-2" /> Dessin
                      </span>
                    )}
                  </>
                );
                const cls = 'flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-[11px]';
                return a.previewUrl ? (
                  <a key={a.id} href={a.previewUrl} download={a.name} className={cls + ' hover:border-primary/50 transition-colors focus-visible:ring-2 focus-visible:ring-ring/40'} aria-label={`Télécharger la pièce jointe ${a.name}`}>
                    {chip}
                  </a>
                ) : (
                  <span key={a.id} className={cls}>{chip}</span>
                );
              })}
            </div>
          )}
          <div className="rounded-2xl rounded-br-md bg-primary text-primary-foreground px-4 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap shadow-[0_6px_20px_hsl(var(--primary)/0.25)]">
            {message.content}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3 msg-in group">
      <div className="pt-0.5">
        <ColabLogo size={26} withRing={!!message.streaming} />
      </div>
      <div className="flex-1 min-w-0 max-w-[85%]">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-[12px] font-semibold">ColabAI</span>
          {message.model && <span className="text-[10px] text-muted-foreground">{message.model}</span>}
          {message.creditsUsed !== undefined && (
            <span className="flex items-center gap-0.5 text-[10px] text-muted-foreground">
              <Coins className="h-2.5 w-2.5" /> -{message.creditsUsed}
            </span>
          )}
        </div>

        {(message.blocks || []).map(b => {
          if (b.kind === 'search' && b.search) return <SearchCard key={b.id} {...b.search} />;
          if (b.kind === 'code' && b.code) return <CodeCard key={b.id} execution={b.code} onOpenSandbox={onOpenSandbox} />;
          if (b.kind === 'quiz' && b.quiz) return <QuizCard key={b.id} quiz={b.quiz} onAnswer={a => onAnswerQuiz(b.id, a)} />;
          if (b.kind === 'agents' && b.agents) return <AgentsCard key={b.id} agents={b.agents} />;
          if (b.kind === 'project' && b.project) return <ProjectCard key={b.id} {...b.project} onStop={onStopProject} isGenerating={isGenerating} />;
          return null;
        })}

        {message.content && (
          <div className={cn('text-[14px]')}>
            <Markdown>{message.content}</Markdown>
            {message.streaming && <span className="stream-caret" />}
          </div>
        )}
        {/* États d'agent visibles (transparence des opérations) */}
        {message.agentStates && message.agentStates.length > 0 && (
          <AgentStateDisplay states={message.agentStates} />
        )}

        {!message.content && message.streaming && !(message.blocks || []).length && (
          <div className="flex items-center gap-1.5 py-2">
            <span className="typing-dot h-2 w-2 rounded-full bg-primary" />
            <span className="typing-dot h-2 w-2 rounded-full bg-primary" />
            <span className="typing-dot h-2 w-2 rounded-full bg-primary" />
          </div>
        )}

        {!message.streaming && message.content && (
          <div className="mt-1.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
            <button onClick={copy} aria-label="Copier la réponse dans le presse-papiers" className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors min-h-[36px] focus-visible:ring-2 focus-visible:ring-ring/40 rounded px-1">
              {copied ? <Check className="h-3 w-3" style={{ color: 'hsl(var(--success))' }} /> : <Copy className="h-3 w-3" />}
              {copied ? 'Copié' : 'Copier'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// Composant d'affichage des états d'agent (transparence des opérations)
function AgentStateDisplay({ states }: { states: AgentStateEvent[] }) {
  const [expanded, setExpanded] = useState(true);
  const latest = states.length > 0 ? states[states.length - 1] : null;

  if (!latest) return null;

  const statusConfig: Record<string, { color: string; icon: typeof Activity }> = {
    analyzing: { color: 'text-blue-500', icon: Brain },
    processing: { color: 'text-amber-500', icon: Zap },
    generating: { color: 'text-primary', icon: Loader2 },
    finalizing: { color: 'text-emerald-500', icon: Check },
    error: { color: 'text-destructive', icon: X },
    done: { color: 'text-[hsl(var(--success))]', icon: CheckCircle },
  };

  const config = statusConfig[latest.status] || statusConfig.processing;
  const StatusIcon = config.icon;

  return (
    <div className="my-2 rounded-lg border border-border/60 bg-muted/40 overflow-hidden">
      <button
        onClick={() => setExpanded(e => !e)}
        className="flex items-center gap-2 w-full text-left px-3 py-2 hover:bg-accent/50 transition-colors"
      >
        <StatusIcon className={cn('h-3.5 w-3.5', config.color, latest.status === 'generating' && 'animate-spin')} />
        <span className="text-[11.5px] font-medium flex-1">{latest.message}</span>
        {latest.progress > 0 && (
          <span className="text-[10px] text-muted-foreground">{latest.progress}%</span>
        )}
        {expanded ? <ChevronUp className="h-3 w-3 text-muted-foreground" /> : <ChevronDown className="h-3 w-3 text-muted-foreground" />}
      </button>

      {expanded && (
        <div className="px-3 pb-2 space-y-1">
          {latest.progress > 0 && (
            <div className="h-1 w-full rounded-full bg-border overflow-hidden">
              <div
                className="h-full rounded-full bg-primary transition-all duration-500"
                style={{ width: `${latest.progress}%` }}
              />
            </div>
          )}
          <div className="space-y-1 max-h-24 overflow-y-auto">
            {states.slice(-4).map((s, i) => {
              const sc = statusConfig[s.status] || statusConfig.processing;
              const Icon = sc.icon;
              const isLast = i === states.slice(-4).length - 1;
              return (
                <div key={`${s.message}-${i}`} className={cn(
                  'flex items-center gap-2 py-0.5 text-[11px]',
                  isLast ? 'text-foreground' : 'text-muted-foreground/60'
                )}>
                  <Icon className={cn('h-3 w-3', sc.color)} />
                  <span className="flex-1">{s.message}</span>
                  {s.progress > 0 && <span className="text-[9px]">{s.progress}%</span>}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
