// ColabAI — vue unifiée du mode de stockage et réponses d'indisponibilité
// honnêtes. Additif Round 2 : aucune écriture existante n'est modifiée ici.
import type { FastifyReply } from "fastify";
import { devStorageMockActive } from "../lib/env.js";
import { memoryStats } from "./dev-memory-store.js";

export type StorageMode = "supabase" | "dev-memory";

/** Mode de persistance réel du process courant. */
export function getStorageMode(): StorageMode {
  return devStorageMockActive ? "dev-memory" : "supabase";
}

/** True uniquement dans le repli mémoire de développement (jamais en prod). */
export function usingDevMemory(): boolean {
  return devStorageMockActive;
}

/** Métadonnée de mode exposée par /health et par les réponses des nouvelles routes. */
export function storageMeta(): Record<string, unknown> {
  return {
    storage_mode: getStorageMode(),
    supabase_configured: !devStorageMockActive,
    dev_memory: devStorageMockActive ? memoryStats() : null,
    note: devStorageMockActive
      ? "Repli de développement DEV_STORAGE_MOCK : données volatiles en mémoire, aucune persistance Supabase."
      : undefined,
  };
}

/**
 * Réponse 503 homogène quand une dépendance externe (base, file de worker,
 * catalogue fournisseur) est absente. Jamais de donnée fictive dans ce cas :
 * on indique honnêtement la dépendance manquante et le mode de stockage.
 */
export function sendDependencyUnavailable(
  reply: FastifyReply,
  detail: string,
  extra: Record<string, unknown> = {}
): FastifyReply {
  return reply.code(503).send({
    error: "dependency_unavailable",
    detail,
    ...storageMeta(),
    ...extra,
  });
}
