-- ============================================================
-- COLABAI — MIGRATION ADDITIVE Round 2 (0001_additive_extensions.sql)
-- Règle stricte : AUCUN DROP, aucun ALTER destructif, aucune modification
-- des tables/functions de supabase/schema.sql (verrouillé). Ces tables
-- complètent le schéma pour les modules B/C/D/I/M/N/R et sont inertes tant
-- qu'aucune route ne les écrit (les routes additives basculent en repli
-- mémoire explicite quand la base est absente).
-- ============================================================

-- ------------------------------------------------------------
-- C — CHECKPOINTS : instantané (manifeste) rattaché à une version
-- ------------------------------------------------------------
create table if not exists public.project_checkpoints (
  id uuid primary key default uuid_generate_v4(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null,
  note text,
  version_id uuid references public.project_versions(id) on delete set null,
  manifest jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index if not exists idx_project_checkpoints_project on public.project_checkpoints(project_id);
create index if not exists idx_project_checkpoints_user on public.project_checkpoints(user_id);

-- ------------------------------------------------------------
-- B — MÉMOIRE PROJET : faits, hypothèses, obsolescence
-- status: confirmed | hypothesis | obsolete | to_validate
-- ------------------------------------------------------------
create table if not exists public.project_memory_entries (
  id uuid primary key default uuid_generate_v4(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  status text not null default 'to_validate'
    check (status in ('confirmed','hypothesis','obsolete','to_validate')),
  source text,
  tags jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_project_memory_project on public.project_memory_entries(project_id);
create index if not exists idx_project_memory_user on public.project_memory_entries(user_id);
create index if not exists idx_project_memory_status on public.project_memory_entries(status);

-- ------------------------------------------------------------
-- D — BUDGETS : plafonds et seuils d'alerte par projet (aucun débit ici)
-- ------------------------------------------------------------
create table if not exists public.project_budgets (
  project_id uuid primary key references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  monthly_limit int not null default 500 check (monthly_limit >= 1),
  warn_threshold int not null default 80 check (warn_threshold between 1 and 99),
  critical_threshold int not null default 95 check (critical_threshold between 2 and 100),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------
-- I — TASK EVENTS : journal de cycle de vie des tâches (worker)
-- ------------------------------------------------------------
create table if not exists public.task_events (
  id uuid primary key default uuid_generate_v4(),
  task_id uuid not null references public.agent_tasks(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  detail text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists idx_task_events_task on public.task_events(task_id, created_at);

-- ------------------------------------------------------------
-- M — NOTIFICATIONS : boîte de réception utilisateur
-- ------------------------------------------------------------
create table if not exists public.notification_items (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  title text not null,
  body text not null default '',
  level text not null default 'info' check (level in ('info','success','warning','error')),
  link text,
  read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_notifications_user_unread on public.notification_items(user_id, created_at desc)
  where read = false;

-- ------------------------------------------------------------
-- R — AUDIT LOGS : actions sensibles (lecture par le propriétaire ;
-- écriture exclusivement par le service_role)
-- ------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default uuid_generate_v4(),
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  resource_type text not null,
  resource_id text,
  project_id uuid references public.projects(id) on delete set null,
  severity text not null default 'info' check (severity in ('info','warn','critical')),
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_logs_actor on public.audit_logs(actor_user_id, created_at desc);
create index if not exists idx_audit_logs_project on public.audit_logs(project_id, created_at desc);

-- ------------------------------------------------------------
-- N — EXPORT JOBS : métadonnées de projet exportées (jamais de secrets)
-- ------------------------------------------------------------
create table if not exists public.export_jobs (
  id uuid primary key default uuid_generate_v4(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  format text not null default 'json' check (format in ('json')),
  status text not null default 'pending' check (status in ('pending','ready','failed')),
  bundle jsonb,
  error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists idx_export_jobs_project on public.export_jobs(project_id);

-- ------------------------------------------------------------
-- RLS : activation + politiques propriétaires (lecture seule côté client ;
-- écriture par service_role, comme les tables existantes du schéma verrouillé).
-- Blocs DO rendus idempotents pour rejouer la migration sans erreur.
-- ------------------------------------------------------------
alter table public.project_checkpoints enable row level security;
alter table public.project_memory_entries enable row level security;
alter table public.project_budgets enable row level security;
alter table public.task_events enable row level security;
alter table public.notification_items enable row level security;
alter table public.audit_logs enable row level security;
alter table public.export_jobs enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where policyname = 'select_own_checkpoints') then
    create policy "select_own_checkpoints" on public.project_checkpoints for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'select_own_memory') then
    create policy "select_own_memory" on public.project_memory_entries for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'select_own_budgets') then
    create policy "select_own_budgets" on public.project_budgets for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'select_own_task_events') then
    create policy "select_own_task_events" on public.task_events for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'select_own_notifications') then
    create policy "select_own_notifications" on public.notification_items for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'select_own_audit_logs') then
    create policy "select_own_audit_logs" on public.audit_logs for select using (auth.uid() = actor_user_id);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'select_own_exports') then
    create policy "select_own_exports" on public.export_jobs for select using (auth.uid() = user_id);
  end if;
end $$;
