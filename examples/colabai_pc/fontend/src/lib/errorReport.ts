// ColabAI — Cartographie des erreurs backend en messages FR compréhensibles.
// Chaque code HTTP / code applicatif est traduit en un message utilisable,
// avec un indicateur de possibilité de réessai. Aucune donnée fictive :
// on décrit l'échec réel, on ne le maquille pas en succès.

export interface ErrorFriendly {
  title: string;
  description: string;
  retryable: boolean;
  code: string;
}

const STATUS_MESSAGES: Record<number, { title: string; description: string; retryable: boolean }> = {
  400: {
    title: 'Requête invalide',
    description: 'Le serveur a refusé la requête : certaines données sont invalides.',
    retryable: false,
  },
  401: {
    title: 'Session expirée',
    description: 'Votre session ne permet pas cet accès. Reconnectez-vous puis réessayez.',
    retryable: false,
  },
  402: {
    title: 'Crédits insuffisants',
    description: 'Le solde serveur est trop bas pour cette action.',
    retryable: false,
  },
  403: {
    title: 'Accès refusé',
    description: 'Vous n’avez pas les droits nécessaires pour cette ressource.',
    retryable: false,
  },
  404: {
    title: 'Ressource introuvable',
    description: 'La ressource demandée n’existe pas ou a été supprimée.',
    retryable: false,
  },
  409: {
    title: 'Conflit ou action déjà en cours',
    description: 'Une opération similaire est déjà en cours, ou l’action n’est plus applicable.',
    retryable: true,
  },
  422: {
    title: 'Données non acceptées',
    description: 'Certaines données ne respectent pas le format attendu par le serveur.',
    retryable: false,
  },
  429: {
    title: 'Trop de requêtes',
    description: 'Vous envoyez trop de requêtes trop vite. Patientez quelques secondes puis réessayez.',
    retryable: true,
  },
  500: {
    title: 'Erreur interne du serveur',
    description: 'Le serveur a rencontré une erreur inattendue. Réessayez dans un instant.',
    retryable: true,
  },
  502: {
    title: 'Service indisponible',
    description: 'Le modèle IA répond mal. Réessayez dans un instant.',
    retryable: true,
  },
  503: {
    title: 'Service temporairement indisponible',
    description: 'Aucun modèle IA n’est configuré ou disponible côté serveur pour le moment.',
    retryable: true,
  },
};

const CODE_MESSAGES: Record<string, { title: string; description: string; retryable: boolean }> = {
  network_error: {
    title: 'Connexion impossible',
    description: 'Impossible de joindre le serveur ColabAI. Vérifiez votre connexion réseau puis réessayez.',
    retryable: true,
  },
  no_body: {
    title: 'Réponse vide',
    description: 'Le serveur a renvoyé une réponse vide. Réessayez.',
    retryable: true,
  },
  insufficient_credits: {
    title: 'Crédits insuffisants',
    description: 'Le solde serveur est trop bas pour poursuivre cette conversation.',
    retryable: false,
  },
  unauthorized: {
    title: 'Authentification requise',
    description: 'Connectez-vous pour accéder à cette fonctionnalité.',
    retryable: false,
  },
  forbidden: {
    title: 'Accès refusé',
    description: 'Cette action n’est pas autorisée pour votre compte.',
    retryable: false,
  },
  not_found: {
    title: 'Ressource introuvable',
    description: 'La ressource demandée est introuvable côté serveur.',
    retryable: false,
  },
  project_not_found: {
    title: 'Projet introuvable',
    description: 'Le projet associé n’existe pas ou ne vous appartient pas.',
    retryable: false,
  },
  invalid_body: {
    title: 'Données invalides',
    description: 'Les données envoyées au serveur sont incomplètes ou mal formatées.',
    retryable: false,
  },
  generation_already_running: {
    title: 'Génération déjà en cours',
    description: 'Une génération de projet est déjà en cours sur ce compte. Attendez sa fin.',
    retryable: false,
  },
  task_not_cancellable: {
    title: 'Tâche non annulable',
    description: 'La tâche a déjà démarré et ne peut plus être annulée.',
    retryable: false,
  },
  no_provider_configured: {
    title: 'Modèle non configuré',
    description: 'Aucun fournisseur de modèle IA n’est configuré sur ce serveur.',
    retryable: true,
  },
  catalog_fetch_failed: {
    title: 'Catalogue indisponible',
    description: 'La liste des modèles n’a pas pu être récupérée depuis le fournisseur.',
    retryable: true,
  },
  internal_error: {
    title: 'Erreur serveur',
    description: 'Une erreur interne est survenue côté serveur. Réessayez plus tard.',
    retryable: true,
  },
  stream_error: {
    title: 'Erreur de diffusion',
    description: 'Le flux de la réponse a été interrompu. Réessayez pour obtenir la suite.',
    retryable: true,
  },
};

/**
 * Traduit un code HTTP / applicatif en message FR utilisable par les toasts
 * et les blocs d’erreur d’interface. `rawMessage` est utilisé en dernier
 * recueil uniquement s’il s’agit d’un texte sûr (erreurs serveur connues).
 */
export function describeApiError(
  status: number | null,
  code: string,
  rawMessage?: string
): ErrorFriendly {
  const byCode = CODE_MESSAGES[code];
  const byStatus = status ? STATUS_MESSAGES[status] : undefined;
  const base = byCode || byStatus;

  if (base) {
    return {
      title: base.title,
      description: rawMessage && rawMessage.length <= 160 ? rawMessage : base.description,
      retryable: base.retryable,
      code,
    };
  }
  return {
    title: 'Erreur inattendue',
    description: rawMessage && rawMessage.length <= 160
      ? rawMessage
      : `Une erreur inattendue est survenue (${status ?? 'réseau'} · ${code}).`,
    retryable: status ? status >= 500 : true,
    code,
  };
}
