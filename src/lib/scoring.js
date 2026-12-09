export const CATEGORIES = [
  {
    id: 'cpns',
    name: 'SKD CPNS',
    short: 'CPNS',
    desc: 'TWK, TIU, dan TKP berbobot 1–5 sesuai standar CAT BKN',
    defaultMode: 'skd',
  },
  {
    id: 'utbk',
    name: 'UTBK-SNBT',
    short: 'UTBK',
    desc: 'Penalaran Umum, Kuantitatif, Matematika, dan Literasi',
    defaultMode: 'irt',
  },
  {
    id: 'kedinasan',
    name: 'Sekolah Kedinasan',
    short: 'Kedinasan',
    desc: 'Seleksi Kompetensi Dasar PKN STAN, IPDN, Polstat STIS',
    defaultMode: 'skd',
  },
  {
    id: 'sekolah',
    name: 'Asesmen & Mandiri',
    short: 'Mandiri',
    desc: 'Ujian Mandiri PTN, BUMN, dan evaluasi akhir akademik',
    defaultMode: 'standard',
  },
];

export const categoryLabel = (id) =>
  CATEGORIES.find((c) => c.id === id)?.name || String(id || '').toUpperCase();

export const scopeLabel = (scope, tryoutsList = []) => {
  const raw = String(scope || '');
  if (raw === 'all') return 'Semua Kategori (All-Access)';
  if (raw.startsWith('tryout:')) {
    const tid = raw.slice(7);
    const found = Array.isArray(tryoutsList) ? tryoutsList.find((t) => t.id === tid) : null;
    return found ? found.title : 'Paket Tryout Khusus';
  }
  return categoryLabel(raw);
};

export const SKD_SUBTESTS = [
  { id: 'TWK', name: 'TWK', full: 'Tes Wawasan Kebangsaan', officialMax: 150 },
  { id: 'TIU', name: 'TIU', full: 'Tes Intelegensia Umum', officialMax: 175 },
  { id: 'TKP', name: 'TKP', full: 'Tes Karakteristik Pribadi', officialMax: 225 },
];

export const DEFAULT_PASSING_GRADES = {
  umum: {
    formation_type: 'umum',
    label: 'Formasi Umum',
    twk_min: 65,
    tiu_min: 80,
    tkp_min: 166,
    total_min: null,
    sort_order: 1,
  },
  cumlaude: {
    formation_type: 'cumlaude',
    label: 'Lulusan Terbaik (Cumlaude)',
    twk_min: null,
    tiu_min: 85,
    tkp_min: null,
    total_min: 311,
    sort_order: 2,
  },
  disabilitas: {
    formation_type: 'disabilitas',
    label: 'Penyandang Disabilitas',
    twk_min: null,
    tiu_min: 60,
    tkp_min: null,
    total_min: 286,
    sort_order: 3,
  },
  papua: {
    formation_type: 'papua',
    label: 'Putra/Putri Wilayah Papua',
    twk_min: null,
    tiu_min: 60,
    tkp_min: null,
    total_min: 286,
    sort_order: 4,
  },
};

export function evaluateSkdAttempt(sectionScores, ruleInput) {
  if (!sectionScores) return null;
  const rule = ruleInput || DEFAULT_PASSING_GRADES.umum;
  const checks = [];
  let totalScore = 0;
  let totalMax = 0;
  let isProportional = false;

  for (const sub of SKD_SUBTESTS) {
    const sc = sectionScores[sub.id];
    const score = Number(sc?.score ?? 0);
    const max = Number(sc?.max ?? 0);
    totalScore += score;
    totalMax += max;

    const rawMin = rule[`${sub.id.toLowerCase()}_min`];
    if (rawMin != null && max > 0) {
      let effectiveMin = rawMin;
      if (max !== sub.officialMax) {
        isProportional = true;
        effectiveMin = Math.max(1, Math.round((rawMin / sub.officialMax) * max));
      }
      checks.push({
        id: sub.id,
        label: sub.name,
        full: sub.full,
        score,
        max,
        min: effectiveMin,
        officialMin: rawMin,
        ok: score >= effectiveMin,
      });
    } else if (sc) {
      checks.push({
        id: sub.id,
        label: sub.name,
        full: sub.full,
        score,
        max,
        min: null,
        officialMin: null,
        ok: true,
      });
    }
  }

  if (rule.total_min != null && totalMax > 0) {
    const officialTotalMax = 550;
    const effectiveTotalMin =
      totalMax !== officialTotalMax
        ? Math.max(1, Math.round((rule.total_min / officialTotalMax) * totalMax))
        : rule.total_min;
    if (totalMax !== officialTotalMax) isProportional = true;
    checks.push({
      id: 'TOTAL',
      label: 'Kumulatif SKD',
      full: 'Nilai Kumulatif',
      score: totalScore,
      max: totalMax,
      min: effectiveTotalMin,
      officialMin: rule.total_min,
      ok: totalScore >= effectiveTotalMin,
    });
  }

  const activeChecks = checks.filter((c) => c.min != null);
  return {
    total: totalScore,
    max: totalMax,
    pass: activeChecks.length > 0 && activeChecks.every((c) => c.ok),
    isProportional,
    ruleLabel: rule.label,
    checks,
  };
}

export function gradeQuestionsLocally(tryout, questionsWithKeys, answersMap) {
  let rawScore = 0;
  let rawMax = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let emptyCount = 0;
  const sectionScores = {};

  for (const q of questionsWithKeys) {
    const sec = (q.subtest || 'UMUM').trim().toUpperCase();
    const pickedRaw = answersMap?.[q.id];
    const picked = pickedRaw !== undefined && pickedRaw !== null ? Number(pickedRaw) : null;
    const key = q.key || {};

    let pts = 0;
    let maxPts = Number(key.weight || (tryout.scoring_mode === 'skd' ? 5 : 20));
    let isOk = false;

    if (
      tryout.scoring_mode === 'skd' &&
      sec === 'TKP' &&
      Array.isArray(key.option_scores) &&
      key.option_scores.length > 0
    ) {
      maxPts = 5;
      if (picked === null || Number.isNaN(picked)) {
        pts = 0;
        emptyCount += 1;
      } else {
        pts = Number(key.option_scores[picked] ?? 0);
        if (pts >= 5) {
          correctCount += 1;
          isOk = true;
        } else {
          wrongCount += 1;
        }
      }
    } else {
      if (picked === null || Number.isNaN(picked)) {
        pts = 0;
        emptyCount += 1;
      } else if (picked === Number(key.correct_index ?? 0)) {
        pts = maxPts;
        correctCount += 1;
        isOk = true;
      } else {
        pts = 0;
        wrongCount += 1;
      }
    }

    rawScore += pts;
    rawMax += maxPts;

    if (!sectionScores[sec]) {
      sectionScores[sec] = { score: 0, max: 0, correct: 0, total: 0 };
    }
    sectionScores[sec].score += pts;
    sectionScores[sec].max += maxPts;
    sectionScores[sec].correct += isOk ? 1 : 0;
    sectionScores[sec].total += 1;
  }

  let finalScore = Math.round(rawScore);
  let finalMax = Math.round(rawMax);
  if (tryout.scoring_mode === 'irt' && rawMax > 0) {
    finalScore = Math.round((rawScore / rawMax) * 1000);
    finalMax = 1000;
  } else if (tryout.scoring_mode === 'standard' && rawMax > 0) {
    finalScore = Math.round((rawScore / rawMax) * 100);
    finalMax = 100;
  }

  return {
    score: finalScore,
    max_score: finalMax,
    correct_count: correctCount,
    wrong_count: wrongCount,
    empty_count: emptyCount,
    section_scores: sectionScores,
  };
}
