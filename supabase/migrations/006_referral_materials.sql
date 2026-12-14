-- ============================================================================
-- NEXORA TRYOUT V2 — PATCH 006: REFERRAL ANTI-TUYUL (OPSI A) & BONUS PDF MATERI
-- Jalankan file ini di Supabase SQL Editor untuk mengaktifkan:
-- 1) Kode referral unik otomatis per akun + penangkapan pengundang saat daftar
-- 2) Kualifikasi otomatis (Opsi A) setelah teman menyelesaikan 1 Tryout Gratis
-- 3) Manajemen daftar PDF materi & proteksi file_url berbasis jumlah referral
-- ============================================================================

-- 1. FUNGSI PEMBUAT KODE REFERRAL UNIK (CONTOH: NXR-K7M4P)
create or replace function public.generate_unique_referral_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
begin
  loop
    v_code := 'NXR-'
      || substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1)
      || substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1)
      || substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1)
      || substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1)
      || substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1);

    exit when not exists (
      select 1 from public.profiles where upper(referral_code) = v_code
    );
  end loop;
  return v_code;
end;
$$;

-- 2. TAMBAH KOLOM REFERRAL PADA TABEL PROFILES + BACKFILL AKUN LAMA
alter table public.profiles
  add column if not exists referral_code text,
  add column if not exists referred_by uuid references public.profiles(id) on delete set null;

update public.profiles
set referral_code = public.generate_unique_referral_code()
where referral_code is null or trim(referral_code) = '';

create unique index if not exists idx_profiles_referral_code_unique
  on public.profiles(upper(referral_code))
  where referral_code is not null;

-- 3. TABEL TRACKING REFERRAL
create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  referred_user_id uuid not null unique references public.profiles(id) on delete cascade,
  referral_code_used text not null,
  status text not null default 'registered' check (status in ('registered', 'qualified')),
  qualified_attempt_id uuid references public.attempts(id) on delete set null,
  created_at timestamptz not null default now(),
  qualified_at timestamptz,
  constraint referrals_no_self_invite check (referrer_id <> referred_user_id)
);

create index if not exists idx_referrals_referrer on public.referrals(referrer_id, status, created_at desc);

alter table public.referrals enable row level security;

drop policy if exists "referrals_read_own_or_staff" on public.referrals;
create policy "referrals_read_own_or_staff" on public.referrals
  for select to authenticated
  using (
    referrer_id = auth.uid()
    or referred_user_id = auth.uid()
    or public.is_staff()
  );

-- 4. TABEL BONUS PDF MATERI (LINK FILE HANYA DIBUKA VIA RPC JIKA SYARAT TERPENUHI)
create table if not exists public.study_materials (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  category text not null default 'cpns',
  file_url text not null default '',
  required_referrals int not null default 1 check (required_referrals >= 0),
  is_active boolean not null default true,
  sort_order int not null default 1,
  created_at timestamptz not null default now()
);

alter table public.study_materials enable row level security;

-- Hanya staf (Admin & Co-Admin) yang bisa membaca/menulis langsung tabel study_materials.
-- Peserta wajib mengambil daftar materi lewat RPC get_my_study_materials() agar file_url terkunci sampai syarat terpenuhi.
drop policy if exists "study_materials_staff_all" on public.study_materials;
create policy "study_materials_staff_all" on public.study_materials
  for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- Seed slot materi awal jika tabel masih kosong (Admin tinggal menempel link Google Drive / upload PDF)
insert into public.study_materials (title, description, category, file_url, required_referrals, is_active, sort_order)
select * from (
  values
    (
      'Rangkuman Pilar Negara & Pasal Kunci UUD 1945',
      'Ringkasan padat sila Pancasila, amandemen UUD 1945, kewenangan lembaga negara, dan catatan sejarah pergerakan nasional.',
      'cpns',
      '',
      1,
      true,
      1
    ),
    (
      'Cheat Sheet Rumus Cepat & Pola Deret TIU SKD',
      'Kumpulan trik cepat pecahan istimewa, perbandingan senilai/berbalik nilai, silogisme, serta pola deret angka bertingkat.',
      'cpns',
      '',
      1,
      true,
      2
    ),
    (
      'Panduan Memilih Opsi Skor 5 pada 6 Aspek TKP',
      'Bedah kata kunci pembeda opsi bernilai 4 vs 5 untuk Pelayanan Publik, Jejaring Kerja, Sosial Budaya, TIK, Profesionalisme & Anti-Radikalisme.',
      'cpns',
      '',
      1,
      true,
      3
    )
) as v(title, description, category, file_url, required_referrals, is_active, sort_order)
where not exists (select 1 from public.study_materials limit 1);

-- 5. STORAGE BUCKET OPSIONAL UNTUK UPLOAD FILE PDF LANGSUNG DARI ADMIN STUDIO
insert into storage.buckets (id, name, public)
values ('study-materials', 'study-materials', true)
on conflict (id) do nothing;

drop policy if exists "study_materials_bucket_public_read" on storage.objects;
create policy "study_materials_bucket_public_read" on storage.objects
  for select to public
  using (bucket_id = 'study-materials');

drop policy if exists "study_materials_bucket_staff_insert" on storage.objects;
create policy "study_materials_bucket_staff_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'study-materials' and public.is_staff());

drop policy if exists "study_materials_bucket_staff_update" on storage.objects;
create policy "study_materials_bucket_staff_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'study-materials' and public.is_staff());

drop policy if exists "study_materials_bucket_staff_delete" on storage.objects;
create policy "study_materials_bucket_staff_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'study-materials' and public.is_staff());

-- 6. PERBARUI HANDLE_NEW_USER: KODE REFERRAL + CATAT PENGUNDANG + TETAP PERTAHANKAN AUTO-CLAIM LYNK.ID
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ord record;
  v_exp timestamptz;
  v_new_code text;
  v_ref_input text := upper(trim(coalesce(new.raw_user_meta_data->>'referral_code', '')));
  v_referrer_id uuid := null;
begin
  v_new_code := public.generate_unique_referral_code();

  if v_ref_input <> '' then
    select id into v_referrer_id
    from public.profiles
    where upper(referral_code) = v_ref_input
      and id <> new.id
    limit 1;
  end if;

  insert into public.profiles (id, email, full_name, referral_code, referred_by)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, 'Peserta'), '@', 1)),
    v_new_code,
    v_referrer_id
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = case when public.profiles.full_name = '' then excluded.full_name else public.profiles.full_name end,
        referral_code = coalesce(nullif(public.profiles.referral_code, ''), excluded.referral_code),
        referred_by = coalesce(public.profiles.referred_by, excluded.referred_by);

  if v_referrer_id is not null then
    insert into public.referrals (referrer_id, referred_user_id, referral_code_used, status)
    values (v_referrer_id, new.id, v_ref_input, 'registered')
    on conflict (referred_user_id) do nothing;
  end if;

  -- Pertahankan klaim otomatis pesanan Lynk.id yang menunggu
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

-- 7. TRIGGER OPSI A: OTOMATIS NAIKKAN STATUS REFERRAL KE 'QUALIFIED' SAAT TEMAN SELESAI 1 TRYOUT GRATIS
create or replace function public.qualify_referral_on_free_attempt()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_free boolean := false;
begin
  if old.finished_at is null and new.finished_at is not null then
    select coalesce(is_free, false) into v_is_free
    from public.tryouts
    where id = new.tryout_id;

    if v_is_free then
      update public.referrals
      set status = 'qualified',
          qualified_attempt_id = new.id,
          qualified_at = now()
      where referred_user_id = new.user_id
        and status = 'registered';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_qualify_referral_on_attempt on public.attempts;
create trigger trg_qualify_referral_on_attempt
  after update of finished_at on public.attempts
  for each row execute function public.qualify_referral_on_free_attempt();

-- 8. RPC PESERTA: AMBIL RINGKASAN REFERRAL & DAFTAR MATERI PDF (AMAN ANTI-LEAK)
create or replace function public.get_my_referral_summary()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_qualified int := 0;
  v_registered int := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'Silakan masuk terlebih dahulu.';
  end if;

  select referral_code into v_code from public.profiles where id = v_uid;
  if v_code is null or trim(v_code) = '' then
    v_code := public.generate_unique_referral_code();
    update public.profiles set referral_code = v_code where id = v_uid;
  end if;

  select
    count(*) filter (where status = 'qualified'),
    count(*) filter (where status = 'registered')
  into v_qualified, v_registered
  from public.referrals
  where referrer_id = v_uid;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'full_name', coalesce(nullif(trim(p.full_name), ''), 'Peserta Nexora'),
        'status', r.status,
        'created_at', r.created_at,
        'qualified_at', r.qualified_at
      )
      order by r.created_at desc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.referrals r
  join public.profiles p on p.id = r.referred_user_id
  where r.referrer_id = v_uid;

  return jsonb_build_object(
    'referral_code', v_code,
    'qualified_count', v_qualified,
    'registered_count', v_registered,
    'items', v_items
  );
end;
$$;

create or replace function public.get_my_study_materials()
returns table (
  id uuid,
  title text,
  description text,
  category text,
  required_referrals int,
  sort_order int,
  qualified_count int,
  unlocked boolean,
  file_url text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_qualified int := 0;
  v_staff boolean := public.is_staff();
begin
  if v_uid is null then
    raise exception 'Silakan masuk terlebih dahulu.';
  end if;

  select count(*)::int into v_qualified
  from public.referrals
  where referrer_id = v_uid and status = 'qualified';

  return query
  select
    m.id,
    m.title,
    m.description,
    m.category,
    m.required_referrals,
    m.sort_order,
    v_qualified as qualified_count,
    (v_staff or m.required_referrals = 0 or v_qualified >= m.required_referrals) as unlocked,
    case
      when (v_staff or m.required_referrals = 0 or v_qualified >= m.required_referrals) then m.file_url
      else null
    end as file_url
  from public.study_materials m
  where m.is_active = true
  order by m.sort_order asc, m.created_at asc;
end;
$$;

-- 9. RPC ADMIN & CO-ADMIN: PANTAU SELURUH LOG REFERRAL
create or replace function public.admin_list_referrals()
returns table (
  id uuid,
  referrer_name text,
  referrer_email text,
  referred_name text,
  referred_email text,
  referral_code_used text,
  status text,
  created_at timestamptz,
  qualified_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'Hanya admin dan co-admin yang dapat melihat log referral.';
  end if;

  return query
  select
    r.id,
    coalesce(nullif(trim(rp.full_name), ''), 'Admin/Peserta') as referrer_name,
    rp.email as referrer_email,
    coalesce(nullif(trim(fp.full_name), ''), 'Peserta') as referred_name,
    fp.email as referred_email,
    r.referral_code_used,
    r.status,
    r.created_at,
    r.qualified_at
  from public.referrals r
  join public.profiles rp on rp.id = r.referrer_id
  join public.profiles fp on fp.id = r.referred_user_id
  order by r.created_at desc
  limit 200;
end;
$$;
