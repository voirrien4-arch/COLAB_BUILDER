import { useMemo, useState } from "react";
import { MessageSquareText, Search, SearchX } from "lucide-react";

import { HonestyBadge } from "../shared/HonestyBadge";
import type {
  SearchableConversation,
  SearchResultItem,
} from "./types";

export interface ConversationSearchProps {
  conversations?: SearchableConversation[];
  onSelect?: (conversationId: string, messageId?: string) => void;
  placeholder?: string;
  className?: string;
}

function snippetAround(content: string, query: string, radius = 90): string {
  const lower = content.toLowerCase();
  const idx = lower.indexOf(query.toLowerCase());
  if (idx === -1) return content.slice(0, radius).trimEnd() + (content.length > radius ? "…" : "");
  const start = Math.max(0, idx - radius);
  const end = Math.min(content.length, idx + query.length + radius);
  return `${start > 0 ? "…" : ""}${content.slice(start, end)}${end < content.length ? "…" : ""}`;
}

/**
 * Recherche locale des conversations déjà chargées. Le badge « Local »
 * indique qu'aucune indexation serveur (`/api/v1/search?q=`) n'est utilisée.
 */
export function ConversationSearch({
  conversations = [],
  onSelect,
  placeholder = "Rechercher dans les conversations…",
  className,
}: ConversationSearchProps) {
  const [query, setQuery] = useState("");

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const out: SearchResultItem[] = [];
    for (const conv of conversations) {
      if (conv.title.toLowerCase().includes(q)) {
        out.push({
          kind: "conversation",
          conversationId: conv.id,
          title: conv.title,
          snippet: conv.preview ?? "",
        });
      }
      for (const msg of conv.messages ?? []) {
        if (msg.content.toLowerCase().includes(q)) {
          out.push({
            kind: "message",
            conversationId: conv.id,
            title: conv.title,
            messageId: msg.id,
            snippet: snippetAround(msg.content, q),
          });
        }
      }
    }
    return out.slice(0, 30);
  }, [conversations, query]);

  const conversationHits = results.filter((r) => r.kind === "conversation");
  const messageHits = results.filter((r) => r.kind === "message");

  return (
    <section aria-label="Recherche locale des conversations" className={className}>
      <div className="mb-2 flex items-center gap-2">
        <Search className="size-4 text-muted-foreground" aria-hidden />
        <label htmlFor="local-search-input" className="text-sm font-medium">
          Recherche
        </label>
        <HonestyBadge tone="local" label="Recherche locale" />
      </div>
      <input
        id="local-search-input"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        className="min-h-[44px] w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        aria-describedby="local-search-hint"
      />
      <p id="local-search-hint" className="mt-1 text-[10.5px] text-muted-foreground">
        Recherche sur titres et contenus chargés localement ; les fichiers et
        projets synchronisés seront couverts par la recherche serveur.
      </p>

      {query.trim().length >= 2 && results.length === 0 && (
        <p className="mt-3 flex items-center gap-2 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
          <SearchX className="size-4" aria-hidden />
          Aucune conversation ni message ne correspond à « {query.trim()} ».
        </p>
      )}

      {results.length > 0 && (
        <div className="mt-3" aria-live="polite">
          <p className="text-xs text-muted-foreground">
            {results.length} résultat(s)
          </p>
          {conversationHits.length > 0 && (
            <div className="mt-2">
              <p className="mb-1 text-xs font-semibold text-muted-foreground">
                Conversations
              </p>
              <ul className="space-y-1">
                {conversationHits.map((r) => (
                  <li key={`c-${r.conversationId}`}>
                    <button
                      type="button"
                      onClick={() => onSelect?.(r.conversationId)}
                      className="flex min-h-[44px] w-full items-start gap-2 rounded-md px-2 text-left outline-none focus-visible:bg-accent"
                    >
                      <MessageSquareText className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">
                          {r.title}
                        </span>
                        {r.snippet && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {r.snippet}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {messageHits.length > 0 && (
            <div className="mt-3">
              <p className="mb-1 text-xs font-semibold text-muted-foreground">
                Messages
              </p>
              <ul className="space-y-1">
                {messageHits.map((r) => (
                  <li key={`m-${r.messageId ?? r.conversationId}`}>
                    <button
                      type="button"
                      onClick={() => onSelect?.(r.conversationId, r.messageId)}
                      className="flex min-h-[44px] w-full items-start gap-2 rounded-md px-2 text-left outline-none focus-visible:bg-accent"
                    >
                      <Search className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">
                          {r.title}
                        </span>
                        <span className="block line-clamp-2 text-xs text-muted-foreground">
                          {r.snippet}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
