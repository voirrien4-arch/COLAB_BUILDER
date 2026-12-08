# Backlog priorisé — Colab IA (P0 → P3)

> Sources : `docs/extension-plan.md` (V0→V4, DAG §2), `docs/security-hardening.md §5` (SEC-01…30), `reports/08-qa-round3.md §8` (bugs B1…B8), `reports/01-architect-audit.md §5–§6` (modules A→R et contrats), `reports/03-backend-audit.md §10`.
> Règle de lecture : tout item dépendant d'un service externe porte sa dépendance dans la colonne correspondante ; aucune livraison ne simule la persistance ou l'exécution réelle. Priorités :
> - **P0** — stabilisation immédiate, sécurité à chaud, bugs locaux sans externe (finir la base de recette verte et honnête).
> - **P1** — V1/V2 réels branchés sur Supabase + productivité (M, N, E, L, J léger, D5).
> - **P2** — V3 collaboration, identité, dette de dépendances structurante.
> - **P3** — V4 avancé, maintenance, améliorations long terme.

Colonnes : **Module DOCX** · **Description** · **Dépendance externe** · **Critère d'acceptation** · **Vague** · **Ordre de dépendance** (réf. DAG `extension-plan.md §2`).

## P0 — Stabilisation, sécurité à chaud et bugs locaux

| # | Module | Description | Dépendance externe | Critère d'acceptation | Vague | Ordre dépendance |
|---|---|---|---|---|---|---|
| P0-1 | B7 / I | Étendre le repli lecture de `db/storage.ts` à `GET /api/v1/projects` pour une cohérence 503 honnête uniforme | Aucune (local) | Liste projets en `dev-memory` retourne 503 `dependency_unavailable` sans 500 ; test `projects-availability.test.ts` couvre le cas | V0 fin | Après B1 corrigé (`13f8a20`) |
| P0-2 | B4 / K | Découpage du bundle Vite : `manualChunks` (react, éditeur, features) et imports dynamiques des modules lourds | Aucune (local) | Build EXIT 0 ; chunk principal < seuil 500 kB sans régression des imports ; audit `build` consigné | V0–V4 | Indépendant ; ne bloque aucun contrat |
| P0-3 | SEC-01 | Restreindre le bypass `X-Dev-Mode` à origine locale (referer/hôte localhost) ; journaliser tout bypass utilisé | Aucune | Rejet non-local même avec flag ; log d'audit sur bypass ; test dédié | V0 | Postérieur au kill-switch déjà traité |
| P0-4 | SEC-02 | JWT : `issuer`, `audience`, `email_verified === true`, `token_use === "access"` | Documentation Supabase | Tests `alg:none`, mauvaise signature, expiration, audience erronée → 401 ; flux historique conservé | V1 | Dépend de Supabase Auth (P2-1) pour production ; socle de validation local possible avant |
| P0-5 | SEC-03 / SEC-15 | Câbler `hashPinWithPbkdf2` (150 000 itérations, sel) dans `store.tsx` ; compteur d'échecs avec temporisation ; brancher `redactSecrets` sur les logs UI | Aucune | PIN jamais en clair dans `localStorage` ; après N échecs, temporisation ; journaux FE sans secret | V1 | Coordination FE-Core ; utilitaire déjà présent `lib/security.ts:40` |
| P0-6 | SEC-05 | Protéger `/health/providers` et `/health/models` par `requireAuth` dès qu'un provider est actif ; `/health` minimal public conservé | Aucune | Réponse vide 503 pour anonymes quand provider actif ; `/health` reste publique | V1 | Indépendant |
| P0-7 | SEC-08 | Instrumenter `recordAuditEvent` sur : rejets 401 répétés, `credits.reserve_failed`, `task.cancel`, `project.delete`, `checkpoint.restore`, `budget.updated` | Supabase pour persistance (best-effort sinon) | Chaque action critique produit un événement `audit_logs` (ou repli best-effort) ; aucun secret dans le corps | V1 | Après migration `0001` appliquée |
| P0-8 | SEC-09 | CORS : refuser `ALLOWED_ORIGINS=*` en production ; `methods` et `allowedHeaders` explicites (dont `Idempotency-Key`) | Aucune | Démarrage production échoue sur wildcard ; OPTIONS documentés ; B3 (127.0.0.1:3000) conservé en dev | V1 | — |
| P0-9 | SEC-10 | `keyGenerator` du rate-limit dérivant de `userId` quand disponible, sinon IP | Aucune | Limites ciblées `/chat/stream` (20/min) et `/tasks/generate` (10/min) par utilisateur ; global 100/min conservé | V1 | — |
| P0-10 | SEC-11 | CSP de réponse minimale (`default-src 'none'` pour l'API) ; `object-src 'none'` ; iframe preview : retirer `allow-same-origin` ou sous-domaine dédié | Choix d'hébergement preview | Preview isolée ; entêtes vérifiés par test ; CSP additive `index.html` conservée | V1–V2 | Après SEC-09 |
| P0-11 | SEC-12 | Migration additive `unique (user_id, key)` sur `idempotency_keys` ; filtres `eq("user_id", userId)` dans `checkIdempotency/recordIdempotencyResult` | Migration Supabase | Pas de fuite de clé entre comptes ; NR-18 conservée ; test utilisateur A/B | V1 | Après migration en base réelle |
| P0-12 | SEC-13 | Bornes Zod : taille max `dataUrl`, nombre max d'attachements, `model.max(64)`, query `project_id` uuid | Aucune | 400 `invalid_body` sur entrée hors borne ; contrats FE inchangés | V1 | — |
| P0-13 | SEC-14 | `SUPABASE_JWT_SECRET: z.string().min(32)` avec message Zod clair au démarrage | Aucune | Démarrage refusé sur secret court en production ; message explicatif | V1 | — |
| P0-14 | SEC-18 | `WIPE_DATA` : retirer `colabai_auth_token` (et clés sensibles locales) ; confirmation journalée | Aucune | Purge complète des identifiants locaux ; audit de l'action | V1 | Coordination FE-Core |
| P0-15 | SEC-19 | Désactiver les packs locaux dès `creditsSynced` ; étiquette « solde local hors connexion » | Aucune | Aucun achat local affiché comme débité en mode connecté ; estimation `estimation:true` conservée | V1 | Après V1-4 budget |
| P0-16 | SEC-21 | Politiques RLS `insert/update` additives `with check (auth.uid() = user_id)` ; scan CI anti-secrets (`gitleaks`/équivalent) | Pipeline CI, Supabase | Toute écriture marginale refusée hors propriétaire ; CI verte sans secret | V1 | Après migration `0001` |
| P0-17 | SEC-26 | Placer `GET /api/v1/chat/providers` sous `requireAuth` (réponse vide pour anonymes si garde douce) | Aucune | Anonyme → 401 ou liste vide non exploitable ; `api.ts:241` adapté | V1 | — |
| P0-18 | SEC-28 / SEC-30 | Bannière UI « configuration de développement / dépendance manquante » ; étendre la couverture de tests par route nouvelle | Aucune | Bannière visible en `dev-memory` ; tout nouveau contrat a son test node:test ; NR-19 maintenu | V1 | Chaque route V1 accompagnée |
| P0-19 | SEC-29 | `env.ts` : production avec `SANDBOX_PROVIDER=mock` → `process.exit(1)` explicite | Aucune | Aucun démarrage production en mode mock ; message clair | V1 | — |
| P0-20 | V1-6 / H1 | Autosave explicite : statuts `enregistré / enregistrement / échec / non synchronisé` ; brouillons conservés ; conversations persistées en table additive | Supabase (tables `conversations`/`chat_messages`) | TEST 8 : modification, rechargement, brouillon retrouvé ; statut visible ; NR-11 conservé | V1 | Après T-1 (base) ; précède V4-2 hors-ligne |

## P1 — V1 réel branché + V2 productivité

| # | Module | Description | Dépendance externe | Critère d'acceptation | Vague | Ordre dépendance |
|---|---|---|---|---|---|---|
| P1-1 | C (TEST 1) | Checkpoints persistés en base ; snapshot avant correction (`chain.ts:19`) et avant `runNewPath` ; restauration validée propriétaire | Supabase (`project_checkpoints`) | TEST 1 : sauvegarde, modification multi-fichiers, restauration ; 422 sans confirmation ; 403 hors propriétaire ; diff consumable | V1 | V1-1 migration ; après P0-11 |
| P1-2 | B (TEST 2) | Mémoire projet structurée persistée : statuts confirmé/hypothèse/obsolète/à valider, source/date/auteur ; injection dans le contexte agent | Supabase (`project_memory_entries`) | TEST 2 : décision enregistrée, nouvelle conversation, récupération ; modification/suppression douce | V1 | Migration ; avant recherche V1-7 |
| P1-3 | D (TEST 3) | Budgets plafond/seuils appliqués au débit (`reserve_credits`) ; alertes 80 %/95 % ; estimation pré-exécution sans débit | Supabase (`project_budgets`, `credit_transactions`) | TEST 3 : plafond → `402 budget_exceeded` ; alerte créée ; estimation non débité ; NR-2 conservé | V1 | Migration ; avant notifications V2-1 |
| P1-4 | I (TEST 7) | Worker lancé sur file Postgres ; `task_events` alimentés ; centre FE avec polling 3–5 s ; annulation confirmée | Supabase + worker process | TEST 7 : tâche suivie après changement de page ; événements sans secret ; 503 remplacé par données réelles quand worker actif | V1 | Migration + base ; précède M V2-1 et F V4-1 |
| P1-5 | E / TEST 4 | Recherche serveur `/api/v1/search?q=` sur `project_files`, `project_versions`, `project_memory_entries`, `prompt_files` ; recherche locale conservée en repli | Supabase | TEST 4 : terme retrouvé dans conversation, fichier et projet ; résultats non autorisés exclus ; badge « local » hors base | V1 | Après P1-1/P1-2 |
| P1-6 | M (V2-1) | Producteurs de notifications : fin/échec de tâche (`task-executor.ts`), alerte budget, événements sécurité ; préférences de masquage | Supabase (`notification_items`) ; P1-3/P1-4 | Pastille non lues ; clic ouvrant la ressource ; aucune notification pour tâche désactivée ; route `GET /notifications` alimentée | V2 | Dépend P1-4, P1-3 |
| P1-7 | N (TEST 9, export) | `export_jobs` servis : formats `json|markdown|zip`, exclusion `.env`/secrets, checksum SHA-256 ; intégrité vérifiable | Supabase ; stockage fichiers | TEST 9 : export, intégrité (checksum), réimport sans perte de métadonnées ; redaction `export.ts` étendue au ZIP | V2 | Dépend P1-1 (source cohérente) |
| P1-8 | N (V2-3, import structure) | `import_jobs`, validation, plafond 20 Mo (cahier import ; 300 Mo pour Git en P2) ; pas d'exécution automatique | Supabase, stockage | Import JSON/Markdown → brouillon projet ; entrées sensibles rejetées ; job traçable | V2 | Après P1-7 |
| P1-9 | A2/A3 (V2-5) | Tables `pins`, `workspaces` additives ; reprise multi-appareil | Supabase | Épinglé visible sur autre session ; tri par favori conservé | V2 | Après T-1 base |
| P1-10 | L (V2-6) | Table `templates` + page `pages/Templates.tsx` ; création depuis un projet sans copie de secrets | Supabase | Application d'un template crée un projet vierge sans erreur ; aucun secret dans la copie | V2 | Après routeur V1-0 (en place) |
| P1-11 | J (V2-7) | Centre de diagnostic léger : agrégats `/health/*`, `provider_calls`, file de tâches ; état par service | Supabase (lecture) | Vue « opérationnel / dégradé / désactivé » sans fausse promesse ; badge `désactivé` sans clé | V2 | Après P1-4 |
| P1-12 | D5 (V2-9) | Comparateur de coûts/vitesse à partir de `provider_calls` ; étiquette « estimation » | Données provider réelles | Classement affiché sans promesse tarifaire ; `recharts` (déclaré) utilisé | V2 | Après P1-3 |
| P1-13 | H7 (V2-8) | Mode concentration : état persistant local puis serveur ; masquage sans perte du fil | Optionnel serveur | Bascule stable après rechargement ; NR conversation conservée | V2 | Fonction locale déjà livrée ; branchement serveur ici |
| P1-14 | E (V2-4, complément) | Actions de la palette reliées aux endpoints serveur (recherche, export, navigation tâches) | Routes P1-1…P1-7 | Toute action de la palette a un effet réel explicite ; aucune commande morte affichée | V2 | Après P1-5/P1-7 |

## P2 — V3 collaboration, identité, dette structurante

| # | Module | Description | Dépendance externe | Critère d'acceptation | Vague | Ordre dépendance |
|---|---|---|---|---|---|---|
| P2-1 | R / T-5 | Identité réelle : `POST /api/v1/auth/signup|login|refresh|logout` ; table `auth_sessions` (device, IP, `last_seen_at`, `expires_at`, `revoked_at`) ; secret JWT séparé du `service_role` | Supabase Auth | `requireAuth` sur flux réel ; `POST /sessions/:id/revoke` ; repli `X-Dev-Mode` interdit en production ; SEC-04/SEC-17 traités | V3 | Préalable de G, partage, feedback |
| P2-2 | G / TEST 6 | Membres et rôles : `project_members`, `invitations` ; rôles `owner|editor|commenter|viewer` ; RLS étendue | Supabase Auth | TEST 6 : invitation, rôle limité, restrictions vérifiées (lecture seule viewer) ; 403 hors propriétaire/contributeur | V3 | Après P2-1 |
| P2-3 | G (V3-3) | Commentaires et mentions liés projet/fichier/tâche ; notification sur mention (P1-6) | P2-1, P1-6 | Annotation au bon emplacement ; mention notifiée ; suppression propriétaire | V3 | Après P2-2, P1-6 |
| P2-4 | G/F (V3-4) | Approbations humaines : statut `needs_approval` ; `POST /tasks/:id/approve` avant fusion/publication | P1-4, P2-2 | Action destructive bloquée sans approbation d'un rôle autorisé ; audit de l'approbation | V3 | Après P1-4 |
| P2-5 | G/R (V3-5) | Partage preview signé : lien court (JWT dédié), expiration, révocation ; CSP conservée | P2-1, table `share_links` | Lien sans signature refusé ; expiration honorée ; bouton Révoquer effectif (SEC-20) | V3 | Après P2-1 |
| P2-6 | N / parcours D | Import dépôt Git (public/privé) en job asynchrone ; limite **300 Mo** ; progression ; token jamais en clair | Service Git, Supabase, stockage | Parcours D exécuté sur dépôt public ; progression lisible ; limite appliquée ; secret chiffré au repos (SEC-23) | V3 | Après P1-8, P2-1 |
| P2-7 | G/R / parcours E | Connecteurs : table `connections`, test de connexion, `POST /:id/revoke` avec suppression effective du token | P2-1, chiffrement au repos | Parcours E : connecter, tester, révoquer ; accès confirmé supprimé (SEC-16/17/20) | V3 | Après P2-1 |
| P2-8 | B6 / SEC-07, SEC-25 | Dette npm : correctifs ciblés `follow-redirects`, `lodash`, `fast-uri`, `fastify` ; migration `zod` v4 derrière couche de compatibilité ; évaluation `@daytona/sdk@2.x` sur branche isolée | Recette de non-régression, lockfile stable | `npm audit` sans high productif ; build/tests/lint verts après migration ; aucune breaking introduite en production | V2–V3 | Ne doit pas bloquer P0 ; verrouiller le lockfile d'abord |
| P2-9 | SEC-04 | Jeton d'accès en cookie `httpOnly` posé par le backend, ou stockage éphémère avec expiration ; endpoint de déconnexion révoquant | Supabase Auth (P2-1) | Aucun jeton lisible par le JS navigateur ; déconnexion efface la session serveur | V3 | Après P2-1 |
| P2-10 | SEC-22 | Bornes de bonus à l'inscription, détection de répétition, alerte `audit_logs` sur débit inhabituel | Supabase Auth réel | Pas de bonus répété détectable ; événement d'anomalie produit | V3 | Après P2-1, P1-3 |
| P2-11 | SEC-24 | Noyau `pyKernel` exécuté en Web Worker avec `terminate()` ; badge « démonstration locale » ; bascule vers sandbox backend | Sandbox branché (P3-?) | Aucun `new Function` sur le thread principal ; arrêt possible ; repli marqué | V3–V4 | Indépendant de l'auth ; gating par sandbox |

## P3 — V4 avancé, maintenance, mobile réel

| # | Module | Description | Dépendance externe | Critère d'acceptation | Vague | Ordre dépendance |
|---|---|---|---|---|---|---|
| P3-1 | F / TEST 5 | Workflows déterministes : tables `workflows`, `workflow_runs` ; blocs déclencheur/condition/action/agent/validation/result ; exécution par jobs persistants | P1-4, P2-4, base réelle | TEST 5 : créer, déclencher, vérifier résultat réel + historique (entrées/sorties/erreur/durée/relance) ; pas d'élévation de permission | V4 | Après P1-4 et P2-4 |
| P3-2 | H2 (V4-2) | Hors-ligne partiel : cache local des ressources critiques, file d'attente d'envoi, indicateur de connectivité | P1-20 (persistance conversations) | Réutilisable après coupure ; reprise sans doublon via idempotence (NR-18) | V4 | Après autosave serveur P0-20 |
| P3-3 | K (V4-3) | Galerie design system : page bibliothèque, variantes/états documentés ; montage progressif des 43 primitives inutilisées | Aucune | Composant documenté ; aucune dépendance orpheline ajoutée sans usage ; B4 amélioré (P0-2) | V4 | Après B4 |
| P3-4 | O (V4-4) | Table `feedback` ; widget discret avec contexte (route, modèle, statut) ; statut de traitement simple | P2-1 | Envoi lié à l'utilisateur ; aucun secret dans le contexte | V4 | Après P2-1 |
| P3-5 | P (V4-5) | Onboarding renforcé : conseils contextuels, modes débutant/avancé, reprise de progression | Local + base optionnelle | Parcours non bloquant ; progression stockée ; tour relançable (déjà disponible localement) | V4 | Indépendant ; enrichissement |
| P3-6 | Q (V4-6) | Accessibilité finale : navigation clavier complète, focus visible, contraste ≥ 4.5:1, cibles ≥ 44 px, alternatives non colorielles | Audit outil (`impeccable detect http://localhost:3000`) | Audit WCAG 2.2 manuel des parcours critiques ; score Impeccable remonté au-dessus de la barre « Bon » ; 16/16 conservé | V4 | Continu ; fin après fonctionnalités stables |
| P3-7 | J/D5 (V4-7) | Diagnostic approfondi exportable : santé providers, coûts, échecs de tâches, détection de boucles (D8) ; rapport sans secret | P1-11, P3-1 | Rapport généré et exportable ; aucun secret ; boucles répétées signalées | V4 | Après P3-1 |
| P3-8 | R / parcours C (V4-8) | Builds APK réels : branchement de `apk_builds` via worker isolé ; table enfin alimentée | Daytona (ou sandbox réel), P3-1 | Parcours C : tâche agent observée en événements réels, résultat et reprise vérifiés ; build hors process API | V4 | Après sandbox réel P3-9 |
| P3-9 | Sandbox | Clé Daytona configurée (`SANDBOX_PROVIDER=daytona`) ; refus `mock` en production (SEC-29) ; alternative e2b évaluée ; nettoyage expiré (worker planifié) | Clé Daytona, API joignable | Création/arrêt réel de sandbox ; exécution de commandes ; `mock` jamais utilisé en prod | V3–V4 | Préalable P3-8 et parcours B/C/D/E réels |
| P3-10 | TEST 10 / parcours F | Recette mobile sur appareil/émulateur Android réel : clavier physique, envoi de fichier natif, performances | Appareil Android ou émulateur | TEST 10 vert sur device ; responsive 375 px conservé (déjà 7/7 en repli viewport) | V4 | Après P3-6 |
| P3-11 | Maintenance | Retraits justifiés de dépendances mortes mesurées au départ (`framer-motion`, `date-fns`, `@hookform/resolvers`, `next-themes`, primitives non montées) après confirmation d'usage | Aucune | `npm ls` sans dépendance inutile ; bundle allégé ; aucun comportement hérité retiré (NR) | V4 | Après B4 ; jamais en ronde additive sans audit d'usage |
| P3-12 | B2 (tables orphelines) | Décision documentée pour `domains`, `subscriptions`, `usage_logs`, `apk_builds` : alimenter ou retirer proprement (retrait hors ronde additive) | Supabase, modules concernés | Chaque table orpheline a un sort explicite (usage actif ou suppression planifiée en migration destructive approuvée) | V3–V4 | Après P2-1/P3-8 |
| P3-13 | SEC-16 | Soit MFA réelle Supabase, soit badge explicite « double vérification non active » ; chiffrement d'historique au repos via WebCrypto (clé dérivée du PIN) | Supabase MFA (optionnel) | Aucune fonctionnalité de sécurité suraffichée ; brique `security.ts` utilisée si chiffrement local | V3–V4 | Après P2-1 |

## Notes de couverture externe (items non chiffrables sans prérequis)

- **T5 automatisation (TEST 5)** : blocée tant que le moteur F (P3-1) et l'exécuteur IA réel (clé fournisseur) ne sont pas en place.
- **T6 collaboration (TEST 6)** : blocée par Supabase Auth réel (P2-1) et les tables membres (P2-2).
- **Persistance conversation multi-appareils** : repli local `colabai_state_v1` conservé ; la table serveur relève de P0-20/P1-2.
- **Paiement crédits** : hors périmètre documenté ; aucun contrat de paiement fourni ; les packs restent étiquetés locaux (SEC-19, P0-15).
- **Données non retrouvées dans les sources de la phase finale** à signaler plutôt qu'inventer : détail chiffré par dimension du score Impeccable après corrections (seul le score initial 12/20 et les axes corrigés sont documentés) ; décompte exact des 26 décisions ventilé par agent (le total EXISTANT 10 / ACTIVER 3 / ÉCART 13 est vérifié dans `04-tools-audit.md §4`) ; contenu brut des 22 journaux outils non reproduit ici (index dans `04-tools-audit.md §6`).

## Ordre de réalisation conseillé (croisement DAG)

1. **P0-1…P0-20** : base verte, sécurité à chaud, autosave serveur dès la base disponible.
2. **P1-1 → P1-5** (C, B, D, I, recherche) sur migration `0001` appliquée ; puis **P1-6…P1-14** (M, N, favoris, templates, diagnostic, coûts, palette).
3. **P2-1 → P2-7** (identité, membres, commentaires, approbations, partage, Git, connecteurs) ; **P2-8…P2-11** dette et durcissement.
4. **P3-1 → P3-13** workflows, hors-ligne, design system, feedback, a11y finale, diagnostic, APK, Android réel, maintenance.

Chaque vague se termine par : `npm test` vert, `lint` 0/0, builds 0, Playwright 16/16 conservé, `git diff --diff-filter=D` vide, NR-1…NR-20 reconduites.
