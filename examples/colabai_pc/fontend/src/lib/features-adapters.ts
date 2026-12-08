/**
 * Couche d'adaptation additive (R2-B) entre le shell existant (`lib/store`,
 * `types/index.ts`, `lib/api.ts`) et les modules `src/features/**` livrés
 * par l'agent R2-C. Aucun fichier de `src/features/**` n'est modifié ici :
 * on convertit simplement les formes de données existantes vers les props
 * attendues par les composants additifs.
 */
import type { Conversation, Message } from '@/types';
import type { ServerNotification, ServerTransaction, TaskSummary } from './api';
import type { AgentTask as FeatureAgentTask } from '@/features/tasks-center';
import type { AppNotification } from '@/features/notifications';
import type { PaletteConversation } from '@/features/command-palette';
import type { SearchableConversation } from '@/features/search';
import type { ExportMessage } from '@/features/export';
import type { BudgetTransaction } from '@/features/budget';

const toIso = (ts?: number): string | undefined =>
  typeof ts === 'number' ? new Date(ts).toISOString() : undefined;

/** Texte d'aperçu local d'une conversation (premier message non vide). */
export function conversationPreview(c: Conversation): string {
  const first = c.messages.find(m => (m.content || '').trim().length > 0);
  return (first?.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
}

export function conversationToPalette(c: Conversation): PaletteConversation {
  return {
    id: c.id,
    title: c.title,
    preview: conversationPreview(c),
    updatedAt: toIso(c.updatedAt),
  };
}

export function conversationToSearchable(c: Conversation): SearchableConversation {
  return {
    id: c.id,
    title: c.title,
    preview: conversationPreview(c),
    updatedAt: toIso(c.updatedAt),
    messages: c.messages
      .filter(m => (m.content || '').trim().length > 0)
      .map(m => ({
        id: m.id,
        role: m.role,
        content: m.content,
      })),
  };
}

export function messageToExport(m: Message): ExportMessage {
  return {
    id: m.id,
    role: m.role,
    content: m.content || '',
    createdAt: toIso(m.createdAt),
    attachments: (m.attachments ?? [])
      .filter(a => a.status === 'done')
      .map(a => ({ name: a.name, kind: a.type, sizeBytes: a.size })),
  };
}

const TASK_STATUS_MAP: Record<TaskSummary['status'], FeatureAgentTask['status']> = {
  pending: 'pending',
  planning: 'pending',
  running: 'running',
  done: 'completed',
  cancelled: 'cancelled',
  failed: 'failed',
};

export function taskSummaryToAgentTask(t: TaskSummary): FeatureAgentTask {
  return {
    id: t.id,
    title: t.agent_role || t.type || 'Tâche agent',
    status: TASK_STATUS_MAP[t.status] ?? 'pending',
    createdAt: t.created_at ?? new Date().toISOString(),
    updatedAt: t.completed_at ?? t.created_at,
    summary: t.error || undefined,
    errorMessage: t.error || undefined,
    agentName: t.agent_role,
    progress: t.status === 'done' ? 100 : undefined,
  };
}

const NOTIF_TYPES = ['success', 'info', 'warning', 'error'] as const;

export function serverNotificationToApp(n: ServerNotification): AppNotification {
  const type = (NOTIF_TYPES as readonly string[]).includes(n.type)
    ? (n.type as AppNotification['type'])
    : 'info';
  return {
    id: n.id,
    type,
    title: n.title,
    message: n.message,
    createdAt: n.created_at ?? new Date().toISOString(),
    read: !!n.read,
    category: n.category,
    refId: n.ref_id,
    actionLabel: n.action_label,
  };
}

export function serverTxToBudget(t: ServerTransaction): BudgetTransaction {
  return {
    id: t.id,
    label: t.label || t.description || 'Transaction crédits',
    amount: t.amount,
    date: t.created_at ?? new Date().toISOString(),
  };
}
