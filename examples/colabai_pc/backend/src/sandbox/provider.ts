// ColabAI — contrat d'exécution isolée. Toute commande générée par un agent
// passe par cette interface, jamais par un accès direct au système du worker.
// Implémentations : MockSandboxProvider (tests/dev), DaytonaSandboxProvider
// (exécution réelle) — interchangeables sans toucher l'orchestrateur.
//
// Cycle de vie : create/get/start/stop/destroy sont gérés par le
// SandboxManager (sandbox/manager.ts), qui assure la PERSISTANCE et la
// RÉUTILISATION d'une sandbox par projet (projects.sandbox_id). Les agents,
// eux, ne voient que execute/readFile/writeFile/install/test/build.

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface SandboxHandle {
  sandboxId: string;
}

export interface SandboxProvider {
  create(projectId: string): Promise<SandboxHandle>;

  /**
   * Retrouve une sandbox existante par son identifiant persisté.
   * Doit renvoyer null si la sandbox n'existe plus (expirée, détruite
   * côté fournisseur) plutôt que de lever — le SandboxManager s'en sert
   * pour décider de recréer.
   */
  get(sandboxId: string): Promise<SandboxHandle | null>;

  /**
   * État grossier de la sandbox, suffisant pour la politique de réutilisation.
   * 'missing' = introuvable côté fournisseur.
   */
  getState(handle: SandboxHandle): Promise<"running" | "stopped" | "missing" | "error">;

  /** Démarre une sandbox arrêtée (no-op si déjà démarrée). */
  start(handle: SandboxHandle): Promise<void>;

  /** Arrête une sandbox sans la détruire (son contenu survit au redémarrage). */
  stop(handle: SandboxHandle): Promise<void>;

  execute(handle: SandboxHandle, command: string, opts?: { timeoutMs?: number }): Promise<CommandResult>;
  readFile(handle: SandboxHandle, path: string): Promise<string>;
  writeFile(handle: SandboxHandle, path: string, content: string): Promise<void>;
  install(handle: SandboxHandle, packageName: string): Promise<CommandResult>;
  test(handle: SandboxHandle): Promise<CommandResult>;
  build(handle: SandboxHandle): Promise<CommandResult>;

  /** Destruction définitive — le contenu est perdu. Réservé au nettoyage
   * explicite (suppression de projet, sandbox gagnante d'une course). */
  destroy(handle: SandboxHandle): Promise<void>;
}
