/** Contrats de la palette de commandes (module E / H3 — raccourcis). */

export type PaletteActionId =
  | "new-chat"
  | "open-search"
  | "open-settings"
  | "toggle-focus"
  | "export-current"
  | "toggle-sidebar";

export interface PaletteConversation {
  id: string;
  title: string;
  preview?: string;
  updatedAt?: string;
}

/**
 * Callbacks optionnels fournis par l'écran hôte (R2-B FE-Core).
 * Chaque action sans callback est simplement absente de la liste :
 * aucun bouton factif n'est affiché.
 */
export interface PaletteActionHandlers {
  onNewChat?: () => void;
  onOpenSearch?: () => void;
  onOpenSettings?: () => void;
  onToggleFocus?: () => void;
  onExportCurrent?: () => void;
  onToggleSidebar?: () => void;
  onOpenConversation?: (id: string) => void;
}
