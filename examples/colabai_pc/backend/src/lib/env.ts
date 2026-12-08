import "dotenv/config";
import { z } from "zod";

// Booléen d'environnement STRICT : z.coerce.boolean() transformerait la
// chaîne "false" en true (Boolean("false") === true en JS) — un opérateur
// écrivant GEMINI_PROVIDER_ENABLED=false activerait le provider à son insu.
// Seuls true/false/1/0 (insensibles à la casse) sont acceptés.
const envBoolean = z
  .string()
  .transform((value, ctx) => {
    const normalized = value.trim().toLowerCase();
    if (["true", "1"].includes(normalized)) return true;
    if (["false", "0"].includes(normalized)) return false;
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `valeur booléenne invalide: "${value}"` });
    return z.NEVER;
  });

// ColabAI — toutes les variables sensibles vivent uniquement ici, côté serveur.
// Ce fichier ne doit JAMAIS être importé par un code destiné au frontend.
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(8080),

  // Supabase — service_role key = autorité totale sur la DB, jamais exposée au client
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  SUPABASE_JWT_SECRET: z.string().min(1).optional(),

  // CORS
  ALLOWED_ORIGINS: z.string().default("http://localhost:3000"),
  // Repli de développement SANS persistance réelle : si true (hors production
  // uniquement), les valeurs Supabase absentes sont remplacées par des
  // marqueurs internes et les routes additives lisent/écrivent un anneau en
  // mémoire. JAMAIS activable en production (garde ci-dessous). Aucune donnée
  // n'y est présentée comme persistée en base.
  DEV_STORAGE_MOCK: envBoolean.default("false"),
  // Kill-switch du bypass d'authentification X-Dev-Mode sur le chat. Défaut
  // false : le header X-Dev-Mode n'est honoré que si l'opérateur local
  // l'active explicitement.
  DEV_BYPASS_ENABLED: envBoolean.default("false"),

  // Worker
  WORKER_ID: z.string().default(() => `worker-${Math.random().toString(36).slice(2, 10)}`),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().default(2000),

  // Sandbox provider ('mock' pour dev/tests, 'daytona' pour l'exécution réelle)
  SANDBOX_PROVIDER: z.enum(["mock", "e2b", "daytona"]).default("mock"),

  // Daytona — vérifié contre les types réels de @daytona/sdk@0.211.2 :
  // new Daytona({ apiKey, apiUrl, target }) ; apiUrl par défaut
  // https://app.daytona.io/api si absent ici ET absent de l'environnement
  // du SDK. Ne jamais passer cette clé au frontend.
  DAYTONA_API_KEY: z.string().optional(),
  DAYTONA_API_URL: z.string().url().default("https://app.daytona.io/api"),
  DAYTONA_TARGET: z.string().optional(),
  DAYTONA_LANGUAGE: z.enum(["python", "typescript", "javascript"]).default("typescript"),
  DAYTONA_AUTO_STOP_INTERVAL_MIN: z.coerce.number().int().min(0).default(60),
  DAYTONA_CREATE_TIMEOUT_SEC: z.coerce.number().int().positive().default(120),

  // Provider générique compatible OpenAI (/v1/chat/completions). Neutre
  // par conception : aucun fournisseur n'est nommé ici, l'opérateur de
  // ColabAI choisit le endpoint et la clé au déploiement.
  GENERIC_PROVIDER_ENABLED: envBoolean.default("false"),
  GENERIC_PROVIDER_ID: z.string().default("generic"),
  GENERIC_PROVIDER_BASE_URL: z.string().url().optional(),
  GENERIC_PROVIDER_API_KEY: z.string().optional(),
  GENERIC_PROVIDER_DEFAULT_MODEL: z.string().default("auto"),
  // Modèles de secours essayés dans l'ordre quand le modèle demandé échoue
  // (erreurs transitoires uniquement — jamais sur 401/403). Séparés par des
  // virgules, IDs exacts tels que renvoyés par le catalogue du fournisseur.
  GENERIC_PROVIDER_FALLBACK_MODELS: z.string().default(""),
  // Délais distincts (point 6 du cahier des charges) : connexion/premier
  // octet et réponse complète. Un appel sans timeout était la cause
  // principale des HTTP 524 observés en production.
  GENERIC_PROVIDER_CONNECT_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  GENERIC_PROVIDER_TOTAL_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),

  // Longs prompts (fichiers .promt — point 9) : au-delà du seuil, le prompt
  // est conservé intégralement en base (jamais tronqué silencieusement) et
  // une référence est associée à la conversation.
  LONG_PROMPT_THRESHOLD_CHARS: z.coerce.number().int().positive().default(10_000),
  LONG_PROMPT_MAX_CHARS: z.coerce.number().int().positive().default(500_000),

  // Gemini — via un proxy personnel de l'opérateur (contrat vérifié : le
  // proxy ne demande AUCUNE clé côté client, la clé Gemini réelle reste
  // côté proxy). GEMINI_API_KEY n'existe donc pas ici, volontairement —
  // en ajouter une inventerait une authentification que ce proxy n'a pas.
  GEMINI_PROVIDER_ENABLED: envBoolean.default("false"),
  GEMINI_PROXY_BASE_URL: z.string().url().optional(),
  GEMINI_PROXY_TIMEOUT_MS: z.coerce.number().default(60_000),
});

const parsed = envSchema
  .refine(
    (data) => !data.GENERIC_PROVIDER_ENABLED || (data.GENERIC_PROVIDER_BASE_URL && data.GENERIC_PROVIDER_API_KEY),
    {
      message:
        "GENERIC_PROVIDER_ENABLED=true nécessite GENERIC_PROVIDER_BASE_URL et GENERIC_PROVIDER_API_KEY",
      path: ["GENERIC_PROVIDER_ENABLED"],
    }
  )
  .refine((data) => !data.GEMINI_PROVIDER_ENABLED || data.GEMINI_PROXY_BASE_URL, {
    message: "GEMINI_PROVIDER_ENABLED=true nécessite GEMINI_PROXY_BASE_URL",
    path: ["GEMINI_PROVIDER_ENABLED"],
  })
  .refine((data) => data.SANDBOX_PROVIDER !== "daytona" || !!data.DAYTONA_API_KEY, {
    message: "SANDBOX_PROVIDER=daytona nécessite DAYTONA_API_KEY",
    path: ["DAYTONA_API_KEY"],
  })
  .safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Variables d'environnement invalides pour ColabAI :");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;
// ---- Garde de production et repli tolérant de développement (additif) ----
// Règle stricte : en production, aucune bascule silencieuse vers un mode sans
// base. En développement/test, DEV_STORAGE_MOCK=true permet de démarrer sans
// Supabase réel (anneau mémoire volatil, jamais présenté comme persisté).
const missingSupabase =
  !raw.SUPABASE_URL || !raw.SUPABASE_SERVICE_ROLE_KEY || !raw.SUPABASE_JWT_SECRET;
const devMockRequested = raw.DEV_STORAGE_MOCK === true;
if (raw.NODE_ENV === "production") {
  if (missingSupabase) {
    console.error(
      "❌ Production : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY et SUPABASE_JWT_SECRET sont obligatoires — aucun repli mémoire n'est autorisé en production."
    );
    process.exit(1);
  }
  if (devMockRequested) {
    console.error("❌ DEV_STORAGE_MOCK=true est interdit en production.");
    process.exit(1);
  }
} else if (missingSupabase && !devMockRequested) {
  console.error(
    "❌ Variables Supabase manquantes. Renseignez SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_JWT_SECRET dans .env, " +
      "ou activez explicitement le repli local de développement DEV_STORAGE_MOCK=true (données volatiles, non persistées)."
  );
  process.exit(1);
}

/** Vrai uniquement quand le repli mémoire de développement est explicitement
 *  activé hors production (DEV_STORAGE_MOCK=true). La présence de valeurs
 *  Supabase n'est pas suffisante pour en faire un mode de stockage réel : les
 *  nouvelles routes additives décident de leur comportement via ce flag. */
export const devStorageMockActive = devMockRequested && raw.NODE_ENV !== "production";

// Marqueurs internes utilisés uniquement dans le repli mémoire : ils ne
// permettent aucune connexion réelle et évitent juste au client Supabase de
// planter à l'import. Aucun secret réel ici.
export const env = {
  ...raw,
  SUPABASE_URL: raw.SUPABASE_URL ?? "https://dev-memory.local.invalid",
  SUPABASE_SERVICE_ROLE_KEY: raw.SUPABASE_SERVICE_ROLE_KEY ?? "dev-memory-placeholder-key",
  SUPABASE_JWT_SECRET: raw.SUPABASE_JWT_SECRET ?? "dev-memory-placeholder-jwt-secret",
};
