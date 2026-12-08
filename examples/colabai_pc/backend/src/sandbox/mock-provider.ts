import type { CommandResult, SandboxHandle, SandboxProvider } from "./provider.js";

// ColabAI — sandbox factice en mémoire, pour développer/tester l'orchestrateur
// et le worker de bout en bout avant de brancher un vrai fournisseur
// (Daytona...). Ne fait AUCUNE exécution réelle : à ne jamais utiliser en prod.
//
// Important : cette implémentation simule AUSSI le cycle de vie complet
// (get/start/stop/destroy) pour que la logique de persistance/réutilisation
// du SandboxManager soit testable sans Daytona — et qu'elle le soit vraiment
// (get() renvoie null après destroy(), start() réveille une sandbox stoppée).

interface MockSandbox {
  files: Map<string, string>;
  state: "running" | "stopped";
}

export class MockSandboxProvider implements SandboxProvider {
  private sandboxes = new Map<string, MockSandbox>();

  async create(projectId: string): Promise<SandboxHandle> {
    const sandboxId = `mock-${projectId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.sandboxes.set(sandboxId, { files: new Map(), state: "running" });
    return { sandboxId };
  }

  async get(sandboxId: string): Promise<SandboxHandle | null> {
    return this.sandboxes.has(sandboxId) ? { sandboxId } : null;
  }

  async getState(handle: SandboxHandle): Promise<"running" | "stopped" | "missing" | "error"> {
    const sandbox = this.sandboxes.get(handle.sandboxId);
    if (!sandbox) return "missing";
    return sandbox.state;
  }

  async start(handle: SandboxHandle): Promise<void> {
    const sandbox = this.mustGet(handle);
    sandbox.state = "running";
  }

  async stop(handle: SandboxHandle): Promise<void> {
    const sandbox = this.mustGet(handle);
    sandbox.state = "stopped";
  }

  async execute(handle: SandboxHandle, command: string): Promise<CommandResult> {
    this.mustBeRunning(handle);
    return {
      exitCode: 0,
      stdout: `[mock] commande simulée : ${command}`,
      stderr: "",
      durationMs: 10,
    };
  }

  async readFile(handle: SandboxHandle, path: string): Promise<string> {
    const sandbox = this.mustBeRunning(handle);
    const content = sandbox.files.get(path);
    if (content === undefined) {
      throw new Error(`[mock] fichier introuvable : ${path}`);
    }
    return content;
  }

  async writeFile(handle: SandboxHandle, path: string, content: string): Promise<void> {
    const sandbox = this.mustBeRunning(handle);
    sandbox.files.set(path, content);
  }

  async install(handle: SandboxHandle, packageName: string): Promise<CommandResult> {
    return this.execute(handle, `npm install ${packageName}`);
  }

  async test(handle: SandboxHandle): Promise<CommandResult> {
    return this.execute(handle, "npm test");
  }

  async build(handle: SandboxHandle): Promise<CommandResult> {
    return this.execute(handle, "npm run build");
  }

  async destroy(handle: SandboxHandle): Promise<void> {
    this.sandboxes.delete(handle.sandboxId);
  }

  private mustGet(handle: SandboxHandle): MockSandbox {
    const sandbox = this.sandboxes.get(handle.sandboxId);
    if (!sandbox) {
      throw new Error(`[mock] sandbox inconnue : ${handle.sandboxId}`);
    }
    return sandbox;
  }

  private mustBeRunning(handle: SandboxHandle): MockSandbox {
    const sandbox = this.mustGet(handle);
    if (sandbox.state !== "running") {
      throw new Error(`[mock] sandbox ${handle.sandboxId} arrêtée — opération refusée`);
    }
    return sandbox;
  }
}
