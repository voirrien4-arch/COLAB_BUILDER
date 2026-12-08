/** Module M — notifications. Types indépendants du futur endpoint `/api/v1/notifications`. */

export type NotificationType = "success" | "info" | "warning" | "error";

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  message?: string;
  /** ISO 8601 */
  createdAt: string;
  read: boolean;
  /** Ex: task-complete, budget-alert, security, chat */
  category?: string;
  /** Identifiant de la ressource liée (tâche, crédit, fichier). */
  refId?: string;
  actionLabel?: string;
}

export const NOTIFICATION_TYPE_LABEL: Record<NotificationType, string> = {
  success: "Succès",
  info: "Information",
  warning: "Avertissement",
  error: "Erreur",
};
