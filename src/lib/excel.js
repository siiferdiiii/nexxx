import * as XLSX from 'xlsx';
import { evaluateSkdAttempt } from './scoring.js';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

// Unduh template Excel siap pakai untuk Admin (mendukung SKD maupun Reguler/UTBK)
export function downloadQuestionTemplate(mode = 'skd') {
  const wb = XLSX.utils.book_new();

  if (mode === 'skd') {
    const soalSheet = XLSX.utils.aoa_to_sheet([
      [
        'Soal',
        'A',
        'B',
        'C',
        'D',
        'E',
        'Jawaban',
        'Gambar Soal',
        'Gambar A',
        'Gambar B',
        'Gambar C',
        'Gambar D',
        'Gambar E',
      ],
      [
        'Perubahan UUD NRI 1945 dilakukan dengan tetap mempertahankan...',
        'Sistem parlementer',
        'Pembukaan UUD 1945 dan NKRI',
        'Kedudukan MPR tertinggi',
        'GBHN lima tahunan',
        'Utusan golongan mutlak',
        'B',
        '',
        '',
        '',
        '',
        '',
        '',
      ],
      [
        'Deret angka: 3, 7, 15, 31, ... Suku berikutnya adalah...',
        '59',
        '61',
        '63',
        '65',
        '67',
        'C',
        '',
        '',
        '',
        '',
        '',
        '',
      ],
      [
        'Saat warga lansia kesulitan memakai mesin antrean mandiri, sikap Anda...',
        'Memintanya membaca papan petunjuk',
        'Menyapa ramah dan memandu lewat loket prioritas',
        'Menyuruh antrean belakang membantu',
        'Menyarankan pulang dulu',
        'Menunggu loket sepi',
        'B',
        '',
        '',
        '',
        '',
        '',
        '',
      ],
    ]);
    soalSheet['!cols'] = [
      { wch: 52 },
      { wch: 24 },
      { wch: 28 },
      { wch: 24 },
      { wch: 22 },
      { wch: 22 },
      { wch: 10 },
      { wch: 24 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
    ];

    const keySheet = XLSX.utils.aoa_to_sheet([
      ['Subtes', 'Skor A', 'Skor B', 'Skor C', 'Skor D', 'Skor E', 'Topik', 'Pembahasan'],
      ['TWK', '', '', '', '', '', 'Konstitusi', 'Kesepakatan dasar amandemen mempertahankan Pembukaan UUD 1945 dan NKRI.'],
      ['TIU', '', '', '', '', '', 'Deret Numerik', 'Pola Un = 2 * U(n-1) + 1 -> 31 * 2 + 1 = 63.'],
      ['TKP', 2, 5, 3, 1, 4, 'Pelayanan Publik', 'Pilihan B bernilai 5 karena responsif dan sesuai prosedur prioritas lansia.'],
    ]);
    keySheet['!cols'] = [
      { wch: 10 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 20 },
      { wch: 52 },
    ];

    XLSX.utils.book_append_sheet(wb, soalSheet, 'Soal');
    XLSX.utils.book_append_sheet(wb, keySheet, 'Kunci dan Penjelasan');
    XLSX.writeFile(wb, 'Template-Soal-SKD-Nexora-v2.xlsx');
    return;
  }

  const regSheet = XLSX.utils.aoa_to_sheet([
    [
      'Subtes',
      'Topik',
      'Soal',
      'A',
      'B',
      'C',
      'D',
      'E',
      'Jawaban',
      'Bobot',
      'Pembahasan',
      'Gambar Soal',
      'Gambar A',
      'Gambar B',
      'Gambar C',
      'Gambar D',
      'Gambar E',
    ],
    [
      'PU',
      'Silogisme',
      'Semua ilmuwan gemar membaca. Sebagian atlet adalah ilmuwan. Simpulan yang sah adalah...',
      'Semua atlet gemar membaca',
      'Sebagian atlet gemar membaca',
      'Tidak ada atlet yang gemar membaca',
      'Semua pembaca adalah atlet',
      'Sebagian ilmuwan bukan pembaca',
      'B',
      250,
      'Irisan sebagian atlet yang merupakan ilmuwan pasti mewarisi sifat gemar membaca.',
      '',
      '',
      '',
      '',
      '',
      '',
    ],
  ]);
  regSheet['!cols'] = [
    { wch: 10 },
    { wch: 18 },
    { wch: 50 },
    { wch: 24 },
    { wch: 24 },
    { wch: 24 },
    { wch: 22 },
    { wch: 22 },
    { wch: 10 },
    { wch: 8 },
    { wch: 48 },
    { wch: 24 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, regSheet, 'Soal');
  XLSX.writeFile(wb, 'Template-Soal-Reguler-UTBK-Nexora-v2.xlsx');
}

// Parser pintar: mendukung format 2-Sheet SKD (kompatibel v1 + kolom Topik/Pembahasan v2)
// maupun format 1-Sheet Reguler (baik 7 kolom ala v1 maupun 11 kolom lengkap ala v2)
export async function parseQuestionsExcel(file) {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer);
  if (!wb.SheetNames.length) {
    throw new Error('File Excel tidak memiliki sheet.');
  }

  const nonEmpty = (r) => Array.isArray(r) && r.some((c) => c != null && String(c).trim() !== '');
  const soalRowsRaw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
  const keySheetName = wb.SheetNames.find(
    (n) => n.trim().toLowerCase() === 'kunci dan penjelasan'
  );

  // MODE 1: Format 2-Sheet SKD CPNS
  if (keySheetName) {
    const keyRowsAll = XLSX.utils.sheet_to_json(wb.Sheets[keySheetName], { header: 1 });
    const keyHeader = (keyRowsAll[0] || []).map((c) => String(c ?? '').trim().toLowerCase());
    const col = (name) => keyHeader.indexOf(name);
    const cSub = col('subtes');
    const cTopic = col('topik');
    const cExp =
      col('pembahasan') >= 0 ? col('pembahasan') : col('penjelasan');
    const cScores = LETTERS.map((l) => col('skor ' + l.toLowerCase()));

    if (cSub >= 0) {
      const soalRows = soalRowsRaw
        .map((r, idx) => ({ r, line: idx + 1 }))
        .filter((x) => nonEmpty(x.r));
      let soalHeader = [];
      if (
        soalRows.length &&
        String(soalRows[0].r[0] ?? '').trim().toLowerCase() === 'soal'
      ) {
        soalHeader = soalRows.shift().r.map((c) => String(c ?? '').trim().toLowerCase());
      }
      const sCol = (name, fallback = -1) => {
        const idx = soalHeader.indexOf(name);
        return idx >= 0 ? idx : fallback;
      };
      const cQImg = sCol('gambar soal', -1);
      const cOptImgs = LETTERS.map((l) => sCol('gambar ' + l.toLowerCase(), -1));

      const keyRows = keyRowsAll.slice(1).filter(nonEmpty);

      const questions = [];
      const errors = [];
      const counts = { TWK: 0, TIU: 0, TKP: 0 };

      if (soalRows.length !== keyRows.length) {
        return {
          isSkd: true,
          questions: [],
          counts,
          errors: [
            `Jumlah baris soal (${soalRows.length}) tidak sama dengan baris sheet Kunci (${keyRows.length}).`,
          ],
        };
      }

      soalRows.forEach(({ r, line }, i) => {
        const k = keyRows[i] || [];
        const subtest = String(k[cSub] ?? '').trim().toUpperCase();
        const topic = cTopic >= 0 ? String(k[cTopic] ?? '').trim() : '';
        const explanation = cExp >= 0 ? String(k[cExp] ?? '').trim() : '';
        const rawBody = String(r[0] ?? '').trim();
        const image_url = cQImg >= 0 ? String(r[cQImg] ?? '').trim() : '';
        const body = rawBody || (image_url ? 'Perhatikan gambar berikut.' : '');

        const options = [];
        const option_images = [];
        const letterToIdx = {};
        LETTERS.forEach((letter, n) => {
          const val = String(r[n + 1] ?? '').trim();
          const imgVal = cOptImgs[n] >= 0 ? String(r[cOptImgs[n]] ?? '').trim() : '';
          if (val || imgVal) {
            letterToIdx[letter] = options.length;
            options.push(val);
            option_images.push(imgVal);
          }
        });

        if (!body && !image_url) return errors.push(`Baris ${line}: Teks/gambar soal kosong.`);
        if (options.length < 2) return errors.push(`Baris ${line}: Minimal 2 opsi jawaban (teks atau gambar).`);
        if (!['TWK', 'TIU', 'TKP'].includes(subtest)) {
          return errors.push(`Baris ${line}: Subtes harus TWK, TIU, atau TKP.`);
        }

        const cleanOptImgs = option_images.some(Boolean) ? option_images : [];

        if (subtest === 'TKP') {
          const scores = [];
          for (const letter of LETTERS) {
            if (!(letter in letterToIdx)) continue;
            const cIdx = cScores[LETTERS.indexOf(letter)];
            const num = Number(cIdx >= 0 ? k[cIdx] : NaN);
            if (!Number.isInteger(num) || num < 1 || num > 5) {
              return errors.push(`Baris ${line}: TKP wajib memiliki Skor ${letter} bulat 1–5.`);
            }
            scores.push(num);
          }
          if (!scores.includes(5)) {
            return errors.push(`Baris ${line}: TKP wajib memiliki minimal satu opsi bernilai 5.`);
          }
          counts.TKP += 1;
          questions.push({
            subtest,
            topic,
            body,
            options,
            image_url,
            option_images: cleanOptImgs,
            option_scores: scores,
            correct_index: scores.indexOf(Math.max(...scores)),
            weight: 5,
            explanation,
          });
        } else {
          const ans = String(r[6] ?? '').trim().toUpperCase();
          if (!(ans in letterToIdx)) {
            return errors.push(`Baris ${line}: Kolom Jawaban harus berisi huruf A–E yang valid.`);
          }
          counts[subtest] += 1;
          questions.push({
            subtest,
            topic,
            body,
            options,
            image_url,
            option_images: cleanOptImgs,
            option_scores: null,
            correct_index: letterToIdx[ans],
            weight: 5,
            explanation,
          });
        }
      });

      return { isSkd: true, questions, counts, errors };
    }
  }

  // MODE 2: Format 1-Sheet (mendukung v2 11 kolom ATAU v1 7 kolom)
  const rows = soalRowsRaw
    .map((r, idx) => ({ r, line: idx + 1 }))
    .filter((x) => nonEmpty(x.r));

  if (rows.length === 0) {
    return { isSkd: false, questions: [], counts: {}, errors: ['Sheet pertama kosong.'] };
  }

  const firstHeader = rows[0].r.map((c) => String(c ?? '').trim().toLowerCase());
  const isV2Header = firstHeader.includes('subtes') && firstHeader.includes('soal');
  const isV1Header = firstHeader[0] === 'soal';
  if (isV2Header || isV1Header) rows.shift();

  const questions = [];
  const errors = [];

  const cRegQImg = firstHeader.indexOf('gambar soal');
  const cRegOptImgs = LETTERS.map((l) => firstHeader.indexOf('gambar ' + l.toLowerCase()));

  rows.forEach(({ r, line }) => {
    let subtest = 'UMUM';
    let topic = '';
    let rawBody = '';
    let optStart = 1;
    let ansCol = 6;
    let weight = 20;
    let explanation = '';

    if (isV2Header) {
      subtest = String(r[0] ?? 'UMUM').trim().toUpperCase() || 'UMUM';
      topic = String(r[1] ?? '').trim();
      rawBody = String(r[2] ?? '').trim();
      optStart = 3;
      ansCol = 8;
      weight = Number(r[9]) > 0 ? Number(r[9]) : 20;
      explanation = String(r[10] ?? '').trim();
    } else {
      rawBody = String(r[0] ?? '').trim();
      explanation = String(r[7] ?? '').trim();
    }

    const image_url = cRegQImg >= 0 ? String(r[cRegQImg] ?? '').trim() : '';
    const body = rawBody || (image_url ? 'Perhatikan gambar berikut.' : '');

    const options = [];
    const option_images = [];
    const letterToIdx = {};
    LETTERS.forEach((letter, k) => {
      const val = String(r[optStart + k] ?? '').trim();
      const imgVal = cRegOptImgs[k] >= 0 ? String(r[cRegOptImgs[k]] ?? '').trim() : '';
      if (val || imgVal) {
        letterToIdx[letter] = options.length;
        options.push(val);
        option_images.push(imgVal);
      }
    });

    const ans = String(r[ansCol] ?? '').trim().toUpperCase();
    if (!body && !image_url) return errors.push(`Baris ${line}: Teks/gambar soal kosong.`);
    if (options.length < 2) return errors.push(`Baris ${line}: Minimal 2 pilihan jawaban.`);
    if (!(ans in letterToIdx)) {
      return errors.push(`Baris ${line}: Kolom Jawaban harus berisi huruf pilihan terisi (A–E).`);
    }

    questions.push({
      subtest,
      topic,
      body,
      options,
      image_url,
      option_images: option_images.some(Boolean) ? option_images : [],
      correct_index: letterToIdx[ans],
      option_scores: null,
      weight,
      explanation,
    });
  });

  return { isSkd: false, questions, counts: {}, errors };
}

export function exportLeaderboardToExcel(title, rows, passingGradesMap) {
  const hasSkd = rows.some((r) => r.scoring_mode === 'skd' && r.section_scores);
  const sheetRows = rows.map((r, idx) => {
    const mins = r.duration_seconds ? Math.round((r.duration_seconds / 60) * 10) / 10 : 0;
    if (hasSkd) {
      const rule = passingGradesMap?.[r.formation_type] || passingGradesMap?.umum;
      const evalRes = evaluateSkdAttempt(r.section_scores, rule);
      return {
        Peringkat: idx + 1,
        'Nama Peserta': r.full_name,
        'Total Skor': r.score,
        TWK: r.section_scores?.TWK?.score ?? 0,
        TIU: r.section_scores?.TIU?.score ?? 0,
        TKP: r.section_scores?.TKP?.score ?? 0,
        'Status Ambang Batas': evalRes ? (evalRes.pass ? 'Memenuhi PG' : 'Belum PG') : '-',
        'Durasi (Menit)': mins,
        'Waktu Selesai': new Date(r.finished_at).toLocaleString('id-ID'),
      };
    }
    return {
      Peringkat: idx + 1,
      'Nama Peserta': r.full_name,
      Skor: r.score,
      'Jawaban Benar': r.correct_count,
      'Durasi (Menit)': mins,
      'Waktu Selesai': new Date(r.finished_at).toLocaleString('id-ID'),
    };
  });

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  ws['!cols'] = hasSkd
    ? [
        { wch: 11 },
        { wch: 30 },
        { wch: 12 },
        { wch: 8 },
        { wch: 8 },
        { wch: 8 },
        { wch: 18 },
        { wch: 16 },
        { wch: 22 },
      ]
    : [{ wch: 11 }, { wch: 30 }, { wch: 10 }, { wch: 15 }, { wch: 16 }, { wch: 22 }];

  const wb = XLSX.utils.book_new();
  const safeSheet =
    String(title || 'Peringkat')
      .replace(/[\\/?*[\]:]/g, '-')
      .slice(0, 31)
      .trim() || 'Peringkat';
  XLSX.utils.book_append_sheet(wb, ws, safeSheet);
  const dateStr = new Date().toISOString().slice(0, 10);
  const safeFile =
    String(title || 'Tryout')
      .replace(/[^\p{L}\p{N} ._-]/gu, '')
      .trim()
      .replace(/\s+/g, '-') || 'Tryout';
  XLSX.writeFile(wb, `Peringkat-${safeFile}-${dateStr}.xlsx`);
}
