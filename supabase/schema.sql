-- Second Brain Workspace — Idempotent Supabase Schema

create table if not exists public.pages (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.pages(id) on delete cascade,
  title text not null default 'Untitled',
  icon text,
  is_template boolean not null default false,
  archived boolean not null default false,
  position double precision not null default 0,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.blocks (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.pages(id) on delete cascade,
  type text not null,
  position double precision not null default 0,
  content jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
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

create table if not exists public.allowed_emails (
  email text primary key check (email = lower(email))
);

create index if not exists blocks_page_pos_idx on public.blocks (page_id, position);
create index if not exists blocks_type_idx on public.blocks (type);
create index if not exists pages_parent_pos_idx on public.pages (parent_id, position);
create index if not exists files_page_idx on public.files (page_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_pages_updated_at on public.pages;
create trigger set_pages_updated_at
  before update on public.pages
  for each row
  execute function public.set_updated_at();

drop trigger if exists set_blocks_updated_at on public.blocks;
create trigger set_blocks_updated_at
  before update on public.blocks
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
alter table public.files enable row level security;
alter table public.api_keys enable row level security;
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
