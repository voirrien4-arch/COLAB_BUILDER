import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { supabaseAdmin } from "../db/supabase.js";
import { requireAuth, getUserId } from "../middleware/auth.js";
import { validateUuidParam } from "../lib/validate.js";
import { recordAuditEvent } from "../lib/audit.js";
import { usingDevMemory, sendDependencyUnavailable, storageMeta } from "../db/storage.js";

// ColabAI — routes /api/v1/projects
// On utilise le client service_role (supabaseAdmin), donc CHAQUE requête
// doit explicitement filtrer par user_id issu du JWT vérifié : c'est nous,
// pas la RLS, qui garantissons ici l'isolation entre utilisateurs.

const createProjectSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
});

export async function projectsRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  // GET /api/v1/projects — liste des projets de l'utilisateur courant
  app.get("/", async (request, reply) => {
    const userId = getUserId(request);

    // Correction B1 (Phase 10) : en repli dev-memory la table `projects`
    // n'existe pas localement — réponse 503 honnête au lieu d'un 500 issu
    // d'une résolution DNS / connexion impossible vers Supabase.
    if (usingDevMemory()) {
      return sendDependencyUnavailable(reply, "supabase_unavailable", {
        hint: "Aucune table projects en repli DEV_STORAGE_MOCK : démarrez une base Supabase réelle pour lister les projets.",
        ...storageMeta(),
      });
    }

    const { data, error } = await supabaseAdmin
      .from("projects")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error) {
      // Erreurs réseau / service indisponible → 503 homogène (jamais 500
      // interne trompeur) ; les autres erreurs applicatives restent en 500
      // pour ne pas masquer une régression de requête.
      const code = (error as { code?: string }).code;
      const message = error.message ?? "";
      const networkLike =
        code === "ENOTFOUND" ||
        code === "ECONNREFUSED" ||
        code === "ENETUNREACH" ||
        code === "EAI_AGAIN" ||
        /fetch failed|network error|could not connect|fetch failed/i.test(message);
      if (networkLike) {
        request.log.warn({ errorCode: code, message }, "Supabase inaccessible lors du list projects");
        return sendDependencyUnavailable(reply, "supabase_unavailable");
      }
      request.log.error({ error }, "failed to list projects");
      return reply.code(500).send({ error: "internal_error" });
    }

    return { projects: data };
  });

  // GET /api/v1/projects/:id
  app.get<{ Params: { id: string } }>("/:id", async (request, reply) => {
    const userId = getUserId(request);
    const id = validateUuidParam(request, reply, "id");
    if (!id) return;

    const { data, error } = await supabaseAdmin
      .from("projects")
      .select("*")
      .eq("id", id)
      .eq("user_id", userId) // double barrière : jamais un id d'un autre user
      .maybeSingle();

    if (error) {
      request.log.error({ error }, "failed to fetch project");
      return reply.code(500).send({ error: "internal_error" });
    }
    if (!data) {
      return reply.code(404).send({ error: "not_found" });
    }

    return { project: data };
  });

  // POST /api/v1/projects — création
  app.post("/", async (request, reply) => {
    const userId = getUserId(request);
    const parsed = createProjectSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }

    const { data, error } = await supabaseAdmin
      .from("projects")
      .insert({
        user_id: userId,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        status: "draft",
      })
      .select("*")
      .single();

    if (error) {
      request.log.error({ error }, "failed to create project");
      return reply.code(500).send({ error: "internal_error" });
    }

    return reply.code(201).send({ project: data });
  });

  // PATCH /api/v1/projects/:id — renommer / décrire. Le statut n'est PAS
  // modifiable ici : les transitions appartiennent à la machine à états du
  // pipeline (orchestrator/chain.ts), jamais à une requête directe.
  app.patch<{ Params: { id: string } }>("/:id", async (request, reply) => {
    const userId = getUserId(request);
    const id = validateUuidParam(request, reply, "id");
    if (!id) return;

    const parsed = createProjectSchema.partial().safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }
    if (Object.keys(parsed.data).length === 0) {
      return reply.code(400).send({ error: "empty_update" });
    }

    const { data, error } = await supabaseAdmin
      .from("projects")
      .update({ ...parsed.data, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();

    if (error) {
      request.log.error({ error }, "failed to update project");
      return reply.code(500).send({ error: "internal_error" });
    }
    if (!data) {
      return reply.code(404).send({ error: "not_found" });
    }

    return { project: data };
  });

  // GET /api/v1/projects/:id/versions — historique des versions du projet
  app.get<{ Params: { id: string } }>("/:id/versions", async (request, reply) => {
    const userId = getUserId(request);
    const id = validateUuidParam(request, reply, "id");
    if (!id) return;

    if (!(await ownsProject(id, userId))) {
      return reply.code(404).send({ error: "not_found" });
    }

    const { data, error } = await supabaseAdmin
      .from("project_versions")
      .select("*")
      .eq("project_id", id)
      .order("version_number", { ascending: false });

    if (error) {
      request.log.error({ error }, "failed to list versions");
      return reply.code(500).send({ error: "internal_error" });
    }

    return { versions: data };
  });

  // GET /api/v1/projects/:id/files?version_id=... — fichiers d'une version
  // (par défaut : la version courante du projet). Le contenu est inclus :
  // c'est ce que le frontend affichera dans son éditeur.
  app.get<{ Params: { id: string }; Querystring: { version_id?: string } }>(
    "/:id/files",
    async (request, reply) => {
      const userId = getUserId(request);
      const id = validateUuidParam(request, reply, "id");
      if (!id) return;
      const { version_id } = request.query;

      const project = await ownsProject(id, userId);
      if (!project) {
        return reply.code(404).send({ error: "not_found" });
      }

      const versionId = version_id ?? project.current_version_id;
      if (!versionId) {
        return { files: [], version_id: null };
      }

      const { data, error } = await supabaseAdmin
        .from("project_files")
        .select("id, version_id, path, content, created_at")
        // Double filtre projet + version : une version appartenant à un
        // AUTRE projet ne doit jamais être lisible via celui-ci.
        .eq("project_id", id)
        .eq("version_id", versionId)
        .order("path", { ascending: true });

      if (error) {
        request.log.error({ error }, "failed to list files");
        return reply.code(500).send({ error: "internal_error" });
      }

      return { files: data, version_id: versionId };
    }
  );

  // DELETE /api/v1/projects/:id
  app.delete<{ Params: { id: string } }>("/:id", async (request, reply) => {
    const userId = getUserId(request);
    const id = validateUuidParam(request, reply, "id");
    if (!id) return;

    // La sandbox Daytona associée doit mourir avec le projet — sinon elle
    // continuerait à consommer des ressources chez le fournisseur.
    if (await ownsProject(id, userId)) {
      const { getSandboxManager } = await import("../sandbox/index.js");
      await getSandboxManager()
        .destroyForProject(id)
        .catch((err) => request.log.warn({ err }, "sandbox cleanup on project delete failed"));
    }

    const { error, count } = await supabaseAdmin
      .from("projects")
      .delete({ count: "exact" })
      .eq("id", id)
      .eq("user_id", userId);

    if (error) {
      request.log.error({ error }, "failed to delete project");
      return reply.code(500).send({ error: "internal_error" });
    }
    if (!count) {
      return reply.code(404).send({ error: "not_found" });
    }

    // Journal additif d'action sensible (module R) — best-effort.
    await recordAuditEvent({
      actorUserId: userId,
      action: "project.delete",
      resourceType: "project",
      resourceId: id,
      projectId: id,
      severity: "warn",
    }).catch(() => undefined);

    return reply.code(204).send();
  });
}

/** Vérifie l'appartenance du projet à l'utilisateur et renvoie les colonnes
 * utiles à la suite (null si introuvable ou pas à lui — 404 dans les deux
 * cas, on ne révèle jamais l'existence d'un projet d'autrui). */
async function ownsProject(projectId: string, userId: string) {
  const { data } = await supabaseAdmin
    .from("projects")
    .select("id, current_version_id")
    .eq("id", projectId)
    .eq("user_id", userId)
    .maybeSingle();
  return data;
}
