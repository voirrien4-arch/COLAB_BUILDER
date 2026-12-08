import * as React from "react"

const MOBILE_BREAKPOINT = 768

function subscribe(callback: () => void) {
  const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
  mql.addEventListener("change", callback)
  return () => mql.removeEventListener("change", callback)
}

function getSnapshot() {
  return window.innerWidth < MOBILE_BREAKPOINT
}

function getServerSnapshot() {
  return false
}

export function useIsMobile() {
  // Abonnement réactif à la media query via useSyncExternalStore :
  // pas de setState dans un effet, cohérence immédiate au rendu.
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
