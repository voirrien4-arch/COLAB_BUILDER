import { useCallback, useEffect, useState } from "react";

/**
 * Persistance locale additive (localStorage) pour les modules features.
 * - Écrit uniquement sous des clés dédiées `colabai_*_v1` (jamais la clé
 *   applicative existante `colabai_state_v1`).
 * - Dégradation silencieuse si le stockage est indisponible (mode privé, quota).
 */
export function useLocalStorage<T>(key: string, initialValue: T | (() => T)) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw == null) {
        return typeof initialValue === "function"
          ? (initialValue as () => T)()
          : initialValue;
      }
      return JSON.parse(raw) as T;
    } catch {
      return typeof initialValue === "function"
        ? (initialValue as () => T)()
        : initialValue;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* quota ou stockage privé : l'état vit uniquement en mémoire */
    }
  }, [key, value]);

  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      setValue((prev) =>
        typeof next === "function" ? (next as (p: T) => T)(prev) : next,
      );
    },
    [],
  );

  return [value, set] as const;
}
