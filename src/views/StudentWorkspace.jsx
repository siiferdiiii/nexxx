import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard,
  BookOpen,
  History,
  Trophy,
  UserCog,
  Shield,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Clock,
  Lock,
  Play,
  RotateCcw,
  FileSpreadsheet,
  Trash2,
  Search,
  ArrowUpRight,
  CheckCircle2,
  Sparkles,
  Gift,
  FileText,
  Copy,
  Share2,
  ChevronRight,
  ChevronLeft,
  TrendingUp,
  Target,
} from 'lucide-react';
import { buildReferralLink } from '../lib/shareCard.js';
import { enterFullscreenSync, isMobileViewport } from '../lib/fullscreen.js';
import { ThemeToggleButton } from '../components/ThemeContext.jsx';
import BrandLogo from '../components/BrandLogo.jsx';
import LynkCheckoutModal from '../components/LynkCheckoutModal.jsx';
import { useFeedback } from '../components/FeedbackContext.jsx';
import {
  CATEGORIES,
  categoryLabel,
  scopeLabel,
  evaluateSkdAttempt,
} from '../lib/scoring.js';
import {
  updateMyProfile,
  adminDeleteAttempt,
  isDemoModeActive,
  quickDemoLogin,
  resetDemoDatabase,
  claimPendingOrders,
  resolveTryoutBanner,
} from '../lib/api.js';
import { exportLeaderboardToExcel } from '../lib/excel.js';
import { ADMIN_WA_DISPLAY, buildWaUrl } from '../lib/supabase.js';
import './StudentWorkspace.css';

const NAV_GROUPS = [
  {
    label: 'Ruang Latihan',
    items: [
      { id: 'overview', label: 'Ringkasan', icon: LayoutDashboard },
      { id: 'catalog', label: 'Katalog Tryout', icon: BookOpen },
      { id: 'history', label: 'Evaluasi & Pembahasan', icon: History },
      { id: 'leaderboard', label: 'Papan Peringkat', icon: Trophy },
    ],
  },
  {
    label: 'Akun & Akses',
    items: [
      { id: 'profile', label: 'Profil & Akses Paket', icon: UserCog },
    ],
  },
];

const formatDate = (iso) =>
  iso
    ? new Date(iso).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '-';

const formatShortDate = (iso) =>
  iso
    ? new Date(iso).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
      })
    : '-';

const formatDuration = (sec) => {
  if (!sec || sec <= 0) return '-';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}d` : `${s}d`;
};

const daysLeft = (iso) =>
  Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000));

export default function StudentWorkspace({
  session,
  profile,
  catalog,
  entitlements,
  attempts,
  leaderboard,
  paymentProducts = [],
  referralSummary = null,
  studyMaterials = [],
  passingGrades,
  openAttempt,
  onStartTryout,
  onOpenReview,
  onOpenAdmin,
  onRefreshAll,
  onProfileUpdated,
  onSignOut,
}) {
  const { notify, confirm } = useFeedback();

  const [tab, setTab] = useState('overview');
  const [collapsed, setCollapsed] = useState(false);

  // Catalog filters
  const [catFilter, setCatFilter] = useState('semua');
  const [accessFilter, setAccessFilter] = useState('semua');
  const [searchQ, setSearchQ] = useState('');

  // Leaderboard filter
  const [rankTryoutId, setRankTryoutId] = useState('semua');

  // Checkout state
  const [checkoutProd, setCheckoutProd] = useState(null);
  const [checkingPayment, setCheckingPayment] = useState(false);

  // Profile state
  const [editName, setEditName] = useState(profile?.full_name || '');
  const [editFormation, setEditFormation] = useState(profile?.formation_type || 'umum');
  const [editTarget, setEditTarget] = useState(profile?.target_exam || 'cpns');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setEditName(profile?.full_name || '');
    setEditFormation(profile?.formation_type || 'umum');
    setEditTarget(profile?.target_exam || 'cpns');
  }, [profile]);

  // Guard against mobile browser bottom-bar / fullscreen-exit fixed-viewport offset
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const syncViewportBottom = () => {
      const vv = window.visualViewport;
      if (!vv) {
        document.documentElement.style.setProperty('--vv-bottom-offset', '0px');
        return;
      }
      const rawGap = Math.round(window.innerHeight - (vv.height + vv.offsetTop));
      // Ignore keyboard open (> 140px), compensate only system/browser bar inset drift
      const safeOffset = rawGap > 0 && rawGap < 140 ? rawGap : 0;
      document.documentElement.style.setProperty('--vv-bottom-offset', `${safeOffset}px`);
    };

    syncViewportBottom();
    const vv = window.visualViewport;
    window.addEventListener('resize', syncViewportBottom);
    document.addEventListener('fullscreenchange', syncViewportBottom);
    vv?.addEventListener('resize', syncViewportBottom);
    vv?.addEventListener('scroll', syncViewportBottom);
    return () => {
      window.removeEventListener('resize', syncViewportBottom);
      document.removeEventListener('fullscreenchange', syncViewportBottom);
      vv?.removeEventListener('resize', syncViewportBottom);
      vv?.removeEventListener('scroll', syncViewportBottom);
      document.documentElement.style.removeProperty('--vv-bottom-offset');
    };
  }, []);

  const isStaff = profile?.role === 'admin' || profile?.role === 'coadmin';
  const demoMode = isDemoModeActive();
  const displayName = profile?.full_name || session?.user?.email || 'Peserta';
  const activeFormationRule =
    passingGrades?.[profile?.formation_type || 'umum'] || passingGrades?.umum;

  // Status akses peserta sebenarnya (tanpa bypass admin, agar tampilan katalog 100% akurat!)
  const isUnlockedForStudent = useCallback(
    (t) => {
      if (!t || t.is_coming_soon) return false;
      if (t.is_free) return true;
      return entitlements.some(
        (e) =>
          e.scope === `tryout:${t.id}` ||
          e.scope === 'all' ||
          e.scope === t.category
      );
    },
    [entitlements]
  );

  // Learning analytics & contextual next-step recommendations
  const learningOverview = useMemo(() => {
    const targetCat = profile?.target_exam || 'cpns';
    const runningTryout = openAttempt
      ? catalog.find((t) => t.id === openAttempt.tryout_id) || null
      : null;
    const runningMinsLeft = openAttempt?.ends_at
      ? Math.max(1, Math.ceil((new Date(openAttempt.ends_at).getTime() - Date.now()) / 60000))
      : null;

    const latestAttempt = attempts[0] || null;
    const prevAttempt = attempts[1] || null;
    const bestScore =
      attempts.length > 0 ? Math.max(...attempts.map((a) => Number(a.score || 0))) : null;
    const scoreDelta =
      latestAttempt && prevAttempt
        ? Number(latestAttempt.score || 0) - Number(prevAttempt.score || 0)
        : null;

    const latestSkdAttempt =
      attempts.find((a) => a.tryouts?.scoring_mode === 'skd' && a.section_scores) || null;
    const skdEval = latestSkdAttempt
      ? evaluateSkdAttempt(latestSkdAttempt.section_scores, activeFormationRule)
      : null;

    const failedChecks = skdEval
      ? skdEval.checks.filter((c) => c.min != null && !c.ok)
      : [];

    let diagnosticNote = '';
    if (latestAttempt) {
      if (skdEval) {
        if (skdEval.pass) {
          diagnosticNote =
            'Semua subtes pada simulasi SKD terakhir telah melampaui ambang batas. Pertahankan konsistensi & manajemen waktu!';
        } else if (failedChecks.length > 0) {
          const gaps = failedChecks
            .map((c) => `${c.label} kurang ${Math.max(1, c.min - c.score)} poin`)
            .join(' & ');
          diagnosticNote = `Fokus perbaikan: ${gaps} lagi untuk menembus ambang batas ${activeFormationRule?.label || 'Formasi Umum'}.`;
        }
      } else {
        const pct = latestAttempt.max_score
          ? Math.round((latestAttempt.score / latestAttempt.max_score) * 100)
          : null;
        diagnosticNote =
          pct != null
            ? `Capaian sesi terakhir ${pct}% dari skor maksimal. Evaluasi pembahasan untuk menutup celah soal yang belum tepat.`
            : 'Pelajari pembahasan sesi terakhir untuk memperkuat penguasaan materi.';
      }
    }

    const playableCatalog = catalog.filter((t) => !t.is_coming_soon);

    const nextUnlockedTryout =
      playableCatalog.find(
        (t) => isUnlockedForStudent(t) && t.attempt_count === 0 && t.category === targetCat
      ) ||
      playableCatalog.find((t) => isUnlockedForStudent(t) && t.attempt_count === 0) ||
      null;

    const repeatUnlockedTryout =
      playableCatalog
        .filter((t) => isUnlockedForStudent(t) && t.attempt_count > 0)
        .sort((a, b) => Number(a.best_score ?? 0) - Number(b.best_score ?? 0))[0] || null;

    const nextLockedTryout =
      playableCatalog.find((t) => !isUnlockedForStudent(t) && t.category === targetCat) ||
      playableCatalog.find((t) => !isUnlockedForStudent(t)) ||
      null;

    return {
      targetCat,
      runningTryout,
      runningMinsLeft,
      latestAttempt,
      bestScore,
      scoreDelta,
      latestSkdAttempt,
      skdEval,
      failedChecks,
      diagnosticNote,
      nextUnlockedTryout,
      repeatUnlockedTryout,
      nextLockedTryout,
    };
  }, [attempts, catalog, openAttempt, profile, activeFormationRule, isUnlockedForStudent]);

  // Filtered catalog (active packages first, Segera Hadir after)
  const filteredCatalog = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return catalog
      .filter((t) => {
        const unlockedReal = isUnlockedForStudent(t);
        const isSoon = Boolean(t.is_coming_soon);
        if (catFilter !== 'semua' && t.category !== catFilter) return false;
        if (accessFilter === 'gratis' && (isSoon || !t.is_free)) return false;
        if (accessFilter === 'terbuka' && (isSoon || !unlockedReal)) return false;
        if (accessFilter === 'berbayar' && (isSoon || t.is_free)) return false;
        if (accessFilter === 'segera' && !isSoon) return false;
        if (accessFilter === 'selesai' && t.attempt_count === 0) return false;
        if (q && !(t.title + ' ' + (t.subtitle || '')).toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => Number(Boolean(a.is_coming_soon)) - Number(Boolean(b.is_coming_soon)));
  }, [catalog, catFilter, accessFilter, searchQ, isUnlockedForStudent]);

  // Filtered leaderboard
  const shownLeaderboard = useMemo(() => {
    if (rankTryoutId === 'semua') return leaderboard;
    return leaderboard.filter((r) => String(r.tryout_id) === String(rankTryoutId));
  }, [leaderboard, rankTryoutId]);

  const myRankPos = useMemo(() => {
    const idx = shownLeaderboard.findIndex((r) => r.user_id === session?.user?.id);
    return idx >= 0 ? idx + 1 : null;
  }, [shownLeaderboard, session]);

  const handleCheckPaymentStatus = async () => {
    setCheckingPayment(true);
    try {
      const claimed = await claimPendingOrders();
      await onRefreshAll();
      if (claimed > 0) {
        notify.success('Pembayaran ditemukan! Paket akses kamu sudah aktif.');
      } else {
        notify.info('Status akses sudah diperbarui ke data terbaru.');
      }
    } finally {
      setCheckingPayment(false);
    }
  };

  const handleLaunchTryout = (tryout, { forceStaffPreview = false } = {}) => {
    if (tryout?.is_coming_soon) {
      notify.info('Paket ini sedang dalam tahap penyusunan dan akan segera hadir.');
      return;
    }
    if (!isUnlockedForStudent(tryout) && !(forceStaffPreview && isStaff)) {
      const linkedProd = paymentProducts.find((p) => p.tryout_id === tryout.id);
      setCheckoutProd(
        linkedProd || {
          tryout_id: tryout.id,
          display_name: tryout.title,
          duration_days: 30,
          price_idr: 35000,
          checkout_url: '',
        }
      );
      return;
    }
    // Panggil sinkron tepat saat klik agar browser HP otomatis masuk mode Fullscreen (tanpa header browser)
    if (isMobileViewport()) {
      enterFullscreenSync();
    }
    onStartTryout(tryout);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!editName.trim()) {
      notify.error('Nama lengkap tidak boleh kosong.');
      return;
    }
    setSavingProfile(true);
    try {
      const updated = await updateMyProfile({
        userId: session.user.id,
        fullName: editName,
        formationType: editFormation,
        targetExam: editTarget,
      });
      onProfileUpdated(updated);
      notify.success('Profil dan acuan formasi berhasil disimpan.');
    } catch (err) {
      notify.error(err.message || 'Gagal memperbarui profil.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDeleteRankRow = async (row) => {
    const ok = await confirm({
      title: 'Hapus Hasil Ujian Peserta?',
      description: `Skor ${row.score} milik ${row.full_name} pada "${row.tryout_title}" akan dihapus permanen dari riwayat dan papan peringkat.`,
      confirmLabel: 'Hapus Hasil',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await adminDeleteAttempt(row.attempt_id);
      notify.success('Data hasil ujian dihapus.');
      await onRefreshAll();
    } catch (err) {
      notify.error(err.message || 'Gagal menghapus data.');
    }
  };

  const handleResetDemo = async () => {
    const ok = await confirm({
      title: 'Reset Data Sandbox ke Awal?',
      description: 'Seluruh progres dan soal tambahan di penyimpanan lokal akan dikembalikan ke data bawaan.',
      confirmLabel: 'Reset Data',
      tone: 'danger',
    });
    if (!ok) return;
    await resetDemoDatabase();
    await onRefreshAll();
    notify.success('Data sandbox telah direset ke kondisi awal.');
  };

  const switchNav = (id) => {
    setTab(id);
  };

  const renderNavItems = (isCollapsedView = false) => (
    <>
      {NAV_GROUPS.map((group) => (
        <div key={group.label} className="ws-nav-group">
          {!isCollapsedView && <span className="ws-nav-label">{group.label}</span>}
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`ws-nav-item ${active ? 'is-active' : ''}`}
                onClick={() => switchNav(item.id)}
                aria-label={item.label}
                title={isCollapsedView ? item.label : undefined}
                style={{ justifyContent: isCollapsedView ? 'center' : 'flex-start' }}
              >
                {active && (
                  <motion.span
                    layoutId={isCollapsedView ? 'nav-ind-col' : 'nav-ind-full'}
                    className="ws-nav-indicator"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                  />
                )}
                <Icon size={18} aria-hidden="true" style={{ flexShrink: 0 }} />
                {!isCollapsedView && <span>{item.label}</span>}
              </button>
            );
          })}
        </div>
      ))}

      {isStaff && (
        <div className="ws-nav-group">
          {!isCollapsedView && <span className="ws-nav-label">Pengelola</span>}
          <button
            type="button"
            className="btn btn-accent"
            onClick={onOpenAdmin}
            title="Buka Admin Studio"
            style={{
              width: '100%',
              justifyContent: isCollapsedView ? 'center' : 'flex-start',
              padding: isCollapsedView ? '10px' : '10px 14px',
            }}
          >
            <Shield size={17} aria-hidden="true" />
            {!isCollapsedView && <span>Admin Studio</span>}
          </button>
        </div>
      )}
    </>
  );

  return (
    <div className={`ws-shell ${collapsed ? 'is-collapsed' : ''}`}>
      {/* Desktop Collapsible Rail */}
      <aside className="ws-sidebar" aria-label="Menu peserta">
        <div className="ws-brand-row" style={{ flexDirection: collapsed ? 'column' : 'row' }}>
          <BrandLogo size={collapsed ? 30 : 36} showText={!collapsed} />
          <button
            type="button"
            className="btn btn-subtle btn-sm"
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Perluas bilah navigasi' : 'Ciutkan bilah navigasi'}
            onClick={() => setCollapsed((c) => !c)}
            style={{ padding: '6px 8px' }}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <nav style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {renderNavItems(collapsed)}
        </nav>

        <div className="ws-sidebar-foot">
          {!collapsed && (
            <div>
              <strong style={{ fontSize: '13.5px', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {displayName}
              </strong>
              <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                {profile?.role === 'admin'
                  ? 'Administrator'
                  : profile?.role === 'coadmin'
                  ? 'Co-Admin'
                  : activeFormationRule?.label || 'Formasi Umum'}
              </span>
            </div>
          )}
          <button
            type="button"
            className="btn btn-subtle btn-sm"
            onClick={onSignOut}
            aria-label="Keluar dari akun"
            title="Keluar"
            style={{ width: '100%' }}
          >
            <LogOut size={15} />
            {!collapsed && <span>Keluar</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="ws-main-wrap">
        {/* Sandbox Mode Bar (Helpful for instant testing of both roles!) */}
        {demoMode && (
          <div className="ws-demo-banner">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Sparkles size={14} style={{ color: 'var(--accent)' }} />
              <strong>Mode Sandbox Lokal Aktif:</strong> seluruh jawaban dan paket baru tersimpan di browser ini.
            </span>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              {!isStaff ? (
                <button
                  type="button"
                  className="btn btn-accent btn-sm"
                  style={{ minHeight: '28px', padding: '4px 10px', fontSize: '12px' }}
                  onClick={async () => {
                    await quickDemoLogin('admin');
                  }}
                >
                  <Shield size={13} /> Ganti ke Peran Admin Studio
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  style={{ minHeight: '28px', padding: '4px 10px', fontSize: '12px' }}
                  onClick={async () => {
                    await quickDemoLogin('student');
                  }}
                >
                  Ganti ke Akun Peserta
                </button>
              )}
              <button
                type="button"
                onClick={handleResetDemo}
                style={{
                  background: 'transparent',
                  border: '1px solid rgba(255,255,255,0.28)',
                  color: 'inherit',
                  borderRadius: '6px',
                  padding: '3px 9px',
                  fontSize: '12px',
                  fontWeight: 600,
                }}
              >
                Reset Data Demo
              </button>
            </div>
          </div>
        )}

        {/* Topbar */}
        <header className="ws-topbar">
          <div className="ws-topbar-left">
            <h1 className="ws-topbar-title">
              {tab === 'overview' && `Halo, ${displayName.split(' ')[0]}`}
              {tab === 'catalog' && 'Katalog Paket Simulasi'}
              {tab === 'history' && 'Evaluasi & Pembahasan'}
              {tab === 'leaderboard' && 'Papan Peringkat Peserta'}
              {tab === 'materials' && 'Materi PDF & Program Referral'}
              {tab === 'profile' && 'Profil & Pengaturan Belajar'}
            </h1>
            {tab === 'overview' && (
              <div className="ws-topbar-meta">
                <button
                  type="button"
                  className="ws-target-chip"
                  onClick={() => setTab('profile')}
                  title="Ubah target seleksi atau kategori formasi"
                >
                  <Target size={12} aria-hidden="true" />
                  <span>
                    {categoryLabel(profile?.target_exam || 'cpns')} ·{' '}
                    {activeFormationRule?.label || 'Formasi Umum'}
                  </span>
                  <ChevronRight size={12} aria-hidden="true" />
                </button>
                {entitlements.length > 0 && (
                  <span className="tag tag-emerald mono ws-premium-pill">
                    Premium Aktif
                  </span>
                )}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            {isStaff && (
              <button
                type="button"
                className="btn btn-subtle btn-sm ws-mobile-admin-btn"
                onClick={onOpenAdmin}
                aria-label="Buka Admin Studio"
                title="Admin Studio"
              >
                <Shield size={15} />
                <span className="ws-hide-xs">Admin</span>
              </button>
            )}
            <ThemeToggleButton compact />
            <button
              type="button"
              onClick={() => setTab('profile')}
              aria-label="Buka profil dan pengaturan akun"
              className={`ws-avatar-btn ${tab === 'profile' ? 'is-active' : ''}`}
            >
              {displayName.charAt(0).toUpperCase()}
            </button>
          </div>
        </header>

        {/* Page Body */}
        <main className="ws-content">
          <AnimatePresence mode="wait">
            {/* ==============================================================
                TAB 1: OVERVIEW (LEARNING-PROGRESS ORIENTED)
               ============================================================== */}
            {tab === 'overview' && (
              <motion.div
                key="tab-overview"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                className="ws-overview-stack"
              >
                {/* 1. CONDITIONAL URGENT BAR: ONLY when an exam timer is actively running */}
                {openAttempt && learningOverview.runningTryout && (
                  <section className="ws-active-exam-bar" aria-label="Sesi ujian sedang berjalan">
                    <div className="ws-active-exam-info">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span className="tag tag-amber mono">
                          <Clock size={12} /> SESI BERJALAN
                          {learningOverview.runningMinsLeft
                            ? ` · ~${learningOverview.runningMinsLeft} MNT LAGI`
                            : ''}
                        </span>
                        <span className="ws-active-exam-cat mono">
                          {categoryLabel(learningOverview.runningTryout.category)}
                        </span>
                      </div>
                      <strong className="ws-active-exam-title">
                        {learningOverview.runningTryout.title}
                      </strong>
                      <p className="ws-active-exam-desc">
                        Waktu ujian masih berjalan di server. Lanjutkan sebelum sesi tertutup otomatis.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-accent ws-active-exam-cta"
                      onClick={() => handleLaunchTryout(learningOverview.runningTryout)}
                    >
                      <Play size={15} fill="currentColor" /> Lanjutkan Ujian
                    </button>
                  </section>
                )}

                {/* 2. PRIMARY HERO: LEARNING READINESS & SUBTEST DIAGNOSTIC (WITH STUDY BANNER) */}
                {attempts.length === 0 ? (
                  <section className="ws-readiness-card is-onboarding">
                    <div
                      className="nx-banner-head ws-readiness-banner"
                      style={{ backgroundImage: "url('/banners/banner-student-study.jpg')" }}
                    >
                      <div className="nx-banner-content">
                        <div className="nx-banner-badges">
                          <span className="tag tag-accent">DIAGNOSTIK AWAL</span>
                        </div>
                        <h2 className="nx-banner-title ws-readiness-empty-title">
                          Petakan Kesiapan Awal SKD Kamu
                        </h2>
                      </div>
                    </div>

                    <div className="ws-readiness-body">
                      <p className="ws-readiness-note">
                        Kerjakan 1 simulasi pertama untuk mengukur posisi skormu di TWK, TIU, dan
                        TKP terhadap ambang batas{' '}
                        <strong>{activeFormationRule?.label || 'Formasi Umum'}</strong>.
                      </p>

                      <div className="ws-pg-targets-row">
                        {activeFormationRule?.twk_min != null && (
                          <span className="tag tag-neutral mono">
                            Target TWK ≥ {activeFormationRule.twk_min}
                          </span>
                        )}
                        {activeFormationRule?.tiu_min != null && (
                          <span className="tag tag-neutral mono">
                            Target TIU ≥ {activeFormationRule.tiu_min}
                          </span>
                        )}
                        {activeFormationRule?.tkp_min != null && (
                          <span className="tag tag-neutral mono">
                            Target TKP ≥ {activeFormationRule.tkp_min}
                          </span>
                        )}
                        {activeFormationRule?.total_min != null && (
                          <span className="tag tag-neutral mono">
                            Target Total ≥ {activeFormationRule.total_min}
                          </span>
                        )}
                      </div>

                      <div className="ws-readiness-actions">
                        {learningOverview.nextUnlockedTryout ? (
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => handleLaunchTryout(learningOverview.nextUnlockedTryout)}
                          >
                            <Play size={15} fill="currentColor" /> Mulai Simulasi Pertama
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => setTab('catalog')}
                          >
                            Pilih Paket Latihan <ChevronRight size={15} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-subtle"
                          onClick={() => setTab('profile')}
                        >
                          Sesuaikan Formasi
                        </button>
                      </div>
                    </div>
                  </section>
                ) : (
                  <section className="ws-readiness-card" aria-label="Ringkasan kesiapan belajar">
                    <div
                      className="nx-banner-head ws-readiness-banner"
                      style={{ backgroundImage: "url('/banners/banner-student-study.jpg')" }}
                    >
                      <div className="nx-banner-content ws-readiness-banner-content">
                        <div className="nx-banner-badges">
                          <span className="tag tag-accent">PROGRES BELAJAR</span>
                          {learningOverview.skdEval && (
                            <span
                              className={`tag ${
                                learningOverview.skdEval.pass ? 'tag-emerald' : 'tag-amber'
                              }`}
                            >
                              {learningOverview.skdEval.pass
                                ? 'Lulus PG'
                                : 'Belum Tembus PG'}
                            </span>
                          )}
                        </div>

                        <div className="ws-score-hero-line">
                          <strong className="mono ws-score-hero-val">
                            {learningOverview.latestAttempt.score}
                          </strong>
                          <span className="mono ws-score-hero-max">
                            / {learningOverview.latestAttempt.max_score || 550}
                          </span>
                          {learningOverview.scoreDelta !== null && (
                            <span
                              className={`tag mono ${
                                learningOverview.scoreDelta > 0
                                  ? 'tag-emerald'
                                  : learningOverview.scoreDelta < 0
                                  ? 'tag-amber'
                                  : 'tag-neutral'
                              }`}
                            >
                              {learningOverview.scoreDelta > 0
                                ? `+${learningOverview.scoreDelta} poin`
                                : learningOverview.scoreDelta < 0
                                ? `${learningOverview.scoreDelta} poin`
                                : 'Stabil'}
                            </span>
                          )}
                        </div>

                        <span className="ws-banner-caption">
                          Terakhir:{' '}
                          <strong>
                            {learningOverview.latestAttempt.tryouts?.title || 'Simulasi Tryout'}
                          </strong>{' '}
                          ({formatShortDate(learningOverview.latestAttempt.finished_at)})
                        </span>
                      </div>
                    </div>

                    <div className="ws-readiness-body">
                      {/* Compact inline KPI pills */}
                      <div className="ws-kpi-strip">
                        <div className="ws-kpi-pill">
                          <span className="ws-kpi-lbl">Skor Terbaik</span>
                          <strong className="mono ws-kpi-num">
                            <Trophy size={13} style={{ color: 'var(--amber)' }} />
                            {learningOverview.bestScore}
                          </strong>
                        </div>
                        <div className="ws-kpi-pill">
                          <span className="ws-kpi-lbl">Peringkat</span>
                          <strong className="mono ws-kpi-num">
                            {myRankPos ? `#${myRankPos}` : '—'}
                            {myRankPos && (
                              <span className="ws-kpi-total">/{shownLeaderboard.length}</span>
                            )}
                          </strong>
                        </div>
                        <div className="ws-kpi-pill">
                          <span className="ws-kpi-lbl">Sesi Selesai</span>
                          <strong className="mono ws-kpi-num">
                            <CheckCircle2 size={13} style={{ color: 'var(--emerald)' }} />
                            {attempts.length}
                          </strong>
                        </div>
                      </div>

                      {/* Subtest Passing Grade Breakdown (TWK, TIU, TKP) */}
                      {learningOverview.skdEval &&
                        learningOverview.skdEval.checks.filter((c) => c.id !== 'TOTAL').length >
                          0 && (
                          <div className="ws-subtest-grid">
                            {learningOverview.skdEval.checks
                              .filter((c) => c.id !== 'TOTAL')
                              .map((chk) => {
                                const pct =
                                  chk.max > 0 && chk.score > 0
                                    ? Math.min(100, Math.round((chk.score / chk.max) * 100))
                                    : 0;
                                const minPct =
                                  chk.min != null && chk.max > 0
                                    ? Math.min(100, Math.round((chk.min / chk.max) * 100))
                                    : null;

                                return (
                                  <div
                                    key={chk.id}
                                    className={`ws-subtest-item ${chk.ok ? 'is-ok' : 'is-gap'}`}
                                  >
                                    <div className="ws-subtest-row">
                                      <strong className="mono ws-subtest-name">{chk.label}</strong>
                                      <strong className="mono ws-subtest-val">{chk.score}</strong>
                                    </div>
                                    <div className="ws-subtest-bar-track">
                                      <div
                                        className={`ws-subtest-bar-fill ${
                                          chk.ok ? 'is-ok' : 'is-gap'
                                        }`}
                                        style={{
                                          width: chk.score > 0 ? `${Math.max(6, pct)}%` : '0%',
                                        }}
                                      />
                                      {minPct != null && (
                                        <span
                                          className="ws-subtest-threshold"
                                          style={{ left: `${minPct}%` }}
                                          title={`Ambang batas ${chk.label}: ${chk.min}`}
                                        />
                                      )}
                                    </div>
                                    <span className="mono ws-subtest-min">
                                      {chk.min != null
                                        ? `${chk.ok ? 'Lulus' : 'Min'} ${chk.min}/${chk.max}`
                                        : `Maks ${chk.max}`}
                                    </span>
                                  </div>
                                );
                              })}
                          </div>
                        )}

                      {learningOverview.diagnosticNote && (
                        <p className="ws-diagnostic-callout">{learningOverview.diagnosticNote}</p>
                      )}

                      {/* Learning-First Actions */}
                      <div className="ws-readiness-actions">
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => onOpenReview(learningOverview.latestAttempt)}
                        >
                          <BookOpen size={15} /> Evaluasi Terakhir
                        </button>

                        {learningOverview.nextUnlockedTryout ? (
                          <button
                            type="button"
                            className="btn btn-subtle"
                            onClick={() => handleLaunchTryout(learningOverview.nextUnlockedTryout)}
                          >
                            <Play size={14} fill="currentColor" /> Latihan Baru
                          </button>
                        ) : learningOverview.repeatUnlockedTryout ? (
                          <button
                            type="button"
                            className="btn btn-subtle"
                            onClick={() =>
                              handleLaunchTryout(learningOverview.repeatUnlockedTryout)
                            }
                          >
                            <RotateCcw size={14} /> Latihan Ulang
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </section>
                )}

                {/* 3. SCORE PROGRESSION (REAL SCORES) + CONTEXTUAL NEXT STEPS */}
                <div className={`ws-overview-grid ${attempts.length === 0 ? 'is-empty-state' : ''}`}>
                  {attempts.length > 0 && (
                    <section className="ws-panel ws-trend-panel">
                      {(() => {
                        const chartAttempts = [...attempts].slice(0, 6).reverse();
                        const startIdx = Math.max(1, attempts.length - chartAttempts.length + 1);
                        const officialPg =
                          activeFormationRule?.total_min ||
                          (activeFormationRule?.twk_min || 0) +
                            (activeFormationRule?.tiu_min || 0) +
                            (activeFormationRule?.tkp_min || 0) ||
                          311;
                        const pgPct = Math.min(90, Math.max(20, Math.round((officialPg / 550) * 100)));
                        const refMax = learningOverview.latestAttempt?.max_score || 550;
                        const sameScale = chartAttempts.every(
                          (a) => (a.max_score || 550) === refMax
                        );
                        const pgTargetScore = Math.round((officialPg / 550) * refMax);
                        const guideText = sameScale ? `PG ${pgTargetScore}` : 'Ambang PG';

                        return (
                          <>
                            <div className="ws-section-head">
                              <div>
                                <h3 className="ws-section-title">
                                  <TrendingUp size={16} style={{ color: 'var(--cobalt)' }} />
                                  Tren Skor & Riwayat Sesi
                                </h3>
                                <p className="ws-section-sub">
                                  Skor aktual tiap sesi (garis putus-putus = estimasi ambang lulus{' '}
                                  {guideText})
                                </p>
                              </div>
                              <button
                                type="button"
                                className="btn btn-subtle btn-sm"
                                onClick={() => setTab('history')}
                              >
                                Semua ({attempts.length})
                              </button>
                            </div>

                            <div className="ws-chart-canvas">
                              <div className="ws-spark-bars">
                                {chartAttempts.map((att, i) => {
                                  const maxSc = att.max_score || 550;
                                  const pct = maxSc > 0 ? Math.round((att.score / maxSc) * 100) : 0;
                                  const attEval =
                                    att.tryouts?.scoring_mode === 'skd' && att.section_scores
                                      ? evaluateSkdAttempt(att.section_scores, activeFormationRule)
                                      : null;
                                  const tone = attEval
                                    ? attEval.pass
                                      ? 'is-high'
                                      : pct >= pgPct
                                      ? 'is-mid'
                                      : 'is-low'
                                    : pct >= 70
                                    ? 'is-high'
                                    : pct >= 45
                                    ? 'is-mid'
                                    : 'is-low';

                                  return (
                                    <div key={att.id} className="ws-spark-col">
                                      <span className="mono ws-spark-score">{att.score}</span>
                                      <div className="ws-spark-track">
                                        <div
                                          className="ws-spark-guide-tick"
                                          style={{ bottom: `${pgPct}%` }}
                                          aria-hidden="true"
                                        />
                                        <motion.div
                                          className={`ws-spark-bar ${tone}`}
                                          initial={{ height: 0 }}
                                          animate={{
                                            height:
                                              att.score > 0
                                                ? `${Math.max(8, Math.min(100, pct))}%`
                                                : '0%',
                                          }}
                                          style={{ minHeight: att.score > 0 ? '6px' : '0px' }}
                                          transition={{ duration: 0.38, ease: 'easeOut' }}
                                          title={`${att.tryouts?.title || 'Tryout'}: Skor ${att.score}/${maxSc}`}
                                        />
                                      </div>
                                      <span className="ws-spark-lbl">
                                        <strong>#{startIdx + i}</strong>
                                        <span>{formatShortDate(att.finished_at)}</span>
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                              <div className="ws-chart-legend">
                                <span className="ws-legend-item">
                                  <i className="ws-dot is-high" /> Lulus PG
                                </span>
                                <span className="ws-legend-item">
                                  <i className="ws-dot is-low" /> Belum PG
                                </span>
                                <span className="ws-legend-guide mono">--- {guideText}</span>
                              </div>
                            </div>

                            <div className="ws-recent-list">
                              {attempts.slice(0, 2).map((att) => {
                                const attEval =
                                  att.tryouts?.scoring_mode === 'skd' && att.section_scores
                                    ? evaluateSkdAttempt(att.section_scores, activeFormationRule)
                                    : null;
                                return (
                                  <div key={att.id} className="ws-recent-item">
                                    <div style={{ minWidth: 0, flex: 1 }}>
                                      <strong className="ws-recent-title">
                                        {att.tryouts?.title || 'Paket Simulasi'}
                                      </strong>
                                      <span className="ws-recent-meta">
                                        {formatDate(att.finished_at)} · Skor{' '}
                                        <strong
                                          className="mono"
                                          style={{ color: 'var(--ink-primary)' }}
                                        >
                                          {att.score}
                                        </strong>
                                        /{att.max_score || 550}
                                        {attEval && (
                                          <span
                                            style={{
                                              marginLeft: '6px',
                                              fontWeight: 700,
                                              color: attEval.pass
                                                ? 'var(--emerald)'
                                                : 'var(--amber)',
                                            }}
                                          >
                                            · {attEval.pass ? 'Lulus PG' : 'Belum PG'}
                                          </span>
                                        )}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      className="btn btn-outline btn-sm"
                                      onClick={() => onOpenReview(att)}
                                    >
                                      Bahas <ChevronRight size={13} />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        );
                      })()}
                    </section>
                  )}

                  {/* Secondary Column: Compact Next Simulation + Bonus Study PDF */}
                  <div className="ws-side-stack">
                    {/* Compact Next Package Card (No giant banner, honest CTA affordance) */}
                    {(() => {
                      const nextFreeOrUnlocked = learningOverview.nextUnlockedTryout;
                      const nextLocked = learningOverview.nextLockedTryout;
                      const targetPkg = nextFreeOrUnlocked || nextLocked;
                      if (!targetPkg) return null;

                      const isUnlocked = Boolean(nextFreeOrUnlocked);
                      const linkedProd = !isUnlocked
                        ? paymentProducts.find((p) => p.tryout_id === targetPkg.id)
                        : null;
                      const priceLabel = linkedProd?.price_idr
                        ? `Rp${Number(linkedProd.price_idr).toLocaleString('id-ID')}`
                        : null;

                      return (
                        <section className="ws-panel ws-next-pkg-card">
                          <div className="ws-next-pkg-top">
                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                              <span
                                className={`tag mono ${
                                  isUnlocked ? 'tag-emerald' : 'tag-neutral'
                                }`}
                              >
                                {isUnlocked ? 'LATIHAN TERSEDIA' : 'SIMULASI LANJUTAN'}
                              </span>
                              <span className="ws-next-pkg-spec mono">
                                {categoryLabel(targetPkg.category)} · {targetPkg.question_count} Soal ·{' '}
                                {targetPkg.duration_minutes} Mnt
                              </span>
                            </div>
                            <strong className="ws-next-pkg-title">{targetPkg.title}</strong>
                            <p className="ws-next-pkg-desc">
                              {isUnlocked
                                ? 'Paket ini sudah terbuka di akunmu dan belum pernah dikerjakan.'
                                : targetPkg.subtitle ||
                                  `Uji konsistensi skormu dengan paket soal baru lengkap beserta pembahasan.`}
                            </p>
                          </div>

                          <div className="ws-next-pkg-actions">
                            {isUnlocked ? (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => handleLaunchTryout(targetPkg)}
                              >
                                <Play size={13} fill="currentColor" /> Mulai Simulasi
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => handleLaunchTryout(targetPkg)}
                              >
                                <Lock size={13} /> Buka Paket{priceLabel ? ` · ${priceLabel}` : ''}
                              </button>
                            )}

                            <button
                              type="button"
                              className="btn btn-subtle btn-sm"
                              onClick={() => setTab('catalog')}
                            >
                              Katalog ({catalog.length}) <ChevronRight size={13} />
                            </button>

                            {!isUnlocked && (
                              <button
                                type="button"
                                className="ws-inline-link"
                                disabled={checkingPayment}
                                onClick={handleCheckPaymentStatus}
                              >
                                <RotateCcw size={12} />{' '}
                                {checkingPayment ? 'Memeriksa...' : 'Sudah bayar? Cek status'}
                              </button>
                            )}
                          </div>
                        </section>
                      );
                    })()}

                    {/* Compact Study Material PDF Card */}
                    <section className="ws-panel ws-bonus-card">
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                        <span
                          className="ws-metric-icon is-cobalt"
                          style={{ width: '34px', height: '34px', flexShrink: 0 }}
                        >
                          <Gift size={17} />
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: '15px' }}>Modul Rangkuman PDF SKD</strong>
                            <span className="tag tag-emerald mono">
                              {studyMaterials.filter((m) => m.unlocked).length}/
                              {studyMaterials.length || 3} Terbuka
                            </span>
                          </div>
                          <p style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', marginTop: '3px' }}>
                            Pelajari materi ringkas TWK, TIU & TKP. Ajak teman latihan gratis untuk
                            membuka seluruh modul.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-subtle btn-sm"
                        onClick={() => setTab('materials')}
                        style={{ alignSelf: 'flex-start' }}
                      >
                        <FileText size={14} /> Buka Modul PDF <ChevronRight size={13} />
                      </button>
                    </section>
                  </div>
                </div>
              </motion.div>
            )}

            {/* ==============================================================
                TAB 2: CATALOG
               ============================================================== */}
            {tab === 'catalog' && (
              <motion.div
                key="tab-catalog"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}
              >
                <div className="ws-catalog-controls">
                  <div className="ws-chip-scroll">
                    {[{ id: 'semua', name: 'Semua' }, ...CATEGORIES].map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCatFilter(c.id)}
                        className={`btn btn-sm ${catFilter === c.id ? 'btn-primary' : 'btn-subtle'}`}
                      >
                        {c.short || c.name}
                      </button>
                    ))}
                  </div>

                  <div className="ws-search-group">
                    <div className="ws-search-box">
                      <Search
                        size={15}
                        style={{
                          position: 'absolute',
                          left: '12px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          color: 'var(--ink-muted)',
                        }}
                      />
                      <input
                        type="search"
                        className="input"
                        placeholder="Cari judul paket..."
                        aria-label="Cari judul paket tryout"
                        value={searchQ}
                        onChange={(e) => setSearchQ(e.target.value)}
                        style={{ paddingLeft: '36px', minHeight: '40px' }}
                      />
                    </div>

                    <select
                      className="select"
                      aria-label="Filter status akses"
                      value={accessFilter}
                      onChange={(e) => setAccessFilter(e.target.value)}
                      style={{ width: 'auto', minHeight: '40px', padding: '6px 12px' }}
                    >
                      <option value="semua">Semua Status</option>
                      <option value="terbuka">Sudah Terbuka</option>
                      <option value="berbayar">Paket Berbayar</option>
                      <option value="gratis">Paket Gratis</option>
                      <option value="segera">Segera Hadir</option>
                      <option value="selesai">Pernah Dikerjakan</option>
                    </select>

                    {catalog.some((t) => !t.is_free) && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={checkingPayment}
                        onClick={handleCheckPaymentStatus}
                        style={{ minHeight: '40px', flexShrink: 0 }}
                      >
                        <RotateCcw size={14} />{' '}
                        {checkingPayment ? 'Memeriksa...' : 'Cek Pembayaran'}
                      </button>
                    )}
                  </div>
                </div>

                {filteredCatalog.length === 0 ? (
                  <div className="ws-panel" style={{ textAlign: 'center', padding: '42px 24px' }}>
                    <h3 style={{ fontSize: '18px', fontWeight: 800 }}>Tidak ada paket yang cocok</h3>
                    <p style={{ color: 'var(--ink-secondary)', marginTop: '6px' }}>
                      Ubah kata kunci pencarian atau reset filter kategori untuk melihat paket lainnya.
                    </p>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ marginTop: '16px' }}
                      onClick={() => {
                        setCatFilter('semua');
                        setAccessFilter('semua');
                        setSearchQ('');
                      }}
                    >
                      Tampilkan Semua Paket
                    </button>
                  </div>
                ) : (
                  <div className="ws-tryout-grid">
                    {filteredCatalog.map((t) => {
                      const isSoon = Boolean(t.is_coming_soon);
                      const isRunning = !isSoon && openAttempt?.tryout_id === t.id;
                      const unlockedReal = isUnlockedForStudent(t);
                      const linkedProd = !isSoon
                        ? paymentProducts.find((p) => p.tryout_id === t.id)
                        : null;

                      return (
                        <article
                          key={t.id}
                          className={`ws-tryout-card ${isSoon ? 'is-coming-soon' : ''}`}
                        >
                          <div
                            className="nx-banner-head is-compact"
                            style={{ backgroundImage: `url(${resolveTryoutBanner(t)})` }}
                          >
                            <div className="nx-banner-content">
                              <div className="nx-banner-badges">
                                <span className="tag tag-cobalt mono">{categoryLabel(t.category)}</span>
                                <span
                                  className={`tag ${
                                    t.difficulty === 'Sulit'
                                      ? 'tag-crimson'
                                      : t.difficulty === 'Mudah'
                                      ? 'tag-emerald'
                                      : 'tag-amber'
                                  }`}
                                >
                                  {t.difficulty}
                                </span>
                                {isSoon ? (
                                  <span className="tag tag-neutral">
                                    <Clock size={11} /> Segera Hadir
                                  </span>
                                ) : t.is_free ? (
                                  <span className="tag tag-emerald">Gratis</span>
                                ) : unlockedReal ? (
                                  <span className="tag tag-emerald">Aktif</span>
                                ) : (
                                  <span className="tag tag-amber">
                                    <Lock size={11} />{' '}
                                    {linkedProd
                                      ? `Rp ${Number(linkedProd.price_idr || 0).toLocaleString('id-ID')}`
                                      : 'Berbayar'}
                                  </span>
                                )}
                              </div>
                              <h3 className="nx-banner-title" style={{ fontSize: '17px' }}>
                                {t.title}
                              </h3>
                            </div>
                          </div>

                          <div className="ws-tryout-body">
                            {t.subtitle && (
                              <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
                                {t.subtitle}
                              </p>
                            )}

                          <div className="ws-tryout-specs">
                            <span className="mono">{t.question_count} Soal</span>
                            <span>•</span>
                            <span className="mono">{t.duration_minutes} Menit</span>
                            <span>•</span>
                            <span>
                              Mode{' '}
                              {t.scoring_mode === 'skd'
                                ? 'CAT SKD'
                                : t.scoring_mode === 'irt'
                                ? 'Skala 1000'
                                : 'Standar'}
                            </span>
                          </div>

                          <div
                            style={{
                              marginTop: 'auto',
                              paddingTop: '6px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '8px',
                              flexWrap: 'wrap',
                            }}
                          >
                            {isSoon ? (
                              <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                                Dalam penyusunan soal
                              </span>
                            ) : t.best_score != null ? (
                              <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--emerald)' }}>
                                Skor Terbaik: <span className="mono">{t.best_score}</span>
                              </span>
                            ) : (
                              <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                                {unlockedReal ? 'Belum dikerjakan' : 'Terkunci · Akses Berbayar'}
                              </span>
                            )}

                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                              {!isSoon && !unlockedReal && isStaff && !isRunning && (
                                <button
                                  type="button"
                                  className="btn btn-subtle btn-sm"
                                  title="Pratinjau ruang ujian khusus Admin"
                                  onClick={() => handleLaunchTryout(t, { forceStaffPreview: true })}
                                >
                                  Uji Soal
                                </button>
                              )}

                              {isSoon ? (
                                <button
                                  type="button"
                                  className="btn btn-subtle btn-sm"
                                  disabled
                                >
                                  <Clock size={13} /> Segera Hadir
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className={`btn btn-sm ${
                                    isRunning
                                      ? 'btn-accent'
                                      : unlockedReal
                                      ? 'btn-primary'
                                      : 'btn-outline'
                                  }`}
                                  onClick={() => handleLaunchTryout(t)}
                                >
                                  {isRunning ? (
                                    <>
                                      <Clock size={14} /> Lanjutkan
                                    </>
                                  ) : !unlockedReal ? (
                                    <>
                                      <Lock size={14} /> {linkedProd ? 'Beli Paket' : 'Buka Akses'}
                                    </>
                                  ) : t.attempt_count > 0 ? (
                                    <>
                                      <RotateCcw size={14} /> Ulangi
                                    </>
                                  ) : (
                                    <>
                                      <Play size={13} fill="currentColor" /> Mulai
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}

            {/* ==============================================================
                TAB 3: HISTORY & PEMBAHASAN
               ============================================================== */}
            {tab === 'history' && (
              <motion.div
                key="tab-history"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
              >
                {attempts.length === 0 ? (
                  <div className="ws-panel" style={{ padding: '36px 24px' }}>
                    <h3 style={{ fontSize: '19px', fontWeight: 800 }}>Belum ada riwayat pengerjaan</h3>
                    <p style={{ marginTop: '6px', color: 'var(--ink-secondary)', maxWidth: '52ch' }}>
                      Selesaikan satu paket simulasi terlebih dahulu untuk membuka rincian skor per
                      subtes, analisis passing grade, dan pembahasan lengkap tiap nomor soal.
                    </p>
                    <button
                      type="button"
                      className="btn btn-accent"
                      style={{ marginTop: '16px' }}
                      onClick={() => setTab('catalog')}
                    >
                      Pilih Paket Tryout
                    </button>
                  </div>
                ) : (
                  <div className="ws-list">
                    {attempts.map((att) => {
                      const isSkd = att.tryouts?.scoring_mode === 'skd' && att.section_scores;
                      const skdEval = isSkd
                        ? evaluateSkdAttempt(att.section_scores, activeFormationRule)
                        : null;
                      const catTryout = catalog.find((t) => t.id === att.tryout_id);

                      return (
                        <article key={att.id} className="ws-list-row">
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: '620px' }}>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                              <span className="tag tag-cobalt mono">
                                {categoryLabel(att.tryouts?.category)}
                              </span>
                              {skdEval && (
                                <span className={`tag ${skdEval.pass ? 'tag-emerald' : 'tag-crimson'}`}>
                                  {skdEval.pass ? 'Memenuhi Passing Grade' : 'Belum Memenuhi PG'}
                                </span>
                              )}
                              <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                                {new Date(att.finished_at).toLocaleString('id-ID')} · Durasi{' '}
                                {formatDuration(att.duration_seconds)}
                              </span>
                            </div>

                            <h3 style={{ fontSize: '17px', fontWeight: 800 }}>
                              {att.tryouts?.title || 'Paket Tryout'}
                            </h3>

                            {att.section_scores && (
                              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                {Object.entries(att.section_scores).map(([sec, obj]) => (
                                  <span key={sec} className="tag tag-neutral mono">
                                    {sec}: {obj.score}/{obj.max}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="ws-history-right">
                            <div>
                              <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)', display: 'block' }}>
                                SKOR AKHIR
                              </span>
                              <strong className="mono" style={{ fontSize: '25px' }}>
                                {att.score}
                                {att.max_score ? (
                                  <span style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
                                    /{att.max_score}
                                  </span>
                                ) : null}
                              </strong>
                            </div>

                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => onOpenReview(att)}
                              >
                                Bedah Pembahasan
                              </button>
                              {catTryout && (
                                <button
                                  type="button"
                                  className="btn btn-subtle btn-sm"
                                  onClick={() => handleLaunchTryout(catTryout)}
                                >
                                  <RotateCcw size={14} /> Ulangi
                                </button>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}

            {/* ==============================================================
                TAB 4: LEADERBOARD
               ============================================================== */}
            {tab === 'leaderboard' && (
              <motion.div
                key="tab-leaderboard"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}
              >
                <div className="ws-catalog-controls">
                  <div>
                    <p style={{ color: 'var(--ink-secondary)', fontSize: '14px' }}>
                      Menampilkan skor tertinggi tiap peserta. Jika skor seri, durasi pengerjaan
                      lebih cepat menempati peringkat lebih atas.
                    </p>
                  </div>

                  <div className="ws-search-group">
                    <select
                      className="select"
                      aria-label="Filter paket pada papan peringkat"
                      value={rankTryoutId}
                      onChange={(e) => setRankTryoutId(e.target.value)}
                      style={{ width: 'auto', minHeight: '40px' }}
                    >
                      <option value="semua">Semua Paket Tryout</option>
                      {catalog
                        .filter((t) => !t.is_coming_soon)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                    </select>

                    {isStaff && shownLeaderboard.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => {
                          const title =
                            rankTryoutId === 'semua'
                              ? 'Semua-Tryout'
                              : catalog.find((t) => String(t.id) === String(rankTryoutId))?.title ||
                                'Tryout';
                          exportLeaderboardToExcel(title, shownLeaderboard, passingGrades);
                          notify.success('File Excel peringkat berhasil diunduh.');
                        }}
                      >
                        <FileSpreadsheet size={15} /> Unduh Excel
                      </button>
                    )}
                  </div>
                </div>

                {shownLeaderboard.length === 0 ? (
                  <div className="ws-panel">
                    <p style={{ color: 'var(--ink-secondary)' }}>
                      Belum ada peserta yang menyelesaikan paket ini. Jadilah yang pertama!
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Desktop Table (> 820px) */}
                    <div className="ws-table-wrap ws-rank-desktop">
                      <table className="ws-table">
                        <thead>
                          <tr>
                            <th>Peringkat</th>
                            <th>Peserta</th>
                            <th>Paket Simulasi</th>
                            <th>Rincian Subtes</th>
                            <th>Durasi</th>
                            <th>Skor</th>
                            {isStaff && <th>Aksi</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {shownLeaderboard.map((row, idx) => {
                            const isMe = row.user_id === session?.user?.id;
                            return (
                              <tr key={row.attempt_id} className={isMe ? 'is-me' : ''}>
                                <td className="mono" style={{ fontWeight: 800 }}>
                                  #{String(idx + 1).padStart(2, '0')}
                                </td>
                                <td>
                                  <strong>{row.full_name}</strong>
                                  {isMe && (
                                    <span className="tag tag-accent" style={{ marginLeft: '8px' }}>
                                      Kamu
                                    </span>
                                  )}
                                </td>
                                <td style={{ color: 'var(--ink-secondary)', maxWidth: '260px' }}>
                                  {row.tryout_title}
                                </td>
                                <td>
                                  {row.section_scores ? (
                                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                      {Object.entries(row.section_scores).map(([k, v]) => (
                                        <span key={k} className="tag tag-neutral mono" style={{ fontSize: '11px' }}>
                                          {k} {v.score}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span style={{ color: 'var(--ink-muted)' }}>
                                      Benar {row.correct_count}
                                    </span>
                                  )}
                                </td>
                                <td className="mono" style={{ color: 'var(--ink-secondary)' }}>
                                  {formatDuration(row.duration_seconds)}
                                </td>
                                <td>
                                  <strong className="mono" style={{ fontSize: '17px' }}>
                                    {row.score}
                                  </strong>
                                </td>
                                {isStaff && (
                                  <td>
                                    <button
                                      type="button"
                                      className="btn btn-danger btn-sm"
                                      aria-label={`Hapus hasil ${row.full_name}`}
                                      onClick={() => handleDeleteRankRow(row)}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Leaderboard Cards (<= 820px) */}
                    <div className="ws-rank-mobile">
                      {shownLeaderboard.map((row, idx) => {
                        const isMe = row.user_id === session?.user?.id;
                        return (
                          <article
                            key={row.attempt_id}
                            className="ws-panel"
                            style={{
                              padding: '15px 16px',
                              borderColor: isMe ? 'var(--accent)' : undefined,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '10px',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                              <div>
                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '3px' }}>
                                  <span className="tag tag-neutral mono">
                                    #{String(idx + 1).padStart(2, '0')}
                                  </span>
                                  {isMe && <span className="tag tag-accent">Kamu</span>}
                                  <span className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                                    {formatDuration(row.duration_seconds)}
                                  </span>
                                </div>
                                <strong style={{ fontSize: '15.5px', display: 'block' }}>
                                  {row.full_name}
                                </strong>
                                <span style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                                  {row.tryout_title}
                                </span>
                              </div>

                              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                <span style={{ fontSize: '10.5px', color: 'var(--ink-muted)', display: 'block' }}>
                                  SKOR
                                </span>
                                <strong className="mono" style={{ fontSize: '22px' }}>
                                  {row.score}
                                </strong>
                              </div>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              {row.section_scores ? (
                                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                  {Object.entries(row.section_scores).map(([k, v]) => (
                                    <span key={k} className="tag tag-neutral mono" style={{ fontSize: '11px' }}>
                                      {k} {v.score}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                                  Benar {row.correct_count} soal
                                </span>
                              )}

                              {isStaff && (
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  onClick={() => handleDeleteRankRow(row)}
                                >
                                  <Trash2 size={13} /> Hapus
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </>
                )}
              </motion.div>
            )}

            {/* ==============================================================
                TAB 5: MATERI PDF & PROGRAM REFERRAL (OPSI A)
               ============================================================== */}
            {tab === 'materials' && (
              <motion.div
                key="tab-materials"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}
              >
                {(() => {
                  const refCode = referralSummary?.referral_code || '';
                  const refLink = buildReferralLink(refCode);
                  const qCount = Number(referralSummary?.qualified_count || 0);
                  const regCount = Number(referralSummary?.registered_count || 0);
                  const refItems = referralSummary?.items || [];
                  const shareMsg = `Yuk coba simulasi Tryout SKD CPNS gratis di Nexora! Ada pembahasan rinci per soal, skor CAT BKN, & hitung passing grade resmi. Daftar lewat link undanganku ini:\n${refLink}`;

                  return (
                    <>
                      <div>
                        <button
                          type="button"
                          className="btn btn-subtle btn-sm"
                          onClick={() => setTab('overview')}
                        >
                          <ChevronLeft size={15} /> Kembali ke Ringkasan
                        </button>
                      </div>

                      {/* Hero Referral & Link Undangan */}
                      <section className="ws-panel ws-panel-strong ws-ref-hero">
                        <div
                          className="nx-banner-head"
                          style={{ backgroundImage: 'url(/banners/banner-referral-gift.jpg)' }}
                        >
                          <div className="nx-banner-content">
                            <span className="tag tag-accent mono">
                              AJAK TEMAN · BONUS PDF
                            </span>
                            <h2 className="nx-banner-title" style={{ fontSize: 'clamp(17.5px, 2.2vw, 21px)' }}>
                              Bagikan Link & Buka PDF Materi SKD CPNS
                            </h2>
                          </div>
                        </div>

                        <div className="ws-ref-hero-body">
                          <p style={{ color: 'var(--ink-secondary)', fontSize: '13.5px', maxWidth: '66ch' }}>
                            Teman yang mendaftar lewat link kamu otomatis tercatat tanpa mengisi kode manual. Begitu mereka <strong>menyelesaikan minimal 1 Tryout Gratis</strong>, akses PDF materi langsung terbuka otomatis!
                          </p>

                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <span className="tag tag-emerald mono">
                              {qCount} Teman Aktif (Selesai Tryout)
                            </span>
                            {regCount > 0 && (
                              <span className="tag tag-amber mono">
                                {regCount} Menunggu Tryout
                              </span>
                            )}
                          </div>

                        <div
                          style={{
                            display: 'flex',
                            gap: '8px',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            padding: '10px 12px',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg-subtle)',
                            border: '1px solid var(--line)',
                          }}
                        >
                          <code
                            className="mono"
                            style={{ fontSize: '12.5px', fontWeight: 700, flex: '1 1 160px', minWidth: 0, wordBreak: 'break-all' }}
                          >
                            {refLink}
                          </code>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(refLink);
                                notify.success('Link referral disalin!');
                              } catch {
                                notify.info('Salin manual link: ' + refLink);
                              }
                            }}
                          >
                            <Copy size={13} /> Salin Link
                          </button>
                          <a
                            href={`https://wa.me/?text=${encodeURIComponent(shareMsg)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-accent btn-sm"
                          >
                            <Share2 size={13} /> Bagikan ke WA
                          </a>
                        </div>
                        </div>
                      </section>

                      {/* Daftar Bonus PDF Materi */}
                      <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <h3 style={{ fontSize: '18px', fontWeight: 800 }}>
                            Daftar Bonus PDF Rangkuman Materi ({studyMaterials.filter((m) => m.unlocked).length}/{studyMaterials.length} Terbuka)
                          </h3>
                          <button
                            type="button"
                            className="btn btn-subtle btn-sm"
                            onClick={onRefreshAll}
                          >
                            <RotateCcw size={13} /> Segarkan Status
                          </button>
                        </div>

                        {studyMaterials.length === 0 ? (
                          <div className="ws-panel" style={{ color: 'var(--ink-secondary)', fontSize: '14px' }}>
                            Belum ada bonus PDF materi yang ditambahkan oleh Admin.
                          </div>
                        ) : (
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))',
                              gap: '14px',
                            }}
                          >
                            {studyMaterials.map((mat) => {
                              const hasFile = Boolean((mat.file_url || '').trim());
                              return (
                                <article
                                  key={mat.id}
                                  className="ws-panel"
                                  style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
                                >
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                    <span className="tag tag-cobalt mono">
                                      {categoryLabel(mat.category)}
                                    </span>
                                    {mat.unlocked ? (
                                      <span className="tag tag-emerald">
                                        <CheckCircle2 size={12} /> Terbuka
                                      </span>
                                    ) : (
                                      <span className="tag tag-amber">
                                        <Lock size={12} /> Perlu {mat.required_referrals} Teman Aktif
                                      </span>
                                    )}
                                  </div>

                                  <div>
                                    <strong style={{ fontSize: '16px', display: 'block', lineHeight: 1.35 }}>
                                      {mat.title}
                                    </strong>
                                    {mat.description && (
                                      <p style={{ marginTop: '5px', fontSize: '13px', color: 'var(--ink-secondary)' }}>
                                        {mat.description}
                                      </p>
                                    )}
                                  </div>

                                  <div style={{ marginTop: 'auto', paddingTop: '6px' }}>
                                    {mat.unlocked ? (
                                      hasFile ? (
                                        <a
                                          href={mat.file_url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="btn btn-primary btn-sm"
                                          style={{ width: '100%' }}
                                        >
                                          <FileText size={14} /> Buka / Unduh PDF <ArrowUpRight size={14} />
                                        </a>
                                      ) : (
                                        <div
                                          style={{
                                            padding: '8px 10px',
                                            borderRadius: 'var(--radius-xs)',
                                            background: 'var(--bg-subtle)',
                                            fontSize: '12.5px',
                                            color: 'var(--ink-muted)',
                                          }}
                                        >
                                          Akses kamu sudah terbuka! Admin sedang melampirkan tautan file PDF ini.
                                        </div>
                                      )
                                    ) : (
                                      <a
                                        href={`https://wa.me/?text=${encodeURIComponent(shareMsg)}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="btn btn-outline btn-sm"
                                        style={{ width: '100%' }}
                                      >
                                        <Share2 size={14} /> Ajak {Math.max(1, (mat.required_referrals || 1) - qCount)} Teman Lagi
                                      </a>
                                    )}
                                  </div>
                                </article>
                              );
                            })}
                          </div>
                        )}
                      </section>

                      {/* Riwayat Teman yang Mendaftar Lewat Link Kamu */}
                      <section className="ws-panel" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <h3 style={{ fontSize: '16.5px', fontWeight: 800 }}>
                          Teman yang Terhubung Lewat Undanganmu ({refItems.length})
                        </h3>
                        {refItems.length === 0 ? (
                          <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
                            Belum ada teman yang mendaftar lewat link undanganmu. Bagikan hasil tryout gratis ke WhatsApp agar temanmu ikut mencoba!
                          </p>
                        ) : (
                          <ul style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {refItems.map((it) => (
                              <li
                                key={it.id}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: '10px',
                                  flexWrap: 'wrap',
                                  padding: '10px 12px',
                                  borderRadius: 'var(--radius-sm)',
                                  background: 'var(--bg-subtle)',
                                }}
                              >
                                <div>
                                  <strong style={{ fontSize: '14px', display: 'block' }}>
                                    {it.full_name}
                                  </strong>
                                  <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                                    Daftar {formatDate(it.created_at)}
                                    {it.qualified_at ? ` · Selesai Tryout ${formatDate(it.qualified_at)}` : ''}
                                  </span>
                                </div>
                                {it.status === 'qualified' ? (
                                  <span className="tag tag-emerald">Aktif ✓ (Selesai Tryout)</span>
                                ) : (
                                  <span className="tag tag-amber">Menunggu Selesai Tryout Gratis</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    </>
                  );
                })()}
              </motion.div>
            )}

            {/* ==============================================================
                TAB 6: PROFILE & FORMATION
               ============================================================== */}
            {tab === 'profile' && (
              <motion.div
                key="tab-profile"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                style={{ maxWidth: '620px' }}
              >
                <form className="ws-panel" onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px', paddingBottom: '16px', borderBottom: '1px solid var(--line)' }}>
                    <div
                      style={{
                        width: '54px',
                        height: '54px',
                        borderRadius: '50%',
                        background: 'var(--ink-primary)',
                        color: 'var(--ink-invert)',
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: '22px',
                        fontWeight: 800,
                      }}
                    >
                      {displayName.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <strong style={{ fontSize: '18px', display: 'block' }}>{displayName}</strong>
                      <span style={{ fontSize: '13.5px', color: 'var(--ink-muted)' }}>
                        {session?.user?.email} · Peran:{' '}
                        {profile?.role === 'admin'
                          ? 'Administrator'
                          : profile?.role === 'coadmin'
                          ? 'Co-Admin'
                          : 'Peserta'}
                      </span>
                    </div>
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="prof-name">
                      Nama Lengkap Peserta
                    </label>
                    <input
                      id="prof-name"
                      type="text"
                      className="input"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      required
                    />
                    <span className="field-hint">
                      Nama ini yang ditampilkan pada papan peringkat dan sertifikat evaluasi Excel.
                    </span>
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="prof-target">
                      Fokus Target Seleksi Utama
                    </label>
                    <select
                      id="prof-target"
                      className="select"
                      value={editTarget}
                      onChange={(e) => setEditTarget(e.target.value)}
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} — {c.desc}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="prof-formation">
                      Kategori Formasi Passing Grade SKD CPNS
                    </label>
                    <select
                      id="prof-formation"
                      className="select"
                      value={editFormation}
                      onChange={(e) => setEditFormation(e.target.value)}
                    >
                      {Object.values(passingGrades || {})
                        .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
                        .map((rule) => (
                          <option key={rule.formation_type} value={rule.formation_type}>
                            {rule.label}
                          </option>
                        ))}
                    </select>
                    <span className="field-hint">
                      Digunakan untuk menentukan kelulusan ambang batas pada seluruh simulasi SKD
                      CPNS dan Kedinasan.
                    </span>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                    <button type="submit" className="btn btn-primary" disabled={savingProfile}>
                      {savingProfile ? 'Menyimpan...' : 'Simpan Pengaturan Profil'}
                    </button>
                  </div>
                </form>

                {/* Active Paid Packages & Payment Sync */}
                <section className="ws-panel" style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <h3 style={{ fontSize: '17px', fontWeight: 800 }}>Paket Berbayar Aktif</h3>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={checkingPayment}
                      onClick={handleCheckPaymentStatus}
                    >
                      <RotateCcw size={13} />{' '}
                      {checkingPayment ? 'Memeriksa...' : 'Cek Status Pembayaran'}
                    </button>
                  </div>

                  {entitlements.length === 0 ? (
                    <p style={{ color: 'var(--ink-secondary)', fontSize: '13.5px' }}>
                      Belum ada paket berbayar aktif di akun ini. Paket gratis tetap bisa dikerjakan kapan saja, dan pembelian paket berbayar langsung terbuka dari menu <strong>Katalog Tryout</strong>.
                    </p>
                  ) : (
                    <ul style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {entitlements.map((ent) => (
                        <li
                          key={ent.id || ent.scope}
                          style={{
                            padding: '10px 12px',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg-subtle)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '10px',
                          }}
                        >
                          <div>
                            <strong style={{ display: 'block', fontSize: '14px' }}>
                              {scopeLabel(ent.scope, catalog)}
                            </strong>
                            <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                              Berlaku sampai {formatDate(ent.expires_at)}
                            </span>
                          </div>
                          <span className="tag tag-emerald mono">
                            <CheckCircle2 size={12} /> {daysLeft(ent.expires_at)} hari
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                    Kendala pembayaran? Hubungi WhatsApp admin di{' '}
                    <a
                      href={buildWaUrl(
                        `Halo Admin Nexora, saya butuh bantuan akun (${session?.user?.email}).`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: 'var(--cobalt)', fontWeight: 700 }}
                    >
                      {ADMIN_WA_DISPLAY}
                    </a>
                    .
                  </p>
                </section>

                {/* Session & Sign Out Card (Essential on mobile without redundant drawer) */}
                <section
                  className="ws-panel"
                  style={{
                    marginTop: '16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <strong style={{ fontSize: '15px', display: 'block' }}>Sesi Akun</strong>
                    <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                      Masuk sebagai {session?.user?.email}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {isStaff && (
                      <button
                        type="button"
                        className="btn btn-subtle btn-sm"
                        onClick={onOpenAdmin}
                      >
                        <Shield size={14} /> Admin Studio
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={onSignOut}
                    >
                      <LogOut size={14} /> Keluar Akun
                    </button>
                  </div>
                </section>
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* Mobile Bottom Tab Bar (4 Core Learning Tabs) */}
        <nav className="ws-bottom-nav" aria-label="Navigasi cepat mobile">
          {[
            { id: 'overview', label: 'Ringkasan', icon: LayoutDashboard },
            { id: 'catalog', label: 'Katalog', icon: BookOpen },
            { id: 'history', label: 'Evaluasi', icon: History },
            { id: 'leaderboard', label: 'Peringkat', icon: Trophy },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`ws-bnav-btn ${active ? 'is-active' : ''}`}
                onClick={() => switchNav(item.id)}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <LynkCheckoutModal
        product={checkoutProd}
        userEmail={session?.user?.email || ''}
        onClose={() => setCheckoutProd(null)}
      />
    </div>
  );
}
