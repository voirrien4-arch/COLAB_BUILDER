import { useMemo, useState } from "react";
import { Lightbulb, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { HonestyBadge } from "../shared/HonestyBadge";
import { useLocalStorage } from "../shared/useLocalStorage";
import { formatDateTime } from "../shared/format";
import type { MemoryEntry, MemoryStatus } from "./types";
import { MEMORY_STATUS_LABEL } from "./types";

const STATUS_CLASS: Record<MemoryStatus, string> = {
  confirmed: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  hypothesis: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  obsolete: "border-border bg-muted text-muted-foreground",
  to_validate: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
};

export interface MemoryPanelProps {
  /** Entrées issues du backend `project_memories` (injectées par Core). */
  entries?: MemoryEntry[];
  onDelete?: (id: string) => void;
  className?: string;
}

const FILTERS: Array<{ value: MemoryStatus | "all"; label: string }> = [
  { value: "all", label: "Toutes" },
  { value: "confirmed", label: MEMORY_STATUS_LABEL.confirmed },
  { value: "hypothesis", label: MEMORY_STATUS_LABEL.hypothesis },
  { value: "to_validate", label: MEMORY_STATUS_LABEL.to_validate },
  { value: "obsolete", label: MEMORY_STATUS_LABEL.obsolete },
];

/**
 * Module B — mémorisation projet. Les notes locales sont stockées sur cet
 * appareil (`colabai_memory_v1`) ; elles ne prétendent pas remplacer la
 * mémoire partagée du backend.
 */
export function MemoryPanel({ entries, onDelete, className }: MemoryPanelProps) {
  const [local, setLocal] = useLocalStorage<MemoryEntry[]>(
    "colabai_memory_v1",
    [],
  );
  const [filter, setFilter] = useState<MemoryStatus | "all">("all");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [status, setStatus] = useState<MemoryStatus>("to_validate");

  const rows = useMemo(() => {
    const merged = [...(entries ?? []), ...local];
    const filtered =
      filter === "all" ? merged : merged.filter((e) => e.status === filter);
    return filtered.sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  }, [entries, local, filter]);

  const addLocalNote = () => {
    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    if (!trimmedTitle && !trimmedContent) return;
    const entry: MemoryEntry = {
      id:
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `m-${Date.now()}`,
      title: trimmedTitle || "Note locale",
      content: trimmedContent,
      status,
      updatedAt: new Date().toISOString(),
      source: "local",
    };
    setLocal((prev) => [entry, ...prev]);
    setTitle("");
    setContent("");
    setStatus("to_validate");
  };

  return (
    <section aria-label="Mémoire projet" className={className}>
      <div className="mb-3 flex items-center gap-2">
        <Lightbulb className="size-4" aria-hidden />
        <h2 className="text-sm font-semibold">Mémoire du projet</h2>
        <HonestyBadge tone={entries && entries.length > 0 ? "partial" : "local"} />
      </div>

      <div className="mb-3 grid gap-2 rounded-lg border bg-card p-3">
        <label className="text-xs font-medium" htmlFor="memory-title">
          Titre de la note locale
        </label>
        <input
          id="memory-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Ex : convention de nommage des fonctions"
          className="min-h-[40px] rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        />
        <label className="text-xs font-medium" htmlFor="memory-content">
          Contenu
        </label>
        <textarea
          id="memory-content"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={3}
          placeholder="Hypothèse, décision, point à vérifier…"
          className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        />
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-medium" htmlFor="memory-status">
            Statut
          </label>
          <select
            id="memory-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as MemoryStatus)}
            className="min-h-[40px] rounded-md border bg-background px-2 text-sm"
          >
            {(Object.keys(MEMORY_STATUS_LABEL) as MemoryStatus[]).map((s) => (
              <option key={s} value={s}>
                {MEMORY_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="sm"
            className="ml-auto min-h-[40px] gap-1.5"
            onClick={addLocalNote}
            disabled={!title.trim() && !content.trim()}
          >
            <Plus className="size-3.5" aria-hidden />
            Ajouter une note
          </Button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par statut">
        {FILTERS.map((f) => (
          <Button
            key={f.value}
            type="button"
            variant={filter === f.value ? "default" : "outline"}
            size="sm"
            className="min-h-[36px] text-xs"
            onClick={() => setFilter(f.value)}
          >
            {f.label}
          </Button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
          Aucune entrée. Les faits confirmés par le backend apparaîtront ici,
          avec leur statut de validation.
        </p>
      ) : (
        <ul className="space-y-2">
          {rows.map((m) => (
            <li key={m.id} className="rounded-lg border bg-card p-3 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{m.title}</p>
                  {m.content && (
                    <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">
                      {m.content}
                    </p>
                  )}
                  <p className="mt-1 text-[10.5px] text-muted-foreground">
                    {formatDateTime(m.updatedAt)}
                    {m.source ? ` · ${m.source}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span
                    className={`inline-flex rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${STATUS_CLASS[m.status]}`}
                  >
                    {MEMORY_STATUS_LABEL[m.status]}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Supprimer la note locale"
                    onClick={() => {
                      setLocal((prev) => prev.filter((x) => x.id !== m.id));
                      onDelete?.(m.id);
                    }}
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
