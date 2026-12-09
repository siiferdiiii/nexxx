-- ============================================================================
-- NEXORA TRYOUT V2 — PATCH 003: INTEGRASI OTOMATIS LYNK.ID WEBHOOK & AUTO-CLAIM
-- Jalankan file ini di Supabase SQL Editor untuk menambahkan fitur pembayaran otomatis.
-- ============================================================================

-- 1. KATALOG PRODUK PEMBAYARAN LYNK.ID (Dapat diatur langsung dari Admin Studio)
create table if not exists public.payment_products (
  id uuid primary key default gen_random_uuid(),
  product_code text not null unique,
  display_name text not null,
  subtitle text not null default '',
  scope text not null check (scope in ('all', 'cpns', 'utbk', 'kedinasan', 'sekolah')),
  duration_days int not null default 30 check (duration_days > 0),
  price_idr int not null default 99000 check (price_idr >= 0),
  strike_price_idr int,
  lynk_title_keyword text not null default '',
  checkout_url text not null default '',
  features jsonb not null default '[]'::jsonb,
  is_featured boolean not null default false,
  is_active boolean not null default true,
  sort_order int not null default 1,
  updated_at timestamptz not null default now()
);

-- Isi katalog produk default (tinggal tempel Link Checkout Lynk.id di Admin Studio!)
insert into public.payment_products (
  product_code, display_name, subtitle, scope, duration_days, price_idr, strike_price_idr,
  lynk_title_keyword, checkout_url, features, is_featured, sort_order
)
values
  (
    'CPNS-30',
    'Akses Intensif SKD CPNS — 30 Hari',
    'Simulasi penuh TWK, TIU, TKP sesuai KepmenPANRB terbaru',
    'cpns',
    30,
    99000,
    125000,
    'CPNS-30',
    '',
    '["Penilaian presisi CAT BKN (TWK/TIU +5, TKP skala 1–5)", "Evaluasi Passing Grade Umum, Cumlaude, Disabilitas, Papua", "Timer server anti-reset & penanda soal Ragu-ragu", "Pembahasan lengkap & papan peringkat nasional"]'::jsonb,
    true,
    1
  ),
  (
    'CPNS-90',
    'Akses Intensif SKD CPNS — 90 Hari (Hemat)',
    'Persiapan penuh 3 bulan seluruh paket SKD CPNS & update soal baru',
    'cpns',
    90,
    249000,
    297000,
    'CPNS-90',
    '',
    '["Masa aktif penuh 90 hari semua paket SKD CPNS", "Seluruh paket CPNS baru otomatis terbuka", "Evaluasi Passing Grade & tren perkembangan skor", "Pembahasan langkah demi langkah"]'::jsonb,
    false,
    2
  ),
  (
    'UTBK-30',
    'Akses UTBK-SNBT — 30 Hari',
    'Penalaran Umum, Kuantitatif, Matematika & Literasi skala 0–1000',
    'utbk',
    30,
    89000,
    115000,
    'UTBK-30',
    '',
    '["Skala skor terstandar 0–1000 per paket simulasi", "Subtes PU, PK, Penalaran Matematika & Literasi", "Pintasan keyboard penuh & Ragu-ragu", "Bedah pembahasan terstruktur pasca ujian"]'::jsonb,
    false,
    3
  ),
  (
    'ALL-90',
    'Bundel Semua Kategori — 90 Hari',
    'Membuka seluruh tryout CPNS, Kedinasan, UTBK-SNBT & Mandiri',
    'all',
    90,
    329000,
    420000,
    'ALL-90',
    '',
    '["Akses penuh tanpa batas ke seluruh kategori ujian", "Termasuk semua paket baru selama 90 hari", "Grafik progres, pembahasan & peringkat peserta", "Aktif instan otomatis setelah pembayaran"]'::jsonb,
    false,
    4
  )
on conflict (product_code) do nothing;

-- 2. LOG TRANSAKSI WEBHOOK LYNK.ID & PENDING AUTO-CLAIM
create table if not exists public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'lynk_id',
  ref_id text not null unique,
  message_id text not null default '',
  product_code text,
  item_title text not null default '',
  amount_paid int not null default 0,
  buyer_name text not null default '',
  buyer_email text not null default '',
  buyer_phone text not null default '',
  buyer_notes text not null default '',
  resolved_email text not null,
  scope text not null check (scope in ('all', 'cpns', 'utbk', 'kedinasan', 'sekolah')),
  duration_days int not null check (duration_days > 0),
  status text not null default 'pending_signup' check (status in ('activated', 'pending_signup', 'failed')),
  activated_user_id uuid references public.profiles(id) on delete set null,
  activated_at timestamptz,
  expires_granted_at timestamptz,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_payment_orders_email on public.payment_orders(lower(resolved_email), status);
create index if not exists idx_payment_orders_created on public.payment_orders(created_at desc);

-- RLS Policies
alter table public.payment_products enable row level security;
alter table public.payment_orders enable row level security;

drop policy if exists "payment_products_read" on public.payment_products;
create policy "payment_products_read" on public.payment_products
  for select to anon, authenticated
  using (is_active = true or public.is_staff());

drop policy if exists "payment_products_staff_write" on public.payment_products;
create policy "payment_products_staff_write" on public.payment_products
  for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists "payment_orders_read" on public.payment_orders;
create policy "payment_orders_read" on public.payment_orders
  for select to authenticated
  using (
    public.is_staff()
    or activated_user_id = auth.uid()
    or lower(resolved_email) = lower(coalesce((select email from public.profiles where id = auth.uid()), ''))
  );

-- ============================================================================
-- 3. FUNGSI HELPER: AKTIFKAN ENTITLEMENT UNTUK SATU USER
-- ============================================================================
create or replace function public.grant_user_entitlement(
  p_user_id uuid,
  p_scope text,
  p_days int
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base timestamptz;
  v_exp timestamptz;
begin
  select expires_at into v_base
  from public.user_entitlements
  where user_id = p_user_id and scope = p_scope;

  v_exp := greatest(coalesce(v_base, now()), now()) + make_interval(days => greatest(p_days, 1));

  insert into public.user_entitlements (user_id, scope, expires_at)
  values (p_user_id, p_scope, v_exp)
  on conflict (user_id, scope) do update
    set expires_at = excluded.expires_at;

  return v_exp;
end;
$$;

-- ============================================================================
-- 4. AUTO-CLAIM SAAT USER BARU DAFTAR ATAU LOGIN DENGAN EMAIL YANG SUDAH BAYAR
-- ============================================================================
create or replace function public.claim_my_pending_orders()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_ord record;
  v_exp timestamptz;
  v_count int := 0;
begin
  if auth.uid() is null then
    return 0;
  end if;

  select lower(trim(email)) into v_email
  from public.profiles
  where id = auth.uid();

  if v_email is null or v_email = '' then
    return 0;
  end if;

  for v_ord in
    select * from public.payment_orders
    where lower(trim(resolved_email)) = v_email
      and status = 'pending_signup'
    order by created_at asc
    for update
  loop
    v_exp := public.grant_user_entitlement(auth.uid(), v_ord.scope, v_ord.duration_days);

    update public.payment_orders
    set status = 'activated',
        activated_user_id = auth.uid(),
        activated_at = now(),
        expires_granted_at = v_exp
    where id = v_ord.id;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- Perbarui trigger pendaftaran user baru agar otomatis mengklaim pesanan Lynk.id yang menunggu!
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ord record;
  v_exp timestamptz;
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, 'Peserta'), '@', 1))
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = case when public.profiles.full_name = '' then excluded.full_name else public.profiles.full_name end;

  -- Klaim otomatis pesanan Lynk.id jika pembeli sudah membayar sebelum membuat akun
  if new.email is not null and trim(new.email) <> '' then
    for v_ord in
      select * from public.payment_orders
      where lower(trim(resolved_email)) = lower(trim(new.email))
        and status = 'pending_signup'
      order by created_at asc
    loop
      v_exp := public.grant_user_entitlement(new.id, v_ord.scope, v_ord.duration_days);
      update public.payment_orders
      set status = 'activated',
          activated_user_id = new.id,
          activated_at = now(),
          expires_granted_at = v_exp
      where id = v_ord.id;
    end loop;
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 5. PROSESOR UTAMA WEBHOOK LYNK.ID (HANYA DAPAT DIPANGGIL OLEH SERVER/SERVICE_ROLE)
-- ============================================================================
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
  v_days int;
  v_prod_code text;
  v_clean_email text := lower(trim(coalesce(p_resolved_email, '')));
  v_title_upper text := upper(coalesce(p_item_title, ''));
  v_user_id uuid;
  v_exp timestamptz;
  v_order public.payment_orders;
begin
  -- Kunci keamanan: tolak panggilan langsung dari browser (anon/authenticated)
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin') then
    raise exception 'Forbidden: hanya endpoint server webhook resmi yang diizinkan.';
  end if;

  if trim(coalesce(p_ref_id, '')) = '' then
    raise exception 'ref_id transaksi kosong.';
  end if;

  if v_clean_email = '' then
    raise exception 'Email pembeli tidak ditemukan di data transaksi.';
  end if;

  -- Cek idempotensi (anti-dobel jika Lynk.id mengirim retry webhook)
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

  -- 1) Cocokkan produk berdasarkan product_code atau lynk_title_keyword di tabel payment_products
  select * into v_prod
  from public.payment_products
  where is_active = true
    and (
      (product_code <> '' and position(upper(product_code) in v_title_upper) > 0)
      or (lynk_title_keyword <> '' and position(upper(lynk_title_keyword) in v_title_upper) > 0)
    )
  order by length(coalesce(lynk_title_keyword, product_code)) desc, sort_order asc
  limit 1;

  -- 2) Jika judul tidak cocok, coba cocokkan dari harga persis di payment_products
  if not found and coalesce(p_amount_paid, 0) > 0 then
    select * into v_prod
    from public.payment_products
    where is_active = true and price_idr = p_amount_paid
    order by sort_order asc
    limit 1;
  end if;

  if found then
    v_prod_code := v_prod.product_code;
    v_scope := v_prod.scope;
    v_days := v_prod.duration_days;
  else
    -- 3) Fallback pintar dari kata kunci judul produk
    v_prod_code := 'AUTO-MATCH';
    if v_title_upper ~ '(BUNDEL|GABUNGAN|ALL|SEMUA|VIP)' then
      v_scope := 'all';
    elsif v_title_upper ~ '(UTBK|SNBT)' then
      v_scope := 'utbk';
    elsif v_title_upper ~ '(KEDINASAN|STAN|STIS|IPDN)' then
      v_scope := 'kedinasan';
    elsif v_title_upper ~ '(SEKOLAH|MANDIRI)' then
      v_scope := 'sekolah';
    else
      v_scope := 'cpns';
    end if;

    if v_title_upper ~ '(365|1 TAHUN|SETAHUN)' then
      v_days := 365;
    elsif v_title_upper ~ '(180|6 BULAN|SEMESTER)' then
      v_days := 180;
    elsif v_title_upper ~ '(90|3 BULAN)' then
      v_days := 90;
    else
      v_days := 30;
    end if;
  end if;

  -- Cari apakah email pembeli sudah punya akun terdaftar di profiles
  select id into v_user_id
  from public.profiles
  where lower(trim(email)) = v_clean_email
  limit 1;

  if v_user_id is not null then
    v_exp := public.grant_user_entitlement(v_user_id, v_scope, v_days);

    insert into public.payment_orders (
      ref_id, message_id, product_code, item_title, amount_paid,
      buyer_name, buyer_email, buyer_phone, buyer_notes, resolved_email,
      scope, duration_days, status, activated_user_id, activated_at, expires_granted_at, raw_payload
    )
    values (
      trim(p_ref_id), coalesce(p_message_id, ''), v_prod_code, coalesce(p_item_title, ''), coalesce(p_amount_paid, 0),
      coalesce(p_buyer_name, ''), coalesce(p_buyer_email, ''), coalesce(p_buyer_phone, ''), coalesce(p_buyer_notes, ''), v_clean_email,
      v_scope, v_days, 'activated', v_user_id, now(), v_exp, coalesce(p_raw_payload, '{}'::jsonb)
    )
    returning * into v_order;
  else
    -- Pembeli belum daftar akun -> simpan sebagai pending_signup (otomatis aktif saat dia daftar!)
    insert into public.payment_orders (
      ref_id, message_id, product_code, item_title, amount_paid,
      buyer_name, buyer_email, buyer_phone, buyer_notes, resolved_email,
      scope, duration_days, status, raw_payload
    )
    values (
      trim(p_ref_id), coalesce(p_message_id, ''), v_prod_code, coalesce(p_item_title, ''), coalesce(p_amount_paid, 0),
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
    'scope', v_order.scope,
    'duration_days', v_order.duration_days,
    'resolved_email', v_order.resolved_email,
    'expires_at', v_exp
  );
end;
$$;

revoke execute on function public.process_lynk_order(text, text, text, int, text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.process_lynk_order(text, text, text, int, text, text, text, text, text, jsonb) to service_role;

-- ============================================================================
-- 6. FITUR BANTUAN ADMIN: KOREKSI EMAIL JIKA PEMBELI SALAH KETIK EMAIL DI LYNK.ID
-- ============================================================================
create or replace function public.admin_reassign_order_email(p_order_id uuid, p_new_email text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ord public.payment_orders;
  v_clean text := lower(trim(coalesce(p_new_email, '')));
  v_uid uuid;
  v_exp timestamptz;
begin
  if not public.is_staff() then
    raise exception 'Hanya admin yang diizinkan mengubah email pesanan.';
  end if;

  if v_clean = '' then
    raise exception 'Email tujuan tidak boleh kosong.';
  end if;

  select * into v_ord from public.payment_orders where id = p_order_id for update;
  if not found then
    raise exception 'Data transaksi tidak ditemukan.';
  end if;

  if v_ord.status = 'activated' then
    raise exception 'Transaksi ini sudah aktif pada akun peserta.';
  end if;

  select id into v_uid from public.profiles where lower(trim(email)) = v_clean limit 1;

  if v_uid is not null then
    v_exp := public.grant_user_entitlement(v_uid, v_ord.scope, v_ord.duration_days);
    update public.payment_orders
    set resolved_email = v_clean,
        status = 'activated',
        activated_user_id = v_uid,
        activated_at = now(),
        expires_granted_at = v_exp
    where id = v_ord.id;

    return jsonb_build_object('ok', true, 'status', 'activated', 'expires_at', v_exp);
  else
    update public.payment_orders
    set resolved_email = v_clean
    where id = v_ord.id;

    return jsonb_build_object('ok', true, 'status', 'pending_signup');
  end if;
end;
$$;
