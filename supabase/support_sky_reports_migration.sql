begin;

create table if not exists public.spas1_support_reports (
  sppg_id uuid primary key references public.spas1_organizations(id) on delete cascade,
  reported_at timestamptz not null default now(),
  reported_by uuid references auth.users(id) on delete set null
);

create index if not exists spas1_support_reports_reported_at_idx
  on public.spas1_support_reports (reported_at desc);

alter table public.spas1_support_reports enable row level security;
revoke all on public.spas1_support_reports from public, anon, authenticated;
grant all on public.spas1_support_reports to service_role;

commit;
