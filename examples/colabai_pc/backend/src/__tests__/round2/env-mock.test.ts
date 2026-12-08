import { test, before } from "node:test";
import assert from "node:assert/strict";

// ColabAI — Round 2 : variable DEV_STORAGE_MOCK et mode de stockage.
// Processus séparé des autres fichiers de test (node:test isole les fichiers),
// donc l'import de lib/env.ts est contrôlé ici entièrement.

before(() => {
  process.env.NODE_ENV = "test";
  process.env.DEV_STORAGE_MOCK = "true";
  process.env.SANDBOX_PROVIDER = "mock";
  process.env.GENERIC_PROVIDER_ENABLED = "false";
  process.env.GEMINI_PROVIDER_ENABLED = "false";
});

test("DEV_STORAGE_MOCK=true → storage_mode dev-memory, bypass par défaut fermé", async () => {
  const { devStorageMockActive, env } = await import("../../lib/env.js");
  const { getStorageMode, usingDevMemory, storageMeta } = await import("../../db/storage.js");
  assert.equal(devStorageMockActive, true);
  assert.equal(usingDevMemory(), true);
  assert.equal(getStorageMode(), "dev-memory");
  // Kill-switch additif : le bypass dev n'est pas activé par défaut.
  assert.equal(env.DEV_BYPASS_ENABLED, false);
  const meta = storageMeta();
  assert.equal(meta.storage_mode, "dev-memory");
  assert.equal(meta.supabase_configured, false);
});
