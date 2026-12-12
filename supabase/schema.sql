-- Second Brain Workspace — Idempotent Supabase Schema

create table if not exists public.pages (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.pages(id) on delete cascade,
  title text not null default 'Untitled',
  icon text,
  is_template boolean not null default false,
  is_database boolean not null default false,
  database_schema jsonb not null default '{"properties":[]}'::jsonb,
  properties jsonb not null default '{}'::jsonb,
  archived boolean not null default false,
  position double precision not null default 0,
  created_by text,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.pages add column if not exists is_database boolean not null default false;
alter table public.pages add column if not exists database_schema jsonb not null default '{"properties":[]}'::jsonb;
alter table public.pages add column if not exists properties jsonb not null default '{}'::jsonb;
alter table public.pages add column if not exists updated_by text;
-- Trash: `archived = true` means "in Trash". Every page trashed in one action shares `deleted_at`,
-- so restoring a page brings back exactly the sub-pages that were trashed with it.
alter table public.pages add column if not exists deleted_at timestamptz;
alter table public.pages add column if not exists deleted_by text;

-- Favorites: `favorited_at` is non-null while a page is starred in the sidebar. Favorites are shared by
-- everyone in the workspace (single workspace; API keys and OAuth clients are not tied to one person).
alter table public.pages add column if not exists favorited_at timestamptz;
alter table public.pages add column if not exists favorited_by text;
alter table public.pages add column if not exists cover_url text default null;
alter table public.pages add column if not exists cover_position integer not null default 50;
alter table public.pages add column if not exists page_settings jsonb not null default '{}'::jsonb;
create index if not exists pages_favorited_at_idx on public.pages (favorited_at) where favorited_at is not null;

create table if not exists public.blocks (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.pages(id) on delete cascade,
  type text not null,
  position double precision not null default 0,
  content jsonb not null default '{}'::jsonb,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.blocks add column if not exists updated_by text;

-- Rich text (editor spike). Optional Notion-style spans for a block's text:
--   [{ "text": "Hi", "annotations": { "bold": true, "italic": false, "underline": false,
--      "strikethrough": false, "code": false, "color": "default" }, "href": "https://..." }]
-- content.text (content.title for toggles) stays the authoritative plain text that REST/MCP agents read and
-- write. rich_text is only honoured while its concatenated span text equals that plain text, and the API
-- must reset it to null whenever text is written without it, so a stale value can never be shown.
alter table public.blocks add column if not exists rich_text jsonb default null;

create table if not exists public.database_views (
  id uuid primary key default gen_random_uuid(),
  database_id uuid not null references public.pages(id) on delete cascade,
  name text not null default 'Default View',
  view_type text not null default 'table' check (view_type in ('kanban', 'table', 'board', 'gallery', 'list', 'chart', 'dashboard', 'timeline', 'feed', 'calendar')),
  config jsonb not null default '{}'::jsonb,
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,
  entity_id uuid not null,
  actor text not null,
  action text not null,
  diff jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  page_id uuid references public.pages(id) on delete set null,
  block_id uuid references public.blocks(id) on delete set null,
  name text not null,
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null default 0,
  storage_path text unique not null,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  key_prefix text not null,
  key_hash text unique not null,
  created_by text,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.oauth_clients (
  id uuid primary key default gen_random_uuid(),
  client_id text unique not null,
  client_secret_hash text,
  name text not null,
  redirect_uris text[] not null default '{}',
  grant_types text[] not null default '{authorization_code,refresh_token}',
  scopes text[] not null default '{mcp}',
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.oauth_codes (
  code_hash text primary key,
  client_id text not null references public.oauth_clients(client_id) on delete cascade,
  user_email text not null,
  redirect_uri text not null,
  code_challenge text,
  code_challenge_method text,
  scope text,
  expires_at timestamptz not null,
  used_at timestamptz
);

create table if not exists public.oauth_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text unique not null,
  refresh_token_hash text unique,
  client_id text not null references public.oauth_clients(client_id) on delete cascade,
  user_email text,
  scope text,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.allowed_emails (
  email text primary key check (email = lower(email))
);

create index if not exists blocks_page_pos_idx on public.blocks (page_id, position);
create index if not exists blocks_type_idx on public.blocks (type);
create index if not exists pages_parent_pos_idx on public.pages (parent_id, position);
create index if not exists pages_archived_deleted_at_idx on public.pages (archived, deleted_at);
create index if not exists pages_properties_gin_idx on public.pages using gin (properties);
create index if not exists database_views_db_pos_idx on public.database_views (database_id, position);
create index if not exists activity_log_entity_idx on public.activity_log (entity_id, created_at desc);
create index if not exists files_page_idx on public.files (page_id);
create index if not exists oauth_tokens_client_idx on public.oauth_tokens (client_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Pages: starring or un-starring a page changes only favorited_at/favorited_by and must not count as an
-- edit, so "Edited 5m ago" in the top bar keeps meaning the last real content change.
create or replace function public.set_pages_updated_at()
returns trigger
language plpgsql
as $$
begin
  if (to_jsonb(new) - 'updated_at' - 'favorited_at' - 'favorited_by')
       is not distinct from (to_jsonb(old) - 'updated_at' - 'favorited_at' - 'favorited_by')
     and (new.favorited_at is distinct from old.favorited_at
          or new.favorited_by is distinct from old.favorited_by) then
    new.updated_at = old.updated_at;
  else
    new.updated_at = now();
  end if;
  return new;
end;
$$;

drop trigger if exists set_pages_updated_at on public.pages;
create trigger set_pages_updated_at
  before update on public.pages
  for each row
  execute function public.set_pages_updated_at();

drop trigger if exists set_blocks_updated_at on public.blocks;
create trigger set_blocks_updated_at
  before update on public.blocks
  for each row
  execute function public.set_updated_at();

drop trigger if exists set_database_views_updated_at on public.database_views;
create trigger set_database_views_updated_at
  before update on public.database_views
  for each row
  execute function public.set_updated_at();

drop trigger if exists set_files_updated_at on public.files;
create trigger set_files_updated_at
  before update on public.files
  for each row
  execute function public.set_updated_at();

create or replace function public.is_allowed_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.allowed_emails
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

alter table public.pages enable row level security;
alter table public.blocks enable row level security;
alter table public.database_views enable row level security;
alter table public.activity_log enable row level security;
alter table public.files enable row level security;
alter table public.api_keys enable row level security;
alter table public.oauth_clients enable row level security;
alter table public.oauth_codes enable row level security;
alter table public.oauth_tokens enable row level security;
alter table public.allowed_emails enable row level security;

drop policy if exists "pages_select_allowed" on public.pages;
create policy "pages_select_allowed"
  on public.pages
  for select
  to authenticated
  using (public.is_allowed_user());

drop policy if exists "blocks_select_allowed" on public.blocks;
create policy "blocks_select_allowed"
  on public.blocks
  for select
  to authenticated
  using (public.is_allowed_user());

drop policy if exists "database_views_select_allowed" on public.database_views;
create policy "database_views_select_allowed"
  on public.database_views
  for select
  to authenticated
  using (public.is_allowed_user());

drop policy if exists "activity_log_select_allowed" on public.activity_log;
create policy "activity_log_select_allowed"
  on public.activity_log
  for select
  to authenticated
  using (public.is_allowed_user());

drop policy if exists "files_select_allowed" on public.files;
create policy "files_select_allowed"
  on public.files
  for select
  to authenticated
  using (public.is_allowed_user());

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pages'
    ) then
      alter publication supabase_realtime add table public.pages;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'blocks'
    ) then
      alter publication supabase_realtime add table public.blocks;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'database_views'
    ) then
      alter publication supabase_realtime add table public.database_views;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'files'
    ) then
      alter publication supabase_realtime add table public.files;
    end if;
  end if;
end
$$;

insert into storage.buckets (id, name, public)
values ('workspace-files', 'workspace-files', false)
on conflict (id) do nothing;

create table if not exists public.import_archives (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  mime_type text not null default 'application/zip',
  size_bytes bigint not null default 0,
  storage_path text not null unique,
  status text not null default 'stored',
  summary jsonb not null default '{}'::jsonb,
  created_by text,
  created_at timestamptz not null default now(),
  last_processed_at timestamptz
);

alter table public.import_archives enable row level security;

drop policy if exists "Allow authenticated read import_archives" on public.import_archives;
create policy "Allow authenticated read import_archives"
  on public.import_archives
  for select
  to authenticated
  using (true);

-- Global workspace tasks (Kanban + Calendar), independent of pages.
create table if not exists public.workspace_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'review', 'done')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  assignee_email text default null,
  start_date date default null,
  due_date date default null,
  position double precision not null default 0,
  tags jsonb not null default '[]'::jsonb,
  linked_page_id uuid references public.pages(id) on delete set null,
  created_by text,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workspace_tasks_status_pos_idx on public.workspace_tasks (status, position);
create index if not exists workspace_tasks_due_date_idx on public.workspace_tasks (due_date);

drop trigger if exists set_workspace_tasks_updated_at on public.workspace_tasks;
create trigger set_workspace_tasks_updated_at
  before update on public.workspace_tasks
  for each row execute function public.set_updated_at();

alter table public.workspace_tasks enable row level security;

drop policy if exists "workspace_tasks_select_allowed" on public.workspace_tasks;
create policy "workspace_tasks_select_allowed"
  on public.workspace_tasks
  for select
  to authenticated
  using (public.is_allowed_user());

-- Page & block comments
create table if not exists public.page_comments (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.pages(id) on delete cascade,
  block_id uuid default null,
  author_email text not null,
  body text not null,
  resolved_at timestamptz default null,
  created_at timestamptz not null default now()
);

create index if not exists page_comments_page_created_idx on public.page_comments (page_id, created_at);

alter table public.page_comments enable row level security;

drop policy if exists "page_comments_select_allowed" on public.page_comments;
create policy "page_comments_select_allowed"
  on public.page_comments
  for select
  to authenticated
  using (public.is_allowed_user());

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'workspace_tasks'
    ) then
      alter publication supabase_realtime add table public.workspace_tasks;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'page_comments'
    ) then
      alter publication supabase_realtime add table public.page_comments;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'activity_log'
    ) then
      alter publication supabase_realtime add table public.activity_log;
    end if;
  end if;
end
$$;
