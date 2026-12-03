begin;

create table if not exists public.spas1_admin_internal_chat_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  sender_role text not null check (sender_role in ('platform_admin', 'super_spas1')),
  sender_name text not null check (length(btrim(sender_name)) between 1 and 120),
  content text not null check (length(btrim(content)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists spas1_admin_internal_chat_messages_created_idx
  on public.spas1_admin_internal_chat_messages (created_at desc);

create table if not exists public.spas1_admin_internal_chat_reads (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_read_at timestamptz not null default 'epoch'::timestamptz
);

alter table public.spas1_admin_internal_chat_messages enable row level security;
alter table public.spas1_admin_internal_chat_reads enable row level security;

revoke all on public.spas1_admin_internal_chat_messages from public, anon, authenticated;
revoke all on public.spas1_admin_internal_chat_reads from public, anon, authenticated;
grant select, insert, update, delete on public.spas1_admin_internal_chat_messages to service_role;
grant select, insert, update, delete on public.spas1_admin_internal_chat_reads to service_role;

commit;
