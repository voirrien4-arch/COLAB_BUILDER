import { useState } from 'react';
import { Bot, Terminal, X, Trash2, CircleStop, FolderOpen, Cpu, Eye, ListTodo, History, Lightbulb, Search } from 'lucide-react';
import type { ToolBlock } from '@/types';
import { AgentsCard, ProjectCard } from './ToolBlocks';
import { PreviewPanel } from './PreviewPanel';
import { makeT } from '@/lib/i18n';
import { useApp } from '@/lib/app-context';
import { StatusBadge } from '@/lib/status-badge';
import { cn } from '@/lib/utils';
import {
  TasksCenterPanel,
  CheckpointsPanel,
  MemoryPanel,
  ConversationSearch,
} from '@/features';
import type { AgentTask as FeatureAgentTask } from '@/features/tasks-center';
import type { SearchableConversation } from '@/features/search';
export type PanelTab = 'agents' | 'sandbox' | 'preview' | 'tasks' | 'checkpoints' | 'memory' | 'search';
interface Props {
  open: boolean;
  onClose: () => void;
  agentsBlock: ToolBlock | null;
  projectBlock: ToolBlock | null;
  lastCodeBlock: ToolBlock | null;
  isGenerating: boolean;
  onStopProject: () => void;
  activeTab: PanelTab;
  setActiveTab: (t: PanelTab) => void;
  // Modules additifs R2b (branchements réels ou états honnêtes)
  tasks?: FeatureAgentTask[] | null;
  tasksLoading?: boolean;
  tasksAvailable?: boolean | null;
  onRefreshTasks?: () => void;
  onCancelTask?: (task: FeatureAgentTask) => void;
  conversations?: SearchableConversation[];
  onOpenConversation?: (id: string) => void;
}
export function RightPanel({ open, onClose, agentsBlock, projectBlock, lastCodeBlock, isGenerating, onStopProject, activeTab, setActiveTab, tasks, tasksLoading, tasksAvailable, onRefreshTasks, onCancelTask, conversations, onOpenConversation }: Props) {
  const { state } = useApp();
  const t = makeT(state.settings.language);
  const [localOutput, setLocalOutput] = useState('');
  const [running] = useState(false);
  const [lang] = useState<'python' | 'javascript'>('python');

  // La sortie affichée est prioritairement celle du dernier bloc code reçu
  // du serveur (état dérivé, pas de setState dans un effet) ; localOutput ne
  // sert qu'à l'effacement manuel de l'utilisateur quand aucun bloc n'arrive.
  const effectiveOutput = lastCodeBlock?.code?.output ?? localOutput;

  if (!open) return null;
  const hasAgents = !!agentsBlock?.agents;
  const projectRunning = projectBlock?.project?.status === 'running' && isGenerating;

  const tabButtons: Array<{ key: PanelTab; icon: typeof Bot; label: string }> = [
    { key: 'agents', icon: Bot, label: t('agentsTitle') },
    { key: 'sandbox', icon: Terminal, label: t('sandbox') },
    { key: 'preview', icon: Eye, label: t('preview') },
    { key: 'tasks', icon: ListTodo, label: 'Tâches' },
    { key: 'checkpoints', icon: History, label: 'Sauvegardes' },
    { key: 'memory', icon: Lightbulb, label: 'Mémoire' },
    { key: 'search', icon: Search, label: 'Recherche' },
  ];

  return (
    <aside
      className={cn(
        // Mobile : panneau plein écran au-dessus du chat (phone-first).
        // Desktop : colonne fixe de 340px comme avant.
        'fixed inset-0 z-40 w-full h-full flex flex-col bg-card',
        'md:static md:z-auto md:w-[340px] md:shrink-0 md:border-l md:border-border'
      )}
      aria-label="Panneau latéral ColabAI"
    >
      {/* Tabs — largeur égale sur mobile pour éviter les libellés coupés */}
      <div className="flex items-center gap-1 border-b border-border p-2" role="tablist" aria-label="Sections du panneau">
        {tabButtons.map(({ key, icon: Icon, label }) => (
          <button
            key={key}
            role="tab"
            aria-selected={activeTab === key}
            onClick={() => setActiveTab(key)}
            className={cn('flex-1 md:flex-none min-w-0 flex items-center justify-center gap-1.5 rounded-md px-2 md:px-3 py-2.5 md:py-2 text-[12px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring/40', activeTab === key ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/50')}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{label}</span>
            {key === 'agents' && hasAgents && agentsBlock.agents!.some(a => a.status === 'running') && (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary animate-pulse" />
            )}
          </button>
        ))}
        <button
          onClick={onClose}
          className="ml-auto shrink-0 p-2.5 md:p-2 rounded-md text-muted-foreground hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 min-h-[40px] min-w-[40px]"
          title={t('close')}
          aria-label={t('close')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {activeTab === 'preview' && <PreviewPanel />}
      {activeTab === 'tasks' && (
        <div className="flex-1 overflow-y-auto p-3">
          <TasksCenterPanel
            tasks={tasks ?? null}
            loading={tasksLoading}
            backendAvailable={tasksAvailable === false ? false : tasksAvailable === true ? true : undefined}
            onRefresh={onRefreshTasks}
            onCancel={onCancelTask}
          />
        </div>
      )}
      {activeTab === 'checkpoints' && (
        <div className="flex-1 overflow-y-auto p-3">
          <CheckpointsPanel backendAvailable={false} />
        </div>
      )}
      {activeTab === 'memory' && (
        <div className="flex-1 overflow-y-auto p-3">
          <MemoryPanel />
        </div>
      )}
      {activeTab === 'search' && (
        <div className="flex-1 overflow-y-auto p-3">
          <ConversationSearch
            conversations={conversations ?? []}
            onSelect={(id) => onOpenConversation?.(id)}
          />
        </div>
      )}
      {activeTab === 'agents' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {!hasAgents && !projectBlock && (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 text-muted-foreground">
              <Bot className="h-10 w-10 mb-3 opacity-30" />
              <p className="text-[12.5px]">Aucun agent actif pour le moment.</p>
              <p className="text-[11px] mt-1 opacity-70">Demandez à ColabAI de construire un projet et suivez les agents branchés sur le backend.</p>
              <StatusBadge status="necessite-backend" className="mt-3" />
            </div>
          )}
          {hasAgents && (
            <>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">Équipe d'agents</span>
                {projectRunning && (
                  <button onClick={onStopProject} className="flex items-center gap-1 rounded-full bg-destructive/10 text-destructive px-2.5 py-1 text-[11px] font-medium hover:bg-destructive/20 transition-colors focus-visible:ring-2 focus-visible:ring-ring/40">
                    <CircleStop className="h-3 w-3" /> {t('stopProject')}
                  </button>
                )}
              </div>
              <AgentsCard agents={agentsBlock.agents!} />
              {/* Logs détaillés */}
              <div className="rounded-md border border-border bg-background p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1.5">Journal d'activité</div>
                <div className="space-y-1 font-mono text-[10.5px] text-muted-foreground max-h-40 overflow-y-auto">
                  {agentsBlock.agents!.flatMap(a => a.logs.map((l, i) => (
                    <div key={`${a.id}-${i}`} className="flex gap-1.5">
                      <span className="text-primary">[{a.agent}]</span>
                      <span>{l}</span>
                    </div>
                  )))}
                  {agentsBlock.agents!.every(a => !a.logs.length) && <div>En attente de messages du serveur…</div>}
                </div>
              </div>
            </>
          )}
          {projectBlock?.project && (
            <>
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium flex items-center gap-1.5">
                <FolderOpen className="h-3 w-3" /> Fichiers du projet
              </div>
              <ProjectCard {...projectBlock.project} onStop={onStopProject} isGenerating={isGenerating} />
            </>
          )}
        </div>
      )}
      {activeTab === 'sandbox' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-border flex-wrap">
            <Cpu className="h-3.5 w-3.5 text-primary" />
            <span className="text-[11px] text-muted-foreground">Exécution des agents ·</span>
            <span className="text-[11.5px] font-medium">{lang === 'python' ? 'Python 3.12' : 'JavaScript'}</span>
            <div className="flex-1" />
            <StatusBadge status="necessite-backend" label="Backend requis" className="text-[9.5px]" />
            <button
              onClick={() => setLocalOutput('')}
              className="p-2 rounded text-muted-foreground hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
              title="Effacer la sortie affichée"
              aria-label="Effacer la sortie affichée"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
          {/* Honnêteté : l'exécution de code appartient aux agents côté serveur.
              Ce panneau ne promet jamais un noyau prêt sans exécution. */}
          <div className="px-3 py-2 text-[11px] text-muted-foreground bg-amber-500/5 border-b border-border flex items-start gap-2">
            <span className="text-amber-500 mt-0.5" aria-hidden="true">●</span>
            <span>L'exécution de code est réservée aux agents ColabAI côté serveur. Vous visualisez ici les résultats réels des exécutions ; aucun code n'est exécuté dans ce panneau.</span>
          </div>
          {/* Code en lecture seule (affichage des exécutions d'agents) */}
          <div className="flex-1 min-h-[200px] overflow-auto bg-[hsl(60_3%_8%)] text-[hsl(40_23%_92%)] font-mono text-[12px] p-3">
            {lastCodeBlock?.code ? (
              <pre className="whitespace-pre-wrap"><code>{lastCodeBlock.code.code}</code></pre>
            ) : (
              <div className="text-muted-foreground/50 italic">
                Aucune exécution d'agent en cours. Les scripts exécutés par ColabAI apparaîtront ici.
              </div>
            )}
          </div>
          <div className="h-[38%] border-t border-border flex flex-col">
            <div className="px-3 py-1.5 text-[10px] uppercase tracking-wider text-muted-foreground border-b border-border flex items-center gap-2">
              Sortie
              {running && <span className="text-primary animate-pulse">exécution…</span>}
            </div>
            <pre className="flex-1 overflow-auto p-3 font-mono text-[11.5px] whitespace-pre-wrap text-foreground/90">
              {running ? (
                <span className="shimmer block h-4 w-2/3 rounded" />
              ) : effectiveOutput || '(aucune sortie pour le moment)'}
            </pre>
          </div>
        </div>
      )}
    </aside>
  );
}
