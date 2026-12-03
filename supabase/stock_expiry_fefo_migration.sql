-- FEFO batch tracking for stock logistics.
-- Apply only after purchase_order_management_migration.sql.

create table if not exists public.modul3_stok_logistik_batch (
  "ID" uuid primary key default gen_random_uuid(),
  sppg_id uuid not null references public.spas1_organizations(id) on delete cascade,
  "Transaksi Masuk ID" uuid not null references public."modul3_stok_logistik_transaksi"("ID") on delete cascade,
  "Item ID" text not null,
  "Nama Item" text not null,
  "Kode Batch" text not null default '',
  "Satuan" text not null,
  "Jumlah Awal" numeric not null check ("Jumlah Awal" >= 0),
  "Jumlah Tersisa" numeric not null check ("Jumlah Tersisa" >= 0),
  "Tanggal Kedaluwarsa" date not null,
  "Status" text not null default 'Aktif' check ("Status" in ('Aktif', 'Habis', 'Kadaluarsa', 'Dibatalkan')),
  "Dibuat Pada" timestamptz not null default now(),
  "Dibuat Oleh" uuid not null default auth.uid()
);

alter table public.modul3_stok_logistik_batch
  add column if not exists sppg_id uuid references public.spas1_organizations(id) on delete cascade,
  add column if not exists "Status" text not null default 'Aktif';

create index if not exists modul3_stok_logistik_batch_item_expiry_idx
  on public.modul3_stok_logistik_batch (sppg_id, "Item ID", "Tanggal Kedaluwarsa", "Dibuat Pada");

alter table public.modul3_stok_logistik_batch enable row level security;

drop policy if exists "Stock batch admin module manage" on public.modul3_stok_logistik_batch;
create policy "Stock batch admin module manage"
on public.modul3_stok_logistik_batch for all to authenticated
using (public.spas1_has_module_access('stok'))
with check (public.spas1_has_module_access('stok'));

grant select, insert, update, delete on table public.modul3_stok_logistik_batch to authenticated;

create or replace function public.register_stok_logistik_batch(
  p_movement_id uuid,
  p_batch_code text,
  p_expiry_date date,
  p_quantity numeric
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_movement public."modul3_stok_logistik_transaksi"%rowtype;
  v_sppg_id uuid := public.spas1_current_sppg_id();
  v_batch public.modul3_stok_logistik_batch%rowtype;
begin
  if not public.spas1_has_module_access('stok') then
    raise exception 'Akses Modul Stok diperlukan untuk mencatat batch.';
  end if;
  if v_sppg_id is null then raise exception 'Keanggotaan SPPG aktif diperlukan.'; end if;
  if p_movement_id is null or p_expiry_date is null or p_expiry_date < current_date
     or p_quantity is null or p_quantity <= 0 or p_quantity::text in ('NaN', 'Infinity', '-Infinity')
     or length(coalesce(p_batch_code, '')) > 80 then
    raise exception 'Kode batch, tanggal kedaluwarsa, atau jumlah batch tidak valid.';
  end if;

  select * into v_movement
  from public."modul3_stok_logistik_transaksi"
  where "ID" = p_movement_id and "Tipe" = 'Masuk' and "Status" = 'Aktif' and sppg_id = v_sppg_id
  for update;
  if not found then raise exception 'Transaksi stok masuk tidak ditemukan.'; end if;

  insert into public.modul3_stok_logistik_batch (
    sppg_id, "Transaksi Masuk ID", "Item ID", "Nama Item", "Kode Batch",
    "Satuan", "Jumlah Awal", "Jumlah Tersisa", "Tanggal Kedaluwarsa"
  ) values (
    v_sppg_id, v_movement."ID", v_movement."Item ID", v_movement."Nama Item",
    left(coalesce(btrim(p_batch_code), ''), 80), v_movement."Satuan",
    p_quantity, p_quantity, p_expiry_date
  ) returning * into v_batch;

  return to_jsonb(v_batch);
end;
$$;

revoke all on function public.register_stok_logistik_batch(uuid, text, date, numeric) from public, anon;
grant execute on function public.register_stok_logistik_batch(uuid, text, date, numeric) to authenticated;

create or replace function public.consume_stok_logistik_fefo(
  p_item_id text,
  p_quantity numeric
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sppg_id uuid := public.spas1_current_sppg_id();
  v_remaining numeric := coalesce(p_quantity, 0);
  v_batch public.modul3_stok_logistik_batch%rowtype;
  v_used numeric;
  v_allocations jsonb := '[]'::jsonb;
begin
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') not in ('admin', 'module') then
    raise exception 'Akses pemakaian dapur diperlukan untuk memakai batch FEFO.';
  end if;
  if v_sppg_id is null then raise exception 'Keanggotaan SPPG aktif diperlukan.'; end if;
  if nullif(btrim(p_item_id), '') is null or v_remaining <= 0
     or v_remaining::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Item atau jumlah pemakaian FEFO tidak valid.';
  end if;

  for v_batch in
    select * from public.modul3_stok_logistik_batch
    where sppg_id = v_sppg_id
      and "Item ID" = p_item_id
      and "Status" = 'Aktif'
      and "Jumlah Tersisa" > 0
    order by "Tanggal Kedaluwarsa", "Dibuat Pada", "ID"
    for update
  loop
    exit when v_remaining <= 0;
    v_used := least(v_remaining, v_batch."Jumlah Tersisa");
    update public.modul3_stok_logistik_batch
    set "Jumlah Tersisa" = "Jumlah Tersisa" - v_used,
        "Status" = case when "Jumlah Tersisa" - v_used <= 0 then 'Habis' else 'Aktif' end
    where "ID" = v_batch."ID";
    v_allocations := v_allocations || jsonb_build_object(
      'batchId', v_batch."ID",
      'batchCode', v_batch."Kode Batch",
      'expiryDate', v_batch."Tanggal Kedaluwarsa",
      'quantity', v_used
    );
    v_remaining := v_remaining - v_used;
  end loop;

  if v_remaining > 0 then
    raise exception 'Jumlah FEFO tersedia tidak mencukupi kebutuhan pemakaian.';
  end if;

  return jsonb_build_object('allocations', v_allocations);
end;
$$;

revoke all on function public.consume_stok_logistik_fefo(text, numeric) from public, anon;
grant execute on function public.consume_stok_logistik_fefo(text, numeric) to authenticated;

alter table public."modul3_stok_logistik_pemakaian_harian"
  add column if not exists "Alokasi FEFO" jsonb not null default '[]'::jsonb;

drop function if exists public.sync_stok_logistik_usage_fefo();
create or replace function public.sync_stok_logistik_usage_fefo()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old_allocation jsonb;
  v_allocation jsonb;
  v_batch_id uuid;
  v_quantity numeric;
  v_result jsonb;
begin
  if tg_op = 'UPDATE' and coalesce(old."Alokasi FEFO", '[]'::jsonb) <> '[]'::jsonb then
    for v_allocation in select value from jsonb_array_elements(old."Alokasi FEFO")
    loop
      v_batch_id := nullif(v_allocation ->> 'batchId', '')::uuid;
      v_quantity := coalesce((v_allocation ->> 'quantity')::numeric, 0);
      if v_batch_id is not null and v_quantity > 0 then
        update public.modul3_stok_logistik_batch
        set "Jumlah Tersisa" = "Jumlah Tersisa" + v_quantity,
            "Status" = 'Aktif'
        where "ID" = v_batch_id
          and sppg_id = public.spas1_current_sppg_id();
      end if;
    end loop;
  end if;

  if coalesce(new."Status", 'Aktif') <> 'Aktif' or coalesce(new."Jumlah Dipakai", 0) <= 0 then
    new."Alokasi FEFO" := '[]'::jsonb;
    return new;
  end if;

  v_result := public.consume_stok_logistik_fefo(new."Item ID", new."Jumlah Dipakai");
  new."Alokasi FEFO" := coalesce(v_result -> 'allocations', '[]'::jsonb);
  return new;
end;
$$;

revoke all on function public.sync_stok_logistik_usage_fefo() from public, anon;

drop trigger if exists sync_stok_logistik_usage_fefo on public."modul3_stok_logistik_pemakaian_harian";
create trigger sync_stok_logistik_usage_fefo
before insert or update of "Jumlah Dipakai", "Alokasi FEFO", "Item ID", "Status"
on public."modul3_stok_logistik_pemakaian_harian"
for each row execute function public.sync_stok_logistik_usage_fefo();

create or replace function public.cancel_stok_logistik_kitchen_usage(
  p_movement_id uuid,
  p_reason text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_usage public."modul3_stok_logistik_pemakaian_harian"%rowtype;
  v_sppg_id uuid := public.spas1_current_sppg_id();
begin
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') not in ('admin', 'module') then
    raise exception 'Akses pemakaian dapur diperlukan untuk membatalkan catatan.';
  end if;
  if v_sppg_id is null then raise exception 'Keanggotaan SPPG aktif diperlukan.'; end if;
  if p_movement_id is null or length(coalesce(btrim(p_reason), '')) < 5 then
    raise exception 'ID pemakaian dan alasan pembatalan minimal 5 karakter wajib diisi.';
  end if;

  select * into v_usage
  from public."modul3_stok_logistik_pemakaian_harian"
  where "Transaksi Keluar ID" = p_movement_id
    and sppg_id = v_sppg_id
    and "Status" = 'Aktif'
  for update;
  if not found then raise exception 'Catatan pemakaian tidak ditemukan atau sudah dibatalkan.'; end if;

  update public."modul3_stok_logistik_pemakaian_harian"
  set "Status" = 'Dibatalkan',
      "Dibatalkan Pada" = clock_timestamp(),
      "Dibatalkan Oleh" = auth.uid(),
      "Alasan Pembatalan" = left(btrim(p_reason), 500)
  where "Transaksi Keluar ID" = p_movement_id
    and sppg_id = v_sppg_id
    and "Status" = 'Aktif'
  returning * into v_usage;

  return jsonb_build_object('usage', to_jsonb(v_usage));
end;
$$;

revoke all on function public.cancel_stok_logistik_kitchen_usage(uuid, text) from public, anon;
grant execute on function public.cancel_stok_logistik_kitchen_usage(uuid, text) to authenticated;
