begin;

create table if not exists public.spas1_mfa_enforced_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled_at timestamptz not null default now()
);

alter table public.spas1_mfa_enforced_users enable row level security;
revoke all on public.spas1_mfa_enforced_users from public, anon, authenticated;
grant select, insert, delete on public.spas1_mfa_enforced_users to service_role;

create or replace function public.spas1_mfa_session_allowed()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select auth.uid() is null
    or not exists (
      select 1
      from public.spas1_mfa_enforced_users
      where user_id = auth.uid()
    )
    or auth.jwt() ->> 'aal' = 'aal2';
$$;

revoke all on function public.spas1_mfa_session_allowed() from public, anon;
grant execute on function public.spas1_mfa_session_allowed() to authenticated, service_role;

do $$
declare
  guarded_table record;
  policy_name constant text := 'spas1_mfa_assurance_guard';
begin
  for guarded_table in
    select namespace.nspname as schema_name, relation.relname as table_name
    from pg_class as relation
    join pg_namespace as namespace on namespace.oid = relation.relnamespace
    where relation.relkind in ('r', 'p')
      and relation.relrowsecurity
      and (
        namespace.nspname = 'public'
        or (namespace.nspname = 'storage' and relation.relname = 'objects')
      )
      and not (
        namespace.nspname = 'public'
        and relation.relname = 'spas1_mfa_enforced_users'
      )
  loop
    execute format(
      'drop policy if exists %I on %I.%I',
      policy_name,
      guarded_table.schema_name,
      guarded_table.table_name
    );
    execute format(
      'create policy %I on %I.%I as restrictive for all to authenticated using ((select public.spas1_mfa_session_allowed())) with check ((select public.spas1_mfa_session_allowed()))',
      policy_name,
      guarded_table.schema_name,
      guarded_table.table_name
    );
  end loop;
end;
$$;

commit;
