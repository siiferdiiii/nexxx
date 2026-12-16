import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Flag,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Grid,
  RotateCcw,
  Send,
  Eraser,
  X,
  Gift,
  Share2,
  Maximize2,
  Minimize2,
  ZoomIn,
} from 'lucide-react';
import { ThemeToggleButton } from '../components/ThemeContext.jsx';
import BrandLogo from '../components/BrandLogo.jsx';
import ReferralRewardModal from '../components/ReferralRewardModal.jsx';
import { useFeedback } from '../components/FeedbackContext.jsx';
import {
  enterFullscreenSync,
  exitFullscreenSafe,
  isFullscreenActive,
  isFullscreenSupported,
} from '../lib/fullscreen.js';
import {
  loadExamSession,
  saveExamProgress,
  submitExamAttempt,
} from '../lib/api.js';
import { evaluateSkdAttempt } from '../lib/scoring.js';
import './CatExamRoom.css';

function formatClock(totalSeconds) {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function CatExamRoom({
  userId,
  studentName = 'Peserta Nexora',
  tryoutSummary,
  reviewAttempt = null,
  passingGrades,
  formationType = 'umum',
  referralSummary = null,
  studyMaterials = [],
  onRefreshMaterials,
  onExit,
}) {
  const { notify, confirm } = useFeedback();

  const [runKey, setRunKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState('');

  const [tryout, setTryout] = useState(tryoutSummary);
  const [questions, setQuestions] = useState([]);
  const [attempt, setAttempt] = useState(null);
  const [answers, setAnswers] = useState({});
  const [flagged, setFlagged] = useState([]);
  const [reviewMap, setReviewMap] = useState({});

  const [currentIdx, setCurrentIdx] = useState(0);
  const [subtestFilter, setSubtestFilter] = useState('SEMUA');
  const [fontScale, setFontScale] = useState('md'); // sm | md | lg
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [syncState, setSyncState] = useState('saved'); // saved | saving | offline
  const [submitting, setSubmitting] = useState(false);
  const [mobileOmrOpen, setMobileOmrOpen] = useState(false);

  // Review filter & Viral Reward popup state
  const [reviewFilter, setReviewFilter] = useState('semua'); // semua | evaluasi | kosong | benar
  const [showRewardModal, setShowRewardModal] = useState(false);
  const [zoomImg, setZoomImg] = useState(null); // { src, caption } | null
  const [prepStep, setPrepStep] = useState(0); // 3 -> 2 -> 1 -> 0 preparation countdown
  const [isFullscreen, setIsFullscreen] = useState(() => isFullscreenActive());
  const fsSupported = isFullscreenSupported();

  useEffect(() => {
    const syncFs = () => setIsFullscreen(isFullscreenActive());
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
      exitFullscreenSafe();
    };
  }, []);

  const handleToggleFullscreen = () => {
    if (isFullscreenActive()) {
      exitFullscreenSafe();
    } else {
      enterFullscreenSync();
    }
  };

  const handleExitExam = async () => {
    await exitFullscreenSafe();
    if (onExit) await onExit();
  };

  const offsetRef = useRef(0);
  const answersRef = useRef({});
  const flaggedRef = useRef([]);
  const currentPosRef = useRef(0);
  const autoSubmittedRef = useRef(false);
  const saveTimerRef = useRef(null);

  // Load exam or review session
  useEffect(() => {
    let cancelled = false;
    const isReview = Boolean(reviewAttempt && runKey === 0);

    async function boot() {
      setLoading(true);
      setFatalError('');
      autoSubmittedRef.current = false;

      try {
        const res = await loadExamSession({
          userId,
          tryoutId: tryoutSummary.id,
          reviewAttemptId: isReview ? reviewAttempt.id : null,
        });
        if (cancelled) return;

        offsetRef.current = res.serverOffsetMs || 0;
        const initAnswers = res.attempt?.answers || {};
        const initFlagged = Array.isArray(res.attempt?.flagged) ? res.attempt.flagged : [];
        const initPos =
          res.attempt?.current_pos >= 0 && res.attempt?.current_pos < res.questions.length
            ? res.attempt.current_pos
            : 0;

        answersRef.current = initAnswers;
        flaggedRef.current = initFlagged;
        currentPosRef.current = initPos;

        setTryout(res.tryout);
        setQuestions(res.questions);
        setAttempt(res.attempt);
        setAnswers(initAnswers);
        setFlagged(initFlagged);
        setReviewMap(res.reviewMap || {});
        setCurrentIdx(initPos);
        setSubtestFilter('SEMUA');
        setPrepStep(!isReview && !res.attempt?.finished_at && (res.questions?.length || 0) > 0 ? 3 : 0);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setFatalError(err.message || 'Gagal memuat ruang ujian.');
          setLoading(false);
        }
      }
    }

    boot();
    return () => {
      cancelled = true;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [userId, tryoutSummary.id, reviewAttempt, runKey]);

  const queuePersist = useCallback(
    (nextAnswers, nextFlagged, nextPos) => {
      if (!attempt || attempt.finished_at) return;
      setSyncState('saving');
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      const attemptId = attempt.id;

      saveTimerRef.current = setTimeout(async () => {
        try {
          await saveExamProgress({
            attemptId,
            answers: nextAnswers,
            flagged: nextFlagged,
            currentPos: nextPos,
          });
          setSyncState('saved');
        } catch {
          setSyncState('offline');
        }
      }, 220);
    },
    [attempt]
  );

  const finalizeAttempt = useCallback(
    async (isAuto = false) => {
      if (!attempt || attempt.finished_at || autoSubmittedRef.current) return;
      autoSubmittedRef.current = true;
      setSubmitting(true);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

      try {
        const res = await submitExamAttempt({
          attemptId: attempt.id,
          answers: answersRef.current,
          flagged: flaggedRef.current,
        });
        setAttempt(res.attempt);
        setReviewMap(res.reviewMap || {});
        if (isAuto) {
          notify.info('Waktu ujian telah berakhir. Jawaban kamu otomatis dikumpulkan.');
        } else {
          notify.success('Jawaban berhasil dikumpulkan!');
        }
        if (tryout?.is_free) {
          setShowRewardModal(true);
        }
        exitFullscreenSafe();
        if (onRefreshMaterials) {
          onRefreshMaterials().catch(() => {});
        }
      } catch (err) {
        autoSubmittedRef.current = false;
        notify.error(err.message || 'Gagal mengumpulkan jawaban. Coba sekali lagi.');
      } finally {
        setSubmitting(false);
      }
    },
    [attempt, notify, tryout?.is_free, onRefreshMaterials]
  );

  // Server-synced countdown timer
  useEffect(() => {
    if (!attempt || attempt.finished_at) return undefined;
    const endMs = new Date(attempt.ends_at).getTime();

    const tick = () => {
      const nowServer = Date.now() + offsetRef.current;
      const rem = Math.max(0, Math.ceil((endMs - nowServer) / 1000));
      setSecondsLeft(rem);
      if (rem <= 0 && !autoSubmittedRef.current) {
        finalizeAttempt(true);
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [attempt, finalizeAttempt]);

  // 3-2-1 preparation countdown when entering active exam
  useEffect(() => {
    if (prepStep <= 0) return undefined;
    const t = setTimeout(() => {
      setPrepStep((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(t);
  }, [prepStep]);

  const currentQuestion = questions[currentIdx];

  const selectOption = useCallback(
    (questionId, optIdx) => {
      if (!attempt || attempt.finished_at) return;
      const next = { ...answersRef.current, [questionId]: optIdx };
      answersRef.current = next;
      setAnswers(next);
      queuePersist(next, flaggedRef.current, currentPosRef.current);
    },
    [attempt, queuePersist]
  );

  const clearAnswer = useCallback(
    (questionId) => {
      if (!attempt || attempt.finished_at) return;
      if (answersRef.current[questionId] == null) return;
      const next = { ...answersRef.current };
      delete next[questionId];
      answersRef.current = next;
      setAnswers(next);
      queuePersist(next, flaggedRef.current, currentPosRef.current);
    },
    [attempt, queuePersist]
  );

  const toggleFlag = useCallback(
    (questionId) => {
      if (!attempt || attempt.finished_at) return;
      const exists = flaggedRef.current.includes(questionId);
      const next = exists
        ? flaggedRef.current.filter((id) => id !== questionId)
        : [...flaggedRef.current, questionId];
      flaggedRef.current = next;
      setFlagged(next);
      queuePersist(answersRef.current, next, currentPosRef.current);
    },
    [attempt, queuePersist]
  );

  const goToIndex = useCallback(
    (idx) => {
      if (idx < 0 || idx >= questions.length) return;
      currentPosRef.current = idx;
      setCurrentIdx(idx);
      setMobileOmrOpen(false);
      queuePersist(answersRef.current, flaggedRef.current, idx);
    },
    [questions.length, queuePersist]
  );

  // Keyboard shortcuts during active exam
  useEffect(() => {
    if (loading || prepStep > 0 || !attempt || attempt.finished_at || !currentQuestion) return undefined;

    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toUpperCase();
      const letters = ['A', 'B', 'C', 'D', 'E'];
      const letterIdx = letters.indexOf(key);
      const numIdx = ['1', '2', '3', '4', '5'].indexOf(key);
      const optIdx = letterIdx >= 0 ? letterIdx : numIdx;

      if (optIdx >= 0 && optIdx < (currentQuestion.options?.length || 0)) {
        e.preventDefault();
        selectOption(currentQuestion.id, optIdx);
      } else if (key === 'R') {
        e.preventDefault();
        toggleFlag(currentQuestion.id);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (currentIdx < questions.length - 1) goToIndex(currentIdx + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (currentIdx > 0) goToIndex(currentIdx - 1);
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        clearAnswer(currentQuestion.id);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    loading,
    prepStep,
    attempt,
    currentQuestion,
    currentIdx,
    questions.length,
    selectOption,
    toggleFlag,
    goToIndex,
    clearAnswer,
  ]);

  const subtestsList = useMemo(() => {
    const set = new Set(questions.map((q) => q.subtest || 'UMUM'));
    return ['SEMUA', ...set];
  }, [questions]);

  const answeredCount = useMemo(
    () => questions.filter((q) => answers[q.id] != null).length,
    [questions, answers]
  );
  const flaggedCount = flagged.length;
  const emptyCount = questions.length - answeredCount;

  const handleRequestSubmit = async () => {
    const lines = [
      `• Soal Terjawab: ${answeredCount} dari ${questions.length}`,
      flaggedCount > 0 ? `• Ditandai Ragu-ragu: ${flaggedCount} soal` : null,
      emptyCount > 0 ? `• Belum Dijawab: ${emptyCount} soal` : null,
    ]
      .filter(Boolean)
      .join('\n');

    const ok = await confirm({
      title: 'Kumpulkan Jawaban Sekarang?',
      description: `${lines}\n\nSetelah dikumpulkan, jawaban tidak dapat diubah lagi dan pembahasan akan langsung ditampilkan.`,
      confirmLabel: 'Ya, Kumpulkan Ujian',
      cancelLabel: 'Periksa Lagi',
    });

    if (ok) finalizeAttempt(false);
  };

  // ============================================================================
  // LOADING / ERROR / EMPTY STATES
  // ============================================================================
  if (loading) {
    return (
      <div className="cat-room" style={{ display: 'grid', placeItems: 'center', padding: '24px' }}>
        <div style={{ textAlign: 'center' }}>
          <span className="tag tag-cobalt mono">MENYIAPKAN RUANG CAT</span>
          <p style={{ marginTop: '10px', fontWeight: 700 }}>
            Menyinkronkan waktu server dan lembar soal...
          </p>
        </div>
      </div>
    );
  }

  if (fatalError) {
    return (
      <div className="cat-room" style={{ display: 'grid', placeItems: 'center', padding: '24px' }}>
        <div className="ws-panel" style={{ maxWidth: '460px', textAlign: 'center' }}>
          <AlertCircle size={32} style={{ color: 'var(--crimson)', marginBottom: '8px' }} />
          <h2 style={{ fontSize: '20px', fontWeight: 800 }}>Gagal Membuka Sesi Ujian</h2>
          <p style={{ marginTop: '8px', color: 'var(--ink-secondary)' }}>{fatalError}</p>
          <button type="button" className="btn btn-primary" style={{ marginTop: '18px' }} onClick={handleExitExam}>
            Kembali ke Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (questions.length === 0) {
    return (
      <div className="cat-room" style={{ display: 'grid', placeItems: 'center', padding: '24px' }}>
        <div className="ws-panel" style={{ maxWidth: '440px', textAlign: 'center' }}>
          <h2 style={{ fontSize: '20px', fontWeight: 800 }}>Paket Belum Memiliki Soal</h2>
          <p style={{ marginTop: '8px', color: 'var(--ink-secondary)' }}>
            Admin belum menambahkan butir soal ke dalam paket simulasi ini.
          </p>
          <button type="button" className="btn btn-primary" style={{ marginTop: '18px' }} onClick={handleExitExam}>
            Kembali ke Dashboard
          </button>
        </div>
      </div>
    );
  }

  const renderZoomModal = () => (
    <AnimatePresence>
      {zoomImg && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setZoomImg(null)}
          style={{ zIndex: 1300 }}
        >
          <motion.div
            className="cat-zoom-dialog"
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.94, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cat-zoom-head">
              <strong style={{ fontSize: '14px' }}>{zoomImg.caption || 'Pratinjau Gambar'}</strong>
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => setZoomImg(null)}
                aria-label="Tutup perbesaran gambar"
              >
                <X size={16} /> Tutup
              </button>
            </div>
            <div className="cat-zoom-canvas">
              <img src={zoomImg.src} alt={zoomImg.caption || 'Gambar soal diperbesar'} />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  // ============================================================================
  // POST-EXAM RESULT & DIAGNOSTIC PEMBAHASAN VIEW
  // ============================================================================
  if (attempt?.finished_at) {
    const isSkd = tryout.scoring_mode === 'skd' && attempt.section_scores;
    const rule = passingGrades?.[formationType] || passingGrades?.umum;
    const skdVerdict = isSkd ? evaluateSkdAttempt(attempt.section_scores, rule) : null;

    const evaluatedQuestions = questions.map((q, index) => {
      const picked = answers[q.id];
      const rv = reviewMap[q.id] || {};
      const isTkp =
        tryout.scoring_mode === 'skd' &&
        q.subtest === 'TKP' &&
        Array.isArray(rv.option_scores);
      const earnedPts =
        picked == null
          ? 0
          : isTkp
          ? Number(rv.option_scores[picked] ?? 0)
          : picked === rv.correct_index
          ? Number(rv.weight ?? 5)
          : 0;
      const isOptimal = isTkp ? earnedPts >= 5 : picked != null && picked === rv.correct_index;
      const isEmpty = picked == null;
      return { q, index, picked, rv, isTkp, earnedPts, isOptimal, isEmpty };
    });

    const filteredReview = evaluatedQuestions.filter((item) => {
      if (reviewFilter === 'evaluasi') return !item.isOptimal;
      if (reviewFilter === 'kosong') return item.isEmpty;
      if (reviewFilter === 'benar') return item.isOptimal;
      return true;
    });

    return (
      <div className="cat-room">
        <header className="cat-topbar">
          <div className="cat-topbar-left">
            <span className="cat-hide-mobile">
              <BrandLogo size={30} showText={false} />
            </span>
            <button type="button" className="btn btn-subtle btn-sm" onClick={handleExitExam}>
              <ArrowLeft size={15} />
              <span>
                Kembali<span className="cat-hide-mobile"> ke Ruang Kerja</span>
              </span>
            </button>
            <strong className="cat-topbar-title">Evaluasi · {tryout.title}</strong>
          </div>
          <div className="cat-topbar-right">
            <ThemeToggleButton compact />
            <button
              type="button"
              className="btn btn-accent btn-sm"
              onClick={() => setShowRewardModal(true)}
            >
              <Share2 size={14} />
              <span>
                <span className="cat-hide-mobile">Bagikan </span>Kartu Skor
              </span>
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setRunKey((k) => k + 1)}
            >
              <RotateCcw size={14} />
              <span>
                Ulangi<span className="cat-hide-mobile"> Tryout</span>
              </span>
            </button>
          </div>
        </header>

        <main className="cat-result-wrap">
          {/* Score Hero */}
          <motion.section
            className="cat-score-hero"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
          >
            <div className="cat-score-badge">
              <span className="mono" style={{ fontSize: '11.5px', opacity: 0.75, display: 'block' }}>
                SKOR AKHIR
              </span>
              <strong className="mono" style={{ fontSize: '48px', lineHeight: 1.05, display: 'block', margin: '6px 0' }}>
                {attempt.score}
              </strong>
              <span className="mono" style={{ fontSize: '12.5px', opacity: 0.8 }}>
                dari {attempt.max_score || (isSkd ? skdVerdict?.max : 100)} poin
              </span>
            </div>

            <div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                {skdVerdict ? (
                  <span className={`tag ${skdVerdict.pass ? 'tag-emerald' : 'tag-crimson'}`}>
                    {skdVerdict.pass ? 'MEMENUHI PASSING GRADE' : 'BELUM MEMENUHI PASSING GRADE'}
                  </span>
                ) : (
                  <span className="tag tag-cobalt">EVALUASI SELESAI</span>
                )}
                <span className="tag tag-neutral mono">
                  Optimal: {evaluatedQuestions.filter((x) => x.isOptimal).length}/{questions.length} Soal
                </span>
                {attempt.duration_seconds && (
                  <span className="tag tag-neutral mono">
                    Waktu: {Math.floor(attempt.duration_seconds / 60)}m {attempt.duration_seconds % 60}d
                  </span>
                )}
              </div>

              <h1 style={{ fontSize: 'clamp(22px, 2.6vw, 28px)', fontWeight: 800, letterSpacing: '-0.02em' }}>
                {tryout.title}
              </h1>

              {skdVerdict ? (
                <div style={{ marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <p style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                    Acuan: <strong>{skdVerdict.ruleLabel}</strong>
                    {skdVerdict.isProportional
                      ? ' (ambang batas proporsional paket diagnostik mini-SKD).'
                      : ' (ambang batas resmi SKD BKN).'}
                  </p>
                  {skdVerdict.checks
                    .filter((c) => c.id !== 'TOTAL')
                    .map((chk) => (
                      <div key={chk.id}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 700 }}>
                          <span>
                            {chk.label}{' '}
                            <span style={{ fontWeight: 400, color: 'var(--ink-muted)' }}>({chk.full})</span>
                          </span>
                          <span
                            className="mono"
                            style={{ color: chk.ok ? 'var(--emerald)' : 'var(--crimson)' }}
                          >
                            {chk.score}/{chk.max}
                            {chk.min != null ? ` · Min ${chk.min} ${chk.ok ? '✓' : '✗'}` : ''}
                          </span>
                        </div>
                        <div
                          style={{
                            position: 'relative',
                            height: '9px',
                            background: 'var(--bg-subtle)',
                            borderRadius: '99px',
                            marginTop: '4px',
                          }}
                        >
                          <div
                            style={{
                              height: '100%',
                              width: `${Math.min(100, chk.max ? (chk.score / chk.max) * 100 : 0)}%`,
                              borderRadius: '99px',
                              background: chk.ok ? 'var(--emerald)' : 'var(--crimson)',
                            }}
                          />
                          {chk.min != null && chk.max > 0 && (
                            <div
                              title={`Ambang minimal ${chk.min}`}
                              style={{
                                position: 'absolute',
                                top: '-3px',
                                bottom: '-3px',
                                left: `${Math.min(100, (chk.min / chk.max) * 100)}%`,
                                width: '2.5px',
                                background: 'var(--ink-primary)',
                              }}
                            />
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              ) : (
                <p style={{ marginTop: '8px', color: 'var(--ink-secondary)' }}>
                  Kamu menjawab tepat {attempt.correct_count} dari {questions.length} butir soal.
                  Gunakan filter di bawah untuk langsung meninjau soal yang masih keliru.
                </p>
              )}

              {/* Banner Aksi Klaim Bonus PDF & Share Hasil */}
              <div
                style={{
                  marginTop: '16px',
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--line)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                  <strong style={{ color: 'var(--ink-primary)', display: 'block' }}>
                    Ingin membuka Bonus PDF Rangkuman Materi?
                  </strong>
                  <span>Bagikan kartu hasilmu ke teman — otomatis membuka PDF saat 1 teman selesai Tryout Gratis!</span>
                </div>
                <button
                  type="button"
                  className="btn btn-accent btn-sm"
                  onClick={() => setShowRewardModal(true)}
                >
                  <Gift size={14} /> Ambil Hadiah PDF
                </button>
              </div>
            </div>
          </motion.section>

          {/* Filter Pembahasan */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: '19px', fontWeight: 800 }}>
              Bedah Kunci & Pembahasan ({filteredReview.length})
            </h2>
            <div className="cat-review-filters">
              {[
                { id: 'semua', label: `Semua (${evaluatedQuestions.length})` },
                {
                  id: 'evaluasi',
                  label: `Perlu Evaluasi (${evaluatedQuestions.filter((x) => !x.isOptimal).length})`,
                },
                {
                  id: 'kosong',
                  label: `Kosong (${evaluatedQuestions.filter((x) => x.isEmpty).length})`,
                },
                {
                  id: 'benar',
                  label: `Optimal (${evaluatedQuestions.filter((x) => x.isOptimal).length})`,
                },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setReviewFilter(f.id)}
                  className={`btn btn-sm ${reviewFilter === f.id ? 'btn-primary' : 'btn-subtle'}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Review Cards */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {filteredReview.map(({ q, index, picked, rv, isTkp, earnedPts, isOptimal, isEmpty }) => (
              <article key={q.id} className="cat-review-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <span className="tag tag-neutral mono">NO. {String(index + 1).padStart(2, '0')}</span>
                    <span className="tag tag-cobalt mono">{q.subtest || 'UMUM'}</span>
                    {q.topic && <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>{q.topic}</span>}
                  </div>
                  {isOptimal ? (
                    <span className="tag tag-emerald">
                      <CheckCircle2 size={13} /> {isTkp ? 'Skor Maksimal (+5)' : `Benar (+${earnedPts})`}
                    </span>
                  ) : isEmpty ? (
                    <span className="tag tag-amber">Tidak Dijawab (0)</span>
                  ) : (
                    <span className="tag tag-crimson">
                      <XCircle size={13} /> {isTkp ? `Poin ${earnedPts}/5` : 'Belum Tepat (0)'}
                    </span>
                  )}
                </div>

                {q.body && (
                  <p style={{ fontSize: '15.5px', fontWeight: 600, lineHeight: 1.6 }}>{q.body}</p>
                )}

                {q.image_url && (
                  <div
                    className="cat-q-figure is-review"
                    role="button"
                    tabIndex={0}
                    onClick={() =>
                      setZoomImg({ src: q.image_url, caption: `Gambar Soal Nomor ${idx + 1}` })
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setZoomImg({ src: q.image_url, caption: `Gambar Soal Nomor ${idx + 1}` });
                      }
                    }}
                  >
                    <img src={q.image_url} alt={`Gambar soal nomor ${idx + 1}`} loading="lazy" />
                    <span className="cat-zoom-pill">
                      <ZoomIn size={13} /> Perbesar
                    </span>
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {(q.options || []).map((opt, optIdx) => {
                    const isBest = optIdx === rv.correct_index;
                    const isUser = picked === optIdx;
                    const optImg = q.option_images?.[optIdx] || '';
                    let cls = 'cat-review-opt';
                    if (isBest) cls += ' is-best';
                    else if (isUser && !isBest) cls += ' is-user-wrong';

                    return (
                      <div key={optIdx} className={cls}>
                        <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', flex: 1, minWidth: 0 }}>
                          <strong className="mono">{String.fromCharCode(65 + optIdx)}.</strong>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {optImg && (
                              <div
                                className="cat-review-opt-img"
                                role="button"
                                tabIndex={0}
                                onClick={() =>
                                  setZoomImg({
                                    src: optImg,
                                    caption: `Soal ${idx + 1} · Opsi ${String.fromCharCode(65 + optIdx)}`,
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setZoomImg({
                                      src: optImg,
                                      caption: `Soal ${idx + 1} · Opsi ${String.fromCharCode(65 + optIdx)}`,
                                    });
                                  }
                                }}
                              >
                                <img
                                  src={optImg}
                                  alt={`Opsi ${String.fromCharCode(65 + optIdx)}`}
                                  loading="lazy"
                                />
                              </div>
                            )}
                            {opt && <span>{opt}</span>}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0 }}>
                          {isTkp && Array.isArray(rv.option_scores) && (
                            <span className="tag tag-neutral mono">
                              Bobot {rv.option_scores[optIdx] ?? 0}
                            </span>
                          )}
                          {isUser && <span className="tag tag-cobalt">Pilihanmu</span>}
                          {isBest && !isTkp && <span className="tag tag-emerald">Kunci</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {rv.explanation && (
                  <div
                    style={{
                      padding: '13px 16px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-subtle)',
                      borderLeft: '3.5px solid var(--cobalt)',
                      fontSize: '14px',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    <strong style={{ color: 'var(--ink-primary)', display: 'block', marginBottom: '3px' }}>
                      Pembahasan:
                    </strong>
                    {rv.explanation}
                  </div>
                )}
              </article>
            ))}
          </div>
        </main>

        <ReferralRewardModal
          open={showRewardModal}
          onClose={() => setShowRewardModal(false)}
          studentName={studentName}
          tryout={tryout}
          attempt={attempt}
          skdVerdict={skdVerdict}
          referralSummary={referralSummary}
          studyMaterials={studyMaterials}
        />
        {renderZoomModal()}
      </div>
    );
  }

  // ============================================================================
  // ACTIVE CAT EXAM VIEW
  // ============================================================================
  const pickedOption = answers[currentQuestion.id];
  const isCurrentFlagged = flagged.includes(currentQuestion.id);
  const progressPct = questions.length ? Math.round((answeredCount / questions.length) * 100) : 0;

  const visibleGridQuestions = questions
    .map((q, idx) => ({ q, idx }))
    .filter(({ q }) => subtestFilter === 'SEMUA' || (q.subtest || 'UMUM') === subtestFilter);

  const renderOmrGrid = () => (
    <>
      {subtestsList.length > 2 && (
        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
          {subtestsList.map((sub) => (
            <button
              key={sub}
              type="button"
              onClick={() => setSubtestFilter(sub)}
              className={`btn btn-sm ${subtestFilter === sub ? 'btn-primary' : 'btn-subtle'}`}
              style={{ minHeight: '30px', padding: '3px 9px', fontSize: '11.5px' }}
            >
              {sub}
            </button>
          ))}
        </div>
      )}

      <div className="cat-omr-legend">
        <div className="cat-legend-chip">
          <span style={{ color: 'var(--cobalt)' }}>Terjawab</span>
          <strong className="mono">{answeredCount}</strong>
        </div>
        <div className="cat-legend-chip">
          <span style={{ color: 'var(--amber)' }}>Ragu-ragu</span>
          <strong className="mono">{flaggedCount}</strong>
        </div>
        <div className="cat-legend-chip">
          <span style={{ color: 'var(--ink-muted)' }}>Kosong</span>
          <strong className="mono">{emptyCount}</strong>
        </div>
      </div>

      <div className="cat-omr-grid" role="navigation" aria-label="Daftar nomor soal">
        {visibleGridQuestions.map(({ q, idx }) => {
          const isAns = answers[q.id] != null;
          const isFlg = flagged.includes(q.id);
          const isCur = idx === currentIdx;
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => goToIndex(idx)}
              aria-label={`Soal nomor ${idx + 1}${isFlg ? ', ditandai ragu-ragu' : isAns ? ', sudah dijawab' : ''}`}
              className={`cat-num-btn ${isFlg ? 'is-flagged' : isAns ? 'is-answered' : ''} ${
                isCur ? 'is-current' : ''
              }`}
            >
              {idx + 1}
            </button>
          );
        })}
      </div>
    </>
  );

  if (prepStep > 0) {
    return (
      <div className="cat-room cat-prep-screen" role="status" aria-live="polite">
        <motion.div
          className="cat-prep-card"
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.2 }}
        >
          <span className="tag tag-cobalt mono">PERSIAPAN UJIAN CAT</span>
          <h2 className="cat-prep-title">{tryout.title}</h2>
          <p className="cat-prep-meta mono">
            {questions.length} Soal · {tryout.duration_minutes || 90} Menit
          </p>

          <div className="cat-prep-ring">
            <AnimatePresence mode="wait">
              <motion.span
                key={prepStep}
                className="cat-prep-digit mono"
                initial={{ opacity: 0, scale: 1.4 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.7 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                {prepStep}
              </motion.span>
            </AnimatePresence>
          </div>

          <p className="cat-prep-hint">
            Tarik napas sejenak, lembar soal akan dibuka dalam {prepStep} detik...
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="cat-room">
      {/* Sticky Topbar */}
      <header className="cat-topbar">
        <div className="cat-topbar-left">
          <span className="cat-hide-mobile">
            <BrandLogo size={30} showText={false} />
          </span>
          <button
            type="button"
            className="btn btn-subtle btn-sm"
            onClick={handleExitExam}
            title="Keluar sementara (waktu tetap berjalan & jawaban tersimpan)"
          >
            <ArrowLeft size={15} />
            <span>
              <span className="cat-hide-mobile">Simpan & </span>Keluar
            </span>
          </button>
          <div className="cat-topbar-title-wrap">
            <strong className="cat-topbar-title">{tryout.title}</strong>
            <span className="cat-hide-mobile" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
              {syncState === 'saving'
                ? 'Menyimpan jawaban...'
                : syncState === 'offline'
                ? 'Gangguan jaringan — periksa koneksi'
                : 'Progres tersimpan otomatis'}
            </span>
          </div>
        </div>

        <div className="cat-topbar-right">
          {/* Font Scale Switcher (Desktop) */}
          <div
            className="cat-hide-mobile"
            role="group"
            aria-label="Ukuran teks soal"
            style={{
              display: 'inline-flex',
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius-xs)',
              overflow: 'hidden',
            }}
          >
            {[
              { id: 'sm', label: 'A-' },
              { id: 'md', label: 'A' },
              { id: 'lg', label: 'A+' },
            ].map((fs) => (
              <button
                key={fs.id}
                type="button"
                onClick={() => setFontScale(fs.id)}
                aria-pressed={fontScale === fs.id}
                style={{
                  border: 0,
                  padding: '6px 9px',
                  fontSize: '12px',
                  fontWeight: 700,
                  background: fontScale === fs.id ? 'var(--ink-primary)' : 'var(--bg-surface)',
                  color: fontScale === fs.id ? 'var(--ink-invert)' : 'var(--ink-secondary)',
                }}
              >
                {fs.label}
              </button>
            ))}
          </div>

          <span className="cat-hide-mobile">
            <ThemeToggleButton compact />
          </span>

          <div
            className={`cat-timer-pill ${secondsLeft <= 120 ? 'is-urgent' : ''}`}
            role="timer"
            aria-label="Sisa waktu ujian"
          >
            <Clock size={15} />
            <span>{formatClock(secondsLeft)}</span>
          </div>

          {fsSupported && (
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={handleToggleFullscreen}
              aria-label={isFullscreen ? 'Keluar layar penuh' : 'Masuk layar penuh'}
              title={isFullscreen ? 'Keluar Layar Penuh' : 'Mode Layar Penuh'}
              style={{ padding: '7px 8px', minHeight: '34px' }}
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          )}
        </div>
      </header>

      {/* Progress Bar */}
      <div className="cat-progress-strip" aria-hidden="true">
        <div className="cat-progress-fill" style={{ width: `${progressPct}%` }} />
      </div>

      {/* Slim Mobile Utility Bar (scrolls away cleanly so sticky topbar stays ultra-compact) */}
      <div className="cat-mobile-tools">
        {fsSupported && !isFullscreen ? (
          <button
            type="button"
            className="tag tag-cobalt mono"
            onClick={handleToggleFullscreen}
            style={{ border: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
          >
            <Maximize2 size={11} /> Layar Penuh
          </button>
        ) : (
          <span style={{ color: 'var(--ink-secondary)', fontWeight: 600 }}>
            {syncState === 'saving' ? 'Menyimpan...' : 'Tersimpan'}
          </span>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div
            role="group"
            aria-label="Ukuran teks soal mobile"
            style={{
              display: 'inline-flex',
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius-xs)',
              overflow: 'hidden',
            }}
          >
            {[
              { id: 'sm', label: 'A-' },
              { id: 'md', label: 'A' },
              { id: 'lg', label: 'A+' },
            ].map((fs) => (
              <button
                key={fs.id}
                type="button"
                onClick={() => setFontScale(fs.id)}
                style={{
                  border: 0,
                  padding: '4px 8px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  background: fontScale === fs.id ? 'var(--ink-primary)' : 'var(--bg-surface)',
                  color: fontScale === fs.id ? 'var(--ink-invert)' : 'var(--ink-secondary)',
                }}
              >
                {fs.label}
              </button>
            ))}
          </div>
          <ThemeToggleButton compact />
        </div>
      </div>

      {/* Main CAT Split Layout */}
      <div className="cat-layout">
        <section className="cat-stage" aria-label="Lembar soal">
          <div className="cat-q-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span className="tag tag-neutral mono">
                SOAL {String(currentIdx + 1).padStart(2, '0')} / {String(questions.length).padStart(2, '0')}
              </span>
              <span className="tag tag-cobalt mono">{currentQuestion.subtest || 'UMUM'}</span>
              {currentQuestion.topic && (
                <span style={{ fontSize: '13px', color: 'var(--ink-muted)', fontWeight: 600 }}>
                  {currentQuestion.topic}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              {pickedOption != null && (
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  onClick={() => clearAnswer(currentQuestion.id)}
                >
                  <Eraser size={14} /> Batal Jawab
                </button>
              )}
              <button
                type="button"
                onClick={() => toggleFlag(currentQuestion.id)}
                aria-pressed={isCurrentFlagged}
                className="btn btn-sm cat-hide-mobile"
                style={{
                  background: isCurrentFlagged ? 'var(--amber)' : 'var(--amber-soft)',
                  color: isCurrentFlagged ? '#ffffff' : 'var(--amber)',
                  borderColor: 'var(--amber)',
                }}
              >
                <Flag size={14} />
                {isCurrentFlagged ? 'Ditandai Ragu-ragu' : 'Ragu-ragu'}
              </button>
            </div>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={currentQuestion.id}
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.15 }}
            >
              {currentQuestion.body && (
                <p className={`cat-q-body size-${fontScale}`}>{currentQuestion.body}</p>
              )}

              {currentQuestion.image_url && (
                <div
                  className="cat-q-figure"
                  role="button"
                  tabIndex={0}
                  aria-label="Perbesar gambar soal"
                  onClick={() =>
                    setZoomImg({
                      src: currentQuestion.image_url,
                      caption: `Gambar Soal Nomor ${currentIdx + 1}`,
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setZoomImg({
                        src: currentQuestion.image_url,
                        caption: `Gambar Soal Nomor ${currentIdx + 1}`,
                      });
                    }
                  }}
                >
                  <img
                    src={currentQuestion.image_url}
                    alt={`Gambar soal nomor ${currentIdx + 1}`}
                  />
                  <span className="cat-zoom-pill">
                    <ZoomIn size={13} /> Perbesar
                  </span>
                </div>
              )}

              {(() => {
                const optImgs = Array.isArray(currentQuestion.option_images)
                  ? currentQuestion.option_images
                  : [];
                const hasOptImages = optImgs.some(Boolean);
                const isFiguralGrid =
                  hasOptImages &&
                  (currentQuestion.options || []).every(
                    (t) => String(t || '').trim().length <= 32
                  );

                return (
                  <div
                    className={`cat-options ${isFiguralGrid ? 'is-figural-grid' : ''}`}
                    role="radiogroup"
                    aria-label={`Pilihan jawaban soal ${currentIdx + 1}`}
                  >
                    {(currentQuestion.options || []).map((optText, optIdx) => {
                      const isPicked = pickedOption === optIdx;
                      const optImg = optImgs[optIdx] || '';
                      const letter = String.fromCharCode(65 + optIdx);

                      if (isFiguralGrid) {
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            role="radio"
                            aria-checked={isPicked}
                            className={`cat-opt-btn is-figural-card ${isPicked ? 'is-selected' : ''}`}
                            onClick={() => selectOption(currentQuestion.id, optIdx)}
                          >
                            <div className="cat-figural-top">
                              <span className="cat-opt-key">{letter}</span>
                              {optImg && (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  className="cat-opt-zoom-btn"
                                  title={`Perbesar gambar opsi ${letter}`}
                                  aria-label={`Perbesar gambar opsi ${letter}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setZoomImg({
                                      src: optImg,
                                      caption: `Soal ${currentIdx + 1} · Pilihan ${letter}`,
                                    });
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setZoomImg({
                                        src: optImg,
                                        caption: `Soal ${currentIdx + 1} · Pilihan ${letter}`,
                                      });
                                    }
                                  }}
                                >
                                  <ZoomIn size={13} />
                                </span>
                              )}
                            </div>

                            {optImg && (
                              <div className="cat-figural-img-pad">
                                <img src={optImg} alt={`Pilihan ${letter}`} />
                              </div>
                            )}

                            {optText && (
                              <span
                                style={{
                                  fontSize: fontScale === 'lg' ? '15.5px' : '14px',
                                  fontWeight: 600,
                                  textAlign: 'center',
                                  width: '100%',
                                }}
                              >
                                {optText}
                              </span>
                            )}
                          </button>
                        );
                      }

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          role="radio"
                          aria-checked={isPicked}
                          className={`cat-opt-btn ${isPicked ? 'is-selected' : ''}`}
                          onClick={() => selectOption(currentQuestion.id, optIdx)}
                        >
                          <span className="cat-opt-key">{letter}</span>
                          <span
                            style={{
                              flex: 1,
                              paddingTop: '3px',
                              fontSize: fontScale === 'lg' ? '17px' : '15px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '8px',
                            }}
                          >
                            {optImg && (
                              <span className="cat-inline-opt-img">
                                <img src={optImg} alt={`Pilihan ${letter}`} />
                              </span>
                            )}
                            {optText && <span>{optText}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </motion.div>
          </AnimatePresence>

          <div className="cat-stage-actions">
            <button
              type="button"
              className="btn btn-subtle"
              disabled={currentIdx === 0}
              onClick={() => goToIndex(currentIdx - 1)}
            >
              <ArrowLeft size={16} /> Sebelumnya
            </button>

            {currentIdx < questions.length - 1 ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => goToIndex(currentIdx + 1)}
              >
                Soal Berikutnya <ArrowRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-accent"
                disabled={submitting}
                onClick={handleRequestSubmit}
              >
                <Send size={15} /> {submitting ? 'Mengumpulkan...' : 'Kumpulkan Jawaban'}
              </button>
            )}
          </div>

          <div className="cat-kbd-hint" aria-hidden="true">
            <span>Pintasan: <strong className="mono">A–E</strong> pilih jawaban</span>
            <span><strong className="mono">R</strong> tandai ragu-ragu</span>
            <span><strong className="mono">← / →</strong> pindah nomor soal</span>
          </div>
        </section>

        {/* Desktop OMR Panel */}
        <aside className="cat-omr-panel desktop-only" aria-label="Panel navigasi nomor soal">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: '15px' }}>Navigasi Lembar CAT</strong>
            <span className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
              {progressPct}%
            </span>
          </div>

          {renderOmrGrid()}

          <button
            type="button"
            className="btn btn-accent"
            disabled={submitting}
            onClick={handleRequestSubmit}
            style={{ width: '100%', marginTop: '4px' }}
          >
            <Send size={15} /> {submitting ? 'Memproses...' : 'Kumpulkan Ujian'}
          </button>
        </aside>
      </div>

      {/* Mobile Sticky Bottom Dock (elevated above bottom edge) */}
      <div className="cat-mobile-bar">
        <button
          type="button"
          className="btn btn-subtle btn-sm"
          disabled={currentIdx === 0}
          onClick={() => goToIndex(currentIdx - 1)}
          aria-label="Soal sebelumnya"
          style={{ padding: '0 12px', minHeight: '42px' }}
        >
          <ArrowLeft size={16} />
        </button>

        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => setMobileOmrOpen(true)}
          style={{ flex: 1, minHeight: '42px' }}
        >
          <Grid size={15} /> {answeredCount}/{questions.length}
        </button>

        <button
          type="button"
          onClick={() => toggleFlag(currentQuestion.id)}
          aria-label={isCurrentFlagged ? 'Hapus tanda ragu-ragu' : 'Tandai ragu-ragu'}
          className="btn btn-sm"
          style={{
            padding: '0 12px',
            minHeight: '42px',
            background: isCurrentFlagged ? 'var(--amber)' : 'var(--amber-soft)',
            color: isCurrentFlagged ? '#ffffff' : 'var(--amber)',
            borderColor: 'var(--amber)',
          }}
        >
          <Flag size={15} />
        </button>

        {currentIdx < questions.length - 1 ? (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => goToIndex(currentIdx + 1)}
            style={{ minHeight: '42px', padding: '0 14px' }}
          >
            Lanjut <ArrowRight size={15} />
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-accent btn-sm"
            disabled={submitting}
            onClick={handleRequestSubmit}
            style={{ minHeight: '42px', padding: '0 14px' }}
          >
            <Send size={14} /> Selesai
          </button>
        )}
      </div>

      {/* Mobile OMR Sheet */}
      <AnimatePresence>
        {mobileOmrOpen && (
          <motion.div
            className="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileOmrOpen(false)}
          >
            <motion.div
              className="modal-box"
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Navigasi Nomor Soal</strong>
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  aria-label="Tutup daftar nomor"
                  onClick={() => setMobileOmrOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
              {renderOmrGrid()}
              <button
                type="button"
                className="btn btn-accent"
                disabled={submitting}
                onClick={() => {
                  setMobileOmrOpen(false);
                  handleRequestSubmit();
                }}
              >
                <Send size={15} /> Kumpulkan Ujian Sekarang
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {renderZoomModal()}
    </div>
  );
}
