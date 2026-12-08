# ColabAI — Backend

Backend de la plateforme ColabAI : un utilisateur décrit une application en
langage naturel, le backend orchestre sa création (analyse → architecture →
génération de code → tests en sandbox → corrections → version → preview).

Stack : **Node.js 20+ · TypeScript strict · Fastify 5 · Supabase (Postgres +
Auth) · Daytona (sandboxes d'exécution) · Gemini via proxy / tout endpoint
OpenAI-compatible**.

```
                    FRONTEND (hors périmètre ici)
                       │  JWT Supabase (Bearer)
                       ▼
                 ColabAI API (Fastify)
        ┌──────────────┼──────────────┬─────────────┐
        ▼              ▼              ▼             ▼
      Auth         Projects       Credits        Preview (publique)
                       │
                       ▼
              Orchestrateur (chaîne de génération)
                       │
                AgentRegistry ── 5 agents config-driven
                       │
              Provider IA (Gemini proxy / OpenAI-compatible)
                       │
                       ▼
                SandboxManager ── persistance + réutilisation + restauration
                       │
              SandboxProvider ── MockSandboxProvider | DaytonaSandboxProvider
                       │
                       ▼
              Worker (queue Postgres : claim/heartbeat/retry)
```

## Démarrage

```bash
npm install
cp .env.example .env        # puis remplir les valeurs réelles
# appliquer supabase/schema.sql dans le SQL Editor du projet Supabase
npm run build
npm start                   # API Fastify
npm run worker:start        # dans un second process — exécute les tâches
```

En développement : `npm run dev` + `npm run worker` (tsx watch).

## Configuration (.env)

| Variable | Rôle |
|---|---|
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Persistance (clé legacy `service_role` ou nouvelle `sb_secret_...`, transmise directement à `createClient`, jamais au frontend) |
| `SUPABASE_JWT_SECRET` | Vérification des JWT HS256. Les tokens **ES256** sont aussi supportés via le JWKS public du projet (`/auth/v1/.well-known/jwks.json`) — l'algorithme est lu dans le header du token, jamais supposé |
| `SANDBOX_PROVIDER` | `mock` (dev/tests, rien de réel) ou `daytona` (exécution réelle) |
| `DAYTONA_API_KEY` / `DAYTONA_API_URL` / `DAYTONA_TARGET` | Requis si `SANDBOX_PROVIDER=daytona`. URL par défaut `https://app.daytona.io/api` |
| `DAYTONA_LANGUAGE` / `DAYTONA_AUTO_STOP_INTERVAL_MIN` / `DAYTONA_CREATE_TIMEOUT_SEC` | Réglages sandbox Daytona |
| `GEMINI_PROVIDER_ENABLED` / `GEMINI_PROXY_BASE_URL` | IA principale via proxy (aucune clé côté backend, elle reste côté proxy) |
| `GENERIC_PROVIDER_ENABLED` + `GENERIC_PROVIDER_BASE_URL` / `GENERIC_PROVIDER_API_KEY` | Alternative : tout endpoint `/v1/chat/completions` |
| `ALLOWED_ORIGINS` | CORS + `frame-ancestors` de la preview |

## Architecture

### Pipeline de génération

`POST /api/v1/tasks/generate` crée une **chaîne** (une seule active par
projet, garantie par un index unique partiel en base) :

```
prompt → ARCHITECT_AGENT (plan, IA) → DEVELOPER_AGENT (code, IA)
       → testing (build/tests RÉELS dans la sandbox)
       ├── échec → DEVELOPER_AGENT (correction, reçoit le diagnostic)
       │         → testing … (max 5 corrections, puis projet 'failed')
       └── succès → projet 'ready' → preview
```

Les fichiers générés sont persistés dans `project_versions` / `project_files`
(**source de vérité**) et servis par la preview. Chaque génération produit une
nouvelle version — l'historique n'est jamais écrasé.

### Agents

Un agent = une **configuration** dans `src/core/agent-registry.ts`
(AgentDefinition : rôle, system prompt, provider, modèle, permissions, outils).
Un seul exécuteur générique (`core/generic-agent-executor.ts`) fait tourner
n'importe quelle définition : ajouter un agent = une entrée de registre. Les
sorties modèle sont du JSON validé (`{summary, files[]}`), les chemins sont
filtrés par un validateur anti path-traversal, et un agent sans permission
`read_write` ne peut pas écrire de fichier.

L'ancien chemin (`src/agents/*`, rôles câblés en dur) reste actif pour les
tâches sans `agent_id` — l'agent `testing` l'utilise volontairement : la
vérification exécute de vraies commandes (exit codes mesurés), ce qu'un appel
modèle ne peut pas faire à sa place.

### Sandbox (Daytona)

- Abstraction `SandboxProvider` (`src/sandbox/provider.ts`) — Daytona est une
  implémentation, le mock une autre, interchangeables via `SANDBOX_PROVIDER`.
- `DaytonaSandboxProvider` est écrit contre les **types réellement installés**
  de `@daytona/sdk@0.211.2` (jamais `@daytonaio/sdk`).
- **`SandboxManager`** (`src/sandbox/manager.ts`) : persistance de
  `projects.sandbox_id`, **réutilisation** d'une sandbox entre les tâches d'un
  projet, redémarrage si stoppée (auto-stop), **recréation + restauration**
  depuis `project_files` si expirée/détruite, et arbitrage des courses par
  UPDATE conditionnel atomique en base (compatible multi-instances — aucun
  verrou mémoire). En fin de tâche la sandbox est **relâchée** (stop), pas
  détruite ; elle n'est détruite qu'à la suppression du projet ou au
  remplacement d'une sandbox en erreur.

### Tâches / worker

Queue Postgres atomique (`claim_next_task` en `FOR UPDATE SKIP LOCKED`),
heartbeat toutes les 60 s (lock 10 min), retry contrôlé (`max_attempts`),
settlement des crédits **transactionnel** (`complete_task` / `fail_task` en
SQL), timeout global 20 min par tâche. Les opérations longues ne bloquent
jamais une requête HTTP : l'API renvoie `task_id`, le frontend poll
`GET /api/v1/tasks/:id`.

### Crédits

Autorité serveur uniquement : barème dans `orchestrator/cost.ts`, réservation
atomique (`reserve_credits`), débit au succès (`commit_credits`), libération
à l'échec définitif ou à l'annulation (`release_credits`), historique dans
`credit_transactions`. Aucun endpoint de débit direct. Le frontend n'envoie
jamais de solde.

### Idempotence & concurrence

- Header `Idempotency-Key` sur `POST /tasks` et `POST /tasks/generate` :
  un double envoi renvoie la réponse déjà produite (table `idempotency_keys`).
- Une seule chaîne de génération active par projet (index unique partiel
  `idx_one_active_generation_chain` → `409 generation_already_running`).
- Une seule sandbox persistée par projet (UPDATE conditionnel).
- Claim de tâche atomique multi-workers (`SKIP LOCKED`).

## API (`/api/v1`)

Authentification : `Authorization: Bearer <access_token Supabase Auth>` sur
toutes les routes `/api/v1/*`. Le `user_id` vient **uniquement** du JWT
vérifié (HS256 via secret, ES256/RS256/EdDSA via JWKS).

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/health` | Health check (public) |
| GET/POST | `/projects` | Liste / création |
| GET/PATCH/DELETE | `/projects/:id` | Lecture / renommage / suppression (+ destruction sandbox) |
| GET | `/projects/:id/versions` | Historique des versions |
| GET | `/projects/:id/files?version_id=` | Fichiers d'une version (défaut : courante) |
| POST | `/tasks` | Tâche unitaire (idempotent) |
| POST | `/tasks/generate` | Chaîne de génération complète (idempotent) |
| GET | `/tasks/:id` · `/tasks?project_id=` | Suivi / liste |
| POST | `/tasks/:id/cancel` | Annulation d'une tâche `pending` (crédits libérés) |
| GET | `/credits` · `/credits/transactions` | Solde / historique |
| GET | `/preview/:projectId[/*]` | **Publique** — sert la version courante (CSP, nosniff, frame-ancestors) |

Codes d'erreur fréquents : `401 missing_authorization/invalid_token` ·
`402 insufficient_credits` · `404 project_not_found/not_found` ·
`409 duplicate_request/generation_already_running/task_not_cancellable`.

## Sécurité

- Service role jamais exposé ; chaque requête filtre par `user_id` du JWT.
- Chemins de fichiers validés (anti path-traversal) à l'écriture sandbox, à
  la persistance et à la preview.
- Aucune commande arbitraire du frontend vers la sandbox : seules les
  commandes du pipeline interne sont exécutées.
- Rate limit global (100 req/min), CORS restreint, helmet, erreurs sans
  internals en production, logs sans secrets.
- Le contenu de la preview est généré par IA = non fiable : CSP dédiée,
  `frame-ancestors` limité aux origines du frontend, pas de cookies sur ce
  domaine (auth par header). Pour aller plus loin : servir la preview depuis
  un domaine séparé.

## Tests

```bash
npm test          # 28 tests : provider Gemini (13), sandbox mock (5),
                  # validateur de chemins (5), app HTTP/auth (5)
npm run typecheck # tsc --noEmit — zéro erreur
npm run build     # build production vérifié
```

**Réellement exécutés et vérifiables hors ligne** : compilation, tests
ci-dessus (node:test + fetch mocké), démarrage serveur depuis `dist/`,
health/401/404 réels via HTTP, démarrage worker + arrêt propre.

**Exécutés avec accès réseau** : `GeminiProvider.healthCheck()` et
`complete()` contre le proxy réel (cold start ~23 s puis réponse correcte).

**Non exécutés** (credentials manquants dans l'environnement de développement,
à lancer avant mise en production) :
- tests d'intégration **Daytona** réels — nécessitent `DAYTONA_API_KEY`
  (création, réutilisation, restauration, expiration) ;
- flux de bout en bout sur une **vraie base Supabase** — suivre `TESTING.md`
  (schema.sql + un utilisateur de test + un provider actif).

## Limites connues

- Le timeout de 20 min par tâche n'annule pas le travail en arrière-plan
  (`Promise.race` Node) — la sandbox Daytona impose ses propres timeouts
  process pour l'exécution réelle.
- `GeminiProvider` ne mesure ni TTFT ni tokens : le proxy ne les fournit pas —
  ces champs restent honnêtement à 0/undefined.
- Une tâche `running` ne peut pas être annulée (seules les `pending` le
  peuvent) — la vraie annulation nécessite une cancellation active côté
  sandbox.
- Le proxy Gemini fixe le modèle côté serveur ; `modelId: "auto"` dans le
  registre l reflète (tout autre id est ignoré avec un avertissement).

---

## Additifs Round 2 — modes, variables et routes nouvelles (vague backend)

> Section **additive** : elle ne remplace pas les sections précédentes. Toutes
> les routes et le contrat SSE historiques sont conservés à l'identique.

### Modes de démarrage tolérants

| Mode | Variables | Comportement |
|---|---|---|
| Production réelle | `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` + `SUPABASE_JWT_SECRET` présentes, `NODE_ENV=production` | `storage_mode=supabase` ; `DEV_STORAGE_MOCK` est **refusé** au boot (`process.exit(1)`) : jamais de repli silencieux en production. |
| Développement avec base | Variables Supabase renseignées | `storage_mode=supabase` ; les écritures additives utilisent la base. |
| Repli local explicite | `DEV_STORAGE_MOCK=true` (hors production) | `storage_mode=dev-memory` : anneau volatil 500 lignes/table, lignes marquées `_storage:"dev-memory"`, jamais présentées comme persistées. |

Démarrage de contrôle sur le port de fumée :

```bash
PORT=8090 DEV_STORAGE_MOCK=true SANDBOX_PROVIDER=mock \
GENERIC_PROVIDER_ENABLED=false GEMINI_PROVIDER_ENABLED=false \
DEV_BYPASS_ENABLED=false npm run dev
curl -s http://127.0.0.1:8090/health
# {"status":"ok","storage_mode":"dev-memory", ...}
```

### Variables ajoutées

| Variable | Défaut | Rôle |
|---|---|---|
| `DEV_STORAGE_MOCK` | `false` | Active le repli mémoire de développement si hors production. |
| `DEV_BYPASS_ENABLED` | `false` | Kill-switch du bypass `X-Dev-Mode` sur `/chat/stream` ; à activer explicitement pour le développement local. Sans ce flag, l'en-tête est ignoré et la requête reste `401`. |

### Routes additives (`/api/v1`, authentifiées)

| Méthode | Route | Comportement en repli `dev-memory` / sans base |
|---|---|---|
| GET/POST | `/projects/:projectId/memory`, PATCH/DELETE `/memory/:entryId` | CRUD entrées mémoire (`confirmed\|hypothesis\|obsolete\|to_validate`) ; repli anneau. |
| GET/POST | `/projects/:projectId/checkpoints`, POST `/:id/restore?confirm=true`, GET `/:id/diff` | Restauration sans `confirm=true` → `422 confirmation_required` ; repli anneau. |
| POST | `/credits/estimate` | Estimation `{estimate, unit_cost, count, estimation:true, charged:false}` — aucun débit. |
| GET/PUT | `/budgets/:projectId` | Plafond mensuel (défaut 500) et seuils 80 % / 95 % ; repli anneau. |
| GET/POST | `/notifications`, PATCH `/:id/read`, PATCH `/read-all` | Boîte de réception ; repli anneau. |
| GET | `/search?q=` | Recherche légère projets + mémoire ; motif PostgREST neutralisé. |
| POST/GET | `/exports/projects/:projectId`, `/exports/jobs/:jobId`, `…/download` | Métadonnées sans secrets (clés sensibles redactées) ; repli anneau. |
| GET | `/tasks/center` | Agrégat de file ; repli = compteurs zéro explicites. |
| GET | `/tasks/:id/events` | Cycle de vie ; sans base → `503 dependency_unavailable`. |
| POST/GET | `/audit/events` | Journal additif (`audit_logs`) ; repli anneau volatil. |
| GET | `/health/models` · `/health/providers` | Observation sans appel sortant facturant ; sans provider actif → `503 dependency_unavailable`. |

Migration additive : `supabase/migrations/0001_additive_extensions.sql`
(7 tables, RLS alignée sur `schema.sql`, **aucun DROP ni ALTER destructif** ;
`supabase/schema.sql` d'origine intact).

### Sécurité ajoutée

- JWT strict : 3 segments, `typ: JWT` s'il est présent, `algorithms: ["HS256"]`
  ou algorithme JWKS connu, `clockTolerance: 5s` ; `alg: none` rejeté.
- Idempotence additive sur `POST /chat/stream` (`Idempotency-Key`) sans
  altérer le flux SSE `agent_state/meta/token/done/error`.
- Rate-limit ciblé : `/chat/stream` (20/min), `/tasks/generate` (10/min) ;
  le rate-limit global 100/min reste inchangé.
- Redaction Pino des champs `authorization`, `apiKey`, `token`, `password`,
  `secret`, `cookie` (valeur `[redacted]`).

### Tests (mise à jour additive)

`npm test` exécute désormais **58 tests** : 40 historiques (Gemini 13,
résilience 12, chemins 5, sandbox mock 5, app/auth 5) + 18 additifs dans
`src/__tests__/round2/` (env repli, sécurité/bypass, routes additives, migration
non destructive). Les commandes `npm run typecheck` et `npm run build`
restent à zéro erreur. Les chiffres anciens indiqués plus haut (« 28 tests »)
reflètent un état antérieur ; le décompte courant est celui-ci.

### Blocages externes assumés (restant en Round 2)

- **Supabase réel absent** : les routes additives répondent en repli mémoire
  tant que `DEV_STORAGE_MOCK=true` ; en mode base indisponible, elles
  renvoient `503 {error:"dependency_unavailable", detail:...}`.
- **Clés IA absentes** : aucun appel sortant modèle dans les routes
  d'observation ; les providers restent désactivés par défaut.
- **Daytona absent** : `SANDBOX_PROVIDER=mock` pour le développement ; le
  provider réel n'est exercé qu'avec une clé valide hors de cet environnement.
