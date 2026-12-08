/** Module C — checkpoints / versions (cahier §6-C). Routes backend à brancher. */

export interface CheckpointFileChange {
  path: string;
  additions?: number;
  deletions?: number;
}

export interface CheckpointEntry {
  id: string;
  label: string;
  /** ISO 8601 */
  createdAt: string;
  message?: string;
  files: CheckpointFileChange[];
  /** Taille du snapshot serveur, si disponible. */
  sizeBytes?: number;
}
