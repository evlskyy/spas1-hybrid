begin;

alter table public.spas1_admin_internal_chat_messages
  add column if not exists retracted_at timestamptz;

alter table public.spas1_admin_internal_chat_messages
  add column if not exists retracted_by uuid references auth.users(id) on delete set null;

create table if not exists public.spas1_admin_internal_chat_hidden_messages (
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.spas1_admin_internal_chat_messages(id) on delete cascade,
  hidden_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

create index if not exists spas1_admin_internal_chat_hidden_message_idx
  on public.spas1_admin_internal_chat_hidden_messages (message_id);

alter table public.spas1_admin_internal_chat_hidden_messages enable row level security;
revoke all on public.spas1_admin_internal_chat_hidden_messages from public, anon, authenticated;
grant select, insert, update, delete on public.spas1_admin_internal_chat_hidden_messages to service_role;

create or replace function public.spas1_admin_internal_chat_visible_messages(
  p_user_id uuid,
  p_sppg_id uuid,
  p_offset integer default 0,
  p_limit integer default 101,
  p_newest_first boolean default true
)
returns setof public.spas1_admin_internal_chat_messages
language sql
stable
security definer
set search_path = ''
as $$
  select message.*
  from public.spas1_admin_internal_chat_messages as message
  where message.sppg_id = p_sppg_id
    and not exists (
      select 1
      from public.spas1_admin_internal_chat_hidden_messages as hidden
      where hidden.user_id = p_user_id
        and hidden.message_id = message.id
    )
  order by
    case when p_newest_first then message.created_at end desc,
    case when p_newest_first then message.id end desc,
    case when not p_newest_first then message.created_at end asc,
    case when not p_newest_first then message.id end asc
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 101), 1), 501);
$$;

revoke all on function public.spas1_admin_internal_chat_visible_messages(uuid, uuid, integer, integer, boolean)
  from public, anon, authenticated;
grant execute on function public.spas1_admin_internal_chat_visible_messages(uuid, uuid, integer, integer, boolean)
  to service_role;

create or replace function public.spas1_admin_internal_chat_unread_count(
  p_user_id uuid,
  p_sppg_id uuid
)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::bigint
  from public.spas1_admin_internal_chat_messages as message
  left join public.spas1_admin_internal_chat_reads as read_state
    on read_state.user_id = p_user_id
    and read_state.sppg_id = p_sppg_id
  where message.sppg_id = p_sppg_id
    and message.sender_id <> p_user_id
    and message.created_at > coalesce(read_state.last_read_at, 'epoch'::timestamptz)
    and not exists (
      select 1
      from public.spas1_admin_internal_chat_hidden_messages as hidden
      where hidden.user_id = p_user_id
        and hidden.message_id = message.id
    );
$$;

revoke all on function public.spas1_admin_internal_chat_unread_count(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.spas1_admin_internal_chat_unread_count(uuid, uuid)
  to service_role;

create or replace function public.spas1_admin_internal_chat_inbox(p_user_id uuid)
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
        and not exists (
          select 1
          from public.spas1_admin_internal_chat_hidden_messages as hidden
          where hidden.user_id = p_user_id
            and hidden.message_id = unread.id
        )
    )
  from public.spas1_organizations as organization
  join lateral (
    select message.created_at
    from public.spas1_admin_internal_chat_messages as message
    where message.sppg_id = organization.id
      and not exists (
        select 1
        from public.spas1_admin_internal_chat_hidden_messages as hidden
        where hidden.user_id = p_user_id
          and hidden.message_id = message.id
      )
    order by message.created_at desc, message.id desc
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
