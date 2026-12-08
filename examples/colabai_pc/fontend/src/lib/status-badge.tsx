import { cn } from '@/lib/utils';

// Badge d'état honnête additif (module K/Q du cahier des charges).
// Chaque fonctionnalité sans backend réel affiche son état réel :
//   available          : branché sur un service réel et répondant
//   partiel            : branchement partiel (certaines sources locales)
//   necessite-backend  : interface visible, service serveur requis
//   simulation         : simulation locale uniquement, aucun achat/effet réel
//   disabled           : désactivé / masqué intentionnellement
export type StatusKind =
  | 'available'
  | 'partiel'
  | 'necessite-backend'
  | 'simulation'
  | 'disabled';

const KIND_STYLES: Record<StatusKind, string> = {
  available:
    'border-[hsl(var(--success))]/40 text-[hsl(var(--success))] bg-[hsl(var(--success))]/10',
  partiel:
    'border-sky-500/40 text-sky-700 dark:text-sky-300 bg-sky-500/10',
  'necessite-backend':
    'border-amber-500/50 text-amber-700 dark:text-amber-400 bg-amber-500/10',
  simulation:
    'border-secondary text-secondary-foreground bg-secondary',
  disabled:
    'border-border text-muted-foreground bg-muted',
};

const KIND_LABELS: Record<StatusKind, string> = {
  available: 'Disponible',
  partiel: 'Partiel',
  'necessite-backend': 'Nécessite backend',
  simulation: 'Simulation locale',
  disabled: 'Désactivé',
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: StatusKind;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium leading-tight whitespace-nowrap',
        KIND_STYLES[status],
        className
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {label ?? KIND_LABELS[status]}
    </span>
  );
}
