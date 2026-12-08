import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, getUserId } from "../middleware/auth.js";
import { findOwnedProject } from "../lib/project-access.js";
import { usingDevMemory, sendDependencyUnavailable, storageMeta } from "../db/storage.js";
import { memoryInsert, memoryGet } from "../db/dev-memory-store.js";
import { supabaseAdmin } from "../db/supabase.js";
import { recordAuditEvent } from "../lib/audit.js";

// ColabAI — export de métadonnées de projet (module N, additif Round 2).
// Jamais de secrets dans le bundle : les clés sensibles sont filtrées
// récursivement avant sérialisation. Aucun fichier binaire APK n'est inclus.
// Persistance réelle dans `export_jobs` ; repli anneau en DEV_STORAGE_MOCK.

const SECRET_KEY_RE = /(api[_-]?key|secret|password|token|authorization|cookie)/i;

function redactSecrets<T>(value: T, depth = 0): T {
  if (depth > 6) return "[truncated]" as unknown as T;
  if (Array.isArray(value)) return value.map((v) => redactSecrets(v, depth + 1)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY_RE.test(k) ? "[redacted]" : redactSecrets(v, depth + 1);
    }
    return out as unknown as T;
  }
  return value;
}

const createExportSchema = z.object({
  format: z.literal("json").default("json"),
  include: z.enum(["metadata", "memory"]).array().optional().default(["metadata", "memory"]),
});

export async function exportRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.post<{ Params: { projectId: string } }>("/projects/:projectId", async (request, reply) => {
    const userId = getUserId(request);
    const { projectId } = request.params;
    if (!z.string().uuid().safeParse(projectId).success) {
      return reply.code(400).send({ error: "invalid_id", message: "projectId doit être un UUID" });
    }
    const parsed = createExportSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }
    let project;
    try {
      project = await findOwnedProject(projectId, userId);
    } catch {
      return sendDependencyUnavailable(reply, "projects_unavailable");
    }
    if (!project) return reply.code(404).send({ error: "not_found" });

    if (usingDevMemory()) {
      const job = memoryInsert("export_jobs", {
        project_id: projectId,
        user_id: userId,
        format: "json",
        status: "ready",
        bundle: { project: { id: projectId }, note: "Repli mémoire : aucune donnée Supabase exportée." },
      });
      await recordAuditEvent({
        actorUserId: userId,
        action: "export.job_created",
        resourceType: "project",
        projectId,
        metadata: { storage: "dev-memory", job_id: job.id },
      });
      return reply.code(201).send({
        job: { id: job.id, status: "ready", download_url: `/api/v1/exports/jobs/${job.id}/download` },
        storage: "dev-memory",
        ...storageMeta(),
      });
    }

    const bundle = await buildMetadataBundle(projectId, userId, parsed.data.include);
    if ("error" in bundle) return sendDependencyUnavailable(reply, bundle.error as string);

    const { data: job, error } = await supabaseAdmin
      .from("export_jobs")
      .insert({
        project_id: projectId,
        user_id: userId,
        format: "json",
        status: "ready",
        bundle: redactSecrets(bundle.bundle),
      })
      .select("id, status, created_at")
      .single();
    if (error) return sendDependencyUnavailable(reply, "export_job_persist_failed");
    await recordAuditEvent({
      actorUserId: userId,
      action: "export.job_created",
      resourceType: "project",
      projectId,
      metadata: { job_id: job.id },
    });
    return reply.code(201).send({
      job: { id: job.id, status: job.status, download_url: `/api/v1/exports/jobs/${job.id}/download` },
      storage: "supabase",
    });
  });

  app.get<{ Params: { jobId: string } }>("/jobs/:jobId", async (request, reply) => {
    const userId = getUserId(request);
    const { jobId } = request.params;
    if (!z.string().uuid().safeParse(jobId).success) {
      return reply.code(400).send({ error: "invalid_id", message: "jobId doit être un UUID" });
    }
    if (usingDevMemory()) {
      const job = memoryGet("export_jobs", jobId);
      if (!job || job.user_id !== userId) return reply.code(404).send({ error: "not_found" });
      return { job, storage: "dev-memory" };
    }
    const { data, error } = await supabaseAdmin
      .from("export_jobs")
      .select("id, project_id, status, format, created_at")
      .eq("id", jobId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) return sendDependencyUnavailable(reply, "export_job_read_failed");
    if (!data) return reply.code(404).send({ error: "not_found" });
    return { job: data, storage: "supabase" };
  });

  app.get<{ Params: { jobId: string } }>("/jobs/:jobId/download", async (request, reply) => {
    const userId = getUserId(request);
    const { jobId } = request.params;
    if (usingDevMemory()) {
      const job = memoryGet("export_jobs", jobId);
      if (!job || job.user_id !== userId) return reply.code(404).send({ error: "not_found" });
      return reply
        .header("Content-Disposition", `attachment; filename="export-${jobId}.json"`)
        .send({ ...(job.bundle as object), exported_at: job.created_at, storage: "dev-memory" });
    }
    const { data, error } = await supabaseAdmin
      .from("export_jobs")
      .select("*")
      .eq("id", jobId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) return sendDependencyUnavailable(reply, "export_download_failed");
    const jobRow = data as Record<string, unknown> | null;
    if (!jobRow) return reply.code(404).send({ error: "not_found" });
    reply.header("Content-Disposition", `attachment; filename="export-${jobId}.json"`);
    return reply.send({ ...(redactSecrets(jobRow) as object), exported_at: jobRow.created_at });
  });
}

async function buildMetadataBundle(
  projectId: string,
  userId: string,
  include: string[]
): Promise<{ bundle: Record<string, unknown> } | { error: string }> {
  const { data: project, error: projectError } = await supabaseAdmin
    .from("projects")
    .select("id, name, description, status, created_at, updated_at, subdomain")
    .eq("id", projectId)
    .eq("user_id", userId)
    .maybeSingle();
  if (projectError) return { error: "project_read_failed" };

  const { data: versions } = await supabaseAdmin
    .from("project_versions")
    .select("id, version_number, description, created_by, created_at")
    .eq("project_id", projectId)
    .order("version_number", { ascending: false });

  const { data: files } = await supabaseAdmin
    .from("project_files")
    .select("path, version_id, created_at")
    .eq("project_id", projectId);

  const { data: tasks } = await supabaseAdmin
    .from("agent_tasks")
    .select("id, agent_role, type, status, progress, credits_cost, created_at, completed_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(200);

  let memory: unknown[] = [];
  if (include.includes("memory")) {
    const { data: mem } = await supabaseAdmin
      .from("project_memory_entries")
      .select("id, status, content, tags, created_at")
      .eq("project_id", projectId)
      .limit(200);
    memory = mem ?? [];
  }

  return {
    bundle: {
      project,
      versions: versions ?? [],
      files: (files ?? []).map((f) => ({ path: f.path, version_id: f.version_id, created_at: f.created_at })),
      tasks: tasks ?? [],
      memory,
      exported_at: new Date().toISOString(),
    },
  };
}
