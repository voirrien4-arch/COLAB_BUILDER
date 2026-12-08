# Guide utilisateur — Colab IA

> Application de création assistée : conversation streaming, pièces jointes et dessin, aperçu de projet, crédits, agents, et modules additifs (checkpoints, mémoire, budget, tâches, notifications, export, concentration, recherche, visite guidée).
> **Lecture des badges d'état** (règle d'honnêteté de l'application) :
> - **Disponible** : fonctionne immédiatement sur cette machine, sans service externe.
> - **Partiel** : fondation présente ; certaines données dépendent du backend connecté.
> - **Nécessite backend** : interface prête, données réelles en attente de Supabase / d'un fournisseur IA.
> - **Estimation** : chiffre indicatif, non débité.
> - **Local uniquement** : conservé dans le navigateur (`localStorage`), pas synchronisé entre appareils.
>
> Aucun achat ni aucun solde réel n'est simulé : les packs affichés hors connexion sont étiquetés locaux.

## 1. Démarrage rapide

### 1.1 Lancer l'application (développement local)

Deux processus sont nécessaires en mode recette :

```bash
# Terminal 1 — backend (port 8090 ; le 8080 est réservé par l'infrastructure)
cd backend
npm install --no-package-lock --registry=https://registry.npmjs.org
DEV_STORAGE_MOCK=true PORT=8090 npm run dev

# Terminal 2 — frontend (port 3000 fixé par vite.config.ts)
cd fontend
npm install --no-package-lock --registry=https://registry.npmjs.org
npm run dev
```

Puis ouvrir <http://localhost:3000/>. Indicateurs attendus :

- `/health` répond `200` avec `"storage_mode":"dev-memory"` tant que Supabase n'est pas configuré.
- `/health/providers` et `/health/models` répondent `503 no_provider_configured` quand aucun fournisseur IA n'est activé : la conversation reste utilisable en interface, la génération de réponse est alors indisponible (badge dédié).

> Installation propre hors recette : renseigner un vrai `.env` backend (voir `docs/administration.md`) ; le mode `dev-memory` ne doit pas être utilisé en production.

### 1.2 Premier écran

L'écran principal (route `/`) conserve la disposition d'origine :

1. **Barre latérale gauche** : conversations récentes, nouvelle conversation, épinglage local, recherche, bascule du panneau.
2. **Zone centrale (conversation)** : fil des messages, markdown rendu (GFM, blocs outils et quiz), zone de saisie.
3. **Panneau droit** : onglets dont tâches, checkpoints, mémoire et recherche selon la montage ; aperçu de projet et réglages y sont reliés.
4. **Barre supérieure** : solde de crédits, appels vocaux, notifications, mode concentration, raccourci palette, paramètres.

### 1.3 Visite guidée (onboarding)

- **Disponible (local)** : le premier affichage propose une visite de **5 étapes** (bienvenue, conversation, envoi de message, fichiers, paramètres).
- Actions possibles : `Précédent`, `Suivant`, `Terminer la visite`, `Passer la visite` ; `Échap` équivaut à « Passer ».
- La position est reprise (`colabai_onboarding_v1`) ; bouton de relance « Revisiter la visite » dans les paramètres.
- La visite est purement locale : aucun compte, aucune donnée n'est envoyée pour l'afficher.

## 2. Conversation (streaming)

### 2.7 Envoyer un message

- Zone de saisie multiligne ; envoi par `Entrée`, saut de ligne par `Maj+Entrée` (comportement historique conservé).
- Si aucun fournisseur IA n'est actif, l'interface affiche un état indisponible explicite au lieu d'un message factice.
- Arrêt de génération : bouton **Stop** (équivalent `AbortController`, NR-14) ; aucun message partiel n'est présenté comme terminé.

### 2.2 Flux streaming observable

Quand un fournisseur est actif, le flux SSE émet dans l'ordre : `agent_state`, `meta`, `token`, `done` (ou `error`). Le rendu respecte :

- Markdown avec tables et blocs (`ToolBlocks`, quiz) ;
- Blocage si solde insuffisant (`402 insufficient_credits`, bandeau « solde bas » conservé) ;
- Idempotence : une même clé `Idempotency-Key` ne dédouble pas la réservation de crédits (NR-18).

### 2.3 Voix (reconnaissance et synthèse)

- **Partiel navigateur** : Web Speech API (`lib/speech.ts`) ; overlay vocal conservé (`VoiceCallOverlay.tsx`).
- Si le navigateur refuse la reconnaissance (HTTPS requis, permissions absentes), le bouton reste visible avec un état de refus lisible ; aucune erreur technique brute n'est affichée.

## 3. Fichiers et dessin

- **Pièces jointes locales** : allowlist d'extensions, plafond **10 MiB** par fichier ; glisser-déposer global sur la fenêtre (NR-10) ; dessin (`user_drawing` au format dataUrl) depuis le canevas (NR-9).
- **Téléchargement / analyse** : l'analyse par fournisseur IA et le stockage Supabase des fichiers sont **Nécessite backend** ; les pièces jointes sont jointes à la conversation courante en local.
- **Aperçu (preview)** : route publique hors authentification, chemins assainis anti-traversée (`lib/paths.ts`), iframe `sandbox` (NR-6).

## 4. Palette de commandes (Ctrl/Cmd+K)

- **Disponible (local)** : raccourci global `Ctrl+K` (Windows/Linux) ou `⌘K` (macOS) ; navigation 100 % clavier (flèches, `Entrée`, `Échap`).
- Actions indexées : nouvelle conversation, recherche, paramètres, bascule panneau, mode concentration, export de la conversation courante, ouverture d'une conversation récente.
- Une action sans handler réel n'est pas affichée (règle `INTEGRATION.md §5`).
- Le champ de saisie de la conversation ne désactive pas le raccourci.

## 5. Notifications

- **Partiel** : cloche dans la barre supérieure avec pastille du nombre de non-lus ; types `succès | info | avertissement | erreur` ; clic = marquer lu ; « Tout marquer lu » ; suppression unitaire ; état « Aucune notification » explicite.
- Les alertes locales de conversation passent par les toasts (`sonner`). Le canal serveur (fin/échec de tâche, alerte budget, événement sécurité) attend `GET /api/v1/notifications` ; en l'absence de backend, le centre affiche un badge honnête et conserve le cache local (`colabai_notifications_v1`).

## 6. Centre des tâches longues

- **Partiel / Nécessite backend** : panneau `TasksCenterPanel` dans le panneau droit ; statuts traduits :
  `En attente | En cours | Réussie | Échouée | Annulée`.
- États fournis : squelettes de chargement, état vide « Aucune tâche longue pour le moment », bloc « Backend des tâches indisponible » quand l'API répond 503 ; annulation derrière confirmation (`AlertDialog`).
- Le worker d'exécution n'est pas démarré en mode recette : la liste reste vide par honnêteté, jamais peuplée de tâches fictives.

## 7. Checkpoints, mémoire et budget (modules C, B, D)

### 7.1 Checkpoints / versions

- **Partiel** : `CheckpointsPanel` liste les checkpoints horodatés et le diff sommaire (fichiers modifiés, ajouts/suppressions) ; la restauration demande une confirmation explicite.
- Côté serveur : création 201, restauration refusée par `422 confirmation_required` sans le paramètre `confirm=true`, puis `200 restored:true` ; le diff est consultable.
- Tant que la persistance Supabase est absente, les données vivent dans le repli mémoire du process (volatil) : le badge « Nécessite backend » l'indique.

### 7.2 Mémoire projet

- **Partiel** : `MemoryPanel` avec statuts `confirmé | hypothèse | obsolète | à valider`, filtres par statut, formulaire accessible (titre, contenu, statut).
- Les notes locales sont conservées dans `colabai_memory_v1` ; la fusion avec les entrées serveur se fait quand la route mémoire est branchée.

### 7.3 Budget et crédits

- **Partiel** : `BudgetPanel` ; solde serveur non connecté → message « Solde serveur non connecté » (jamais de chiffre inventé).
- Jauge indicative locale ; lignes de coût modèles marquées **Estimation** (`estimation:true`) ; le bouton de rechargement reste désactivé sans backend de paiement réel.
- Côté backend : budgets par projet (`monthly_limit`, seuils d'alerte 80 % et 95 %) ; `POST /credits/estimate` renvoie `estimation:true, charged:false` — aucune réservation de débit pour une estimation.
- Le débit réel passe par les RPC `reserve_credits / commit_credits / release_credits` (NR-2) ; les packs affichés hors ligne sont étiquetés locaux.

## 8. Export local (module N partiel)

- **Disponible (local)** : bouton d'export dans le menu du compositeur ; deux formats : **JSON** et **Markdown**.
- Le téléchargement produit un Blob (ancre temporaire, URL révoquée) ; nom de fichier sans caractère diacritique gênant.
- **Sécurité** : `sanitizeForExport` supprime récursivement toute clé correspondant à `token`, `secret`, `password`, `api_key`, `authorization`, `credential`, `access_key`, `refresh_token` (aucun secret dans le fichier exporté).
- L'export complet du projet (ZIP, dépendances, checksum, historique) relève du backend et reste marqué « Export projet (serveur) » ; l'export local ne prétend pas le remplacer.

## 9. Mode concentration et recherche locale

- **Concentration — Disponible (local)** : bascule avec `aria-pressed` ; masque les panneaux latéraux sans supprimer leur état ; persistance `colabai_focus_v1` ; respect de `prefers-reduced-motion`.
- **Recherche — Partiel (local)** : filtre titres, aperçus et contenus des conversations ; résultats groupés « Conversations / Messages », extraits tronqués, nombre de résultats, état vide explicite, badge « Recherche locale ». La recherche serveur sur les fichiers et mémoires attend `GET /api/v1/search?q=`.

## 10. Verrouillage PIN

- **Disponible (local, fondation renforcée)** : écran `LockScreen` au démarrage lorsque le verrouillage est activé.
- Le PIN n'est jamais stocké en clair : hash PBKDF2-SHA-256, 150 000 itérations, 256 bits, sel aléatoire (`lib/security.ts`).
- Auto-verrouillage conservé ; la révocation serveur de sessions (SEC-17) reste en backlog (voir `docs/backlog.md`).
- Oubli du PIN : le verrou est local à ce navigateur ; aucun serveur ne peut le réinitialiser (politique documentée dans les réglages).

## 11. Routes secondaires

L'application conserve son écran principal sur `/` ; des routes additives sont exposées avec un état honnête :

| Route | Contenu | Badge affiché |
|---|---|---|
| `/tasks` | Page d'attente du centre des tâches (client prêt, backend absent) | `nécessite-backend` |
| `/notifications` | Page d'attente du canal serveur | `nécessite-backend` |
| `/settings` | Renvoi vers les réglages du shell ; page dédiée en attente | `partiel` |

Bouton « Retour à la conversation » sur chaque page d'attente.

## 12. Limites visibles et ne pas confondre

| Fonctionnalité | Ce qui est vrai aujourd'hui | Ce qui n'est pas encore vrai |
|---|---|---|
| Persistance conversation | `localStorage` (`colabai_state_v1`) + modules additifs locaux | Base Supabase réelle, multi-appareils |
| Génération de réponse | Interface et contrat SSE prêts | Appel fournisseur réel sans clé IA |
| Sandbox / exécution | Bac à sable `mock` factice (exitCode simulé) | Daytona / e2b réel |
| Tâches en arrière-plan | Routes et panneau prêts, worker prêt dans le code | File Postgres + worker lancé |
| Export | JSON/Markdown local redacté | ZIP serveur, import GitHub, réimport validé |
| Mobile | 16/16 assertions viewport 375 px ; responsive | Appareil Android réel, clavier physique, performances device |
| Solde crédits | RPC de réservation/débit/retour prêtes ; estimation non débitante | Paiement réel, historique synchronisé, packs débités |

## 13. Raccourcis et accessibilité (résumé)

| Action | Raccourci / propriété |
|---|---|
| Palette de commandes | `Ctrl+K` / `⌘K` ; `Échap` ferme |
| Arrêt génération | Bouton Stop (AbortController) |
| Navigation palette | Flèches haut/bas + `Entrée` |
| Cibles tactiles | ≥ 36–44 px sur mobile |
| Mouvement | `prefers-reduced-motion` respecté ; mode concentration |
| Thème | Clair / sombre / système conservé (`store.tsx`) |

## 14. Dépannage utilisateur rapide

| Symptôme | Cause probable | Action |
|---|---|---|
| « Backend des tâches indisponible » | Route répond 503 sans base | Voir `docs/administration.md` (prérequis Supabase) ; l'état est normal en `dev-memory` |
| `503 no_provider_configured` | Aucune clé fournisseur IA | Activer `GENERIC_PROVIDER_ENABLED` / `GEMINI_PROVIDER_ENABLED` avec des clés valides |
| Aucune conversation après actualisation en production | Clé locale effacée / sans base | En `dev-memory` les données ne survivent pas au redémarrage : brancher Supabase |
| Styles de polices absents en production bloquée par CSP | CSP restrictive | Vérifier la CSP additive (`index.html`) et l'hébergement des polices |
| Notifications vides malgré la cloche | Canal serveur absent ; cache local seul | Comportement attendu ; le badge l'indique |

> Pour les aspects serveur (variables d'environnement, ports, sécurité, recette) : `docs/administration.md`. Pour l'architecture et les contrats : `docs/developpeur.md`. Pour le plan résiduel : `docs/backlog.md`.
