import type { FastifyInstance, FastifyReply } from "fastify";
import { supabaseAdmin } from "../db/supabase.js";
import { sanitizeProjectPath } from "../lib/paths.js";
import { env } from "../lib/env.js";

// ColabAI — preview PUBLIQUE d'un projet généré (route historique :
// GET /preview/:projectId). Sert les fichiers de la VERSION COURANTE du
// projet, jamais d'une autre version ni d'un autre projet.
//
// Sécurité — le contenu servi est généré par une IA : il est NON FIABLE.
//   - l'API ColabAI s'authentifie par header Authorization (Bearer), jamais
//     par cookie → un script malveillant dans la preview n'a aucune session
//     à voler sur ce domaine
//   - CSP restrictive mais compatible avec les apps générées (scripts/styles
//     inline autorisés, sinon rien ne fonctionnerait)
//   - frame-ancestors limité aux origines du frontend (clickjacking)
//   - nosniff partout, et pas de sniffing HTML sur les fichiers non-HTML
//   - chemins validés par le même sanitizeur anti-traversée que la génération
// Pour une isolation plus forte à terme : servir la preview depuis un
// domaine séparé (ex. preview.colabai.app) — voir README.

const MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};

function mimeFor(path: string): string {
  const ext = path.slice(path.lastIndexOf(".")).toLowerCase();
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

function setPreviewHeaders(reply: FastifyReply) {
  const frameAncestors = env.ALLOWED_ORIGINS.split(",")
    .map((o) => o.trim())
    .filter(Boolean)
    .join(" ");
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("Referrer-Policy", "no-referrer");
  reply.header(
    "Content-Security-Policy",
    [
      "default-src 'self' 'unsafe-inline' data: blob: https:",
      "img-src 'self' data: blob: https:",
      `frame-ancestors 'self' ${frameAncestors}`,
      "base-uri 'none'",
    ].join("; ")
  );
}

async function serveProjectFile(
  projectId: string,
  filePath: string,
  reply: FastifyReply,
  log: { error: (obj: object, msg: string) => void }
) {
  // La version servie est TOUJOURS current_version_id — l'appelant ne choisit
  // pas la version (pas de paramètre version ici, volontairement : la preview
  // reflète l'état validé du projet).
  const { data: project, error: projectError } = await supabaseAdmin
    .from("projects")
    .select("id, current_version_id")
    .eq("id", projectId)
    .maybeSingle();

  if (projectError) {
    log.error({ error: projectError }, "preview: failed to fetch project");
    return reply.code(500).send({ error: "internal_error" });
  }
  if (!project || !project.current_version_id) {
    return reply.code(404).send({ error: "not_found" });
  }

  const { data: file, error: fileError } = await supabaseAdmin
    .from("project_files")
    .select("path, content")
    // Double filtre projet + version : jamais un fichier d'un autre projet,
    // même si l'appelant connaît un chemin qui y ressemble.
    .eq("project_id", project.id)
    .eq("version_id", project.current_version_id)
    .eq("path", filePath)
    .maybeSingle();

  if (fileError) {
    log.error({ error: fileError }, "preview: failed to fetch file");
    return reply.code(500).send({ error: "internal_error" });
  }
  if (!file) {
    return reply.code(404).send({ error: "not_found" });
  }

  setPreviewHeaders(reply);
  reply.header("Cache-Control", "no-cache"); // la preview suit la version courante
  reply.type(mimeFor(file.path));
  return reply.send(file.content ?? "");
}

export async function previewRoutes(app: FastifyInstance) {
  // GET /preview/:projectId — point d'entrée : index.html de la version courante
  app.get<{ Params: { projectId: string } }>("/preview/:projectId", async (request, reply) => {
    return serveProjectFile(request.params.projectId, "index.html", reply, request.log);
  });

  // GET /preview/:projectId/* — assets de la même version (css, js, images...)
  app.get<{ Params: { projectId: string; "*": string } }>("/preview/:projectId/*", async (request, reply) => {
    const safePath = sanitizeProjectPath(request.params["*"]);
    if (!safePath) {
      return reply.code(400).send({ error: "invalid_path" });
    }
    return serveProjectFile(request.params.projectId, safePath, reply, request.log);
  });
}
