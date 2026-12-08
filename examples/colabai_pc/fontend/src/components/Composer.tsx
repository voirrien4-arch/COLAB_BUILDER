import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Paperclip, Phone, Square, X, FileText, Image as ImageIcon, File as FileIcon, ChevronUp, Sparkles, Zap, Brain, Pencil, Eye, Settings as SettingsIcon, Download } from 'lucide-react';
import { toast } from 'sonner';
import type { Attachment, Settings } from '@/types';
import { useApp } from '@/lib/app-context';
import { MODEL_LABELS } from '@/lib/models';
import { makeT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { StatusBadge } from '@/lib/status-badge';
import { DrawingCanvas } from './DrawingCanvas';
import { ExportConversationButton } from '@/features';
import type { ExportMessage } from '@/features/export';

interface Props {
  isGenerating: boolean;
  onSend: (text: string, attachments: Attachment[], done?: (ok: boolean) => void) => void;
  onStop: () => void;
  onVoiceCall: () => void;
  prefill: string;
  onPrefillConsumed: () => void;
  droppedFiles: File[] | null;
  onDroppedConsumed: () => void;
  onPreview?: () => void;
  onOpenSettings?: () => void;
  /** Conversation courante adaptée pour l'export local (module N partie locale). */
  exportTitle?: string;
  exportMessages?: ExportMessage[];
}

const modelIcons: Record<Settings['model'], typeof Zap> = {
  'colabai-turbo': Zap,
  'colabai-pro': Sparkles,
  'colabai-reasoning': Brain,
};

// Parcours fichiers (B) : plafond 10 MiB et extensions acceptées.
// Aucune troncature silencieuse : un fichier refusé est signalé par toast
// et n'est pas ajouté au brouillon.
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg',
  'pdf', 'txt', 'md', 'csv', 'json',
  'py', 'js', 'ts', 'tsx', 'jsx', 'css', 'html', 'htm', 'xml', 'yaml', 'yml',
  'doc', 'docx', 'xls', 'xlsx', 'zip', 'ogg', 'mp3', 'wav',
]);

function extensionOf(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

export function Composer({ isGenerating, onSend, onStop, onVoiceCall, prefill, onPrefillConsumed, droppedFiles, onDroppedConsumed, onPreview, onOpenSettings, exportTitle, exportMessages }: Props) {
  const { state, dispatch } = useApp();
  const t = makeT(state.settings.language);
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [sendAnim, setSendAnim] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [drawingOpen, setDrawingOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Consommation du brouillon suggéré : réglage de l'état pendant le rendu
  // (ajustement dérivé d'une prop), plus d'état synchronisé dans un effet.
  const [lastPrefill, setLastPrefill] = useState<string>('');
  if (prefill && prefill !== lastPrefill) {
    setLastPrefill(prefill);
    setText(prev => prev.trim() ? prev : prefill);
  }
  // Focus seulement (aucun setState ici) quand une suggestion arrive.
  useEffect(() => {
    if (prefill) taRef.current?.focus();
  }, [prefill]);

  // Auto-grow
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 180) + 'px';
  }, [text]);

  // addFiles déclaré avant les effets qui l'utilisent (immutabilité).
  const addFiles = (files: FileList | File[]) => {
    Array.from(files).forEach(f => {
      const ext = extensionOf(f.name);
      if (f.size > MAX_FILE_BYTES) {
        toast.error('Fichier trop volumineux', {
          description: `« ${f.name} » fait ${(f.size / 1048576).toFixed(1)} Mo ; la limite est de 10 Mo. Aucun troncage n’est effectué.`,
        });
        return;
      }
      if (ALLOWED_EXTENSIONS.size && !ALLOWED_EXTENSIONS.has(ext)) {
        toast.error('Type de fichier non accepté', {
          description: `« ${f.name} » (extension ${ext || 'inconnue'}) ne peut pas être joint.`,
        });
        return;
      }
      const att: Attachment = {
        id: crypto.randomUUID(),
        name: f.name,
        size: f.size,
        type: f.type || 'application/octet-stream',
        progress: 0,
        status: 'uploading',
      };
      if (f.type.startsWith('image/')) att.previewUrl = URL.createObjectURL(f);
      setAttachments(prev => [...prev, att]);
      // Lecture locale (le vrai téléversement backend reste branché côté tâches ;
      // la progression reflète la lecture du fichier, jamais un succès simulé serveur).
      const reader = new FileReader();
      const start = Date.now();
      reader.onprogress = e => {
        if (e.lengthComputable) {
          const pct = Math.min(96, Math.round((e.loaded / e.total) * 100));
          setAttachments(prev => prev.map(a => (a.id === att.id ? { ...a, progress: Math.max(a.progress, pct) } : a)));
        }
      };
      reader.onload = () => {
        const elapsed = Date.now() - start;
        const remaining = Math.max(120, 500 - elapsed);
        setTimeout(() => {
          setAttachments(prev => prev.map(a => (a.id === att.id ? { ...a, progress: 100, status: 'done' } : a)));
        }, remaining);
      };
      reader.onerror = () => {
        setAttachments(prev => prev.map(a => (a.id === att.id ? { ...a, status: 'error' } : a)));
        toast.error('Lecture impossible', { description: `« ${f.name} » n’a pas pu être lu localement.` });
      };
      // Fichier lu en entier (pas de slice silencieux) ; la limite 10 Mo est
      // vérifiée avant lecture.
      reader.readAsArrayBuffer(f);
    });
  };

  // Fichiers déposés en glisser-déposer sur la fenêtre
  useEffect(() => {
    if (droppedFiles?.length) {
      addFiles(droppedFiles);
      onDroppedConsumed();
      taRef.current?.focus();
    }
  }, [droppedFiles, onDroppedConsumed]);

  // Fermer le menu quand on clique ailleurs
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleDrawingTransmit = (dataUrl: string, width: number, height: number) => {
    const att: Attachment = {
      id: crypto.randomUUID(),
      name: `dessin-${Date.now()}.png`,
      size: Math.round(dataUrl.length * 0.75),
      type: 'image/png',
      progress: 100,
      status: 'done',
      previewUrl: dataUrl,
      metadata: {
        attachment_kind: 'user_drawing',
        source: 'colabai_drawing_canvas',
        width,
        height,
      },
    };
    setAttachments(prev => [...prev, att]);
    setDrawingOpen(false);
    taRef.current?.focus();
  };

  const doSend = () => {
    if (isGenerating) return;
    if (!text.trim() && !attachments.some(a => a.status === 'done')) return;
    setSendAnim(true);
    const currentText = text;
    const currentAtts = attachments;
    // Le brouillon n'est effacé qu'après confirmation d'envoi (callback ok).
    // En cas d'échec réseau ou HTTP, le texte et les pièces restent saisis.
    onSend(currentText, currentAtts, (ok) => {
      setSendAnim(false);
      if (ok) {
        setText('');
        setAttachments([]);
        onPrefillConsumed();
      }
    });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && state.settings.sendWithEnter) {
      e.preventDefault();
      doSend();
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments(prev => prev.filter(x => x.id !== id));
  };

  const hasDrawing = attachments.some(a => a.metadata?.attachment_kind === 'user_drawing');
  const ModelIcon = modelIcons[state.settings.model];
  return (
    <div className="px-3 md:px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1">
      <div className="mx-auto max-w-3xl">
        {/* Attachments */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {attachments.map(a => (
              <div key={a.id} className="relative flex items-center gap-2 rounded-md border border-border bg-card pl-2 pr-7 py-1.5 text-[11.5px] msg-in overflow-hidden">
                {a.previewUrl ? (
                  <img src={a.previewUrl} alt="" className="h-6 w-6 rounded object-cover" />
                ) : a.type.startsWith('image/') ? <ImageIcon className="h-3.5 w-3.5 text-primary" />
                : a.type.includes('pdf') || a.type.includes('text') ? <FileText className="h-3.5 w-3.5 text-primary" />
                : <FileIcon className="h-3.5 w-3.5 text-primary" />}
                <span className="max-w-[140px] truncate">{a.name}</span>
                <span className="text-muted-foreground text-[10px]">{(a.size / 1024).toFixed(0)} Ko</span>
                <StatusBadge status="simulation" label="local" className="px-1.5 py-0 text-[9px]" />
                {a.status === 'uploading' && (
                  <span className="absolute bottom-0 left-0 h-[2.5px] bg-primary transition-all duration-200" style={{ width: `${a.progress}%` }} />
                )}
                {a.status === 'done' && <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'hsl(var(--success))' }} />}
                {a.status === 'error' && <span className="h-1.5 w-1.5 rounded-full bg-destructive" />}
                {/* Téléversement local : téléchargement possible des pièces visibles */}
                {a.previewUrl && (
                  <a
                    href={a.previewUrl}
                    download={a.name}
                    className="inline-flex items-center p-1 rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
                    aria-label={`Télécharger ${a.name}`}
                    title={`Télécharger ${a.name}`}
                  >
                    <Download className="h-3 w-3" />
                  </a>
                )}
                <button
                  onClick={() => removeAttachment(a.id)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 p-1.5 rounded hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
                  aria-label={`Retirer la pièce jointe ${a.name}`}
                  title="Retirer"
                >
                  <X className="h-3 w-3 text-muted-foreground" />
                </button>
              </div>
            ))}
          </div>
        )}
        {/* Message d'aide pour les dessins */}
        {hasDrawing && (
          <div className="mb-2 text-[11.5px] text-muted-foreground bg-primary/5 border border-primary/20 rounded-md px-3 py-2">
            Décrivez à ColabAI ce que vous voulez faire avec votre dessin.
          </div>
        )}
        {/* Export local de la conversation courante (Module N, partie locale) */}
        {exportMessages && exportMessages.length > 0 && (
          <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5">
            <ExportConversationButton title={exportTitle ?? 'Conversation'} messages={exportMessages} />
          </div>
        )}
        {/* Input box */}
        <div className="rounded-2xl border border-border bg-card shadow-[0_12px_40px_hsl(var(--foreground)/0.08)] focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-ring/20 transition-all">
          <textarea
            ref={taRef}
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            placeholder={t('placeholder')}
            aria-label="Message à envoyer à ColabAI"
            className="w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[16px] md:text-[14px] outline-none placeholder:text-muted-foreground max-h-[180px]"
          />
          <div className="flex items-center gap-1 px-2.5 pb-2.5">
            {/* Menu avec Plus d'options */}
            <div className="relative" ref={menuRef}>
              <button
                onClick={() => setMenuOpen(o => !o)}
                className="p-2.5 rounded-full text-muted-foreground hover:bg-accent hover:text-foreground transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
                title="Plus d'options"
                aria-label="Plus d'options"
                aria-expanded={menuOpen}
              >
                <Paperclip className="h-4 w-4" />
              </button>
              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                  <div className="absolute bottom-full left-0 mb-2 z-20 w-52 rounded-md border border-border bg-popover p-1 shadow-xl msg-in" role="menu">
                    <button
                      onClick={() => { fileRef.current?.click(); setMenuOpen(false); }}
                      className="w-full flex items-center gap-2.5 rounded px-2.5 py-2.5 text-[12.5px] transition-colors hover:bg-accent text-left focus-visible:ring-2 focus-visible:ring-ring/40"
                      role="menuitem"
                    >
                      <FileText className="h-4 w-4 text-primary" />
                      <span>Joindre un fichier</span>
                    </button>
                    <button
                      onClick={() => { setDrawingOpen(true); setMenuOpen(false); }}
                      className="w-full flex items-center gap-2.5 rounded px-2.5 py-2.5 text-[12.5px] transition-colors hover:bg-accent text-left focus-visible:ring-2 focus-visible:ring-ring/40"
                      role="menuitem"
                    >
                      <Pencil className="h-4 w-4 text-primary" />
                      <span>Dessiner</span>
                    </button>
                  </div>
                </>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              aria-hidden="true"
              onChange={e => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }}
            />
            {/* Model selector */}
            <div className="relative">
              <button
                onClick={() => setModelOpen(o => !o)}
                className="flex items-center gap-1.5 rounded-full px-2.5 py-2 text-[12px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
                aria-label="Choisir le modèle"
                aria-expanded={modelOpen}
              >
                <ModelIcon className="h-3.5 w-3.5 text-primary" />
                <span className="hidden sm:inline">{MODEL_LABELS[state.settings.model]}</span>
                <ChevronUp className={cn('h-3 w-3 transition-transform', !modelOpen && 'rotate-180')} />
              </button>
              {modelOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setModelOpen(false)} />
                  <div className="absolute bottom-full left-0 mb-2 z-20 w-60 rounded-md border border-border bg-popover p-1 shadow-xl msg-in" role="menu">
                    <div className="px-2.5 py-1.5 text-[10px] text-muted-foreground">
                      Coûts indicatifs locaux — le débit réel est décidé par le serveur.
                    </div>
                    {(Object.keys(MODEL_LABELS) as Settings['model'][]).map(m => {
                      const Icon = modelIcons[m];
                      const costs: Record<Settings['model'], number> = { 'colabai-turbo': 1, 'colabai-pro': 2, 'colabai-reasoning': 3 };
                      return (
                        <button
                          key={m}
                          onClick={() => { dispatch({ type: 'SET_SETTINGS', patch: { model: m } }); setModelOpen(false); }}
                          className={cn(
                            'w-full flex items-center gap-2.5 rounded px-2.5 py-2.5 text-[12.5px] transition-colors focus-visible:ring-2 focus-visible:ring-ring/40',
                            state.settings.model === m ? 'bg-accent font-medium' : 'hover:bg-accent/60'
                          )}
                          role="menuitem"
                        >
                          <Icon className="h-4 w-4 text-primary" />
                          <span className="flex-1 text-left">{MODEL_LABELS[m]}</span>
                          <span className="text-[10px] text-muted-foreground">{costs[m]} cr. est.</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
            <div className="flex-1" />
            {/* Boutons Preview et Settings (mobile-friendly) */}
            {onPreview && (
              <button
                onClick={onPreview}
                className="hidden sm:flex items-center gap-1.5 rounded-full px-2.5 py-2 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
                title="Prévisualiser"
                aria-label="Prévisualiser le projet"
              >
                <Eye className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Preview</span>
              </button>
            )}
            {onOpenSettings && (
              <button
                onClick={onOpenSettings}
                className="hidden sm:flex items-center gap-1.5 rounded-full px-2.5 py-2 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
                title="Paramètres"
                aria-label="Ouvrir les paramètres"
              >
                <SettingsIcon className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              onClick={onVoiceCall}
              className="p-2.5 rounded-full text-muted-foreground hover:bg-accent hover:text-foreground transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
              title={t('voiceCall')}
              aria-label={t('voiceCall')}
            >
              <Phone className="h-4 w-4" />
            </button>
            {isGenerating ? (
              <button
                onClick={onStop}
                className="flex items-center gap-1.5 rounded-full bg-foreground text-background px-3.5 py-2.5 text-[12.5px] font-medium hover:opacity-85 active:scale-95 transition-all focus-visible:ring-2 focus-visible:ring-ring/40 min-h-[44px]"
              >
                <Square className="h-3 w-3 fill-current" /> {t('stop')}
              </button>
            ) : (
              <button
                onClick={doSend}
                disabled={(!text.trim() && !attachments.some(a => a.status === 'done')) || attachments.some(a => a.status === 'uploading')}
                className={cn(
                  'rounded-full bg-primary text-primary-foreground p-3 hover:opacity-90 active:scale-90 transition-all disabled:opacity-30 disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-ring/40',
                  sendAnim && 'send-fly'
                )}
                title={t('send')}
                aria-label={t('send')}
              >
                <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
              </button>
            )}
          </div>
        </div>
        <div className="mt-1.5 text-center text-[10px] text-muted-foreground/70">
          ColabAI peut faire des erreurs · Propulsé par Digital LAB GN
        </div>
      </div>
      <DrawingCanvas
        open={drawingOpen}
        onClose={() => setDrawingOpen(false)}
        onTransmit={handleDrawingTransmit}
      />
    </div>
  );
}
