# Roadmap Implementasi: Sistem Referral, Pop-up Kartu Hasil, Share WhatsApp & Bonus PDF Materi (Opsi A)

> Dokumen ini berfungsi sebagai **cetak biru teknis, pelacak progres pengerjaan, daftar file terdampak, dan catatan bug/error** agar pengembangan fitur *Viral Referral & Bonus PDF Materi* di **Nexora Tryout v2** mudah diaudit, dilanjutkan, dan diperbaiki di kemudian hari.

---

## 1. Tujuan & Aturan Bisnis (Disepakati)

1. **Alur Penangkapan Referral Otomatis (`?ref=KODE`)**:
   - Setiap peserta otomatis memiliki `referral_code` unik pendek (contoh: `NXR-FERDI4`).
   - Pengunjung yang membuka link `https://nexxx-ora.vercel.app/?ref=KODE` otomatis menyimpan kode referral ke `localStorage` (`nxr_v2_pending_ref`).
   - Saat mendaftar di halaman **Daftar Baru**, kode referral ikut terkirim otomatis di latar belakang (**tanpa perlu diketik manual**, dengan badge info *"Diundang melalui link referral"*).
2. **Syarat Aktivasi Anti-Tuyul (Opsi A)**:
   - Saat teman mendaftar akun baru -> status referral masih `registered` (**PDF belum terbuka** agar mencegah akun fiktif karena *Confirm Email* nonaktif).
   - Begitu teman yang diundang tersebut **menyelesaikan (mengumpulkan) minimal 1 paket Tryout Gratis (`is_free = true`)** -> status referral otomatis naik menjadi `qualified` dan **Bonus PDF Materi milik pengundang langsung terbuka!**
   - Perlindungan tambahan: `referrer_id <> referred_id` (dilarang mengundang akun/email sendiri).
3. **Pop-up Kartu Hasil Visual & Tombol "Ambil Hadiah"**:
   - Tepat setelah peserta mengumpulkan **Tryout Gratis** (terutama ketika hadiah PDF belum terbuka atau baru menyelesaikan sesi), muncul **Pop-up Kartu Hasil Simulasi** berbentuk gambar rapor `.png` (hasil *render* HTML5 Canvas).
   - Isi Kartu Gambar: Logo Nexora, Nama Peserta, Judul Paket Gratis, Skor Total, Rincian TWK/TIU/TKP, Status *Passing Grade*, serta ajakan bertuliskan *"Uji skormu gratis di Nexora"*.
   - Tombol **`Ambil Hadiah & Bagikan ke WA`**:
     - **Mobile (Android/iOS yang mendukung Web Share Files):** membuka menu share bawaan HP dengan **File PNG Kartu Skor + Teks Template Promosi + Link Referral** menempel bersamaan ke WhatsApp.
     - **Desktop / Browser tanpa Web Share File:** secara otomatis **mengunduh file gambar kartu `.png`**, **menyalin teks promosi + link referral ke clipboard**, dan **membuka WhatsApp (`wa.me/?text=...`)** berisi template promosi lengkap — peserta tinggal menempelkan/melampirkan gambar rapor yang baru terunduh.
   - Tetap tersedia tombol sekunder **`Lihat Pembahasan`** dan akses ulang kartu hadiah di halaman Evaluasi serta Ruang Peserta agar peserta tidak merasa terjebak sebelum belajar pembahasan.
4. **Pengelolaan Bonus PDF Materi & Log Referral di Admin Studio**:
   - Admin & Co-Admin dapat menambah/mengedit daftar **Materi PDF** (judul, deskripsi, subtes/kategori, link file PDF / upload ke Supabase Storage, dan target jumlah teman `qualified` untuk membuka akses, default `1` teman).
   - Admin dapat memantau log referral (siapa mengundang siapa, status `registered` vs `qualified`).

---

## 2. Peta File yang Akan Dibuat & Dimodifikasi

| Status | Lokasi File | Peran & Rencana Perubahan |
| :--- | :--- | :--- |
| `[x] DONE` | `supabase/migrations/006_referral_materials.sql` *(Baru)* | Menambah kolom `profiles.referral_code` & `profiles.referred_by`, tabel `referrals`, tabel `study_materials`, bucket storage `study-materials`, trigger auto-kode saat user daftar (tetap menjaga auto-claim Lynk.id `003`), serta trigger kualifikasi Opsi A pada `attempts` & RPC aman `get_my_study_materials()`. |
| `[x] DONE` | `src/lib/shareCard.js` *(Baru)* | Utility HTML5 `<canvas>` murni untuk merender **Kartu Rapor Skor PNG (1080×1350)** beresolusi tajam sesuai tema editorial Nexora, mengembalikan `Blob` / `File` + Data URL preview, sekaligus helper `shareToWhatsAppWithCard()` (`navigator.share` file di mobile + download PNG, salin teks, & buka `wa.me` di desktop). |
| `[x] DONE` | `src/components/ReferralRewardModal.jsx` *(Baru)* | Modal pop-up pasca-ujian gratis menampilkan pratinjau visual gambar kartu hasil, progres syarat hadiah (`qualified_count`), tombol utama **`Ambil Hadiah & Bagikan ke WhatsApp`**, **`Unduh Kartu PNG`**, **`Salin Link & Teks`**, dan **`Lihat Pembahasan Soal`**. |
| `[x] DONE` | `src/App.jsx` | Menangkap parameter URL `?ref=...` via `captureReferralFromUrl()` ke `localStorage`; memuat & menyalurkan `referralSummary` dan `studyMaterials` ke `StudentWorkspace` & `CatExamRoom`. |
| `[x] DONE` | `src/views/AuthView.jsx` | Membaca `getPendingReferralCode()` dari `localStorage`, menampilkan badge *"Terdaftar lewat undangan teman"*, dan mengirimkannya otomatis saat `signUp()`. |
| `[x] DONE` | `src/lib/api.js` & `src/lib/demoSeed.js` | Menambah fungsi API (live Supabase + fallback Mode Sandbox lokal): `signUp` dengan `referral_code`, `qualify` pada `submitExamAttempt` Sandbox, `fetchReferralDashboard`, `fetchStudyMaterials`, `adminFetchStudyMaterials`, `adminSaveStudyMaterial`, `adminDeleteStudyMaterial`, `adminUploadStudyPdf`, `adminFetchReferralLogs`. |
| `[x] DONE` | `src/views/CatExamRoom.jsx` | Memicu munculnya `ReferralRewardModal` setelah peserta mengumpulkan **Tryout Gratis (`tryout.is_free`)** (tidak muncul otomatis saat membuka review riwayat lama), serta menambahkan tombol **`Bagikan Kartu Skor`** & **`Ambil Hadiah PDF`**. |
| `[x] DONE` | `src/views/StudentWorkspace.jsx` | Menambah tab **"Materi PDF & Referral"** berisi link referral 1-klik salin, share WA, progres teman (`registered` vs `qualified`), riwayat teman terhubung, serta tombol buka/unduh PDF materi yang sudah terbuka. |
| `[x] DONE` | `src/views/AdminStudio.jsx` & `src/views/AdminReferralTab.jsx` *(Baru)* | Menambah tab admin **"Materi PDF & Referral"** untuk tambah/edit/hapus PDF materi, upload PDF langsung ke Supabase Storage atau tempel link eksternal, serta tabel log referral peserta. |

---

## 3. Rancangan Teknis Database (`006_referral_materials.sql`)

### A. Perubahan Tabel `profiles`
- `referral_code text unique`: digenerate otomatis saat insert user (contoh format: `NXR-<6-karakter-unik>`), sekaligus *backfill* untuk user lama yang sudah terdaftar sebelum migrasi.
- `referred_by uuid references public.profiles(id) on delete set null`: mencatat pengundang sah pertama kali saat pendaftaran.

### B. Tabel Baru `referrals`
- `id uuid primary key default gen_random_uuid()`
- `referrer_id uuid not null references public.profiles(id) on delete cascade`
- `referred_user_id uuid not null unique references public.profiles(id) on delete cascade`
- `referral_code_used text not null`
- `status text not null default 'registered' check (status in ('registered', 'qualified'))`
- `qualified_attempt_id uuid references public.attempts(id) on delete set null`
- `created_at timestamptz not null default now()`
- `qualified_at timestamptz`
- **Constraint Anti-Abuse**: `check (referrer_id <> referred_user_id)`.

### C. Tabel Baru `study_materials` (Daftar Bonus PDF Materi)
- `id uuid primary key default gen_random_uuid()`
- `title text not null` (contoh: *Rangkuman Pilar Negara & Pasal Kunci UUD 1945*)
- `description text not null default ''`
- `category text not null default 'cpns'`
- `file_url text not null default ''` (link PDF langsung atau Google Drive viewer / Supabase Storage public URL)
- `required_referrals int not null default 1 check (required_referrals >= 0)`
- `is_active boolean not null default true`
- `sort_order int not null default 1`
- `created_at timestamptz not null default now()`

### D. Trigger & Fungsi Kualifikasi Otomatis (Opsi A)
1. **`handle_new_user()` (diperbarui tanpa menghapus auto-claim Lynk.id dari patch `003`)**:
   - Membuat `referral_code` unik untuk `new.id`.
   - Mengecek `new.raw_user_meta_data->>'referral_code'`. Jika valid dan milik user lain (`v_referrer_id <> new.id`), memasukkan baris baru ke `public.referrals` dengan `status = 'registered'`.
2. **`submit_attempt(p_attempt_id)` / Trigger AFTER UPDATE ON `public.attempts`**:
   - Cara terbersih (tanpa menimpa seluruh fungsi `submit_attempt` bila nanti ada perubahan lain): pasang **trigger `AFTER UPDATE OF finished_at ON public.attempts`**!
   - Ketika `old.finished_at is null and new.finished_at is not null`:
     - Cek apakah `tryout_id` pada attempt tersebut berstatus **`is_free = true`**.
     - Jika ya, cek apakah `new.user_id` punya baris di `public.referrals` dengan `status = 'registered'`.
     - Jika ada, ubah menjadi `status = 'qualified'`, `qualified_attempt_id = new.id`, `qualified_at = now()`.
3. **Keamanan Link PDF (`get_unlocked_study_materials()`)**:
   - **PENTING:** RLS pada tabel `study_materials` tidak boleh membiarkan kolom `file_url` dibaca langsung via query tabel `anon/authenticated` jika syarat referral user belum tercapai (agar tidak bisa diintip lewat DevTools Network!).
   - Gunakan RPC `get_my_study_materials()` (`security definer`) yang hanya mengembalikan `file_url` apabila `(jumlah referral qualified >= required_referrals) OR public.is_staff() OR required_referrals = 0`. Jika belum memenuhi syarat, `file_url` dikembalikan `null`.

---

## 4. Progres & Tahapan Eksekusi (Checklist)

| Tahap | Deskripsi Pekerjaan | Status | Tanggal Update | Catatan |
| :--- | :--- | :--- | :--- | :--- |
| **Fase 0** | Penyusunan Roadmap & Arsitektur Database/UI | `DONE` | 2026-12-14 | Dokumen roadmap selesai disusun sebelum implementasi. |
| **Fase 1** | Penulisan SQL Migration `006_referral_materials.sql` (skema, anti-abuse, trigger Opsi A, RPC aman `file_url`) | `DONE` | 2026-12-14 | Trigger `handle_new_user()` menggabungkan referral + auto-claim Lynk.id `003`. Belum dijalankan di SQL Editor Supabase (menunggu eksekusi admin). |
| **Fase 2** | Penangkapan URL `?ref=` di `App.jsx` & pengiriman otomatis di `AuthView.jsx` + `api.js` | `DONE` | 2026-12-14 | Termasuk dukungan Mode Sandbox lokal di `demoSeed.js`. |
| **Fase 3** | Pembuatan Canvas Card Generator (`shareCard.js`) & Pop-up `ReferralRewardModal.jsx` | `DONE` | 2026-12-14 | Kartu PNG 1080×1350 dengan fallback `wa.me` + auto-download PNG di desktop. |
| **Fase 4** | Integrasi Pop-up & Tombol Klaim Hadiah pada `CatExamRoom.jsx` (khusus selesai Tryout Gratis) | `DONE` | 2026-12-14 | Muncul otomatis hanya setelah submit Tryout Gratis (`is_free === true`), plus tombol buka ulang di banner hasil. |
| **Fase 5** | Menu **"Materi PDF & Referral"** di `StudentWorkspace.jsx` + tab pengelola di `AdminStudio.jsx` | `DONE` | 2026-12-14 | Admin & Co-Admin dapat kelola PDF (link maupun upload Storage) serta melihat log referral. |
| **Fase 6** | Validasi Build (`vite build`) & Push GitHub/Vercel | `DONE` | 2026-12-14 | `npm run build` lolos (0 error). Langkah berikutnya: jalankan `006_referral_materials.sql` di Supabase SQL Editor lalu uji alur *live* di `https://nexxx-ora.vercel.app`. |

---

## 5. Batasan Teknis Browser & Rencana Mitigasi

| Batasan Teknis | Dampak | Solusi di Nexora v2 |
| :--- | :--- | :--- |
| Link `https://wa.me/?text=...` **tidak mendukung** parameter gambar/file lampiran. | Di laptop/WhatsApp Web, gambar `.png` tidak otomatis masuk ke kotak ketik pesan WA. | Gunakan **Web Share API** (`navigator.share({ files })`) sebagai prioritas utama di HP (gambar + teks langsung terkirim ke WA). Untuk desktop, sistem otomatis mengunduh file `.png`, menyalin gambar/teks ke clipboard, dan membuka WhatsApp dengan teks siap kirim. |
| Font kustom kadang belum ter-*load* saat `<canvas>` digambar. | Teks kartu skor PNG berisiko jatuh ke font sistem atau terpotong. | Gunakan `await document.fonts.ready` sebelum menggambar canvas dan bungkus teks panjang (*word wrap*) secara eksplisit di `shareCard.js`. |
| Pengguna dapat melihat `file_url` PDF dari Network tab bila membaca tabel langsung. | Orang bisa mengambil link PDF tanpa mengundang teman. | Sembunyikan akses SELECT langsung pada `study_materials` untuk peserta; berikan `file_url` **hanya melalui RPC `get_my_study_materials()`** setelah hitungan `qualified` valid. |

---

## 6. Log Bug, Error & Perbaikan (Live Troubleshooting Log)

> Setiap error yang muncul saat proses pembuatan maupun pengujian di localhost/Vercel **wajib dicatat di tabel ini** lengkap dengan lokasi file dan perbaikannya.

| ID | Tanggal | Tahap | Lokasi File / Fungsi | Gejala Error / Bug | Akar Penyebab | Perbaikan & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `BUG-01` | 2026-12-14 | Fase 3 | `src/lib/shareCard.js` (`renderScoreCardPng`) | Lebar pil badge status Passing Grade memakai angka tetap `460px` sehingga berisiko terlalu longgar atau terpotong jika teks label berubah. | `drawRoundedRect` memakai lebar statis `460`. | **FIXED**: Menghitung lebar pil secara dinamis via `ctx.measureText(badgeText).width + 44` sebelum menggambar pil. |
| `BUG-02` | 2026-12-14 | Fase 3 | `src/lib/shareCard.js` (`shareToWhatsAppWithCard`) | Di browser Windows Desktop yang mendukung `navigator.canShare({ files })`, Web Share API bisa membuka menu Nearby Share sistem alih-alih WhatsApp Web. | Tidak membedakan UA mobile vs desktop sebelum memanggil `navigator.share`. | **FIXED**: Membatasi `navigator.share({ files })` khusus perangkat mobile (`/Android\|iPhone\|iPad\|iPod\|Mobile/i`), sedangkan desktop otomatis mengunduh PNG + menyalin teks + membuka `wa.me`. |
| `BUG-03` | 2026-12-14 | Fase 4 | `src/App.jsx` (`onOpenReview`) | Saat membuka riwayat ujian dari dashboard, objek fallback `tryoutSummary` sebelumnya belum menyertakan `is_free`. | Fallback `onOpenReview` hanya menyalin `id`, `title`, dan `scoring_mode`. | **FIXED**: Menambahkan `is_free: Boolean(attemptRow.tryouts?.is_free)` serta tetap mengambil `res.tryout` penuh dari `loadExamSession`. |
| `BUG-04` | 2026-12-14 | Fase 2 | `src/views/AuthView.jsx` | Import `useCallback` tidak terpakai saat menambah hook referral. | Sisa import dari draf awal. | **FIXED**: Dihapus sebelum build produksi (`vite build` bersih 0 error). |

### Catatan Masalah Terkait dari Riwayat Sebelumnya (Untuk Pengingat Selama Eksekusi):
- **Confirm Email Supabase nonaktif (`Auth`)**: Harus dipertahankan pertimbangannya saat membuat syarat referral (**Opsi A** wajib selesai 1 tryout gratis agar akun fiktif tidak langsung membuka PDF).
- **Trigger `handle_new_user()` di `003_lynk_payments.sql`**: Perubahan fungsi `handle_new_user()` pada `006_referral_materials.sql` **wajib menyertakan ulang** logika auto-claim `payment_orders` dari `003` supaya fitur auto-claim Lynk.id tidak tertimpa/hilang!
- **PostgREST JWT Role GUC (`process_lynk_order`)**: Jika membuat RPC yang membatasi hak staff atau service role, gunakan `public.is_staff()` / `auth.role()` seperti pola di `004` dan `005`, hindari mengandalkan `request.jwt.claim.role` tunggal.
