import { useCallback, useMemo } from "react";

import { useLocalStorage } from "../shared/useLocalStorage";
import type { AppNotification, NotificationType } from "./types";

export interface NewNotificationInput {
  type: NotificationType;
  title: string;
  message?: string;
  category?: string;
  refId?: string;
  actionLabel?: string;
}

const DEFAULT_KEY = "colabai_notifications_v1";

/**
 * État local des notifications (Module M, partie client).
 * Le futur endpoint `GET /api/v1/notifications` sera fusionné en tête de liste
 * par le composant, via la prop `serverItems`, sans effacer le cache local.
 */
export function useNotifications(storageKey: string = DEFAULT_KEY) {
  const [items, setItems] = useLocalStorage<AppNotification[]>(storageKey, []);

  const push = useCallback(
    (input: NewNotificationInput) => {
      const item: AppNotification = {
        id:
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `n-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
        createdAt: new Date().toISOString(),
        read: false,
        ...input,
      };
      setItems((prev) => [item, ...prev].slice(0, 100));
      return item.id;
    },
    [setItems],
  );

  const markRead = useCallback(
    (id: string) => {
      setItems((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read: true } : n)),
      );
    },
    [setItems],
  );

  const markAllRead = useCallback(() => {
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
  }, [setItems]);

  const remove = useCallback(
    (id: string) => {
      setItems((prev) => prev.filter((n) => n.id !== id));
    },
    [setItems],
  );

  const clear = useCallback(() => setItems([]), [setItems]);

  const unreadCount = useMemo(
    () => items.filter((n) => !n.read).length,
    [items],
  );

  return { items, push, markRead, markAllRead, remove, clear, unreadCount };
}
