begin;

create extension if not exists pg_net;

alter table public.spas1_admin_internal_chat_messages
  add column if not exists message_type text not null default 'text'
    check (message_type in ('text', 'image', 'file', 'voice', 'location', 'live_location'));

alter table public.spas1_admin_internal_chat_messages
  add column if not exists metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object');

alter table public.spas1_admin_internal_chat_reads
  add column if not exists is_archived boolean not null default false;

alter table public.spas1_admin_internal_chat_reads
  add column if not exists archived_at timestamptz;

create table if not exists public.spas1_admin_internal_chat_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  settings jsonb not null default '{"sound_notifications": true, "auto_download_media": true}'::jsonb
    check (jsonb_typeof(settings) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.spas1_admin_internal_chat_settings enable row level security;
revoke all on public.spas1_admin_internal_chat_settings from public, anon, authenticated;
grant select, insert, update, delete on public.spas1_admin_internal_chat_settings to service_role;

create table if not exists public.spas1_admin_internal_chat_cleanup_secrets (
  id text primary key check (id = 'media-purge'),
  secret text not null,
  created_at timestamptz not null default now()
);

alter table public.spas1_admin_internal_chat_cleanup_secrets enable row level security;
revoke all on public.spas1_admin_internal_chat_cleanup_secrets from public, anon, authenticated;
grant select, insert, update, delete on public.spas1_admin_internal_chat_cleanup_secrets to service_role;

insert into public.spas1_admin_internal_chat_cleanup_secrets (id, secret)
values ('media-purge', gen_random_uuid()::text || gen_random_uuid()::text)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'spas1-admin-internal-chat',
  'spas1-admin-internal-chat',
  false,
  52428800,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/avif',
    'image/heic',
    'image/heif',
    'application/pdf',
    'text/plain',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/mpeg',
    'audio/wav',
    'audio/aac'
  ]
)
on conflict (id) do update
set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.spas1_admin_internal_chat_purge_expired()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  cleanup_token text;
begin
  select secret into cleanup_token
  from public.spas1_admin_internal_chat_cleanup_secrets
  where id = 'media-purge';

  if cleanup_token is null then
    raise exception 'Super Chat cleanup token is not configured.';
  end if;

  perform net.http_post(
    url := 'https://kgmmbjcpztioelowwdra.supabase.co/functions/v1/admin-internal-chat',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || cleanup_token
    ),
    body := '{"action":"purgeExpired"}'::jsonb,
    timeout_milliseconds := 20000
  );
end;
$$;

revoke all on function public.spas1_admin_internal_chat_purge_expired() from public, anon, authenticated;
grant execute on function public.spas1_admin_internal_chat_purge_expired() to service_role;

do $$
declare
  existing_job record;
begin
  for existing_job in
    select jobid
    from cron.job
    where jobname = 'spas1-admin-chat-purge-expired'
  loop
    perform cron.unschedule(existing_job.jobid);
  end loop;

  perform cron.schedule(
    'spas1-admin-chat-purge-expired',
    '0 * * * *',
    'select public.spas1_admin_internal_chat_purge_expired();'
  );
end;
$$;

commit;
