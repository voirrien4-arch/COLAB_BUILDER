/**
 * Module D — comparaison indicative de modèles. Ces lignes sont des repères
 * d'estimation affichés côté client ; elles portent `estimation: true` et ne
 * constituent pas un tarif facturé : le débit réel vient du serveur
 * (`GET /api/v1/credits`, transaction `reserve_credits`).
 */

export interface ModelEstimate {
  id: string;
  label: string;
  speedLabel: string;
  /** Coût indicatif par message, en crédits estimés. */
  creditsPerMessage: number;
  bestFor: string;
  estimation: true;
}

export const MODEL_ESTIMATES: ModelEstimate[] = [
  {
    id: "turbo",
    label: "ColabAI Turbo",
    speedLabel: "Rapide",
    creditsPerMessage: 1,
    bestFor: "Questions courtes, brouillons, recherches locales",
    estimation: true,
  },
  {
    id: "standard",
    label: "ColabAI Standard",
    speedLabel: "Équilibré",
    creditsPerMessage: 3,
    bestFor: "Rédaction, analyse de fichiers, code courant",
    estimation: true,
  },
  {
    id: "avance",
    label: "ColabAI Avancé",
    speedLabel: "Approfondi",
    creditsPerMessage: 6,
    bestFor: "Générations longues, projets multi-fichiers",
    estimation: true,
  },
];
