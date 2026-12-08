import { env } from "../lib/env.js";
import type { SandboxProvider } from "./provider.js";
import { MockSandboxProvider } from "./mock-provider.js";
import { DaytonaSandboxProvider } from "./daytona-provider.js";
import { SandboxManager } from "./manager.js";

// ColabAI — point d'entrée unique pour obtenir le SandboxProvider actif et
// le SandboxManager. Changer de fournisseur se fait uniquement ici + une
// nouvelle classe qui implémente SandboxProvider — le reste du code ne
// change jamais.

let providerInstance: SandboxProvider | null = null;
let managerInstance: SandboxManager | null = null;

export function getSandboxProvider(): SandboxProvider {
  // Instance unique par process : le DaytonaSandboxProvider garde un client
  // Daytona + un cache de sandboxes, inutile (et contre-productif) d'en
  // recréer un à chaque tâche.
  if (providerInstance) return providerInstance;

  switch (env.SANDBOX_PROVIDER) {
    case "mock":
      providerInstance = new MockSandboxProvider();
      break;
    case "daytona":
      providerInstance = new DaytonaSandboxProvider();
      break;
    case "e2b":
      throw new Error(
        "SANDBOX_PROVIDER=e2b n'est pas branché — implémenter E2BProvider dans sandbox/e2b-provider.ts ( Daytona est l'implémentation réelle de référence )"
      );
    default: {
      const _exhaustive: never = env.SANDBOX_PROVIDER;
      throw new Error(`SANDBOX_PROVIDER inconnu : ${_exhaustive}`);
    }
  }
  return providerInstance;
}

/** SEUL point d'obtention d'une sandbox dans le backend : gère persistance,
 * réutilisation, restauration et concurrence (voir sandbox/manager.ts). */
export function getSandboxManager(): SandboxManager {
  if (!managerInstance) {
    managerInstance = new SandboxManager(getSandboxProvider());
  }
  return managerInstance;
}
