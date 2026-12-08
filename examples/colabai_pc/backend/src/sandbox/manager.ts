import { supabaseAdmin } from "../db/supabase.js";
import { sanitizeProjectPath } from "../lib/paths.js";
import type { SandboxHandle, SandboxProvider } from "./provider.js";

// ColabAI — SandboxManager : PERSISTANCE et RÉUTILISATION des sandboxes.
//
// Règle d'architecture (cahier des charges §39) : Supabase est la source de
// vérité, la sandbox n'est qu'un environnement d'exécution reconstruisible.
// L'identifiant de la sandbox d'un projet est persisté dans
// projects.sandbox_id ; le contenu vit dans project_files. Une sandbox peut
// donc disparaître (expiration, auto-stop, erreur) sans perdre le projet :
// elle est recréée puis RESTAURÉE depuis les fichiers persistés.
//
// Concurrence multi-instances (§12/§69) : deux workers peuvent vouloir une
// sandbox pour le même projet au même moment. Aucun verrou mémoire ici —
// l'arbitrage se fait par un UPDATE conditionnel atomique sur
// projects.sandbox_id. Le perdant détruit la sandbox qu'il venait de créer
// et utilise celle du gagnant. Coût : une sandbox orpheline de quelques
// secondes dans le pire cas, jamais deux sandboxes persistées.

interface ProjectSandboxRow {
  id: string;
  sandbox_id: string | null;
  current_version_id: string | null;
  metadata: Record<string, unknown> | null;
}

export class SandboxManager {
  constructor(private readonly provider: SandboxProvider) {}

  /**
   * Garantit une sandbox démarrée et restaurée pour le projet, en réutilisant
   * celle persistée si elle existe encore. C'est le SEUL point d'obtention
   * d'une sandbox dans le backend — les appelants ne créent jamais directement.
   */
  async ensure(projectId: string): Promise<SandboxHandle> {
    const project = await this.loadProject(projectId);

    // 1. Une sandbox est-elle déjà persistée pour ce projet ?
    if (project.sandbox_id) {
      const reused = await this.tryReuse(project);
      if (reused) return reused;
      // Absente/expirée/en erreur côté fournisseur → on recréera plus bas.
    }

    // 2. Création, puis arbitrage atomique de la persistance.
    const candidate = await this.provider.create(projectId);
    const claimed = await this.claimSandboxId(project.id, project.sandbox_id, candidate.sandboxId);

    if (!claimed) {
      // Course perdue : une autre instance a persisté sa sandbox entre
      // notre lecture et notre update. On détruit la nôtre (coût borné)
      // et on adopte la gagnante.
      await this.provider.destroy(candidate).catch((err) => {
        console.error(`[sandbox] destruction de la sandbox perdante ${candidate.sandboxId} échouée:`, err);
      });
      const winner = await this.loadProject(projectId);
      const adopted = await this.tryReuse(winner);
      if (adopted) return adopted;
      // La gagnante a disparu entre-temps (cas rarissime) : on recommence
      // une passe complète — le UPDATE conditionnel borne strictement le
      // nombre de créations concurrentes effectives.
      return this.ensure(projectId);
    }

    // 3. Sandbox fraîche et persistée : elle est vide → restauration depuis
    // la source de vérité (project_files de la version courante).
    await this.restoreFiles(candidate, project);

    // 4. Ménage best-effort : l'ancienne sandbox (expirée/en erreur) est
    // remplacée — on tente sa destruction sans bloquer le flux.
    if (project.sandbox_id) {
      await this.provider.destroy({ sandboxId: project.sandbox_id }).catch(() => {
        // Déjà partie côté fournisseur (cas normal : expiration) — rien à faire.
      });
    }

    return candidate;
  }

  /** Arrête la sandbox du projet SANS la détruire : le contenu survit et
   * la prochaine tâche la réveillera via ensure(). À utiliser en fin de
   * tâche — jamais destroy(), sauf suppression définitive du projet. */
  async release(handle: SandboxHandle): Promise<void> {
    await this.provider.stop(handle).catch((err) => {
      // Un échec d'arrêt n'est pas bloquant : l'auto-stop Daytona finira le
      // travail. Logué pour visibilité, jamais relancé vers le worker.
      console.error(`[sandbox] arrêt de ${handle.sandboxId} échoué (auto-stop en filet):`, err);
    });
  }

  /** Destruction définitive (suppression de projet) + oubli de l'identifiant. */
  async destroyForProject(projectId: string): Promise<void> {
    const project = await this.loadProject(projectId);
    if (project.sandbox_id) {
      await this.provider.destroy({ sandboxId: project.sandbox_id }).catch((err) => {
        console.error(`[sandbox] destruction de ${project.sandbox_id} échouée:`, err);
      });
      await supabaseAdmin
        .from("projects")
        .update({ sandbox_id: null })
        .eq("id", projectId)
        .eq("sandbox_id", project.sandbox_id);
    }
  }

  // ---------------------------------------------------------------- interne

  private async loadProject(projectId: string): Promise<ProjectSandboxRow> {
    const { data, error } = await supabaseAdmin
      .from("projects")
      .select("id, sandbox_id, current_version_id, metadata")
      .eq("id", projectId)
      .maybeSingle();

    if (error) throw new Error(`[sandbox] lecture du projet ${projectId} échouée: ${error.message}`);
    if (!data) throw new Error(`[sandbox] projet ${projectId} introuvable`);
    return data as ProjectSandboxRow;
  }

  /** Tente de réutiliser la sandbox persistée : vérifie son existence, son
   * état, la démarre si besoin, et restaure les fichiers si la version
   * courante a changé depuis la dernière restauration. null si inutilisable. */
  private async tryReuse(project: ProjectSandboxRow): Promise<SandboxHandle | null> {
    if (!project.sandbox_id) return null;

    const handle = await this.provider.get(project.sandbox_id);
    if (!handle) return null; // expirée/détruite côté fournisseur

    const state = await this.provider.getState(handle);
    if (state === "missing" || state === "error") return null;

    if (state === "stopped") {
      await this.provider.start(handle);
    }

    await this.restoreFiles(handle, project);
    return handle;
  }

  /**
   * Arbitrage atomique : n'écrit le nouvel identifiant que si la valeur en
   * base est encore celle qu'on a lue. Zéro ligne affectée = course perdue.
   */
  private async claimSandboxId(
    projectId: string,
    expectedOld: string | null,
    newId: string
  ): Promise<boolean> {
    let query = supabaseAdmin.from("projects").update({ sandbox_id: newId }).eq("id", projectId);
    query = expectedOld === null ? query.is("sandbox_id", null) : query.eq("sandbox_id", expectedOld);

    const { data, error } = await query.select("sandbox_id");
    if (error) throw new Error(`[sandbox] persistance de sandbox_id échouée: ${error.message}`);
    return (data?.length ?? 0) > 0;
  }

  /**
   * Restaure les fichiers de la version courante dans la sandbox, si ce
   * n'est pas déjà fait pour CETTE version (metadata.restored_version_id).
   * Idempotent : writeFile écrase, donc rejouable sans risque après un
   * crash entre la restauration et la mise à jour du marqueur.
   */
  private async restoreFiles(handle: SandboxHandle, project: ProjectSandboxRow): Promise<void> {
    const versionId = project.current_version_id;
    if (!versionId) return; // projet sans version encore — sandbox vide légitime

    const restoredVersion = project.metadata?.restored_version_id;
    if (restoredVersion === versionId) return;

    const { data: files, error } = await supabaseAdmin
      .from("project_files")
      .select("path, content")
      .eq("version_id", versionId);

    if (error) throw new Error(`[sandbox] lecture des fichiers à restaurer échouée: ${error.message}`);

    for (const file of files ?? []) {
      const safePath = sanitizeProjectPath(file.path);
      if (!safePath) {
        // Un chemin dangereux en base est un signal fort — on le saute sans
        // bloquer la restauration des autres fichiers.
        console.error(`[sandbox] chemin ignoré pendant restauration: ${String(file.path).slice(0, 120)}`);
        continue;
      }
      await this.provider.writeFile(handle, safePath, file.content ?? "");
    }

    // Marqueur de restauration, fusionné avec les metadata existantes.
    const { error: metaError } = await supabaseAdmin
      .from("projects")
      .update({ metadata: { ...(project.metadata ?? {}), restored_version_id: versionId } })
      .eq("id", project.id);
    if (metaError) {
      // Non bloquant : au pire, la prochaine ensure() re-restaurera (idempotent).
      console.error(`[sandbox] maj du marqueur restored_version_id échouée:`, metaError);
    }
  }
}
