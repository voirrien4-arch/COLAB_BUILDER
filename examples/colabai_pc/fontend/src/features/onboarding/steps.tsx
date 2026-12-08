import type { LucideIcon } from "lucide-react";
import { MessageSquare, Paperclip, Send, Settings, Sparkles } from "lucide-react";

export interface TourStep {
  id: string;
  icon: LucideIcon;
  title: string;
  body: string;
  /** Repère visuel indicatif de la zone ciblée (texte affiché, pas de focus
   *  agressif sur l'écran existant). */
  hint?: string;
}

export const ONBOARDING_STEPS: TourStep[] = [
  {
    id: "welcome",
    icon: Sparkles,
    title: "Bienvenue dans ColabAI",
    body: "Un espace de conversation, de fichiers et de suivi de tâches longues. Cette visite dure moins d'une minute ; vous pouvez la passer à tout moment et la relancer depuis les paramètres.",
    hint: "Partout",
  },
  {
    id: "conversation",
    icon: MessageSquare,
    title: "La conversation",
    body: "Les échanges s'affichent dans la zone centrale. Les messages conservés sur cet appareil rechargent au prochain lancement ; la synchronisation serveur viendra s'ajouter sans effacer ce cache local.",
    hint: "Zone centrale de discussion",
  },
  {
    id: "send",
    icon: Send,
    title: "Envoyer un message",
    body: "Écrivez votre demande puis Entrée pour envoyer, Maj+Entrée pour un retour à la ligne. L'arrêt interrompt la génération en cours ; un message d'erreur propose de reprendre le brouillon.",
    hint: "Champ de saisie en bas",
  },
  {
    id: "files",
    icon: Paperclip,
    title: "Fichiers joints",
    body: "Joignez des documents ou images depuis le bouton papier ou le glisser-déposer. La validation de format et de taille est progressivement affichée avant l'envoi ; les fichiers trop volumineux le sont signalés au lieu d'être tronqués en silence.",
    hint: "Bouton de pièce jointe",
  },
  {
    id: "settings",
    icon: Settings,
    title: "Paramètres et confort",
    body: "Thème, langue, préférences de micro et verrouillage par code PIN se trouvent dans les paramètres. Les actions sensibles (effacement, déconnexion) demandent une confirmation explicite.",
    hint: "Icône des paramètres",
  },
];
