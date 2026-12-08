import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// ColabAI — Round 2 : la migration additive ne doit rien détruire et créer
// uniquement les tables des modules additifs.

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, "..", "..", "..", "supabase", "migrations", "0001_additive_extensions.sql"), "utf8");

test("Migration : aucune instruction destructive (DROP / TRUNCATE / DROP COLUMN)", () => {
  const destructive = /\b(drop\s+table|drop\s+policy|truncate|drop\s+column|alter\s+table\s+\w+\s+drop)\b/i;
  assert.equal(destructive.test(sql), false);
});

test("Migration : les sept tables additives sont déclarées", () => {
  const expected = [
    "project_checkpoints",
    "project_memory_entries",
    "project_budgets",
    "task_events",
    "notification_items",
    "audit_logs",
    "export_jobs",
  ];
  for (const table of expected) {
    assert.ok(sql.includes(`create table if not exists public.${table}`), `table manquante : ${table}`);
  }
});

test("Migration : RLS activé sur chaque table additive", () => {
  for (const table of [
    "project_checkpoints",
    "project_memory_entries",
    "project_budgets",
    "task_events",
    "notification_items",
    "audit_logs",
    "export_jobs",
  ]) {
    assert.ok(
      new RegExp(`alter table public\\.${table} enable row level security`).test(sql),
      `RLS absent sur ${table}`
    );
  }
});

test("Migration : aucune référence destructrice aux tables du schéma verrouillé", () => {
  assert.equal(/drop\s+function/i.test(sql), false);
});
