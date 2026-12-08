import { useEffect, useMemo, useState } from 'react';
import {
  Smartphone, Tablet, Monitor, RotateCw, ExternalLink, Link2, Check,
  Maximize2, Minimize2, Eye, Loader2, FolderOpen, AlertTriangle, RefreshCw,
} from 'lucide-react';
import { API_BASE, listProjects, ApiError, type ProjectSummary } from '@/lib/api';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/lib/status-badge';
import { makeT } from '@/lib/i18n';
import { useApp } from '@/lib/app-context';
import { cn } from '@/lib/utils';

// ColabAI — Panneau de prévisualisation du projet généré.
//   - choix du projet à prévisualiser (liste réelle du compte) ;
//   - bascule Téléphone / Tablette / Ordinateur (largeurs réelles) ;
//   - actualisation sans recharger toute l'app ;
//   - ouverture dans un onglet dédié + copie du lien public de preview ;
//   - mode plein écran ;
//   - états chargement / vide / erreur explicites (jamais de projet fictif).
interface Props {
  /** Projet suggéré depuis le chat (si un build vient de se terminer) */
  suggestedProjectId?: string | null;
}
type Device = 'phone' | 'tablet' | 'desktop';
const DEVICE_WIDTHS: Record<Device, number | null> = {
  phone: 390,
  tablet: 768,
  desktop: null, // pleine largeur du panneau
};
export function PreviewPanel({ suggestedProjectId }: Props) {
  const { state } = useApp();
  const t = makeT(state.settings.language);
  const [device, setDevice] = useState<Device>('phone'); // phone-first
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [frameError, setFrameError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(suggestedProjectId ?? null);
  const [loadingProjects, setLoadingProjects] = useState(true);

  useEffect(() => {
    let mounted = true;
    listProjects()
      .then(list => {
        if (!mounted) return;
        const withVersion = (list ?? []).filter(p => p.current_version_id);
        setProjects(withVersion);
        setSelectedId(prev => {
          if (prev && withVersion.some(p => p.id === prev)) return prev;
          return withVersion[0]?.id ?? null;
        });
        setProjectsError(null);
      })
      .catch((err: unknown) => {
        if (!mounted) return;
        const message = err instanceof ApiError ? err.friendly.description
          : err instanceof Error ? err.message
          : 'Impossible de charger les projets.';
        setProjectsError(message);
      })
      .finally(() => { if (mounted) setLoadingProjects(false); });
    return () => { mounted = false; };
  }, []);

  const previewUrl = useMemo(
    () => (selectedId ? `${API_BASE}/preview/${selectedId}` : null),
    [selectedId]
  );
  const copyLink = async () => {
    if (!previewUrl) return;
    try {
      await navigator.clipboard.writeText(previewUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard indisponible (contexte non sécurisé) : fallback sélection
      window.prompt(t('copyLink'), previewUrl);
    }
  };
  const deviceButtons: Array<[Device, typeof Smartphone, string]> = [
    ['phone', Smartphone, t('phoneView')],
    ['tablet', Tablet, t('tabletView')],
    ['desktop', Monitor, t('desktopView')],
  ];

  if (loadingProjects) {
    return (
      <div className="flex-1 flex flex-col gap-3 p-3" aria-label="Chargement des projets">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  }

  if (projectsError) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center px-8 text-muted-foreground gap-3">
        <AlertTriangle className="h-8 w-8 text-destructive opacity-70" />
        <p className="text-[13px] font-medium text-foreground">Chargement des projets impossible</p>
        <p className="text-[11.5px] max-w-[260px]">{projectsError}</p>
        <StatusBadge status="necessite-backend" />
        <button
          onClick={() => { setLoadingProjects(true); setReloadKey(k => k + 1); }}
          className="mt-1 inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-[12px] font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40 min-h-[40px]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Réessayer
        </button>
      </div>
    );
  }

  if (!previewUrl) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center px-8 text-muted-foreground gap-2">
        <Eye className="h-10 w-10 mb-3 opacity-30" />
        <p className="text-[13px] font-medium text-foreground">{t('noPreviewTitle')}</p>
        <p className="text-[11.5px] opacity-80 max-w-[260px]">{t('noPreviewSub')}</p>
        <StatusBadge status="necessite-backend" className="mt-2" />
      </div>
    );
  }
  const frame = (
    <div className="flex-1 flex flex-col min-h-0 bg-background">
      {/* Sélecteur de projet */}
      {projects.length > 1 && (
        <div className="flex items-center gap-2 px-2 py-1.5 border-b border-border">
          <FolderOpen className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <select
            value={selectedId ?? ''}
            onChange={e => { setSelectedId(e.target.value); setLoading(true); setFrameError(false); }}
            aria-label="Choisir un projet à prévisualiser"
            className="flex-1 min-w-0 h-9 rounded-md border border-border bg-background px-2 text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            {projects.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
      )}
      {/* Barre d'outils — cibles tactiles ≥ 40px */}
      <div className="flex items-center gap-1 px-2 py-2 border-b border-border flex-wrap">
        <div className="flex gap-0.5 rounded-md border border-border p-0.5" role="group" aria-label="Taille d'écran">
          {deviceButtons.map(([d, Icon, label]) => (
            <button
              key={d}
              onClick={() => setDevice(d)}
              title={label}
              aria-label={label}
              aria-pressed={device === d}
              className={cn(
                'flex items-center justify-center h-10 w-10 rounded transition-colors focus-visible:ring-2 focus-visible:ring-ring/40',
                device === d ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent'
              )}
            >
              <Icon className="h-4 w-4" />
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <button
          onClick={() => { setLoading(true); setFrameError(false); setReloadKey(k => k + 1); }}
          title={t('refresh')}
          aria-label={t('refresh')}
          className="flex items-center justify-center h-10 w-10 rounded-md text-muted-foreground hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <RotateCw className={cn('h-4 w-4', loading && 'animate-spin')} />
        </button>
        <button
          onClick={copyLink}
          title={t('copyLink')}
          aria-label={t('copyLink')}
          className="flex items-center justify-center h-10 w-10 rounded-md text-muted-foreground hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          {copied ? <Check className="h-4 w-4 text-[hsl(var(--success))]" /> : <Link2 className="h-4 w-4" />}
        </button>
        <button
          onClick={() => previewUrl && window.open(previewUrl, '_blank')}
          title={t('openInNewTab')}
          aria-label={t('openInNewTab')}
          className="flex items-center justify-center h-10 w-10 rounded-md text-muted-foreground hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <ExternalLink className="h-4 w-4" />
        </button>
        <button
          onClick={() => setFullscreen(f => !f)}
          title={fullscreen ? 'Réduire' : 'Plein écran'}
          aria-label={fullscreen ? 'Réduire le plein écran' : 'Passer en plein écran'}
          aria-pressed={fullscreen}
          className="flex items-center justify-center h-10 w-10 rounded-md text-muted-foreground hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
      </div>
      {copied && (
        <div className="px-3 py-1.5 text-[11px] text-[hsl(var(--success))] bg-[hsl(var(--success)/0.1)] border-b border-border" role="status">
          {t('copied')}
        </div>
      )}
      {/* Cadre de prévisualisation */}
      <div className="flex-1 min-h-0 overflow-auto bg-muted/30 flex justify-center p-2">
        <div
          className={cn(
            'h-full bg-card border border-border overflow-hidden transition-all duration-300',
            device !== 'desktop' && 'rounded-xl shadow-lg',
            device === 'phone' && 'rounded-[24px]'
          )}
          style={{ width: DEVICE_WIDTHS[device] ? `${DEVICE_WIDTHS[device]}px` : '100%', maxWidth: '100%' }}
        >
          {loading && (
            <div className="flex items-center gap-2 px-3 py-2 text-[11.5px] text-muted-foreground border-b border-border" role="status">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Chargement de l'aperçu…
            </div>
          )}
          {frameError && (
            <div className="flex items-center gap-2 px-3 py-2 text-[11.5px] text-destructive border-b border-destructive/30" role="alert">
              <AlertTriangle className="h-3.5 w-3.5" /> L'aperçu n'est pas disponible (rendu serveur indisponible).
            </div>
          )}
          <iframe
            key={`${previewUrl}-${reloadKey}`}
            src={previewUrl}
            title="Aperçu du projet"
            className="w-full h-full border-0"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            onLoad={() => setLoading(false)}
            onError={() => { setLoading(false); setFrameError(true); }}
          />
        </div>
      </div>
    </div>
  );
  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-50 bg-background flex flex-col">
        {frame}
      </div>
    );
  }
  return frame;
}
