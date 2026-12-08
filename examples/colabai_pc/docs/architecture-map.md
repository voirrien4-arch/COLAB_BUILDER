# Architecture map — Colab IA (ronde 1, audit additif)

Document textuel du système réellement présent dans `working/` (backend + `fontend`). Toute flèche est appuyée par `fichier:ligne`. Aucune modification de code : ce document décrit l'existant pour servir de contrat aux vagues V0→V4.

## 1. Vue d'ensemble ASCII

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ NAVIGATEUR — fontend/ (React 19 + Vite 7, Tailwind 3.4, shadcn/Radix)          │
│                                                                                 │
│  main.tsx:3,9  <BrowserRouter> (monté, mais AUCUN <Routes> — coquille mono-page)│
│     └── App.tsx (shell unique App.tsx:345)                                       │
│          ├── Sidebar.tsx          conversations locales + épinglage local        │
│          ├── ChatArea.tsx / MessageItem.tsx / Markdown.tsx                       │
│          ├── Composer.tsx         texte + pièces jointes locales (Composer.tsx:108)│
│          ├── RightPanel.tsx       onglets agents | sandbox | preview (RightPanel.tsx:11)│
│          ├── PreviewPanel.tsx     iframe GET /preview/:id (PreviewPanel.tsx:66,192)│
│          ├── SettingsDialog.tsx  onglets général/modèle/crédits/sécurité/profil (SettingsDialog.tsx:25)│
│          ├── LockScreen.tsx       PIN local (LockScreen.tsx:7)                   │
│          ├── VoiceCallOverlay.tsx Web Speech API (speech.ts:24,28,38)           │
│          ├── DrawingCanvas.tsx    dessin → pièce jointe PNG (Composer.tsx:122)   │
│          ├── ToolBlocks.tsx      cartes search/code/quiz/agents/projet (UI seule)│
│                                                                                 │
│  hooks/useChat.ts ── lib/aiEngine.ts (ColabEngine) ── lib/api.ts (5 fonctions)   │
│  lib/store.tsx    état global + localStorage 'colabai_state_v1' (store.tsx:133,167)│
└──────────────────────────────────┬────────────────────────────────────────────┘
                                   │ fetch (HTTP/SSE) ; base http://localhost:8080 (api.ts:4)
                                   │ en-tête Authorization: Bearer <token> si présent (api.ts:7)
                                   │ sinon repli X-Dev-Mode: true (api.ts:16)
┌──────────────────────────────────┴────────────────────────────────────────────┐
│ BACKEND — backend/ (Fastify 5 + TypeScript strict, tsx)                           │
│                                                                                 │
│  server.ts:7 buildApp() → app.listen(env.PORT, 0.0.0.0) (server.ts:8-11)        │
│  app.ts                                                                          │
│   ├── helmet        app.ts:19                                                    │
│   ├── cors         app.ts:31  (ALLOWED_ORIGINS, env.ts)                        │
│   ├── rate-limit    app.ts:38                                                    │
│   ├── registerRoutes app.ts:43 → routes/index.ts:14-26                          │
│   └── setErrorHandler app.ts:45                                                 │
│                                                                                 │
│  routes/index.ts                                                                 │
│   ├── healthRoutes      GET /health, /health/providers, /health/models (health.ts:19,23,53)│
│   ├── previewRoutes     GET /preview/:projectId, /preview/:projectId/* (preview.ts:115,120)│
│   └── /api/v1                                                                    │
│        ├── projectsRoutes  GET/POST/PATCH/DELETE + versions + files (projects.ts:20,38,61,91,123,148,184)│
│        ├── creditsRoutes   GET /, GET /transactions (credits.ts:16,42)          │
│        ├── tasksRoutes     POST /, POST /generate, GET /:id, POST /:id/cancel, GET / (tasks.ts:37,134,190,218,260)│
│        ├── chatRoutes      POST /stream, GET /providers (chat.ts:93,347)       │
│        └── promptsRoutes   GET /:id (prompts.ts:13)                              │
│                                                                                 │
│  middleware/auth.ts     requireAuth auth.ts:48 (JWT HS256/ES256 + repli dev) ; getUserId auth.ts:87│
│  middleware/idempotency.ts checkIdempotency idempotency.ts:22 ; recordIdempotencyResult idempotency.ts:79│
│  lib/env.ts             validation Zod env.ts:25-27,37,53,78 ; process.exit(1) env.ts:105│
│  lib/credits.ts        réservation commune ; orchestrator/cost.ts estimateTaskCost cost.ts:17│
│  orchestrator/chain.ts  MAX_CORRECTION_ATTEMPTS=5 chain.ts:19 ; GENERATION_CHAIN chain.ts:31│
│  core/providers/        registry.ts:15 buildProviders ; provider.ts ; resilient.ts failover ;│
│                         gemini.ts ; openai-compatible.ts ; measuring-provider.ts:155 provider_calls│
│  core/generic-agent-executor.ts contrat JSON structuré ; core/agent-registry.ts   │
│  agents/               architect.ts, developer.ts, research.ts, testing.ts, apk-builder.ts (squelettes TODO)│
└───────────────┬───────────────────────────────────────────────┬────────────────┘
                │ supabaseAdmin (service_role, serveur uniquement)│  process séparé : npm run worker
                │ db/supabase.ts:16                                 │  jobs/worker.ts:14 claim_next_task
┌───────────────┴───────────────────────────────────────────────────┴────────────────┐
│ SUPABASE Postgres (supabase/schema.sql, 15 tables + 9 RPC + RLS auth.uid())       │
│  projects:10  project_versions:31  project_files:47  domains:63 (orpheline)       │
│  agent_tasks:74  agent_messages:106  credits:117  credit_transactions:132         │
│  subscriptions:154 (orpheline)  usage_logs:166 (orpheline)  apk_builds:179 (orpheline)│
│  provider_calls:192  prompt_files:208  idempotency_keys:228                       │
│  RPC: claim_next_task:246  heartbeat_task:297  reserve_credits:313                │
│       commit_credits:353  release_credits:381  complete_task:417  fail_task:445  │
│       cleanup_old_prompt_files:486  cleanup_expired_idempotency_keys:504         │
└────────────────────────────────────────────────────────────────────────────────────┘
                │ sandbox abstrait (sandbox/provider.ts)
                ├── mock-provider.ts:49  exitCode 0 factice (défaut env.ts:37)
                ├── daytona-provider.ts  réel si DAYTONA_API_KEY (env.ts:100-104)
                └── index.ts:28         e2b explicitement non branché
```

## 2. Couches et responsabilités

| Couche | Responsabilité actuelle | Preuve |
|---|---|---|
| Présentation React | Rendu du chat, panneaux, paramètres, verrouillage PIN, voix locale | `App.tsx`, `components/*`, `hooks/useChat.ts` |
| État client | Store React + persistance `localStorage` ; pas de synchronisation bidirectionnelle | `store.tsx:133,137,167` |
| Couche API client | 5 fonctions : `streamChat`, `checkHealth`, `listProviders` (jamais appelée), `getCredits`, `listProjects` | `api.ts:53,150,164,189,214` |
| HTTP / SSE Fastify | 22 gestionnaires ; CSP/helmet/rate-limit ; erreurs formatées | `app.ts:19,31,38,45` ; `routes/index.ts:14-26` |
| Sécurité applicative | JWT vérifié côté serveur ; `user_id` filtré ; clé service_role hors navigateur | `auth.ts:48,87` ; RLS `schema.sql:24+` |
| Métier / orchestration | Chaîne architect→developer→testing ; barème de coût par rôle | `chain.ts:19,31` ; `cost.ts:9,17` |
| File de tâches | Poll `claim_next_task`, heartbeat, tentative max, exécuteur 20 min | `worker.ts:14,36-49` ; `task-executor.ts:28,181,222` |
| Sandbox | Provider abstrait ; mock par défaut ; Daytona réel ; e2b absent | `sandbox/provider.ts`, `mock-provider.ts:49`, `daytona-provider.ts`, `index.ts:28-30` |
| Persistance | Supabase Postgres via `supabaseAdmin` ; aucun client Supabase dans le navigateur | `db/supabase.ts:16` ; `api.ts` n'utilise que `fetch` |
| Observabilité légère | `/health*` ; `provider_calls` ; log Pino | `health.ts:19,23,53` ; `measuring-provider.ts:155` |

## 3. Flux critiques décrits séquentiellement

### F1 — Démarrage du serveur (et du worker)

```
.env absent ──► lib/env.ts safeParse(process.env)
                 ├── invalide (SUPABASE_URL/KEY/JWT manquants) ─► console.error + process.exit(1) (env.ts:105)
                 └── valide ─► export const env (env.ts)
server.ts:7 main()
  └─ buildApp() (app.ts)
       ├── register helmet (app.ts:19), cors (app.ts:31), rateLimit (app.ts:38)
       ├── registerRoutes(app) (app.ts:43 → routes/index.ts:14)
       └── app.listen({ port: env.PORT, host: "0.0.0.0" }) (server.ts:8-11)

Worker = second process : npm run worker (worker.ts:36)
  └─ boucle : claim_next_task() (worker.ts:14) ─► task-executor ─► heartbeat_task ─► complete/fail_task
```

**État constaté :** sans `.env` réel, le serveur ne démarre pas ; les tests contournent par des variables factices (`__tests__/app.test.ts:1-25`). Le worker n'a pas été exécuté pendant l'audit (aucun `.env`, process séparé).

### F2 — Authentification SANS clé réelle (mode actuel)

```
api.ts:7   token = localStorage.getItem('colabai_auth_token')   // JAMAIS écrit en code (grep vérifié)
api.ts:13-17
  ├─ token présent ──► headers['Authorization'] = `Bearer ${token}`
  └─ absent        ──► headers['X-Dev-Mode'] = 'true'
auth.ts:48 requireAuth
  ├─ header Authorization Bearer ──► jose.verify JWT HS256/ES256 contre SUPABASE_JWT_SECRET
  ├─ sinon, X-Dev-Mode           ─► userId = 'dev-user' (replie de développement)
  └─ sinon                       ─► 401 unauthorized
auth.ts:87 getUserId(req) ─► userId utilisé dans tous les filtres `eq("user_id", userId)`
```

**Limite :** il n'existe ni page de connexion, ni inscription, ni émission de JWT par le backend (pas de table `profiles`/`sessions` propre ; les sessions affichées sont des données de démonstration `store.tsx:38`). Les routes propriétaires §2.2 du rapport d'audit ne sont atteignables qu'en mode dev. V3 (collaboration) dépendra d'un vrai système d'identité.

### F3 — Chat en streaming (SSE) — flux réel branché

```
Composer.doSend ─► useChat.send(text, attachments) (useChat.ts:188+)
  ├─ débit local optimiste SPEND_CREDITS (useChat.ts:149)
  └─ new ColabEngine(handlers, settings).run(...) (useChat.ts:188 → aiEngine.ts:36,93)
        └─ streamChat(messages, callbacks) (api.ts:53)
             └─ POST /api/v1/chat/stream (chat.ts:93)
                  1. requireAuth / repli dev (auth.ts:48)
                  2. validation Zod du corps ; refus > LONG_PROMPT_MAX_CHARS (chat.ts:122-126)
                  3. prompts > LONG_PROMPT_THRESHOLD_CHARS ─► prompt_files (.promt) (chat.ts:170 ; prompts.ts:18-29)
                  4. reserve_credits RPC (schema.sql:313) ; 402 si insuffisant
                  5. provider actif ? sinon 503 no_provider_configured (chat.ts:140)
                  6. provider.stream(...) (resilient.ts failover) ; MeasuringProvider mesure TTFT (measuring-provider.ts:155)
                  7. SSE event-stream : { agent_state }, { token }, { meta }, { done }, { error }
                  8. commit_credits (schema.sql:353) sur succès ; release_credits (:381) sur échec/abort
  callbacks aiEngine ─► handEvent ─► useState messages (useChat.ts)
  └─ fin réussie ─► getCredits() resync solde serveur (useChat.ts:200) ; échec ─► remboursement local ADD_CREDITS (useChat.ts:195)
```

**Écart constaté (P0-1/P1-4) :** `aiEngine.ts:8-22` définit aussi des événements `search`, `code`, `agents`, `project`, `quiz` ; le serveur `chat.ts` ne les émet jamais. Les cartes correspondantes (`ToolBlocks.tsx:20,56,94,178,228`) restent vides en production. Aucun message n'est persisté en base (pas de table conversations/messages).

### F4 — Tâches longues (pipeline de génération) — backend prêt, FE absent

```
POST /api/v1/tasks/generate (tasks.ts:134)
  ├─ estimateTaskCost(agent_role, type) (cost.ts:17 ; tasks.ts:78)
  ├─ reserve_credits (tasks.ts:84)
  ├─ insert agent_tasks (schema.sql:74) statut 'pending'
  └─ retour { task_id }   // Aucun appel FE vers cette route aujourd'hui

worker.ts (process séparé, toutes les WORKER_POLL_INTERVAL_MS)
  └─ rpc claim_next_task(worker_id) (worker.ts:14 ; RPC schema.sql:246)
       └─ task-executor.ts
            ├─ runNewPath (task-executor.ts:181) : agent_registry + generic-agent-executor
            │     chaîne chain.ts:31 architect → developer → testing ; boucle corrections ≤5 (chain.ts:19)
            ├─ runLegacyPath (task-executor.ts:222) : agents/*.ts (squelettes TODO)
            ├─ timeout global 20 min (task-executor.ts:28)
            ├─ persistGeneratedFiles (task-executor.ts:81) → project_files + project_versions
            ├─ heartbeat_task RPC (schema.sql:297)
            └─ complete_task (:417) / fail_task (:445) + commit_credits / release_credits

UI cible (module I, à construire V1) : GET /tasks/center, GET /tasks/:id/events, polling 3–5 s,
page dédiée après introduction d'un vrai routeur (P0-4).
```

### F5 — Sandbox (exécution de code des agents)

```
sandbox/manager.ts ensure(projectId)
  ├─ provider = env.SANDBOX_PROVIDER (env.ts:37)
  │    ├─ mock    ─► mock-provider.ts:49 : { exitCode: 0, stdout: "(sortie simulée…)", … }
  │    ├─ daytona ─► daytona-provider.ts : create/start/stop/executeCommand/upload/download (SDK 0.211.2)
  │    └─ e2b     ─► sandbox/index.ts:28-30 : erreur explicite « non branché »
  ├─ persistance de l'identifiant : projects.sandbox_id ; restauration des fichiers au besoin (manager.ts)
  └─ chemins validés par assertProjectPath (lib/paths.ts:52) — refus de toute traversée ".."
```

**Limite :** le mock ne prouve aucune exécution réelle ; les builds APK (`apk_builds:179`, `apk-builder.ts:17,27`) n'ont pas de worker Gradle/Capacitor. Côté navigateur, `pyKernel.ts:129,200` définit un noyau local jamais appelé ; le panneau sandbox (`RightPanel.tsx:137+`) est en lecture seule et affiche le dernier bloc de code du chat.

### F6 — Crédits (double flux actuel)

```
Vue locale (store.tsx)                          Serveur (Supabase)
─────────────────────────                      ─────────────────────────
credits: 120 de secours (store.tsx:55)         credits solde par user_id (schema.sql:117)
SPEND_CREDITS (store.tsx:86) avant réponse     reserve_credits RPC (:313)
ADD_CREDITS achats simulés (store.tsx:97 ;     commit_credits (:353) / release_credits (:381)
 SettingsDialog.tsx:299,482)                   credit_transactions (:132) lus par credits.ts:42
SYNC_CREDITS (store.tsx:109) ← getCredits      provider_calls (:192) coûts observés
```

Règles présentes : débit au message chat (`chat.ts:119+`) et à la tâche (`tasks.ts:78,84`) ; remboursement sur échec ; solde bas affiché localement (`App.tsx:155,255-259`) ; refus serveur `402 insufficient_credits` (`chat.ts:159`, `tasks.ts:94`). Manques : budgets, alertes serveur, estimation affichée, mode économique, comparateur (modules D1–D8 ; contrats au §6 du rapport d'audit).

### F7 — Preview publique

```
PreviewPanel.useEffect → listProjects() (api.ts:214 → GET /api/v1/projects, projects.ts:20)
  └─ sélection d'un projet ─► previewUrl = `${API_BASE}/preview/${id}` (PreviewPanel.tsx:66)
        └─ iframe sandbox="allow-scripts allow-same-origin allow-forms allow-popups" (PreviewPanel.tsx:192)
             └─ GET /preview/:projectId/* (preview.ts:115,120)
                  ├─ Content-Security-Policy restrictif (preview.ts:56)
                  ├─ assertProjectPath sur chaque segment (paths.ts:52)
                  └─ fichiers issus de project_files (schema.sql:47)
```

## 4. Variables d'environnement et ports (références)

| Variable | Défaut / obligation | Preuve |
|---|---|---|
| `PORT` | `8080` attendu par le FE (`api.ts:4`) | `backend/.env.example:6` |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_JWT_SECRET` | **obligatoires**, sinon `exit(1)` | `env.ts:25-27,105` |
| `ALLOWED_ORIGINS` | origines CORS du FE | `app.ts:31` ; `.env.example` |
| `SANDBOX_PROVIDER` | `mock` défaut ; `daytona` exige clé | `env.ts:37,100-104` |
| `GENERIC_PROVIDER_ENABLED` / `GEMINI_PROVIDER_ENABLED` | `false` défaut | `env.ts:53,78` |
| `WORKER_POLL_INTERVAL_MS` | `2000` | `.env.example` ; `worker.ts:49` |
| `LONG_PROMPT_THRESHOLD_CHARS` / `LONG_PROMPT_MAX_CHARS` | seuils des `.promt` | `chat.ts:122,170` |
| `VITE_API_URL` | `http://localhost:8080` | `fontend/.env.example` ; `api.ts:4` |

## 5. Frontières du système (ce qui n'existe pas encore, à ne pas inventer en ronde 1)

- Pas de tables `conversations` / `messages` / `checkpoints` / `memories` / `budgets` / `notifications` / `workflows` / `memberships` / `templates` / `feedback`.
- Pas de client Supabase côté navigateur ; pas de Realtime ouvert (`supabase.ts:11-15`).
- Pas de passerelle de paiement ; pas d'import GitHub ; pas d'export de projet.
- Pas de routeur multi-pages, de palette de commandes, de centre des tâches affiché, de notifications.
- Les fonctions sans backend réel sont signalées comme telles dans `reports/01-architect-audit.md` §5 et dans `docs/extension-plan.md` (colonne « État »).
