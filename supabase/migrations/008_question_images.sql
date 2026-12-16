-- ============================================================================
-- NEXORA TRYOUT V2 — PATCH 008: DUKUNGAN GAMBAR SOAL & OPSI (TIU FIGURAL)
-- Jalankan file ini di Supabase SQL Editor untuk:
-- 1) Menambahkan kolom image_url & option_images pada tabel public.questions
-- 2) Membuat bucket Supabase Storage publik 'question-images' untuk gambar soal & opsi
-- ============================================================================

-- 1. TAMBAH KOLOM GAMBAR PADA TABEL PUBLIC.QUESTIONS
alter table public.questions
  add column if not exists image_url text not null default '',
  add column if not exists option_images jsonb not null default '[]'::jsonb;

-- 2. BUCKET STORAGE PUBLIK UNTUK GAMBAR SOAL & OPSI JAWABAN
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'question-images',
  'question-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'image/gif']
)
on conflict (id) do nothing;

drop policy if exists "question_images_bucket_public_read" on storage.objects;
create policy "question_images_bucket_public_read" on storage.objects
  for select to public
  using (bucket_id = 'question-images');

drop policy if exists "question_images_bucket_staff_insert" on storage.objects;
create policy "question_images_bucket_staff_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'question-images' and public.is_staff());

drop policy if exists "question_images_bucket_staff_update" on storage.objects;
create policy "question_images_bucket_staff_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'question-images' and public.is_staff());

drop policy if exists "question_images_bucket_staff_delete" on storage.objects;
create policy "question_images_bucket_staff_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'question-images' and public.is_staff());
