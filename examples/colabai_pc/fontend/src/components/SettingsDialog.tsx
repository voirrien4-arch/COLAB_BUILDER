import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  X, Settings as SettingsIcon, Sparkles, Coins, ShieldCheck, User,
  Sun, Moon, Monitor, Check, Smartphone, Globe, Trash2, LogOut, KeyRound,
} from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { MODEL_LABELS } from '@/lib/models';
import { isAuthenticated, listCreditTransactions, ApiError, type ServerTransaction } from '@/lib/api';
import { StatusBadge } from '@/lib/status-badge';
import { BudgetPanel } from '@/features';
import type { BudgetTransaction } from '@/features/budget';
import { serverTxToBudget } from '@/lib/features-adapters';
import type { Settings } from '@/types';
import { cn } from '@/lib/utils';
// ColabAI — Paramètres repensés pour être compris par TOUS :
//   - chaque réglage a un nom simple et une phrase qui explique à quoi il
//     sert (plus de jargon comme « température » sans contexte) ;
//   - mobile d'abord : plein écran sur téléphone, onglets en pastilles
//     défilables, cibles tactiles d'au moins 44px ;
//   - honnêteté des états : packs, plans, 2FA et sessions sont étiquetés
//     simulation locale tant que le backend de facturation/sécurité n'est pas
//     branché (aucun crédit fictif crédité par un clic).
interface Props {
  open: boolean;
  tab: string;
  onClose: () => void;
  onLocked: () => void;
  /** Relance la visite guidée (module P) depuis les paramètres. */
  onRevisitTour?: () => void;
}

const tabs = [
  { id: 'general', label: 'Général', icon: SettingsIcon },
  { id: 'model', label: 'Modèle IA', icon: Sparkles },
  { id: 'credits', label: 'Crédits', icon: Coins },
  { id: 'security', label: 'Sécurité', icon: ShieldCheck },
  { id: 'profile', label: 'Profil', icon: User },
];

function Row({ label, desc, children }: { label: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3.5 border-b border-border last:border-0">
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium">{label}</div>
        {desc && <div className="text-[12px] text-muted-foreground mt-0.5 leading-snug">{desc}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** Interrupteur large, facile à toucher (44px de haut). */
function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      onClick={() => onChange(!checked)}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cn('relative h-8 w-14 rounded-full transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring/40', checked ? 'bg-primary' : 'bg-muted')}
    >
      <span className={cn('absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all duration-200', checked ? 'left-7' : 'left-1')} />
    </button>
  );
}

/** Groupe de pastilles de sélection — grandes, lisibles, tactiles. */
function ChipGroup<T extends string>({ options, value, onChange }: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex gap-1 rounded-lg border border-border p-1" role="group">
      {options.map(o => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cn(
            'px-3 min-h-[36px] rounded-md text-[12.5px] transition-colors focus-visible:ring-2 focus-visible:ring-ring/40',
            value === o.value ? 'bg-primary text-primary-foreground font-medium' : 'text-muted-foreground hover:bg-accent'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SettingsDialog({ open, tab, onClose, onLocked, onRevisitTour }: Props) {
  const { state, dispatch } = useApp();
  const [activeTab, setActiveTab] = useState(tab);
  const [lastPropTab, setLastPropTab] = useState(tab);
  const [pinInput, setPinInput] = useState('');
  const [pinStep, setPinStep] = useState<'idle' | 'create' | 'confirm'>('idle');
  const [pinTemp, setPinTemp] = useState('');
  const [pinError, setPinError] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [serverTx, setServerTx] = useState<ServerTransaction[] | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const budgetTransactions: BudgetTransaction[] = (serverTx ?? []).map(serverTxToBudget);

  // Synchronisation d'onglet pendant le rendu (état dérivé de la prop,
  // plus de setState dans un effet).
  if (open && tab !== lastPropTab) {
    setLastPropTab(tab);
    setActiveTab(tab);
  }

  // Échap ferme la modale ; le focus revient au bouton d'ouverture via le
  // comportement natif du navigateur (le focus n'est jamais piégé sans
  // retour). Aucun setState dans l'effet.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Transactions serveur (GET /api/v1/credits/transactions) ; silence
  // gardé en mode non connecté, message explicite en erreur réseau/HTTP.
  // Requête serveur réservée aux comptes connectés ; en mode local, aucun
  // setState synchrone (le badge « compte non connecté » est dérivé au rendu).
  useEffect(() => {
    if (!open || activeTab !== 'credits' || !isAuthenticated()) return;
    let mounted = true;
    listCreditTransactions()
      .then(list => { if (mounted) { setServerTx(list); setTxError(null); } })
      .catch((err: unknown) => {
        if (!mounted) return;
        setTxError(err instanceof ApiError ? err.friendly.description : 'Historique serveur indisponible.');
        setServerTx([]);
      });
    return () => { mounted = false; };
  }, [open, activeTab]);

  if (!open) return null;
  const current = tabs.find(t => t.id === activeTab) ? activeTab : 'general';
  const s = state.settings;
  const sec = state.security;

  const setS = (patch: Partial<Settings>) => dispatch({ type: 'SET_SETTINGS', patch });

  const creditPacks = [
    { credits: 100, price: '4,99 €', bonus: null as string | null },
    { credits: 300, price: '12,99 €', bonus: '+30 offerts' },
    { credits: 1000, price: '34,99 €', bonus: '+200 offerts' },
  ];

  const handlePackClick = (p: (typeof creditPacks)[number]) => {
    // Simulation locale honnête : aucun ADD_CREDITS, aucun achat factice.
    toast.info('Pack en démonstration locale', {
      description: `« ${p.credits} crédits · ${p.price} » est une maquette. Aucun paiement n’est effectué et le solde n’est pas modifié ; le branchement paiement viendra avec le backend de facturation.`,
    });
  };

  const handlePin = () => {
    if (pinStep === 'create') {
      if (pinInput.length < 4) { setPinError('4 chiffres minimum'); return; }
      setPinTemp(pinInput); setPinInput(''); setPinStep('confirm'); setPinError('');
    } else if (pinStep === 'confirm') {
      if (pinInput === pinTemp) {
        dispatch({ type: 'SET_SECURITY', patch: { pin: pinTemp, appLockEnabled: true } });
        setPinStep('idle'); setPinInput(''); setPinError('');
      } else {
        setPinError('Les codes ne correspondent pas'); setPinInput('');
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />

      {/* Plein écran sur mobile, fenêtre centrée sur desktop */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-dialog-title"
        className="relative w-full sm:max-w-2xl h-[100dvh] sm:h-[min(600px,90dvh)] sm:rounded-xl border border-border bg-card shadow-2xl flex flex-col sm:flex-row overflow-hidden msg-in"
      >
        {/* Navigation — pastilles horizontales défilables sur mobile,
            colonne latérale sur desktop */}
        <div className="shrink-0 sm:w-[190px] border-b sm:border-b-0 sm:border-r border-border bg-muted/40 p-2 flex sm:flex-col gap-1 overflow-x-auto sm:overflow-x-visible">
          <div className="hidden sm:block px-2 py-2.5 text-[13px] font-semibold" id="settings-dialog-title">Paramètres</div>
          {tabs.map(t => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              aria-current={current === t.id ? 'page' : undefined}
              className={cn(
                'flex items-center gap-2 rounded-lg px-3 py-2.5 text-[13px] whitespace-nowrap transition-colors min-h-[44px] focus-visible:ring-2 focus-visible:ring-ring/40',
                current === t.id ? 'bg-accent font-medium' : 'text-muted-foreground hover:bg-accent/50'
              )}
            >
              <t.icon className="h-4 w-4" /> {t.label}
              {t.id === 'credits' && (
                <span className="ml-1 sm:ml-auto text-[11px] font-semibold text-primary tabular-nums">{state.credits}</span>
              )}
            </button>
          ))}
          <div className="hidden sm:block mt-auto px-2 py-2 text-[9.5px] text-muted-foreground/70">ColabAI v2.6.0<br />Digital LAB GN</div>
        </div>

        {/* Contenu */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-border">
            <span className="text-[15px] font-semibold">{tabs.find(t => t.id === current)?.label}</span>
            <button onClick={onClose} className="p-2.5 rounded-md text-muted-foreground hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 min-h-[40px] min-w-[40px]" title="Fermer" aria-label="Fermer les paramètres">
              <X className="h-[18px] w-[18px]" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-2 pb-[env(safe-area-inset-bottom)]">
            {/* ------- Général ------- */}
            {current === 'general' && (
              <div>
                <Row label="Thème" desc="Clair, sombre, ou identique à votre téléphone.">
                  <div className="flex gap-1 rounded-lg border border-border p-1">
                    {([['light', Sun], ['dark', Moon], ['system', Monitor]] as const).map(([v, Icon]) => (
                      <button
                        key={v}
                        onClick={() => setS({ theme: v })}
                        title={v === 'light' ? 'Clair' : v === 'dark' ? 'Sombre' : 'Automatique'}
                        aria-label={v === 'light' ? 'Thème clair' : v === 'dark' ? 'Thème sombre' : 'Thème automatique'}
                        className={cn('h-10 w-10 flex items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:ring-ring/40', s.theme === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent')}
                      >
                        <Icon className="h-4 w-4" />
                      </button>
                    ))}
                  </div>
                </Row>
                <Row label="Langue" desc="La langue des menus et des boutons.">
                  <ChipGroup
                    options={[{ value: 'fr', label: 'Français' }, { value: 'en', label: 'English' }]}
                    value={s.language}
                    onChange={l => setS({ language: l })}
                  />
                </Row>
                <Row label="Taille du texte" desc={`Agrandit ou réduit tout le texte. Actuellement ${s.fontSize}.`}>
                  <input
                    type="range" min={13} max={18} value={s.fontSize}
                    onChange={e => setS({ fontSize: Number(e.target.value) })}
                    className="w-32 h-8 accent-[hsl(var(--primary))]"
                    aria-label="Taille du texte"
                  />
                </Row>
                <Row label="Envoyer avec la touche Entrée" desc="Si désactivé, Entrée fait un saut de ligne (utile pour les longs messages).">
                  <Toggle checked={s.sendWithEnter} onChange={v => setS({ sendWithEnter: v })} label="Envoyer avec Entrée" />
                </Row>
                <Row label="Sons" desc="Petit bip quand vous envoyez un message et quand ColabAI répond.">
                  <Toggle checked={s.sounds} onChange={v => setS({ sounds: v })} label="Sons" />
                </Row>
                <Row label="Réduire les animations" desc="Moins de mouvements à l'écran — plus confortable et économise la batterie.">
                  <Toggle checked={s.reduceMotion} onChange={v => setS({ reduceMotion: v })} label="Réduire les animations" />
                </Row>
                <Row label="Visite guidée" desc="Revoir la présentation des principales fonctions ; jamais bloquante (Passer ou Échap).">
                  <button
                    onClick={onRevisitTour}
                    disabled={!onRevisitTour}
                    className="rounded-md border border-border px-4 py-2.5 text-[13px] font-medium hover:bg-accent transition-colors min-h-[44px] focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-40"
                  >
                    Revisiter la visite
                  </button>
                </Row>
              </div>
            )}

            {/* ------- Modèle ------- */}
            {current === 'model' && (
              <div>
                <div className="flex items-center gap-2 flex-wrap py-3">
                  <p className="text-[12.5px] text-muted-foreground leading-snug flex-1 min-w-[200px]">
                    Choisissez comment ColabAI vous répond. <span className="text-foreground font-medium">Turbo suffit dans la plupart des cas.</span>
                  </p>
                  <StatusBadge status="partiel" label="Coûts indicatifs locaux" />
                </div>
                <div className="space-y-2 pb-2">
                  {(Object.keys(MODEL_LABELS) as Settings['model'][]).map(m => (
                    <button
                      key={m}
                      onClick={() => setS({ model: m })}
                      aria-pressed={s.model === m}
                      className={cn(
                        'w-full flex items-center gap-3 rounded-lg border p-4 text-left transition-all min-h-[64px] focus-visible:ring-2 focus-visible:ring-ring/40',
                        s.model === m ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'
                      )}
                    >
                      <span className={cn('flex h-5 w-5 items-center justify-center rounded-full border-2', s.model === m ? 'border-primary' : 'border-muted-foreground/40')}>
                        {s.model === m && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}
                      </span>
                      <span className="flex-1">
                        <span className="block text-[14px] font-medium">
                          {MODEL_LABELS[m]}
                          {m === 'colabai-turbo' && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary font-medium">Recommandé</span>}
                        </span>
                        <span className="block text-[12px] text-muted-foreground mt-0.5">
                          {m === 'colabai-turbo' && 'Le plus rapide · coût indicatif local 1 crédit'}
                          {m === 'colabai-pro' && 'Réponses plus soignées · coût indicatif local 2 crédits'}
                          {m === 'colabai-reasoning' && 'Problèmes complexes (code, maths, analyse) · coût indicatif local 3 crédits'}
                        </span>
                      </span>
                      {s.model === m && <Check className="h-4 w-4 text-primary shrink-0" />}
                    </button>
                  ))}
                </div>
                <Row label="Créativité" desc={`Bas = réponses précises et directes. Haut = réponses plus imaginatives. Actuellement ${s.temperature.toFixed(1)}.`}>
                  <input
                    type="range" min={0} max={1} step={0.1} value={s.temperature}
                    onChange={e => setS({ temperature: Number(e.target.value) })}
                    className="w-32 h-8 accent-[hsl(var(--primary))]"
                    aria-label="Créativité"
                  />
                </Row>
                <Row label="Montrer la réflexion" desc="Affiche les étapes de raisonnement de ColabAI avant sa réponse.">
                  <Toggle checked={s.thinkingMode} onChange={v => setS({ thinkingMode: v })} label="Montrer la réflexion" />
                </Row>
                <Row label="Longueur des réponses" desc="Court va à l'essentiel, détaillé explique en profondeur.">
                  <ChipGroup
                    options={[
                      { value: 'court', label: 'Court' },
                      { value: 'standard', label: 'Standard' },
                      { value: 'détaillé', label: 'Détaillé' },
                    ]}
                    value={s.responseLength}
                    onChange={l => setS({ responseLength: l })}
                  />
                </Row>
                <Row label="Vitesse d'affichage" desc="À quel rythme la réponse s'affiche à l'écran (n'influence pas la qualité).">
                  <ChipGroup
                    options={[
                      { value: 'lente', label: 'Lente' },
                      { value: 'normale', label: 'Normale' },
                      { value: 'rapide', label: 'Rapide' },
                    ]}
                    value={s.streamSpeed}
                    onChange={l => setS({ streamSpeed: l })}
                  />
                </Row>
              </div>
            )}

            {/* ------- Crédits ------- */}
            {current === 'credits' && (
              <div>
                <div className="my-3 rounded-lg border border-border bg-gradient-to-br from-primary/10 to-transparent p-4 flex items-center gap-4">
                  <Coins className="h-9 w-9 text-primary shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[24px] font-bold tabular-nums">{state.credits} <span className="text-[13px] font-normal text-muted-foreground">crédits</span></div>
                    <div className="text-[11.5px] text-muted-foreground flex items-center gap-1.5 flex-wrap">
                      Plan {state.profile.plan} · Digital LAB GN
                      {state.creditsSynced
                        ? <span className="text-[hsl(var(--success))]">· solde serveur synchronisé</span>
                        : <StatusBadge status="simulation" label="Estimation locale" />}
                    </div>
                  </div>
                </div>
                <p className="text-[12px] text-muted-foreground pb-1 leading-snug">
                  Chaque message consomme des crédits selon le modèle choisi. En cas de panne serveur, le message est remboursé localement. Le débit réel est réservé au serveur.
                </p>
                <div className="flex items-center gap-2 py-2">
                  <div className="text-[13px] font-medium flex-1">Recharger mon solde</div>
                  <StatusBadge status="simulation" label="Simulation locale — aucun achat réel" />
                </div>
                <div className="grid grid-cols-3 gap-2 pb-3">
                  {creditPacks.map(p => (
                    <button
                      key={p.credits}
                      onClick={() => handlePackClick(p)}
                      aria-label={`Pack ${p.credits} crédits ${p.price} (démonstration locale)`}
                      className="rounded-lg border border-border p-3 min-h-[88px] text-center hover:border-primary hover:bg-primary/5 transition-all active:scale-95 focus-visible:ring-2 focus-visible:ring-ring/40"
                    >
                      <div className="text-[18px] font-bold tabular-nums">{p.credits}</div>
                      <div className="text-[10px] text-muted-foreground">crédits</div>
                      {p.bonus && <div className="mt-0.5 text-[9.5px] font-medium text-primary">{p.bonus}</div>}
                      <div className="mt-1 text-[12px] font-semibold">{p.price}</div>
                    </button>
                  ))}
                </div>

                {/* Module D — budget honnête : solde serveur ou estimation locale,
                    bouton de rechargement désactivé sans route de paiement. */}
                <BudgetPanel
                  credits={state.creditsSynced ? state.credits : null}
                  transactions={budgetTransactions}
                />

                {/* Historique serveur (authentifié) */}
                <div className="text-[13px] font-medium py-2 flex items-center gap-2">
                  <span>Historique serveur</span>
                  {!isAuthenticated() && <StatusBadge status="partiel" label="Compte non connecté" />}
                  {isAuthenticated() && serverTx === null && !txError && <span className="text-[10px] text-muted-foreground">vérification…</span>}
                  {isAuthenticated() && serverTx !== null && !txError && <StatusBadge status="available" label="Connecté" />}
                </div>
                {txError && (
                  <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-[12px] text-destructive mb-2" role="alert">
                    {txError}
                  </div>
                )}
                <div className="rounded-lg border border-border divide-y divide-border max-h-40 overflow-y-auto mb-3">
                  {serverTx === null && !txError && (
                    <div className="px-3 py-4 text-center text-[12px] text-muted-foreground">
                      {isAuthenticated() ? 'Chargement de l’historique…' : 'Connectez-vous pour synchroniser l’historique et le solde réels.'}
                    </div>
                  )}
                  {serverTx !== null && serverTx.length === 0 && (
                    <div className="px-3 py-4 text-center text-[12px] text-muted-foreground">
                      Aucune transaction serveur pour le moment.
                    </div>
                  )}
                  {serverTx?.map(tr => (
                    <div key={tr.id} className="flex items-center gap-3 px-3 py-2.5 text-[12.5px]">
                      <span className="flex-1 truncate">{tr.label || tr.description || 'Transaction'}</span>
                      <span className="text-[10.5px] text-muted-foreground">
                        {tr.created_at ? new Date(tr.created_at).toLocaleDateString('fr-FR') : '—'}
                      </span>
                      <span className={cn('font-semibold tabular-nums', tr.amount > 0 ? 'text-[hsl(var(--success))]' : 'text-foreground')}>
                        {tr.amount > 0 ? '+' : ''}{tr.amount}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Historique local de l'appareil */}
                <div className="text-[13px] font-medium py-2 flex items-center gap-2">
                  <span>Historique local (cet appareil)</span>
                  <StatusBadge status="simulation" className="text-[9.5px]" />
                </div>
                <div className="rounded-lg border border-border divide-y divide-border max-h-52 overflow-y-auto mb-3">
                  {state.transactions.length === 0 && (
                    <div className="px-3 py-4 text-center text-[12px] text-muted-foreground">Aucune transaction pour le moment.</div>
                  )}
                  {state.transactions.map(tr => (
                    <div key={tr.id} className="flex items-center gap-3 px-3 py-2.5 text-[12.5px]">
                      <span className="flex-1 truncate">{tr.label}</span>
                      <span className="text-[10.5px] text-muted-foreground">{new Date(tr.date).toLocaleDateString('fr-FR')}</span>
                      <span className={cn('font-semibold tabular-nums', tr.amount > 0 ? 'text-[hsl(var(--success))]' : 'text-foreground')}>
                        {tr.amount > 0 ? '+' : ''}{tr.amount}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ------- Sécurité ------- */}
            {current === 'security' && (
              <div>
                <Row label="Verrouiller ColabAI par un code" desc={sec.appLockEnabled ? 'Code activé — ColabAI demande votre code à l’ouverture.' : 'Personne ne pourra ouvrir ColabAI sans votre code.'}>
                  <Toggle
                    checked={sec.appLockEnabled}
                    onChange={v => {
                      if (v && !sec.pin) { setPinStep('create'); setPinInput(''); setPinError(''); }
                      else if (!v) dispatch({ type: 'SET_SECURITY', patch: { appLockEnabled: false } });
                    }}
                    label="Verrouillage par code"
                  />
                </Row>
                {pinStep !== 'idle' && (
                  <div className="my-2 rounded-lg border border-primary/40 bg-primary/5 p-4 quiz-in">
                    <div className="flex items-center gap-2 text-[13px] font-medium mb-2">
                      <KeyRound className="h-4 w-4 text-primary" />
                      {pinStep === 'create' ? 'Choisissez votre code (4 chiffres ou plus)' : 'Retapez le même code pour confirmer'}
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      <input
                        type="password" inputMode="numeric" maxLength={6} value={pinInput}
                        onChange={e => { setPinInput(e.target.value.replace(/\D/g, '')); setPinError(''); }}
                        placeholder="••••"
                        aria-label="Code PIN"
                        className="w-32 rounded-md border border-input bg-background px-3 py-2.5 text-[16px] tracking-[0.3em] outline-none focus:ring-2 focus:ring-ring/40"
                      />
                      <button onClick={handlePin} className="rounded-md bg-primary text-primary-foreground px-4 py-2.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-ring/40 min-h-[44px]">Valider</button>
                      <button onClick={() => { setPinStep('idle'); setPinInput(''); }} className="rounded-md border border-border px-4 py-2.5 text-[13px] focus-visible:ring-2 focus-visible:ring-ring/40 min-h-[44px]">Annuler</button>
                    </div>
                    {pinError && <div className="mt-1.5 text-[12px] text-destructive" role="alert">{pinError}</div>}
                  </div>
                )}
                {sec.appLockEnabled && (
                  <Row label="Verrouiller tout de suite">
                    <button
                      onClick={() => { dispatch({ type: 'SET_LOCKED', locked: true }); onLocked(); }}
                      className="rounded-md border border-border px-4 py-2.5 text-[13px] hover:bg-accent transition-colors min-h-[44px] focus-visible:ring-2 focus-visible:ring-ring/40"
                    >
                      Verrouiller
                    </button>
                  </Row>
                )}
                <Row label="Verrouillage automatique" desc={`ColabAI se verrouille tout seul après ${sec.autoLockMinutes} min sans activité.`}>
                  <ChipGroup
                    options={[
                      { value: '1', label: '1 min' }, { value: '5', label: '5 min' },
                      { value: '15', label: '15 min' }, { value: '30', label: '30 min' },
                    ]}
                    value={String(sec.autoLockMinutes)}
                    onChange={m => dispatch({ type: 'SET_SECURITY', patch: { autoLockMinutes: Number(m) } })}
                  />
                </Row>
                <Row label="Double vérification (2FA)" desc="Un code vous est envoyé par email à chaque connexion — protection renforcée.">
                  <div className="flex items-center gap-2">
                    <Toggle checked={sec.twoFactor} onChange={v => dispatch({ type: 'SET_SECURITY', patch: { twoFactor: v } })} label="Double vérification" />
                    <StatusBadge status="necessite-backend" label="Service serveur requis" className="text-[9.5px]" />
                  </div>
                </Row>
                <Row label="Protéger mon historique" desc="Chiffre vos conversations enregistrées sur cet appareil.">
                  <Toggle checked={sec.encryptHistory} onChange={v => dispatch({ type: 'SET_SECURITY', patch: { encryptHistory: v } })} label="Protéger l'historique" />
                </Row>
                <Row label="Masquer les titres" desc="Cache les titres de conversations dans le menu — utile si on regarde votre écran.">
                  <Toggle checked={sec.hidePreviews} onChange={v => dispatch({ type: 'SET_SECURITY', patch: { hidePreviews: v } })} label="Masquer les titres" />
                </Row>

                <div className="flex items-center gap-2 py-2 mt-2">
                  <div className="text-[13px] font-medium flex-1">Appareils connectés</div>
                  <StatusBadge status="simulation" label="Liste locale de démonstration" className="text-[9.5px]" />
                </div>
                <div className="rounded-lg border border-border divide-y divide-border mb-3">
                  {sec.sessions.map(sess => (
                    <div key={sess.id} className="flex items-center gap-3 px-3 py-3">
                      {sess.device.includes('iPhone') ? <Smartphone className="h-4 w-4 text-muted-foreground shrink-0" /> : <Globe className="h-4 w-4 text-muted-foreground shrink-0" />}
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px] font-medium flex items-center gap-2 flex-wrap">
                          {sess.device}
                          {sess.current && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[hsl(var(--success)/0.15)] text-[hsl(var(--success))] font-medium">Cet appareil</span>}
                        </div>
                        <div className="text-[11px] text-muted-foreground">{sess.location} · {new Date(sess.lastActive).toLocaleDateString('fr-FR')}</div>
                      </div>
                      {!sess.current && (
                        <button
                          onClick={() => dispatch({ type: 'SET_SECURITY', patch: { sessions: sec.sessions.filter(x => x.id !== sess.id) } })}
                          className="flex items-center gap-1 text-[12px] text-destructive hover:underline min-h-[36px] focus-visible:ring-2 focus-visible:ring-ring/40"
                          aria-label={`Déconnecter l'appareil ${sess.device}`}
                        >
                          <LogOut className="h-3 w-3" /> Déconnecter
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 mb-3">
                  <div className="text-[13px] font-medium text-destructive mb-1">Effacer mes données</div>
                  <p className="text-[12px] text-muted-foreground mb-3 leading-snug">
                    Supprime définitivement les conversations, crédits et réglages enregistrés sur cet appareil. Cette action est irréversible.
                  </p>
                  {confirmWipe ? (
                    <div className="flex gap-2 flex-wrap">
                      <button onClick={() => { dispatch({ type: 'WIPE_DATA' }); setConfirmWipe(false); onClose(); }} className="rounded-md bg-destructive text-destructive-foreground px-4 py-2.5 text-[13px] font-medium min-h-[44px] focus-visible:ring-2 focus-visible:ring-ring/40">Oui, tout effacer</button>
                      <button onClick={() => setConfirmWipe(false)} className="rounded-md border border-border px-4 py-2.5 text-[13px] min-h-[44px] focus-visible:ring-2 focus-visible:ring-ring/40">Annuler</button>
                    </div>
                  ) : (
                    <button onClick={() => setConfirmWipe(true)} className="flex items-center gap-1.5 rounded-md border border-destructive/50 text-destructive px-4 py-2.5 text-[13px] font-medium hover:bg-destructive/10 transition-colors min-h-[44px] focus-visible:ring-2 focus-visible:ring-ring/40">
                      <Trash2 className="h-3.5 w-3.5" /> Tout effacer
                    </button>
                  )}
                </div>
              </div>
            )}
            {/* ------- Profil ------- */}
            {current === 'profile' && (
              <div>
                <div className="flex items-center gap-4 py-4">
                  <div className="h-16 w-16 rounded-full flex items-center justify-center text-white text-[24px] font-bold shrink-0" style={{ background: state.profile.avatarColor }}>
                    {state.profile.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[16px] font-semibold truncate">{state.profile.name}</div>
                    <div className="text-[12.5px] text-muted-foreground truncate">{state.profile.email}</div>
                    <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-1 text-[10.5px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">Plan {state.profile.plan}</span>
                      <StatusBadge status="simulation" label="Plan local — sans facturation" className="text-[9.5px]" />
                    </div>
                  </div>
                </div>
                <Row label="Votre nom" desc="Affiché dans l'application.">
                  <input
                    value={state.profile.name}
                    onChange={e => dispatch({ type: 'SET_PROFILE', patch: { name: e.target.value } })}
                    aria-label="Votre nom"
                    className="w-44 max-w-[45vw] rounded-md border border-input bg-background px-3 py-2.5 text-[13px] outline-none focus:ring-2 focus:ring-ring/40"
                  />
                </Row>
                <Row label="Votre email" desc="Utilisé pour votre compte.">
                  <input
                    value={state.profile.email}
                    onChange={e => dispatch({ type: 'SET_PROFILE', patch: { email: e.target.value } })}
                    aria-label="Votre adresse email"
                    className="w-44 max-w-[45vw] rounded-md border border-input bg-background px-3 py-2.5 text-[13px] outline-none focus:ring-2 focus:ring-ring/40"
                  />
                </Row>
                <Row label="Couleur de votre avatar">
                  <div className="flex gap-2">
                    {['#FF6B00', '#0064E6', '#082D4F', '#7C3AED', '#0E9F6E'].map(c => (
                      <button
                        key={c}
                        onClick={() => dispatch({ type: 'SET_PROFILE', patch: { avatarColor: c } })}
                        className="h-9 w-9 rounded-full transition-transform active:scale-90 focus-visible:ring-2 focus-visible:ring-ring/40"
                        style={{ background: c }}
                        aria-label={`Couleur ${c}`}
                      />
                    ))}
                  </div>
                </Row>
                <Row label="Votre abonnement" desc="Le plan choisi est enregistré localement ; aucun crédit n'est ajouté par le changement de plan tant que le paiement n'est pas branché.">
                  <ChipGroup
                    options={[
                      { value: 'Gratuit', label: 'Gratuit' },
                      { value: 'Pro', label: 'Pro' },
                      { value: 'Équipe', label: 'Équipe' },
                    ]}
                    value={state.profile.plan}
                    onChange={p => dispatch({ type: 'SET_PROFILE', patch: { plan: p } })}
                  />
                </Row>
                <div className="py-4 text-center text-[11px] text-muted-foreground">
                  ColabAI v2.6.0 · Conçu et développé par <span className="font-semibold text-foreground">Digital LAB GN</span> · Conakry, Guinée
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
