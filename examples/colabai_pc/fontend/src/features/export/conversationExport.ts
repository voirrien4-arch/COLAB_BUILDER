import { safeFileName } from "../shared/format";

export interface ExportAttachment {
  name: string;
  kind?: string;
  sizeBytes?: number;
}

export interface ExportMessage {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  createdAt?: string;
  attachments?: ExportAttachment[];
}

export interface ExportConversationMeta {
  title: string;
  app?: string;
  model?: string;
  exportedAt?: string;
}

/**
 * Exclusion récursive des clés sensibles : aucun jeton, mot de passe ni clé
 * d'API ne transite dans le fichier exporté (TEST 9, règle NR-18).
 */
const SECRET_KEY_PATTERN =
  /(token|secret|password|passwd|api[-_]?key|authorization|credential|access[-_]?key|refresh[-_]?token)/i;

export function sanitizeForExport<T>(value: T, depth = 0): T {
  if (value == null || depth > 6) return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForExport(item, depth + 1)) as unknown as T;
  }
  if (typeof value === "object") {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(source)) {
      if (SECRET_KEY_PATTERN.test(key)) {
        out[key] = "[secret exclu de l'export]";
        continue;
      }
      out[key] = sanitizeForExport(nested, depth + 1);
    }
    return out as T;
  }
  return value;
}

export function buildConversationJson(
  meta: ExportConversationMeta,
  messages: ExportMessage[],
): string {
  const payload = {
    meta: {
      ...meta,
      app: meta.app ?? "ColabAI",
      exportedAt: meta.exportedAt ?? new Date().toISOString(),
      format: "colabai-conversation/1",
    },
    messages: messages.map((m) => ({
      ...m,
      attachments: (m.attachments ?? []).map((a) => ({
        name: a.name,
        kind: a.kind,
        sizeBytes: a.sizeBytes,
      })),
    })),
  };
  return JSON.stringify(sanitizeForExport(payload), null, 2);
}

const ROLE_LABEL_FR: Record<ExportMessage["role"], string> = {
  user: "Vous",
  assistant: "ColabAI",
  system: "Système",
  tool: "Outil",
};

export function buildConversationMarkdown(
  meta: ExportConversationMeta,
  messages: ExportMessage[],
): string {
  const lines: string[] = [];
  lines.push(`# ${meta.title || "Conversation ColabAI"}`);
  lines.push("");
  lines.push(
    `Exporté le ${new Date(
      meta.exportedAt ?? new Date().toISOString(),
    ).toLocaleString("fr-FR")}`,
  );
  if (meta.model) lines.push(`Modèle : ${meta.model}`);
  lines.push("");
  for (const m of messages) {
    const when = m.createdAt
      ? new Date(m.createdAt).toLocaleString("fr-FR")
      : "";
    lines.push(`## ${ROLE_LABEL_FR[m.role]}${when ? ` — ${when}` : ""}`);
    lines.push("");
    lines.push(m.content.trim() || "_(message vide)_");
    if (m.attachments && m.attachments.length > 0) {
      lines.push("");
      lines.push("**Pièces jointes :**");
      for (const a of m.attachments) {
        lines.push(`- ${a.name}${a.kind ? ` (${a.kind})` : ""}`);
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function downloadTextFile(
  filename: string,
  text: string,
  mime: string,
): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportConversation(
  meta: ExportConversationMeta,
  messages: ExportMessage[],
  format: "json" | "markdown",
): string {
  const baseName = safeFileName(meta.title, format === "json" ? "json" : "md");
  if (format === "json") {
    downloadTextFile(baseName, buildConversationJson(meta, messages), "application/json");
  } else {
    downloadTextFile(baseName, buildConversationMarkdown(meta, messages), "text/markdown");
  }
  return baseName;
}
