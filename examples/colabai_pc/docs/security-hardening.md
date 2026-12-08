# Sécurité Ronde 2b — Bilan de durcissement additif (R2-D)

- **Agent : R2-D Sécurité (vague 2b).** Règle directrice : **additif strict** — aucun comportement, route, fichier ou test existant supprimé ; toutes les nouvelles protections sont des ajouts (variable, garde, table, route, fonction utilitaire, méta-en-tête).
- **Référent amont :** `reports/06-security-audit.md` (30 findings SEC-01…SEC-30, Ronde 1). Le présent document est le **tableau de fermeture** de ces findings après la vague 2.
- **Racines absolues :**
  - `<WORK>` = `/home/user/.dola/agent_mode/workspace/.sessions/38418580100017425/agents/m_0cLCkfezISQ/scratch/working`
  - `<BE>` = `<WORK>/backend` · `<FE>` = `<WORK>/fontend`
- **Périmètre exclusif R2-D :**
  1. `<BE>/src/__tests__/round2/security-extra.test.ts` (nouveau)
  2. `<FE>/src/lib/security.ts` (nouveau, utilitaires purs, aucun effet de bord au chargement)
  3. `<FE>/index.html` (édition additive : méta CSP + `nosniff` + referrer ; aucune méta existante retirée)
  4. `<WORK>/docs/security-hardening.md` (ce document)
- **Fichiers explicitement hors périmètre (non modifiés par R2-D) :** `store.tsx`, `App.tsx`, `api.ts`, composants ; les modifications backend R2-A sont constatées et recoupées, pas rééditées.
- **Date :** 2026-11-20 · Branche `dev/transformation` · Pristine `6ffff7d` intact en lecture seule.

---

## 1. Gates de validation (exécutés par R2-D)

| Gate | Commande | Résultat constaté |
|---|---|---|
| Tests backend | `cd <BE> && npm test` | **68 tests, 68 pass, 0 fail** (58 hérités R1/R2-A + **10 tests additifs R2-D**) ; journal exécution locale, sortie `# pass 68 / # fail 0` |
| Typecheck backend | `cd <BE> && npm run typecheck` (`tsc --noEmit`) | **0 erreur** |
| Lint frontend (fichier R2-D) | `cd <FE> && npx eslint src/lib/security.ts` | **0 erreur, 0 avertissement** |
| Typecheck frontend (isolé sur fichiers R2-D) | `cd <FE> && npx tsc -b` | **aucune erreur sur `src/lib/security.ts` ni `index.html`** ; les erreurs TS résiduelles listées concernent des fichiers d'autres agents (`src/App.tsx:168,391,457`, `src/lib/features-adapters.ts:45`) et ne sont pas introduites par R2-D |
| Secrets (D6) | scan strict `sk-…`, JWT `eyJ…eyJ…`, `sb_secret_…`/`sb_anon_…`, clés PEM sur `backend/src` + `fontend/src` | **0 correspondance réelle** ; seules des valeurs factices de tests (ex. `test-service-key`, `test-jwt-secret-extra-round2b`) sont présentes, jamais de secret committable ; aucun `.env` réel suivi (`git ls-files | grep .env` → seulement les deux `.env.example`) |
| Non-régression (suppressions) | `git diff --diff-filter=D --name-only 6ffff7d HEAD -- backend/src fontend/src` | **vide : aucun fichier source supprimé** |
| Build backend (R2-A, recoupé) | `reports/logs/round2-backend-build-final.log` | 0 erreur ; `reports/logs/round2-backend-gates-summary.md` §1 |

> Honnêteté environnement : pas de Supabase réel, pas de clés fournisseur IA, pas de clé Daytona dans cet environnement. Les routes additives s'exécutent en repli `DEV_STORAGE_MOCK` (anneau volatil explicitement marqué) et répondent 503 `dependency_unavailable` quand la dépendance manque ; aucun comportement n'est présenté comme persistant ou facturé.

---

## 2. Tableau de fermeture des 30 findings

Statuts : **Traité** (correction en place, vérifiée par test ou lecture) · **Partiel** (fondation en place, reste une étape dépendante d'un autre agent ou d'une exécution réelle) · **Reporté** (non traité dans la vague 2b, inscrit au backlog section 5).

| ID | Statut | Preuve de la vague 2b (fichier:ligne absolu abrégé) | Reste à faire / priorité |
|---|---|---|---|
| SEC-01 bypass X-Dev-Mode sans kill-switch | **Traité** | `<BE>/src/lib/env.ts:40` `DEV_BYPASS_ENABLED` défaut `"false"` ; `<BE>/src/routes/chat.ts:90-95` exige `NODE_ENV=development && env.DEV_BYPASS_ENABLED === true && header` ; test `security-extra.test.ts` « bypass refusé par défaut » | Ajouter la restriction d'origine locale (P1-1) |
| SEC-02 JWT sans issuer/audience/email_verified | **Partiel** | `<BE>/src/middleware/auth.ts:35-48` (3 segments, `typ:"JWT"` exigé s'il existe), `:70-78` (`algorithms` listés, `clockTolerance: 5`), `:80-83` rejet `alg:none` ; tests `alg:none`, mauvaise signature, expiré, malformé | Ajouter `issuer`, `audience`, contrôle `email_verified`, `token_use==="access"` (P1-2) |
| SEC-03 PIN clair dans `localStorage` | **Partiel** | `<FE>/src/lib/security.ts:40` `hashPinWithPbkdf2` (PBKDF2-SHA-256, 150 000 itérations), `:21` `randomSalt()`, `:115` constantes exposées | Câbler le hash dans `store.tsx` (R2-B), compteur d'échecs (P1-3) |
| SEC-04 jeton d'accès en `localStorage` | **Reporté** | `<FE>/src/lib/api.ts:7,12` inchangé (hors périmètre R2-D) | `clearAuthToken()`, stockage éphémère, révocation (P2-1) |
| SEC-05 endpoints publics exposant modèle/fournisseurs | **Partiel** | `<BE>/src/routes/health.ts:58-72` `/health/models` → 503 `no_active_provider_configured` sans appel sortant ; `:35-53` `/health/providers` → 503 `no_provider_configured`, liste vide ; test dédié | Garder `requireAuth` dès qu'un provider est actif (P1-4) |
| SEC-06 absence d'idempotence sur `/chat/stream` | **Traité** | `<BE>/src/routes/chat.ts:131-139` `checkIdempotency` (utilisateurs authentifiés), `:332`, `:351`, `:367` `recordIdempotencyResult` | Idempotence composite utilisateur (SEC-12) |
| SEC-07 dépendances HIGH (zod, follow-redirects, lodash) | **Reporté** | `package.json`/lockfile non modifiés dans la vague sécurité | Corrections lockfile mineures + migration zod v4 planifiée (P2-2) |
| SEC-08 absence de journal des actions sensibles (Module R) | **Partiel** | Migration `<BE>/supabase/migrations/0001_additive_extensions.sql:95-111` table `audit_logs` ; `<BE>/src/lib/audit.ts:12,44` actions + écriture best-effort ; `<BE>/src/routes/audit.ts:27-46,50-71` `GET/POST /api/v1/audit/events` ; test événement valide 201 `storage:"dev-memory"` | Instrumenter systématiquement chaque action critique (P1-5) ; persistance Supabase réelle (externe) |
| SEC-09 CORS sans validation stricte | **Reporté** | `<BE>/src/app.ts:49-52` inchangés ; `env.ts` pas de refine sur origines | Rejet de `*` en production, méthodes/en-têtes explicites (P1-6) |
| SEC-10 rate-limit global sans ciblage | **Partiel** | `<BE>/src/routes/chat.ts:102` `max:20/min` sur `/chat/stream` ; `<BE>/src/routes/tasks.ts:139` `max:10/min` sur `/tasks/generate` ; global 100/min conservé `<BE>/src/app.ts:55-58` | `keyGenerator` par `userId` (P1-7) |
| SEC-11 entêtes/CSP, iframe preview | **Partiel** | `<FE>/index.html:12-14` méta CSP additive, `nosniff`, referrer policy ; `<FE>/src/lib/security.ts:99` `isAbsoluteUrlSafe` pour liens sortants | CSP API minimale, durcissement preview, retrait `allow-same-origin` iframe (P1-8, P1-9) |
| SEC-12 clé d'idempotence globale (fuite inter-comptes) | **Reporté** | `<BE>/src/middleware/idempotency.ts` relecture/mise à jour filtrées sur `key` seul (`:63`, `:84`) ; pas d'unicité composite en migration | Unique `(user_id, key)` + filtre composite (P1-10, migration additive) |
| SEC-13 Zod incomplet (pièces jointes, query, `model`) | **Partiel** | `<BE>/src/lib/validate.ts:6-32` `uuidParamSchema` + `validateUuidParam` sur les paramètres de routes ; schémas corps existants conservés | Bornes `dataUrl`/nombre d'attachements, `model.max(64)`, query `project_id.uuid()` (P1-11) |
| SEC-14 secret JWT validé `min(1)` | **Reporté** | `<BE>/src/lib/env.ts:24` inchangé | Seuil `min(32)` avec message Zod clair (P1-12) |
| SEC-15 logs sans redaction ; corps d'erreur persistés | **Traité** | `<BE>/src/app.ts:18-31` redaction Pino (`authorization`, `apikey`, `token`, `password`, `secret`, `cookie` → `[redacted]`) ; `<BE>/src/routes/export.ts:15-23,88,148` redaction récursive des exports ; `<FE>/src/lib/security.ts:71` `redactSecrets` pour journaux/exports frontend | Brancher `redactSecrets` sur les futurs logs UI (P1-3) |
| SEC-16 bascules 2FA / chiffrement cosmétiques | **Reporté** | `<FE>/src/components/SettingsDialog.tsx:380,383` inchangés ; brique de hash fournie par R2-D | Badge honnête « non actif » ou câblage MFA/chiffrement réel (P2-3) |
| SEC-17 sessions fictives, sans révocation serveur | **Reporté** | Aucune table `auth_sessions` ; `store.tsx` inchangé | Table additive + endpoint de révocation (P2-4, dépend Supabase) |
| SEC-18 `WIPE_DATA` ne purge ni jeton ni clé | **Reporté** | `<FE>/src/lib/store.tsx` inchangé (hors périmètre) | `removeItem` des deux clés dans le reducer/effet (P1-13, R2-B) |
| SEC-19 crédits locaux non régulés | **Partiel** | `<BE>/src/routes/credits.ts:40-41` estimation `estimation:true, charged:false` (aucun débit) ; `<BE>/src/routes/budgets.ts:20-22` plafonds + seuils 80 %/95 % ; packs frontend étiquetés locaux | Masquer les achats locaux dès `creditsSynced` (R2-B, P1-14) |
| SEC-20 preview publique sans jeton/expiration/révocation | **Reporté** | `<BE>/src/routes/preview.ts` inchangé | Table `share_links` signée (Module G5) (P2-5) |
| SEC-21 défense RLS peu profonde | **Partiel** | Migration `0001:130-159` RLS activée + politiques `select_own_*` idempotentes pour les 7 nouvelles tables ; écriture `service_role` seule | Politiques `insert/update` additives + scan CI anti-secrets (P1-15) |
| SEC-22 bonus crédits sans garde d'abus | **Partiel** | Budgets et seuils (SEC-19) ; action `credits.reserve_failed` dans `lib/audit.ts:12-24` | Limite de débit/bonus répétés (dépend Supabase Auth réel) (P2-6) |
| SEC-23 `verification_token` en clair (domains) | **Reporté** | `schema.sql` inchangé | Chiffrement/hash au repos (P2-7) |
| SEC-24 `pyKernel` `new Function` navigateur | **Reporté** | `<FE>/src/lib/pyKernel.ts:110,209,156` inchangé | Web Worker + `terminate()`, badge démo (P2-8) |
| SEC-25 dépendances modérées (fastify, fast-uri, OTel, daytona SDK) | **Reporté** | Lockfile inchangé | Patchs mineurs ; évaluation SDK 2.x sur branche (P2-2) |
| SEC-26 `GET /api/v1/chat/providers` sans auth | **Reporté** | `<BE>/src/routes/chat.ts:379-385` sans hook | Placer sous `requireAuth` (P1-16) |
| SEC-27 auto-lock incomplèt (onglet/verrouillage jeton) | **Reporté** | `<FE>/src/App.tsx` inchangé | Écouteurs `visibilitychange`/`blur`, purge volatile (R2-B) |
| SEC-28 messages d'erreur / configuration prod non signalée | **Partiel** | `<BE>/src/lib/env.ts:128-142` : production exige les trois variables Supabase et interdit `DEV_STORAGE_MOCK=true` ; message explicatif en dev | Marqueur de configuration dégradée dans l'UI (P1-17) |
| SEC-29 provider `mock` non refusé en production | **Partiel** | `env.ts:133-135` interdit le repli mémoire en production ; `SANDBOX_PROVIDER=mock` n'est pas encore refusé explicitement | Refus explicite prod si `SANDBOX_PROVIDER=mock` (P1-18) |
| SEC-30 couverture tests sécurité | **Traité** | `<BE>/src/__tests__/round2/security-extra.test.ts` : **10 tests** (kill-switch défaut fermé, malformations JWT, mauvaise signature, expiration, 503 honnête sans appel sortant, idempotence sans clé, Zod 400 sur audit et chat, écriture audit repli honnête) ; R2-A : `security-bypass.test.ts`, `env-mock.test.ts`, `feature-routes.test.ts`, `migration-file.test.ts` | Maintenir la couverture lors des futures routes (P1-17) |

**Bilan : Traité 4 · Partiel 12 · Reporté 14 (total 30).** Aucun finding n'est classé « non pris en compte » : chaque reporté est affecté à une priorité section 5.

---

## 3. Nouveaux schémas et modules (vague 2, schéma additif non destructif)

### 3.1 Migration `0001_additive_extensions.sql` (R2-A, recoupée par R2-D)

- Emplacement : `<BE>/supabase/migrations/0001_additive_extensions.sql` ; `create table if not exists` uniquement, aucun `DROP`/`TRUNCATE`/`ALTER` destructif (vérifié par `migration-file.test.ts`).
- Tables créées additivement (RLS activée + politique `select_own_*` par bloc `DO` idempotent) :

| Table | Rôle sécurité | Ligne migration |
|---|---|---|
| `audit_logs` | Journal Module R : `actor_user_id`, `action`, `resource_type`, `resource_id`, `project_id`, `severity(info/warn/critical)`, `metadata jsonb`, `created_at` ; index `(actor_user_id, created_at desc)` et `(project_id, created_at desc)` | `:95-111` |
| `project_checkpoints` | Restaurations confirmées (action destructive tracée) | `:13-28` |
| `project_memory_entries` | Mémoire projet hypothèses/décisions | `:30-47` |
| `project_budgets` | Plafonds et seuils de dépense (SEC-19/22) | `:49-59` |
| `task_events` | Événements de file de tâches (503 honnête sans base) | `:61-74` |
| `notification_items` | Alertes utilisateur (module R notifications) | `:76-93` |
| `export_jobs` | Exports sans secrets (redaction `export.ts`) | `:112-127` |

- Écriture des tables réservée au `service_role` (lecture propriétaire via RLS) ; aucun secret en colonne ; `metadata` exclut par contrat toute valeur de jeton/clé (voir `redactSecrets`).

### 3.2 Modules backend nouveaux (R2-A, vérifiés)

| Module | Sécurité apportée | Réf |
|---|---|---|
| `lib/audit.ts` | Dictionnaire fermé `AUDIT_ACTIONS` (11 actions), écriture best-effort, repli mémoire marqué | `<BE>/src/lib/audit.ts:12-66` |
| `routes/audit.ts` | `GET/POST /api/v1/audit/events` sous `requireAuth` ; Zod strict ; 503 honnête si table indisponible | `<BE>/src/routes/audit.ts:24-71` |
| `lib/validate.ts` | Validation UUID additive des paramètres de chemin | `<BE>/src/lib/validate.ts:6-32` |
| `db/storage.ts` + `db/dev-memory-store.ts` | Bascule explicite `DEV_STORAGE_MOCK` ; métadonnées `storage_mode`/`supabase_configured` ; jamais de substitution silencieuse en production | `<BE>/src/lib/env.ts:125-142`, `<BE>/src/db/storage.ts:10-46` |
| `routes/export.ts` | Redaction récursive des clés (`api_key/secret/password/token/authorization/cookie`) | `<BE>/src/routes/export.ts:15-23,88,148` |
| `routes/budgets.ts` | Plafond mensuel borné `1..100_000`, seuils validés | `<BE>/src/routes/budgets.ts:20-22` |

### 3.3 Livrables R2-D (ce tour)

| Livrable | Rôle | Réf |
|---|---|---|
| `backend/src/__tests__/round2/security-extra.test.ts` | 10 tests sécurité honnêtes (aucun mock d'un comportement absent) | `<BE>/src/__tests__/round2/security-extra.test.ts:1-176` |
| `fontend/src/lib/security.ts` | `hashPinWithPbkdf2` (PBKDF2-SHA-256, 150 000 itérations, 256 bits), `randomSalt`, `nonceToken`, `redactSecrets` (sk-…, JWT, Bearer, mots-clés sensibles), `isAbsoluteUrlSafe` (bloque `javascript:`/`data:`/`vbscript:`/`file:` sur les liens sortants) | `<FE>/src/lib/security.ts:21-115` |
| `fontend/index.html` | Méta CSP additive, `X-Content-Type-Options: nosniff`, `referrer strict-origin-when-cross-origin` | `<FE>/index.html:12-14` |

---

## 4. Recette de vérification par finding (commandes)

| Regroupement | Commande / manipulation | Résultat attendu | Findings couverts |
|---|---|---|---|
| Tests globaux backend | `cd <BE> && npm test` | `# pass 68, # fail 0` | SEC-01,02,05,06,08,15,30 |
| Typecheck backend | `cd <BE> && npm run typecheck` | sortie vide, code 0 | tous les findings backend |
| Bypass fermé par défaut | `npm test` (cas « X-Dev-Mode ignoré » + « bypass refusé sans flag ») | 401 sans `DEV_BYPASS_ENABLED=true` | SEC-01 |
| JWT strict | Tests malformé / mauvaise signature / expiré / `alg:none` | 401 `invalid_token` | SEC-02 |
| Observation honnête | `GET /health/models`, `GET /health/providers` (inject ou smoke 8090) | 503 `dependency_unavailable`, corps sans catalogue ni appel sortant | SEC-05, SEC-26 (partiel) |
| Idempotence chat | Test sans en-tête → passe ; double envoi avec `Idempotency-Key` (base réelle) → seconde réponse mise en cache | Pas de double réservation en production | SEC-06, SEC-12 (partiel) |
| Journal audit | `POST /api/v1/audit/events` token valide + corps invalide → 400 ; corps valide → 201 `storage:"dev-memory"` | Événement tracé, repli honnête | SEC-08, SEC-13 |
| Redaction | Revue `app.ts` redaction paths + `export.ts` `redactSecrets` ; `redactSecrets("clé sk-AAA…")` dans la console du navigateur | Aucune clé brute dans les journaux/exports | SEC-15 |
| Lint utilitaire | `cd <FE> && npx eslint src/lib/security.ts` | 0 erreur | SEC-03, SEC-15, SEC-11 |
| CSP statique | Ouvrir `index.html` ; vérifier les méta lignes 12-14 ; `View Source` | CSP présente, `object-src 'none'`, `frame-src` restreint | SEC-11 |
| Non-régression | `git diff --diff-filter=D --name-only 6ffff7d HEAD -- backend/src fontend/src` | sortie vide | Tous (additivité) |
| Secrets | `git grep -nE 'sk-[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ|sb_(secret|anon)_[A-Za-z0-9_-]{12,}' -- backend/src fontend/src` | aucune correspondance de valeur réelle | SEC-04,07,14,15,21 |

Recette manuelle serveur (hors tests inject) : la matrice 19 sondes est consignée dans `reports/logs/round2-backend-smoke-probes.log` (réponses 200/201/401/402/409/422/503 attendues, aucune réponse factice).

---

## 5. Backlog de sécurité priorisé (Ronde suivantes, additif)

### 5.1 P1 — durcissement à chaud, sans migration majeure

| # | Finding | Action additive détaillée | Dépendance |
|---|---|---|---|
| P1-1 | SEC-01 | Restreindre le bypass à origine locale (`referer`/hôte `localhost`) en plus du flag ; journaliser tout bypass utilisé | Aucune |
| P1-2 | SEC-02 | `jwtVerify({ issuer: env.SUPABASE_URL, audience: "authenticated" })` ; rejeter `email_verified === false` ; exiger `token_use === "access"` | Documentation Supabase |
| P1-3 | SEC-03 / SEC-15 | Câbler `hashPinWithPbkdf2` dans `store.tsx` (hash + sel, jamais de PIN en clair) ; compteur d'échecs avec temporisation ; brancher `redactSecrets` sur les logs UI | Coordination R2-B |
| P1-4 | SEC-05 | Derrière `requireAuth` dès qu'au moins un provider est actif pour `/health/models` et `/health/providers` ; `/health` minimal public conservé | Aucune |
| P1-5 | SEC-08 | Appeler `recordAuditEvent` sur : rejet 401 répété, `credits.reserve_failed`, `task.cancel`, `project.delete`, `checkpoint.restore`, `budget.updated` | Aucune (base réelle pour persistance) |
| P1-6 | SEC-09 | Refuser `ALLOWED_ORIGINS=*` en production ; `methods` et `allowedHeaders` explicites (ajouter `Idempotency-Key`) | Aucune |
| P1-7 | SEC-10 | `keyGenerator` dérivant de `userId` quand disponible, sinon IP ; limites reprises sur les routes sensibles | Aucune |
| P1-8 | SEC-11 | CSP API `default-src 'none'` ; `object-src 'none'` et `frame-src` sur la preview ; `X-Frame-Options` désactivé seulement sur la route preview | Aucune |
| P1-9 | SEC-11 | Iframe preview : retirer `allow-same-origin` (ou servir la preview sur sous-domaine dédié) | Choix d'hébergement |
| P1-10 | SEC-12 | Migration additive `unique (user_id, key)` sur `idempotency_keys` ; filtres `eq("user_id", userId)` dans `checkIdempotency/recordIdempotencyResult` | Migration Supabase |
| P1-11 | SEC-13 | Bornes Zod : taille max `dataUrl`, nombre max d'attachements, `model.max(64)`, query `project_id` en uuid | Aucune |
| P1-12 | SEC-14 | `SUPABASE_JWT_SECRET: z.string().min(32)` avec message clair ; contrôle au démarrage | Aucune |
| P1-13 | SEC-18 | `WIPE_DATA` : `localStorage.removeItem("colabai_auth_token")` et réinitialisation de la clé d'état ; confirmation journalée | Coordination R2-B |
| P1-14 | SEC-19 | Quand `creditsSynced`, désactiver les packs locaux ; étiquette « solde local hors connexion » | Coordination R2-B |
| P1-15 | SEC-21 | Politiques `insert/update` additives avec `with check (auth.uid() = user_id)` ; étape CI : `gitleaks`/scan sur `dist` et le dépôt | Pipeline CI |
| P1-16 | SEC-26 | Placer `GET /chat/providers` sous `requireAuth` (réponse vide pour anonymes si garde douce) | Aucune |
| P1-17 | SEC-28 / SEC-30 | Bannière UI « configuration de développement / dépendance manquante » ; extensions des tests d'intégration par route nouvelle | Coordination R2-B |
| P1-18 | SEC-29 | `env.ts` : production avec `SANDBOX_PROVIDER=mock` → `process.exit(1)` explicite | Aucune |

### 5.2 P2 — évolutions structurantes (migrations, dépendances majeures, services externes)

| # | Finding | Action | Dépendance externe |
|---|---|---|---|
| P2-1 | SEC-04 | Passage du jeton en cookie `httpOnly` posé par le backend, ou stockage éphémère avec expiration côté client ; endpoint de déconnexion qui appelle la révocation Supabase | Supabase Auth réel |
| P2-2 | SEC-07 / SEC-25 | `zod` v4 côté backend derrière couche de compatibilité ; correctifs lockfile `follow-redirects`, `lodash`, `fast-uri`, `fastify` ; évaluation `@daytona/sdk@2.x` sur branche isolée (breaking) | Recette de non-régression |
| P2-3 | SEC-16 | Soit MFA réelle Supabase, soit badge explicite « double vérification non active » ; chiffrement de l'historique au repos via WebCrypto (clé dérivée du PIN, bricks déjà prêts dans `security.ts`) | Supabase MFA |
| P2-4 | SEC-17 | Table additive `auth_sessions` (device, IP, `last_seen_at`, `expires_at`, `revoked_at`), endpoint `POST /sessions/:id/revoke`, UI branchée sur les vraies sessions | Supabase réel |
| P2-5 | SEC-20 | Table `share_links` (token hashé, `expires_at`, `revoked_at`) ; route preview tolérant propriétaire authentifié ou lien valide ; bouton Révoquer (Module G5) | Migration Supabase |
| P2-6 | SEC-22 | Bornes de bonus à l'inscription, détection de répétition, alerte `audit_logs` sur débit inhabituel | Supabase Auth réel |
| P2-7 | SEC-23 | Chiffrement/hash de `domains.verification_token` au repos | Migration Supabase |
| P2-8 | SEC-24 | Exécution du noyau démo dans un Web Worker avec `terminate()` ; badge « démonstration locale » ; bascule vers la sandbox backend | Sandbox backend branché |
| P2-9 | SEC-13 | Bornes serveur des messages (nombre, taille cumulée) et validation fine des formats `dataUrl` | Aucune |

**Dépendances externes bloquant plusieurs P2** (documentées, non simulées) : projet Supabase réel (persistance RLS/sessions/audit), clés fournisseur IA (tests catalogues facturants), clé Daytona (sandbox réelle), appareil Android (TEST 10).

---

## 6. Politique CSP du document statique (`index.html`) — règle d'ajustement production (D4)

La méta ajoutée (`<FE>/index.html:12`) est volontairement compatible Vite développement (`ws:`, `http:`, `https:`, `data:`, `blob:`, `'unsafe-inline'` styles, `'unsafe-eval'` requis par l'outillage de rafraîchissement Vite). Recette d'évolution en production :

1. `connect-src` : remplacer `http: https: ws: wss:` par les origines exactes : `'self' https://<api-produit>` (et `wss://<api-produit>` si des SSE sécurisés sont utilisés). Si `VITE_API_URL` change, adapter cette directive en même temps que la variable.
2. `script-src` : retirer `'unsafe-eval'` en production ; supprimer `'unsafe-inline'` après vérification qu'aucun script inline n'est servi (Vite produit des modules externes signés de hash de build).
3. `style-src` : `'unsafe-inline'` est généralement requis par Tailwind/Radix ; ne retirer qu'avec un système de nonces (`nonceToken()` fourni dans `security.ts:28`).
4. `frame-src 'self' http: https:` : en production, restreindre à l'origine de la preview si celle-ci reste intégrée en iframe ; sinon `frame-src 'none'`.
5. Conserver en toutes environnements : `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `X-Content-Type-Options: nosniff`.
6. Vérification : `curl -I` du document servi + rapport CSP (`Content-Security-Policy-Report-Only` en phase de bascule avant `enforce`).

---

## 7. Annexe — commandes et constats bruts

```bash
# Backend (depuis <BE>)
npm test            # 68 pass / 0 fail
npm run typecheck   # 0 erreur

# Frontend (depuis <FE>)
npx eslint src/lib/security.ts   # 0 erreur / 0 avertissement
npx tsc -b                        # aucune erreur sur les fichiers R2-D

# Sécurité (depuis <WORK>)
git diff --diff-filter=D --name-only 6ffff7d HEAD -- backend/src fontend/src   # vide
git grep -nE 'sk-[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ|sb_(secret|anon)_[A-Za-z0-9_-]{12,}' -- backend/src fontend/src
# → aucune valeur réelle (valeurs factices des tests exclues de l'interprétation)
```

- Journaux de référence : `reports/logs/round2-backend-test-final.log`, `round2-backend-typecheck-final.log`, `round2-backend-smoke-probes.log`, `round2-backend-gates-summary.md`, `round2-frontend-gates.md`.
- Aucun secret committé : seuls `backend/.env.example` et `fontend/.env.example` sont suivis ; aucun fichier `.env` réel dans l'arbre.
- Additivité : 0 suppression de source ; les 30 findings restent traçables entre `reports/06-security-audit.md` et le présent tableau.
