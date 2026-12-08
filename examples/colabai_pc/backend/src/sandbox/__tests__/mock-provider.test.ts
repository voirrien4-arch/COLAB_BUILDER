import assert from "node:assert/strict";
import { test } from "node:test";
import { MockSandboxProvider } from "../mock-provider.js";

// ColabAI — tests du cycle de vie complet du MockSandboxProvider. Ce mock
// est la référence comportementale du contrat SandboxProvider : le
// DaytonaSandboxProvider doit répondre aux mêmes scénarios (les tests
// d'intégration Daytona réels nécessitent DAYTONA_API_KEY — non exécutés
// ici, voir README).

test("cycle de vie — create/get/getState/start/stop/destroy", async () => {
  const provider = new MockSandboxProvider();

  const handle = await provider.create("projet-1");
  assert.ok(handle.sandboxId.startsWith("mock-projet-1-"));

  // get retrouve la sandbox persistée
  const found = await provider.get(handle.sandboxId);
  assert.deepEqual(found, handle);
  assert.equal(await provider.getState(handle), "running");

  // stop puis start : la sandbox survit, son contenu aussi
  await provider.stop(handle);
  assert.equal(await provider.getState(handle), "stopped");
  await provider.start(handle);
  assert.equal(await provider.getState(handle), "running");

  // destroy : get renvoie null (jamais d'exception), état = missing
  await provider.destroy(handle);
  assert.equal(await provider.get(handle.sandboxId), null);
  assert.equal(await provider.getState(handle), "missing");
});

test("fichiers — écriture/lecture dans la sandbox, contenu survit à un stop/start", async () => {
  const provider = new MockSandboxProvider();
  const handle = await provider.create("projet-2");

  await provider.writeFile(handle, "index.html", "<h1>bonjour</h1>");
  assert.equal(await provider.readFile(handle, "index.html"), "<h1>bonjour</h1>");

  await provider.stop(handle);
  await provider.start(handle);
  assert.equal(await provider.readFile(handle, "index.html"), "<h1>bonjour</h1>");

  await assert.rejects(provider.readFile(handle, "inexistant.txt"), /introuvable/);
});

test("isolation — deux sandboxes ne partagent rien", async () => {
  const provider = new MockSandboxProvider();
  const a = await provider.create("projet-a");
  const b = await provider.create("projet-b");

  await provider.writeFile(a, "f.txt", "contenu A");
  await assert.rejects(provider.readFile(b, "f.txt"), /introuvable/);
});

test("opérations sur sandbox arrêtée — refusées explicitement", async () => {
  const provider = new MockSandboxProvider();
  const handle = await provider.create("projet-3");
  await provider.stop(handle);

  await assert.rejects(provider.writeFile(handle, "a.txt", "x"), /arrêtée/);
  await assert.rejects(provider.execute(handle, "ls"), /arrêtée/);
});

test("commandes simulées — exit code 0 et commande tracée", async () => {
  const provider = new MockSandboxProvider();
  const handle = await provider.create("projet-4");

  const result = await provider.build(handle);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /npm run build/);

  const testResult = await provider.test(handle);
  assert.equal(testResult.exitCode, 0);
  assert.match(testResult.stdout, /npm test/);
});
