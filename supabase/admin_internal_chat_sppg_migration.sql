begin;

alter table public.spas1_admin_internal_chat_messages
  add column if not exists sppg_id uuid references public.spas1_organizations(id) on delete cascade;

alter table public.spas1_admin_internal_chat_messages
  drop constraint if exists spas1_admin_internal_chat_messages_sender_role_check;

update public.spas1_admin_internal_chat_messages as message
set
  sppg_id = organization.id,
  sender_role = 'sppg_admin',
  sender_name = 'Super Admin SPPG ' || organization.name
from (
  select membership.user_id, (array_agg(membership.sppg_id))[1] as sppg_id
  from public.spas1_memberships as membership
  join public.spas1_organizations as organization
    on organization.id = membership.sppg_id
  where membership.member_role = 'admin'
    and membership.status = 'active'
    and organization.status = 'active'
  group by membership.user_id
  having count(*) = 1
) as membership
join public.spas1_organizations as organization
  on organization.id = membership.sppg_id
where message.sender_id = membership.user_id
  and message.sender_role = 'platform_admin'
  and message.sppg_id is null;

alter table public.spas1_admin_internal_chat_messages
  add constraint spas1_admin_internal_chat_messages_sender_role_check
  check (sender_role in ('platform_admin', 'sppg_admin', 'super_spas1'));

create index if not exists spas1_admin_internal_chat_messages_thread_created_idx
  on public.spas1_admin_internal_chat_messages (sppg_id, created_at desc);

alter table public.spas1_admin_internal_chat_reads
  add column if not exists sppg_id uuid references public.spas1_organizations(id) on delete cascade;

update public.spas1_admin_internal_chat_reads as read_state
set sppg_id = membership.sppg_id
from (
  select membership.user_id, (array_agg(membership.sppg_id))[1] as sppg_id
  from public.spas1_memberships as membership
  join public.spas1_organizations as organization
    on organization.id = membership.sppg_id
  where membership.member_role = 'admin'
    and membership.status = 'active'
    and organization.status = 'active'
  group by membership.user_id
  having count(*) = 1
) as membership
where read_state.user_id = membership.user_id
  and read_state.sppg_id is null;

delete from public.spas1_admin_internal_chat_reads
where sppg_id is null;

alter table public.spas1_admin_internal_chat_reads
  drop constraint if exists spas1_admin_internal_chat_reads_pkey;
alter table public.spas1_admin_internal_chat_reads
  alter column sppg_id set not null;
alter table public.spas1_admin_internal_chat_reads
  add constraint spas1_admin_internal_chat_reads_pkey primary key (user_id, sppg_id);

create or replace function public.spas1_admin_internal_chat_inbox(p_user_id uuid)
returns table (
  sppg_id uuid,
  sppg_name text,
  sppg_status text,
  last_message_id uuid,
  last_sender_id uuid,
  last_sender_role text,
  last_sender_name text,
  last_content text,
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
    latest.id,
    latest.sender_id,
    latest.sender_role,
    latest.sender_name,
    latest.content,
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
    select message.id, message.sender_id, message.sender_role, message.sender_name,
      message.content, message.created_at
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

commit;
