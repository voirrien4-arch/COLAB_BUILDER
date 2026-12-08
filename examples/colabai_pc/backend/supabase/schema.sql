-- ============================================
-- COLABAI — SCHÉMA SUPABASE COMPLET (v2, verrouillé)
-- ============================================
create extension if not exists "uuid-ossp";

-- ============================================
-- PROJECTS
-- ============================================
create table public.projects (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  status text not null default 'draft'
    check (status in ('draft','planning','generating','testing','ready','published','failed')),
  sandbox_id text,
  preview_url text,
  published_url text,
  subdomain text unique,
  current_version_id uuid,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_projects_user_id on public.projects(user_id);

-- ============================================
-- PROJECT_VERSIONS
-- ============================================
create table public.project_versions (
  id uuid primary key default uuid_generate_v4(),
  project_id uuid not null references public.projects(id) on delete cascade,
  version_number int not null,
  description text,
  created_by text not null default 'system',
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (project_id, version_number)
);

create index idx_project_versions_project_id on public.project_versions(project_id);

alter table public.projects
  add constraint fk_projects_current_version
  foreign key (current_version_id) references public.project_versions(id) on delete set null;

-- ============================================
-- PROJECT_FILES
-- ============================================
create table public.project_files (
  id uuid primary key default uuid_generate_v4(),
  project_id uuid not null references public.projects(id) on delete cascade,
  version_id uuid not null references public.project_versions(id) on delete cascade,
  path text not null,
  content text,
  created_at timestamptz not null default now(),
  unique (version_id, path)
);

create index idx_project_files_project_id on public.project_files(project_id);
create index idx_project_files_version_id on public.project_files(version_id);

-- ============================================
-- DOMAINS
-- ============================================
create table public.domains (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  hostname text not null unique,
  type text not null default 'subdomain' check (type in ('subdomain','custom')),
  status text not null default 'pending' check (status in ('pending','active','failed','disabled')),
  verification_token text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_domains_user_id on public.domains(user_id);
create index idx_domains_project_id on public.domains(project_id);

-- ============================================
-- AGENT_TASKS (queue avec verrouillage atomique)
-- ============================================
create table public.agent_tasks (
  id uuid primary key default uuid_generate_v4(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  parent_task_id uuid references public.agent_tasks(id) on delete set null,
  agent_role text not null
    check (agent_role in ('architect','developer','research','testing','apk_builder')),
  -- agent_id : référence libre vers AgentRegistry (ex. "DEVELOPER_AGENT",
  -- plus tard "FRONTEND_AGENT", "DATABASE_AGENT"...). Distincte d'agent_role
  -- (catégorie large, enum fermé, gardée pour compatibilité et pour les
  -- contraintes/CHECK existantes) — plusieurs agent_id peuvent partager la
  -- même catégorie agent_role. Nullable : une tâche créée par l'ancien
  -- système (agents/index.ts) n'a pas besoin d'agent_id pour fonctionner.
  agent_id text,
  type text not null,
  status text not null default 'pending'
    check (status in ('pending','running','completed','failed','cancelled')),
  priority int not null default 0 check (priority in (0,1,2)),
  progress int not null default 0 check (progress >= 0 and progress <= 100),
  input jsonb not null default '{}',
  result jsonb,
  error text,
  attempt_count int not null default 0,
  max_attempts int not null default 5,
  credits_cost int not null default 0,
  locked_at timestamptz,
  locked_by text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);

create index idx_agent_tasks_claim on public.agent_tasks(status, priority desc, created_at)
  where status = 'pending';
create index idx_agent_tasks_project_id on public.agent_tasks(project_id);
create index idx_agent_tasks_parent_id on public.agent_tasks(parent_task_id);

-- ============================================
-- AGENT_MESSAGES
-- ============================================
create table public.agent_messages (
  id uuid primary key default uuid_generate_v4(),
  task_id uuid not null references public.agent_tasks(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  agent_role text not null,
  role text not null check (role in ('system','agent','tool','user')),
  content jsonb not null,
  created_at timestamptz not null default now()
);

create index idx_agent_messages_task_id on public.agent_messages(task_id);

-- ============================================
-- CREDITS
-- ============================================
create table public.credits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance int not null default 100 check (balance >= 0),
  reserved int not null default 0 check (reserved >= 0),
  updated_at timestamptz not null default now()
);

create table public.credit_transactions (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount int not null,
  reason text not null,
  task_id uuid references public.agent_tasks(id) on delete set null,
  balance_after int not null,
  created_at timestamptz not null default now()
);

create index idx_credit_tx_user_id on public.credit_transactions(user_id);

-- ============================================
-- SUBSCRIPTIONS
-- ============================================
create table public.subscriptions (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free','pro','business')),
  status text not null default 'active' check (status in ('active','past_due','cancelled','expired')),
  monthly_credits int not null default 100,
  max_projects int,
  max_apk_builds int,
  custom_domain boolean not null default false,
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz,
  payment_provider text,
  payment_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_subscriptions_user_id on public.subscriptions(user_id);
create unique index idx_one_active_subscription_per_user
  on public.subscriptions(user_id)
  where status = 'active';

-- ============================================
-- USAGE_LOGS
-- ============================================
create table public.usage_logs (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references auth.users(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  task_id uuid references public.agent_tasks(id) on delete set null,
  event_type text not null,
  agent_role text,
  provider text,
  model text,
  input_tokens int,
  output_tokens int,
  duration_ms bigint,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index idx_usage_logs_user_id on public.usage_logs(user_id);
create index idx_usage_logs_project_id on public.usage_logs(project_id);
create index idx_usage_logs_task_id on public.usage_logs(task_id);

-- ============================================
-- APK_BUILDS
-- ============================================
create table public.apk_builds (
  id uuid primary key default uuid_generate_v4(),
  project_id uuid not null references public.projects(id) on delete cascade,
  version_id uuid references public.project_versions(id) on delete set null,
  mode text not null check (mode in ('universal','custom')),
  status text not null default 'pending'
    check (status in ('pending','running','completed','failed')),
  app_name text,
  package_id text,
  icon_url text,
  apk_url text,
  error text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index idx_apk_builds_project_id on public.apk_builds(project_id);

-- ============================================
-- PROVIDER_CALLS — métriques réellement mesurées par appel modèle
-- Alimente le futur Model Router (étape 8) : jamais de supposition sur la
-- vitesse/fiabilité d'un modèle, uniquement des mesures accumulées ici.
-- ============================================
create table public.provider_calls (
  id uuid primary key default uuid_generate_v4(),
  request_id text not null,
  task_id uuid references public.agent_tasks(id) on delete set null,
  agent_id text,
  provider_id text not null,
  model_id text not null,
  success boolean not null,
  error text,
  retry_count int not null default 0,
  ttft_ms int,
  total_duration_ms int not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  total_tokens int generated always as (input_tokens + output_tokens) stored,
  created_at timestamptz not null default now()
);

create index idx_provider_calls_provider_model on public.provider_calls(provider_id, model_id, created_at);
create index idx_provider_calls_task_id on public.provider_calls(task_id);

alter table public.provider_calls enable row level security;
-- Pas de policy select pour authenticated : ces métriques servent le Model
-- Router et l'Agent Monitor internes, pas une lecture directe par le client.
-- Une vue agrégée dédiée pourra être exposée plus tard si besoin (ex. pour
-- un futur Model Manager UI côté admin), sans exposer les lignes brutes.

-- ============================================
-- PROMPT_FILES — longs prompts conservés en ".promt" (point 9)
-- Au-delà de LONG_PROMPT_THRESHOLD_CHARS (défaut 10 000), le prompt est
-- stocké ici INTÉGRALEMENT (UTF-8, jamais tronqué) et associé à
-- l'utilisateur (+ projet si connu). Le contenu reste une donnée
-- utilisateur non privilégiée : il ne peut pas écraser les règles système.
-- ============================================
create table public.prompt_files (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  char_count int not null check (char_count > 0),
  content text not null,
  created_at timestamptz not null default now()
);

create index idx_prompt_files_user_id on public.prompt_files(user_id);

alter table public.prompt_files enable row level security;
create policy "select_own_prompt_files" on public.prompt_files for select using (auth.uid() = user_id);

-- Nettoyage : politique de conservation — supprimer les .promt de plus de
-- 90 jours (à appeler périodiquement, cron applicatif ou pg_cron).
create or replace function public.cleanup_old_prompt_files()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.prompt_files where created_at < now() - interval '90 days';
$$;

revoke all on function public.cleanup_old_prompt_files() from public;
grant execute on function public.cleanup_old_prompt_files() to service_role;

-- ============================================
-- IDEMPOTENCY_KEYS
-- Empêche qu'un double envoi réseau (fréquent sur mobile) déclenche deux
-- fois la même réservation de crédits / création de tâche. Le client envoie
-- un identifiant unique par intention utilisateur (ex. uuid généré côté app
-- au moment du tap sur "Générer") ; le backend garantit qu'une seule
-- exécution aboutit, les suivantes renvoient le résultat déjà obtenu.
-- ============================================
create table public.idempotency_keys (
  key text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  status text not null default 'processing' check (status in ('processing','completed','failed')),
  response jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create index idx_idempotency_keys_expires on public.idempotency_keys(expires_at);

alter table public.idempotency_keys enable row level security;
-- Pas de policy select/insert pour authenticated : uniquement le backend
-- (service_role) lit/écrit cette table — le client ne fait qu'envoyer la clé
-- dans un header, jamais de lecture/écriture directe.

-- Nettoyage : à appeler périodiquement (cron applicatif ou pg_cron si activé
-- sur le projet Supabase) pour éviter une croissance illimitée de la table.
create or replace function public.cleanup_expired_idempotency_keys()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.idempotency_keys where expires_at < now();
$$;

revoke all on function public.cleanup_expired_idempotency_keys() from public;
grant execute on function public.cleanup_expired_idempotency_keys() to service_role;

-- ============================================
-- ROW LEVEL SECURITY
-- ============================================
alter table public.projects enable row level security;
alter table public.project_versions enable row level security;
alter table public.project_files enable row level security;
alter table public.domains enable row level security;
alter table public.agent_tasks enable row level security;
alter table public.agent_messages enable row level security;
alter table public.credits enable row level security;
alter table public.credit_transactions enable row level security;
alter table public.subscriptions enable row level security;
alter table public.usage_logs enable row level security;
alter table public.apk_builds enable row level security;

create policy "select_own_projects" on public.projects for select using (auth.uid() = user_id);
create policy "insert_own_projects" on public.projects for insert with check (auth.uid() = user_id);
create policy "update_own_projects" on public.projects for update using (auth.uid() = user_id);
create policy "delete_own_projects" on public.projects for delete using (auth.uid() = user_id);

create policy "select_own_versions" on public.project_versions for select using (
  exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
);

create policy "select_own_files" on public.project_files for select using (
  exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
);

create policy "select_own_domains" on public.domains for select using (auth.uid() = user_id);

create policy "select_own_tasks" on public.agent_tasks for select using (auth.uid() = user_id);

create policy "select_own_messages" on public.agent_messages for select using (
  exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
);

create policy "select_own_credits" on public.credits for select using (auth.uid() = user_id);
create policy "select_own_transactions" on public.credit_transactions for select using (auth.uid() = user_id);
create policy "select_own_subscription" on public.subscriptions for select using (auth.uid() = user_id);
create policy "select_own_usage_logs" on public.usage_logs for select using (auth.uid() = user_id);

create policy "select_own_apk_builds" on public.apk_builds for select using (
  exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
);

-- ============================================
-- FONCTION : claim atomique d'une tâche par un worker
-- ============================================
create or replace function public.claim_next_task(worker_id text)
returns setof public.agent_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed_task public.agent_tasks;
begin
  select * into claimed_task
  from public.agent_tasks
  where
    status = 'pending'
    or (status = 'running' and (locked_at is null or locked_at < now() - interval '10 minutes'))
  order by priority desc, created_at asc
  limit 1
  for update skip locked;

  if claimed_task.id is null then
    return;
  end if;

  update public.agent_tasks
  set status = 'running',
      locked_at = now(),
      locked_by = worker_id,
      started_at = coalesce(started_at, now()),
      attempt_count = attempt_count + 1
  where id = claimed_task.id;

  return query select * from public.agent_tasks where id = claimed_task.id;
end;
$$;

revoke all on function public.claim_next_task(text) from public;
grant execute on function public.claim_next_task(text) to service_role;

-- ============================================
-- FONCTION : heartbeat — le worker prolonge son verrou pendant un travail long
-- Sans ça, une tâche légitime (ex. build APK > 10 min) serait reprise par un
-- autre worker alors qu'elle est toujours en cours d'exécution.
--
-- Garantie de concurrence : si un worker A devient si lent que son heartbeat
-- n'arrive pas avant l'expiration (10 min), un worker B peut légitimement
-- reclaim la tâche et écraser locked_by. Les appels suivants de A à
-- heartbeat_task/complete_task/fail_task échoueront alors silencieusement
-- (locked_by ne correspond plus) au lieu de corrompre l'état — A "perd la
-- course" proprement, mais continue de consommer des ressources jusqu'à la
-- fin de son propre traitement. C'est un gaspillage acceptable en MVP ; une
-- vraie annulation nécessiterait un mécanisme de cancellation actif côté
-- sandbox (voir note dans task-executor.ts sur les limites du Promise.race).
-- ============================================
create or replace function public.heartbeat_task(p_task_id uuid, p_worker_id text, p_progress int default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated boolean;
begin
  update public.agent_tasks
  set locked_at = now(),
      progress = coalesce(p_progress, progress)
  where id = p_task_id
    and locked_by = p_worker_id  -- seul le worker qui détient le verrou peut le prolonger
    and status = 'running'
  returning true into v_updated;

  return coalesce(v_updated, false);
end;
$$;

revoke all on function public.heartbeat_task(uuid,text,int) from public;
grant execute on function public.heartbeat_task(uuid,text,int) to service_role;

-- ============================================
-- FONCTIONS CRÉDITS TRANSACTIONNELLES
-- p_task_id est optionnel : au moment de la réservation initiale (avant la
-- création de la tâche elle-même), on ne connaît pas encore son id.
-- ============================================
create or replace function public.reserve_credits(
  p_user_id uuid,
  p_amount int,
  p_task_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_available int;
begin
  if p_amount <= 0 then
    raise exception 'amount must be positive';
  end if;

  select balance - reserved into v_available
  from public.credits
  where user_id = p_user_id
  for update;

  if v_available is null then
    raise exception 'no credits record for user %', p_user_id;
  end if;

  if v_available < p_amount then
    return false;
  end if;

  update public.credits
  set reserved = reserved + p_amount,
      updated_at = now()
  where user_id = p_user_id;

  return true;
end;
$$;

create or replace function public.commit_credits(
  p_user_id uuid,
  p_amount int,
  p_task_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new_balance int;
begin
  update public.credits
  set balance = balance - p_amount,
      reserved = greatest(reserved - p_amount, 0),
      updated_at = now()
  where user_id = p_user_id
  returning balance into v_new_balance;

  insert into public.credit_transactions (user_id, amount, reason, task_id, balance_after)
  values (p_user_id, -p_amount, p_reason, p_task_id, v_new_balance);
end;
$$;

create or replace function public.release_credits(
  p_user_id uuid,
  p_amount int
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.credits
  set reserved = greatest(reserved - p_amount, 0),
      updated_at = now()
  where user_id = p_user_id;
end;
$$;

revoke all on function public.reserve_credits(uuid,int,uuid) from public;
revoke all on function public.commit_credits(uuid,int,uuid,text) from public;
revoke all on function public.release_credits(uuid,int) from public;
grant execute on function public.reserve_credits(uuid,int,uuid) to service_role;
grant execute on function public.commit_credits(uuid,int,uuid,text) to service_role;
grant execute on function public.release_credits(uuid,int) to service_role;

-- ============================================
-- FONCTION : complete_task — transition + commit crédits en une transaction
-- Évite l'état incohérent "tâche completed mais crédits jamais débités"
-- (ou l'inverse) si le process worker crashe entre les deux opérations.
-- ============================================
create or replace function public.complete_task(
  p_task_id uuid,
  p_worker_id text,
  p_result jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.agent_tasks;
begin
  select * into v_task
  from public.agent_tasks
  where id = p_task_id and locked_by = p_worker_id and status = 'running'
  for update;

  if v_task.id is null then
    return false; -- déjà repris par un autre worker, ou déjà réglé
  end if;

  update public.agent_tasks
  set status = 'completed',
      progress = 100,
      result = p_result,
      completed_at = now(),
      locked_at = null,
      locked_by = null
  where id = p_task_id;

  if v_task.credits_cost > 0 then
    perform public.commit_credits(v_task.user_id, v_task.credits_cost, p_task_id, v_task.type);
  end if;

  return true;
end;
$$;

-- ============================================
-- FONCTION : fail_task — transition + retry-ou-échec-définitif + libération crédits
-- Si attempt_count < max_attempts : repasse en 'pending' pour un nouveau claim.
-- Sinon : 'failed' définitif et les crédits réservés sont libérés (pas débités,
-- l'utilisateur ne paie pas pour un travail qui n'a pas abouti).
-- ============================================
create or replace function public.fail_task(
  p_task_id uuid,
  p_worker_id text,
  p_error text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.agent_tasks;
  v_will_retry boolean;
begin
  select * into v_task
  from public.agent_tasks
  where id = p_task_id and locked_by = p_worker_id and status = 'running'
  for update;

  if v_task.id is null then
    return false;
  end if;

  v_will_retry := v_task.attempt_count < v_task.max_attempts;

  update public.agent_tasks
  set status = case when v_will_retry then 'pending' else 'failed' end,
      error = p_error,
      locked_at = null,
      locked_by = null
  where id = p_task_id;

  if not v_will_retry and v_task.credits_cost > 0 then
    perform public.release_credits(v_task.user_id, v_task.credits_cost);
  end if;

  return true;
end;
$$;

revoke all on function public.complete_task(uuid,text,jsonb) from public;
revoke all on function public.fail_task(uuid,text,text) from public;
grant execute on function public.complete_task(uuid,text,jsonb) to service_role;
grant execute on function public.fail_task(uuid,text,text) to service_role;

-- ============================================
-- TRIGGER : créer automatiquement une ligne credits à l'inscription
-- ============================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.credits (user_id, balance, reserved)
  values (new.id, 100, 0);

  insert into public.subscriptions (user_id, plan, status, monthly_credits)
  values (new.id, 'free', 'active', 100);

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================
-- CONCURRENCE DES GÉNÉRATIONS (v3)
-- Une seule chaîne de génération active par projet : deux requêtes
-- simultanées POST /tasks/generate ne peuvent plus créer deux chaînes
-- concurrentes qui écriraient des versions en collision. La contrainte est
-- côté BASE (pas un verrou mémoire) → valable avec plusieurs instances du
-- backend. Une chaîne n'a qu'une tâche active à la fois (séquentielle),
-- l'index ne bloque donc jamais le fonctionnement normal.
-- ============================================
create unique index idx_one_active_generation_chain
  on public.agent_tasks(project_id)
  where status in ('pending','running') and metadata->>'chain' = 'generation';
