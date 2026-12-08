import { Daytona, SandboxState } from "@daytona/sdk";
import type { Sandbox } from "@daytona/sdk";
import { env } from "../lib/env.js";
import { assertProjectPath } from "../lib/paths.js";
import type { CommandResult, SandboxHandle, SandboxProvider } from "./provider.js";

// ColabAI — SandboxProvider réel, branché sur Daytona.
//
// Implémentation écrite contre les types RÉELLEMENT installés de
// @daytona/sdk@0.211.2 (node_modules/@daytona/sdk/esm/*.d.ts), pas contre
// une documentation externe. Signatures vérifiées :
//   new Daytona({ apiKey, apiUrl, target })     — apiUrl défaut https://app.daytona.io/api
//   daytona.create(params, { timeout })         — timeout en SECONDES
//   daytona.get(sandboxIdOrName) → Sandbox      — lève si introuvable
//   daytona.start(sandbox, timeout?) / stop(sandbox) / delete(sandbox)
//   sandbox.state ∈ "started" | "stopped" | "destroyed" | "error" | "archived" | ...
//   sandbox.process.executeCommand(cmd, cwd?, env?, timeout?) → { exitCode, result, artifacts? }
//   sandbox.fs.uploadFile(Buffer, remotePath) / downloadFile(remotePath) → Buffer
//
// Ce provider ne gère QUE la conversation avec Daytona. La persistance de
// l'identifiant (projects.sandbox_id), la réutilisation entre tâches et la
// résolution des courses sont dans sandbox/manager.ts (SandboxManager).

const DAYTONA_STATE = SandboxState;

function isNotFoundError(err: unknown): boolean {
  // Le SDK lève des erreurs axios/DaytonaError — on détecte le 404 par le
  // status HTTP ou le nom/message, sans dépendre d'une classe précise qui
  // pourrait changer entre patchs du SDK.
  if (typeof err === "object" && err !== null) {
    const anyErr = err as { status?: number; response?: { status?: number }; name?: string; message?: string };
    if (anyErr.status === 404 || anyErr.response?.status === 404) return true;
    if (anyErr.name === "DaytonaNotFoundError") return true;
    if (typeof anyErr.message === "string" && /not found|404/i.test(anyErr.message)) return true;
  }
  return false;
}

function wrapError(context: string, err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  return new Error(`[daytona] ${context}: ${message}`);
}

export class DaytonaSandboxProvider implements SandboxProvider {
  private readonly client: Daytona;
  // Cache local handle → objet Sandbox du SDK, pour ne pas re-fetcher à
  // chaque opération. Invalidé sur destroy. getState() passe toujours par un
  // get() frais — le cache ne sert qu'à l'exécution, jamais à décider de
  // l'état (une sandbox peut être stoppée par Daytona entre deux tâches).
  private readonly sandboxes = new Map<string, Sandbox>();

  constructor() {
    // DAYTONA_API_KEY est garanti présent par la validation env
    // (SANDBOX_PROVIDER=daytona → DAYTONA_API_KEY requis, voir lib/env.ts).
    this.client = new Daytona({
      apiKey: env.DAYTONA_API_KEY,
      apiUrl: env.DAYTONA_API_URL,
      ...(env.DAYTONA_TARGET ? { target: env.DAYTONA_TARGET } : {}),
    });
  }

  async create(projectId: string): Promise<SandboxHandle> {
    try {
      const sandbox = await this.client.create(
        {
          language: env.DAYTONA_LANGUAGE,
          name: `colabai-${projectId.slice(0, 8)}-${Date.now().toString(36)}`,
          labels: {
            "colabai-project": projectId,
            "managed-by": "colabai-backend",
          },
          // Réutilisation entre tâches : auto-stop après inactivité (le
          // contenu survit, start() le réveille), jamais d'auto-delete —
          // la destruction reste une décision explicite du backend.
          autoStopInterval: env.DAYTONA_AUTO_STOP_INTERVAL_MIN,
          autoDeleteInterval: -1,
        },
        { timeout: env.DAYTONA_CREATE_TIMEOUT_SEC }
      );
      this.sandboxes.set(sandbox.id, sandbox);
      return { sandboxId: sandbox.id };
    } catch (err) {
      throw wrapError(`création sandbox projet ${projectId}`, err);
    }
  }

  async get(sandboxId: string): Promise<SandboxHandle | null> {
    try {
      const sandbox = await this.client.get(sandboxId);
      this.sandboxes.set(sandbox.id, sandbox);
      return { sandboxId: sandbox.id };
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw wrapError(`récupération sandbox ${sandboxId}`, err);
    }
  }

  async getState(handle: SandboxHandle): Promise<"running" | "stopped" | "missing" | "error"> {
    let sandbox: Sandbox;
    try {
      // Toujours un état frais — jamais le cache, qui peut être périmé
      // (auto-stop Daytona, destruction externe, autre instance backend).
      sandbox = await this.client.get(handle.sandboxId);
      this.sandboxes.set(sandbox.id, sandbox);
    } catch (err) {
      if (isNotFoundError(err)) return "missing";
      throw wrapError(`état sandbox ${handle.sandboxId}`, err);
    }

    switch (sandbox.state) {
      case DAYTONA_STATE.STARTED:
        return "running";
      case DAYTONA_STATE.STOPPED:
      case DAYTONA_STATE.ARCHIVED:
      case DAYTONA_STATE.PAUSED:
        return "stopped";
      case DAYTONA_STATE.ERROR:
      case DAYTONA_STATE.BUILD_FAILED:
      case DAYTONA_STATE.DESTROYED:
      case DAYTONA_STATE.DESTROYING:
        return "error";
      default:
        // États transitoires (starting, stopping, restoring...) : traités
        // comme "stopped" → le manager tentera un start() qui attendra
        // l'état started côté SDK.
        return "stopped";
    }
  }

  async start(handle: SandboxHandle): Promise<void> {
    try {
      const sandbox = await this.resolve(handle);
      if (sandbox.state !== DAYTONA_STATE.STARTED) {
        await this.client.start(sandbox, env.DAYTONA_CREATE_TIMEOUT_SEC);
      }
    } catch (err) {
      throw wrapError(`démarrage sandbox ${handle.sandboxId}`, err);
    }
  }

  async stop(handle: SandboxHandle): Promise<void> {
    try {
      const sandbox = await this.resolve(handle);
      if (sandbox.state === DAYTONA_STATE.STARTED) {
        await this.client.stop(sandbox);
      }
    } catch (err) {
      if (isNotFoundError(err)) return; // déjà partie — l'arrêt est sans objet
      throw wrapError(`arrêt sandbox ${handle.sandboxId}`, err);
    }
  }

  async execute(handle: SandboxHandle, command: string, opts?: { timeoutMs?: number }): Promise<CommandResult> {
    const start = Date.now();
    try {
      const sandbox = await this.resolve(handle);
      // SDK 0.211.2 : executeCommand(command, cwd?, env?, timeout?) — timeout
      // en secondes. Le résultat agrège stdout+stderr dans `result` ;
      // artifacts.stdout contient le stdout seul quand disponible.
      const response = await sandbox.process.executeCommand(
        command,
        undefined,
        undefined,
        opts?.timeoutMs ? Math.ceil(opts.timeoutMs / 1000) : undefined
      );
      return {
        exitCode: response.exitCode,
        stdout: response.artifacts?.stdout ?? response.result ?? "",
        stderr: "",
        durationMs: Date.now() - start,
      };
    } catch (err) {
      throw wrapError(`exécution commande dans ${handle.sandboxId}`, err);
    }
  }

  async readFile(handle: SandboxHandle, path: string): Promise<string> {
    const safePath = assertProjectPath(path);
    try {
      const sandbox = await this.resolve(handle);
      const buffer = await sandbox.fs.downloadFile(safePath);
      return buffer.toString("utf-8");
    } catch (err) {
      throw wrapError(`lecture fichier ${safePath} dans ${handle.sandboxId}`, err);
    }
  }

  async writeFile(handle: SandboxHandle, path: string, content: string): Promise<void> {
    const safePath = assertProjectPath(path);
    try {
      const sandbox = await this.resolve(handle);
      await sandbox.fs.uploadFile(Buffer.from(content, "utf-8"), safePath);
    } catch (err) {
      throw wrapError(`écriture fichier ${safePath} dans ${handle.sandboxId}`, err);
    }
  }

  async install(handle: SandboxHandle, packageName: string): Promise<CommandResult> {
    if (!/^[a-zA-Z0-9@/._-]+$/.test(packageName)) {
      throw new Error(`[daytona] nom de paquet refusé (caractères dangereux) : ${packageName.slice(0, 80)}`);
    }
    return this.execute(handle, `npm install ${packageName}`, { timeoutMs: 10 * 60_000 });
  }

  async test(handle: SandboxHandle): Promise<CommandResult> {
    return this.execute(handle, "npm test", { timeoutMs: 10 * 60_000 });
  }

  async build(handle: SandboxHandle): Promise<CommandResult> {
    return this.execute(handle, "npm run build", { timeoutMs: 10 * 60_000 });
  }

  async destroy(handle: SandboxHandle): Promise<void> {
    this.sandboxes.delete(handle.sandboxId);
    try {
      const sandbox = await this.client.get(handle.sandboxId);
      await this.client.delete(sandbox);
    } catch (err) {
      if (isNotFoundError(err)) return; // déjà détruite — objectif atteint
      throw wrapError(`destruction sandbox ${handle.sandboxId}`, err);
    }
  }

  /** Résout l'objet Sandbox du SDK : cache si disponible, sinon get() frais. */
  private async resolve(handle: SandboxHandle): Promise<Sandbox> {
    const cached = this.sandboxes.get(handle.sandboxId);
    if (cached) return cached;
    const sandbox = await this.client.get(handle.sandboxId);
    this.sandboxes.set(sandbox.id, sandbox);
    return sandbox;
  }
}
