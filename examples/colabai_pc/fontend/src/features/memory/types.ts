/** Module B — mémoire projet. Backend dédié (`project_memories`) à brancher. */

export type MemoryStatus =
  | "confirmed"
  | "hypothesis"
  | "obsolete"
  | "to_validate";

export interface MemoryEntry {
  id: string;
  title: string;
  content: string;
  status: MemoryStatus;
  updatedAt: string;
  source?: string;
}

export const MEMORY_STATUS_LABEL: Record<MemoryStatus, string> = {
  confirmed: "Confirmé",
  hypothesis: "Hypothèse",
  obsolete: "Obsolète",
  to_validate: "À valider",
};
