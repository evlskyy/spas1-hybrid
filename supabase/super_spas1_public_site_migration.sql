begin;

create table if not exists public.spas1_public_updates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 140),
  category text not null check (length(btrim(category)) between 1 and 60),
  summary text not null check (length(btrim(summary)) between 1 and 320),
  content text not null check (length(btrim(content)) between 1 and 8000),
  image_path text check (
    image_path is null or
    image_path ~ '^global/landing/[0-9a-fA-F-]{36}\.(png|jpe?g|webp)$'
  ),
  video_url text check (
    video_url is null or
    video_url ~* '^https://(www\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)/'
  ),
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'draft' and published_at is null) or (status = 'published' and published_at is not null))
);

create index if not exists spas1_public_updates_published_idx
  on public.spas1_public_updates (published_at desc)
  where status = 'published';

alter table public.spas1_public_updates enable row level security;
revoke all on public.spas1_public_updates from public, anon, authenticated;
grant select on public.spas1_public_updates to anon, authenticated;
grant all on public.spas1_public_updates to service_role;

drop policy if exists "Public can read published SPAS1 updates" on public.spas1_public_updates;
create policy "Public can read published SPAS1 updates"
  on public.spas1_public_updates
  for select
  to anon, authenticated
  using (status = 'published');

create table if not exists public.spas1_public_site_config (
  id text primary key check (id = 'landing'),
  config jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.spas1_public_site_config enable row level security;
revoke all on public.spas1_public_site_config from public, anon, authenticated;
grant select on public.spas1_public_site_config to anon, authenticated;
grant all on public.spas1_public_site_config to service_role;

drop policy if exists "Public can read SPAS1 landing configuration" on public.spas1_public_site_config;
create policy "Public can read SPAS1 landing configuration"
  on public.spas1_public_site_config
  for select
  to anon, authenticated
  using (id = 'landing');

commit;
