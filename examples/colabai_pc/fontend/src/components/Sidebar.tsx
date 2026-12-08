import { useMemo, useState } from 'react';
import { Plus, Search, Settings, Coins, Pin, Trash2, PinOff, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { makeT } from '@/lib/i18n';
import { ColabLogo } from './Logo';
import { cn } from '@/lib/utils';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface Props {
  onNewChat: () => void;
  onOpenSettings: (tab?: string) => void;
  collapsed: boolean;
  /** Appelé après une navigation — ferme le tiroir sur mobile */
  onNavigate?: () => void;
}

export function Sidebar({ onNewChat, onOpenSettings, collapsed, onNavigate }: Props) {
  const { state, dispatch } = useApp();
  const t = makeT(state.settings.language);
  const [query, setQuery] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const pendingDelete = state.conversations.find(c => c.id === pendingDeleteId) ?? null;

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return state.conversations
      .filter(c => !q || c.title.toLowerCase().includes(q))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [state.conversations, query]);

  const pinned = filtered.filter(c => c.pinned);
  const others = filtered.filter(c => !c.pinned);

  if (collapsed) return null;

  const renderItem = (c: (typeof filtered)[number]) => (
    <div
      key={c.id}
      onClick={() => { dispatch({ type: 'SET_ACTIVE', id: c.id }); onNavigate?.(); }}
      className={cn(
        'group flex items-center gap-2 rounded-md px-2.5 py-2.5 text-[13px] cursor-pointer transition-colors duration-150',
        state.activeConversationId === c.id
          ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
          : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60'
      )}
    >
      {c.pinned && <Pin className="h-3 w-3 shrink-0 text-primary" />}
      <span className="flex-1 truncate">
        {state.security.hidePreviews ? '••••••••••' : c.title}
      </span>
      {/* Toujours visibles sur mobile (pas de survol au tactile),
          au survol sur desktop */}
      <div className="flex md:hidden md:group-hover:flex items-center gap-0.5">
        <button
          onClick={e => { e.stopPropagation(); dispatch({ type: 'UPSERT_CONVERSATION', conversation: { ...c, pinned: !c.pinned } }); }}
          className="min-h-[40px] min-w-[40px] p-1.5 rounded hover:bg-background/60 text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
          title={c.pinned ? t('unpin') : t('pin')}
          aria-label={c.pinned ? 'Retirer la épinglage' : 'Épingler la conversation'}
        >
          {c.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
        </button>
        <button
          onClick={e => { e.stopPropagation(); setPendingDeleteId(c.id); }}
          className="min-h-[40px] min-w-[40px] p-1.5 rounded hover:bg-background/60 text-muted-foreground hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/40"
          title={t('delete')}
          aria-label="Supprimer la conversation"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <aside className="w-[264px] shrink-0 h-full flex flex-col bg-sidebar border-r border-sidebar-border">
      {/* Brand */}
      <div className="flex items-center gap-2.5 px-4 pt-4 pb-3">
        <ColabLogo size={30} />
        <div className="leading-tight flex-1">
          <div className="font-semibold text-[15px] tracking-tight">ColabAI</div>
          <div className="text-[10px] text-muted-foreground">par Digital LAB GN</div>
        </div>
        {/* Fermeture du tiroir — mobile uniquement */}
        <button
          onClick={onNavigate}
          className="md:hidden p-2 rounded-md text-muted-foreground hover:bg-sidebar-accent transition-colors"
          title={t('close')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* New chat */}
      <div className="px-3 pb-2">
        <button
          onClick={() => { onNewChat(); onNavigate?.(); }}
          className="w-full flex items-center justify-center gap-2 rounded-full bg-primary text-primary-foreground py-2.5 text-[13px] font-medium hover:opacity-90 active:scale-[0.98] transition-all duration-150"
        >
          <Plus className="h-4 w-4" /> {t('newChat')}
        </button>
      </div>

      {/* Search */}
      <div className="px-3 pb-2">
        <div className="flex items-center gap-2 rounded-md bg-sidebar-accent/70 px-2.5 py-1.5">
          <Search className="h-3.5 w-3.5 text-muted-foreground" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={t('searchChats')}
            aria-label="Rechercher une conversation"
            className="bg-transparent outline-none text-[12.5px] w-full placeholder:text-muted-foreground min-h-[36px]"
          />
        </div>
      </div>

      {/* Conversations */}
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {pinned.length > 0 && (
          <>
            <div className="px-2 pt-2 pb-1 text-[10.5px] uppercase tracking-wider text-muted-foreground">{t('pinned')}</div>
            {pinned.map(renderItem)}
          </>
        )}
        <div className="px-2 pt-2 pb-1 text-[10.5px] uppercase tracking-wider text-muted-foreground">{t('conversations')}</div>
        {others.length === 0 && pinned.length === 0 && (
          <div className="px-3 py-6 text-center text-[12px] text-muted-foreground">{t('noConversations')}</div>
        )}
        {others.map(renderItem)}
      </div>

      {/* Credits */}
      <div className="mx-3 mb-2 rounded-md border border-border bg-card p-3">
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-1.5 text-[12px] font-medium">
            <Coins className="h-3.5 w-3.5 text-primary" />
            <span className="tabular-nums">{state.credits}</span>
            <span className="text-muted-foreground font-normal">{t('credits')}</span>
          </div>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary font-medium">{state.profile.plan}</span>
        </div>
        <div className="h-1.5 rounded-full bg-muted overflow-hidden mb-2">
          <div
            className="h-full rounded-full bg-primary transition-all duration-500"
            style={{ width: `${Math.min(100, (state.credits / 500) * 100)}%` }}
          />
        </div>
        <button
          onClick={() => onOpenSettings('credits')}
          className="w-full text-[11.5px] font-medium rounded-full border border-border py-1.5 hover:bg-accent transition-colors duration-150"
        >
          {t('buyCredits')}
        </button>
      </div>

      {/* Footer */}
      <div className="border-t border-sidebar-border p-2 flex items-center gap-1">
        <button
          onClick={() => onOpenSettings('general')}
          className="flex-1 flex items-center gap-2 rounded-md px-2.5 py-2 text-[12.5px] text-sidebar-foreground/80 hover:bg-sidebar-accent transition-colors duration-150"
        >
          <Settings className="h-4 w-4" /> {t('settings')}
        </button>
        <button
          onClick={() => onOpenSettings('security')}
          className="p-2 rounded-md text-sidebar-foreground/80 hover:bg-sidebar-accent transition-colors duration-150"
          title={t('security')}
        >
          <ShieldCheck className="h-4 w-4" />
        </button>
        <div
          className="h-8 w-8 rounded-full flex items-center justify-center text-white text-[12px] font-semibold shrink-0"
          style={{ background: state.profile.avatarColor }}
          title={state.profile.name}
        >
          {state.profile.name.charAt(0).toUpperCase()}
        </div>
      </div>

      <div className="px-4 pb-2 flex items-center gap-1 text-[9.5px] text-muted-foreground/70">
        <Sparkles className="h-2.5 w-2.5" /> ColabAI v2.6.0 · Digital LAB GN © 2026
      </div>

      {/* Confirmation additive : aucune suppression sans action explicite */}
      <AlertDialog open={pendingDelete !== null} onOpenChange={open => { if (!open) setPendingDeleteId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer cette conversation ?</AlertDialogTitle>
            <AlertDialogDescription>
              « {pendingDelete?.title ?? 'conversation'} » sera supprimée de cet appareil. Cette action ne peut pas être annulée.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 focus-visible:ring-2 focus-visible:ring-ring/40"
              onClick={() => {
                if (pendingDeleteId) dispatch({ type: 'DELETE_CONVERSATION', id: pendingDeleteId });
                setPendingDeleteId(null);
              }}
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  );
}
