import { useCallback } from "react";

import { useLocalStorage } from "../shared/useLocalStorage";

export const FOCUS_STORAGE_KEY = "colabai_focus_v1";

/**
 * Mode concentration (Module H) : état persistant local. Le shell hôte lit
 * `focused` pour masquer la barre latérale et le panneau droit ; ce hook ne
 * modifie aucun composant existant par lui-même.
 */
export function useFocusMode(storageKey: string = FOCUS_STORAGE_KEY) {
  const [focused, setFocused] = useLocalStorage<boolean>(storageKey, false);

  const toggle = useCallback(() => setFocused((v) => !v), [setFocused]);
  const set = useCallback((value: boolean) => setFocused(value), [setFocused]);

  return { focused, toggle, setFocused: set };
}
