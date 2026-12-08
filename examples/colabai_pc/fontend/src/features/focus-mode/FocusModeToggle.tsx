import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { Button } from "@/components/ui/button";

export interface FocusModeToggleProps {
  /** Valeur pilotée par le shell (sinon le hook interne est utilisé). */
  focused?: boolean;
  onToggle?: () => void;
  className?: string;
}

/**
 * Bascule du mode concentration. `aria-pressed` expose l'état ; le libellé
 * annonce l'action opposée à l'état courant (accessibilité Q).
 */
export function FocusModeToggle({
  focused = false,
  onToggle,
  className,
}: FocusModeToggleProps) {
  const Icon = focused ? PanelLeftClose : PanelLeftOpen;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-pressed={focused}
      aria-label={focused
        ? "Désactiver le mode concentration (afficher les panneaux)"
        : "Activer le mode concentration (masquer les panneaux)"}
      title={focused ? "Mode concentration actif" : "Activer le mode concentration"}
      onClick={onToggle}
      className={className}
    >
      <Icon className="size-5" aria-hidden />
    </Button>
  );
}
