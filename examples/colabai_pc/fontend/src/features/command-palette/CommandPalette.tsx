import { useCallback, useState } from "react";
import {
  Download,
  MessageSquare,
  MoonStar,
  PanelLeft,
  Plus,
  Search,
  Settings2,
} from "lucide-react";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";

import { useCommandPaletteShortcut } from "./useCommandPaletteShortcut";
import type {
  PaletteActionHandlers,
  PaletteConversation,
} from "./types";

interface CommandPaletteProps extends PaletteActionHandlers {
  /** Contrôlé : passez open + onOpenChange pour piloter depuis App.tsx. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Conversations locales indexées pour la recherche locale (module V1-7). */
  conversations?: PaletteConversation[];
  /** Libellé du groupe conversations. */
  conversationsHeading?: string;
}

interface Row {
  id: string;
  label: string;
  hint?: string;
  shortcut?: string;
  icon: typeof Plus;
  keywords?: string;
  run: () => void;
}

/**
 * Palette cmdk (Ctrl/Cmd+K). Aucune action n'est inventée : chaque rangée
 * n'apparaît que si le callback correspondant est fourni par l'écran hôte.
 * Les conversations indexées sont celles déjà chargées côté client.
 */
export function CommandPalette({
  open: controlledOpen,
  onOpenChange,
  conversations = [],
  conversationsHeading = "Conversations",
  onNewChat,
  onOpenSearch,
  onOpenSettings,
  onToggleFocus,
  onExportCurrent,
  onToggleSidebar,
  onOpenConversation,
}: CommandPaletteProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      onOpenChange?.(next);
      if (controlledOpen === undefined) setInternalOpen(next);
    },
    [controlledOpen, onOpenChange],
  );

  const toggle = useCallback(
    (next: boolean) => setOpen(next),
    [setOpen],
  );
  useCommandPaletteShortcut(open, toggle);

  const close = useCallback(() => setOpen(false), [setOpen]);

  const rows: Row[] = [];
  if (onNewChat)
    rows.push({
      id: "new-chat",
      label: "Nouvelle conversation",
      hint: "Démarrer une discussion vierge",
      shortcut: "Ctrl N",
      icon: Plus,
      run: () => {
        onNewChat();
        close();
      },
    });
  if (onOpenSearch)
    rows.push({
      id: "open-search",
      label: "Rechercher dans les conversations",
      shortcut: "/",
      icon: Search,
      run: () => {
        onOpenSearch();
        close();
      },
    });
  if (onToggleFocus)
    rows.push({
      id: "toggle-focus",
      label: "Basculer le mode concentration",
      hint: "Masquer les panneaux secondaires",
      icon: MoonStar,
      run: () => {
        onToggleFocus();
        close();
      },
    });
  if (onExportCurrent)
    rows.push({
      id: "export-current",
      label: "Exporter la conversation courante (JSON)",
      hint: "Téléchargement local, hors export serveur",
      icon: Download,
      run: () => {
        onExportCurrent();
        close();
      },
    });
  if (onToggleSidebar)
    rows.push({
      id: "toggle-sidebar",
      label: "Afficher / masquer la barre latérale",
      icon: PanelLeft,
      run: () => {
        onToggleSidebar();
        close();
      },
    });
  if (onOpenSettings)
    rows.push({
      id: "open-settings",
      label: "Ouvrir les paramètres",
      shortcut: "Ctrl ,",
      icon: Settings2,
      run: () => {
        onOpenSettings();
        close();
      },
    });

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Commandes ColabAI"
      description="Recherchez une action ou un titre de conversation"
    >
      <CommandInput
        placeholder="Tapez une commande…"
        aria-label="Recherche de commandes"
      />
      <CommandList>
        <CommandEmpty>Aucune commande ni conversation trouvée.</CommandEmpty>
        {rows.length > 0 && (
          <CommandGroup heading="Actions">
            {rows.map((row) => (
              <CommandItem
                key={row.id}
                value={`${row.label} ${row.hint ?? ""} ${row.keywords ?? ""}`}
                onSelect={row.run}
                className="min-h-[44px]"
              >
                <row.icon className="size-4 shrink-0" aria-hidden />
                <span className="flex flex-col items-start gap-0.5">
                  <span>{row.label}</span>
                  {row.hint && (
                    <span className="text-xs text-muted-foreground">
                      {row.hint}
                    </span>
                  )}
                </span>
                {row.shortcut && <CommandShortcut>{row.shortcut}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {rows.length > 0 && conversations.length > 0 && <CommandSeparator />}
        {conversations.length > 0 && (
          <CommandGroup heading={conversationsHeading}>
            {conversations.slice(0, 20).map((conv) => (
              <CommandItem
                key={conv.id}
                value={`${conv.title} ${conv.preview ?? ""}`}
                onSelect={() => {
                  onOpenConversation?.(conv.id);
                  close();
                }}
                className="min-h-[44px]"
              >
                <MessageSquare className="size-4 shrink-0" aria-hidden />
                <span className="flex min-w-0 flex-col items-start gap-0.5">
                  <span className="truncate font-medium">{conv.title}</span>
                  {conv.preview && (
                    <span className="truncate text-xs text-muted-foreground">
                      {conv.preview}
                    </span>
                  )}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
