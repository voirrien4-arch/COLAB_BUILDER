import type { Settings } from '@/types';

// Catalogue et coûts indicatifs locaux des modèles. Les coûts réels sont
// déterminés côté serveur (reserve_credits) ; ces valeurs servent seulement
// d'estimation d'interface, affichée comme telle.
export const MODEL_LABELS: Record<Settings['model'], string> = {
  'colabai-turbo': 'ColabAI Turbo',
  'colabai-pro': 'ColabAI Pro',
  'colabai-reasoning': 'ColabAI Reasoning',
};

export const MODEL_COSTS: Record<Settings['model'], number> = {
  'colabai-turbo': 1,
  'colabai-pro': 2,
  'colabai-reasoning': 3,
};
