import { cn } from "@/lib/utils";

/**
 * Tonos d'honnêteté fonctionnelle (règle ronde 2 : aucun état sans service
 * réel présenté comme fonctionnel).
 */
export type HonestyTone =
  | "backend" // nécessite backend
  | "partial" // partiel : partie locale, partie serveur
  | "local" // exclusif local à cet appareil
  | "estimation" // chiffre indicatif, non opposable
  | "off"; // désactivé / non branché

const toneClasses: Record<HonestyTone, string> = {
  backend:
    "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  partial: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  local: "border-border bg-muted text-muted-foreground",
  estimation:
    "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300",
  off: "border-border bg-muted text-muted-foreground line-through",
};

const toneLabels: Record<HonestyTone, string> = {
  backend: "Nécessite backend",
  partial: "Partiel",
  local: "Local uniquement",
  estimation: "Estimation",
  off: "Non branché",
};

export function HonestyBadge({
  tone,
  className,
  label,
}: {
  tone: HonestyTone;
  className?: string;
  label?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium leading-tight",
        toneClasses[tone],
        className,
      )}
      role="note"
    >
      {label ?? toneLabels[tone]}
    </span>
  );
}
