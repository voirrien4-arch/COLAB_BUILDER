// ColabAI — Client API centralisé.
// Gère la communication avec le backend : auth, SSE streaming, tâches,
// projets, crédits, modèles et prompts longs.
//
// Configuration :
//   - VITE_API_URL (exposé à Vite) pointe vers le backend réel ;
//   - repli documenté http://localhost:8090 (le port 8080 est occupé
//     par le proxy d'infra et ne doit pas être utilisé par le frontend).
export const API_BASE: string =
  import.meta.env.VITE_API_URL || 'http://localhost:8090';

import type { AgentStateEvent } from '@/types';
import { describeApiError, type ErrorFriendly } from './errorReport';

// ---------- Erreurs explicites (jamais de silencieux `null` sur le réseau) ----------
export class ApiError extends Error {
  status: number | null;
  code: string;
  friendly: ErrorFriendly;
  constructor(status: number | null, code: string, rawMessage?: string) {
    const friendly = describeApiError(status, code, rawMessage);
    super(friendly.description);
    this.status = status;
    this.code = code;
    this.friendly = friendly;
  }
}

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem('colabai_auth_token');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  // En développement, permettre le mode sans auth
  if (import.meta.env.DEV && !token) {
    headers['X-Dev-Mode'] = 'true';
  }
  return headers;
}

/** Un token d'authentification est-il présent ? (mode connecté) */
export function isAuthenticated(): boolean {
  return !!localStorage.getItem('colabai_auth_token');
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** N'utilise pas les en-têtes d'auth (routes publiques type /health). */
  public_?: boolean;
}

/**
 * Requête JSON générique. Tout échec réseau ou HTTP devient une ApiError
 * explicite que l'UI peut afficher ; plus de retour silencieux sur erreur.
 */
export async function requestJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: options.method || 'GET',
      headers: options.public_ ? { 'Content-Type': 'application/json' } : getAuthHeaders(),
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(null, 'network_error', 'Connexion au serveur impossible.');
  }
  if (!res.ok) {
    let body: { error?: string; message?: string } = {};
    try {
      body = await res.json();
    } catch {
      /* corps non JSON : on garde le code HTTP seul */
    }
    throw new ApiError(res.status, body.error || `http_${res.status}`, body.message);
  }
  return (await res.json()) as T;
}

// ---------- Chat / streaming SSE ----------
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}
export interface ChatAttachment {
  id: string;
  name: string;
  type: string;
  size: number;
  dataUrl?: string;
  metadata?: Record<string, unknown>;
}
export interface ChatStreamCallbacks {
  onToken?: (delta: string) => void;
  onAgentState?: (state: AgentStateEvent) => void;
  onMeta?: (meta: { model?: string; failover?: boolean }) => void;
  onError?: (error: { error: string; message: string; retryable?: boolean }) => void;
  onDone?: (content: string, info?: { credits_used?: number }) => void;
}

/**
 * Envoie une conversation au backend et reçoit la réponse en streaming SSE.
 * Les échecs réseau sont remontés via onError (jamais silencieux).
 */
export async function streamChat(
  messages: ChatMessage[],
  attachments: ChatAttachment[],
  callbacks: ChatStreamCallbacks,
  options: { model?: string; temperature?: number } = {}
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/v1/chat/stream`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        messages,
        attachments,
        model: options.model || 'auto',
        temperature: options.temperature ?? 0.7,
        stream: true,
      }),
    });
  } catch {
    const friendly = describeApiError(null, 'network_error');
    callbacks.onError?.({ error: 'network_error', message: friendly.description, retryable: true });
    return;
  }
  if (!response.ok) {
    let body: { error?: string; message?: string } = {};
    try {
      body = await response.json();
    } catch {
      /* corps vide */
    }
    const code = body.error || (response.status === 402 ? 'insufficient_credits' : `http_${response.status}`);
    const friendly = describeApiError(response.status, code, body.message);
    callbacks.onError?.({ error: code, message: friendly.description, retryable: friendly.retryable });
    return;
  }
  if (!response.body) {
    callbacks.onError?.({ error: 'no_body', message: 'La réponse du serveur est vide.', retryable: false });
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullContent = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n\n');
      buffer = lines.pop() ?? '';
      for (const block of lines) {
        const event = parseSSEBlock(block);
        if (!event) continue;
        switch (event.event) {
          case 'token': {
            const delta = typeof event.data === 'object' && event.data && 'delta' in event.data
              ? String((event.data as Record<string, unknown>).delta ?? '')
              : '';
            fullContent += delta;
            callbacks.onToken?.(delta);
            break;
          }
          case 'agent_state':
            if (event.data && typeof event.data === 'object') {
              callbacks.onAgentState?.(event.data as AgentStateEvent);
            }
            break;
          case 'meta':
            if (event.data && typeof event.data === 'object') {
              callbacks.onMeta?.(event.data as { model?: string; failover?: boolean });
            }
            break;
          case 'error': {
            const payload = (event.data && typeof event.data === 'object')
              ? event.data as Record<string, unknown>
              : {};
            const code = String(payload.error || 'stream_error');
            const friendly = describeApiError(null, code, typeof payload.message === 'string' ? payload.message : undefined);
            callbacks.onError?.({ error: code, message: friendly.description, retryable: friendly.retryable });
            break;
          }
          case 'done':
            callbacks.onDone?.(fullContent);
            break;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function parseSSEBlock(block: string): { event: string; data: unknown } | null {
  const lines = block.split('\n');
  let event = 'message';
  let dataStr = '';

  for (const line of lines) {
    if (line.startsWith('event:')) {
      event = line.slice('event:'.length).trim();
    } else if (line.startsWith('data:')) {
      dataStr += (dataStr ? '\n' : '') + line.slice('data:'.length).trim();
    }
  }

  if (!dataStr) return null;

  try {
    return { event, data: JSON.parse(dataStr) };
  } catch {
    return { event, data: dataStr };
  }
}

// ---------- Santé & providers ----------
export interface HealthStatus { ok: boolean; service?: string; reason?: string }

/** Vérifie la santé du backend (route publique /health). */
export async function checkHealth(): Promise<HealthStatus> {
  try {
    const res = await fetch(`${API_BASE}/health`, { method: 'GET' });
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
    const data = await res.json();
    return { ok: true, service: data.service };
  } catch {
    return { ok: false, reason: 'network_error' };
  }
}

export interface ProviderInfo { id: string; available: boolean }

/** Liste les providers IA déclarés côté serveur. Jette ApiError en cas d'échec. */
export async function listProviders(): Promise<ProviderInfo[]> {
  const data = await requestJson<{ providers: ProviderInfo[] }>('/api/v1/chat/providers');
  return data.providers || [];
}

/** Catalogue réel des modèles exposés par le provider actif (/health/models). */
export interface ModelCatalog { provider: string; models: Array<{ id: string } | string> }
export async function listModels(): Promise<ModelCatalog | null> {
  try {
    return await requestJson<ModelCatalog>('/health/models', { public_: true });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

// ---------- Crédits ----------
export interface CreditsBalance {
  balance: number;
  reserved: number;
  available: number;
  updated_at: string;
}

/**
 * Solde de crédits RÉEL côté serveur (utilisateur authentifié uniquement).
 * Retourne null si non connecté ; jette ApiError sur erreur réseau/HTTP
 * (l'UI doit afficher un état d'erreur explicite, jamais un silence).
 */
export async function getCredits(): Promise<CreditsBalance | null> {
  if (!isAuthenticated()) return null;
  return requestJson<CreditsBalance>('/api/v1/credits');
}

export interface ServerTransaction {
  id: string;
  amount: number;
  label?: string;
  description?: string;
  created_at?: string;
  type?: string;
}

/** Historique des transactions crédits du serveur (authentifié). */
export async function listCreditTransactions(): Promise<ServerTransaction[]> {
  if (!isAuthenticated()) return [];
  const data = await requestJson<{ transactions: ServerTransaction[] }>('/api/v1/credits/transactions');
  return data.transactions || [];
}

// ---------- Projets ----------
export interface ProjectSummary {
  id: string;
  name: string;
  description?: string | null;
  status: string;
  current_version_id: string | null;
  updated_at: string;
}

/**
 * Projets de l'utilisateur connecté. Retourne null si non connecté ;
 * jette ApiError sur échec (l'UI affiche alors un état d'erreur honnête).
 */
export async function listProjects(): Promise<ProjectSummary[] | null> {
  if (!isAuthenticated()) return null;
  const data = await requestJson<{ projects: ProjectSummary[] }>('/api/v1/projects');
  return data.projects || [];
}

/** Crée un projet brouillon côté serveur (authentifié). */
export async function createProject(name: string, description?: string): Promise<ProjectSummary> {
  const data = await requestJson<{ project: ProjectSummary }>('/api/v1/projects', {
    method: 'POST',
    body: { name, description },
  });
  return data.project;
}

// ---------- Tâches agents ----------
export interface TaskSummary {
  id: string;
  project_id: string;
  agent_role?: string;
  agent_id?: string;
  type: string;
  status: 'pending' | 'planning' | 'running' | 'done' | 'cancelled' | 'failed';
  credits_cost?: number;
  created_at?: string;
  completed_at?: string;
  error?: string;
}

/** Liste les tâches de l'utilisateur (filtre optionnel par projet). */
export async function listTasks(projectId?: string): Promise<TaskSummary[]> {
  if (!isAuthenticated()) return [];
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
  const data = await requestJson<{ tasks: TaskSummary[] }>(`/api/v1/tasks${qs}`);
  return data.tasks || [];
}

/** Annule une tâche encore en attente (409 si non annulable). */
export async function cancelTask(id: string): Promise<{ task_id: string; status: string }> {
  return requestJson<{ task_id: string; status: string }>(`/api/v1/tasks/${id}/cancel`, { method: 'POST' });
}

/** Lance la chaîne de génération complète sur un projet existant. */
export async function generateTask(projectId: string, prompt: string): Promise<{ task_id: string }> {
  return requestJson<{ task_id: string }>('/api/v1/tasks/generate', {
    method: 'POST',
    body: { project_id: projectId, prompt },
  });
}

// ---------- Prompts longs ----------
export interface LongPrompt { id: string; content: string; title?: string }

/** Relit un long prompt (.promt) appartenant à l'utilisateur. */
export async function getPrompt(id: string): Promise<LongPrompt | null> {
  if (!isAuthenticated()) return null;
  const data = await requestJson<{ prompt: LongPrompt }>(`/api/v1/prompts/${id}`);
  return data.prompt;
}

// ---------- Notifications (module M, route future) ----------
export interface ServerNotification {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error' | string;
  title: string;
  message?: string;
  created_at?: string;
  read?: boolean;
  category?: string;
  ref_id?: string;
  action_label?: string;
}

/**
 * Centre de notifications. La route `GET /api/v1/notifications` n'existe pas
 * encore : 401/404/503 sont traités comme « pas de source serveur » (liste
 * locale conservée) ; les autres erreurs réseau remontent à l'UI via ApiError.
 */
export async function listNotifications(): Promise<ServerNotification[]> {
  if (!isAuthenticated()) return [];
  try {
    const data = await requestJson<{ notifications: ServerNotification[] } | ServerNotification[]>('/api/v1/notifications');
    return Array.isArray(data) ? data : data.notifications ?? [];
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 404 || err.status === 503)) return [];
    throw err;
  }
}

// ---------- Checkpoints / restauration (module C, route future) ----------
export interface CheckpointRestoreResult {
  ok: boolean;
  checkpoint_id?: string;
  message?: string;
}

/**
 * Requête confirmée de restauration d'un checkpoint. Le serveur répondra
 * 409/422 en cas de verrouillage ou de conflit ; aucun succès local n'est
 * simulé si la route est absente (404/503 remontent comme ApiError).
 */
export async function restoreCheckpoint(projectId: string, checkpointId: string): Promise<CheckpointRestoreResult> {
  return requestJson<CheckpointRestoreResult>(
    `/api/v1/projects/${encodeURIComponent(projectId)}/checkpoints/${encodeURIComponent(checkpointId)}/restore`,
    { method: 'POST' },
  );
}
