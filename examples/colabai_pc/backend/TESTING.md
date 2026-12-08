# ColabAI — Guide de test minimal

Objectif : vérifier une seule chose — qu'une demande en langage naturel
produit réellement un fichier généré par un modèle IA, visible en base.
Rien d'autre (pas de frontend, pas de sandbox réelle, pas d'APK).

## 1. Setup (une fois)

```bash
npm install
cp .env.example .env
```

### Supabase (obligatoire — voir pourquoi dans la conversation)
1. Créer un projet gratuit sur https://supabase.com
2. SQL Editor → coller tout `supabase/schema.sql` → Run
3. Project Settings → API → copier `URL`, `service_role key`, et le
   `JWT Secret` (dans API → JWT Settings) dans `.env` :
   ```
   SUPABASE_URL=https://xxxx.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=eyJ...
   SUPABASE_JWT_SECRET=...
   ```

### Un provider de modèle (au choix, un seul suffit pour tester)

**Option A — ton proxy Gemini :**
```
GEMINI_PROVIDER_ENABLED=true
GEMINI_PROXY_BASE_URL=https://cbg-gemini-proxy.onrender.com
```

**Option B — un endpoint OpenAI-compatible :**
```
GENERIC_PROVIDER_ENABLED=true
GENERIC_PROVIDER_BASE_URL=https://...
GENERIC_PROVIDER_API_KEY=...
```

Les 5 agents de `src/core/agent-registry.ts` utilisent déjà
`providerId: "gemini"`. Si tu choisis l'option B (endpoint OpenAI-compatible),
remplace `providerId: "gemini"` par `providerId: "generic"` dans ce fichier
(5 occurrences, une par agent) — ou change `GENERIC_PROVIDER_ID=gemini`
dans `.env` pour que le provider générique réponde à l'id "gemini".

### Un utilisateur de test
Il faut un vrai utilisateur Supabase Auth pour obtenir un JWT :
1. Authentication → Users → Add user (email/mot de passe, confirmer sans email)
2. Récupérer un access token : Authentication → repasse par l'API
   `POST {SUPABASE_URL}/auth/v1/token?grant_type=password` avec
   `{"email":"...", "password":"..."}` et le header
   `apikey: <anon key, dans Project Settings → API>`
   → la réponse contient `access_token`, c'est ton `$TOKEN` ci-dessous.

## 2. Lancer

Deux terminaux :
```bash
npm run dev      # terminal 1 — API sur http://localhost:8080
npm run worker   # terminal 2 — exécute les tâches en file
```

## 3. Tester le scénario minimal

```bash
TOKEN="colle_ton_access_token_ici"
API="http://localhost:8080/api/v1"

# 1. Créer un projet
curl -s -X POST $API/projects \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Test compteur"}' | tee /tmp/project.json

PROJECT_ID=$(cat /tmp/project.json | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)
echo "PROJECT_ID=$PROJECT_ID"

# 2. Créer la tâche de génération (le vrai test)
curl -s -X POST $API/tasks \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d "{
    \"project_id\": \"$PROJECT_ID\",
    \"agent_role\": \"developer\",
    \"agent_id\": \"DEVELOPER_AGENT\",
    \"type\": \"generate\",
    \"input\": {\"objective\": \"Crée une page HTML simple avec un titre, un bouton et un compteur qui s'incrémente au clic\"}
  }" | tee /tmp/task.json

TASK_ID=$(cat /tmp/task.json | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)
echo "TASK_ID=$TASK_ID"

# 3. Suivre le statut (relancer cette commande toutes les ~5s)
curl -s $API/tasks/$TASK_ID -H "Authorization: Bearer $TOKEN" | python3 -m json.tool
```

Regarde `status` passer de `pending` → `running` → `completed` (ou
`failed`). Regarde aussi les logs du terminal 2 (`npm run worker`) —
c'est là que les vraies erreurs apparaîtront en clair.

## 4. Voir le résultat généré

Une fois `completed`, va dans Supabase → Table Editor → `project_files`.
Une ligne devrait exister avec `project_id` = ton `$PROJECT_ID`, une
`path` (probablement `index.html`), et `content` = le HTML généré par
le modèle. C'est la preuve que le chemin complet a fonctionné.

## Ce qui peut casser, et où regarder

| Symptôme | Cause probable | Où vérifier |
|---|---|---|
| `unknown_agent_id` à l'étape 2 | Le registre ne connaît pas `DEVELOPER_AGENT` | `src/core/agent-registry.ts` — vérifier l'orthographe exacte |
| Tâche reste `pending` indéfiniment | Le worker ne tourne pas ou plante au démarrage | Logs du terminal 2 |
| `failed` avec erreur `ModelClient non configuré` | Aucun provider actif | Vérifier `GENERIC_PROVIDER_ENABLED` / `GEMINI_PROVIDER_ENABLED` dans `.env`, et le couplage providerId mentionné en section 1 |
| `failed` avec erreur contenant `EMPTY_QUESTION`, `RATE_LIMITED`, etc. | Erreur remontée du proxy Gemini lui-même | Ce sont les codes d'erreur réels du proxy (voir `core/providers/gemini.ts`) |
| `failed` avec `réponse du modèle non-JSON` | Le modèle n'a pas respecté le format demandé | Normal au début — les modèles ne suivent pas toujours l'instruction JSON strict, c'est le point le plus fragile du système actuel (voir note à ce sujet) |
| Rien dans `project_files` malgré `completed` | La persistance a échoué silencieusement (best-effort) | Logs du worker : `persistance des fichiers générés échouée` |

## Le point le plus fragile à savoir avant de tester

Le format de réponse attendu du modèle est strict : un JSON exact
`{"summary": "...", "files": [{"path": "...", "content": "..."}]}`,
sans texte autour. Aucun provider actuel ne garantit ça nativement (pas de
JSON mode forcé) — on le demande par instruction dans le prompt système.
Selon le modèle réellement utilisé par ton proxy/provider, ça peut échouer
plus ou moins souvent au début. Si `failed` avec `réponse du modèle
non-JSON` revient systématiquement, c'est le signal qu'il faut soit changer
de modèle, soit renforcer le prompt — pas un bug de câblage.

---

## Additifs Round 2 — tests hors Supabase (repli de développement)

### Principe
Sans accès Supabase ni clé IA, on ne prétend à aucune persistance. Le mode
`DEV_STORAGE_MOCK=true` fournit un anneau mémoire volatil : chaque réponse
porte `storage:"dev-memory"` et `/health` expose `storage_mode` et
`supabase_configured`. En production (`NODE_ENV=production`), ce mode est
refusé au démarrage.

### Gates de vérification

```bash
npm run typecheck   # 0 erreur
npm test            # 58 tests verts (40 historiques + 18 additifs round2)
npm run build       # 0 erreur
```

### Fumée port 8090

```bash
PORT=8090 DEV_STORAGE_MOCK=true SANDBOX_PROVIDER=mock \
GENERIC_PROVIDER_ENABLED=false GEMINI_PROVIDER_ENABLED=false \
DEV_BYPASS_ENABLED=false npm run dev
```

Sondes attendues :

| Sonde | Attendu |
|---|---|
| `GET /health` | `200`, `storage_mode:"dev-memory"`, liste `providers.active` |
| `GET /api/v1/projects` sans `Authorization` | `401 missing_authorization` |
| `GET /health/models` sans provider actif | `503 dependency_unavailable` (`no_active_provider_configured`) — aucun appel sortant |
| `GET /api/v1/projects/:uuid/memory` (token JWT) | `200`, `storage:"dev-memory"` |
| `POST /api/v1/projects/:uuid/checkpoints` | `201` ; restauration sans `?confirm=true` → `422 confirmation_required` |
| `POST /api/v1/credits/estimate` | `200`, `estimation:true`, `charged:false` |
| `GET/PUT /api/v1/budgets/:uuid` | `200`, repli mémoire |
| `GET/POST /api/v1/notifications` | `200/201`, repli mémoire |
| `GET /api/v1/tasks/center` | `200`, compteurs zéro en repli |
| `GET /api/v1/tasks/:uuid/events` | `503 dependency_unavailable` (file Postgres requise) |
| `GET/POST /api/v1/audit/events` | `200/201`, repli mémoire marqué non persistant |
| `POST /api/v1/exports/projects/:uuid` | `201` ; le bundle téléchargé ne contient aucune valeur de clé secrète |

### Tests automatiques ajoutés (`src/__tests__/round2/`)

- `env-mock.test.ts` : bascule `DEV_STORAGE_MOCK` et verrou du bypass.
- `security-bypass.test.ts` : bypass ignoré sans flag, `alg:none` rejeté,
  `/health` enrichi, `/health/models` honnête sans provider, 401 sans token.
- `feature-routes.test.ts` : mémoire, checkpoints (422/confirm), estimation,
  budgets, notifications, recherche/export (redaction), centre des tâches,
  événements `503`, journal d'audit.
- `migration-file.test.ts` : aucune instruction destructive et présence des
  sept tables additives avec RLS.

### Migration additive
`supabase/migrations/0001_additive_extensions.sql` est rejouable (blocs
`DO` idempotents), sans `DROP TABLE`/`DROP POLICY`/`TRUNCATE`/`DROP COLUMN`,
et ne modifie pas `supabase/schema.sql`.
