# Guide développeur — Colab IA (architecture, conventions, contrats, recette)

> Objectif : permettre à un développeur de prolonger l'application **en restant additif**, sans casser les contrats existants ni présenter un repli comme de la persistance.
> Documents de référence à lire avant toute modification :
> - `docs/architecture-map.md` — ASCII global + flux F1…F7 (démarrage, auth sans clé, SSE chat, tâches/worker, sandbox, crédits, preview).
> - `docs/extension-plan.md` — vagues V0→V4, DAG de dépendances, critères de sortie.
> - `reports/01-architect-audit.md` §2 (cartographie), §5 (matrice A→R), §6 (contrats Zod), §7 (propriété), §8 (NR).
> - `fontend/src/features/INTEGRATION.md` — contrats de montage des lots C1…C8.
> - `docs/security-hardening.md` — findings SEC-01…30 et backlog P1/P2.

## 1. Architecture en un coup d'œil

```
Navigateur (React 19 + Vite 7, port 3000)
  │  lib/api.ts : fetch + SSE (streamChat) ; localStorage (état, PIN, clés additives)
  ▼
Fastify 5 (port 8090 en recette) — middleware requireAuth (JWT jose) · idempotency · rate-limit · CORS · helmet · pino redacté
  ├── routes /api/v1 : projects, credits, tasks, chat, prompts,
  │                     checkpoints, project-memory, budgets, notifications, export, search, audit
  ├── routes hors API : /health(/providers|/models), /preview/:projectId
  ├── core : agent-registry, generic-agent-executor, handoff-manager, providers (generic/gemini/resilient)
  ├── orchestrator : chain.ts, cost.ts
  ├── jobs : worker.ts, task-executor.ts
  ├── sandbox : mock-provider.ts (défaut) ; daytona / e2b (non branchés)
  └── db : supabase.ts (client) · storage.ts (sélecteur) · dev-memory-store.ts (repli volatil)
        │
        ▼
Supabase (Postgres + RPC) — absent en recette ; schéma 15 tables/9 RPC + migration additive 7 tables
```

Couches et responsabilités détaillées : `docs/architecture-map.md §2` ; flux séquentiels F1…F7 : `§3` ; variables et ports : `§4` ; frontières connues (à ne pas inventer) : `§5`.

## 2. Arborescence de travail (chemins absolus racine `working/`)

### 2.1 Backend (`backend/`)

| Dossier / fichier | Rôle |
|---|---|
| `src/app.ts` | Instance Fastify : plugins (cors, helmet, rate-limit), redaction Pino, gestionnaires d'erreurs globaux |
| `src/server.ts` | Boot, port, journalisation, arrêt propre |
| `src/routes/index.ts` | Enregistrement des modules (`/api/v1` groupé + `/health` `/preview`) |
| `src/routes/{projects,credits,tasks,chat,prompts,health,preview}.ts` | Contrats historiques (22 gestionnaires d'origine, `reports/03-backend-audit.md §2`) |
| `src/routes/{checkpoints,project-memory,budgets,notifications,export,search,audit}.ts` | Modules additifs (ronde 2) |
| `src/middleware/{auth,idempotency}.ts` | JWT strict ; `Idempotency-Key` sur le stream |
| `src/db/{supabase,storage,dev-memory-store}.ts` | Client Supabase ; sélecteur `supabase | dev-memory` ; anneau mémoire volatil |
| `src/core/{agent-registry,generic-agent-executor,handoff-manager,task}.ts` | Résolution d'agents, exécution générique, passation |
| `src/core/providers/*` | Provider générique OpenAI-compatible, Gemini via proxy, résilience/failover |
| `src/orchestrator/{chain,cost}.ts` | Chaîne de correction ; barème de coûts par rôle |
| `src/jobs/{worker,task-executor}.ts` | File (claim/heartbeat/retry), exécution et écriture versions |
| `src/sandbox/*` | Mock factice ; interfaces daytona/e2b |
| `src/lib/{env,credits,model-client,prompts,paths,audit,validate,project-access}.ts` | Validation Zod, crédits, clients modèles, prompts longs, anti-traversée, audit, validation UUID, accès propriétaire |
| `src/types/database.ts` | Types Supabase |
| `src/__tests__/` | 5 fichiers historiques + 6 fichiers `round2/` |
| `supabase/schema.sql` | 15 tables, 9 RPC, RLS (inchangé) |
| `supabase/migrations/0001_additive_extensions.sql` | 7 tables additives, index idempotents, RLS `select_own_*` |

### 2.2 Frontend (`fontend/` — ne jamais renommer)

| Dossier / fichier | Rôle |
|---|---|
| `src/main.tsx` | `createRoot` + routeur + Toaster (montage conservé) |
| `src/App.tsx` | Shell principal (`MainShell`) + `AppRoutes` additive (`/`, `/tasks`, `/notifications`, `/settings`, `*`) |
| `src/pages/Home.tsx` | Page historique jamais importée (conservée, non supprimée) |
| `src/components/*` | 13 composants métier + 53 primitives `ui/*` |
| `src/hooks/{useChat,use-mobile}.ts` | Flux conversation (SSE/abort), détection mobile |
| `src/lib/{api,store,aiEngine,speech,pyKernel,i18n,utils,security,errorReport,features-adapters,status-badge,...}.ts` | Client API, état global, moteur IA, voix, noyau démo, i18n, sécurité locale, adaptation features |
| `src/features/**` | 11 domaines additifs (§5) ; `INTEGRATION.md` de contrat |
| `index.html` | Métas CSP additive, favicon SVG |
| `index.css`, `tailwind.config.js` | Tokens thème, polices de repli système |

## 3. Conventions additives non négociables

1. **Nouveau fichier ou nouvelle branche `if`/route préfixée** ; jamais de `DROP`, jamais de suppression de handler, de composant, de clé `localStorage` existante ou de colonne.
2. **Schéma Zod** pour toute nouvelle entrée (corps, paramètre UUID, query) ; messages d'erreur cohérents (`invalid_body`, `invalid_path`, `dependency_unavailable`, `confirmation_required`, `no_provider_configured`, `task_queue_persistent_store_required`).
3. **Honnêteté des états** : badge `Disponible / Partiel / Nécessite backend / Désactivé` ; estimations marquées `estimation:true, charged:false` ; aucune donnée factice (tâche, notification, solde) affichée quand le backend est absent.
4. **Persistance locale additive** : clés préfixées `colabai_*_v1` ; ne jamais écrire la clé héritée `colabai_state_v1` depuis un module neuf (`INTEGRATION.md §1/§5`).
5. **Sécurité par défaut** : secrets jamais côté client ; redaction sur logs/exports ; routes sensibles sous `requireAuth` ; kill-switch `DEV_BYPASS_ENABLED` fermé par défaut.
6. **Non-régression** : modifier un comportement hérité n'est permis que par remappage explicite documenté (B1 500→503, B3 CORS dev, B2 CSP polices) ; le contrat SSE (noms d'événements) et les codes crédits `reserve/commit/release` sont figés (NR-1, NR-2).
7. **TypeScript strict** : `import type`, pas d'énum (unions de littéraux), aucune variable inutilisée ; `tsc --noEmit` (backend) et `tsc -b` (frontend) doivent rester à 0 erreur.
8. **Tests** : tout nouveau contrat backend est accompagné d'un test `node:test` dans `__tests__/roundN/` ; les tests historiques ne sont pas modifiés en cas de correction.

## 4. Contrats backend additifs (résumé ; détails Zod dans `01-architect-audit.md §6` et code réel)

| Famille | Préfixe | Routes principales | Garde / repli observé |
|---|---|---|---|
| Mémoire (B) | `/api/v1/projects/:projectId/memory` | `GET` (filtre `status`), `POST`, `PATCH /:entryId`, `DELETE /:entryId` | JWT ; 503 `supabase_unavailable` hors repli ; statuts `confirmed|hypothesis|obsolete|to_validate` |
| Checkpoints (C) | `/api/v1/projects/:projectId/checkpoints` | `GET`, `POST`, `POST /:id/restore?confirm=`, `GET /:id/diff` | Restore sans `confirm=true` → **422 `confirmation_required`** ; restauration 200 `restored:true` |
| Budgets (D) | `/api/v1/budgets/:projectId` | `GET`, `PUT` | Défaut `monthly_limit:500`, `warn:80`, `critical:95` |
| Estimation | `/api/v1/credits/estimate` | `POST` | 200 `estimation:true, charged:false` ; aucun débit |
| Tâches (I) | `/api/v1/tasks` | `GET /center`, `GET /:id/events` (en plus des routes historiques) | Events 503 `task_queue_persistent_store_required` sans file réelle |
| Notifications (M) | `/api/v1/notifications` | `GET`, `POST`, `PATCH /:id/read`, `PATCH /read-all` | JWT ; état vide honnête |
| Audit (R) | `/api/v1/audit/events` | `POST`, `GET` | Écriture best-effort ; aucune donnée secrète |
| Exports (N) | `/api/v1/exports` | `POST /projects/:projectId`, `GET /jobs/:jobId`, `GET /jobs/:jobId/download` | Redaction récursive des secrets ; formats locaux JSON/Markdown côté FE ; ZIP à V2 |
| Recherche | `/api/v1/search` | `GET ?q=` | Repli honnête ; pas de résultat inventé |

Erreurs transversales conservées : `401 missing_authorization|invalid_token`, `402 insufficient_credits`, `409 duplicate_request` (idempotence), `429` rate-limit, `404`, `503` dépendance.

## 5. Modules frontend additifs (`src/features/`, lots C1…C8)

| Lot | Dossier | Montage réel | Backend attendu |
|---|---|---|---|
| C1 Palette | `command-palette/` | `App.tsx:505` ; Ctrl/Cmd+K | Aucun (actions locales) ; extensions futures |
| C2 Notifications | `notifications/` | `App.tsx:394` ; `pollIntervalMs=15000` | `GET /notifications` (existant) ; producteurs worker |
| C3 Tâches | `tasks-center/` | `RightPanel.tsx:102` | `GET /tasks`, `POST /tasks/:id/cancel` (clients `api.ts`) |
| C4 Checkpoints | `checkpoints/` | `RightPanel.tsx:113` | Routes C (existantes) ; branchement `restoreCheckpoint` (`api.ts:406`) |
| C5 Mémoire / Budget | `memory/`, `budget/` | `RightPanel.tsx:118` ; `SettingsDialog.tsx:388` | Routes B et D ; `GET /credits`, `/credits/transactions` |
| C6 Onboarding | `onboarding/` | `App.tsx:515` ; 5 étapes | Aucun |
| C7 Export local | `export/` | `Composer.tsx:264` | `export_jobs` serveur (V2) ; `sanitizeForExport` en place |
| C8 Concentration / Recherche | `focus-mode/`, `search/` | `App.tsx:393` ; `RightPanel.tsx:123` | `/search?q=` ; persistance locale |

Règles de montage et props complètes : `INTEGRATION.md §2–§4` ; garde-fous de non-régression : `§5` ; points d'attente pour l'intégration shell : `§6`.

## 6. Tests et harnais de recette

### 6.1 Backend (`backend/`)

```bash
npm run typecheck   # tsc --noEmit, strict : true
npm test            # tsx --test ; résultat final 72/72, 0 fail, 3 suites
npm run build       # tsc -p tsconfig.json
npm run test:models # validation catalogue provider (nécessite clés configurées)
```

Fichiers : historiques `app.test.ts`, `providers/gemini.test.ts`, `providers/resilient.test.ts`, `lib/paths.test.ts`, `sandbox/mock-provider.test.ts` ; additifs `round2/{env-mock,feature-routes,migration-file,projects-availability,security-bypass,security-extra}.test.ts`.

### 6.2 Frontend (`fontend/`)

```bash
npm run lint   # eslint . — résultat final 0 erreur / 0 avertissement
npm run build  # tsc -b && vite build — 2 108 modules transformés
npm run dev    # port 3000 fixé par vite.config.ts
```

### 6.3 Recette navigateur (hors manifests npm)

- Scripts : `reports/tools/qa-round3-servers-probes.sh`, `qa-round3-ui-run.sh`, `qa-round3-playwright.js`, `qa-round3-mint-token.js`, `qa-round3-nonregression.sh`.
- Résultat : **16/16 assertions** (desktop 9 @1280×800, mobile 7 @375×667) ; captures `reports/logs/shots/*.png`.
- Le jeton de test est signé par un script factice sans journalisation de secret.

### 6.4 Vérification anti-régression

```bash
git diff --diff-filter=D --name-only 6ffff7d HEAD   # doit être vide
git diff --shortstat 6ffff7d HEAD
bash reports/tools/qa-round3-nonregression.sh       # NR-1…NR-20 + scan secret
```

## 7. Outils d'analyse (commandes réelles documentées)

### 7.1 Impeccable (design, Apache-2.0, `impeccable@4.10.0`)

```bash
# Vérification amont (déjà tracée dans reports/tools/)
git ls-remote https://github.com/pbakaus/impeccable
npm view impeccable   # version 4.10.0, licence Apache-2.0, bin cli/bin/cli.js

# Installation projet (EXIT=0 tracé)
npx impeccable install -y --scope=project

# Contrôle source itératif (62 règles déterministes)
npx impeccable detect fontend/src
npx impeccable detect --list-rules

# Contrôle rendu (à lancer serveur démarré ; couvre tiny-text/low-contrast impossibles sur source seule)
npx impeccable detect http://localhost:3000
```

Résultat initial : score **12/20** (`04-impeccable-design-audit.md §2`) ; détecteur source : 2 findings `overused-font`, 3 advisories `bounce-easing` ; checklist manuelle P0=0, P1=11, P2=29, P3=14.

### 7.2 REA (analyse statique, MIT, `rea-agents@6.10.1`)

```bash
# Gate Node : >= 22.23.4 requis ; si Node local plus ancien :
fnm install 22.23.4          # via FNM_NODE_DIST_MIRROR=https://npmmirror.com/mirrors/node en réseau contraint
npx rea-agents doctor
npx rea-agents analyze-javascript-application fontend/src --evidence_output reports/tools/rea-colab-frontend-evidence.json
npx rea-agents analyze-javascript-application backend/src  --evidence_output reports/tools/rea-colab-backend-evidence.json
```

Résultats : FE **79 fichiers / 42 852 nœuds / 0 échec de parsing** ; BE **51 fichiers / 24 159 nœuds / 0 échec** ; limites déclarées : statique, `route_inventory=0` (helpers Fastify non littéraux) — l'inventaire de référence reste `reports/03-backend-audit.md §2`. Périmètre légal : sources propres du projet uniquement (`04-tools-audit.md §2`).

## 8. Règles de non-régression (extrait du rapport 08 §6)

Toute modification doit conserver : NR-1 SSE ; NR-2 crédits reserve/commit/release ; NR-3 filtre `user_id` ; NR-4 file de tâches (claim/heartbeat/retry/cancel) ; NR-5 versions/fichiers au succès ; NR-6 preview assainie ; NR-7 PIN PBKDF2 ; NR-8 voix Web Speech ; NR-9 pièces/dessin ; NR-10 drag&drop global ; NR-11 `colabai_state_v1` ; NR-12 thème/i18n ; NR-13 `402 insufficient_credits` ; NR-14 `AbortController` ; NR-15 Markdown GFM/quiz ; NR-16 responsive ; NR-17 `/health*` ; NR-18 idempotence ; NR-19 tests verts ; NR-20 zéro secret. Détails fichiers:lignes et comptes grep : `08-qa-round3.md §6`.

## 9. Matrice de propriété pour édition parallèle (rappel, `docs/round2-brief.md §2`)

| Agent | Périmètre exclusif |
|---|---|
| Backend | `backend/**` (src, tests, `supabase/`, package, docs backend) |
| FE-Core | fichiers existants `fontend/src/**` + nouveaux `fontend/src/lib/*`, `vite.config.ts`, `tailwind.config.js`, `index.css` |
| FE-Features | nouveaux fichiers `fontend/src/features/**` ; pas de modification d'un fichier existant (montage par FE-Core ensuite) |
| Sécurité | nouveaux tests `backend/src/__tests__/roundN/*`, `fontend/src/lib/security.ts`, `index.html`, docs sécurité |
| QA | rapports `reports/`, logs `reports/logs/`, scripts `reports/tools/` |

Fichiers partagés sensibles à un seul auteur par vague : `App.tsx`, `lib/store.tsx`, `lib/api.ts`, `app.ts`, `routes/index.ts`.

## 10. Guide de branchement des replis vers Supabase réel

1. **Préparer le projet Supabase** : URL, clé `service_role`, secret JWT ; activer les extensions et la zone `auth.uid()` RLS.
2. **Appliquer le schéma dans l'ordre** : `supabase/schema.sql` (15 tables, 9 RPC) puis `supabase/migrations/0001_additive_extensions.sql` (7 tables, index, politiques `select_own_*`).
3. **Renseigner `backend/.env`** : retirer `DEV_STORAGE_MOCK=true` ; `NODE_ENV=production` pour un déploiement (refus automatique du mock en production, `env.ts:126-135`).
4. **Basculer le sélecteur** : `db/storage.ts` choisit le mode `supabase` dès que les variables sont présentes et `devStorageMockActive` est faux ; vérifier `/health` : `supabase_configured:true`, `storage_mode:"supabase"`.
5. **Vérifier les RPC crédits** : `reserve_credits`, `commit_credits`, `release_credits` (NR-2) ; tester un parcours `POST /tasks` puis un `cancel` (libération de réservation).
6. **Remplacer les 503 honnêtes progressivement** :
   - `supabase_unavailable` → requêtes réelles avec gestion d'erreur 404/400/409 ;
   - `task_queue_persistent_store_required` → lancer `npm run worker` sur la file Postgres ;
   - `no_provider_configured` → activer un provider (§11).
7. **Activer les émetteurs** : notifications en fin/échec de tâche (`task-executor.ts`), alertes budget (`budgets.ts`), événements audit (`lib/audit.ts`).
8. **Recetter** : `npm test` (72/72 maintenu), lint 0/0, build, Playwright 16/16, puis parcours DOCX A–F (`08 §5`).
9. **Durcir** : ordre P1 de `security-hardening.md §5` (JWT issuer/audience, CORS strict, `unique(user_id,key)`, bornes Zod, SEC-29 refus mock en production).

## 11. Branchement fournisseurs IA (référence `env.ts`)

- **Generic (OpenAI-compatible)** : `GENERIC_PROVIDER_ENABLED=true`, `GENERIC_PROVIDER_BASE_URL`, `GENERIC_PROVIDER_API_KEY`, `GENERIC_PROVIDER_DEFAULT_MODEL`, `FALLBACK_MODELS` ; timeouts connexion 15 s / total 120 s ; `test:models` de validation.
- **Gemini via proxy** : `GEMINI_PROVIDER_ENABLED=true` + `GEMINI_PROXY_BASE_URL` ; la clé Gemini reste côté proxy (aucune `GEMINI_API_KEY` serveur par conception).
- **Sandbox Daytona** : `SANDBOX_PROVIDER=daytona` + `DAYTONA_API_KEY` ; `mock` interdit en production (backlog SEC-29) ; alternative `e2b` à évaluer.

## 12. Points d'attente connus (à ne pas masquer)

- B4 : bundle JS 849,56 kB (>500 kB) — découpage `manualChunks`/import dynamique.
- B6 : audits npm backend 6 / frontend 2 high produit ; correctifs ciblés et zod v4 en backlog.
- B7 : aligner la route historique projets sur le repli lecture de `storage.ts`.
- T5/T6 : automatisation et collaboration dépendent du moteur F et de Supabase Auth réel (V3–V4).
- TEST 10 : device Android réel requis au-delà du repli viewport.
