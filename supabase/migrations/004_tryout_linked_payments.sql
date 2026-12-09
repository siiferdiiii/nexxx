-- ============================================================================
-- NEXORA TRYOUT V2 — PATCH 004: PRODUK LYNK.ID TERHUBUNG LANGSUNG KE TRYOUT BERBAYAR
-- Jalankan file ini di Supabase SQL Editor untuk:
-- 1) Menghubungkan produk Lynk.id langsung ke Paket Tryout Berbayar (is_free = false)
-- 2) Menghapus 4 produk bundel dummy bawaan sebelumnya
-- 3) Membuka akses per-paket tryout spesifik (tryout:<id>) + menampilkan status terkunci yang akurat
-- ============================================================================

-- 1. HAPUS CONSTRAINT LAMA PADA KOLOM SCOPE AGAR MENDUKUNG AKSES PER-PAKET ('tryout:<uuid>')
do $$
declare
  r record;
begin
  for r in
    select tc.table_name, tc.constraint_name
    from information_schema.table_constraints tc
    join information_schema.constraint_column_usage ccu
      on tc.constraint_name = ccu.constraint_name and tc.table_schema = ccu.table_schema
    where tc.table_schema = 'public'
      and tc.constraint_type = 'CHECK'
      and tc.table_name in ('user_entitlements', 'vouchers', 'payment_products', 'payment_orders')
      and ccu.column_name = 'scope'
  loop
    execute format('alter table public.%I drop constraint if exists %I', r.table_name, r.constraint_name);
  end loop;
end $$;

alter table public.user_entitlements
  drop constraint if exists user_entitlements_scope_valid,
  add constraint user_entitlements_scope_valid check (
    scope in ('all', 'cpns', 'utbk', 'kedinasan', 'sekolah')
    or scope like 'tryout:%'
  );

alter table public.vouchers
  add column if not exists tryout_id uuid references public.tryouts(id) on delete cascade;

alter table public.vouchers
  drop constraint if exists vouchers_scope_valid,
  add constraint vouchers_scope_valid check (
    scope in ('all', 'cpns', 'utbk', 'kedinasan', 'sekolah')
    or scope like 'tryout:%'
  );

-- 2. HUBUNGKAN TABEL PAYMENT_PRODUCTS & PAYMENT_ORDERS KE PAKET TRYOUT BERBAYAR
alter table public.payment_products
  add column if not exists tryout_id uuid references public.tryouts(id) on delete cascade;

-- Bersihkan produk bundel dummy lama yang tidak terhubung ke Bank Tryout & Soal
delete from public.payment_products where tryout_id is null;

alter table public.payment_products
  drop constraint if exists payment_products_scope_valid,
  add constraint payment_products_scope_valid check (
    scope in ('all', 'cpns', 'utbk', 'kedinasan', 'sekolah')
    or scope like 'tryout:%'
  );

alter table public.payment_products
  drop constraint if exists payment_products_tryout_id_key,
  add constraint payment_products_tryout_id_key unique (tryout_id);

alter table public.payment_orders
  add column if not exists tryout_id uuid references public.tryouts(id) on delete set null;

alter table public.payment_orders
  drop constraint if exists payment_orders_scope_valid,
  add constraint payment_orders_scope_valid check (
    scope in ('all', 'cpns', 'utbk', 'kedinasan', 'sekolah')
    or scope like 'tryout:%'
  );

-- 3. TRIGGER OTOMATIS: TOLAK PRODUK LYNK.ID UNTUK PAKET GRATIS
create or replace function public.enforce_paid_tryout_product()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tryout public.tryouts;
begin
  if new.tryout_id is null then
    raise exception 'Produk Lynk.id wajib memilih salah satu paket dari Bank Tryout & Soal.';
  end if;

  select * into v_tryout from public.tryouts where id = new.tryout_id;
  if not found then
    raise exception 'Paket tryout tidak ditemukan di Bank Tryout & Soal.';
  end if;

  if v_tryout.is_free then
    raise exception 'Paket "%" berstatus Gratis. Ubah aksesnya menjadi Berbayar/Voucher terlebih dahulu di Bank Tryout & Soal.', v_tryout.title;
  end if;

  -- Pastikan scope selalu mengunci tepat ke paket tryout tersebut
  new.scope := 'tryout:' || new.tryout_id::text;
  return new;
end;
$$;

drop trigger if exists trg_enforce_paid_tryout_product on public.payment_products;
create trigger trg_enforce_paid_tryout_product
  before insert or update on public.payment_products
  for each row execute function public.enforce_paid_tryout_product();

-- 4. PERBARUI LIST_CATALOG: TAMPILKAN STATUS TERKUNCI SEBENARNYA (TANPA BYPASS ADMIN DI LABEL KATALOG)
--    Catatan: Admin tetap bisa menguji ruang ujian CAT lewat tombol "Uji CAT (Admin)" karena start_or_resume_attempt mengizinkan is_staff().
create or replace function public.list_catalog()
returns table (
  id uuid,
  title text,
  subtitle text,
  category text,
  scoring_mode text,
  difficulty text,
  duration_minutes int,
  is_free boolean,
  is_published boolean,
  question_count bigint,
  unlocked boolean,
  best_score int,
  attempt_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    t.id,
    t.title,
    t.subtitle,
    t.category,
    t.scoring_mode,
    t.difficulty,
    t.duration_minutes,
    t.is_free,
    t.is_published,
    (select count(*) from public.questions q where q.tryout_id = t.id) as question_count,
    (
      t.is_free
      or exists (
        select 1 from public.user_entitlements ue
        where ue.user_id = auth.uid()
          and ue.expires_at > now()
          and (
            ue.scope = ('tryout:' || t.id::text)
            or ue.scope = 'all'
            or ue.scope = t.category
          )
      )
    ) as unlocked,
    (
      select max(a.score) from public.attempts a
      where a.tryout_id = t.id and a.user_id = auth.uid() and a.finished_at is not null
    ) as best_score,
    (
      select count(*) from public.attempts a
      where a.tryout_id = t.id and a.user_id = auth.uid() and a.finished_at is not null
    ) as attempt_count
  from public.tryouts t
  where t.is_published = true
  order by t.created_at desc;
$$;

-- 5. PERBARUI START_OR_RESUME_ATTEMPT: DUKUNG AKSES PER-PAKET ('tryout:<id>')
create or replace function public.start_or_resume_attempt(p_tryout_id uuid)
returns public.attempts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tryout public.tryouts;
  v_existing public.attempts;
  v_unlocked boolean;
  v_new public.attempts;
begin
  if auth.uid() is null then
    raise exception 'Silakan masuk terlebih dahulu.';
  end if;

  select * into v_tryout from public.tryouts where id = p_tryout_id;
  if not found or (not v_tryout.is_published and not public.is_staff()) then
    raise exception 'Paket tryout tidak ditemukan atau belum diterbitkan.';
  end if;

  v_unlocked := v_tryout.is_free or public.is_staff() or exists (
    select 1 from public.user_entitlements ue
    where ue.user_id = auth.uid()
      and ue.expires_at > now()
      and (
        ue.scope = ('tryout:' || v_tryout.id::text)
        or ue.scope = 'all'
        or ue.scope = v_tryout.category
      )
  );

  if not v_unlocked then
    raise exception 'Paket ini terkunci (Berbayar). Silakan beli paket atau tukarkan kode voucher terlebih dahulu.';
  end if;

  for v_existing in
    select * from public.attempts
    where user_id = auth.uid() and tryout_id = p_tryout_id and finished_at is null
    order by started_at desc
  loop
    if v_existing.ends_at > now() then
      return v_existing;
    else
      perform public.submit_attempt(v_existing.id);
    end if;
  end loop;

  insert into public.attempts (tryout_id, user_id, started_at, ends_at)
  values (
    p_tryout_id,
    auth.uid(),
    now(),
    now() + make_interval(mins => v_tryout.duration_minutes)
  )
  returning * into v_new;

  return v_new;
end;
$$;

-- 6. PERBARUI GENERATE_VOUCHERS AGAR BISA UNTUK 1 PAKET TRYOUT SPESIFIK ATAU KATEGORI
create or replace function public.generate_vouchers(
  p_count int,
  p_scope text,
  p_days int,
  p_max_uses int default 1,
  p_note text default ''
)
returns setof public.vouchers
language plpgsql
security definer
set search_path = public
as $$
declare
  i int;
  v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_tryout_id uuid := null;
  v_row public.vouchers;
begin
  if not public.is_staff() then
    raise exception 'Hanya admin yang dapat membuat kode voucher.';
  end if;

  if p_scope like 'tryout:%' then
    v_tryout_id := substring(p_scope from 8)::uuid;
  end if;

  for i in 1..least(greatest(coalesce(p_count, 1), 1), 100) loop
    v_code := 'NXR-'
      || substr(v_chars, floor(random() * length(v_chars))::int + 1, 1)
      || substr(v_chars, floor(random() * length(v_chars))::int + 1, 1)
      || substr(v_chars, floor(random() * length(v_chars))::int + 1, 1)
      || substr(v_chars, floor(random() * length(v_chars))::int + 1, 1)
      || '-'
      || substr(v_chars, floor(random() * length(v_chars))::int + 1, 1)
      || substr(v_chars, floor(random() * length(v_chars))::int + 1, 1)
      || substr(v_chars, floor(random() * length(v_chars))::int + 1, 1)
      || substr(v_chars, floor(random() * length(v_chars))::int + 1, 1);

    insert into public.vouchers (code, scope, tryout_id, duration_days, max_uses, note)
    values (
      v_code,
      p_scope,
      v_tryout_id,
      greatest(coalesce(p_days, 30), 1),
      greatest(coalesce(p_max_uses, 1), 1),
      coalesce(trim(p_note), '')
    )
    on conflict (code) do nothing
    returning * into v_row;

    if v_row.id is not null then
      return next v_row;
    end if;
  end loop;
end;
$$;

-- 7. PERBARUI PROCESS_LYNK_ORDER AGAR MENCOCOKKAN PRODUK TRYOUT BERBAYAR SECARA PRESISI
create or replace function public.process_lynk_order(
  p_ref_id text,
  p_message_id text,
  p_item_title text,
  p_amount_paid int,
  p_buyer_name text,
  p_buyer_email text,
  p_buyer_phone text,
  p_buyer_notes text,
  p_resolved_email text,
  p_raw_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.payment_orders;
  v_prod public.payment_products;
  v_scope text;
  v_tryout_id uuid;
  v_days int;
  v_prod_code text;
  v_clean_email text := lower(trim(coalesce(p_resolved_email, '')));
  v_title_upper text := upper(coalesce(p_item_title, ''));
  v_user_id uuid;
  v_exp timestamptz;
  v_order public.payment_orders;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), '') <> 'service_role'
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin', 'service_role') then
    raise exception 'Forbidden: hanya endpoint server webhook resmi yang diizinkan.';
  end if;

  if trim(coalesce(p_ref_id, '')) = '' then
    raise exception 'ref_id transaksi kosong.';
  end if;

  if v_clean_email = '' then
    raise exception 'Email pembeli tidak ditemukan di data transaksi.';
  end if;

  -- Idempotensi anti-dobel
  select * into v_existing from public.payment_orders where ref_id = trim(p_ref_id);
  if found then
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'status', v_existing.status,
      'order_id', v_existing.id,
      'resolved_email', v_existing.resolved_email
    );
  end if;

  -- 1) Cocokkan dari Kode Produk / Kata Kunci Judul Lynk.id / Judul Paket Tryout
  select pp.* into v_prod
  from public.payment_products pp
  join public.tryouts t on t.id = pp.tryout_id
  where pp.is_active = true
    and t.is_free = false
    and (
      (pp.product_code <> '' and position(upper(pp.product_code) in v_title_upper) > 0)
      or (pp.lynk_title_keyword <> '' and position(upper(pp.lynk_title_keyword) in v_title_upper) > 0)
      or (t.title <> '' and position(upper(t.title) in v_title_upper) > 0)
      or (pp.display_name <> '' and position(upper(pp.display_name) in v_title_upper) > 0)
    )
  order by length(coalesce(nullif(pp.lynk_title_keyword, ''), pp.product_code)) desc, pp.sort_order asc
  limit 1;

  -- 2) Fallback cocokkan dari nominal harga persis pada produk tryout berbayar yang aktif
  if not found and coalesce(p_amount_paid, 0) > 0 then
    select pp.* into v_prod
    from public.payment_products pp
    join public.tryouts t on t.id = pp.tryout_id
    where pp.is_active = true
      and t.is_free = false
      and pp.price_idr = p_amount_paid
    order by pp.sort_order asc
    limit 1;
  end if;

  -- 3) Jika hanya ada 1 produk berbayar aktif di katalog, gunakan produk tersebut
  if not found then
    if (
      select count(*)
      from public.payment_products pp
      join public.tryouts t on t.id = pp.tryout_id
      where pp.is_active = true and t.is_free = false
    ) = 1 then
      select pp.* into v_prod
      from public.payment_products pp
      join public.tryouts t on t.id = pp.tryout_id
      where pp.is_active = true and t.is_free = false
      limit 1;
    end if;
  end if;

  if v_prod.id is null then
    raise exception 'Produk Lynk.id "%" tidak cocok dengan paket tryout berbayar mana pun di Admin Studio.', coalesce(p_item_title, '');
  end if;

  v_prod_code := v_prod.product_code;
  v_tryout_id := v_prod.tryout_id;
  v_scope := 'tryout:' || v_prod.tryout_id::text;
  v_days := v_prod.duration_days;

  -- Cek apakah email pembeli sudah terdaftar
  select id into v_user_id
  from public.profiles
  where lower(trim(email)) = v_clean_email
  limit 1;

  if v_user_id is not null then
    v_exp := public.grant_user_entitlement(v_user_id, v_scope, v_days);

    insert into public.payment_orders (
      ref_id, message_id, product_code, tryout_id, item_title, amount_paid,
      buyer_name, buyer_email, buyer_phone, buyer_notes, resolved_email,
      scope, duration_days, status, activated_user_id, activated_at, expires_granted_at, raw_payload
    )
    values (
      trim(p_ref_id), coalesce(p_message_id, ''), v_prod_code, v_tryout_id, coalesce(p_item_title, ''), coalesce(p_amount_paid, 0),
      coalesce(p_buyer_name, ''), coalesce(p_buyer_email, ''), coalesce(p_buyer_phone, ''), coalesce(p_buyer_notes, ''), v_clean_email,
      v_scope, v_days, 'activated', v_user_id, now(), v_exp, coalesce(p_raw_payload, '{}'::jsonb)
    )
    returning * into v_order;
  else
    insert into public.payment_orders (
      ref_id, message_id, product_code, tryout_id, item_title, amount_paid,
      buyer_name, buyer_email, buyer_phone, buyer_notes, resolved_email,
      scope, duration_days, status, raw_payload
    )
    values (
      trim(p_ref_id), coalesce(p_message_id, ''), v_prod_code, v_tryout_id, coalesce(p_item_title, ''), coalesce(p_amount_paid, 0),
      coalesce(p_buyer_name, ''), coalesce(p_buyer_email, ''), coalesce(p_buyer_phone, ''), coalesce(p_buyer_notes, ''), v_clean_email,
      v_scope, v_days, 'pending_signup', coalesce(p_raw_payload, '{}'::jsonb)
    )
    returning * into v_order;
  end if;

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'order_id', v_order.id,
    'status', v_order.status,
    'tryout_id', v_tryout_id,
    'scope', v_order.scope,
    'duration_days', v_order.duration_days,
    'resolved_email', v_order.resolved_email,
    'expires_at', v_exp
  );
end;
$$;

revoke execute on function public.process_lynk_order(text, text, text, int, text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.process_lynk_order(text, text, text, int, text, text, text, text, text, jsonb) to service_role;
