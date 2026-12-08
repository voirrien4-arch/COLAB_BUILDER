// ColabAI — repli de développement SANS persistance réelle (DEV_STORAGE_MOCK).
//
// Ces tables vivent UNIQUEMENT en mémoire du process : elles ne survivent ni
// au redémarrage, ni à un déploiement, et ne correspondent à aucune écriture
// Supabase. Chaque ligne renvoyée porte `_storage: "dev-memory"` pour qu'un
// client ne la prenne jamais pour une donnée persistée.
//
// Règle de sécurité : ce module n'est importé que lorsque `devStorageMockActive`
// est vrai ; il est inerte en production (env.ts refuse DEV_STORAGE_MOCK en
// production). Aucune valeur secrète n'y est stockée.

export interface MemoryRow {
  id: string;
  created_at: string;
  [key: string]: unknown;
}

const MAX_ROWS_PER_TABLE = 500;
const tables = new Map<string, MemoryRow[]>();

function bucket(name: string): MemoryRow[] {
  let rows = tables.get(name);
  if (!rows) {
    rows = [];
    tables.set(name, rows);
  }
  return rows;
}

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function memoryInsert<T extends Record<string, unknown>>(
  table: string,
  row: T
): MemoryRow & T {
  const rows = bucket(table);
  const record: MemoryRow & T = {
    ...row,
    id: (row.id as string) ?? newId(),
    created_at: (row.created_at as string) ?? new Date().toISOString(),
    _storage: "dev-memory" as const,
  };
  rows.push(record);
  // Éviction FIFO bornée : un process de développement ne doit jamais croître
  // indéfiniment en mode repli.
  if (rows.length > MAX_ROWS_PER_TABLE) rows.shift();
  return record;
}

export function memoryList(
  table: string,
  filter?: (row: MemoryRow) => boolean,
  opts: { limit?: number; desc?: boolean } = {}
): MemoryRow[] {
  let rows = bucket(table).slice();
  if (filter) rows = rows.filter(filter);
  if (opts.desc !== false) rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (opts.limit && opts.limit > 0) rows = rows.slice(0, opts.limit);
  return rows;
}

export function memoryGet(table: string, id: string): MemoryRow | undefined {
  return bucket(table).find((r) => r.id === id);
}

export function memoryUpdate(
  table: string,
  id: string,
  patch: Record<string, unknown>
): MemoryRow | undefined {
  const row = memoryGet(table, id);
  if (!row) return undefined;
  Object.assign(row, patch, { updated_at: new Date().toISOString() });
  return row;
}

export function memoryDelete(table: string, id: string): boolean {
  const rows = bucket(table);
  const index = rows.findIndex((r) => r.id === id);
  if (index < 0) return false;
  rows.splice(index, 1);
  return true;
}

export function memoryStats(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [name, rows] of tables.entries()) out[name] = rows.length;
  return out;
}

/** Réservé aux tests : repart d'un état vide. */
export function memoryReset(): void {
  tables.clear();
}
