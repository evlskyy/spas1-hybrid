begin;

create table if not exists public.spas1_testimonials (
  id uuid primary key default gen_random_uuid(),
  sppg_id uuid not null unique references public.spas1_organizations(id) on delete cascade,
  author_user_id uuid not null references auth.users(id) on delete cascade,
  quote text not null check (length(btrim(quote)) between 1 and 800),
  public_consent boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.spas1_testimonials enable row level security;
revoke all on public.spas1_testimonials from public, anon, authenticated;
grant select, insert, update, delete on public.spas1_testimonials to service_role;

create or replace function public.spas1_public_testimonials()
returns table (name text, quote text, context text)
language sql
stable
security definer
set search_path = ''
as $$
  select organization.name, testimonial.quote, 'SPPG terdaftar dan terverifikasi'::text
  from public.spas1_testimonials as testimonial
  join public.spas1_organizations as organization
    on organization.id = testimonial.sppg_id
  join auth.users as author
    on author.id = testimonial.author_user_id
  join public.spas1_memberships as membership
    on membership.user_id = author.id
    and membership.sppg_id = organization.id
  where organization.status = 'active'
    and author.email_confirmed_at is not null
    and membership.member_role = 'admin'
    and membership.status = 'active'
    and testimonial.public_consent is true
  order by testimonial.updated_at desc;
$$;

revoke all on function public.spas1_public_testimonials() from public;
grant execute on function public.spas1_public_testimonials() to anon, authenticated, service_role;

commit;
