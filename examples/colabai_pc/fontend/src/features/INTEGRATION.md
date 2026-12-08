# Intégration des modules features (Ronde 2 — agent R2-C)

> Périmètre : **fichiers neufs uniquement** sous `src/features/**`. Aucun fichier
> existant (`App.tsx`, `store.tsx`, `api.ts`, composants `components/**`,
> `hooks/**`, `pages/**`) n'a été modifié par cet agent. L'intégration visuelle
> dans le shell existant est réalisée par R2-B (FE-Core) à partir de ce document.

## 1. Principes respectés

- **Additif strict** : chaque composant fonctionne sans modification du code
  existant et sans réseau ; les callbacks et props sont optionnels.
- **Honnêteté des états** : badge `Nécessite backend` / `Partiel` / `Local
  uniquement` / `Estimation` (`shared/HonestyBadge.tsx`) ; aucune donnée
  factice présentée comme réelle ; coûts marqués `estimation: true`.
- **Décorrélation** : les modules n'importent ni `@/lib/store`, ni des
  composants métier existants. Ils ne réutilisent que `@/lib/utils` (`cn`) et
  les primitives de `@/components/ui/*`.
- **Persistance additive** (aucune écriture sur la clé existante
  `colabai_state_v1`) :

| Clé locale | Module | Déteneur |
|---|---|---|
| `colabai_notifications_v1` | Centre de notifications | `notifications/useNotifications.ts` |
| `colabai_memory_v1` | Notes mémoire locales | `memory/MemoryPanel.tsx` |
| `colabai_onboarding_v1` | Visite guidée | `onboarding/useOnboardingTour.ts` |
| `colabai_focus_v1` | Mode concentration | `focus-mode/useFocusMode.ts` |

- **Accessibilité** : navigation clavier (flèches/Entrée/Échap dans la
  palette, Entrée/Espace sur les rangées), `aria-label`, `aria-pressed`,
  `role="dialog"`, cibles tactiles ≥ 36–44 px, `prefers-reduced-motion`
  respecté (`shared/usePrefersReducedMotion.ts`).
- **TypeScript strict** : `import type` partout, pas d'énum (unions de
  littéraux), aucune variable inutilisée. `npx tsc -b` : **0 erreur sur
  `src/features/**`** (les 6 erreurs résiduelles sont préexistantes dans
  `src/components/ui/*` et appartiennent au périmètre R2-B).

## 2. Tableau de montage rapide

| Lot | Composant principal | Montage recommandé dans l'existant | Dépendance backend |
|---|---|---|---|
| C1 | `CommandPalette` | Une seule instance au racine du shell (`App.tsx`) | Aucune en mode local ; les actions renvoient vers des handlers hôtes |
| C2 | `NotificationCenter` | Barre supérieure (à côté du solde crédits et de l'appel vocal) | Futur `GET /api/v1/notifications` (prop `serverItems` / `onFetch`) |
| C3 | `TasksCenterPanel` | Section dédiée du `RightPanel` (sous la zone Agents) ou panneau latéral | `GET /api/v1/tasks`, `POST /api/v1/tasks/:id/cancel` |
| C4 | `CheckpointsPanel` | `PreviewPanel` / section versions du projet | Routes versions/checkpoints (Module C) |
| C5a | `MemoryPanel` | `RightPanel`, onglet mémoire | Futur `project_memories` (Module B) |
| C5b | `BudgetPanel` | `SettingsDialog` section crédits ou `RightPanel` | `GET /api/v1/credits` (existant), `GET /api/v1/credits/transactions` (route existante, non appelée) |
| C6 | `OnboardingTour` | Une instance au racine du shell ; bouton de relance dans `SettingsDialog` | Aucune |
| C7 | `ExportConversationButton` | Menu du `Composer` ou barre d'outils du message courant | Aucune pour l'export local ; export ZIP serveur = Module N |
| C8a | `FocusModeToggle` | Barre supérieure | Aucune ; `focused` lu par le shell pour masquer panneaux |
| C8b | `ConversationSearch` | Emplacement de recherche de la `Sidebar` ou volet latéral | Local maintenant ; futur `GET /api/v1/search?q=` |

Import unifié :

```tsx
import {
  CommandPalette,
  NotificationCenter,
  TasksCenterPanel,
  CheckpointsPanel,
  MemoryPanel,
  BudgetPanel,
  OnboardingTour,
  ExportConversationButton,
  FocusModeToggle,
  ConversationSearch,
} from "@/features";
```

## 3. Fiches détaillées par lot

### C1 — Palette de commandes (`command-palette/`)

- **Exports** : `CommandPalette`, `useCommandPaletteShortcut`, types
  `PaletteActionHandlers`, `PaletteConversation`.
- **Props** (`CommandPaletteProps`) : `open?`, `onOpenChange?`,
  `conversations?: PaletteConversation[]`, `conversationsHeading?`, puis les
  callbacks `onNewChat`, `onOpenSearch`, `onOpenSettings`, `onToggleFocus`,
  `onExportCurrent`, `onToggleSidebar`, `onOpenConversation`.
- **Comportement** : Ctrl/Cmd+K global (hook interne, non conflictuel avec la
  saisie) ; navigation 100 % clavier via `cmdk` (`CommandDialog`,
  `CommandInput`, `CommandList`, `CommandItem`, `CommandShortcut`) ;
  `Échap` ferme via Radix. Une rangée n'apparaît que si son callback existe :
  pas de bouton sans action réelle.
- **Branchement type (R2-B)** :

```tsx
<CommandPalette
  onNewChat={actions.newConversation}
  onOpenSettings={() => setSettingsOpen(true)}
  onToggleFocus={() => focus.toggle()}
  onToggleSidebar={() => setSidebarOpen(v => !v)}
  onExportCurrent={handleExportCurrent}
  conversations={conversations.map(c => ({ id: c.id, title: c.title, preview: c.preview }))}
  onOpenConversation={openConversation}
/>
```

- **Backend** : aucun appel réseau. Réponse UX visée : raccourci global du
  module H (raccourcis), UX-03 (feedback au choix d'action), Q (navigation
  clavier).
- **Garde-fou** : ne pas désactiver le raccourci quand un champ de saisie
  classique est actif sauf à l'expliciter (Composer n'utilise pas Ctrl+K).

### C2 — Centre de notifications (`notifications/`)

- **Exports** : `NotificationCenter`, `useNotifications`, types
  `AppNotification`, `NotificationType`, `NOTIFICATION_TYPE_LABEL`.
- **Props** (`NotificationCenterProps`) : `serverItems?`, `onFetch?`,
  `pollIntervalMs?`, `onAction?`, `className?`.
- **Comportement** : cloche avec pastille du nombre de non-lus ; types
  `succès | info | avertissement | erreur` ; clic = marque-lu + callback de
  navigation ; « Tout marquer lu » ; suppression unitaire ; effacement du
  cache local ; état vide explicite ; badge honnête quand aucun item serveur.
- **Backend futur** : `GET /api/v1/notifications` (producteurs prévus :
  fin/échec de tâche `task-executor`, alerte budget, événements sécurité).
  `onFetch` + `pollIntervalMs` permettent un sondage 3–5 s sans nouveau
  paquet ; `serverItems` fusionne en tête sans effacer le cache local.
- **Branchement type** :

```tsx
<NotificationCenter
  serverItems={serverNotifications}
  onFetch={loadNotifications}
  pollIntervalMs={15000}
  onAction={(n) => n.refId && openTask(n.refId)}
/>
```

- **Réponses UX** : module M (pastille non-lues, liste persistante, types,
  action au clic), UX-03 (feedback des événements), UX-05 (lien vers tâche).

### C3 — Centre des tâches longues (`tasks-center/`)

- **Exports** : `TasksCenterPanel`, types `AgentTask`, `TaskStatus`,
  `TASK_STATUS_LABEL`.
- **Props** : `tasks?: AgentTask[] | null`, `loading?`, `backendAvailable?`,
  `onRefresh?`, `onCancel?`, `onOpen?`, `className?`.
- **Statuts** (alignés sur `agent_tasks`) : `pending | running | completed |
  failed | cancelled`, libellés français (« En attente / En cours / Réussie /
  Échouée / Annulée »).
- **États honnêtes** : `loading` → squelettes ; `backendAvailable === false` →
  bloc « Backend des tâches indisponible » ; `tasks = []` → « Aucune tâche
  longue pour le moment » ; aucune tâche factice.
- **Confirmation** : annulation via `AlertDialog` (annuler/reprendre) ;
  confirmation serveur attendue (refus 4xx si tâche non annulable) ; barre de
  progression `Progress` quand `progress` est fourni.
- **Backend** : `GET /api/v1/tasks`, `POST /api/v1/tasks/:id/cancel`,
  `GET /api/v1/tasks/:id` (routes backend existantes, non appelées par le FE
  actuel). `onCancel` doit appeler la route puis renvoyer la liste à jour.
- **Réponses UX** : UX-05 (TEST 7 : tâche retrouvable après changement de
  page), module I, UX-02 (échec lisible via `errorMessage`).

### C4 — Checkpoints / versions (`checkpoints/`)

- **Exports** : `CheckpointsPanel`, types `CheckpointEntry`,
  `CheckpointFileChange`.
- **Props** : `checkpoints?`, `loading?`, `backendAvailable?`, `onRestore?`,
  `className?`.
- **Comportement** : liste horodatée ; diff sommaire (fichiers modifiés,
  additions/suppressions) ; restauration derrière `AlertDialog` ; bouton
  désactivé avec titre explicite tant que `onRestore` est absent ; badge
  `Nécessite backend`.
- **Garde-fou cahier** : aucune copie locale de fichiers n'est présentée
  comme une sauvegarde serveur ; le message de confirmation précise que le
  serveur peut refuser (422/409) en verrouillage/conflit.
- **Backend futur** : routes `GET/POST /projects/:id/checkpoints`,
  restauration, diff (Module C ; extension-plan V1-2).
- **Réponses UX** : module C, H7 (reprise des opérations longues), UX-01
  (action destructive confirmée).

### C5 — Mémoire (`memory/`) et Budget (`budget/`)

#### C5a Mémoire projet
- **Exports** : `MemoryPanel`, types `MemoryEntry`, `MemoryStatus`,
  `MEMORY_STATUS_LABEL`.
- **Statuts** : `confirmed | hypothesis | obsolete | to_validate`.
- **Props** : `entries?` (injectées depuis le backend), `onDelete?`,
  `className?`.
- **Fonctionnement** : notes locales persistées `colabai_memory_v1` ;
  formulaire accessible (titre, contenu, statut) ; filtres par statut ;
  fusion avec `entries` serveur ; badge `Partiel` dès que des entrées
  serveur sont présentes.
- **Backend futur** : endpoints `project_memories` (Module B).

#### C5b Budget
- **Exports** : `BudgetPanel`, `MODEL_ESTIMATES`, types `BudgetTransaction`,
  `ModelEstimate`.
- **Props** : `credits?: number | null`, `ceiling?`, `transactions?`,
  `onTopUp?`, `loading?`, `className?`.
- **Honnêteté** : si `credits` n'est pas un nombre → « Solde serveur non
  connecté » ; la jauge est un plafond de comparaison local indicatif ;
  lignes modèles marquées `Estimation` (`estimation: true` dans
  `modelCosts.ts`) ; bouton de rechargement désactivé sans `onTopUp` et sans
  prétendre qu'un achat a réussi.
- **Backend** : `GET /api/v1/credits` (existant via `api.ts:getCredits`),
  `GET /api/v1/credits/transactions` (route existante, sans vue FE à ce
  jour) ; estimation serveur `GET /credits/estimate` à brancher plus tard.
- **Réponses UX** : UX-08 (plus aucun achat simulé présenté comme réel),
  module D, UX-03 (alerte seuil bas).

### C6 — Visite guidée (`onboarding/`)

- **Exports** : `OnboardingTour`, `useOnboardingTour`, `ONBOARDING_STEPS`,
  types `OnboardingState`, `TourStep`.
- **Props** (`OnboardingTourProps`) : `open?` (force pour « Revisiter »),
  `onSkip?`, `onFinish?`, `steps?`, `className?`.
- **Contenu** : 5 étapes (bienvenue, conversation, envoi, fichiers,
  paramètres) ; boutons `Passer la visite`, `Précédent`, `Suivant`,
  `Terminer la visite` ; indicateur de clics ; `Échap` = passer ; focus
  initial sur l'action principale ; `role="dialog"` `aria-modal`.
- **Persistance** : `colabai_onboarding_v1` (`{done, step, skipped}`) ; la
  reprise se fait à l'étape conservée ; `reset()` relance la visite depuis
  les paramètres.
- **Branchement type (relance)** :

```tsx
const tour = useOnboardingTour();
// Dans SettingsDialog :
<Button onClick={() => { tour.reset(); setOnboardingOpen(true); }}>
  Revisiter la visite
</Button>
<OnboardingTour open={onboardingOpen} onFinish={() => setOnboardingOpen(false)} />
```

- **Réponses UX** : module P (onboarding ignorable, reprenable), Q (focus,
  clavier, boutons larges).

### C7 — Export local (`export/`)

- **Exports** : `ExportConversationButton`, `exportConversation`,
  `buildConversationJson`, `buildConversationMarkdown`,
  `downloadTextFile`, `sanitizeForExport`, types `ExportMessage`,
  `ExportConversationMeta`.
- **Props** (`ExportConversationButtonProps`) : `title`, `messages:
  ExportMessage[]`, `model?`, `disabled?`, `className?`.
- **Sécurité** : `sanitizeForExport` supprime récursivement toute clé
  correspondant à `token|secret|password|api_key|authorization|credential|
  access_key|refresh_token` (garde-fou NR-18, TEST 9).
- **Honesty** : badge `Export local` ; mention visible que l'export complet
  du projet (ZIP, dépendances, checksum) relève du backend (Module N).
- **Fonctionnement** : deux actions `JSON` / `Markdown`, Blob téléchargé
  (anchor temporaire, URL révoquée), nom de fichier diacritique-épuré.
- **Backend futur** : `export_jobs` (formats `json|markdown|zip`, exclusion
  `.env`, SHA-256) — extension-plan V2-2.

### C8 — Mode concentration (`focus-mode/`) et recherche locale (`search/`)

#### C8a Focus mode
- **Exports** : `useFocusMode`, `FocusModeToggle`, `FOCUS_STORAGE_KEY`.
- **Props** (`FocusModeToggleProps`) : `focused?`, `onToggle?`,
  `className?` ; `aria-pressed`, libellé de l'action opposée.
- **Branchement** : le hook expose `focused` ; R2-B masque `Sidebar` et
  `RightPanel` quand `focused` est vrai, sans supprimer l'état existant.

#### C8b Recherche locale
- **Exports** : `ConversationSearch`, types `SearchableConversation`,
  `SearchResultItem`, `ConversationSearchProps`.
- **Props** : `conversations?`, `onSelect?(conversationId, messageId?)`,
  `placeholder?`, `className?`.
- **Comportement** : filtre titres + aperçus + contenus de messages ;
  résultats groupés « Conversations » / « Messages » ; extraits tronqués ;
  badge `Recherche locale` ; comptage de résultats ; état vide explicite.
- **Backend futur** : `GET /api/v1/search?q=` sur `project_files`,
  `project_versions`, `project_memories` (V1-7) ; la prop `conversations`
  reste la source locale hors ligne.

## 4. Endpoints de référence (aucun appel inventé dans les features)

| État | Route | Usage futur |
|---|---|---|
| Existant, déjà appelé | `POST /api/v1/chat/stream` (SSE) | Non modifié |
| Existant, déjà appelé | `GET /health` | Non modifié |
| Existant, déjà appelé | `GET /api/v1/credits` | `BudgetPanel.credits` |
| Existant, non appelé par le FE | `GET /api/v1/credits/transactions` | `BudgetPanel.transactions` |
| Existant, non appelé par le FE | `GET /api/v1/tasks`, `POST /api/v1/tasks/:id/cancel` | `TasksCenterPanel` |
| À créer (R2-A) | `GET /api/v1/notifications` | `NotificationCenter.serverItems` |
| À créer (R2-A) | checkpoints/restauration/diff (Module C) | `CheckpointsPanel` |
| À créer (R2-A) | `project_memories` (Module B) | `MemoryPanel.entries` |
| À créer (R2-A) | `GET /api/v1/search?q=` | au-delà de la recherche locale |
| À créer (R2-A) | `export_jobs` ZIP (Module N) | au-delà de l'export local |

## 5. Garde-fous de non-régression

1. Aucun import circulaire vers `@/lib/store` ; le shell existant reste
   source de vérité des conversations.
2. Toutes les clés `localStorage` sont préfixées `colabai_*_v1` et ne
   remplacement jamais `colabai_state_v1`.
3. Les composants rendent un état dégradé correct quand les props serveur
   sont absentes (`null` / `undefined`) : aucun crash hors réseau, aucun
   message d'erreur technique exposé à l'utilisateur.
4. Aucune suppression de fonction existante : les modules sont ajoutés,
   pas remplacés (règle NR du rapport 07 §10).
5. Les boutons sans handler sont masqués ou désactivés avec un titre
   explicite (pas de commande morte affichée).
6. `prefers-reduced-motion` : aucune animation automatique forte ; le hook
   partagé peut être utilisé par le shell pour les transitions des panneaux.
7. Aucun secret dans les exports locaux (`sanitizeForExport`).
8. Les estimations de coûts portent `estimation: true` et ne modifient pas le
   solde local.

## 6. Points d'attente pour R2-B (FE-Core)

1. Monter `CommandPalette` une seule fois ; brancher ses six callbacks sur
   les actions existantes (nouvelle conversation, ouverture paramètres,
   bascule latérale, focus, export, recherche).
2. Placer `NotificationCenter` dans la barre supérieure ; brancher
   `onFetch` dès que la route notifications existe ; sinon conserver le mode
   local avec badge honnête.
3. Alimenter `TasksCenterPanel` depuis un sondage `GET /api/v1/tasks` toutes
   les 3–5 s ; câbler `onCancel` vers `POST /api/v1/tasks/:id/cancel`.
4. Donner à `FocusModeToggle` le `focused` issu de `useFocusMode` et masquer
   latéraux et panneau droit sans changer le comportement par défaut.
5. Ajouter le bouton « Revisiter la visite » dans `SettingsDialog` et
   remonter `tour.reset()` / `open`.
6. Passer la conversation courante (titre + messages au format
   `ExportMessage`) à `ExportConversationButton` depuis le menu du Composer.
7. Renseigner `BudgetPanel.credits` depuis `getCredits` existant ; garder le
   bouton de rechargement désactivé tant que la route de paiement n'existe
   pas.
8. Vérifier au test manuel : Ctrl+K ouvrez/ferme la palette ; `Échap` ferme
   toutes les fenêtres modales nouvelles ; les cibles tactiles font ≥ 44 px
   sur mobile ; la navigation clavier ne reste pas enfermée dans un panneau.

## 7. Critères d'acceptation mesurables (repris du rapport 07)

- Un toast/retour apparaît après chaque action locale réussie ou échouée
  (bouton d'export, marque-lu, ajout de note) : état visible immédiat.
- Toute action destructive (annulation de tâche, restauration) demande une
  confirmation explicite avant exécution.
- Les fonctions sans backend portent un badge lisible « Nécessite backend »
  et un message d'état vide compréhensible.
- La recherche locale trouve un terme saisi dans un titre et dans un
  message, et l'entrée sélectionnée ouvre la conversation.
- La visite guidée est relançable depuis les paramètres et reprend à son
  étape après fermeture.
- Le mode concentration masque les panneaux secondaires et reste
  réactivable depuis la barre supérieure.
