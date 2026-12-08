import { useEffect, useRef } from "react";

/**
 * Raccourci global Ctrl/Cmd+K. Non conflictuel avec la saisie :
 * le composant de saisie n'intercepte pas Ctrl+K (vérifié dans Composer.tsx).
 */
export function useCommandPaletteShortcut(
  open: boolean,
  onToggle: (next: boolean) => void,
) {
  const openRef = useRef(open);
  const toggleRef = useRef(onToggle);

  useEffect(() => {
    openRef.current = open;
    toggleRef.current = onToggle;
  }, [open, onToggle]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        toggleRef.current(!openRef.current);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
}
