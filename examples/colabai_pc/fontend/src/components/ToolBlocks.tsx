import { useState } from 'react';
import {
  Globe, Search, Terminal, CheckCircle2, Loader2, ChevronDown, ChevronUp,
  Bot, Compass, Palette, Code2, ShieldCheck, FileCode2, FileText, File,
  CircleStop, SendHorizonal, FolderOpen, AlertTriangle,
} from 'lucide-react';
import type { AgentTask, CodeExecution, ProjectFile, Quiz, SearchResult } from '@/types';
import { cn } from '@/lib/utils';
import { makeT } from '@/lib/i18n';
import { useApp } from '@/lib/app-context';
import { StatusBadge } from '@/lib/status-badge';

const agentIcons: Record<string, typeof Bot> = {
  compass: Compass,
  palette: Palette,
  code: Code2,
  shield: ShieldCheck,
};

/* ---------------- Recherche web ---------------- */
export function SearchCard({ query, results, status }: { query: string; results: SearchResult[]; status: 'running' | 'done' }) {
  const [open, setOpen] = useState(true);
  const { state } = useApp();
  const t = makeT(state.settings.language);
  return (
    <div className="my-2 rounded-md border border-border bg-card overflow-hidden msg-in">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] font-medium hover:bg-accent/50 transition-colors">
        <Globe className="h-3.5 w-3.5 text-primary" />
        {status === 'running' ? (
          <span className="flex items-center gap-2">{t('searching')} <Loader2 className="h-3 w-3 agent-spin" /></span>
        ) : (
          <span>Recherche web · « {query} » · {results.length} résultats</span>
        )}
        <StatusBadge status="partiel" className="ml-auto" label="Flux serveur" />
        <span className="text-muted-foreground">{open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}</span>
      </button>
      {open && (
        <div className="border-t border-border divide-y divide-border">
          {results.map((r, i) => (
            <a key={i} href={r.url} target="_blank" rel="noreferrer" className="block px-3 py-2.5 hover:bg-accent/40 transition-colors">
              <div className="flex items-center gap-2">
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary/10 text-primary text-[9px] font-semibold">{i + 1}</span>
                <span className="text-[12.5px] font-medium text-primary line-clamp-1">{r.title}</span>
              </div>
              <p className="mt-1 pl-6 text-[11.5px] text-muted-foreground line-clamp-2">{r.snippet}</p>
              <div className="mt-0.5 pl-6 text-[10px] text-muted-foreground/70 flex items-center gap-1">
                <Search className="h-2.5 w-2.5" /> {r.source}
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Code / Sandbox ---------------- */
export function CodeCard({ execution, onOpenSandbox }: { execution: CodeExecution; onOpenSandbox: () => void }) {
  const { state } = useApp();
  const t = makeT(state.settings.language);
  return (
    <div className="my-2 rounded-md border border-border overflow-hidden msg-in">
      <div className="flex items-center gap-2 px-3 py-2 bg-muted/60 text-[12px] font-medium">
        <Terminal className="h-3.5 w-3.5 text-primary" />
        <span>{t('sandbox')} · {execution.language === 'python' ? 'Python 3.12' : 'JavaScript'}</span>
        {execution.status === 'running' && (
          <span className="flex items-center gap-1.5 text-primary text-[11px]">
            <Loader2 className="h-3 w-3 agent-spin" /> {t('runningCode')}
          </span>
        )}
        {execution.status === 'done' && (
          <span className="flex items-center gap-1 text-[11px]" style={{ color: 'hsl(var(--success))' }}>
            <CheckCircle2 className="h-3 w-3" /> {execution.durationMs} ms
          </span>
        )}
        {execution.status === 'error' && (
          <span className="flex items-center gap-1 text-destructive text-[11px]"><AlertTriangle className="h-3 w-3" /> Erreur</span>
        )}
        <StatusBadge status="necessite-backend" label="Exécution serveur" className="ml-auto md:ml-0" />
        <button onClick={onOpenSandbox} aria-label="Ouvrir le panneau d'exécution" className="text-[11px] px-2 py-1 rounded-full border border-border hover:bg-accent transition-colors min-h-[32px]">
          Ouvrir la sandbox
        </button>
      </div>
      <pre className="px-3 py-2.5 text-[12px] overflow-x-auto bg-[hsl(60_3%_8%)] text-[hsl(40_23%_92%)] max-h-56 overflow-y-auto"><code>{execution.code}</code></pre>
      {execution.status !== 'running' && execution.output && (
        <div className="border-t border-border">
          <div className="px-3 pt-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">Sortie</div>
          <pre className={cn('px-3 pb-2.5 pt-1 text-[12px] overflow-x-auto whitespace-pre-wrap', execution.status === 'error' ? 'text-destructive' : 'text-foreground/90')}>{execution.output}</pre>
        </div>
      )}
      {execution.status === 'running' && <div className="h-8 shimmer" />}
    </div>
  );
}

/* ---------------- Quiz interactif ---------------- */
export function QuizCard({ quiz, onAnswer }: { quiz: Quiz; onAnswer: (answer: string) => void }) {
  const { state } = useApp();
  const t = makeT(state.settings.language);
  const [selected, setSelected] = useState<string[]>([]);
  const [inputVal, setInputVal] = useState('');

  const submitOptions = () => {
    if (!selected.length) return;
    onAnswer(selected.join(', '));
  };

  return (
    <div className="my-3 rounded-lg border-2 border-primary/40 bg-card p-4 quiz-in shadow-[0_10px_30px_hsl(var(--foreground)/0.08)]">
      <div className="flex items-center gap-2 mb-1">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-[11px] font-bold">?</span>
        <span className="text-[11px] uppercase tracking-wider text-primary font-semibold">{t('questionFromAI')}</span>
        <StatusBadge status="partiel" className="ml-auto" label="Question du flux" />
      </div>
      <div className="text-[14.5px] font-semibold mt-1.5">{quiz.question}</div>
      {quiz.description && <p className="text-[12px] text-muted-foreground mt-1">{quiz.description}</p>}

      {!quiz.answered && quiz.kind === 'options' && (
        <div className="mt-3 flex flex-wrap gap-2">
          {quiz.options?.map(opt => {
            const active = selected.includes(opt);
            return (
              <button
                key={opt}
                onClick={() => {
                  if (quiz.multi) setSelected(s => (active ? s.filter(x => x !== opt) : [...s, opt]));
                  else { setSelected([opt]); onAnswer(opt); }
                }}
                className={cn(
                  'rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium transition-all duration-150 active:scale-95',
                  active
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'border-border hover:border-primary/60 hover:bg-primary/5'
                )}
              >
                {opt}
              </button>
            );
          })}
          {quiz.multi && (
            <button
              onClick={submitOptions}
              disabled={!selected.length}
              className="rounded-full bg-primary text-primary-foreground px-4 py-1.5 text-[12.5px] font-medium disabled:opacity-40 active:scale-95 transition-all"
            >
              {t('validate')}
            </button>
          )}
        </div>
      )}

      {!quiz.answered && quiz.kind === 'input' && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={e => { e.preventDefault(); if (inputVal.trim()) onAnswer(inputVal.trim()); }}
        >
          <input
            autoFocus
            value={inputVal}
            onChange={e => setInputVal(e.target.value)}
            placeholder={quiz.placeholder || t('yourAnswer')}
            className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-[13px] outline-none focus:ring-2 focus:ring-ring/40"
          />
          <button type="submit" className="rounded-md bg-primary text-primary-foreground px-3.5 py-2 text-[13px] font-medium hover:opacity-90 active:scale-95 transition-all flex items-center gap-1.5">
            <SendHorizonal className="h-3.5 w-3.5" /> {t('validate')}
          </button>
        </form>
      )}

      {quiz.answered && (
        <div className="mt-3 flex items-center gap-2 rounded-md bg-primary/10 px-3 py-2 text-[12.5px]">
          <CheckCircle2 className="h-4 w-4 text-primary" />
          <span className="text-muted-foreground">Votre réponse :</span>
          <span className="font-medium">{quiz.answer}</span>
        </div>
      )}
    </div>
  );
}

/* ---------------- Agents ---------------- */
export function AgentsCard({ agents, compact }: { agents: AgentTask[]; compact?: boolean }) {
  return (
    <div className={cn('rounded-md border border-border bg-card overflow-hidden', !compact && 'my-2')}>
      {!compact && (
        <div className="flex items-center justify-between gap-2 px-3 pt-2.5">
          <span className="text-[10.5px] uppercase tracking-wider text-muted-foreground">Agents ColabAI</span>
          <StatusBadge status="necessite-backend" label="Orchestration serveur" className="text-[9.5px]" />
        </div>
      )}
      {agents.map(a => {
        const Icon = agentIcons[a.agentIcon] || Bot;
        return (
          <div key={a.id} className="px-3 py-2.5 border-b border-border last:border-0">
            <div className="flex items-center gap-2.5">
              <div className={cn(
                'flex h-7 w-7 items-center justify-center rounded-md shrink-0',
                a.status === 'done' ? 'bg-[hsl(var(--success)/0.15)] text-[hsl(var(--success))]'
                : a.status === 'running' ? 'bg-primary/15 text-primary'
                : a.status === 'stopped' ? 'bg-destructive/15 text-destructive'
                : 'bg-muted text-muted-foreground'
              )}>
                {a.status === 'running' ? <Loader2 className="h-3.5 w-3.5 agent-spin" /> : a.status === 'done' ? <CheckCircle2 className="h-3.5 w-3.5 step-check" /> : <Icon className="h-3.5 w-3.5" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[12.5px] font-semibold">{a.agent}</span>
                  <span className="text-[11px] text-muted-foreground truncate">{a.title}</span>
                </div>
                <div className="mt-1 h-1 rounded-full bg-muted overflow-hidden">
                  <div
                    className={cn('h-full rounded-full transition-all duration-500', a.status === 'running' ? 'bg-primary progress-stripes' : a.status === 'done' ? 'bg-[hsl(var(--success))]' : a.status === 'stopped' ? 'bg-destructive' : 'bg-muted')}
                    style={{ width: `${a.progress}%` }}
                  />
                </div>
              </div>
              <span className="text-[10.5px] tabular-nums text-muted-foreground">{a.progress}%</span>
            </div>
            {!compact && a.logs.length > 0 && (
              <div className="mt-1.5 ml-9 text-[11px] text-muted-foreground font-mono">
                → {a.logs[a.logs.length - 1]}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- Projet ---------------- */
const fileIcon = (name: string) => {
  if (name.endsWith('.md') || name.endsWith('.txt')) return FileText;
  if (/\.(tsx?|jsx?|css|html|py)$/.test(name)) return FileCode2;
  return File;
};

export function ProjectCard({ name, files, status, onStop, isGenerating }: {
  name: string;
  files: ProjectFile[];
  status: 'running' | 'waiting' | 'done' | 'stopped';
  onStop?: () => void;
  isGenerating?: boolean;
}) {
  const { state } = useApp();
  const t = makeT(state.settings.language);
  const done = files.filter(f => f.status === 'done').length;
  return (
    <div className="my-2 rounded-md border border-border bg-card overflow-hidden msg-in">
      <div className="flex items-center gap-2 px-3 py-2 bg-muted/60">
        <FolderOpen className="h-3.5 w-3.5 text-primary" />
        <span className="text-[12.5px] font-semibold">{name}</span>
        <span className="text-[11px] text-muted-foreground">{done}/{files.length} fichiers</span>
        <StatusBadge status="partiel" label="Projet du flux" className="text-[9.5px]" />
        {status === 'running' && isGenerating && (
          <button onClick={onStop} className="ml-auto flex items-center gap-1.5 rounded-full bg-destructive/10 text-destructive px-2.5 py-1 text-[11px] font-medium hover:bg-destructive/20 transition-colors">
            <CircleStop className="h-3 w-3" /> {t('stopProject')}
          </button>
        )}
        {status === 'done' && <span className="ml-auto flex items-center gap-1 text-[11px] font-medium" style={{ color: 'hsl(var(--success))' }}><CheckCircle2 className="h-3.5 w-3.5" /> {t('projectDone')}</span>}
        {status === 'stopped' && <span className="ml-auto text-[11px] font-medium text-destructive">Arrêté</span>}
        {status === 'waiting' && <span className="ml-auto text-[11px] text-primary animate-pulse">{t('waitingAnswer')}</span>}
      </div>
      {files.length > 0 && (
        <div className="divide-y divide-border">
          {files.map(f => {
            const Icon = fileIcon(f.name);
            return (
              <div key={f.name} className="flex items-center gap-2.5 px-3 py-1.5 text-[12px]">
                <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="font-mono text-[11.5px]">{f.name}</span>
                {f.lines !== undefined && <span className="text-[10px] text-muted-foreground">{f.lines} lignes</span>}
                <span className="ml-auto">
                  {f.status === 'done' && <CheckCircle2 className="h-3.5 w-3.5 step-check" style={{ color: 'hsl(var(--success))' }} />}
                  {f.status === 'writing' && <Loader2 className="h-3.5 w-3.5 agent-spin text-primary" />}
                  {f.status === 'queued' && <span className="text-[10px] text-muted-foreground">en file…</span>}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
