import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Routes, Route, Link } from 'react-router';
import { PanelLeft, Bot, Terminal, UploadCloud, Coins, Eye, Settings, AlertTriangle, ClipboardList, Bell, ArrowLeft } from 'lucide-react';
import { AppProvider } from '@/lib/store';
import { useApp } from '@/lib/app-context';
import { useChat } from '@/hooks/useChat';
import { Sidebar } from '@/components/Sidebar';
import { ChatArea } from '@/components/ChatArea';
import { Composer } from '@/components/Composer';
import { RightPanel } from '@/components/RightPanel';
import { SettingsDialog } from '@/components/SettingsDialog';
import { VoiceCallOverlay } from '@/components/VoiceCallOverlay';
import { LockScreen } from '@/components/LockScreen';
import { Toaster } from '@/components/ui/sonner';
import { ColabEngine, type EngineEvent } from '@/lib/aiEngine';
import { makeT } from '@/lib/i18n';
import {
  cancelTask,
  checkHealth,
  getCredits,
  isAuthenticated,
  listNotifications,
  listTasks,
} from '@/lib/api';
import { describeApiError } from '@/lib/errorReport';
import { StatusBadge } from '@/lib/status-badge';
import {
  CommandPalette,
  NotificationCenter,
  OnboardingTour,
  FocusModeToggle,
  exportConversation,
  useFocusMode,
} from '@/features';
import type { AppNotification } from '@/features/notifications';
import type { AgentTask as FeatureAgentTask } from '@/features/tasks-center';
import {
  conversationToPalette,
  conversationToSearchable,
  messageToExport,
  serverNotificationToApp,
  taskSummaryToAgentTask,
} from '@/lib/features-adapters';
import { cn } from '@/lib/utils';

type PanelTab = 'agents' | 'sandbox' | 'preview' | 'tasks' | 'checkpoints' | 'memory' | 'search';

function MainShell() {
  const { state, dispatch } = useApp();
  const t = makeT(state.settings.language);
  // Phone-first : la barre latérale est FERMÉE par défaut sur petit écran
  // (le chat prend toute la place), ouverte sur desktop.
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 768);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>('agents');
  // L'utilisateur a fermé manuellement l'ouverture automatique du panneau agents
  const [autoDismissed, setAutoDismissed] = useState(false);
  const [lastBlockKey, setLastBlockKey] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState('general');
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [creditsModal, setCreditsModal] = useState(false);
  const [prefill, setPrefill] = useState('');
  const [dragging, setDragging] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<File[] | null>(null);
  const [backendStatus, setBackendStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onNeedCredits = useCallback(() => setCreditsModal(true), []);
  const chat = useChat(onNeedCredits);

  // Vérification de la connexion backend
  useEffect(() => {
    let mounted = true;
    checkHealth().then(result => {
      if (mounted) setBackendStatus(result.ok ? 'online' : 'offline');
    });
    const interval = setInterval(() => {
      checkHealth().then(result => {
        if (mounted) setBackendStatus(result.ok ? 'online' : 'offline');
      });
    }, 30000);
    return () => { mounted = false; clearInterval(interval); };
  }, []);

  // Solde réel au démarrage : le serveur est la source de vérité quand
  // l'utilisateur est connecté (sinon, solde local du navigateur).
  // Les erreurs réseau sont absorbées ici : la pastille de statut et le
  // solde local restent visibles (l'UI ne se casse pas si le backend est muet).
  useEffect(() => {
    if (!isAuthenticated()) return;
    getCredits()
      .then(balance => { if (balance) dispatch({ type: 'SYNC_CREDITS', balance: balance.available }); })
      .catch(() => { /* statut rendu par la pastille backend ; solde local conservé */ });
  }, [dispatch]);
  // Échap ferme la modale crédits (gestionnaire sans setState dans l'effet).
  useEffect(() => {
    if (!creditsModal) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCreditsModal(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [creditsModal]);

  // Module H — mode concentration persisté : masque les panneaux secondaires
  // sans supprimer le fil de conversation (état par défaut inactif).
  const focus = useFocusMode();
  const [tourOpen, setTourOpen] = useState<boolean | undefined>(undefined);

  // Module I — tâches longues : sondage léger 4 s sur GET /api/v1/tasks.
  const [tasks, setTasks] = useState<FeatureAgentTask[] | null>(null);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksAvailable, setTasksAvailable] = useState<boolean | null>(null);
  const refreshTasks = useCallback(async () => {
    if (!isAuthenticated()) { setTasksAvailable(false); setTasks([]); return; }
    setTasksLoading(true);
    try {
      const list = await listTasks();
      setTasks(list.map(taskSummaryToAgentTask));
      setTasksAvailable(true);
    } catch {
      setTasksAvailable(false);
      setTasks(prev => prev ?? []);
    } finally { setTasksLoading(false); }
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => { void refreshTasks(); }, 4000);
    const boot = window.setTimeout(() => { void refreshTasks(); }, 600);
    return () => { window.clearInterval(timer); window.clearTimeout(boot); };
  }, [refreshTasks]);
  const handleCancelTask = useCallback(async (task: FeatureAgentTask) => {
    try {
      await cancelTask(task.id);
      await refreshTasks();
      toast.success('Tâche annulée', { description: `« ${task.title} » est marquée annulée.` });
    } catch (err) {
      const f = describeApiError(null, 'cancel_failed', err instanceof Error ? err.message : undefined);
      toast.error(f.title, { description: f.description });
    }
  }, [refreshTasks]);

  // Module M — notifications locales + fusion du futur GET /notifications.
  const [serverNotifs, setServerNotifs] = useState<AppNotification[]>([]);
  const fetchNotifications = useCallback(async (): Promise<AppNotification[]> => {
    try {
      const raw = await listNotifications();
      const mapped = raw.map(serverNotificationToApp);
      setServerNotifs(mapped);
      return mapped;
    } catch {
      /* route absente : le cache local seul reste affiché (badge honnête) */
      return [];
    }
  }, []);

  // Palette de commandes : actions branchées sur les handlers réels de l'existant.
  const openConversation = useCallback((id: string) => dispatch({ type: 'SET_ACTIVE', id }), [dispatch]);
  const handleExportCurrent = useCallback(() => {
    const conv = chat.activeConversation;
    if (!conv || conv.messages.length === 0) {
      toast.info('Aucune conversation à exporter pour le moment.');
      return;
    }
    exportConversation(
      { title: conv.title, model: state.settings.model },
      conv.messages.map(messageToExport),
      'markdown',
    );
    toast.success('Conversation exportée en Markdown (fichier local, sans secret).');
  }, [chat.activeConversation, state.settings.model]);
  const openSearchPanel = useCallback(() => {
    setPanelTab('search');
    setPanelOpen(true);
  }, []);
  const paletteConversations = useMemo(
    () => state.conversations.map(conversationToPalette),
    [state.conversations],
  );
  const searchableConversations = useMemo(
    () => state.conversations.map(conversationToSearchable),
    [state.conversations],
  );
  const exportPayload = useMemo(() => {
    const conv = chat.activeConversation;
    if (!conv) return null;
    return { title: conv.title, messages: conv.messages.map(messageToExport) };
  }, [chat.activeConversation]);

  // Ouverture automatique du panneau agents : état DÉRIVÉ au rendu (pas de
  // setState dans un effet). Le bloc venant d'arriver (nouveau key) réactive
  // l'ouverture ; une fermeture manuelle la désactive jusqu'au prochain bloc.
  const agentsBlockKey = chat.agentsBlock?.id ?? null;
  if (agentsBlockKey !== lastBlockKey) {
    setLastBlockKey(agentsBlockKey);
    setAutoDismissed(false);
  }
  const desktopAgentsAuto =
    Boolean(chat.agentsBlock) && window.innerWidth >= 768 && !autoDismissed;
  const effectivePanelOpen = panelOpen || desktopAgentsAuto;
  const effectivePanelTab: PanelTab = desktopAgentsAuto ? 'agents' : panelTab;
  const closePanel = () => {
    if (desktopAgentsAuto) setAutoDismissed(true);
    setPanelOpen(false);
  };

  // Verrouillage automatique après inactivité
  useEffect(() => {
    if (!state.security.appLockEnabled || !state.security.pin) return;
    const reset = () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(() => {
        dispatch({ type: 'SET_LOCKED', locked: true });
      }, state.security.autoLockMinutes * 60 * 1000);
    };
    reset();
    window.addEventListener('mousemove', reset);
    window.addEventListener('keydown', reset);
    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      window.removeEventListener('mousemove', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [state.security.appLockEnabled, state.security.pin, state.security.autoLockMinutes, dispatch]);

  // Drag & drop global
  useEffect(() => {
    let counter = 0;
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer?.types.includes('Files')) { counter++; setDragging(true); }
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      counter--;
      if (counter <= 0) { counter = 0; setDragging(false); }
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      counter = 0;
      setDragging(false);
      if (e.dataTransfer?.files?.length) setDroppedFiles(Array.from(e.dataTransfer.files));
    };
    const onDragOver = (e: DragEvent) => e.preventDefault();
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragover', onDragOver);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragover', onDragOver);
    };
  }, []);

  const openSettings = (tab?: string) => {
    setSettingsTab(tab || 'general');
    setSettingsOpen(true);
  };
  const openSandbox = () => {
    setPanelTab('sandbox');
    setPanelOpen(true);
  };
  // La preview ouvre le panneau dédié (avec choix du projet, appareils,
  // actualisation, lien) — plus un lien cassé vers /preview/current.
  const handlePreview = () => {
    setPanelTab('preview');
    setPanelOpen(true);
  };
  // Réponse vocale : mini-tour de moteur qui renvoie le texte complet
  const handleVoiceQuery = useCallback(async (text: string): Promise<string> => {
    return new Promise(resolve => {
      let acc = '';
      const emit = (e: EngineEvent) => {
        if (e.type === 'text') acc += e.delta;
        if (e.type === 'done') resolve(acc || 'Je n\'ai pas pu générer de réponse.');
      };
      const engine = new ColabEngine(emit, { ...state.settings, streamSpeed: 'rapide' });
      void engine.run(text);
    });
  }, [state.settings]);

  if (state.locked) return <LockScreen />;
  const lowCredits = state.credits > 0 && state.credits < 10;

  const statusLabel = backendStatus === 'online'
    ? 'Connecté'
    : backendStatus === 'offline'
      ? 'Hors ligne'
      : 'Vérification…';

  return (
    <div className="h-full flex bg-background text-foreground overflow-hidden">
      {/* Sidebar — colonne fixe sur desktop (masquée en mode concentration) */}
      {!focus.focused && sidebarOpen && (
        <div className="hidden md:block h-full">
          <Sidebar onNewChat={chat.newChat} onOpenSettings={openSettings} collapsed={false} />
        </div>
      )}
      {/* Sidebar — tiroir plein écran sur mobile, avec voile de fond */}
      {!focus.focused && sidebarOpen && (
        <div className="md:hidden fixed inset-0 z-40">
          <div className="absolute inset-0 bg-black/50" onClick={() => setSidebarOpen(false)} />
          <div className="absolute inset-y-0 left-0 shadow-2xl msg-in">
            <Sidebar
              onNewChat={chat.newChat}
              onOpenSettings={openSettings}
              collapsed={false}
              onNavigate={() => setSidebarOpen(false)}
            />
          </div>
        </div>
      )}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="flex items-center gap-1 border-b border-border px-2 md:px-3 py-2">
          <button
            onClick={() => setSidebarOpen(o => !o)}
            className="p-2.5 rounded-md text-muted-foreground hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
            title={t('menu')}
            aria-label={t('menu')}
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <span className="ml-1 text-[13px] font-medium truncate">
            {chat.activeConversation ? chat.activeConversation.title : 'ColabAI'}
          </span>
          <div className="flex-1" />
          {/* Accès mobile aux panneaux Agents / Sandbox (masqués par la classe
              `hidden md:flex` de la barre desktop) : icônes compactes aria-label. */}
          <button
            onClick={() => { setPanelTab('agents'); setPanelOpen(o => (panelTab === 'agents' ? !o : true)); }}
            className="md:hidden flex items-center justify-center h-10 w-10 rounded-md text-muted-foreground hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
            aria-label={t('agentsTitle')}
            title={t('agentsTitle')}
          >
            <Bot className="h-4 w-4" />
          </button>
          <button
            onClick={() => { setPanelTab('sandbox'); setPanelOpen(o => (panelTab === 'sandbox' ? !o : true)); }}
            className="md:hidden flex items-center justify-center h-10 w-10 rounded-md text-muted-foreground hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
            aria-label={t('sandbox')}
            title={t('sandbox')}
          >
            <Terminal className="h-4 w-4" />
          </button>
          {/* Crédits — toujours visibles (sur mobile la sidebar est cachée) */}
          <button
            onClick={() => openSettings('credits')}
            className="flex items-center gap-1 rounded-full border border-border px-2.5 py-1.5 text-[12px] font-medium transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
            title={t('credits')}
            aria-label={t('credits')}
          >
            <Coins className="h-3.5 w-3.5 text-primary" />
            <span className="tabular-nums">{state.credits}</span>
          </button>
          {/* Status backend — pastille honnête : on reflète la sonde réelle */}
          <div
            className="hidden sm:flex items-center gap-1.5 mx-2"
            role="status"
            aria-live="polite"
            title={backendStatus === 'offline' ? 'Le backend ne répond pas ; la conversation ne peut pas être envoyée.' : 'Sonde /health du backend'}
          >
            <span className={cn(
              'h-1.5 w-1.5 rounded-full',
              backendStatus === 'online' && 'bg-[hsl(var(--success))]',
              backendStatus === 'offline' && 'bg-destructive',
              backendStatus === 'checking' && 'bg-muted-foreground animate-pulse'
            )} />
            <span className="text-[10px] text-muted-foreground">{statusLabel}</span>
          </div>
          {/* Preview button */}
          <button
            onClick={handlePreview}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-2.5 py-2 text-[12px] transition-colors focus-visible:ring-2 focus-visible:ring-ring/40',
              panelOpen && panelTab === 'preview' ? 'bg-accent font-medium' : 'text-muted-foreground hover:bg-accent'
            )}
            title={t('preview')}
            aria-label={t('preview')}
          >
            <Eye className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t('preview')}</span>
          </button>
          {/* Settings button */}
          <button
            onClick={() => openSettings()}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-2 text-[12px] transition-colors text-muted-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
            title="Paramètres"
            aria-label="Paramètres"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
          <FocusModeToggle focused={focus.focused} onToggle={focus.toggle} />
          <NotificationCenter serverItems={serverNotifs} onFetch={fetchNotifications} pollIntervalMs={15000} />
          <button
            onClick={() => { setPanelTab('agents'); setPanelOpen(o => (panelTab === 'agents' ? !o : true)); }}
            className={`hidden md:flex items-center gap-1.5 rounded-md px-2.5 py-2 text-[12px] transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 ${panelOpen && panelTab === 'agents' ? 'bg-accent font-medium' : 'text-muted-foreground hover:bg-accent'}`}
            aria-label={t('agentsTitle')}
          >
            <Bot className="h-3.5 w-3.5" /> {t('agentsTitle')}
          </button>
          <button
            onClick={() => { setPanelTab('sandbox'); setPanelOpen(o => (panelTab === 'sandbox' ? !o : true)); }}
            className={`hidden md:flex items-center gap-1.5 rounded-md px-2.5 py-2 text-[12px] transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 ${panelOpen && panelTab === 'sandbox' ? 'bg-accent font-medium' : 'text-muted-foreground hover:bg-accent'}`}
            aria-label={t('sandbox')}
          >
            <Terminal className="h-3.5 w-3.5" /> {t('sandbox')}
          </button>
        </header>
        {/* Alerte crédits bas */}
        {lowCredits && (
          <div className="mx-3 md:mx-4 mt-2 flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11.5px]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            <span className="flex-1">{t('lowCreditsSub')}</span>
            <button
              onClick={() => openSettings('credits')}
              className="shrink-0 rounded-full bg-primary text-primary-foreground px-3 py-1 text-[11px] font-medium focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              {t('recharge')}
            </button>
          </div>
        )}
        <ChatArea
          messages={chat.messages}
          phase={chat.phase}
          isGenerating={chat.isGenerating}
          onAnswerQuiz={chat.answerQuiz}
          onOpenSandbox={openSandbox}
          onStopProject={chat.stop}
          onSuggestion={setPrefill}
          backendStatus={backendStatus}
          error={chat.lastError}
          onRetry={chat.retryLast}
        />
        <Composer
          isGenerating={chat.isGenerating}
          onSend={chat.sendMessage}
          onStop={chat.stop}
          onVoiceCall={() => setVoiceOpen(true)}
          prefill={prefill}
          onPrefillConsumed={() => setPrefill('')}
          droppedFiles={droppedFiles}
          onDroppedConsumed={() => setDroppedFiles(null)}
          onPreview={handlePreview}
          onOpenSettings={() => openSettings()}
          exportTitle={exportPayload?.title}
          exportMessages={exportPayload?.messages}
        />
      </div>
      {!focus.focused && (
        <RightPanel
          open={effectivePanelOpen}
          onClose={closePanel}
          agentsBlock={chat.agentsBlock}
          projectBlock={chat.projectBlock}
          lastCodeBlock={chat.lastCodeBlock}
          isGenerating={chat.isGenerating}
          onStopProject={chat.stop}
          activeTab={effectivePanelTab}
          setActiveTab={(t) => setPanelTab(t)}
          tasks={tasks}
          tasksLoading={tasksLoading}
          tasksAvailable={tasksAvailable}
          onRefreshTasks={refreshTasks}
          onCancelTask={handleCancelTask}
          conversations={searchableConversations}
          onOpenConversation={openConversation}
        />
      )}
      {/* Drop overlay */}
      {dragging && (
        <div className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <div className="rounded-2xl border-2 border-dashed border-primary bg-card p-10 text-center msg-in">
            <UploadCloud className="h-12 w-12 mx-auto text-primary float-slow" />
            <div className="mt-3 text-[16px] font-semibold">{t('dropFiles')}</div>
            <div className="mt-1 text-[12px] text-muted-foreground">{t('dropSub')}</div>
          </div>
        </div>
      )}
      {/* Modale crédits épuisés */}
      {creditsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={t('creditsExhausted')}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setCreditsModal(false)} />
          <div className="relative w-full max-w-sm rounded-lg border border-border bg-card p-6 text-center shadow-2xl msg-in">
            <Coins className="h-10 w-10 mx-auto text-primary" />
            <h2 className="mt-3 text-[16px] font-semibold">{t('creditsExhausted')}</h2>
            <p className="mt-1.5 text-[12.5px] text-muted-foreground">{t('creditsExhaustedSub')}</p>
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => { setCreditsModal(false); openSettings('credits'); }}
                className="flex-1 rounded-full bg-primary text-primary-foreground py-2 text-[13px] font-medium hover:opacity-90 active:scale-95 transition-all focus-visible:ring-2 focus-visible:ring-ring/40 min-h-[44px]"
              >
                {t('recharge')}
              </button>
              <button
                onClick={() => setCreditsModal(false)}
                className="flex-1 rounded-full border border-border py-2 text-[13px] hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 min-h-[44px]"
              >
                Plus tard
              </button>
            </div>
          </div>
        </div>
      )}
      <CommandPalette
        conversations={paletteConversations}
        onNewChat={chat.newChat}
        onOpenSearch={openSearchPanel}
        onOpenSettings={() => openSettings('general')}
        onToggleFocus={focus.toggle}
        onExportCurrent={handleExportCurrent}
        onToggleSidebar={() => setSidebarOpen(v => !v)}
        onOpenConversation={openConversation}
      />
      <OnboardingTour open={tourOpen} onSkip={() => setTourOpen(undefined)} onFinish={() => setTourOpen(undefined)} />
      <SettingsDialog
        open={settingsOpen}
        tab={settingsTab}
        onClose={() => setSettingsOpen(false)}
        onLocked={() => setSettingsOpen(false)}
        onRevisitTour={() => setTourOpen(true)}
      />
      <VoiceCallOverlay key={voiceOpen ? 'voice-open' : 'voice-closed'} open={voiceOpen} onClose={() => setVoiceOpen(false)} onUserSpoke={handleVoiceQuery} />
    </div>
  );
}

/**
 * Panneau additif des routes secondaires (/tasks, /notifications, /settings).
 * Tant que les écrans dédiés ne sont pas intégrés (agent R2-C), chaque route
 * affiche un état honnête : module décrit, branchement backend indiqué,
 * retour vers le shell principal. Aucune donnée fictive.
 */
function RoutePlaceholder({ title, icon: Icon, badge, detail }: {
  title: string;
  icon: typeof ClipboardList;
  badge: 'necessite-backend' | 'partiel' | 'simulation';
  detail: string;
}) {
  return (
    <div className="h-full flex items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 msg-in">
        <div className="flex items-center gap-2 mb-3">
          <Icon className="h-5 w-5 text-primary" />
          <h1 className="text-[16px] font-semibold">{title}</h1>
        </div>
        <StatusBadge status={badge} />
        <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">{detail}</p>
        <Link
          to="/"
          className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-primary text-primary-foreground px-4 py-2.5 text-[13px] font-medium hover:opacity-90 transition-opacity focus-visible:ring-2 focus-visible:ring-ring/40 min-h-[44px]"
        >
          <ArrowLeft className="h-4 w-4" /> Retour à la conversation
        </Link>
      </div>
    </div>
  );
}

function AppRoutes() {
  // Le shell principal reste inchangé sur "/" ; les routes secondaires sont
  // des panneaux additifs sans modifier la structure de la racine.
  return (
    <Routes>
      <Route path="/" element={<MainShell />} />
      <Route path="/tasks" element={(
        <RoutePlaceholder
          title="Tâches agents"
          icon={ClipboardList}
          badge="necessite-backend"
          detail="La liste des tâches se branchera sur GET /api/v1/tasks et l'annulation sur POST /api/v1/tasks/:id/cancel (client prêt dans lib/api.ts). Aucune tâche factive n'est affichée."
        />
      )} />
      <Route path="/notifications" element={(
        <RoutePlaceholder
          title="Notifications"
          icon={Bell}
          badge="necessite-backend"
          detail="Le centre de notifications attend un canal backend (événements de génération, crédits, sécurité). Les alertes locales de conversation passent déjà par les toasts Sonner."
        />
      )} />
      <Route path="/settings" element={(
        <RoutePlaceholder
          title="Paramètres"
          icon={Settings}
          badge="partiel"
          detail="Les paramètres complets (général, crédits, modèles, sécurité, profil) restent accessibles via l'icône Paramètres du shell principal ; cette route est une page d'attente honnête en attendant l'intégration des écrans dédiés."
        />
      )} />
      <Route path="*" element={<MainShell />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppRoutes />
      {/* Toasts Sonner : feedback succès/erreur/chargement de toute l'app */}
      <Toaster position="bottom-center" closeButton />
    </AppProvider>
  );
}
