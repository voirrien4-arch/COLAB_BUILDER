import { useState } from "react";
import { Check, FileJson2, FileText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { HonestyBadge } from "../shared/HonestyBadge";
import { exportConversation } from "./conversationExport";
import type { ExportMessage } from "./conversationExport";

export interface ExportConversationButtonProps {
  title?: string;
  messages: ExportMessage[];
  model?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Module N (partie locale) — export de la conversation courante en JSON et
 * Markdown. L'export complet du projet (ZIP, dépendances, checksum) reste du
 * ressort du backend ; la mention est affichée sans masquer la limite.
 */
export function ExportConversationButton({
  title = "Conversation",
  messages,
  model,
  disabled = false,
  className,
}: ExportConversationButtonProps) {
  const [done, setDone] = useState<"json" | "markdown" | null>(null);

  const run = (format: "json" | "markdown") => {
    if (messages.length === 0) return;
    exportConversation({ title, model }, messages, format);
    setDone(format);
    window.setTimeout(() => setDone(null), 2500);
  };

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-[36px] gap-1.5"
          disabled={disabled || messages.length === 0}
          onClick={() => run("json")}
          aria-label="Exporter la conversation au format JSON"
        >
          {done === "json" ? (
            <Check className="size-3.5 text-emerald-600" aria-hidden />
          ) : (
            <FileJson2 className="size-3.5" aria-hidden />
          )}
          JSON
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-[36px] gap-1.5"
          disabled={disabled || messages.length === 0}
          onClick={() => run("markdown")}
          aria-label="Exporter la conversation au format Markdown"
        >
          {done === "markdown" ? (
            <Check className="size-3.5 text-emerald-600" aria-hidden />
          ) : (
            <FileText className="size-3.5" aria-hidden />
          )}
          Markdown
        </Button>
        <HonestyBadge tone="local" label="Export local" />
      </div>
      <p className="mt-1.5 text-[10.5px] leading-snug text-muted-foreground">
        Export de la conversation courante sur cet appareil, sans secret.
        L'export complet du projet (ZIP, fichiers et dépendances, Module N)
        nécessite le backend.
      </p>
    </div>
  );
}
