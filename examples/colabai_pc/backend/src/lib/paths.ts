// ColabAI — validation/normalisation des chemins de fichiers de projet.
// Les chemins viennent de deux sources non fiables : la sortie d'un modèle IA
// (fichiers générés) et l'URL d'une requête HTTP (preview). Dans les deux cas
// on applique la même règle : un chemin de projet est TOUJOURS relatif à la
// racine du projet, jamais absolu, jamais traversant.

const MAX_PATH_LENGTH = 500;
const MAX_SEGMENTS = 20;

// Caractères interdits dans un segment : null byte, deux-points (ADS Windows),
// et tout contrôle. Les backslashes sont normalisés en slashes avant contrôle.
const FORBIDDEN_SEGMENT_CHARS = /[\x00-\x1f:]/;

/**
 * Normalise et valide un chemin relatif de fichier de projet.
 * Retourne le chemin normalisé (séparateurs '/', sans './' ni segments
 * redondants) ou null si le chemin est dangereux/invalide.
 *
 * Exemples :
 *   "src/index.ts"        → "src/index.ts"
 *   "./a//b/./c.html"     → "a/b/c.html"
 *   "../../etc/passwd"    → null
 *   "/absolu.txt"         → null
 *   "C:\\windows"         → null
 */
export function sanitizeProjectPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;

  let p = raw.trim();
  if (p.length === 0 || p.length > MAX_PATH_LENGTH) return null;

  // Normalise les séparateurs Windows AVANT tout contrôle : "a\..\b" doit
  // être détecté comme une traversée.
  p = p.replace(/\\/g, "/");

  // Chemins absolus interdits (POSIX, UNC, lettre de lecteur Windows).
  if (p.startsWith("/") || p.startsWith("//") || /^[a-zA-Z]:\//.test(p)) return null;

  const segments = p.split("/").filter((s) => s.length > 0 && s !== ".");
  if (segments.length === 0 || segments.length > MAX_SEGMENTS) return null;

  for (const segment of segments) {
    if (segment === "..") return null; // traversée, où qu'elle soit
    if (FORBIDDEN_SEGMENT_CHARS.test(segment)) return null;
  }

  return segments.join("/");
}

/** Variante qui lève au lieu de renvoyer null — pour les flux où un chemin
 * invalide doit faire échouer l'opération (ex. fichier généré par l'IA). */
export function assertProjectPath(raw: unknown): string {
  const sanitized = sanitizeProjectPath(raw);
  if (sanitized === null) {
    throw new Error(`chemin de fichier invalide ou dangereux : ${String(raw).slice(0, 120)}`);
  }
  return sanitized;
}
