import { supabaseAdmin } from "../db/supabase.js";
import { usingDevMemory } from "../db/storage.js";
import { memoryInsert } from "../db/dev-memory-store.js";

// ColabAI — journal additif des actions sensibles (module R, sécurité).
// Écriture best-effort : une indisponibilité de la base ne bloque jamais
// l'action métier elle-même ; l'échec est juste journalisé. En repli
// mémoire de développement, les événements vivent dans un anneau volatil
// explicitement marqué `_storage: "dev-memory"` (jamais présentés comme
// persistés en Supabase).

export const AUDIT_ACTIONS = [
  "auth.login_failed",
  "project.delete",
  "task.cancel",
  "task.chain_started",
  "credits.reserve_failed",
  "provider.configuration_changed",
  "checkpoint.restore",
  "memory.entry_written",
  "budget.updated",
  "notification.created",
  "export.job_created",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditEventInput {
  actorUserId: string;
  action: AuditAction;
  resourceType: string;
  resourceId?: string | null;
  projectId?: string | null;
  severity?: "info" | "warn" | "critical";
  metadata?: Record<string, unknown>;
}

export interface AuditWriteResult {
  stored: boolean;
  via: "supabase" | "dev-memory" | "error";
  event?: Record<string, unknown>;
}

export async function recordAuditEvent(input: AuditEventInput): Promise<AuditWriteResult> {
  const row = {
    actor_user_id: input.actorUserId,
    action: input.action,
    resource_type: input.resourceType,
    resource_id: input.resourceId ?? null,
    project_id: input.projectId ?? null,
    severity: input.severity ?? "info",
    metadata: input.metadata ?? {},
  };
  if (usingDevMemory()) {
    const event = memoryInsert("audit_logs", row);
    return { stored: true, via: "dev-memory", event };
  }
  try {
    const { data, error } = await supabaseAdmin.from("audit_logs").insert(row).select("*").single();
    if (error) {
      console.error("[audit] échec d'écriture audit_logs:", error.message);
      return { stored: false, via: "error" };
    }
    return { stored: true, via: "supabase", event: data };
  } catch (err) {
    console.error("[audit] exception d'écriture audit_logs:", err);
    return { stored: false, via: "error" };
  }
}
