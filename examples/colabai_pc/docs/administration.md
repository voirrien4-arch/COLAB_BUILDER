# Guide d'administration — Colab IA (backend Fastify + frontend React/Vite)

> Public : opérateur qui installe, configure, recette et exploite l'instance. Règles : additivité stricte, aucun secret commité, modes dégradés assumés et affichés, jamais simulés comme de la persistance réelle.
> Chemins racine : backend `/backend`, frontend `/fontend` (nom historique conservé, **ne jamais renommer**). Branche de travail : `dev/transformation` ; commit pristine `6ffff7d` intact.

## 1. Prérequis

| Outil | Version constatée | Source |
|---|---|---|
| Node.js | v22.23.2 (REA exige en outre ≥22.23.4 ; voir §8.4) | `reports/logs/env-version.log` |
| npm | 10.9.8 | `env-version.log` |
| git | 2.34.1 | `env-version.log` |
| Navigateurs de recette | Chromium 146 via Playwright 1.61.1 (outillage hors manifests) | `reports/05-qa-environment.md §1` |
| Bases / services externes | Supabase projet, clés fournisseur IA, clé Daytona (optionnel), appareil/émulateur Android (TEST 10) | §8 |

## 2. Installation

### 2.1 Commandes de recette (registre officiel, miroir dégradé documenté)

```bash
# Backend (276 paquets ajoutés en recette, reports/logs/backend-npm-install.log)
cd backend
npm install --no-audit --no-fund --no-package-lock --registry=https://registry.npmjs.org

# Frontend (569 paquets ajoutés, reports/logs/frontend-npm-install.log)
cd fontend
npm install --no-package-lock --registry=https://registry.npmjs.org --fetch-retries=5 --fetch-timeout=300000
```

Le miroir npm interne observé était partiellement dégradé (502/timeout, audit 404 `NOT_IMPLEMENTED`) ; les installations ont été réussies depuis `registry.npmjs.org`. En CI stable, produire un lockfile puis `npm ci` (B6, `docs/backlog.md`).

### 2.2 Variables backend (`backend/.env` ; copie de `backend/.env.example`)

Le schéma est validé par Zod dans `backend/src/lib/env.ts`. Le `.env` réel est gitignoré (règles racine + `backend/.gitignore`) ; seuls les placeholders `.env.example` sont suivis.

| Variable | Défaut | Rôle et règles |
|---|---|---|
| `NODE_ENV` | `development` | `development \| production \| test`. **Production** : exige les trois variables Supabase et refuse `DEV_STORAGE_MOCK=true` (`env.ts:126-135`). |
| `PORT` | `8080` (code) ; recette sur **8090** | 8080 occupé par le proxy Caddy d'infrastructure en bac à sable ; ne pas le prendre pour l'application. |
| `SUPABASE_URL` | — (optionnelle hors mock) | URL `https://<projet>.supabase.co` ; `env.ts:18-21` valide la forme, pas la joignabilité. |
| `SUPABASE_SERVICE_ROLE_KEY` | — | Clé **service_role** : autorité totale, jamais exposée au frontend (`db/supabase.ts`). |
| `SUPABASE_JWT_SECRET` | — | Secret de vérification JWT ; recommandation de durcissement (SEC-14) : `min(32)` en backlog. |
| `ALLOWED_ORIGINS` | `http://localhost:3000` | Origines CORS séparées par virgule ; ajouter `http://127.0.0.1:3000` en dev local (B3 corrigé additivement). Interdire `*` en production (SEC-09). |
| `DEV_STORAGE_MOCK` | `false` | Repli développement **sans persistance** : anneau mémoire volatil, lignes marquées `_storage:"dev-memory"`. Interdit en production. |
| `DEV_BYPASS_ENABLED` | **`false` (kill-switch fermé)** | Seul vrai si `NODE_ENV=development` ET flag `true` ET header `X-Dev-Mode` présent (`app.ts` / `chat.ts:90-95`). Sinon 401 `missing_authorization`. |
| `WORKER_ID` | `worker-<aléa>` | Identifiant du processus de file (`jobs/worker.ts`). |
| `WORKER_POLL_INTERVAL_MS` | `2000` | Fréquence de polling de la file de tâches. |
| `SANDBOX_PROVIDER` | `mock` | `mock \| e2b \| daytona` ; `mock` factice (`sandbox/mock-provider.ts`, exitCode simulé) ; refus explicite du `mock` en production prévu (SEC-29). |
| `DAYTONA_API_KEY` / `DAYTONA_API_URL` / `DAYTONA_TARGET` / `DAYTONA_LANGUAGE` / `DAYTONA_AUTO_STOP_INTERVAL_MIN` / `DAYTONA_CREATE_TIMEOUT_SEC` | URL `https://app.daytona.io/api` ; langue `typescript` ; 60 min ; 120 s | Requis quand `SANDBOX_PROVIDER=daytona` (refine Zod, `env.ts:97-100`). |
| `GENERIC_PROVIDER_ENABLED` | `false` | Provider compatible OpenAI `/v1/chat/completions` ; exige alors `GENERIC_PROVIDER_BASE_URL` + `GENERIC_PROVIDER_API_KEY` (refine). |
| `GENERIC_PROVIDER_ID` / `BASE_URL` / `API_KEY` / `DEFAULT_MODEL` / `FALLBACK_MODELS` | `generic` / `auto` / vide | Fallbacks essayés sur erreurs transitoires uniquement (jamais sur 401/403). |
| `GENERIC_PROVIDER_CONNECT_TIMEOUT_MS` / `TOTAL_TIMEOUT_MS` | `15000` / `120000` | Délais distincts connexion/premier octet et réponse complète (remède aux HTTP 524 observés en production). |
| `GEMINI_PROVIDER_ENABLED` | `false` | Exige `GEMINI_PROXY_BASE_URL` ; **pas de clé Gemini côté serveur ici** (le proxy opérateur porte l'authentification). |
| `GEMINI_PROXY_BASE_URL` / `GEMINI_PROXY_TIMEOUT_MS` | — / `60000` | Proxy personnel ; validation contractuelle dans `providers/gemini.test.ts`. |
| `LONG_PROMPT_THRESHOLD_CHARS` / `LONG_PROMPT_MAX_CHARS` | `10000` / `500000` | Au-delà du seuil, le prompt est conservé intégralement en base et référencé (`prompts.ts`). |

### 2.3 Variables frontend (`fontend/.env.local`, gitignoré)

| Variable | Rôle |
|---|---|
| `VITE_API_URL` | Base du client (`lib/api.ts:9` ; repli documenté `http://localhost:8090` en l'absence). Ne pas mettre de clé secrète côté Vite : tout préfixe `VITE_*` est exposé au navigateur. |

`fontend/vite.config.ts` fixe `server.port = 3000`.

## 3. Modes de stockage : `dev-memory` vs production

| Aspect | `DEV_STORAGE_MOCK=true` (développement) | Production (`NODE_ENV=production`) |
|---|---|---|
| Persistance | Aucune : tables en mémoire du process, `MAX_ROWS_PER_TABLE = 500`, marquage `_storage:"dev-memory"` (`db/dev-memory-store.ts`) | Supabase réel obligatoire ; démarrage refusé si les 3 clés manquantes (`env.ts:126-132`) |
| Réponses additives | 200/201 en mémoire ; `GET /health` → `"storage_mode":"dev-memory","supabase_configured":false` | Requêtes Supabase réelles ; RLS `auth.uid()` |
| Dépendance manquante | 503 explicites (`dependency_unavailable / supabase_unavailable`, `no_provider_configured`, `task_queue_persistent_store_required`) | Pas de repli silencieux ; erreur de démarrage claire |
| Autorisation | `DEV_BYPASS_ENABLED` possible uniquement en dev, défaut fermé | Interdiction du bypass ; CORS strict |
| Cycle de vie | Données perdues à l'arrêt du process ; ne pas présenter comme une base de démonstration persistante | Migrations appliquées (§5.2) |

## 4. Ports et processus

| Process | Port par défaut | Recette observée | Commande |
|---|---|---|---|
| Backend Fastify | `8080` (code) | **8090** (`PORT=8090 DEV_STORAGE_MOCK=true npm run dev`) | `backend` |
| Worker de tâches | — (file) | Non lancé en recette (blocage §8.3) | `npm run worker` / `worker:start` |
| Frontend Vite | 3000 (fixé) | 3000, `GET /` → 200 | `fontend` |
| Playwright | navigateur headless | 16/16 assertions | `reports/tools/qa-round3-playwright.js` |

Arrêt propre : `kill -TERM` du groupe de process ; vérifier `ss -lptn 'sport = :8090'` (aucun listener résiduel après arrêt, `reports/05-qa-environment.md §2.4`).

## 5. Sécurité opérationnelle

### 5.1 Dispositifs en place (`docs/security-hardening.md`)

| Contrôle | Mise en œuvre | Réf. |
|---|---|---|
| Kill-switch bypass | `DEV_BYPASS_ENABLED` défaut `false` ; bypass refusé sinon 401 | SEC-01 traité |
| JWT strict | `jose` ; `typ:"JWT"`, `algorithms` listés, rejet `alg:none`, `clockTolerance: 5 s` ; tests malformation/expiration/mauvaise signature | SEC-02 partiel (`middleware/auth.ts:35-83`) |
| Idempotence | `Idempotency-Key` sur `/chat/stream` (`checkIdempotency`, `recordIdempotencyResult`) ; table `idempotency_keys` | SEC-06 traité ; SEC-12 reporté (unicité `user_id + key`) |
| Rate-limits | Global 100/min (`app.ts:55-58`) ; ciblés `/chat/stream` 20/min, `/tasks/generate` 10/min | SEC-10 partiel |
| Redaction | Pino redige `authorization, apikey, token, password, secret, cookie` (`app.ts:18-31`) ; exports récursivement redactés (`export.ts:15-23`) ; `redactSecrets` côté FE (`lib/security.ts:71`) | SEC-15 traité |
| CSP / entêtes | Méta CSP additive (`index.html:12-14`), `nosniff`, referrer policy ; polices autorisées additivement (B2) ; `isAbsoluteUrlSafe` bloque `javascript:/data:/vbscript:/file:` | SEC-11 partiel |
| PIN local | PBKDF2-SHA-256, 150 000 itérations, 256 bits, sel aléatoire | SEC-03 partiel (`lib/security.ts:21-67`) |
| Journal sensible | Table additive `audit_logs` ; `lib/audit.ts` écriture best-effort ; routes `POST/GET /api/v1/audit/events` | SEC-08 partiel |
| Estimation crédits | `POST /credits/estimate` renvoie `estimation:true, charged:false`, jamais de débit | SEC-19 partiel |
| Production | Refus `DEV_STORAGE_MOCK` ; exige Supabase ; à durcir : refus `SANDBOX_PROVIDER=mock` (SEC-29) | `env.ts:119-149` |

Bilan global : **Traité 4 · Partiel 12 · Reporté 14** sur 30 findings ; ordre de reprise dans `docs/security-hardening.md §5` et `docs/backlog.md`.

### 5.2 Schéma et migrations

- Schéma d'origine : `backend/supabase/schema.sql` (15 tables, 9 RPC, RLS `auth.uid()`).
- Migration additive : `backend/supabase/migrations/0001_additive_extensions.sql` — **7 tables** (`project_checkpoints`, `project_memory_entries`, `project_budgets`, `task_events`, `notification_items`, `audit_logs`, `export_jobs`) + index idempotents + politiques RLS `select_own_*` ; **aucun `DROP`**.
- Déploiement Supabase : appliquer `schema.sql` puis la migration ; vérifier les politiques `insert/update` (backlog SEC-21).

### 5.3 Hygiène des secrets

- `.env`, `.env.local`, `*.local`, `node_modules/`, `dist/` ignorés aux trois niveaux (`backend/.gitignore`, `fontend/.gitignore`, `.gitignore` racine complété additivement).
- Scan NR-20 : 0 occurrence de `sk-…`, JWT brut ou préfixe Supabase dans le dépôt (`round3-nonregression.log`).
- Ne jamais commiter de clé Daytona, de clé provider ni de `service_role` ; les logs de recette ne doivent pas contenir de valeur brute (redaction en place).

## 6. Recette des commandes (gates vérifiées)

| Gate | Commande | Statut final observé |
|---|---|---|
| Install backend | `npm install --no-audit --no-fund --no-package-lock --registry=https://registry.npmjs.org` (`backend`) | EXIT 0, 276 paquets |
| Install frontend | même (`fontend`) | EXIT 0, 569 paquets |
| Typecheck backend | `npm run typecheck` (`backend` = `tsc --noEmit`) | EXIT 0 |
| Tests backend | `npm test` (`backend` = `tsx --test`) | **72/72 pass, 0 fail, 3 suites** |
| Build backend | `npm run build` (`backend` = `tsc -p tsconfig.json`) | EXIT 0, `dist/` émis |
| Lint frontend | `npm run lint` (`fontend` = `eslint .`) | **0 erreur / 0 avertissement** |
| Build frontend | `npm run build` (`fontend` = `tsc -b && vite build`) | EXIT 0 ; 2 108 modules ; bundle 849,56 kB JS (gzip 252,37 kB) |
| Dev backend | `PORT=8090 DEV_STORAGE_MOCK=true npm run dev` | `/health` 200 `storage_mode:"dev-memory"` |
| Dev frontend | `npm run dev` (`fontend`) | 3000, `GET /` 200, `#root` présent |
| UI E2E (outillage hors npm) | `node reports/tools/qa-round3-playwright.js` (serveurs lancés par `qa-round3-servers-probes.sh`) | **16/16** (desktop 9, mobile 7) |
| Non-régression | `bash reports/tools/qa-round3-nonregression.sh` | 0 suppression de fichier ; NR-1…NR-20 préservées |

Fichiers de test backend : 5 historiques + 6 `__tests__/round2/` (`env-mock`, `feature-routes`, `migration-file`, `projects-availability`, `security-bypass`, `security-extra`).

## 7. Sauvegarde et git

- Branche de travail `dev/transformation` ; parent pristine `6ffff7d` ne doit jamais être réécrit.
- Vérification anti-suppression :

```bash
git diff --diff-filter=D --name-only 6ffff7d HEAD   # attendu : vide
git diff --shortstat 6ffff7d HEAD                    # 136 fichiers : 88 ajoutés, 48 modifiés, 0 supprimé
```

- Conventions de commit observées : `audit:`, `feat(backend):`, `feat(frontend):`, `R2-D sécurité additive:`, `R3-QA:`, `fix(frontend):`. Aucun commit de code applicatif par la ronde de rapports ; les documents seuls sont commités par la phase rédaction.
- Archives : conserver le ZIP de l'environnement et le DOCX dans `attachments/` ; ne pas y écrire.

## 8. Prérequis externes (blocages assumés)

### 8.1 Supabase réel

- Effet de l'absence : `dev-memory` volatil ; routes additives en 503 quand le mode réel est demandé ; TEST 2 (mémoire), TEST 6 (collaboration), TEST 8 (autosave serveur) partiels/bloqués ; B1 repli.
- Levée : créer le projet ; renseigner `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` ; appliquer `schema.sql` puis `0001_additive_extensions.sql` ; vérifier RLS et les 9 RPC (`reserve_credits`, `commit_credits`, `release_credits`, etc.).

### 8.2 Clés fournisseurs IA

- `GENERIC_PROVIDER_ENABLED=true` + `BASE_URL`/`API_KEY`, ou `GEMINI_PROVIDER_ENABLED=true` + `GEMINI_PROXY_BASE_URL` ; validation par `npm run test:models` ; `/health/providers` et `/health/models` doivent cesser de renvoyer 503 `no_provider_configured` sans appel facturant quand aucun provider n'est activé.

### 8.3 Daytona / bac à sable

- `SANDBOX_PROVIDER=daytona` + `DAYTONA_API_KEY` ; le provider `mock` ne fournit aucune exécution réelle (TEST 1, parcours B/C/D/E) ; prévoir le refus explicite du `mock` en production (SEC-29). Alternative évaluable : `e2b` (enum existant, non branché).

### 8.4 REA (outillage d'audit)

- `rea-agents@6.10.1` exige Node ≥22.23.4 (ou ≥24.22.1, ou ≥26.12.1) ; contournement de la recette : `fnm install 22.23.4` via `FNM_NODE_DIST_MIRROR=https://npmmirror.com/mirrors/node`. En image de CI, prévoir Node ≥22.23.4 directement.

### 8.5 Appareil Android (TEST 10)

- Recette mobile actuelle : viewport 375×667 via Playwright (7/7), zéro débordement ; il reste à valider sur device/émulateur réel : clavier physique, envoi de fichier natif, performances, voix sur mobile.

### 8.6 Infrastructure du bac à sable

- Port 8080 occupé par Caddy d'infrastructure : conserver **8090** pour l'application.
- Miroir npm dégradé : installations depuis `registry.npmjs.org` avec `--no-package-lock` ; produire un lockfile en environnement stable.

## 9. Résolution des problèmes courants

| Symptôme / log | Cause | Correction opérationnelle |
|---|---|---|
| Démarrage backend : « Variables Supabase manquantes » | Ni clés Supabase ni `DEV_STORAGE_MOCK=true` | Renseigner `.env` (§2.2) ou activer explicitement le repli dev (jamais en production) |
| `GET /health/providers → 503 no_provider_configured` | Aucun provider activé | Normal en recette ; activer un provider avec clés valides pour tester la génération |
| `GET /api/v1/projects → 503 dependency_unavailable / supabase_unavailable` | Pas de base joignable en repli | Comportement honnête (B1 corrigé) ; brancher Supabase pour sortir du repli |
| `GET /tasks/:id/events → 503 task_queue_persistent_store_required` | Worker + file Postgres absents | Lancer `npm run worker` sur base réelle (§8.1/§8.3) |
| `OPTIONS` sans `Access-Control-Allow-Origin` | Origine absente d'`ALLOWED_ORIGINS` | Ajouter l'origine de dev (B3) ; ne pas passer en `*` en production |
| ESLint rapporte des erreurs | Dette résolue en ronde 2 ; ne pas réintroduire | `npm run lint` doit rester 0/0 avant tout merge |
| Avertissement Vite « chunk > 500 kB » (B4) | Bundle JS 849,56 kB | Backlog : `manualChunks` + imports dynamiques ; non bloquant |
| `npm audit` liste des vulnérabilités (B6) | Lockfile ancien ; chaînes dev productives | `docs/backlog.md` P1/P2 : correctifs ciblés, zod v4 derrière couche, SDK Daytona 2.x |
| `favicon.ico` 404 corrigé | — | `public/favicon.svg` + balise `rel="icon"` servis (B5) ; ne pas revenir en arrière |
| Perte de données après redémarrage backend en dev | `dev-memory` volatile | Attendu ; ne pas exporter ce mode comme persistant ; utiliser Supabase pour la démo réelle |
| REA bloqué « requires Node.js >=22.23.4 » | Gate `runtime-admission.mjs` | Basculer sur Node 22.23.4 via fnm (§8.4) ; ne pas patcher le gate |

## 10. Checklist de mise en production (non exhaustive, dépend des éléments §8)

1. `NODE_ENV=production` ; trois variables Supabase présentes ; `DEV_STORAGE_MOCK=false` ; `DEV_BYPASS_ENABLED=false`.
2. CORS restreint ; `SANDBOX_PROVIDER` non `mock` (durcissement SEC-29) ; provider IA réel configuré.
3. Migrations appliquées ; RLS vérifiée ; politiques `insert/update` ajoutées (SEC-21).
4. Gates vertes : typecheck, 72/72 tests, build backend, lint 0/0, build frontend.
5. Secrets absents du dépôt (scan) ; redaction des logs ; `audit_logs` alimenté.
6. Recette UI sur navigateurs cibles ; backlog P1 sécurisé traité (`docs/backlog.md`).
