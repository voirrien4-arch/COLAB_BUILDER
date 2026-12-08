# Plan d'exécution additif — Colab IA, vagues V0 → V4

- **Références de cadrage :** `reports/01-architect-audit.md` (constats et contrats), `docs/architecture-map.md` (flux existants).
- **Principe :** ajouter une couche modulaire au-dessus de l'existant ; ne jamais supprimer de route, composant, table ou comportement (NR-1…NR-20 du rapport d'audit §8).
- **État des fonctions :** `disponible` · `partiel` · `nécessite backend` · `désactivé` (selon la règle d'or du cahier : jamais une fonction sans backend réel présentée comme opérationnelle).
- **Périmètre de la ronde 1 :** audit + planification uniquement ; aucune écriture `src/` dans cette ronde.

## 1. Prérequis transverses (bloquants à traiter en début de V0/V1)

| # | Prérequis | Déblocage | Bloque | Preuve |
|---|---|---|---|---|
| T-1 | Vraies clés Supabase (`SUPABASE_URL`, `SERVICE_ROLE_KEY`, `JWT_SECRET`) | Fichier `.env` local (ignoré) ; repli tests factices en attendant | Toute écriture réelle en base ; persistance conversations ; TEST 2/3/7 | `env.ts:25-27,105` |
| T-2 | Clé fournisseur IA (`GENERIC_PROVIDER_*` ou `GEMINI_PROXY_*`) | Activation dans `.env` ; validation par `scripts/test-models.mjs` | Génération réelle, chaîne de tâches, démonstration parcours C | `env.ts:53,78` ; `chat.ts:140` |
| T-3 | Clé Daytona (optionnelle mais recommandée pour TEST 7 réel) | `SANDBOX_PROVIDER=daytona` + `DAYTONA_API_KEY` | Exécution réelle des agents ; builds APK | `env.ts:100-104` ; `daytona-provider.ts` |
| T-4 | Routeur FE réel (introduction additive : l'écran actuel devient `/`) | `App.tsx` gagne `<Routes>` ; `main.tsx` conserve `BrowserRouter` | Centre des tâches, notifications, templates, palette | `main.tsx:3,9` ; absence de `<Routes>` vérifiée |
| T-5 | Authentification réelle (signup/login, émission JWT, sessions) | Routes `/api/v1/auth/*` additifs ; écran FE | Collaboration V3, partage propriétaire, alertes sécurisées | `auth.ts:48,87` ; token jamais écrit côté FE |
| T-6 | Migration additive `0001` validée en environnement de recette | Fichier dédié `supabase/migrations/0001_additive_*.sql` (schéma au rapport §6.8) | C, B, D, I, M, N | `schema.sql` (référence immuable) |
| T-7 | `npm install` côté `fontend` (0 entrée observée) | Recette de build avant les tests UI | TEST 10, recette visuelle | `fontend/node_modules` vide à l'audit |

**Repli de développement (documenté, non trompeur) :** si T-1/T-2/T-3 ne sont pas fournis, les modules correspondants sont livrés en `nécessite backend` : contrats, schémas, tests unitaires mousses, maquettes d'état « non connecté » ; aucune donnée fictive persistée en base.

## 2. Dépendances entre tâches (DAG additif)

```
T-6 migration 0001 ─┬─► C checkpoints (V1) ──► N export (V2)
                    ├─► B mémoire (V1) ──────► TEST 2 ; recherche globale (V1, TEST 4)
                    ├─► D budgets (V1) ───────► TEST 3 ; alertes M (V2)
                    └─► I tâches (V1) ────────► M notifications (V2)

T-4 routeur (V1 début) ─┬─► page Centre des tâches (I, TEST 7)
                       ├─► page Notifications (M, V2)
                       ├─► page Templates (L, V2)
                       └─► palette E (V2)

T-5 identité (V3 début) ─► G collaboration (TEST 6) ─► partage preview signé, commentaires, rôles
                          └─► connecteurs/révocations (parcours E)

C + B + I (V1) ─► F workflows (V4, TEST 5) : un automate orchestre des checkpoints et tâches existantes
D (V1) ─► D5 comparateur modèles (V2/V4) sur données provider_calls
I + M (V2) ─► F approbations humaines (V3) avant fusion/publication
```

Règle de séquencement : **jamais de tâche V2/V3/V4 sans la validation de sa dépendance V1** ; chaque vague se termine par le rapport de non-régression (TEST 11).

## 3. Plan par vague

### V0 — Stabilisation (protéger l'existant)

**Objectif du cahier :** audit, correction des régressions, instrumentation d'erreurs, feature flags ; condition de livraison : aucun changement visible destructif.

| Tâche | Responsable (matrice §7 audit) | Contenu additif | Dépendance | Critère d'acceptation |
|---|---|---|---|---|
| V0-1 Rapports d'audit (ronde 1) | Architecte | `reports/01-architect-audit.md`, `docs/architecture-map.md`, `docs/extension-plan.md` | — | Les trois livrables existent et sont cités par la recette |
| V0-2 Clés d'ignore complétées | BE-Core / FE-Shell | `.gitignore` racine + compléments additifs ; vérification `.env`, `*.local`, `node_modules` | — | `git check-ignore` vert sur les familles ; aucun secret suivi |
| V0-3 Instrumentation des erreurs FE | FE-Shell | Nouveau `lib/errorReport.ts` (utilise `sonner` déjà déclaré, à monter sans casser l'écran) : qualifie 401/402/403/503/réseau ; libellés FR | — | Aucune régression du rendu actuel ; message explicite sur `503 no_provider_configured` |
| V0-4 Feature flags légers | FE-Shell | `lib/flags.ts` (clé locale `colabai_flags_v1`, surcouche `import.meta.env.VITE_*`) ; tous les nouveaux modules derrière un défaut `off` | — | Un flag `off` retire le module sans toucher au code existant |
| V0-5 Recette des tests backend | BE-Core | Maintenir les 5 fichiers de tests au vert ; ajouter des tests autour des contrats §6 sans modifier l'existant | T-1 minimal (variables factices) | `npm test` et `npm run typecheck` (`strict: true`) sans erreur |
| V0-6 Non-régression documentée | Qualité | Exécuter la checklist NR-1…NR-20 (audit §8) ; consigner les résultats dans `reports/logs/` | V0-5 | Chaque NR a un statut vert/écart documenté |
| V0-7 Recette manuelle des parcours A–F existants | Qualité | Compte rendu par parcours avec état réel (connecté/local/non applicable) | V0-3 | Aucune fonction héritée ne disparaît (TEST 11) |

**Sortie de V0 — bilan attendu :**
- Livrées : instrumentation, flags, recette de tests, rapports.
- Partielles : état de santé exposé (`/health` déjà branché, `App.tsx:43`).
- Bloquées par backend : tout ce qui exige persistance réelle (T-1/T-2).
- Contrats API ajoutés en V0 : aucun endpoint (phase de protection).
- Migrations V0 : aucune.
- Non-régression : NR-1…NR-20 vertes ou écarts connus.

### V1 — Protection (éviter pertes et coûts imprévus)

**Objectif du cahier :** autosave, checkpoints, restauration, comparaison, mémoire projet, budgets, recherche globale, centre des tâches. Condition : backend ou persistance réelle disponible (T-1, T-6) ; routeur introduit en tête de vague (T-4).

| Tâche | Module(s) | Contrat (audit §6) | Dépendance | Critère d'acceptation / Test cible |
|---|---|---|---|---|
| V1-0 Routeur additif | P0-4 | `App.tsx` : route `/` = shell actuel inchangé ; routes réservées `/tasks`, `/memories`, `/budgets` | T-7 | L'ancien écran est pixelistiquement identique ; navigation directe par URL |
| V1-1 Migration `0001` | C, B, D, I, M, N | Tables §6.8 (nouvelles uniquement, RLS alignée sur `schema.sql:24`) | T-1 | Migration appliquée sur recette ; `schema.sql` d'origine intacte (aucun DROP) |
| V1-2 Checkpoints + restauration + diff | C1–C6 | §6-C : 8 endpoints ; snapshot avant `runNewPath` (`task-executor.ts:181`) et avant corrections (`chain.ts:19`) | V1-1 | **TEST 1** : sauvegarde, modification multi-fichiers, restauration ; `422` sans confirmation ; propriétaire seul (`403` sinon) |
| V1-3 Mémoire projet structurée | B1–B4, B5 partiel | §6-B : 5 endpoints ; statuts `confirmed/hypothesis/obsolete/to_validate` ; traçabilité source/date/auteur | V1-1 | **TEST 2** : décision enregistrée, nouvelle conversation, récupération ; modification/suppression douce opérable |
| V1-4 Budgets, estimations, alertes | D1–D3, D6, D8 partiel | §6-D : budgets CRUD, `GET /credits/estimate`, alertes ; contrôle dans la transaction `reserve_credits` | V1-1 | **TEST 3** : plafond atteint → `402 budget_exceeded` ; alerte créée ; estimation affichée avant envoi sans débit réel |
| V1-5 Centre des tâches longues | I | §6-I : `/tasks/center`, `/tasks/:id/events` ; page FE + polling 3–5 s ; sorties statut/erreur/annulation | V1-1, V1-0, T-3 si possible | **TEST 7** : lancer une tâche, changer de page, suivi réel conservé ; journaux sans secrets (filtre clés/env) |
| V1-6 Autosave explicite | H1, TEST 8 | Brouillons de conversation et préférences avec statuts `enregistré/enregistrement/échec/non synchronisé` ; persistance serveur pour les conversations (table additive) | T-1 | **TEST 8** : modification, rechargement, brouillon retrouvé ; état de synopsis visible |
| V1-7 Recherche globale | A4 partiel, TEST 4 | Endpoint `/api/v1/search?q=` sur `project_files`, `project_versions`, `project_memories`, `prompt_files` ; index local pour conversations non synchronisées, marqué « local » | V1-3, V1-2 | **TEST 4** : terme retrouvé dans conversation, fichier et projet ; résultats non autorisés exclus |
| V1-8 Non-régression NR + tests module | Tous | Nouveaux tests node:test pour chaque route V1 ; ré-exécution des 5 fichiers existants | toutes | TEST 11 vert ; `app.test.ts`, `gemini.test.ts`, `resilient.test.ts`, `paths.test.ts`, `mock-provider.test.ts` conservés |

**Sortie de V1 — bilan attendu (format cahier §26) :**
- Livrées : C (checkpoints/restauration/diff), B (mémoire), D (budgets/estimations/alertes), I (centre des tâches), H1 (autosave), recherche globale.
- Partielles : B5 (compression de contexte à affiner), D6 (historique détaillé à enrichir), D8 (détection de boucles à étendre aux appels répétés).
- Bloquées par backend : fonctionnalités exigeant Daytona réel (V1-5 sans clé = `nécessite backend`, UI affichée avec badge).
- Contrats API : 8 (C) + 5 (B) + 7 (D) + 3 (I) + 1 (search) ; tous listés avec schémas Zod au rapport §6.
- Migrations : `0001_additive_*.sql` uniquement.
- Tests : TEST 1, 2, 3, 7, 8, 4 + TEST 11.
- Fichiers touchés selon matrice §7 de l'audit (aucun fichier exclusif modifié par deux agents).

### V2 — Productivité (réduire les manipulations)

**Objectif du cahier :** command palette, workspaces, favoris, notifications, templates, diagnostic, mode concentration, export.

| Tâche | Module(s) | Contrat / conception | Dépendance | Critère d'acceptation |
|---|---|---|---|---|
| V2-1 Notifications | M | §6-M : table + 5 endpoints ; producteurs : fin de tâche (`task-executor.ts` après `complete_task:417`/`fail_task:445`), alerte budget (V1-4), sécurité | V1-5, V1-4 | Pastille non lues ; clic ouvrant la ressource ; préférences de masquage ; aucune notification pour tâche désactivée |
| V2-2 Export du projet | N (export), TEST 9 | §6-N : `export_jobs`, formats `json|markdown|zip` ; exclusion `.env`/secrets ; checksum SHA-256 | V1-2 (source cohérente) | **TEST 9 (export)** : export, intégrité vérifiée, réimport sans perte de fichiers/métadonnées ; avertissement dépendances manquantes |
| V2-3 Import (structure) | N (import) | `import_jobs`, validation, 20 Mo max, pas d'exécution automatique | V2-2 | Import JSON/Markdown réussi en brouillon projet ; entrées sensibles rejetées |
| V2-4 Palette de commandes | E | `cmdk` déjà déclaré (jamais importé) ; Ctrl/Cmd+K ; actions + recherche globale V1-7 | V1-0, V1-7 | Lancement d'action depuis le clavier ; navigation au clavier ; aucun conflit de raccourci existant |
| V2-5 Favoris serveur + workspaces légers | A2, A3 | Tables `pins`, `workspaces` additives ; reprise multi-appareil | T-1 | Projet/agent/fichier épinglé visible sur autre session ; tri par favori conservé |
| V2-6 Galerie de templates | L | Table `templates` + page `pages/Templates.tsx` ; création depuis un projet (copie métadonnées, jamais de secrets) | V1-0 | Application d'un template crée un nouveau projet vierge sans erreur |
| V2-7 Centre de diagnostic léger | J | Agrégation `/health/*` (`health.ts:19,23,53`), `provider_calls` (`measuring-provider.ts:155`), file de tâches ; état par service | V1-5 | Vue « tout opérationnel / dégradé / désactivé » sans fausse promesse ; badge `désactivé` quand pas de clé |
| V2-8 Mode concentration | H7 | Masquage des panneaux secondaires, état persistant local/serveur | V1-0 | Bascule sans perte du fil de conversation |
| V2-9 Comparateur visuel de coûts | D5 | Lecture agrégée de `provider_calls` (coût estimé, TTFT, durée) ; pas de promesse tarifaire fournisseur | V1-4 | Classement affiché, étiquette « estimation » |

**Sortie de V2 :** livrées M, N (export/import), E, A2/A3 serveur, L, J (léger), H7, D5 ; partielles : templates enrichis plus tard ; bloquées : connexions externes (connecteurs V3). TEST 9 exécuté. Non-régression NR-1…NR-20 reconduite.

### V3 — Collaboration (travailler à plusieurs)

**Objectif du cahier :** invitations, rôles, commentaires, mentions, approbations, partage sécurisé. Condition : système d'identité et permissions étendu (T-5).

| Tâche | Module(s) | Contrat additif | Dépendance | Critère d'acceptation |
|---|---|---|---|---|
| V3-1 Identité et sessions | R, T-5 | Routes `POST /api/v1/auth/signup|login|refresh|logout` ; JWT signé serveur ; table `sessions` ; secret de vérification séparé du `service_role` | T-1 | `requireAuth` reprend le flux réel ; le repli `X-Dev-Mode` est désactivé en production via flag (V0-4) |
| V3-2 Membres et rôles | G | Tables `project_members`, `invitations` ; rôles `owner|editor|commenter|viewer` ; politiques RLS étendues | V3-1 | **TEST 6** : inviter un membre, rôle limité, restrictions vérifiées (lecture seule pour viewer) |
| V3-3 Commentaires et mentions | G | `project_comments` liés projet/fichier/tâche ; notifications V2-1 sur mention | V3-2, V2-1 | Annotation visible au bon emplacement ; mention notifiée |
| V3-4 Approbations humaines | G, F partiel | Statut `needs_approval` avant fusion/publication/déploiement ; endpoint `POST /tasks/:id/approve` | V1-5, V3-2 | Une action destructive est bloquée sans approbation d'un rôle autorisé |
| V3-5 Partage sécurisé du preview | G, R | Lien signé à expiration courte (JWT dédié) ; CSP conservée (`preview.ts:56`) | V3-1 | Lien sans signature refusé ; expiration honorée |
| V3-6 Import dépôt Git (parcours D) | N, connecteurs | Import async (job `import_jobs`) ; limite 300 Mo (cahier parcours D) ; progression ; jamais de secret de dépôt en clair | T-1, V2-3 | Parcours D exécuté sur dépôt public ; progression lisible ; limite appliquée |
| V3-7 Connecteurs et révocation (parcours E) | G, R | Table `connections` ; `POST /:id/revoke` ; suppression effective des tokens stockés | V3-1 | Parcours E : connecter, tester, révoquer, confirmer la suppression de l'accès |

**Sortie de V3 :** TEST 6 + parcours D + parcours E verts ; toute action destructive exige une confirmation (cahier « opérations destructives »).

### V4 — Avancé (différenciation)

**Objectif du cahier :** workflows visuels, hors ligne partiel, Design System, feedback, onboarding, diagnostic approfondi. Condition : infrastructure événementielle et jobs.

| Tâche | Module(s) | Contrat additif | Dépendance | Critère d'acceptation |
|---|---|---|---|---|
| V4-1 Workflows déterministes | F, TEST 5 | Tables `workflows`, `workflow_runs` ; blocs déclencheur/condition/action/agent/validation humaine/result ; exécution par jobs persistants | V1-5, V3-4 | **TEST 5** : créer un workflow, le déclencher, vérifier un résultat réel + historique (entrées/sorties/erreur/durée/relance) ; aucune élévation de permission |
| V4-2 Hors ligne partiel | H2 | Cache local des ressources critiques, file d'attente d'envoi, indicateur de connectivité | V1-6 | Réutilisable après coupure ; reprise sans doublon (idempotence `idempotency.ts:22`) |
| V4-3 Design system exposé | K | Page bibliothèque composants (les 10 utilisés + montage contrôlé des 43 restants au fil des besoins) ; jetons de thème centralisés | V2-6 | Composant documenté avec variantes et états ; aucune dépendance orpheline ajoutée sans usage |
| V4-4 Feedback | O | Table `feedback` ; widget discret avec contexte (route, modèle, statut) | V3-1 | Envoi lié à l'utilisateur ; statut de traitement simple |
| V4-5 Onboarding guidé | P | Visite ignorée, reprise possible, conseils contextuels, modes débutant/avancé | V2-4 | Parcours suivi sans bloquer l'usage ; progression stockée |
| V4-6 Accessibilité finale | Q | Navigation clavier complète, focus visible, contraste ≥ 4.5:1, alternatives non colorielles, cibles ≥ 44 px | toutes vagues | Audit WCAG 2.2 manuel des parcours critiques ; TEST 10 mobile Android |
| V4-7 Diagnostic approfondi | J, D5 | Rapport exportable : santé providers, coûts, échecs de tâches, boucles détectées (D8) | V2-7, V4-1 | Rapport généré sans secret ; export du rapport possible |
| V4-8 Builds réels APK (si Daytona) | R, parcours C | Branchement `apk-builder.ts:17,27` sur un worker de builds ; table `apk_builds:179` enfin alimentée | T-3 | Parcours C : tâche agent observée en événements réels, résultat et reprise vérifiés |

**Sortie de V4 :** TEST 5, TEST 10, TEST 11 (régression complète) ; parcours A–F couverts en recette réelle ou marqués `nécessite backend` avec repli explicite.

## 4. Matrice module → vague → test obligatoire

| Module (audit §5) | Vague cible | Test cahier | Statut initial (audit) |
|---|---|---|---|
| A1–A4 | V2 (A2/A3), V1 partiel A4 | TEST 4 (recherche) | Manquant / Partiel |
| B1–B5 | V1 | TEST 2 | Partiel (B5) / Manquant |
| C1–C7 | V1 | TEST 1 | Partiel (C7) / Manquant |
| D1–D8 | V1 (D1–D3, D6, D8), V2 (D5, D9 UI), V4 (D8 renforcé) | TEST 3 | Partiel / Manquant |
| E | V2 | — | Manquant |
| F | V4 | TEST 5 | Manquant |
| G | V3 | TEST 6 | Manquant |
| H1 | V1 | TEST 8 | Partiel |
| H2 | V4 | — | Manquant |
| H3–H5, H7 | V2 (H7), V4 (H3/H5 au besoin) | — | Manquant |
| H6, H8 | Conservés + enrichis V2 | — | Partiel |
| I | V1 | TEST 7 | Partiel (backend) |
| J | V2 (léger), V4 (approfondi) | — | Partiel |
| K | V4 | — | Partiel |
| L | V2 | — | Manquant |
| M | V2 | (TEST 7 complété par notifications) | Manquant |
| N | V2 (export/import) | TEST 9 | Manquant |
| O | V4 | — | Manquant |
| P | V4 | — | Manquant |
| Q | V4 (recette continue) | TEST 10 | Partiel |
| R | V3 (identité), durci dès V0 (ignore/secrets) | Parcours E | Partiel |

Parcours du premier cahier : **A** conversation (V1 persistance), **B** fichiers (V1–V2 pièces jointes + import), **C** agents (V1 worker, V4 builds réels), **D** GitHub (V3), **E** connecteurs (V3), **F** mobile (V4 TEST 10, recette continue dès V1).

## 5. Définition de « terminé » pour chaque fonction (cahier §27)

Un module n'est déclaré terminé que si :
1. Contrat documenté (entités, permissions, endpoints, événements, erreurs, limites) — voir audit §6.
2. Tests fonctionnels du test cible exécutés et verts sur recette réelle (ou marqués `nécessite backend` si clés absentes).
3. Tests de sécurité : `403` hors propriétaire, rejet des chemins `..`, absence de secret dans les journaux/export, idempotence conservée (NR-18).
4. Test de non-régression : NR-1…NR-20 reconduites (TEST 11).
5. État explicite dans l'UI : `disponible` / `partiel` / `nécessite backend` / `désactivé` ; aucune donnée fictive présentée comme persistante.
6. Fichiers modifiés listés (matrice d'audit §7) ; aucune suppression de fichier/route/composant existant.

## 6. Risques suivis en continu

| Risque | Atténuation additive |
|---|---|
| Double vérité de crédits (local/serveur) | V1-4 : l'UI affiche la source du solde ; le débit local ne sert que d'optimiste et est toujours resynchronisé (`useChat.ts:200`) |
| Restauration présentée comme réelle sans sauvegarde base | V1-2 : checkpoint = fichiers uniquement ; message explicite si aucune sauvegarde de données (garde-fou cahier) |
| Sandbox mock interprété comme exécution réelle | Badge `désactivé` tant que T-3 absent ; tests du mock restent des tests unitaires |
| Dépendances FE inutilisées gonflant le bundle | V4-3 : montage progressif des composants `ui/` ; retraits soumis à justification, jamais en ronde 1 |
| Conflits d'édition parallèle | Matrice de propriété audit §7 ; fichiers exclusifs (`App.tsx`, `store.tsx`, `api.ts`, `app.ts`, `routes/index.ts`) à un seul agent |
| Régression du streaming chat (NR-1) | Tout changement de `chat.ts`/`aiEngine.ts` exige la recette SSE des cinq événements existants |

## 7. Backlog bloqué par l'extérieur (à ne pas inventer)

- Persistance multi-appareil des conversations (T-1) — repli : `localStorage` marqué local.
- Génération IA réelle (T-2) — repli : UI en attente de provider, `503 no_provider_configured` affiché honnêtement (`chat.ts:140`).
- Exécution sandbox réelle et APK (T-3) — repli : mock explicite (`mock-provider.ts:49`).
- Paiement crédits — hors périmètre ; les packs restent une simulation locale tant qu'un contrat de paiement n'est pas fourni.
