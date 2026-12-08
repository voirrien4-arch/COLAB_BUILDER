// ColabAI — utilitaires de sécurité purs (Ronde 2b, R2-D).
// Aucun état global, aucun effet de bord au chargement : ces fonctions sont
// réutilisables par le verrouillage PIN (SEC-03), l'export journaux (SEC-15),
// les futures politiques CSP/nonces et les liens sortants (SEC-11).
//
// Règle du cahier des charges : aucun secret n'est jamais sérialisé en clair
// dans `localStorage` ni dans un journal ; le PIN est manipulé uniquement
// pour produire un hash, jamais conservé en texte (cf. `docs/security-hardening.md`).

const PBKDF2_ITERATIONS = 150_000;
const PBKDF2_KEY_BITS = 256;

/** Convertit des octets en base64url sans padding (URL-safe, pour stockage/nonces). */
function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Génère un sel aléatoire de 16 octets (base64url, 22 caractères environ). */
export function randomSalt(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

/** Génère un jeton aléatoire court destiné aux futurs nonces CSP / formulaires. */
export function nonceToken(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

/**
 * Hash PBKDF2-SHA-256 d'un code PIN avec sel par appareil.
 * Le PIN n'est jamais renvoyé, jamais stocké : seul le hash est comparé côté UI.
 * Le câblage dans `store.tsx` est documenté comme tâche suivante (R2-B) ;
 * ce module reste importable sans casser le comportement existant.
 */
export async function hashPinWithPbkdf2(
  pin: string,
  salt: string,
  iterations: number = PBKDF2_ITERATIONS
): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: encoder.encode(salt),
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    PBKDF2_KEY_BITS
  );
  return toBase64Url(new Uint8Array(derived));
}

/**
 * Masque les valeurs sensibles dans un texte destiné à un journal, un export
 * ou un message d'erreur. Ne modifie pas la structure du message, remplace
 * uniquement les valeurs capturées par `[redacted]`.
 */
export function redactSecrets(text: string): string {
  if (typeof text !== "string" || text.length === 0) return text;
  return (
    text
      // Clés de fournisseurs de type sk-… (OpenAI, Anthropic, etc.).
      .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[redacted-api-key]")
      // JWT compacts : trois segments base64url, le deuxième commence par eyJ.
      .replace(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[redacted-jwt]")
      // En-têtes Authorization Bearer.
      .replace(/Bearer\s+[A-Za-z0-9._-]{8,}/gi, "Bearer [redacted]")
      // Mots-clés sensibles suivis d'une valeur : api_key, service_role, token, password, secret, jwt.
      .replace(
        /(service_role[_-]?key|service_role|api[_-]?key|access[_-]?token|jwt[_-]?secret|password|secret|token)\s*[:=]\s*["']?[A-Za-z0-9._-]{8,}/gi,
        (_match, label: string) => `${label}=[redacted]`
      )
  );
}

/** Schémas absolus interdits pour un lien navigable sortant (phishing/injection). */
const BLOCKED_NAVIGATION_SCHEMES = new Set(["javascript:", "data:", "vbscript:", "file:"]);
const ALLOWED_ABSOLUTE_SCHEMES = new Set(["http:", "https:", "mailto:", "tel:"]);

/**
 * Vérifie qu'une URL de lien est sûre à ouvrir : chemins relatifs et ancres
 * acceptés ; http(s)/mailto/tel acceptés ; `javascript:`, `data:`,
 * `vbscript:`, `file:` refusés. À utiliser sur tout `href` issu de données
 * utilisateur ou d'un contenu généré.
 */
export function isAbsoluteUrlSafe(href: string): boolean {
  const value = href.trim();
  if (value.length === 0) return false;
  if (value.startsWith("#") || value.startsWith("/") || value.startsWith("./") || value.startsWith("../")) {
    return true;
  }
  let url: URL;
  try {
    url = new URL(value, "https://colabai.local/");
  } catch {
    return false;
  }
  if (BLOCKED_NAVIGATION_SCHEMES.has(url.protocol)) return false;
  return ALLOWED_ABSOLUTE_SCHEMES.has(url.protocol);
}

export const SECURITY_CONSTANTS = {
  PBKDF2_ITERATIONS,
  PBKDF2_KEY_BITS,
} as const;
