-- ============================================================================
-- NEXORA TRYOUT V2 — SUPABASE DATABASE SCHEMA & RPC FUNCTIONS
-- Jalankan file ini di Supabase SQL Editor untuk proyek baru.
-- ============================================================================

create extension if not exists "pgcrypto";

-- Bersihkan tabel versi lama (v1) jika proyek Supabase ini sebelumnya dipakai untuk v1
-- (Akun login di auth.users tetap aman dan akan disinkronkan otomatis ke profiles v2 di bawah)
drop table if exists public.attempt_answers cascade;
drop table if exists public.attempts cascade;
drop table if exists public.answer_keys cascade;
drop table if exists public.question_keys cascade;
drop table if exists public.questions cascade;
drop table if exists public.code_redemptions cascade;
drop table if exists public.voucher_redemptions cascade;
drop table if exists public.access_codes cascade;
drop table if exists public.vouchers cascade;
drop table if exists public.user_access cascade;
drop table if exists public.user_entitlements cascade;
drop table if exists public.tryouts cascade;
drop table if exists public.passing_grades cascade;
drop table if exists public.profiles cascade;

-- 1. PROFILES
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  full_name text not null default '',
  role text not null default 'student' check (role in ('student', 'coadmin', 'admin')),
  formation_type text not null default 'umum' check (formation_type in ('umum', 'cumlaude', 'disabilitas', 'papua')),
  target_exam text not null default 'cpns',
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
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
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Sinkronkan user lama yang sudah ada di auth.users ke tabel profiles v2
insert into public.profiles (id, email, full_name)
select
  u.id,
  coalesce(u.email, ''),
  coalesce(u.raw_user_meta_data->>'full_name', split_part(coalesce(u.email, 'Peserta'), '@', 1))
from auth.users u
on conflict (id) do update
  set email = excluded.email;

-- Helper role check
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('admin', 'coadmin')
  );
$$;

create or replace function public.is_owner_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- 2. PASSING GRADES (SKD CPNS)
create table if not exists public.passing_grades (
  formation_type text primary key,
  label text not null,
  twk_min int,
  tiu_min int,
  tkp_min int,
  total_min int,
  sort_order int not null default 1
);

insert into public.passing_grades (formation_type, label, twk_min, tiu_min, tkp_min, total_min, sort_order)
values
  ('umum', 'Formasi Umum', 65, 80, 166, null, 1),
  ('cumlaude', 'Putra/Putri Lulusan Terbaik (Cumlaude)', null, 85, null, 311, 2),
  ('disabilitas', 'Penyandang Disabilitas', null, 60, null, 286, 3),
  ('papua', 'Putra/Putri Wilayah Papua', null, 60, null, 286, 4)
on conflict (formation_type) do nothing;

-- 3. TRYOUT PACKAGES
create table if not exists public.tryouts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subtitle text not null default '',
  category text not null check (category in ('cpns', 'utbk', 'kedinasan', 'sekolah')),
  scoring_mode text not null default 'standard' check (scoring_mode in ('standard', 'skd', 'irt')),
  difficulty text not null default 'Sedang' check (difficulty in ('Mudah', 'Sedang', 'Sulit')),
  duration_minutes int not null default 60 check (duration_minutes > 0),
  is_free boolean not null default false,
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

-- 4. QUESTIONS & PROTECTED KEYS (Anti-cheat separation)
create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  tryout_id uuid not null references public.tryouts(id) on delete cascade,
  position int not null,
  subtest text not null default 'UMUM',
  topic text not null default '',
  body text not null,
  options jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_questions_tryout_pos on public.questions(tryout_id, position);

create table if not exists public.question_keys (
  question_id uuid primary key references public.questions(id) on delete cascade,
  correct_index int not null default 0,
  option_scores jsonb,
  weight numeric not null default 5,
  explanation text not null default ''
);

-- 5. VOUCHERS & ENTITLEMENTS
create table if not exists public.vouchers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  scope text not null default 'all' check (scope in ('all', 'cpns', 'utbk', 'kedinasan', 'sekolah')),
  duration_days int not null default 30 check (duration_days > 0),
  max_uses int not null default 1 check (max_uses > 0),
  used_count int not null default 0,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.voucher_redemptions (
  id uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.vouchers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  unique (voucher_id, user_id)
);

create table if not exists public.user_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  scope text not null check (scope in ('all', 'cpns', 'utbk', 'kedinasan', 'sekolah')),
  expires_at timestamptz not null,
  unique (user_id, scope)
);

-- 6. ATTEMPTS
create table if not exists public.attempts (
  id uuid primary key default gen_random_uuid(),
  tryout_id uuid not null references public.tryouts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  finished_at timestamptz,
  answers jsonb not null default '{}'::jsonb,
  flagged jsonb not null default '[]'::jsonb,
  current_pos int not null default 0,
  score int not null default 0,
  max_score int not null default 0,
  correct_count int not null default 0,
  wrong_count int not null default 0,
  empty_count int not null default 0,
  section_scores jsonb,
  duration_seconds int
);

create index if not exists idx_attempts_user on public.attempts(user_id, finished_at desc);
create index if not exists idx_attempts_tryout_score on public.attempts(tryout_id, score desc);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.passing_grades enable row level security;
alter table public.tryouts enable row level security;
alter table public.questions enable row level security;
alter table public.question_keys enable row level security;
alter table public.vouchers enable row level security;
alter table public.voucher_redemptions enable row level security;
alter table public.user_entitlements enable row level security;
alter table public.attempts enable row level security;

-- Profiles policies
drop policy if exists "profiles_read" on public.profiles;
create policy "profiles_read" on public.profiles
  for select to authenticated using (true);

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Passing grades
drop policy if exists "passing_grades_read" on public.passing_grades;
create policy "passing_grades_read" on public.passing_grades
  for select to anon, authenticated using (true);

-- Tryouts
drop policy if exists "tryouts_read" on public.tryouts;
create policy "tryouts_read" on public.tryouts
  for select to anon, authenticated
  using (is_published = true or public.is_staff());

drop policy if exists "tryouts_staff_write" on public.tryouts;
create policy "tryouts_staff_write" on public.tryouts
  for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- Questions (visible when tryout published or staff)
drop policy if exists "questions_read" on public.questions;
create policy "questions_read" on public.questions
  for select to authenticated
  using (
    public.is_staff() or exists (
      select 1 from public.tryouts t
      where t.id = questions.tryout_id and t.is_published = true
    )
  );

drop policy if exists "questions_staff_write" on public.questions;
create policy "questions_staff_write" on public.questions
  for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- Question keys (STRICT: ONLY staff directly; students read only via get_attempt_review after finish)
drop policy if exists "question_keys_staff_all" on public.question_keys;
create policy "question_keys_staff_all" on public.question_keys
  for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- Vouchers & redemptions (staff only; students use redeem_voucher RPC)
drop policy if exists "vouchers_staff_all" on public.vouchers;
create policy "vouchers_staff_all" on public.vouchers
  for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists "redemptions_read" on public.voucher_redemptions;
create policy "redemptions_read" on public.voucher_redemptions
  for select to authenticated
  using (user_id = auth.uid() or public.is_staff());

-- Entitlements
drop policy if exists "entitlements_read" on public.user_entitlements;
create policy "entitlements_read" on public.user_entitlements
  for select to authenticated
  using (user_id = auth.uid() or public.is_staff());

-- Attempts
drop policy if exists "attempts_read" on public.attempts;
create policy "attempts_read" on public.attempts
  for select to authenticated
  using (user_id = auth.uid() or finished_at is not null or public.is_staff());

drop policy if exists "attempts_staff_delete" on public.attempts;
create policy "attempts_staff_delete" on public.attempts
  for delete to authenticated
  using (public.is_staff());

-- ============================================================================
-- RPC FUNCTIONS
-- ============================================================================

create or replace function public.server_now()
returns timestamptz
language sql
stable
as $$
  select now();
$$;

-- Update profile safely (prevent self-promoting role)
create or replace function public.update_my_profile(p_full_name text, p_formation_type text, p_target_exam text default 'cpns')
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.profiles;
begin
  if auth.uid() is null then
    raise exception 'Sesi login tidak ditemukan.';
  end if;

  update public.profiles
  set full_name = trim(p_full_name),
      formation_type = coalesce(p_formation_type, formation_type),
      target_exam = coalesce(p_target_exam, target_exam)
  where id = auth.uid()
  returning * into v_row;

  return v_row;
end;
$$;

-- List catalog with unlock status and user best score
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
      or public.is_staff()
      or exists (
        select 1 from public.user_entitlements ue
        where ue.user_id = auth.uid()
          and ue.expires_at > now()
          and (ue.scope = 'all' or ue.scope = t.category)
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

-- Grade & submit an attempt
create or replace function public.submit_attempt(p_attempt_id uuid)
returns public.attempts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_att public.attempts;
  v_tryout public.tryouts;
  v_q record;
  v_picked_text text;
  v_picked int;
  v_score numeric := 0;
  v_max numeric := 0;
  v_correct int := 0;
  v_wrong int := 0;
  v_empty int := 0;
  v_sections jsonb := '{}'::jsonb;
  v_sec text;
  v_sec_obj jsonb;
  v_q_pts numeric;
  v_q_max numeric;
  v_is_ok boolean;
  v_finish_ts timestamptz := now();
begin
  select * into v_att from public.attempts where id = p_attempt_id for update;
  if not found then
    raise exception 'Sesi ujian tidak ditemukan.';
  end if;
  if v_att.user_id <> auth.uid() and not public.is_staff() then
    raise exception 'Akses ditolak.';
  end if;
  if v_att.finished_at is not null then
    return v_att;
  end if;

  select * into v_tryout from public.tryouts where id = v_att.tryout_id;

  for v_q in
    select q.id, q.subtest, k.correct_index, k.option_scores, k.weight
    from public.questions q
    left join public.question_keys k on k.question_id = q.id
    where q.tryout_id = v_att.tryout_id
    order by q.position
  loop
    v_sec := coalesce(nullif(trim(v_q.subtest), ''), 'UMUM');
    v_picked_text := v_att.answers ->> (v_q.id::text);
    v_picked := case when v_picked_text is not null and v_picked_text ~ '^\d+$' then v_picked_text::int else null end;

    if v_tryout.scoring_mode = 'skd' and v_sec = 'TKP' and v_q.option_scores is not null and jsonb_typeof(v_q.option_scores) = 'array' then
      v_q_max := 5;
      if v_picked is null then
        v_q_pts := 0;
        v_empty := v_empty + 1;
        v_is_ok := false;
      else
        v_q_pts := coalesce((v_q.option_scores ->> v_picked)::numeric, 0);
        if v_q_pts >= 5 then
          v_correct := v_correct + 1;
          v_is_ok := true;
        else
          v_wrong := v_wrong + 1;
          v_is_ok := false;
        end if;
      end if;
    else
      v_q_max := coalesce(v_q.weight, case when v_tryout.scoring_mode = 'skd' then 5 else 20 end);
      if v_picked is null then
        v_q_pts := 0;
        v_empty := v_empty + 1;
        v_is_ok := false;
      elsif v_picked = coalesce(v_q.correct_index, 0) then
        v_q_pts := v_q_max;
        v_correct := v_correct + 1;
        v_is_ok := true;
      else
        v_q_pts := 0;
        v_wrong := v_wrong + 1;
        v_is_ok := false;
      end if;
    end if;

    v_score := v_score + v_q_pts;
    v_max := v_max + v_q_max;

    v_sec_obj := coalesce(v_sections -> v_sec, jsonb_build_object('score', 0, 'max', 0, 'correct', 0, 'total', 0));
    v_sec_obj := jsonb_build_object(
      'score', (v_sec_obj ->> 'score')::numeric + v_q_pts,
      'max', (v_sec_obj ->> 'max')::numeric + v_q_max,
      'correct', (v_sec_obj ->> 'correct')::int + (case when v_is_ok then 1 else 0 end),
      'total', (v_sec_obj ->> 'total')::int + 1
    );
    v_sections := jsonb_set(v_sections, array[v_sec], v_sec_obj, true);
  end loop;

  -- Normalisasi skor 0-1000 untuk mode IRT / UTBK, atau skor asli untuk SKD & Standard
  if v_tryout.scoring_mode = 'irt' and v_max > 0 then
    v_score := round((v_score / v_max) * 1000);
    v_max := 1000;
  elsif v_tryout.scoring_mode = 'standard' and v_max > 0 then
    v_score := round((v_score / v_max) * 100);
    v_max := 100;
  end if;

  update public.attempts
  set finished_at = least(v_finish_ts, ends_at + interval '5 seconds'),
      score = round(v_score)::int,
      max_score = round(v_max)::int,
      correct_count = v_correct,
      wrong_count = v_wrong,
      empty_count = v_empty,
      section_scores = v_sections,
      duration_seconds = greatest(1, extract(epoch from (least(v_finish_ts, ends_at) - started_at))::int)
  where id = p_attempt_id
  returning * into v_att;

  return v_att;
end;
$$;

-- Start or resume an active attempt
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
      and (ue.scope = 'all' or ue.scope = v_tryout.category)
  );

  if not v_unlocked then
    raise exception 'Paket ini memerlukan akses aktif. Tukarkan kode voucher terlebih dahulu.';
  end if;

  -- Periksa sesi ujian yang belum selesai untuk paket ini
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

-- Save answers, ragu-ragu flags, and active question position
create or replace function public.save_attempt_state(
  p_attempt_id uuid,
  p_answers jsonb,
  p_flagged jsonb default '[]'::jsonb,
  p_current_pos int default 0
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.attempts
  set answers = coalesce(p_answers, answers),
      flagged = coalesce(p_flagged, flagged),
      current_pos = coalesce(p_current_pos, current_pos)
  where id = p_attempt_id
    and user_id = auth.uid()
    and finished_at is null
    and ends_at + interval '30 seconds' >= now();

  return found;
end;
$$;

-- Review keys ONLY after attempt is finished
create or replace function public.get_attempt_review(p_attempt_id uuid)
returns table (
  question_id uuid,
  subtest text,
  correct_index int,
  option_scores jsonb,
  weight numeric,
  explanation text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_att public.attempts;
begin
  select * into v_att from public.attempts where id = p_attempt_id;
  if not found then
    raise exception 'Hasil ujian tidak ditemukan.';
  end if;
  if v_att.user_id <> auth.uid() and not public.is_staff() then
    raise exception 'Akses ditolak.';
  end if;
  if v_att.finished_at is null then
    raise exception 'Pembahasan hanya terbuka setelah ujian selesai dikumpulkan.';
  end if;

  return query
  select
    q.id as question_id,
    q.subtest,
    coalesce(k.correct_index, 0) as correct_index,
    k.option_scores,
    coalesce(k.weight, 5) as weight,
    coalesce(k.explanation, '') as explanation
  from public.questions q
  left join public.question_keys k on k.question_id = q.id
  where q.tryout_id = v_att.tryout_id
  order by q.position;
end;
$$;

-- Redeem voucher
create or replace function public.redeem_voucher(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text := upper(trim(coalesce(p_code, '')));
  v_voucher public.vouchers;
  v_base timestamptz;
  v_exp timestamptz;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'message', 'Silakan masuk terlebih dahulu.');
  end if;

  select * into v_voucher from public.vouchers where upper(code) = v_clean for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Kode voucher tidak ditemukan. Periksa kembali penulisannya.');
  end if;

  if exists (select 1 from public.voucher_redemptions where voucher_id = v_voucher.id and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'message', 'Kamu sudah pernah menukarkan kode voucher ini.');
  end if;

  if v_voucher.used_count >= v_voucher.max_uses then
    return jsonb_build_object('ok', false, 'message', 'Kuota pemakaian kode voucher ini sudah habis.');
  end if;

  insert into public.voucher_redemptions (voucher_id, user_id)
  values (v_voucher.id, auth.uid());

  update public.vouchers
  set used_count = used_count + 1
  where id = v_voucher.id;

  select expires_at into v_base
  from public.user_entitlements
  where user_id = auth.uid() and scope = v_voucher.scope;

  v_exp := greatest(coalesce(v_base, now()), now()) + make_interval(days => v_voucher.duration_days);

  insert into public.user_entitlements (user_id, scope, expires_at)
  values (auth.uid(), v_voucher.scope, v_exp)
  on conflict (user_id, scope) do update
    set expires_at = excluded.expires_at;

  return jsonb_build_object(
    'ok', true,
    'scope', v_voucher.scope,
    'duration_days', v_voucher.duration_days,
    'expires_at', v_exp
  );
end;
$$;

-- Generate bulk vouchers (Admin / Co-admin)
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
  v_row public.vouchers;
begin
  if not public.is_staff() then
    raise exception 'Hanya admin yang dapat membuat kode voucher.';
  end if;

  for i in 1..least(greatest(p_count, 1), 200) loop
    loop
      v_code := 'NXR-' ||
        substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1) ||
        substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1) ||
        substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1) ||
        substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1) || '-' ||
        substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1) ||
        substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1) ||
        substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1) ||
        substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1);
      exit when not exists (select 1 from public.vouchers where code = v_code);
    end loop;

    insert into public.vouchers (code, scope, duration_days, max_uses, note)
    values (v_code, p_scope, p_days, greatest(p_max_uses, 1), coalesce(p_note, ''))
    returning * into v_row;

    return next v_row;
  end loop;
end;
$$;

-- Deduplicated Leaderboard RPC (best attempt per student per tryout)
create or replace function public.get_leaderboard(p_tryout_id uuid default null)
returns table (
  attempt_id uuid,
  user_id uuid,
  full_name text,
  formation_type text,
  tryout_id uuid,
  tryout_title text,
  tryout_category text,
  scoring_mode text,
  score int,
  max_score int,
  correct_count int,
  duration_seconds int,
  section_scores jsonb,
  finished_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with best_per_pair as (
    select distinct on (a.user_id, a.tryout_id)
      a.id as attempt_id,
      a.user_id,
      coalesce(nullif(trim(p.full_name), ''), 'Peserta Nexora') as full_name,
      coalesce(p.formation_type, 'umum') as formation_type,
      a.tryout_id,
      t.title as tryout_title,
      t.category as tryout_category,
      t.scoring_mode,
      a.score,
      a.max_score,
      a.correct_count,
      coalesce(a.duration_seconds, extract(epoch from (a.finished_at - a.started_at))::int) as duration_seconds,
      a.section_scores,
      a.finished_at
    from public.attempts a
    join public.tryouts t on t.id = a.tryout_id
    left join public.profiles p on p.id = a.user_id
    where a.finished_at is not null
      and (p_tryout_id is null or a.tryout_id = p_tryout_id)
    order by a.user_id, a.tryout_id, a.score desc, coalesce(a.duration_seconds, 999999) asc, a.finished_at asc
  )
  select * from best_per_pair
  order by score desc, duration_seconds asc, finished_at asc
  limit 100;
$$;

-- Cadangan Admin: Reset password peserta secara langsung tanpa kuota email
create or replace function public.admin_reset_student_password(p_user_id uuid, p_new_password text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_target_role text;
begin
  if not public.is_staff() then
    raise exception 'Hanya admin yang dapat mengatur ulang kata sandi peserta.';
  end if;

  if length(trim(coalesce(p_new_password, ''))) < 6 then
    raise exception 'Kata sandi baru minimal 6 karakter.';
  end if;

  select role into v_target_role from public.profiles where id = p_user_id;
  if v_target_role = 'admin' and not public.is_owner_admin() then
    raise exception 'Co-admin tidak dapat mengubah kata sandi admin utama.';
  end if;

  update auth.users
  set encrypted_password = crypt(p_new_password, gen_salt('bf')),
      updated_at = now()
  where id = p_user_id;

  return found;
end;
$$;
