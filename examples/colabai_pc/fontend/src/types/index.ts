// ====== ColabAI — Types globaux ======

export type Role = 'user' | 'assistant' | 'system';

export interface Attachment {
  id: string;
  name: string;
  size: number;
  type: string;
  progress: number; // 0-100
  status: 'uploading' | 'done' | 'error';
  previewUrl?: string;
  // Métadonnées spéciales pour les dessins
  metadata?: {
    attachment_kind?: 'user_drawing' | 'file';
    source?: 'colabai_drawing_canvas' | 'user_upload';
    width?: number;
    height?: number;
    [key: string]: unknown;
  };
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  source: string;
}

export interface CodeExecution {
  language: 'python' | 'javascript';
  code: string;
  output: string;
  status: 'running' | 'done' | 'error';
  durationMs?: number;
}

export interface Quiz {
  id: string;
  question: string;
  description?: string;
  kind: 'options' | 'input';
  options?: string[];
  multi?: boolean;
  placeholder?: string;
  answered?: boolean;
  answer?: string;
}

export interface AgentTask {
  id: string;
  agent: string;
  agentIcon: string;
  title: string;
  status: 'pending' | 'running' | 'waiting' | 'done' | 'stopped';
  progress: number;
  logs: string[];
}

export interface ProjectFile {
  name: string;
  status: 'queued' | 'writing' | 'done';
  lines?: number;
}

export interface ToolBlock {
  id: string;
  kind: 'search' | 'code' | 'agents' | 'quiz' | 'project';
  search?: { query: string; results: SearchResult[]; status: 'running' | 'done' };
  code?: CodeExecution;
  agents?: AgentTask[];
  quiz?: Quiz;
  project?: { name: string; files: ProjectFile[]; status: 'running' | 'waiting' | 'done' | 'stopped' };
}

// Événement d'état d'agent pour l'affichage transparent des opérations
export interface AgentStateEvent {
  agent: string;
  status: 'analyzing' | 'processing' | 'generating' | 'finalizing' | 'error' | 'done';
  message: string;
  progress: number;
}

export interface Message {
  id: string;
  role: Role;
  content: string;
  streaming?: boolean;
  attachments?: Attachment[];
  blocks?: ToolBlock[];
  creditsUsed?: number;
  model?: string;
  // États d'agent visibles (transparence des opérations)
  agentStates?: AgentStateEvent[];
  createdAt: number;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
}

export interface CreditTransaction {
  id: string;
  label: string;
  amount: number; // négatif = consommation
  date: number;
}

export interface Settings {
  theme: 'light' | 'dark' | 'system';
  language: 'fr' | 'en';
  fontSize: number; // 13-18
  sendWithEnter: boolean;
  sounds: boolean;
  reduceMotion: boolean;
  model: 'colabai-turbo' | 'colabai-pro' | 'colabai-reasoning';
  temperature: number; // 0-1
  thinkingMode: boolean;
  responseLength: 'court' | 'standard' | 'détaillé';
  streamSpeed: 'lente' | 'normale' | 'rapide';
}

export interface SecurityState {
  appLockEnabled: boolean;
  pin: string | null;
  autoLockMinutes: number;
  twoFactor: boolean;
  encryptHistory: boolean;
  hidePreviews: boolean;
  sessions: { id: string; device: string; location: string; current: boolean; lastActive: number }[];
}

export interface UserProfile {
  name: string;
  email: string;
  plan: 'Gratuit' | 'Pro' | 'Équipe';
  avatarColor: string;
}
