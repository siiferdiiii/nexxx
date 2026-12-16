-- ============================================================================
-- NEXORA TRYOUT V2 — PATCH 007: BANNER PAKET TRYOUT (TEMPLATE & UPLOAD CUSTOM)
-- Jalankan file ini di Supabase SQL Editor untuk:
-- 1) Menambahkan kolom banner_url pada tabel public.tryouts
-- 2) Membuat bucket Supabase Storage publik 'tryout-banners' untuk upload banner admin
-- 3) Memperbarui RPC list_catalog() agar mengembalikan banner_url
-- ============================================================================

-- 1. KOLOM BANNER_URL PADA TABEL TRYOUTS
alter table public.tryouts
  add column if not exists banner_url text not null default '';

-- 2. BUCKET STORAGE PUBLIK UNTUK UPLOAD BANNER PAKET TRYOUT
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'tryout-banners',
  'tryout-banners',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

drop policy if exists "tryout_banners_bucket_public_read" on storage.objects;
create policy "tryout_banners_bucket_public_read" on storage.objects
  for select to public
  using (bucket_id = 'tryout-banners');

drop policy if exists "tryout_banners_bucket_staff_insert" on storage.objects;
create policy "tryout_banners_bucket_staff_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'tryout-banners' and public.is_staff());

drop policy if exists "tryout_banners_bucket_staff_update" on storage.objects;
create policy "tryout_banners_bucket_staff_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'tryout-banners' and public.is_staff());

drop policy if exists "tryout_banners_bucket_staff_delete" on storage.objects;
create policy "tryout_banners_bucket_staff_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'tryout-banners' and public.is_staff());

-- 3. PERBARUI RPC LIST_CATALOG() AGAR MENYERTAKAN BANNER_URL
drop function if exists public.list_catalog();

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
  banner_url text,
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
    coalesce(t.banner_url, '') as banner_url,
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

grant execute on function public.list_catalog() to authenticated;
