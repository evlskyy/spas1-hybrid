begin;

create table if not exists public.spas1_finance_obligation_folders (
  id uuid primary key default gen_random_uuid(),
  sppg_id uuid not null references public.spas1_organizations(id) on delete cascade,
  direction text not null check (direction in ('payable', 'receivable')),
  folder_name text not null,
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  constraint spas1_finance_obligation_folders_scope_key unique (id, sppg_id, direction),
  check (length(btrim(folder_name)) between 1 and 80)
);

create unique index if not exists spas1_finance_obligation_folders_name_key
  on public.spas1_finance_obligation_folders (sppg_id, direction, lower(folder_name));

alter table public.spas1_finance_obligations
  add column if not exists folder_id uuid;

do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select conname
    from pg_constraint
    where conrelid = 'public.spas1_finance_obligations'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%source_purchase_id%'
  loop
    execute format('alter table public.spas1_finance_obligations drop constraint %I', v_constraint_name);
  end loop;
end
$$;

alter table public.spas1_finance_obligations
  add constraint spas1_finance_obligations_source_purchase_direction_check
  check (direction = 'payable' or (direction = 'receivable' and source_purchase_id is null));

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.spas1_finance_obligations'::regclass
      and conname = 'spas1_finance_obligations_folder_scope_fkey'
  ) then
    alter table public.spas1_finance_obligations
      add constraint spas1_finance_obligations_folder_scope_fkey
      foreign key (folder_id, sppg_id, direction)
      references public.spas1_finance_obligation_folders (id, sppg_id, direction)
      on delete restrict;
  end if;
end
$$;

create index if not exists spas1_finance_obligations_folder_idx
  on public.spas1_finance_obligations (sppg_id, folder_id)
  where folder_id is not null;

alter table public.spas1_finance_obligation_folders enable row level security;
revoke all on public.spas1_finance_obligation_folders from public, anon;
grant select on public.spas1_finance_obligation_folders to authenticated;

drop policy if exists "Finance obligation folders tenant admin read"
  on public.spas1_finance_obligation_folders;
create policy "Finance obligation folders tenant admin read"
  on public.spas1_finance_obligation_folders for select to authenticated
  using (
    sppg_id = public.spas1_current_sppg_id()
    and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

create or replace function public.spas1_create_finance_obligation_folder(
  p_direction text,
  p_folder_name text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sppg_id uuid := public.spas1_current_sppg_id();
  v_folder public.spas1_finance_obligation_folders%rowtype;
begin
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then
    raise exception 'Hanya SUPER ADMIN yang dapat membuat folder Hutang/Piutang.';
  end if;
  if v_sppg_id is null
     or p_direction is null or p_direction not in ('payable', 'receivable')
     or nullif(btrim(p_folder_name), '') is null
     or length(btrim(p_folder_name)) > 80 then
    raise exception 'Jenis dan nama folder Hutang/Piutang tidak valid.';
  end if;

  insert into public.spas1_finance_obligation_folders (sppg_id, direction, folder_name)
  values (v_sppg_id, p_direction, btrim(p_folder_name))
  returning * into v_folder;

  return jsonb_build_object(
    'id', v_folder.id,
    'direction', v_folder.direction,
    'folder_name', v_folder.folder_name
  );
end;
$$;

create or replace function public.spas1_create_finance_obligation(
  p_direction text,
  p_party_name text,
  p_description text,
  p_amount numeric,
  p_due_date date,
  p_folder_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sppg_id uuid := public.spas1_current_sppg_id();
  v_obligation public.spas1_finance_obligations%rowtype;
begin
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then
    raise exception 'Hanya SUPER ADMIN yang dapat mencatat Hutang/Piutang.';
  end if;
  if v_sppg_id is null
     or p_direction is null or p_direction not in ('payable', 'receivable')
     or nullif(btrim(p_party_name), '') is null or length(p_party_name) > 160
     or nullif(btrim(p_description), '') is null or length(p_description) > 500
     or p_amount is null or p_amount <= 0 or p_amount > 999999999999.99
     or p_amount::text in ('NaN', 'Infinity', '-Infinity')
     or p_amount <> round(p_amount, 2) then
    raise exception 'Pihak, keterangan, dan nilai Hutang/Piutang harus valid.';
  end if;
  if p_folder_id is not null and not exists (
    select 1
    from public.spas1_finance_obligation_folders
    where id = p_folder_id
      and sppg_id = v_sppg_id
      and direction = p_direction
  ) then
    raise exception 'Folder tidak ditemukan untuk jenis Hutang/Piutang ini.';
  end if;

  insert into public.spas1_finance_obligations (
    sppg_id, direction, source_purchase_id, folder_id, party_name, description, total_amount, due_date
  ) values (
    v_sppg_id, p_direction, null, p_folder_id, btrim(p_party_name), btrim(p_description), p_amount, p_due_date
  ) returning * into v_obligation;

  return jsonb_build_object('id', v_obligation.id, 'status', v_obligation.status);
end;
$$;

revoke all on function public.spas1_create_finance_obligation_folder(text, text) from public, anon;
revoke all on function public.spas1_create_finance_obligation(text, text, text, numeric, date, uuid) from public, anon;
grant execute on function public.spas1_create_finance_obligation_folder(text, text) to authenticated;
grant execute on function public.spas1_create_finance_obligation(text, text, text, numeric, date, uuid) to authenticated;

commit;
