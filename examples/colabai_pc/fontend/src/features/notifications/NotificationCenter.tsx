import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCheck,
  CheckCircle2,
  Info,
  Trash2,
  XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";

import { HonestyBadge } from "../shared/HonestyBadge";
import { formatRelativeTime } from "../shared/format";
import { useNotifications } from "./useNotifications";
import type { AppNotification, NotificationType } from "./types";
import { NOTIFICATION_TYPE_LABEL } from "./types";

const TYPE_ICON: Record<NotificationType, typeof Info> = {
  success: CheckCircle2,
  info: Info,
  warning: AlertTriangle,
  error: XCircle,
};

const TYPE_CLASS: Record<NotificationType, string> = {
  success: "text-emerald-600 dark:text-emerald-400",
  info: "text-sky-600 dark:text-sky-400",
  warning: "text-amber-600 dark:text-amber-400",
  error: "text-destructive",
};

export interface NotificationCenterProps {
  /** Notifications issues du futur `GET /api/v1/notifications` (injectées par Core). */
  serverItems?: AppNotification[];
  /** Callback de rafraîchissement serveur optionnel ; appelé selon `pollIntervalMs`. */
  onFetch?: () => Promise<AppNotification[]> | void;
  pollIntervalMs?: number;
  /** Action au clic (ouvrir la tâche / la transaction liée). */
  onAction?: (notification: AppNotification) => void;
  className?: string;
}

/**
 * Module M — cloche + panneau. Les notifications locales sont persistées dans
 * `colabai_notifications_v1` ; les notifications serveur se fusionnent en tête
 * sans supprimer le cache. En l'absence de route backend, un badge explicite
 * signale la partie non branchée.
 */
export function NotificationCenter({
  serverItems = [],
  onFetch,
  pollIntervalMs = 0,
  onAction,
  className,
}: NotificationCenterProps) {
  const { items, markRead, markAllRead, remove, clear } = useNotifications();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!onFetch || pollIntervalMs <= 0) return;
    let cancelled = false;
    const tick = () => {
      void Promise.resolve(onFetch()).then(() => {
        if (cancelled) return;
      });
    };
    tick();
    const timer = window.setInterval(tick, pollIntervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [onFetch, pollIntervalMs]);

  const merged = useMemo(() => {
    const byId = new Map<string, AppNotification>();
    for (const n of [...serverItems, ...items]) {
      byId.set(n.id, n);
    }
    return [...byId.values()].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [serverItems, items]);

  const totalUnread = merged.filter((n) => !n.read).length;

  const handleClick = (n: AppNotification) => {
    if (!n.read) markRead(n.id);
    onAction?.(n);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Notifications, ${totalUnread} non lues`}
          aria-haspopup="dialog"
          className={className}
        >
          <Bell className="size-5" aria-hidden />
          {totalUnread > 0 && (
            <span
              className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white"
              aria-label={`${totalUnread} notification(s) non lue(s)`}
            >
              {totalUnread > 9 ? "9+" : totalUnread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[min(22rem,calc(100vw-2rem))] p-0"
        role="dialog"
        aria-label="Centre de notifications"
      >
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
          <p className="text-sm font-semibold">Notifications</p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={markAllRead}
            disabled={totalUnread === 0}
            className="min-h-[36px] gap-1.5 text-xs"
          >
            <CheckCheck className="size-3.5" aria-hidden />
            Tout marquer lu
          </Button>
        </div>

        <ScrollArea className="max-h-80">
          {merged.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
              <BellOff className="size-6 text-muted-foreground" aria-hidden />
              <p className="text-sm font-medium">Aucune notification</p>
              <p className="text-xs text-muted-foreground">
                Les arrivées de tâches terminées, d'alertes de crédits et de
                sécurité apparaîtront ici.
              </p>
            </div>
          ) : (
            <ul className="divide-y">
              {merged.map((n) => {
                const Icon = TYPE_ICON[n.type];
                return (
                  <li key={n.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => handleClick(n)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleClick(n);
                        }
                      }}
                      className="flex min-h-[44px] w-full items-start gap-2.5 px-3 py-2 text-left outline-none focus-visible:bg-accent"
                    >
                      <Icon
                        className={`mt-0.5 size-4 shrink-0 ${TYPE_CLASS[n.type]}`}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span
                            className={`truncate text-sm ${
                              n.read ? "text-muted-foreground" : "font-medium"
                            }`}
                          >
                            {n.title}
                          </span>
                          {!n.read && (
                            <span
                              className="size-1.5 shrink-0 rounded-full bg-destructive"
                              aria-label="Non lu"
                            />
                          )}
                        </span>
                        {n.message && (
                          <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                            {n.message}
                          </span>
                        )}
                        <span className="mt-0.5 flex items-center gap-2 text-[10.5px] text-muted-foreground">
                          <span>{NOTIFICATION_TYPE_LABEL[n.type]}</span>
                          <span aria-hidden>·</span>
                          <span>{formatRelativeTime(n.createdAt)}</span>
                        </span>
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Supprimer cette notification"
                        onClick={(e) => {
                          e.stopPropagation();
                          remove(n.id);
                        }}
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <ScrollBar orientation="vertical" />
        </ScrollArea>

        <div className="flex items-center justify-between gap-2 border-t px-3 py-2">
          <HonestyBadge tone={serverItems.length > 0 ? "partial" : "backend"} />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-xs text-muted-foreground"
            onClick={clear}
            disabled={items.length === 0}
          >
            Effacer le cache local
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
