import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeProjectPath, assertProjectPath } from "../paths.js";

// ColabAI — tests du validateur de chemins (anti path-traversal). Critique :
// c'est la barrière entre des chemins venant d'un modèle IA/d'une URL et le
// système de fichiers de la sandbox + la base.

test("chemins légitimes — acceptés et normalisés", () => {
  assert.equal(sanitizeProjectPath("index.html"), "index.html");
  assert.equal(sanitizeProjectPath("src/index.ts"), "src/index.ts");
  assert.equal(sanitizeProjectPath("./src//app/./main.js"), "src/app/main.js");
  assert.equal(sanitizeProjectPath("assets/img/logo v2.png"), "assets/img/logo v2.png");
  assert.equal(sanitizeProjectPath("a\\b\\c.css"), "a/b/c.css"); // backslashes normalisés
});

test("traversées — rejetées où qu'elles soient dans le chemin", () => {
  assert.equal(sanitizeProjectPath("../../secret.txt"), null);
  assert.equal(sanitizeProjectPath("..\\..\\secret.txt"), null); // variante Windows
  assert.equal(sanitizeProjectPath("a/../../b.txt"), null);
  assert.equal(sanitizeProjectPath(".."), null);
});

test("chemins absolus — rejetés (POSIX, UNC, Windows)", () => {
  assert.equal(sanitizeProjectPath("/etc/passwd"), null);
  assert.equal(sanitizeProjectPath("//serveur/partage"), null);
  assert.equal(sanitizeProjectPath("C:/windows/system32"), null);
});

test("entrées invalides — rejetées sans exception", () => {
  assert.equal(sanitizeProjectPath(""), null);
  assert.equal(sanitizeProjectPath("   "), null);
  assert.equal(sanitizeProjectPath(null), null);
  assert.equal(sanitizeProjectPath(undefined), null);
  assert.equal(sanitizeProjectPath(42), null);
  assert.equal(sanitizeProjectPath("a".repeat(600)), null); // trop long
  assert.equal(sanitizeProjectPath("fichier\x00.txt"), null); // null byte
  assert.equal(sanitizeProjectPath("a:b.txt"), null); // ADS Windows
});

test("assertProjectPath — lève sur chemin dangereux, renvoie le chemin sain sinon", () => {
  assert.equal(assertProjectPath("ok/fichier.txt"), "ok/fichier.txt");
  assert.throws(() => assertProjectPath("../../nope"), /invalide ou dangereux/);
});
