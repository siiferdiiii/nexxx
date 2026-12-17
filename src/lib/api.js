import { supabase, isSupabaseConfigured } from './supabase.js';
import {
  createInitialDemoState,
  DEFAULT_PAYMENT_PRODUCTS,
  DEFAULT_STUDY_MATERIALS,
} from './demoSeed.js';
import { DEFAULT_PASSING_GRADES, gradeQuestionsLocally } from './scoring.js';

const DEMO_STORAGE_KEY = 'nxr_v2_demo_store';
const DEMO_FORCE_KEY = 'nxr_v2_force_demo';
const PENDING_REF_KEY = 'nxr_v2_pending_ref';

export function captureReferralFromUrl() {
  if (typeof window === 'undefined') return '';
  try {
    const params = new URLSearchParams(window.location.search);
    const rawRef = params.get('ref') || params.get('referral') || '';
    const clean = rawRef.trim().toUpperCase();
    if (clean && /^NXR-[A-Z0-9]{3,12}$/i.test(clean)) {
      window.localStorage.setItem(PENDING_REF_KEY, clean);
      return clean;
    }
    return window.localStorage.getItem(PENDING_REF_KEY) || '';
  } catch {
    return '';
  }
}

export function getPendingReferralCode() {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(PENDING_REF_KEY) || '').trim().toUpperCase();
  } catch {
    return '';
  }
}

export function clearPendingReferralCode() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PENDING_REF_KEY);
  } catch {
    // abaikan
  }
}

const authListeners = new Set();

function readDemoStore() {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.version === 2) return parsed;
    }
  } catch {
    // fallback ke seed awal jika storage rusak
  }
  const fresh = createInitialDemoState();
  writeDemoStore(fresh);
  return fresh;
}

function writeDemoStore(store) {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // abaikan jika quota penuh
  }
}

export function isDemoModeActive() {
  return !isSupabaseConfigured;
}

export function setForceDemoMode() {
  try {
    localStorage.removeItem(DEMO_FORCE_KEY);
  } catch {
    // abaikan
  }
}

function getDemoSession(store = readDemoStore()) {
  if (!store.currentUserId) return null;
  const userProfile = store.profiles.find((p) => p.id === store.currentUserId);
  if (!userProfile) return null;
  return {
    isDemo: true,
    user: {
      id: userProfile.id,
      email: userProfile.email,
    },
    profile: userProfile,
  };
}

function emitDemoAuth() {
  const session = isDemoModeActive() ? getDemoSession() : null;
  authListeners.forEach((cb) => cb(session));
}

function uid(prefix = 'id') {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
}

// ============================================================================
// AUTH & SESSION API
// ============================================================================
export async function getInitialSession() {
  if (isDemoModeActive()) {
    return getDemoSession();
  }
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export function subscribeAuth(callback) {
  authListeners.add(callback);
  let supaSub = null;
  if (isSupabaseConfigured) {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isDemoModeActive()) callback(session, event);
    });
    supaSub = data.subscription;
  }
  return () => {
    authListeners.delete(callback);
    if (supaSub) supaSub.unsubscribe();
  };
}

export async function requestPasswordReset(email) {
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail) throw new Error('Masukkan alamat email akun kamu.');

  if (isDemoModeActive()) {
    const store = readDemoStore();
    const exists = store.profiles.some(
      (p) => p.email.toLowerCase() === cleanEmail.toLowerCase()
    );
    if (!exists) {
      throw new Error('Email belum terdaftar di penyimpanan lokal Sandbox.');
    }
    return { isDemo: true };
  }

  const redirectTo = `${window.location.origin}/?reset=1`;
  const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo,
  });
  if (error) {
    const msg = error.message || '';
    if (/rate limit|too many/i.test(msg)) {
      throw new Error('Terlalu banyak permintaan reset. Tunggu beberapa menit lalu coba lagi.');
    }
    throw new Error(msg);
  }
  return { isDemo: false };
}

export async function updateAccountPassword(newPassword) {
  const clean = String(newPassword || '');
  if (clean.length < 6) {
    throw new Error('Kata sandi baru minimal 6 karakter.');
  }

  if (isDemoModeActive()) {
    return true;
  }

  const { error } = await supabase.auth.updateUser({ password: clean });
  if (error) throw new Error(error.message);
  return true;
}

export async function signIn({ email, password }) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const cleanEmail = email.trim().toLowerCase();
    let user = store.profiles.find((p) => p.email.toLowerCase() === cleanEmail);
    if (!user) {
      throw new Error(
        'Akun tidak ditemukan di penyimpanan lokal. Klik "Masuk Instan" atau daftar akun baru.'
      );
    }
    user.last_sign_in_at = new Date().toISOString();
    store.currentUserId = user.id;
    writeDemoStore(store);
    emitDemoAuth();
    return getDemoSession(store);
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) {
    const msg = error.message || '';
    if (/email not confirmed/i.test(msg)) {
      throw new Error('Email belum diverifikasi. Periksa kotak masuk atau folder spam kamu.');
    }
    if (/invalid login credentials/i.test(msg)) {
      throw new Error('Email atau kata sandi tidak sesuai.');
    }
    throw new Error(msg);
  }
  return data.session;
}

export async function signUp({ fullName, email, password, referralCode }) {
  const effectiveRef = String(referralCode || getPendingReferralCode() || '')
    .trim()
    .toUpperCase();

  if (isDemoModeActive()) {
    const store = readDemoStore();
    const cleanEmail = email.trim().toLowerCase();
    if (store.profiles.some((p) => p.email.toLowerCase() === cleanEmail)) {
      throw new Error('Email ini sudah terdaftar di mode lokal. Silakan langsung masuk.');
    }
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const randCode =
      'NXR-' +
      Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');

    const referrer = effectiveRef
      ? store.profiles.find((p) => String(p.referral_code || '').toUpperCase() === effectiveRef)
      : null;

    const newProfile = {
      id: uid('usr'),
      email: cleanEmail,
      full_name: fullName.trim(),
      role: 'student',
      formation_type: 'umum',
      target_exam: 'cpns',
      referral_code: randCode,
      referred_by: referrer?.id || null,
      created_at: new Date().toISOString(),
      last_sign_in_at: new Date().toISOString(),
    };
    store.profiles.unshift(newProfile);

    if (referrer && referrer.id !== newProfile.id) {
      if (!Array.isArray(store.referrals)) store.referrals = [];
      store.referrals.unshift({
        id: uid('ref'),
        referrer_id: referrer.id,
        referred_user_id: newProfile.id,
        referral_code_used: effectiveRef,
        status: 'registered',
        qualified_attempt_id: null,
        created_at: new Date().toISOString(),
        qualified_at: null,
      });
    }

    store.currentUserId = newProfile.id;
    writeDemoStore(store);
    clearPendingReferralCode();
    emitDemoAuth();
    return { session: getDemoSession(store), requiresVerification: false };
  }

  const meta = { full_name: fullName.trim() };
  if (effectiveRef) {
    meta.referral_code = effectiveRef;
  }

  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: { data: meta },
  });
  if (error) throw new Error(error.message);
  clearPendingReferralCode();
  return { session: data.session, requiresVerification: !data.session };
}

export async function quickDemoLogin(role = 'student') {
  if (isSupabaseConfigured) return null;
  const store = readDemoStore();
  const targetId = role === 'admin' ? 'demo-admin' : 'demo-student';
  let user = store.profiles.find((p) => p.id === targetId);
  if (!user) {
    const fresh = createInitialDemoState();
    user = fresh.profiles.find((p) => p.id === targetId);
    store.profiles.push(user);
  }
  user.last_sign_in_at = new Date().toISOString();
  store.currentUserId = user.id;
  writeDemoStore(store);
  emitDemoAuth();
  return getDemoSession(store);
}

export async function resetDemoDatabase() {
  const current = readDemoStore().currentUserId || 'demo-student';
  const fresh = createInitialDemoState();
  fresh.currentUserId = current;
  writeDemoStore(fresh);
  emitDemoAuth();
  return getDemoSession(fresh);
}

export async function signOut() {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    store.currentUserId = null;
    writeDemoStore(store);
    setForceDemoMode(false);
    emitDemoAuth();
    return;
  }
  await supabase.auth.signOut();
}

// ============================================================================
// PROFILE & PASSING GRADES
// ============================================================================
export async function fetchMyProfile(userId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    return (
      store.profiles.find((p) => p.id === userId) || {
        id: userId,
        email: 'peserta@nexora.id',
        full_name: 'Peserta Nexora',
        role: 'student',
        formation_type: 'umum',
        target_exam: 'cpns',
      }
    );
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();
  if (error) {
    return {
      id: userId,
      email: '',
      full_name: 'Peserta',
      role: 'student',
      formation_type: 'umum',
      target_exam: 'cpns',
    };
  }
  return data;
}

export async function updateMyProfile({ userId, fullName, formationType, targetExam }) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const idx = store.profiles.findIndex((p) => p.id === userId);
    if (idx < 0) throw new Error('Profil tidak ditemukan.');
    store.profiles[idx] = {
      ...store.profiles[idx],
      full_name: fullName.trim(),
      formation_type: formationType || store.profiles[idx].formation_type,
      target_exam: targetExam || store.profiles[idx].target_exam,
    };
    writeDemoStore(store);
    return store.profiles[idx];
  }

  const { data, error } = await supabase.rpc('update_my_profile', {
    p_full_name: fullName.trim(),
    p_formation_type: formationType,
    p_target_exam: targetExam,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchPassingGrades() {
  if (isDemoModeActive()) {
    return DEFAULT_PASSING_GRADES;
  }
  const { data, error } = await supabase
    .from('passing_grades')
    .select('*')
    .order('sort_order', { ascending: true });
  if (error || !data || data.length === 0) return DEFAULT_PASSING_GRADES;
  return Object.fromEntries(data.map((r) => [r.formation_type, r]));
}

// ============================================================================
// STUDENT CATALOG, ATTEMPTS & VOUCHERS
// ============================================================================
function isTryoutUnlockedDemo(store, userId, tryout, { allowStaffBypass = false } = {}) {
  if (tryout.is_free) return true;
  if (allowStaffBypass) {
    const user = store.profiles.find((p) => p.id === userId);
    if (user && (user.role === 'admin' || user.role === 'coadmin')) return true;
  }
  const now = Date.now();
  return store.entitlements.some(
    (e) =>
      e.user_id === userId &&
      new Date(e.expires_at).getTime() > now &&
      (e.scope === `tryout:${tryout.id}` || e.scope === 'all' || e.scope === tryout.category)
  );
}

export const COMING_SOON_CATEGORIES = ['utbk', 'kedinasan', 'sekolah'];

const COMING_SOON_TRYOUTS = [
  {
    id: 'coming-soon-utbk',
    title: 'Tryout UTBK-SNBT — Penalaran, Kuantitatif & Literasi',
    subtitle:
      'Latihan lengkap TPS (Penalaran Umum, PPU, PBM, PK) serta Literasi Bahasa & Penalaran Matematika berstandar SNBT.',
    category: 'utbk',
    scoring_mode: 'irt',
    difficulty: 'Sulit',
    duration_minutes: 195,
    is_free: false,
    is_published: true,
    is_coming_soon: true,
    banner_url: '/banners/banner-auth-welcome.jpg',
    question_count: 155,
    features: [
      'Penalaran Umum, Pengetahuan Kuantitatif & Penalaran Matematika',
      'Literasi Bahasa Indonesia & Bahasa Inggris berstandar SNBT',
      'Skoring terstandar skala 0–1000 & evaluasi tiap subtes',
    ],
  },
  {
    id: 'coming-soon-kedinasan',
    title: 'Simulasi SKD Sekolah Kedinasan (PKN STAN · STIS · IPDN)',
    subtitle:
      'Simulasi CAT BKN khusus pejuang Sekolah Kedinasan dengan fokus ketahanan TIU numerik dan TKP pelayanan publik.',
    category: 'kedinasan',
    scoring_mode: 'skd',
    difficulty: 'Sedang',
    duration_minutes: 100,
    is_free: false,
    is_published: true,
    is_coming_soon: true,
    banner_url: '/banners/banner-student-study.jpg',
    question_count: 110,
    features: [
      '110 butir soal TWK, TIU & TKP berstandar CAT BKN',
      'Kalibrasi ambang batas resmi Sekolah Kedinasan',
      'Pembahasan lengkap & papan peringkat nasional',
    ],
  },
  {
    id: 'coming-soon-sekolah',
    title: 'Tryout Ujian Mandiri PTN & Asesmen Akademik',
    subtitle:
      'Latihan seleksi masuk jalur Mandiri PTN (SIMAK, UTUL, SM) dan asesmen kemampuan akademik terpadu.',
    category: 'sekolah',
    scoring_mode: 'standard',
    difficulty: 'Sedang',
    duration_minutes: 120,
    is_free: false,
    is_published: true,
    is_coming_soon: true,
    banner_url: '/banners/banner-landing-free.jpg',
    question_count: 90,
    features: [
      'Paket Tes Potensi Akademik & Kemampuan Dasar',
      'Timer server otomatis & pembahasan lengkap per soal',
      'Rekap skor instan dan pemetaan kelemahan materi',
    ],
  },
];

function buildMissingComingSoonCatalog(existingTryouts = []) {
  const activeCategories = new Set(
    existingTryouts.map((t) => String(t?.category || '').toLowerCase())
  );
  return COMING_SOON_TRYOUTS.filter((cs) => !activeCategories.has(cs.category)).map((cs) => ({
    ...cs,
    unlocked: false,
    best_score: null,
    attempt_count: 0,
  }));
}

export async function fetchCatalog(userId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const list = store.tryouts
      .filter((t) => t.is_published)
      .map((t) => {
        const qCount = store.questions.filter((q) => q.tryout_id === t.id).length;
        const userDone = store.attempts.filter(
          (a) => a.tryout_id === t.id && a.user_id === userId && a.finished_at
        );
        const best = userDone.length ? Math.max(...userDone.map((a) => a.score)) : null;
        return {
          ...t,
          question_count: qCount,
          unlocked: isTryoutUnlockedDemo(store, userId, t),
          best_score: best,
          attempt_count: userDone.length,
        };
      });
    return [...list, ...buildMissingComingSoonCatalog(list)];
  }

  const { data, error } = await supabase.rpc('list_catalog');
  if (error) throw new Error(error.message);
  const list = (data || []).map((t) => ({
    ...t,
    question_count: Number(t.question_count || 0),
    attempt_count: Number(t.attempt_count || 0),
  }));
  return [...list, ...buildMissingComingSoonCatalog(list)];
}

export async function fetchEntitlements(userId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const now = Date.now();
    return store.entitlements
      .filter((e) => e.user_id === userId && new Date(e.expires_at).getTime() > now)
      .sort((a, b) => new Date(b.expires_at) - new Date(a.expires_at));
  }

  const { data, error } = await supabase
    .from('user_entitlements')
    .select('*')
    .eq('user_id', userId)
    .gt('expires_at', new Date().toISOString())
    .order('expires_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function fetchMyAttempts(userId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    return store.attempts
      .filter((a) => a.user_id === userId && a.finished_at)
      .sort((a, b) => new Date(b.finished_at) - new Date(a.finished_at))
      .map((a) => {
        const t = store.tryouts.find((x) => x.id === a.tryout_id);
        return {
          ...a,
          tryouts: t
            ? { title: t.title, category: t.category, scoring_mode: t.scoring_mode }
            : { title: 'Paket Tryout', category: 'cpns', scoring_mode: 'standard' },
        };
      });
  }

  const { data, error } = await supabase
    .from('attempts')
    .select('*, tryouts(title, category, scoring_mode)')
    .eq('user_id', userId)
    .not('finished_at', 'is', null)
    .order('finished_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function checkOpenAttempts(userId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const openList = store.attempts
      .filter((a) => a.user_id === userId && !a.finished_at)
      .sort((a, b) => new Date(b.started_at) - new Date(a.started_at));

    let activeAttempt = null;
    let changed = false;
    const now = Date.now();

    for (const att of openList) {
      if (new Date(att.ends_at).getTime() > now) {
        if (!activeAttempt) activeAttempt = att;
      } else {
        const tryout = store.tryouts.find((t) => t.id === att.tryout_id);
        const qs = store.questions.filter((q) => q.tryout_id === att.tryout_id);
        if (tryout) {
          const graded = gradeQuestionsLocally(tryout, qs, att.answers);
          Object.assign(att, graded, {
            finished_at: att.ends_at,
            duration_seconds: Math.max(
              1,
              Math.round((new Date(att.ends_at) - new Date(att.started_at)) / 1000)
            ),
          });
          changed = true;
        }
      }
    }
    if (changed) writeDemoStore(store);
    return activeAttempt;
  }

  const { data: openList } = await supabase
    .from('attempts')
    .select('id, tryout_id, ends_at')
    .eq('user_id', userId)
    .is('finished_at', null)
    .order('started_at', { ascending: false });

  if (!openList || openList.length === 0) return null;
  const nowRes = await supabase.rpc('server_now');
  const now = nowRes.data ? new Date(nowRes.data).getTime() : Date.now();

  let active = null;
  for (const att of openList) {
    if (new Date(att.ends_at).getTime() > now) {
      if (!active) active = att;
    } else {
      await supabase.rpc('submit_attempt', { p_attempt_id: att.id });
    }
  }
  return active;
}

export async function fetchLeaderboard(tryoutId = null) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const finished = store.attempts.filter(
      (a) => a.finished_at && (!tryoutId || a.tryout_id === tryoutId)
    );
    const bestMap = new Map();
    for (const a of finished) {
      const key = `${a.user_id}:${a.tryout_id}`;
      const cur = bestMap.get(key);
      const dur = a.duration_seconds ?? 999999;
      const curDur = cur?.duration_seconds ?? 999999;
      if (!cur || a.score > cur.score || (a.score === cur.score && dur < curDur)) {
        bestMap.set(key, a);
      }
    }

    return [...bestMap.values()]
      .sort(
        (x, y) =>
          y.score - x.score ||
          (x.duration_seconds ?? 999999) - (y.duration_seconds ?? 999999)
      )
      .slice(0, 100)
      .map((a) => {
        const p = store.profiles.find((u) => u.id === a.user_id);
        const t = store.tryouts.find((tr) => tr.id === a.tryout_id);
        return {
          attempt_id: a.id,
          user_id: a.user_id,
          full_name: p?.full_name || 'Peserta Nexora',
          formation_type: p?.formation_type || 'umum',
          tryout_id: a.tryout_id,
          tryout_title: t?.title || 'Paket Tryout',
          tryout_category: t?.category || 'cpns',
          scoring_mode: t?.scoring_mode || 'standard',
          score: a.score,
          max_score: a.max_score,
          correct_count: a.correct_count,
          duration_seconds: a.duration_seconds || 0,
          section_scores: a.section_scores,
          finished_at: a.finished_at,
        };
      });
  }

  const { data, error } = await supabase.rpc('get_leaderboard', {
    p_tryout_id: tryoutId || null,
  });
  if (error) throw new Error(error.message);
  return data || [];
}

// ============================================================================
// CAT EXAM ENGINE API
// ============================================================================
export async function loadExamSession({ userId, tryoutId, reviewAttemptId = null }) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const tryout = store.tryouts.find((t) => t.id === tryoutId);
    if (!tryout) throw new Error('Paket tryout tidak ditemukan.');

    const rawQuestions = store.questions
      .filter((q) => q.tryout_id === tryoutId)
      .sort((a, b) => a.position - b.position);

    const safeQuestions = rawQuestions.map(({ key, ...rest }) => rest);

    if (reviewAttemptId) {
      const att = store.attempts.find((a) => a.id === reviewAttemptId);
      if (!att) throw new Error('Data hasil pengerjaan tidak ditemukan.');
      const reviewMap = {};
      rawQuestions.forEach((q) => {
        reviewMap[q.id] = {
          question_id: q.id,
          subtest: q.subtest,
          correct_index: q.key?.correct_index ?? 0,
          option_scores: q.key?.option_scores ?? null,
          weight: q.key?.weight ?? 5,
          explanation: q.key?.explanation ?? '',
        };
      });
      return {
        tryout,
        questions: safeQuestions,
        attempt: att,
        reviewMap,
        serverOffsetMs: 0,
      };
    }

    if (!isTryoutUnlockedDemo(store, userId, tryout, { allowStaffBypass: true })) {
      throw new Error('Paket ini terkunci. Silakan beli paket terlebih dahulu untuk membuka akses.');
    }

    const now = Date.now();
    let attempt = store.attempts.find(
      (a) =>
        a.user_id === userId &&
        a.tryout_id === tryoutId &&
        !a.finished_at &&
        new Date(a.ends_at).getTime() > now
    );

    if (!attempt) {
      attempt = {
        id: uid('att'),
        tryout_id: tryoutId,
        user_id: userId,
        started_at: new Date(now).toISOString(),
        ends_at: new Date(now + tryout.duration_minutes * 60000).toISOString(),
        finished_at: null,
        answers: {},
        flagged: [],
        current_pos: 0,
        score: 0,
        max_score: 0,
        correct_count: 0,
        wrong_count: 0,
        empty_count: 0,
        section_scores: null,
        duration_seconds: null,
      };
      store.attempts.push(attempt);
      writeDemoStore(store);
    }

    return {
      tryout,
      questions: safeQuestions,
      attempt,
      reviewMap: {},
      serverOffsetMs: 0,
    };
  }

  // LIVE SUPABASE
  const fetchQuestionsSafe = async () => {
    let res = await supabase
      .from('questions')
      .select('id, tryout_id, position, subtest, topic, body, options, image_url, option_images')
      .eq('tryout_id', tryoutId)
      .order('position', { ascending: true });
    if (res.error && /image_url|option_images|column/i.test(res.error.message)) {
      res = await supabase
        .from('questions')
        .select('id, tryout_id, position, subtest, topic, body, options')
        .eq('tryout_id', tryoutId)
        .order('position', { ascending: true });
    }
    return res;
  };

  const [tryoutRes, qsRes] = await Promise.all([
    supabase.from('tryouts').select('*').eq('id', tryoutId).single(),
    fetchQuestionsSafe(),
  ]);

  if (tryoutRes.error) throw new Error(tryoutRes.error.message);
  if (qsRes.error) throw new Error(qsRes.error.message);

  if (reviewAttemptId) {
    const [attRes, revRes] = await Promise.all([
      supabase.from('attempts').select('*').eq('id', reviewAttemptId).single(),
      supabase.rpc('get_attempt_review', { p_attempt_id: reviewAttemptId }),
    ]);
    if (attRes.error) throw new Error(attRes.error.message);
    const reviewMap = {};
    (revRes.data || []).forEach((r) => {
      reviewMap[r.question_id] = r;
    });
    return {
      tryout: tryoutRes.data,
      questions: qsRes.data || [],
      attempt: attRes.data,
      reviewMap,
      serverOffsetMs: 0,
    };
  }

  const [startRes, nowRes] = await Promise.all([
    supabase.rpc('start_or_resume_attempt', { p_tryout_id: tryoutId }),
    supabase.rpc('server_now'),
  ]);
  if (startRes.error) throw new Error(startRes.error.message);
  const serverOffsetMs = nowRes.data
    ? new Date(nowRes.data).getTime() - Date.now()
    : 0;

  return {
    tryout: tryoutRes.data,
    questions: qsRes.data || [],
    attempt: startRes.data,
    reviewMap: {},
    serverOffsetMs,
  };
}

export async function saveExamProgress({ attemptId, answers, flagged, currentPos }) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const att = store.attempts.find((a) => a.id === attemptId);
    if (!att || att.finished_at) return false;
    att.answers = answers;
    att.flagged = flagged;
    att.current_pos = currentPos;
    writeDemoStore(store);
    return true;
  }

  const { error } = await supabase.rpc('save_attempt_state', {
    p_attempt_id: attemptId,
    p_answers: answers,
    p_flagged: flagged,
    p_current_pos: currentPos,
  });
  if (error) throw new Error(error.message);
  return true;
}

export async function submitExamAttempt({ attemptId, answers, flagged }) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const att = store.attempts.find((a) => a.id === attemptId);
    if (!att) throw new Error('Sesi ujian tidak ditemukan.');
    if (answers) att.answers = answers;
    if (flagged) att.flagged = flagged;

    const tryout = store.tryouts.find((t) => t.id === att.tryout_id);
    const qs = store.questions
      .filter((q) => q.tryout_id === att.tryout_id)
      .sort((a, b) => a.position - b.position);

    if (!att.finished_at) {
      const graded = gradeQuestionsLocally(tryout, qs, att.answers);
      const finishMs = Math.min(Date.now(), new Date(att.ends_at).getTime());
      Object.assign(att, graded, {
        finished_at: new Date().toISOString(),
        duration_seconds: Math.max(
          1,
          Math.round((finishMs - new Date(att.started_at).getTime()) / 1000)
        ),
      });

      // Opsi A Sandbox: naikkan status referral ke 'qualified' jika selesai 1 Tryout Gratis
      if (tryout?.is_free && Array.isArray(store.referrals)) {
        const refRow = store.referrals.find(
          (r) => r.referred_user_id === att.user_id && r.status === 'registered'
        );
        if (refRow) {
          refRow.status = 'qualified';
          refRow.qualified_attempt_id = att.id;
          refRow.qualified_at = new Date().toISOString();
        }
      }

      writeDemoStore(store);
    }

    const reviewMap = {};
    qs.forEach((q) => {
      reviewMap[q.id] = {
        question_id: q.id,
        subtest: q.subtest,
        correct_index: q.key?.correct_index ?? 0,
        option_scores: q.key?.option_scores ?? null,
        weight: q.key?.weight ?? 5,
        explanation: q.key?.explanation ?? '',
      };
    });

    return { attempt: { ...att }, reviewMap };
  }

  await supabase.rpc('save_attempt_state', {
    p_attempt_id: attemptId,
    p_answers: answers,
    p_flagged: flagged,
    p_current_pos: 0,
  });

  const { data: finishedAtt, error } = await supabase.rpc('submit_attempt', {
    p_attempt_id: attemptId,
  });
  if (error) throw new Error(error.message);

  const revRes = await supabase.rpc('get_attempt_review', { p_attempt_id: attemptId });
  const reviewMap = {};
  (revRes.data || []).forEach((r) => {
    reviewMap[r.question_id] = r;
  });

  return { attempt: finishedAtt, reviewMap };
}

// ============================================================================
// ADMIN STUDIO API
// ============================================================================
export async function adminFetchTryouts() {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    return store.tryouts.map((t) => ({
      ...t,
      question_count: store.questions.filter((q) => q.tryout_id === t.id).length,
      attempt_count: store.attempts.filter((a) => a.tryout_id === t.id && a.finished_at).length,
    }));
  }

  const { data, error } = await supabase
    .from('tryouts')
    .select('*, questions(count), attempts(count)')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map((t) => ({
    ...t,
    question_count: t.questions?.[0]?.count ?? 0,
    attempt_count: t.attempts?.[0]?.count ?? 0,
  }));
}

export const BANNER_TEMPLATES = [
  {
    id: 'study',
    label: 'Fokus Belajar & Piala',
    url: '/banners/banner-student-study.jpg',
  },
  {
    id: 'free',
    label: 'Coba Gratis & Checklist',
    url: '/banners/banner-landing-free.jpg',
  },
  {
    id: 'gift',
    label: 'Hadiah & Bonus PDF',
    url: '/banners/banner-referral-gift.jpg',
  },
  {
    id: 'welcome',
    label: 'Sapaan & Kelulusan',
    url: '/banners/banner-auth-welcome.jpg',
  },
];

export function resolveTryoutBanner(item) {
  const explicit = String(item?.banner_url || item?.tryouts?.banner_url || '').trim();
  if (explicit) return explicit;
  const isFree = Boolean(item?.is_free || item?.tryouts?.is_free || Number(item?.price_idr) === 0);
  if (isFree) return '/banners/banner-landing-free.jpg';
  const cat = String(item?.category || item?.tryouts?.category || '').toLowerCase();
  if (cat === 'utbk') return '/banners/banner-auth-welcome.jpg';
  return '/banners/banner-student-study.jpg';
}

export async function adminSaveTryout(payload) {
  const bannerUrl = String(payload.banner_url || '').trim();
  if (isDemoModeActive()) {
    const store = readDemoStore();
    if (payload.id) {
      const idx = store.tryouts.findIndex((t) => t.id === payload.id);
      if (idx < 0) throw new Error('Tryout tidak ditemukan.');
      store.tryouts[idx] = { ...store.tryouts[idx], ...payload, banner_url: bannerUrl };
      writeDemoStore(store);
      return store.tryouts[idx];
    }
    const created = {
      id: uid('to'),
      title: payload.title.trim(),
      subtitle: (payload.subtitle || '').trim(),
      category: payload.category || 'cpns',
      scoring_mode: payload.scoring_mode || 'skd',
      difficulty: payload.difficulty || 'Sedang',
      duration_minutes: Number(payload.duration_minutes) || 60,
      is_free: Boolean(payload.is_free),
      is_published: Boolean(payload.is_published),
      banner_url: bannerUrl,
      created_at: new Date().toISOString(),
    };
    store.tryouts.unshift(created);
    writeDemoStore(store);
    return created;
  }

  const baseClean = {
    title: payload.title.trim(),
    subtitle: (payload.subtitle || '').trim(),
    category: payload.category,
    scoring_mode: payload.scoring_mode,
    difficulty: payload.difficulty,
    duration_minutes: Number(payload.duration_minutes),
    is_free: Boolean(payload.is_free),
    is_published: Boolean(payload.is_published),
  };
  const cleanWithBanner = { ...baseClean, banner_url: bannerUrl };

  const execWrite = async (row) => {
    if (payload.id) {
      return supabase.from('tryouts').update(row).eq('id', payload.id).select('*').single();
    }
    return supabase.from('tryouts').insert(row).select('*').single();
  };

  let { data, error } = await execWrite(cleanWithBanner);
  if (error && /banner_url|column/i.test(error.message)) {
    if (bannerUrl) {
      throw new Error(
        'Kolom banner_url belum aktif di Supabase. Jalankan file 007_tryout_banners.sql di Supabase SQL Editor terlebih dahulu.'
      );
    }
    ({ data, error } = await execWrite(baseClean));
  }
  if (error) throw new Error(error.message);
  return data;
}

export async function adminUploadTryoutBanner(file) {
  if (!file) throw new Error('Pilih file gambar banner terlebih dahulu.');
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type || '')) {
    throw new Error('Format gambar harus JPG, PNG, atau WebP.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Ukuran gambar banner maksimal 5 MB.');
  }

  if (isDemoModeActive()) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Gagal membaca file gambar lokal.'));
      reader.readAsDataURL(file);
    });
  }

  const safeName = String(file.name || 'banner.jpg')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .toLowerCase();
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
  const { error } = await supabase.storage
    .from('tryout-banners')
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) {
    if (/bucket|not found/i.test(error.message)) {
      throw new Error(
        'Bucket tryout-banners belum aktif. Jalankan file 007_tryout_banners.sql di Supabase SQL Editor terlebih dahulu.'
      );
    }
    throw new Error(`Gagal mengunggah gambar banner: ${error.message}`);
  }
  const { data } = supabase.storage.from('tryout-banners').getPublicUrl(path);
  return data?.publicUrl || '';
}

export async function adminDeleteTryout(tryoutId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    store.tryouts = store.tryouts.filter((t) => t.id !== tryoutId);
    store.questions = store.questions.filter((q) => q.tryout_id !== tryoutId);
    store.attempts = store.attempts.filter((a) => a.tryout_id !== tryoutId);
    writeDemoStore(store);
    return true;
  }
  const { error } = await supabase.from('tryouts').delete().eq('id', tryoutId);
  if (error) throw new Error(error.message);
  return true;
}

export async function adminUploadQuestionImage(file) {
  if (!file) throw new Error('Pilih file gambar terlebih dahulu.');
  if (!/^image\/(jpeg|png|webp|svg\+xml|gif)$/i.test(file.type || '')) {
    throw new Error('Format gambar harus JPG, PNG, WebP, SVG, atau GIF.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Ukuran gambar maksimal 5 MB.');
  }

  if (isDemoModeActive()) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Gagal membaca file gambar lokal.'));
      reader.readAsDataURL(file);
    });
  }

  const extGuess = (file.type || '').includes('svg')
    ? 'svg'
    : (file.type || '').includes('png')
    ? 'png'
    : (file.type || '').includes('webp')
    ? 'webp'
    : 'jpg';
  const rawName = String(file.name || `soal.${extGuess}`);
  const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase();
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;

  let bucket = 'question-images';
  let { error } = await supabase.storage
    .from(bucket)
    .upload(path, file, { contentType: file.type, upsert: false });

  if (error && /bucket|not found/i.test(error.message)) {
    bucket = 'tryout-banners';
    ({ error } = await supabase.storage
      .from(bucket)
      .upload(`questions/${path}`, file, { contentType: file.type, upsert: false }));
    if (!error) {
      const { data } = supabase.storage.from(bucket).getPublicUrl(`questions/${path}`);
      return data?.publicUrl || '';
    }
    throw new Error(
      'Bucket question-images belum aktif. Jalankan file 008_question_images.sql di Supabase SQL Editor terlebih dahulu.'
    );
  }
  if (error) throw new Error(`Gagal mengunggah gambar soal: ${error.message}`);

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data?.publicUrl || '';
}

export async function adminFetchQuestions(tryoutId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    return store.questions
      .filter((q) => q.tryout_id === tryoutId)
      .sort((a, b) => a.position - b.position);
  }

  const { data, error } = await supabase
    .from('questions')
    .select('*, question_keys(*)')
    .eq('tryout_id', tryoutId)
    .order('position', { ascending: true });
  if (error) throw new Error(error.message);

  return (data || []).map((q) => {
    const k = Array.isArray(q.question_keys) ? q.question_keys[0] : q.question_keys;
    return {
      id: q.id,
      tryout_id: q.tryout_id,
      position: q.position,
      subtest: q.subtest,
      topic: q.topic,
      body: q.body,
      options: q.options,
      image_url: q.image_url || '',
      option_images: Array.isArray(q.option_images) ? q.option_images : [],
      key: {
        correct_index: k?.correct_index ?? 0,
        option_scores: k?.option_scores ?? null,
        weight: Number(k?.weight ?? 5),
        explanation: k?.explanation ?? '',
      },
    };
  });
}

export async function adminSaveQuestion(tryoutId, question) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const existingList = store.questions.filter((q) => q.tryout_id === tryoutId);
    if (question.id) {
      const idx = store.questions.findIndex((q) => q.id === question.id);
      if (idx >= 0) {
        store.questions[idx] = { ...store.questions[idx], ...question };
        writeDemoStore(store);
        return store.questions[idx];
      }
    }
    const nextPos = existingList.length
      ? Math.max(...existingList.map((q) => q.position)) + 1
      : 1;
    const created = {
      id: uid('q'),
      tryout_id: tryoutId,
      position: question.position || nextPos,
      subtest: (question.subtest || 'UMUM').toUpperCase(),
      topic: question.topic || '',
      body: (question.body || '').trim(),
      options: question.options,
      image_url: String(question.image_url || '').trim(),
      option_images: Array.isArray(question.option_images) ? question.option_images : [],
      key: {
        correct_index: Number(question.key?.correct_index ?? 0),
        option_scores: question.key?.option_scores ?? null,
        weight: Number(question.key?.weight ?? 5),
        explanation: question.key?.explanation ?? '',
      },
    };
    store.questions.push(created);
    writeDemoStore(store);
    return created;
  }

  const imageUrl = String(question.image_url || '').trim();
  const optImages = Array.isArray(question.option_images)
    ? question.option_images.map((u) => String(u || '').trim())
    : [];
  const hasAnyImage = Boolean(imageUrl || optImages.some(Boolean));

  const baseFields = {
    subtest: (question.subtest || 'UMUM').toUpperCase(),
    topic: question.topic || '',
    body: (question.body || '').trim(),
    options: question.options,
  };
  const withImgFields = {
    ...baseFields,
    image_url: imageUrl,
    option_images: optImages,
  };

  let qRow;
  if (question.id) {
    let { data, error } = await supabase
      .from('questions')
      .update(withImgFields)
      .eq('id', question.id)
      .select('*')
      .single();
    if (error && /image_url|option_images|column/i.test(error.message)) {
      if (hasAnyImage) {
        throw new Error(
          'Kolom gambar soal belum aktif di Supabase. Jalankan file 008_question_images.sql di Supabase SQL Editor terlebih dahulu.'
        );
      }
      ({ data, error } = await supabase
        .from('questions')
        .update(baseFields)
        .eq('id', question.id)
        .select('*')
        .single());
    }
    if (error) throw new Error(error.message);
    qRow = data;
  } else {
    const { data: lastRows } = await supabase
      .from('questions')
      .select('position')
      .eq('tryout_id', tryoutId)
      .order('position', { ascending: false })
      .limit(1);
    const nextPos = (lastRows?.[0]?.position ?? 0) + 1;
    let { data, error } = await supabase
      .from('questions')
      .insert({
        tryout_id: tryoutId,
        position: nextPos,
        ...withImgFields,
      })
      .select('*')
      .single();
    if (error && /image_url|option_images|column/i.test(error.message)) {
      if (hasAnyImage) {
        throw new Error(
          'Kolom gambar soal belum aktif di Supabase. Jalankan file 008_question_images.sql di Supabase SQL Editor terlebih dahulu.'
        );
      }
      ({ data, error } = await supabase
        .from('questions')
        .insert({
          tryout_id: tryoutId,
          position: nextPos,
          ...baseFields,
        })
        .select('*')
        .single());
    }
    if (error) throw new Error(error.message);
    qRow = data;
  }

  const { error: keyErr } = await supabase.from('question_keys').upsert(
    {
      question_id: qRow.id,
      correct_index: Number(question.key?.correct_index ?? 0),
      option_scores: question.key?.option_scores ?? null,
      weight: Number(question.key?.weight ?? 5),
      explanation: question.key?.explanation ?? '',
    },
    { onConflict: 'question_id' }
  );
  if (keyErr) throw new Error(keyErr.message);
  return qRow;
}

export async function adminBulkInsertQuestions(tryoutId, questionsList) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const existing = store.questions.filter((q) => q.tryout_id === tryoutId);
    let startPos = existing.length ? Math.max(...existing.map((q) => q.position)) : 0;
    questionsList.forEach((q, idx) => {
      store.questions.push({
        id: uid('q'),
        tryout_id: tryoutId,
        position: startPos + idx + 1,
        subtest: (q.subtest || 'UMUM').toUpperCase(),
        topic: q.topic || '',
        body: q.body,
        options: q.options,
        image_url: String(q.image_url || '').trim(),
        option_images: Array.isArray(q.option_images) ? q.option_images : [],
        key: {
          correct_index: Number(q.correct_index ?? 0),
          option_scores: q.option_scores ?? null,
          weight: Number(q.weight ?? 5),
          explanation: q.explanation ?? '',
        },
      });
    });
    writeDemoStore(store);
    return questionsList.length;
  }

  const { data: lastRows } = await supabase
    .from('questions')
    .select('position')
    .eq('tryout_id', tryoutId)
    .order('position', { ascending: false })
    .limit(1);
  const startPos = lastRows?.[0]?.position ?? 0;

  const hasBatchImages = questionsList.some(
    (q) =>
      String(q.image_url || '').trim() ||
      (Array.isArray(q.option_images) && q.option_images.some((u) => String(u || '').trim()))
  );

  let { data: inserted, error } = await supabase
    .from('questions')
    .insert(
      questionsList.map((q, idx) => ({
        tryout_id: tryoutId,
        position: startPos + idx + 1,
        subtest: (q.subtest || 'UMUM').toUpperCase(),
        topic: q.topic || '',
        body: q.body,
        options: q.options,
        image_url: String(q.image_url || '').trim(),
        option_images: Array.isArray(q.option_images)
          ? q.option_images.map((u) => String(u || '').trim())
          : [],
      }))
    )
    .select('id, position');

  if (error && /image_url|option_images|column/i.test(error.message)) {
    if (hasBatchImages) {
      throw new Error(
        'Kolom gambar soal belum aktif di Supabase. Jalankan file 008_question_images.sql di Supabase SQL Editor terlebih dahulu.'
      );
    }
    ({ data: inserted, error } = await supabase
      .from('questions')
      .insert(
        questionsList.map((q, idx) => ({
          tryout_id: tryoutId,
          position: startPos + idx + 1,
          subtest: (q.subtest || 'UMUM').toUpperCase(),
          topic: q.topic || '',
          body: q.body,
          options: q.options,
        }))
      )
      .select('id, position'));
  }
  if (error) throw new Error(error.message);

  const keys = inserted.map((row) => {
    const src = questionsList[row.position - startPos - 1];
    return {
      question_id: row.id,
      correct_index: Number(src.correct_index ?? 0),
      option_scores: src.option_scores ?? null,
      weight: Number(src.weight ?? 5),
      explanation: src.explanation ?? '',
    };
  });

  const { error: keyErr } = await supabase.from('question_keys').insert(keys);
  if (keyErr) {
    await supabase.from('questions').delete().in('id', inserted.map((r) => r.id));
    throw new Error('Gagal menyimpan kunci jawaban: ' + keyErr.message);
  }
  return inserted.length;
}

export async function adminDeleteQuestion(questionId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    store.questions = store.questions.filter((q) => q.id !== questionId);
    writeDemoStore(store);
    return true;
  }
  const { error } = await supabase.from('questions').delete().eq('id', questionId);
  if (error) throw new Error(error.message);
  return true;
}

export async function adminClearQuestions(tryoutId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    store.questions = store.questions.filter((q) => q.tryout_id !== tryoutId);
    writeDemoStore(store);
    return true;
  }
  const { error } = await supabase.from('questions').delete().eq('tryout_id', tryoutId);
  if (error) throw new Error(error.message);
  return true;
}

export async function adminDeleteAttempt(attemptId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    store.attempts = store.attempts.filter((a) => a.id !== attemptId);
    writeDemoStore(store);
    return true;
  }
  const { error } = await supabase.from('attempts').delete().eq('id', attemptId);
  if (error) throw new Error(error.message);
  return true;
}

export async function adminFetchStudents(query = '') {
  const q = query.trim().toLowerCase();
  if (isDemoModeActive()) {
    const store = readDemoStore();
    return store.profiles
      .filter(
        (p) =>
          !q ||
          p.full_name.toLowerCase().includes(q) ||
          p.email.toLowerCase().includes(q)
      )
      .slice(0, 50)
      .map((p) => ({
        ...p,
        attempt_count: store.attempts.filter((a) => a.user_id === p.id && a.finished_at).length,
      }));
  }

  let builder = supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);
  if (q) {
    builder = builder.or(`full_name.ilike.%${q}%,email.ilike.%${q}%`);
  }
  const { data, error } = await builder;
  if (error) throw new Error(error.message);
  return data || [];
}

// ============================================================================
// LYNK.ID PAYMENT PRODUCTS & ORDERS API
// ============================================================================
export async function fetchPaymentProducts({ includeInactive = false } = {}) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const list = (store.paymentProducts || DEFAULT_PAYMENT_PRODUCTS)
      .filter((p) => Boolean(p.tryout_id))
      .map((p) => ({
        ...p,
        tryouts: store.tryouts.find((t) => t.id === p.tryout_id) || null,
      }))
      .filter((p) => Boolean(p.tryouts));

    return includeInactive
      ? list
      : list.filter(
          (p) =>
            p.is_active !== false &&
            p.tryouts.is_free === false &&
            p.tryouts.is_published === true
        );
  }

  const runProductQuery = (withBanner) => {
    const cols = withBanner
      ? '*, tryouts(id, title, subtitle, category, scoring_mode, difficulty, duration_minutes, is_free, is_published, banner_url)'
      : '*, tryouts(id, title, subtitle, category, scoring_mode, difficulty, duration_minutes, is_free, is_published)';
    let q = supabase
      .from('payment_products')
      .select(cols)
      .not('tryout_id', 'is', null)
      .order('sort_order', { ascending: true })
      .order('product_code', { ascending: true });
    if (!includeInactive) q = q.eq('is_active', true);
    return q;
  };

  let { data, error } = await runProductQuery(true);
  if (error && /banner_url/i.test(error.message)) {
    ({ data, error } = await runProductQuery(false));
  }
  if (error) {
    if (/payment_products|tryout_id|relationship|does not exist|schema cache/i.test(error.message)) {
      return [];
    }
    throw new Error(error.message);
  }

  const rows = (data || []).filter((p) => Boolean(p.tryout_id) && Boolean(p.tryouts));
  if (includeInactive) return rows;

  return rows.filter(
    (p) =>
      p.is_active !== false &&
      p.tryouts.is_free === false &&
      p.tryouts.is_published === true
  );
}

function buildFreeTryoutFeatures(tryout, questionCount = null) {
  const dur = Number(tryout.duration_minutes || 90);
  const diff = tryout.difficulty || 'Mudah–Sedang';
  const countPrefix = questionCount ? `${questionCount} butir soal · ` : '';

  if (tryout.scoring_mode === 'skd') {
    return [
      `${countPrefix}Durasi ${dur} menit · Level ${diff}`,
      'Penilaian presisi CAT BKN (TWK/TIU +5, TKP skala 1–5)',
      'Evaluasi Passing Grade & kartu skor instan',
      'Bonus akses PDF Materi Belajar lewat link referral',
    ];
  }
  return [
    `${countPrefix}Durasi ${dur} menit · Level ${diff}`,
    'Simulasi CAT otomatis dengan timer server anti-reset',
    'Pembahasan lengkap & papan peringkat peserta',
  ];
}

function mapFreeTryoutToPackage(tryout, questionCount = null) {
  return {
    id: `free-${tryout.id}`,
    tryout_id: tryout.id,
    product_code: 'GRATIS',
    display_name: tryout.title,
    subtitle: tryout.subtitle || '',
    category: tryout.category,
    duration_days: 0,
    price_idr: 0,
    strike_price_idr: null,
    is_free: true,
    is_featured: false,
    checkout_url: '',
    banner_url: tryout.banner_url || '',
    features: buildFreeTryoutFeatures(tryout, questionCount),
    sort_order: -100,
    created_at: tryout.created_at || null,
    tryouts: tryout,
  };
}

function mapComingSoonToLandingPackage(cs, index) {
  return {
    id: cs.id,
    tryout_id: cs.id,
    product_code: 'SEGERA',
    display_name: cs.title,
    subtitle: cs.subtitle,
    category: cs.category,
    duration_days: 0,
    price_idr: 0,
    strike_price_idr: null,
    is_free: false,
    is_coming_soon: true,
    is_featured: false,
    checkout_url: '',
    banner_url: cs.banner_url || '',
    features: cs.features || [],
    sort_order: 900 + index,
    created_at: null,
    tryouts: cs,
  };
}

export function compareLandingPackages(a, b) {
  const aSoon = Boolean(a?.is_coming_soon);
  const bSoon = Boolean(b?.is_coming_soon);
  if (aSoon !== bSoon) return aSoon ? 1 : -1;
  if (aSoon && bSoon) {
    return Number(a?.sort_order ?? 999) - Number(b?.sort_order ?? 999);
  }

  const aFree = Boolean(a?.is_free || Number(a?.price_idr || 0) <= 0);
  const bFree = Boolean(b?.is_free || Number(b?.price_idr || 0) <= 0);
  if (aFree !== bFree) return aFree ? -1 : 1;

  if (aFree && bFree) {
    const aTime = a?.created_at ? new Date(a.created_at).getTime() : 0;
    const bTime = b?.created_at ? new Date(b.created_at).getTime() : 0;
    if (aTime !== bTime) return bTime - aTime;
    return String(a?.display_name || '').localeCompare(String(b?.display_name || ''), 'id');
  }

  const priceDiff = Number(a?.price_idr || 0) - Number(b?.price_idr || 0);
  if (priceDiff !== 0) return priceDiff;

  const orderDiff = Number(a?.sort_order ?? 999) - Number(b?.sort_order ?? 999);
  if (orderDiff !== 0) return orderDiff;

  return String(a?.display_name || '').localeCompare(String(b?.display_name || ''), 'id');
}

export async function fetchPublicLandingPackages() {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const freePackages = (store.tryouts || [])
      .filter((t) => t.is_published && t.is_free)
      .map((t) => {
        const qCount = (store.questions || []).filter((q) => q.tryout_id === t.id).length || null;
        return mapFreeTryoutToPackage(t, qCount);
      });
    const paidPackages = await fetchPaymentProducts();
    const combined = [...freePackages, ...paidPackages];
    const activeCats = new Set(
      combined.map((p) => String(p.tryouts?.category || p.category || '').toLowerCase())
    );
    const comingSoonPackages = COMING_SOON_TRYOUTS.filter((cs) => !activeCats.has(cs.category)).map(
      mapComingSoonToLandingPackage
    );
    return [...combined, ...comingSoonPackages].sort(compareLandingPackages);
  }

  const fetchFreeTryouts = async () => {
    let res = await supabase
      .from('tryouts')
      .select('id, title, subtitle, category, scoring_mode, difficulty, duration_minutes, is_free, is_published, banner_url, created_at')
      .eq('is_published', true)
      .eq('is_free', true)
      .order('created_at', { ascending: false });
    if (res.error && /banner_url/i.test(res.error.message)) {
      res = await supabase
        .from('tryouts')
        .select('id, title, subtitle, category, scoring_mode, difficulty, duration_minutes, is_free, is_published, created_at')
        .eq('is_published', true)
        .eq('is_free', true)
        .order('created_at', { ascending: false });
    }
    return res;
  };

  const [paidResult, freeResult] = await Promise.allSettled([
    fetchPaymentProducts(),
    fetchFreeTryouts(),
  ]);

  const paidPackages =
    paidResult.status === 'fulfilled' && Array.isArray(paidResult.value) ? paidResult.value : [];

  const freeRows =
    freeResult.status === 'fulfilled' && !freeResult.value?.error && Array.isArray(freeResult.value?.data)
      ? freeResult.value.data
      : [];

  const paidTryoutIds = new Set(paidPackages.map((p) => p.tryout_id).filter(Boolean));
  const freePackages = freeRows
    .filter((t) => !paidTryoutIds.has(t.id))
    .map((t) => mapFreeTryoutToPackage(t, null));

  const combined = [...freePackages, ...paidPackages];
  const activeCats = new Set(
    combined.map((p) => String(p.tryouts?.category || p.category || '').toLowerCase())
  );
  const comingSoonPackages = COMING_SOON_TRYOUTS.filter((cs) => !activeCats.has(cs.category)).map(
    mapComingSoonToLandingPackage
  );

  return [...combined, ...comingSoonPackages].sort(compareLandingPackages);
}

export async function claimPendingOrders() {
  if (isDemoModeActive()) return 0;
  try {
    const { data, error } = await supabase.rpc('claim_my_pending_orders');
    if (error) return 0;
    return Number(data || 0);
  } catch {
    return 0;
  }
}

export async function adminSavePaymentProduct(payload) {
  const tryoutId = String(payload.tryout_id || '').trim();
  if (!tryoutId) {
    throw new Error('Pilih paket tryout berbayar dari Bank Tryout & Soal terlebih dahulu.');
  }

  const cleanCode = String(payload.product_code || '')
    .trim()
    .toUpperCase();
  const cleanName = String(payload.display_name || '').trim();

  if (!cleanCode || !cleanName) {
    throw new Error('Kode produk dan nama tampilan wajib diisi.');
  }

  const clean = {
    tryout_id: tryoutId,
    product_code: cleanCode,
    display_name: cleanName,
    subtitle: String(payload.subtitle || '').trim(),
    scope: `tryout:${tryoutId}`,
    duration_days: Math.max(Number(payload.duration_days) || 30, 1),
    price_idr: Math.max(Number(payload.price_idr) || 0, 0),
    strike_price_idr: payload.strike_price_idr ? Number(payload.strike_price_idr) : null,
    lynk_title_keyword:
      String(payload.lynk_title_keyword || '').trim().toUpperCase() || cleanCode,
    checkout_url: String(payload.checkout_url || '').trim(),
    features: Array.isArray(payload.features)
      ? payload.features.map((f) => String(f).trim()).filter(Boolean)
      : [],
    is_featured: Boolean(payload.is_featured),
    is_active: payload.is_active !== false,
    sort_order: Number(payload.sort_order) || 1,
  };

  if (isDemoModeActive()) {
    const store = readDemoStore();
    const targetTryout = store.tryouts.find((t) => t.id === tryoutId);
    if (!targetTryout) throw new Error('Paket tryout tidak ditemukan di Bank Tryout & Soal.');
    if (targetTryout.is_free) {
      throw new Error('Paket tryout tersebut berstatus Gratis. Ubah ke Berbayar lebih dulu.');
    }
    if (!store.paymentProducts) store.paymentProducts = [...DEFAULT_PAYMENT_PRODUCTS];
    const idx = store.paymentProducts.findIndex(
      (p) => p.id === payload.id || p.tryout_id === tryoutId || p.product_code === clean.product_code
    );
    if (idx >= 0) {
      store.paymentProducts[idx] = { ...store.paymentProducts[idx], ...clean };
      writeDemoStore(store);
      return store.paymentProducts[idx];
    }
    const created = { id: uid('prod'), ...clean };
    store.paymentProducts.push(created);
    writeDemoStore(store);
    return created;
  }

  // Kunci keamanan Co-Admin: verifikasi bahwa Co-Admin tidak mengubah checkout_url
  const { data: authRes } = await supabase.auth.getUser();
  const callerUid = authRes?.user?.id;
  if (callerUid) {
    const [profRes, existProdRes] = await Promise.all([
      supabase.from('profiles').select('role').eq('id', callerUid).maybeSingle(),
      supabase
        .from('payment_products')
        .select('checkout_url')
        .eq('tryout_id', tryoutId)
        .maybeSingle(),
    ]);
    const callerRole = profRes.data?.role;
    const prevUrl = String(existProdRes.data?.checkout_url || '').trim();
    if (callerRole !== 'admin') {
      if (payload.onlyUpdatingUrl || clean.checkout_url !== prevUrl) {
        throw new Error('Hanya Admin Utama yang dapat mengisi atau mengubah URL checkout produk.');
      }
      clean.checkout_url = prevUrl;
    }
  }

  const { data, error } = await supabase
    .from('payment_products')
    .upsert(
      {
        ...(payload.id && !String(payload.id).startsWith('prod-') ? { id: payload.id } : {}),
        ...clean,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'tryout_id' }
    )
    .select(
      '*, tryouts(id, title, subtitle, category, scoring_mode, difficulty, duration_minutes, is_free, is_published)'
    )
    .single();

  if (error) {
    if (/payment_products|tryout_id|scope_check|does not exist|schema cache/i.test(error.message)) {
      throw new Error(
        'Skema produk tryout belum diperbarui. Jalankan file 004_tryout_linked_payments.sql di Supabase SQL Editor terlebih dahulu.'
      );
    }
    throw new Error(error.message);
  }
  return data;
}

export async function adminDeletePaymentProduct(productId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    store.paymentProducts = (store.paymentProducts || []).filter((p) => p.id !== productId);
    writeDemoStore(store);
    return true;
  }
  const { error } = await supabase.from('payment_products').delete().eq('id', productId);
  if (error) throw new Error(error.message);
  return true;
}

export async function adminFetchPaymentOrders() {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    return store.paymentOrders || [];
  }
  const { data, error } = await supabase
    .from('payment_orders')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) {
    if (/payment_orders|does not exist|schema cache/i.test(error.message)) {
      return [];
    }
    throw new Error(error.message);
  }
  return data || [];
}

export async function adminReassignOrderEmail(orderId, newEmail) {
  const cleanEmail = String(newEmail || '').trim().toLowerCase();
  if (!cleanEmail) throw new Error('Masukkan alamat email yang valid.');

  if (isDemoModeActive()) {
    return { ok: true, status: 'activated' };
  }

  const { data, error } = await supabase.rpc('admin_reassign_order_email', {
    p_order_id: orderId,
    p_new_email: cleanEmail,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchWebhookHealth() {
  if (isDemoModeActive()) {
    return {
      ok: true,
      supabaseReady: true,
      serviceRoleValid: true,
      detectedKeyRole: 'service_role',
      signatureProtection: true,
    };
  }
  const resp = await fetch('/api/lynk-webhook', { method: 'GET' });
  if (!resp.ok) throw new Error('Gagal memeriksa endpoint /api/lynk-webhook');
  return resp.json();
}

export async function adminManualGrantTryout({ email, tryoutId, days = 30 }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) throw new Error('Masukkan alamat email peserta.');
  if (!tryoutId) throw new Error('Pilih paket tryout berbayar terlebih dahulu.');

  if (isDemoModeActive()) {
    const store = readDemoStore();
    const user = store.profiles.find((p) => p.email.toLowerCase() === cleanEmail);
    const tryout = store.tryouts.find((t) => t.id === tryoutId);
    if (!tryout) throw new Error('Paket tryout tidak ditemukan.');
    const scope = `tryout:${tryout.id}`;
    const nextExp = new Date(Date.now() + (Number(days) || 30) * 86400000).toISOString();
    if (user) {
      const existing = store.entitlements.find(
        (e) => e.user_id === user.id && e.scope === scope
      );
      if (existing) existing.expires_at = nextExp;
      else store.entitlements.push({ id: uid('ent'), user_id: user.id, scope, expires_at: nextExp });
      writeDemoStore(store);
      return { ok: true, status: 'activated', expiresAt: nextExp };
    }
    return { ok: true, status: 'pending_signup' };
  }

  const { data: sessionRes } = await supabase.auth.getSession();
  const token = sessionRes?.session?.access_token;
  if (!token) throw new Error('Sesi login admin tidak ditemukan. Silakan masuk ulang.');

  const resp = await fetch('/api/lynk-webhook', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: 'admin_manual_grant',
      email: cleanEmail,
      tryout_id: tryoutId,
      duration_days: Number(days) || 30,
    }),
  });

  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || `Gagal mengaktifkan paket (HTTP ${resp.status}).`);
  }
  return json;
}

// ============================================================================
// USER ROLE MANAGEMENT & MANUAL PASSWORD RESET (ZERO EMAIL QUOTA)
// ============================================================================
export async function adminSetUserRole(targetUserId, newRole) {
  const cleanRole = String(newRole || '').trim().toLowerCase();
  if (cleanRole !== 'student' && cleanRole !== 'coadmin') {
    throw new Error('Peran hanya dapat diubah menjadi Peserta (student) atau Co-Admin (coadmin).');
  }

  if (isDemoModeActive()) {
    const store = readDemoStore();
    const caller = store.profiles.find((p) => p.id === store.currentUserId);
    if (!caller || caller.role !== 'admin') {
      throw new Error('Co-Admin tidak memiliki izin untuk mengubah peran pengguna.');
    }
    if (targetUserId === caller.id) {
      throw new Error('Kamu tidak dapat mengubah peran akun Admin Utama milikmu sendiri.');
    }
    const idx = store.profiles.findIndex((p) => p.id === targetUserId);
    if (idx < 0) throw new Error('Peserta tidak ditemukan.');
    if (store.profiles[idx].role === 'admin') {
      throw new Error('Peran Admin Utama tidak dapat diubah.');
    }
    store.profiles[idx] = { ...store.profiles[idx], role: cleanRole };
    writeDemoStore(store);
    return store.profiles[idx];
  }

  const { data: sessionRes } = await supabase.auth.getSession();
  const token = sessionRes?.session?.access_token;
  if (!token) throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');

  const resp = await fetch('/api/admin-users', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: 'set_role',
      target_user_id: targetUserId,
      new_role: cleanRole,
    }),
  });

  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || `Gagal mengubah peran pengguna (HTTP ${resp.status}).`);
  }
  return json.profile;
}

export async function adminResetUserPassword(targetUserId, newPassword) {
  const cleanPass = String(newPassword || '');
  if (cleanPass.length < 6) {
    throw new Error('Kata sandi baru minimal harus 6 karakter.');
  }

  if (isDemoModeActive()) {
    return { ok: true };
  }

  const { data: sessionRes } = await supabase.auth.getSession();
  const token = sessionRes?.session?.access_token;
  if (!token) throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');

  const resp = await fetch('/api/admin-users', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: 'reset_password',
      target_user_id: targetUserId,
      new_password: cleanPass,
    }),
  });

  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || `Gagal mereset kata sandi (HTTP ${resp.status}).`);
  }
  return json;
}

// ============================================================================
// REFERRAL (OPSI A) & BONUS PDF MATERI API
// ============================================================================
export async function fetchReferralDashboard(userId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const prof = store.profiles.find((p) => p.id === userId);
    let code = prof?.referral_code;
    if (prof && !code) {
      code = `NXR-${String(prof.id).slice(-5).toUpperCase()}`;
      prof.referral_code = code;
      writeDemoStore(store);
    }
    const mine = (store.referrals || []).filter((r) => r.referrer_id === userId);
    const items = mine.map((r) => {
      const target = store.profiles.find((p) => p.id === r.referred_user_id);
      return {
        id: r.id,
        full_name: target?.full_name || 'Peserta Nexora',
        status: r.status,
        created_at: r.created_at,
        qualified_at: r.qualified_at,
      };
    });
    return {
      referral_code: code || 'NXR-DEMO1',
      qualified_count: items.filter((i) => i.status === 'qualified').length,
      registered_count: items.filter((i) => i.status === 'registered').length,
      items,
    };
  }

  const { data, error } = await supabase.rpc('get_my_referral_summary');
  if (error) {
    if (/get_my_referral_summary|does not exist|schema cache/i.test(error.message)) {
      return { referral_code: '', qualified_count: 0, registered_count: 0, items: [] };
    }
    throw new Error(error.message);
  }
  return (
    data || { referral_code: '', qualified_count: 0, registered_count: 0, items: [] }
  );
}

export async function fetchStudyMaterials(userId) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const prof = store.profiles.find((p) => p.id === userId);
    const isStaff = prof?.role === 'admin' || prof?.role === 'coadmin';
    const qualifiedCount = (store.referrals || []).filter(
      (r) => r.referrer_id === userId && r.status === 'qualified'
    ).length;
    const list = (store.studyMaterials || DEFAULT_STUDY_MATERIALS).filter(
      (m) => m.is_active !== false
    );
    return list.map((m) => {
      const unlocked = isStaff || m.required_referrals === 0 || qualifiedCount >= m.required_referrals;
      return {
        ...m,
        qualified_count: qualifiedCount,
        unlocked,
        file_url: unlocked ? m.file_url : null,
      };
    });
  }

  const { data, error } = await supabase.rpc('get_my_study_materials');
  if (error) {
    if (/get_my_study_materials|does not exist|schema cache/i.test(error.message)) {
      return [];
    }
    throw new Error(error.message);
  }
  return data || [];
}

export async function adminFetchStudyMaterials() {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    return [...(store.studyMaterials || DEFAULT_STUDY_MATERIALS)].sort(
      (a, b) => (a.sort_order || 1) - (b.sort_order || 1)
    );
  }
  const { data, error } = await supabase
    .from('study_materials')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) {
    if (/study_materials|does not exist|schema cache/i.test(error.message)) {
      return [];
    }
    throw new Error(error.message);
  }
  return data || [];
}

export async function adminSaveStudyMaterial(payload) {
  const clean = {
    title: String(payload.title || '').trim(),
    description: String(payload.description || '').trim(),
    category: payload.category || 'cpns',
    file_url: String(payload.file_url || '').trim(),
    required_referrals: Math.max(Number(payload.required_referrals) || 0, 0),
    is_active: payload.is_active !== false,
    sort_order: Math.max(Number(payload.sort_order) || 1, 1),
  };
  if (!clean.title) throw new Error('Judul materi PDF wajib diisi.');

  if (isDemoModeActive()) {
    const store = readDemoStore();
    if (!store.studyMaterials) store.studyMaterials = [...DEFAULT_STUDY_MATERIALS];
    if (payload.id) {
      const idx = store.studyMaterials.findIndex((m) => m.id === payload.id);
      if (idx >= 0) {
        store.studyMaterials[idx] = { ...store.studyMaterials[idx], ...clean };
        writeDemoStore(store);
        return store.studyMaterials[idx];
      }
    }
    const created = { id: uid('mat'), ...clean, created_at: new Date().toISOString() };
    store.studyMaterials.push(created);
    writeDemoStore(store);
    return created;
  }

  if (payload.id) {
    const { data, error } = await supabase
      .from('study_materials')
      .update(clean)
      .eq('id', payload.id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data;
  }

  const { data, error } = await supabase
    .from('study_materials')
    .insert(clean)
    .select('*')
    .single();
  if (error) {
    if (/study_materials|does not exist|schema cache/i.test(error.message)) {
      throw new Error(
        'Tabel study_materials belum aktif. Jalankan file 006_referral_materials.sql di Supabase SQL Editor terlebih dahulu.'
      );
    }
    throw new Error(error.message);
  }
  return data;
}

export async function adminDeleteStudyMaterial(id) {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    store.studyMaterials = (store.studyMaterials || []).filter((m) => m.id !== id);
    writeDemoStore(store);
    return true;
  }
  const { error } = await supabase.from('study_materials').delete().eq('id', id);
  if (error) throw new Error(error.message);
  return true;
}

export async function adminUploadStudyPdf(file) {
  if (!file) throw new Error('Pilih file PDF terlebih dahulu.');
  if (isDemoModeActive()) {
    throw new Error(
      'Upload file ke Storage hanya aktif saat terhubung Supabase. Di mode Sandbox lokal, tempel link URL PDF.'
    );
  }
  const safeName = String(file.name || 'materi.pdf')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .toLowerCase();
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
  const { error } = await supabase.storage
    .from('study-materials')
    .upload(path, file, { contentType: 'application/pdf', upsert: false });
  if (error) throw new Error(`Gagal mengunggah PDF: ${error.message}`);
  const { data } = supabase.storage.from('study-materials').getPublicUrl(path);
  return data?.publicUrl || '';
}

export async function adminFetchReferralLogs() {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    return (store.referrals || []).map((r) => {
      const rp = store.profiles.find((p) => p.id === r.referrer_id);
      const fp = store.profiles.find((p) => p.id === r.referred_user_id);
      return {
        id: r.id,
        referrer_name: rp?.full_name || '-',
        referrer_email: rp?.email || '-',
        referred_name: fp?.full_name || '-',
        referred_email: fp?.email || '-',
        referral_code_used: r.referral_code_used,
        status: r.status,
        created_at: r.created_at,
        qualified_at: r.qualified_at,
      };
    });
  }
  const { data, error } = await supabase.rpc('admin_list_referrals');
  if (error) {
    if (/admin_list_referrals|does not exist|schema cache/i.test(error.message)) {
      return [];
    }
    throw new Error(error.message);
  }
  return data || [];
}

export async function adminFetchAnalytics() {
  if (isDemoModeActive()) {
    const store = readDemoStore();
    const nowMs = Date.now();
    const profiles = [...(store.profiles || [])].sort(
      (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
    );
    const orders = [...(store.paymentOrders || [])].sort(
      (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
    );
    const referrals = await adminFetchReferralLogs();
    const attempts = (store.attempts || [])
      .filter((a) => a.finished_at)
      .sort((a, b) => new Date(b.finished_at || 0) - new Date(a.finished_at || 0));
    const entitlements = (store.entitlements || []).filter(
      (e) => new Date(e.expires_at).getTime() > nowMs
    );
    return { profiles, orders, referrals, attempts, entitlements };
  }

  const [profRes, ordRes, refRes, attRes, entRes] = await Promise.allSettled([
    supabase
      .from('profiles')
      .select('id, full_name, email, role, formation_type, target_exam, created_at')
      .order('created_at', { ascending: false })
      .limit(2000),
    supabase
      .from('payment_orders')
      .select(
        'id, ref_id, product_code, item_title, amount_paid, buyer_name, buyer_email, resolved_email, scope, duration_days, status, activated_user_id, created_at, activated_at'
      )
      .order('created_at', { ascending: false })
      .limit(1000),
    adminFetchReferralLogs(),
    supabase
      .from('attempts')
      .select('id, tryout_id, user_id, score, max_score, finished_at')
      .not('finished_at', 'is', null)
      .order('finished_at', { ascending: false })
      .limit(2000),
    supabase
      .from('user_entitlements')
      .select('id, user_id, scope, expires_at')
      .gt('expires_at', new Date().toISOString())
      .limit(2000),
  ]);

  if (profRes.status === 'fulfilled' && profRes.value.error) {
    throw new Error(profRes.value.error.message);
  }

  const profiles =
    profRes.status === 'fulfilled' && Array.isArray(profRes.value?.data)
      ? profRes.value.data
      : [];
  const orders =
    ordRes.status === 'fulfilled' && !ordRes.value?.error && Array.isArray(ordRes.value?.data)
      ? ordRes.value.data
      : [];
  const referrals =
    refRes.status === 'fulfilled' && Array.isArray(refRes.value) ? refRes.value : [];
  const attempts =
    attRes.status === 'fulfilled' && !attRes.value?.error && Array.isArray(attRes.value?.data)
      ? attRes.value.data
      : [];
  const entitlements =
    entRes.status === 'fulfilled' && !entRes.value?.error && Array.isArray(entRes.value?.data)
      ? entRes.value.data
      : [];

  return { profiles, orders, referrals, attempts, entitlements };
}
