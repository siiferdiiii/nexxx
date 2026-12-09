# Nexora Tryout v2 — Editorial CAT Platform

Versi produksi baru (`v2`) untuk platform simulasi **Computer Assisted Test (CAT)** SKD CPNS, Sekolah Kedinasan, dan UTBK-SNBT. Dirancang ulang dari nol dengan estetika **Editorial Precision**, animasi **GSAP + ScrollTrigger**, mikro-interaksi **Motion**, dan *smooth scrolling* **Lenis**.

## Fitur Utama v2

1. **GSAP + ScrollTrigger + Lenis + Motion**:
   - *Smooth scroll* `Lenis` tersinkronisasi dengan `gsap.ticker` dan `ScrollTrigger` di seluruh halaman aplikasi (dilengkapi *prevent filter* otomatis untuk kotak *scroll* internal seperti laci nomor soal CAT dan modal).
   - *Pinned Scroll-Storytelling* yang memperagakan tiga tahap anatomi sistem CAT secara langsung saat pengguna menggulir halaman.
   - Simulator mini-CAT interaktif langsung di bagian Hero dan dukungan penuh **Light Mode / Dark Mode**.
2. **Ruang Ujian CAT Presisi**:
   - Timer tersinkronisasi waktu server (anti-reset saat tab di-*refresh*).
   - Penanda soal **Ragu-ragu**, pembatalan pilihan jawaban, filter per subtes (`TWK`, `TIU`, `TKP`, `PU`, `PK`, dll.), dan pengatur ukuran huruf (`A-` / `A` / `A+`).
   - Pintasan keyboard penuh: `A–E` atau `1–5` memilih jawaban, `R` menandai Ragu-ragu, `← / →` berpindah nomor soal.
   - Evaluasi **Passing Grade SKD CPNS** per formasi (Umum, Cumlaude, Disabilitas, Papua) beserta bedah pembahasan konseptual tiap nomor soal.
3. **Admin Studio Lengkap**:
   - Editor soal visual langsung di browser (tambah/edit/hapus per butir soal tanpa harus menghapus seluruh paket).
   - Unduh template Excel `.xlsx` siap pakai & impor massal soal (mendukung format 2-Sheet SKD CPNS dan 1-Sheet Reguler/UTBK).
   - Generator kode voucher akses (`NXR-XXXX-XXXX`) satuan maupun kuota kelas/bimbel, serta ekspor peringkat peserta ke Excel `.xlsx`.
4. **Mesin Data Hibrida (Supabase + Mode Sandbox Lokal)**:
   - Berjalan langsung tanpa error meskipun `.env` belum diisi (otomatis memakai **Mode Sandbox Lokal** di `localStorage` dengan contoh paket SKD CPNS & UTBK lengkap).
   - Siap dihubungkan ke proyek **Supabase** baru menggunakan migrasi di `supabase/migrations/001_schema.sql` dan `002_seed.sql`.

## Cara Menjalankan

```bash
cd tryout-v2
npm install
npm run dev
```

Untuk menghubungkan ke Supabase:
1. Salin `.env.example` menjadi `.env`, lalu isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY`.
2. Jalankan isi `supabase/migrations/001_schema.sql` (dan opsional `002_seed.sql`) pada **Supabase SQL Editor**.
