// ColabAI — types manuels du schéma Supabase, à remplacer/étoffer plus tard
// par `supabase gen types typescript` une fois le schéma stabilisé en prod.
//
// Contraintes du SDK installé (@supabase/supabase-js@2.x, vérifiées dans
// node_modules/@supabase/postgrest-js/dist/index.d.mts) :
//   - chaque table doit exposer Row/Insert/Update ET Relationships
//     (GenericTable) — sans Relationships, tout dégrade silencieusement en
//     `never` à la compilation
//   - Row doit être assignable à Record<string, unknown> → les lignes sont
//     des ALIAS DE TYPES (type X = {...}), pas des interfaces : seuls les
//     alias d'objets littéraux reçoivent une signature d'index implicite
//   - le schéma doit déclarer Tables, Views et Functions

export type TaskStatus = "pending" | "running" | "completed" | "failed" | "cancelled";
export type AgentRole = "architect" | "developer" | "research" | "testing" | "apk_builder";
export type ProjectStatus =
  | "draft"
  | "planning"
  | "generating"
  | "testing"
  | "ready"
  | "published"
  | "failed";

export type ProjectRow = {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  sandbox_id: string | null;
  preview_url: string | null;
  published_url: string | null;
  subdomain: string | null;
  current_version_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type AgentTaskRow = {
  id: string;
  project_id: string;
  user_id: string;
  parent_task_id: string | null;
  agent_role: AgentRole;
  // Référence libre vers AgentRegistry (core/agent-registry.ts). Nullable :
  // une tâche du worker legacy (agents/index.ts) n'en a pas besoin.
  agent_id: string | null;
  type: string;
  status: TaskStatus;
  priority: 0 | 1 | 2;
  progress: number;
  input: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error: string | null;
  attempt_count: number;
  max_attempts: number;
  credits_cost: number;
  locked_at: string | null;
  locked_by: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
};

export type CreditsRow = {
  user_id: string;
  balance: number;
  reserved: number;
  updated_at: string;
};

export type IdempotencyKeyRow = {
  key: string;
  user_id: string;
  endpoint: string;
  status: "processing" | "completed" | "failed";
  response: Record<string, unknown> | null;
  created_at: string;
  expires_at: string;
};

export type ProjectVersionRow = {
  id: string;
  project_id: string;
  version_number: number;
  description: string | null;
  created_by: string;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type ProjectFileRow = {
  id: string;
  project_id: string;
  version_id: string;
  path: string;
  content: string | null;
  created_at: string;
};

export type ProviderCallRow = {
  id: string;
  request_id: string;
  task_id: string | null;
  agent_id: string | null;
  provider_id: string;
  model_id: string;
  success: boolean;
  error: string | null;
  retry_count: number;
  ttft_ms: number | null;
  total_duration_ms: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  created_at: string;
};

// Forme complète `Database` attendue par `createClient<Database>()`.
// Les tables non listées explicitement (agent_messages, credit_transactions,
// domains, subscriptions, usage_logs, apk_builds) passent par la signature
// d'index permissive — à typer proprement lors de la génération automatique.
export type Database = {
  public: {
    Tables: {
      projects: { Row: ProjectRow; Insert: Partial<ProjectRow>; Update: Partial<ProjectRow>; Relationships: [] };
      project_versions: {
        Row: ProjectVersionRow;
        Insert: Partial<ProjectVersionRow>;
        Update: Partial<ProjectVersionRow>;
        Relationships: [];
      };
      project_files: {
        Row: ProjectFileRow;
        Insert: Partial<ProjectFileRow>;
        Update: Partial<ProjectFileRow>;
        Relationships: [];
      };
      agent_tasks: {
        Row: AgentTaskRow;
        Insert: Partial<AgentTaskRow>;
        Update: Partial<AgentTaskRow>;
        Relationships: [];
      };
      credits: { Row: CreditsRow; Insert: Partial<CreditsRow>; Update: Partial<CreditsRow>; Relationships: [] };
      idempotency_keys: {
        Row: IdempotencyKeyRow;
        Insert: Partial<IdempotencyKeyRow>;
        Update: Partial<IdempotencyKeyRow>;
        Relationships: [];
      };
      provider_calls: {
        Row: ProviderCallRow;
        // total_tokens est "generated always as" : jamais insérable/modifiable
        Insert: Partial<Omit<ProviderCallRow, "total_tokens">>;
        Update: Partial<Omit<ProviderCallRow, "total_tokens">>;
        Relationships: [];
      };
      [key: string]: { Row: any; Insert: any; Update: any; Relationships: [] };
    };
    Views: Record<string, never>;
    Functions: {
      claim_next_task: { Args: { worker_id: string }; Returns: AgentTaskRow[] };
      reserve_credits: {
        Args: { p_user_id: string; p_amount: number; p_task_id?: string | null };
        Returns: boolean;
      };
      commit_credits: {
        Args: { p_user_id: string; p_amount: number; p_task_id: string; p_reason: string };
        Returns: undefined;
      };
      release_credits: { Args: { p_user_id: string; p_amount: number }; Returns: undefined };
      heartbeat_task: {
        Args: { p_task_id: string; p_worker_id: string; p_progress?: number | null };
        Returns: boolean;
      };
      complete_task: {
        Args: { p_task_id: string; p_worker_id: string; p_result: Record<string, unknown> };
        Returns: boolean;
      };
      fail_task: {
        Args: { p_task_id: string; p_worker_id: string; p_error: string };
        Returns: boolean;
      };
      cleanup_expired_idempotency_keys: { Args: Record<string, never>; Returns: undefined };
    };
  };
};
