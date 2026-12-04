begin;

alter table public.spas1_admin_internal_chat_reads
  add column if not exists reader_role text;

update public.spas1_admin_internal_chat_reads
set reader_role = 'sppg_admin'
where reader_role is null
  and sppg_id is not null;

alter table public.spas1_admin_internal_chat_reads
  alter column reader_role set not null;

alter table public.spas1_admin_internal_chat_reads
  drop constraint if exists spas1_admin_internal_chat_reads_reader_role_check;
alter table public.spas1_admin_internal_chat_reads
  add constraint spas1_admin_internal_chat_reads_reader_role_check
  check (reader_role in ('sppg_admin', 'super_spas1'));

create table if not exists public.spas1_admin_internal_chat_presence (
  user_id uuid primary key references auth.users(id) on delete cascade,
  sppg_id uuid references public.spas1_organizations(id) on delete cascade,
  participant_role text not null check (participant_role in ('sppg_admin', 'super_spas1')),
  last_seen_at timestamptz not null default now()
);

create index if not exists spas1_admin_internal_chat_presence_status_idx
  on public.spas1_admin_internal_chat_presence (sppg_id, participant_role, last_seen_at desc);

alter table public.spas1_admin_internal_chat_presence enable row level security;
revoke all on public.spas1_admin_internal_chat_presence from public, anon, authenticated;
grant select, insert, update, delete on public.spas1_admin_internal_chat_presence to service_role;

create or replace function public.spas1_admin_internal_chat_purge_expired()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.spas1_admin_internal_chat_messages
  where created_at < now() - interval '30 days';

  delete from public.spas1_admin_internal_chat_reads
  where last_read_at < now() - interval '30 days';

  delete from public.spas1_admin_internal_chat_presence
  where last_seen_at < now() - interval '30 days';
end;
$$;

revoke all on function public.spas1_admin_internal_chat_purge_expired() from public, anon, authenticated;
grant execute on function public.spas1_admin_internal_chat_purge_expired() to service_role;

drop function if exists public.spas1_admin_internal_chat_inbox(uuid);
create function public.spas1_admin_internal_chat_inbox(p_user_id uuid)
returns table (
  sppg_id uuid,
  sppg_name text,
  sppg_status text,
  last_message_at timestamptz,
  unread_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    organization.id,
    organization.name,
    organization.status,
    latest.created_at,
    (
      select count(*)::bigint
      from public.spas1_admin_internal_chat_messages as unread
      where unread.sppg_id = organization.id
        and unread.sender_id <> p_user_id
        and unread.created_at > coalesce(read_state.last_read_at, 'epoch'::timestamptz)
    )
  from public.spas1_organizations as organization
  join lateral (
    select message.created_at
    from public.spas1_admin_internal_chat_messages as message
    where message.sppg_id = organization.id
    order by message.created_at desc
    limit 1
  ) as latest on true
  left join public.spas1_admin_internal_chat_reads as read_state
    on read_state.sppg_id = organization.id
    and read_state.user_id = p_user_id
  where organization.status = 'active'
  order by latest.created_at desc;
$$;

revoke all on function public.spas1_admin_internal_chat_inbox(uuid) from public, anon, authenticated;
grant execute on function public.spas1_admin_internal_chat_inbox(uuid) to service_role;

create extension if not exists pg_cron;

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
