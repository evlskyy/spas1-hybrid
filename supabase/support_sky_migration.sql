begin;

create table if not exists public.spas1_support_payments (
  id uuid primary key default gen_random_uuid(),
  order_id text not null unique check (order_id ~ '^SUP-[0-9a-f-]{36}$'),
  donor_name text not null check (length(btrim(donor_name)) between 1 and 120),
  donor_message text not null default '' check (length(donor_message) <= 500),
  amount bigint not null check (amount >= 20000),
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'expired')),
  midtrans_transaction_id text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists spas1_support_payments_recent_idx
  on public.spas1_support_payments (created_at desc);

alter table public.spas1_support_payments enable row level security;
revoke all on public.spas1_support_payments from public, anon, authenticated;
grant select, insert, update on public.spas1_support_payments to service_role;

create table if not exists public.spas1_support_checkout_rate_limits (
  ip_hash text primary key check (ip_hash ~ '^[a-f0-9]{64}$'),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count between 1 and 6)
);

alter table public.spas1_support_checkout_rate_limits enable row level security;
revoke all on public.spas1_support_checkout_rate_limits from public, anon, authenticated;
grant select, insert, update, delete
  on public.spas1_support_checkout_rate_limits to service_role;

create or replace function public.spas1_support_allow_checkout(p_ip_hash text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_count integer;
begin
  if p_ip_hash !~ '^[a-f0-9]{64}$' then
    return false;
  end if;

  insert into public.spas1_support_checkout_rate_limits as current_limit
    (ip_hash, window_started_at, request_count)
  values (p_ip_hash, now(), 1)
  on conflict (ip_hash) do update
  set window_started_at = case
        when current_limit.window_started_at <= now() - interval '1 hour'
          then now()
        else current_limit.window_started_at
      end,
      request_count = case
        when current_limit.window_started_at <= now() - interval '1 hour'
          then 1
        else least(current_limit.request_count + 1, 6)
      end
  returning request_count into current_count;

  delete from public.spas1_support_checkout_rate_limits
  where window_started_at < now() - interval '1 hour';

  return current_count <= 5;
end;
$$;

revoke all on function public.spas1_support_allow_checkout(text)
  from public, anon, authenticated;
grant execute on function public.spas1_support_allow_checkout(text) to service_role;

commit;
