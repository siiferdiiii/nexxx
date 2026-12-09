-- ============================================================================
-- NEXORA TRYOUT V2 — SEED DATA (CONTOH PAKET TRYOUT SKD CPNS & UTBK SNBT)
-- Opsional: jalankan setelah 001_schema.sql untuk mengisi paket awal.
-- ============================================================================

do $$
declare
  v_cpns_id uuid := gen_random_uuid();
  v_utbk_id uuid := gen_random_uuid();
  v_q1 uuid := gen_random_uuid();
  v_q2 uuid := gen_random_uuid();
  v_q3 uuid := gen_random_uuid();
  v_q4 uuid := gen_random_uuid();
  v_q5 uuid := gen_random_uuid();
  v_q6 uuid := gen_random_uuid();
  v_u1 uuid := gen_random_uuid();
  v_u2 uuid := gen_random_uuid();
  v_u3 uuid := gen_random_uuid();
  v_u4 uuid := gen_random_uuid();
begin
  insert into public.tryouts (id, title, subtitle, category, scoring_mode, difficulty, duration_minutes, is_free, is_published)
  values
    (v_cpns_id, 'Simulasi SKD CPNS Nasional — Paket Diagnostik #01', 'Mini-simulasi TWK, TIU, dan TKP berbobot 1–5 sesuai sistem CAT BKN.', 'cpns', 'skd', 'Sedang', 25, true, true),
    (v_utbk_id, 'Tryout UTBK-SNBT Penalaran & Kuantitatif — Paket #01', 'Penalaran Umum, Kuantitatif, dan Literasi dengan penilaian terstandar.', 'utbk', 'irt', 'Sulit', 20, true, true);

  -- Soal SKD CPNS
  insert into public.questions (id, tryout_id, position, subtest, topic, body, options) values
    (v_q1, v_cpns_id, 1, 'TWK', 'Pilar Negara & Konstitusi',
     'Perubahan UUD NRI Tahun 1945 dilakukan melalui kesepakatan dasar MPR pada periode 1999–2002. Salah satu kesepakatan dasar yang tetap dipertahankan hingga saat ini adalah...',
     '["Mengubah Pembukaan UUD 1945 sesuai dinamika zaman", "Mempertahankan sistem pemerintahan parlementer", "Tidak mengubah Pembukaan UUD NRI Tahun 1945 dan mempertahankan NKRI", "Menempatkan MPR sebagai lembaga tertinggi negara pemegang kedaulatan penuh", "Menghapus penjelasan normatif tanpa memasukkannya ke dalam pasal-pasal"]'::jsonb),
    (v_q2, v_cpns_id, 2, 'TWK', 'Integritas & Bela Negara',
     'Seorang ASN di bagian pengadaan menerima bingkisan dari vendor yang sedang mengikuti proses evaluasi tender. Sikap berintegritas sesuai regulasi pengendalian gratifikasi adalah...',
     '["Menerima bingkisan dan membagikannya kepada staf kantor agar merata", "Menolak secara sopan sejak awal atau melaporkannya ke UPG/KPK maksimal 30 hari kerja", "Menyimpan bingkisan tersebut sampai pengumuman pemenang selesai", "Menukar bingkisan dengan sumbangan uang tunai untuk kas sosial unit kerja", "Menerima karena belum ada kontrak tertulis yang ditandatangani"]'::jsonb),
    (v_q3, v_cpns_id, 3, 'TIU', 'Deret Numerik',
     'Perhatikan pola barisan bilangan berikut: 3, 7, 15, 31, 63, ... Suku berikutnya dari barisan tersebut adalah...',
     '["95", "119", "125", "127", "131"]'::jsonb),
    (v_q4, v_cpns_id, 4, 'TIU', 'Penalaran Kuantitatif',
     'Sebuah proyek digitalisasi arsip dapat diselesaikan oleh 12 analis dalam waktu 20 hari. Jika setelah bekerja selama 5 hari proyek terhenti selama 3 hari, berapa tambahan analis yang dibutuhkan agar proyek tetap selesai tepat waktu?',
     '["2 orang", "3 orang", "4 orang", "5 orang", "6 orang"]'::jsonb),
    (v_q5, v_cpns_id, 5, 'TKP', 'Pelayanan Publik',
     'Saat antrean layanan loket sedang padat, seorang warga lanjut usia tampak kebingungan mengisi formulir pendaftaran daring di perangkat mandiri. Tindakan Anda sebagai petugas pelayanan adalah...',
     '["Meminta warga tersebut membaca papan petunjuk alur layanan di dinding", "Menyapa dengan ramah, menanyakan kendalanya, dan memandu pengisian melalui jalur prioritas lansia", "Meminta warga lain di belakangnya untuk membantu mengisi formulir", "Menyarankan warga tersebut pulang dan meminta anggota keluarganya mendaftarkan dari rumah", "Menyelesaikan seluruh antrean reguler terlebih dahulu baru menghampiri warga tersebut"]'::jsonb),
    (v_q6, v_cpns_id, 6, 'TKP', 'Teknologi Informasi & Adaptasi',
     'Instansi Anda baru saja menerapkan sistem tanda tangan elektronik dan arsip cloud baru, sementara beberapa rekan senior mengeluh kesulitan beradaptasi. Respons Anda adalah...',
     '["Mengerjakan tugas saya sendiri agar target pribadi tidak terhambat", "Mengusulkan kepada pimpinan agar kembali memakai berkas kertas manual", "Membuat panduan ringkas langkah demi langkah dan mendampingi rekan melakukan praktik langsung", "Meminta tim TI mengambil alih seluruh pekerjaan administrasi rekan senior", "Menunggu jadwal sosialisasi resmi berikutnya dari kementerian pusat"]'::jsonb);

  insert into public.question_keys (question_id, correct_index, option_scores, weight, explanation) values
    (v_q1, 2, null, 5, 'Lima kesepakatan dasar amandemen UUD 1945: (1) Tidak mengubah Pembukaan UUD 1945, (2) Tetap mempertahankan NKRI, (3) Mempertegas sistem presidensial, (4) Penjelasan yang bersifat normatif dimasukkan ke pasal, dan (5) Perubahan dilakukan dengan cara adendum.'),
    (v_q2, 1, null, 5, 'Sesuai UU Tipikor, setiap gratifikasi yang berhubungan dengan jabatan dan berlawanan dengan kewajiban wajib ditolak, atau jika tidak memungkinkan ditolak pada saat itu, wajib dilaporkan ke UPG instansi atau KPK paling lambat 30 hari kerja.'),
    (v_q3, 3, null, 5, 'Pola barisan adalah Un = 2 * U(n-1) + 1: 3 -> 7 (x2+1), 7 -> 15 (x2+1), 15 -> 31 (x2+1), 31 -> 63 (x2+1), maka suku berikutnya = 63 x 2 + 1 = 127.'),
    (v_q4, 1, null, 5, 'Sisa beban kerja setelah 5 hari = 12 x (20 - 5) = 180 orang-hari. Sisa waktu efektif setelah libur 3 hari = 15 - 3 = 12 hari. Pekerja yang dibutuhkan = 180 / 12 = 15 orang. Tambahan pekerja = 15 - 12 = 3 orang.'),
    (v_q5, 1, '[2, 5, 3, 1, 4]'::jsonb, 5, 'Pilihan B mendapat skor 5 karena menunjukkan empati, ketanggapan pelayanan publik, serta pemanfaatan prosedur layanan prioritas kelompok rentan tanpa mengabaikan ketertiban.'),
    (v_q6, 2, '[3, 1, 5, 2, 4]'::jsonb, 5, 'Pilihan C mendapat skor 5 karena menunjukkan inisiatif kolaboratif, literasi digital, dan transfer pengetahuan praktis di lingkungan kerja.');

  -- Soal UTBK
  insert into public.questions (id, tryout_id, position, subtest, topic, body, options) values
    (v_u1, v_utbk_id, 1, 'PU', 'Silogisme & Implikasi',
     'Semua peserta yang lolos seleksi tahap pertama memiliki skor literasi minimal 650. Sebagian peserta yang mengikuti kelas intensif akhir pekan tidak memiliki skor literasi minimal 650. Simpulan yang paling tepat adalah...',
     '["Semua peserta kelas intensif akhir pekan tidak lolos seleksi tahap pertama", "Sebagian peserta yang mengikuti kelas intensif akhir pekan tidak lolos seleksi tahap pertama", "Tidak ada peserta seleksi tahap pertama yang mengikuti kelas intensif", "Semua peserta yang memiliki skor literasi 650 mengikuti kelas intensif", "Sebagian peserta yang lolos seleksi tahap pertama memiliki skor di bawah 650"]'::jsonb),
    (v_u2, v_utbk_id, 2, 'PK', 'Fungsi & Aljabar',
     'Diketahui fungsi f(x) = 3x - 4 dan g(f(x)) = 9x² - 24x + 21. Nilai dari g(5) adalah...',
     '["26", "30", "32", "36", "41"]'::jsonb),
    (v_u3, v_utbk_id, 3, 'PM', 'Peluang & Kombinatorika',
     'Dari 6 kandidat analis data (termasuk Raka dan Sinta), akan dipilih 3 orang untuk mewakili tim presentasi. Peluang terpilihnya tim yang memuat Raka tetapi tidak memuat Sinta adalah...',
     '["1/5", "3/10", "2/5", "1/2", "3/5"]'::jsonb),
    (v_u4, v_utbk_id, 4, 'LBI', 'Inferensi Bacaan',
     'Laporan indeks literasi menunjukkan bahwa durasi membaca layar meningkat 42% dalam lima tahun terakhir, namun kemampuan menyimpulkan argumen panjang justru menurun pada kelompok pembaca yang hanya membaca ringkasan pendek. Pernyataan yang sejalan dengan temuan tersebut adalah...',
     '["Peningkatan waktu menatap layar selalu berbanding lurus dengan kedalaman pemahaman bacaan", "Format bacaan pendek sepenuhnya menggantikan kebutuhan analisis teks panjang", "Tingginya durasi membaca digital tidak otomatis meningkatkan daya inferensi tanpa kebiasaan membaca teks utuh", "Penurunan kemampuan menyimpulkan disebabkan oleh kurangnya akses perangkat digital", "Pembaca teks panjang tidak menggunakan perangkat layar sama sekali"]'::jsonb);

  insert into public.question_keys (question_id, correct_index, option_scores, weight, explanation) values
    (v_u1, 1, null, 250, 'Misalkan L = lolos tahap pertama dan S = skor >= 650. Premis 1: L -> S (kontraposisi: ~S -> ~L). Premis 2: Ada K yang ~S. Maka kesimpulan sah: Sebagian K adalah ~L (tidak lolos tahap pertama).'),
    (v_u2, 1, null, 250, 'Untuk mencari g(5), tentukan x sehingga f(x) = 5 -> 3x - 4 = 5 -> 3x = 9 -> x = 3. Substitusikan x = 3 ke g(f(x)): 9(3)² - 24(3) + 21 = 81 - 72 + 21 = 30.'),
    (v_u3, 1, null, 250, 'Total cara memilih 3 dari 6 orang = C(6,3) = 20. Jika Raka wajib masuk dan Sinta tidak boleh masuk, tersisa memilih 2 orang dari 4 kandidat lainnya = C(4,2) = 6. Peluang = 6/20 = 3/10.'),
    (v_u4, 2, null, 250, 'Data menunjukkan paradoks antara naiknya durasi baca layar dengan turunnya kemampuan inferensi pada pembaca ringkasan pendek, sehingga durasi layar saja tidak menjamin daya analisis teks utuh.');

  insert into public.vouchers (code, scope, duration_days, max_uses, note) values
    ('NXR-CPNS-2026', 'cpns', 30, 50, 'Voucher promo peluncuran CPNS'),
    ('NXR-ALL-VIP', 'all', 90, 25, 'Voucher akses penuh semua kategori')
  on conflict (code) do nothing;
end;
$$;
