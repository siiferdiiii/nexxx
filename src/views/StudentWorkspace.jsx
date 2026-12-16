import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard,
  BookOpen,
  History,
  Trophy,
  Ticket,
  UserCog,
  Shield,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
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
  redeemVoucher,
  updateMyProfile,
  adminDeleteAttempt,
  isDemoModeActive,
  quickDemoLogin,
  resetDemoDatabase,
  claimPendingOrders,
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
      { id: 'voucher', label: 'Beli Paket & Voucher', icon: Ticket },
      { id: 'materials', label: 'Materi PDF & Referral', icon: Gift },
      { id: 'profile', label: 'Profil & Formasi', icon: UserCog },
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
  const [mobileMenu, setMobileMenu] = useState(false);

  // Catalog filters
  const [catFilter, setCatFilter] = useState('semua');
  const [accessFilter, setAccessFilter] = useState('semua');
  const [searchQ, setSearchQ] = useState('');

  // Leaderboard filter
  const [rankTryoutId, setRankTryoutId] = useState('semua');

  // Voucher & Checkout state
  const [voucherCode, setVoucherCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);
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

  useEffect(() => {
    if (!mobileMenu) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setMobileMenu(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenu]);

  const isStaff = profile?.role === 'admin' || profile?.role === 'coadmin';
  const demoMode = isDemoModeActive();
  const displayName = profile?.full_name || session?.user?.email || 'Peserta';
  const activeFormationRule =
    passingGrades?.[profile?.formation_type || 'umum'] || passingGrades?.umum;

  // Status akses peserta sebenarnya (tanpa bypass admin, agar tampilan katalog 100% akurat!)
  const isUnlockedForStudent = useCallback(
    (t) => {
      if (!t) return false;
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

  // Recommended next tryout
  const recommendedTryout = useMemo(() => {
    if (openAttempt) {
      return catalog.find((t) => t.id === openAttempt.tryout_id) || catalog[0] || null;
    }
    const preferred = catalog.find(
      (t) =>
        isUnlockedForStudent(t) &&
        t.attempt_count === 0 &&
        t.category === (profile?.target_exam || 'cpns')
    );
    if (preferred) return preferred;
    return (
      catalog.find((t) => isUnlockedForStudent(t) && t.attempt_count === 0) ||
      catalog[0] ||
      null
    );
  }, [catalog, openAttempt, profile, isUnlockedForStudent]);

  // Filtered catalog
  const filteredCatalog = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return catalog.filter((t) => {
      const unlockedReal = isUnlockedForStudent(t);
      if (catFilter !== 'semua' && t.category !== catFilter) return false;
      if (accessFilter === 'gratis' && !t.is_free) return false;
      if (accessFilter === 'terbuka' && !unlockedReal) return false;
      if (accessFilter === 'berbayar' && t.is_free) return false;
      if (accessFilter === 'selesai' && t.attempt_count === 0) return false;
      if (q && !(t.title + ' ' + (t.subtitle || '')).toLowerCase().includes(q)) return false;
      return true;
    });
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

  const handleLaunchTryout = (tryout, { forceStaffPreview = false } = {}) => {
    if (!isUnlockedForStudent(tryout) && !(forceStaffPreview && isStaff)) {
      const linkedProd = paymentProducts.find((p) => p.tryout_id === tryout.id);
      if (linkedProd && (linkedProd.checkout_url || '').trim()) {
        setCheckoutProd(linkedProd);
        return;
      }
      notify.info('Paket ini berbayar. Pilih paket atau tukarkan kode voucher untuk membuka akses.');
      setTab('voucher');
      return;
    }
    // Panggil sinkron tepat saat klik agar browser HP otomatis masuk mode Fullscreen (tanpa header browser)
    if (isMobileViewport()) {
      enterFullscreenSync();
    }
    onStartTryout(tryout);
  };

  const handleRedeem = async (e) => {
    e.preventDefault();
    if (!voucherCode.trim()) return;
    setRedeeming(true);
    try {
      const res = await redeemVoucher(session.user.id, voucherCode);
      if (!res.ok) {
        notify.error(res.message || 'Kode voucher tidak valid.');
      } else {
        notify.success(
          `Voucher aktif! Akses ${scopeLabel(res.scope, catalog)} berlaku sampai ${formatDate(res.expires_at)}.`
        );
        setVoucherCode('');
        await onRefreshAll();
      }
    } catch (err) {
      notify.error(err.message || 'Gagal menukarkan kode voucher.');
    } finally {
      setRedeeming(false);
    }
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
      description: 'Seluruh progres, soal tambahan, dan voucher baru di penyimpanan lokal akan dikembalikan ke data bawaan.',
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
    setMobileMenu(false);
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
            onClick={() => {
              setMobileMenu(false);
              onOpenAdmin();
            }}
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

      {/* Mobile Navigation Sheet */}
      <AnimatePresence>
        {mobileMenu && (
          <motion.div
            className="ws-mobile-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileMenu(false)}
          >
            <motion.aside
              className="ws-mobile-sheet"
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', stiffness: 400, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <BrandLogo size={36} />
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  aria-label="Tutup menu"
                  onClick={() => setMobileMenu(false)}
                >
                  <X size={17} />
                </button>
              </div>

              {renderNavItems(false)}

              <div className="ws-sidebar-foot">
                <strong style={{ fontSize: '13.5px' }}>{displayName}</strong>
                <button type="button" className="btn btn-subtle btn-sm" onClick={onSignOut}>
                  <LogOut size={15} /> Keluar Akun
                </button>
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="ws-main-wrap">
        {/* Sandbox Mode Bar (Helpful for instant testing of both roles!) */}
        {demoMode && (
          <div className="ws-demo-banner">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Sparkles size={14} style={{ color: 'var(--accent)' }} />
              <strong>Mode Sandbox Lokal Aktif:</strong> seluruh jawaban, paket baru, dan voucher tersimpan di browser ini.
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              className="btn btn-subtle btn-sm ws-mobile-menu-btn"
              aria-label="Buka menu navigasi"
              onClick={() => setMobileMenu(true)}
            >
              <Menu size={18} />
            </button>
            <div>
              <h1 style={{ fontSize: 'clamp(19px, 2.2vw, 24px)', fontWeight: 800, letterSpacing: '-0.025em' }}>
                {tab === 'overview' && `Halo, ${displayName.split(' ')[0]}`}
                {tab === 'catalog' && 'Katalog Paket Simulasi'}
                {tab === 'history' && 'Evaluasi & Pembahasan'}
                {tab === 'leaderboard' && 'Papan Peringkat Peserta'}
                {tab === 'voucher' && 'Beli Paket & Tukar Voucher'}
                {tab === 'materials' && 'Materi PDF & Program Referral'}
                {tab === 'profile' && 'Profil & Acuan Formasi'}
              </h1>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <ThemeToggleButton compact />
            <button
              type="button"
              onClick={() => setTab('profile')}
              aria-label="Buka profil pengguna"
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '50%',
                border: '1.5px solid var(--line-strong)',
                background: 'var(--bg-subtle)',
                fontWeight: 800,
                fontSize: '14px',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              {displayName.charAt(0).toUpperCase()}
            </button>
          </div>
        </header>

        {/* Page Body */}
        <main className="ws-content">
          <AnimatePresence mode="wait">
            {/* ==============================================================
                TAB 1: OVERVIEW (DECISION-DRIVEN)
               ============================================================== */}
            {tab === 'overview' && (
              <motion.div
                key="tab-overview"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}
              >
                {/* Primary Decision Card: Resume Open Exam OR Start Next Recommended Tryout */}
                {recommendedTryout && (
                  <section className="ws-hero-card">
                    <div className="ws-hero-main">
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                          {openAttempt ? (
                            <span className="tag tag-amber">
                              <Clock size={13} /> SESI UJIAN MASIH BERJALAN
                            </span>
                          ) : (
                            <span className="tag tag-accent">REKOMENDASI LATIHAN BERIKUTNYA</span>
                          )}
                          <span className="tag tag-neutral mono">
                            {categoryLabel(recommendedTryout.category)} · {recommendedTryout.duration_minutes} MENIT
                          </span>
                        </div>

                        <h2 className="ws-hero-title">
                          {recommendedTryout.title}
                        </h2>
                        <p className="ws-hero-desc">
                          {openAttempt
                            ? 'Timer server masih berjalan untuk paket ini. Lanjutkan sekarang sebelum batas waktu berakhir.'
                            : recommendedTryout.subtitle ||
                              `${recommendedTryout.question_count} butir soal siap dikerjakan dengan pembahasan lengkap.`}
                        </p>
                      </div>

                      <div className="ws-hero-actions">
                        <button
                          type="button"
                          className="btn btn-accent btn-lg"
                          onClick={() => handleLaunchTryout(recommendedTryout)}
                        >
                          <Play size={16} fill="currentColor" />
                          {openAttempt
                            ? 'Lanjutkan Ujian'
                            : isUnlockedForStudent(recommendedTryout)
                            ? 'Mulai Simulasi'
                            : 'Beli / Buka Paket'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-lg"
                          onClick={() => setTab('catalog')}
                        >
                          <span className="ws-hide-xs">Semua </span>Paket ({catalog.length})
                        </button>
                      </div>
                    </div>

                    <div className="ws-hero-visual">
                      <img
                        src="/banners/banner-student-study.jpg"
                        alt="Maskot robot Nexora mendampingi persiapan belajar"
                      />
                    </div>
                  </section>
                )}

                {/* Real User Telemetry */}
                <section className="ws-metrics-row" aria-label="Ringkasan capaian">
                  <div className="ws-metric-box">
                    <span className="ws-metric-label">Sesi Selesai</span>
                    <strong className="ws-metric-val">{attempts.length}</strong>
                    <span style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                      {attempts.length > 0
                        ? `Terakhir pada ${formatDate(attempts[0].finished_at)}`
                        : 'Belum ada sesi yang dikumpulkan'}
                    </span>
                  </div>

                  <div className="ws-metric-box">
                    <span className="ws-metric-label">Skor Tertinggi Kamu</span>
                    <strong className="ws-metric-val">
                      {attempts.length > 0 ? Math.max(...attempts.map((a) => a.score)) : '—'}
                    </strong>
                    <span style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                      {myRankPos
                        ? `Peringkat #${myRankPos} dari ${shownLeaderboard.length} sesi terbaik`
                        : 'Kerjakan 1 paket untuk masuk peringkat'}
                    </span>
                  </div>

                  <div className="ws-metric-box">
                    <span className="ws-metric-label">Status Akses Paket</span>
                    <strong className="ws-metric-val" style={{ fontSize: '22px', fontFamily: 'var(--font-sans)' }}>
                      {entitlements.length > 0
                        ? `${entitlements.length} Paket Aktif`
                        : `${catalog.filter((t) => isUnlockedForStudent(t)).length} Paket Terbuka`}
                    </strong>
                    <span style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                      {entitlements.length > 0
                        ? `${scopeLabel(entitlements[0].scope, catalog)} (${daysLeft(entitlements[0].expires_at)} hari lagi)`
                        : `${catalog.filter((t) => t.is_free).length} gratis · ${catalog.filter((t) => !t.is_free).length} paket berbayar`}
                    </span>
                  </div>
                </section>

                {/* Score Progression Chart (only rendered when real attempts exist!) + Access Strip */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
                    gap: '18px',
                  }}
                >
                  <section className="ws-panel">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                      <div>
                        <h3 style={{ fontSize: '17px', fontWeight: 800 }}>
                          Tren Skor 6 Percobaan Terakhir (%)
                        </h3>
                        <p style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
                          Persentase skor terhadap skor maksimal tiap paket
                        </p>
                      </div>
                      {attempts.length > 0 && (
                        <button type="button" className="btn btn-subtle btn-sm" onClick={() => setTab('history')}>
                          Detail
                        </button>
                      )}
                    </div>

                    {attempts.length === 0 ? (
                      <div
                        style={{
                          marginTop: '18px',
                          padding: '22px',
                          borderRadius: 'var(--radius-md)',
                          background: 'var(--bg-subtle)',
                          fontSize: '13.8px',
                          color: 'var(--ink-secondary)',
                        }}
                      >
                        Grafik progres akan muncul otomatis setelah kamu menyelesaikan minimal satu
                        paket tryout.
                      </div>
                    ) : (
                      <div className="ws-spark-bars">
                        {[...attempts]
                          .slice(0, 6)
                          .reverse()
                          .map((att) => {
                            const pct = att.max_score
                              ? Math.round((att.score / att.max_score) * 100)
                              : 50;
                            return (
                              <div key={att.id} className="ws-spark-col">
                                <span className="mono" style={{ fontSize: '11.5px', fontWeight: 700 }}>
                                  {att.score}
                                </span>
                                <motion.div
                                  className="ws-spark-bar"
                                  initial={{ height: 0 }}
                                  animate={{ height: `${Math.max(12, pct)}%` }}
                                  transition={{ duration: 0.45, ease: 'easeOut' }}
                                  title={`${att.tryouts?.title}: ${att.score}/${att.max_score}`}
                                />
                                <span
                                  style={{
                                    fontSize: '11px',
                                    color: 'var(--ink-muted)',
                                    maxWidth: '100%',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {categoryLabel(att.tryouts?.category)}
                                </span>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </section>

                  <section className="ws-panel" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '16px' }}>
                    <div>
                      <h3 style={{ fontSize: '17px', fontWeight: 800 }}>Acuan Passing Grade & Voucher</h3>
                      <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)', marginTop: '6px' }}>
                        Saat ini hasil SKD CPNS kamu dievaluasi menggunakan standar{' '}
                        <strong>{activeFormationRule?.label || 'Formasi Umum'}</strong>.
                      </p>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px' }}>
                        {activeFormationRule?.twk_min != null && (
                          <span className="tag tag-neutral mono">TWK ≥ {activeFormationRule.twk_min}</span>
                        )}
                        {activeFormationRule?.tiu_min != null && (
                          <span className="tag tag-neutral mono">TIU ≥ {activeFormationRule.tiu_min}</span>
                        )}
                        {activeFormationRule?.tkp_min != null && (
                          <span className="tag tag-neutral mono">TKP ≥ {activeFormationRule.tkp_min}</span>
                        )}
                        {activeFormationRule?.total_min != null && (
                          <span className="tag tag-neutral mono">Total ≥ {activeFormationRule.total_min}</span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => setTab('voucher')}>
                        <Ticket size={15} /> Tukar Kode Voucher
                      </button>
                      <button type="button" className="btn btn-subtle btn-sm" onClick={() => setTab('profile')}>
                        Ubah Formasi
                      </button>
                    </div>
                  </section>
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
                      <option value="selesai">Pernah Dikerjakan</option>
                    </select>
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
                      const isRunning = openAttempt?.tryout_id === t.id;
                      const unlockedReal = isUnlockedForStudent(t);
                      const linkedProd = paymentProducts.find((p) => p.tryout_id === t.id);

                      return (
                        <article key={t.id} className="ws-tryout-card">
                          <div className="ws-tryout-meta">
                            <span className="tag tag-cobalt mono">{categoryLabel(t.category)}</span>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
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
                              {t.is_free ? (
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
                          </div>

                          <div>
                            <h3 style={{ fontSize: '18px', fontWeight: 800, lineHeight: 1.3 }}>
                              {t.title}
                            </h3>
                            {t.subtitle && (
                              <p style={{ marginTop: '6px', fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
                                {t.subtitle}
                              </p>
                            )}
                          </div>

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
                            {t.best_score != null ? (
                              <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--emerald)' }}>
                                Skor Terbaik: <span className="mono">{t.best_score}</span>
                              </span>
                            ) : (
                              <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                                {unlockedReal ? 'Belum dikerjakan' : 'Terkunci · Akses Berbayar'}
                              </span>
                            )}

                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                              {!unlockedReal && isStaff && !isRunning && (
                                <button
                                  type="button"
                                  className="btn btn-subtle btn-sm"
                                  title="Pratinjau ruang ujian khusus Admin"
                                  onClick={() => handleLaunchTryout(t, { forceStaffPreview: true })}
                                >
                                  Uji Soal
                                </button>
                              )}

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
                      {catalog.map((t) => (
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
                TAB 5: BELI PAKET OTOMATIS (LYNK.ID) & VOUCHER REDEEM
               ============================================================== */}
            {tab === 'voucher' && (
              <motion.div
                key="tab-voucher"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}
              >
                {/* Automatic Checkout Section */}
                <section className="ws-panel ws-panel-strong" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                    <div>
                      <span className="tag tag-emerald mono" style={{ marginBottom: '6px' }}>
                        PEMBAYARAN OTOMATIS 24 JAM
                      </span>
                      <h2 style={{ fontSize: '21px', fontWeight: 800 }}>
                        Beli Akses Instan (QRIS / E-Wallet / Virtual Account)
                      </h2>
                      <p style={{ marginTop: '4px', color: 'var(--ink-secondary)', fontSize: '13.8px', maxWidth: '64ch' }}>
                        Gunakan email akunmu (<strong className="mono">{session?.user?.email}</strong>) saat mengisi checkout di Lynk.id. Paket langsung terbuka otomatis dalam hitungan detik setelah pembayaran selesai!
                      </p>
                    </div>

                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={checkingPayment}
                      onClick={async () => {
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
                      }}
                    >
                      <RotateCcw size={14} />{' '}
                      {checkingPayment ? 'Memeriksa...' : 'Cek Status Pembayaran'}
                    </button>
                  </div>

                  {paymentProducts.length === 0 ? (
                    <div
                      style={{
                        padding: '16px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-subtle)',
                        color: 'var(--ink-secondary)',
                        fontSize: '14px',
                      }}
                    >
                      Belum ada paket tryout berbayar yang dijual secara otomatis saat ini. Kamu tetap bisa menukarkan kode voucher manual di bawah atau mengerjakan paket gratis di Katalog Tryout.
                    </div>
                  ) : (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 250px), 1fr))',
                        gap: '14px',
                      }}
                    >
                      {paymentProducts.map((prod) => {
                        const hasUrl = Boolean((prod.checkout_url || '').trim());
                        const rupiahVal = 'Rp ' + Number(prod.price_idr || 0).toLocaleString('id-ID');
                        const matchedTryout = catalog.find((t) => t.id === prod.tryout_id);
                        const alreadyActive = matchedTryout
                          ? isUnlockedForStudent(matchedTryout)
                          : entitlements.some(
                              (e) =>
                                e.scope === `tryout:${prod.tryout_id}` ||
                                e.scope === 'all' ||
                                (prod.tryouts?.category && e.scope === prod.tryouts.category)
                            );

                        return (
                          <article
                            key={prod.product_code}
                            style={{
                              padding: '16px',
                              borderRadius: 'var(--radius-md)',
                              border: prod.is_featured
                                ? '1.5px solid var(--line-strong)'
                                : '1px solid var(--line)',
                              background: 'var(--bg-paper)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '10px',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                {prod.tryouts?.category && (
                                  <span className="tag tag-cobalt mono">
                                    {categoryLabel(prod.tryouts.category)}
                                  </span>
                                )}
                                <span className="tag tag-neutral mono">{prod.duration_days} Hari</span>
                              </div>
                              {alreadyActive ? (
                                <span className="tag tag-emerald">Sudah Aktif</span>
                              ) : (
                                prod.is_featured && <span className="tag tag-accent">Utama</span>
                              )}
                            </div>
                            <div>
                              <strong style={{ fontSize: '15.5px', display: 'block', lineHeight: 1.3 }}>
                                {prod.display_name}
                              </strong>
                              {matchedTryout && (
                                <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)', display: 'block', marginTop: '3px' }}>
                                  {matchedTryout.question_count} Soal · {matchedTryout.duration_minutes} Menit
                                </span>
                              )}
                              <strong className="mono" style={{ fontSize: '20px', display: 'block', marginTop: '6px' }}>
                                {rupiahVal}
                              </strong>
                            </div>
                            {alreadyActive ? (
                              <button
                                type="button"
                                className="btn btn-subtle btn-sm"
                                style={{ marginTop: 'auto', width: '100%' }}
                                onClick={() => setTab('catalog')}
                              >
                                Sudah Terbuka · Kerjakan di Katalog
                              </button>
                            ) : hasUrl ? (
                              <button
                                type="button"
                                className={`btn btn-sm ${prod.is_featured ? 'btn-accent' : 'btn-primary'}`}
                                style={{ marginTop: 'auto', width: '100%' }}
                                onClick={() => setCheckoutProd(prod)}
                              >
                                Beli Otomatis <ArrowUpRight size={14} />
                              </button>
                            ) : (
                              <a
                                href={buildWaUrl(
                                  `Halo Admin Nexora, saya mau beli paket "${prod.display_name}" (${rupiahVal}). Email akun saya: ${session?.user?.email}`
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-outline btn-sm"
                                style={{ marginTop: 'auto', width: '100%' }}
                              >
                                Pesan via WhatsApp <ArrowUpRight size={14} />
                              </a>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Manual Voucher & Active Entitlements Grid */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
                    gap: '18px',
                    alignItems: 'start',
                  }}
                >
                  <form className="ws-panel" onSubmit={handleRedeem}>
                    <span className="tag tag-neutral mono" style={{ marginBottom: '8px' }}>
                      KHUSUS VOUCHER / KODE KELAS
                    </span>
                    <h3 style={{ fontSize: '18px', fontWeight: 800 }}>Tukarkan Kode Voucher Manual</h3>
                    <p style={{ marginTop: '4px', color: 'var(--ink-secondary)', fontSize: '13.5px' }}>
                      Khusus untuk kode promo, giveaway, atau pembelian kolektif kelas/bimbel dari admin.
                    </p>

                    <div className="field" style={{ marginTop: '14px' }}>
                      <label className="field-label" htmlFor="voucher-input">
                        Kode Voucher
                      </label>
                      <input
                        id="voucher-input"
                        type="text"
                        className="input mono"
                        placeholder="NXR-XXXX-XXXX"
                        value={voucherCode}
                        onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                        autoComplete="off"
                        spellCheck={false}
                        style={{ fontSize: '16px', letterSpacing: '0.08em', fontWeight: 700 }}
                        required
                      />
                    </div>

                    {demoMode && (
                      <div
                        style={{
                          marginTop: '10px',
                          padding: '8px 10px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-subtle)',
                          fontSize: '12px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <span>Voucher Sandbox:</span>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          {['NXR-CPNS-2026', 'NXR-ALL-VIP'].map((sample) => (
                            <button
                              key={sample}
                              type="button"
                              className="tag tag-cobalt mono"
                              onClick={() => setVoucherCode(sample)}
                            >
                              {sample}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={redeeming}
                      style={{ width: '100%', marginTop: '14px' }}
                    >
                      {redeeming ? 'Memverifikasi Kode...' : 'Tukarkan Kode Voucher'}
                    </button>
                  </form>

                  <section className="ws-panel">
                    <h3 style={{ fontSize: '18px', fontWeight: 800, marginBottom: '12px' }}>
                      Akses Aktif di Akun Kamu
                    </h3>
                    {entitlements.length === 0 ? (
                      <p style={{ color: 'var(--ink-secondary)', fontSize: '14px' }}>
                        Belum ada paket berbayar aktif. Paket diagnostik gratis tetap bebas kamu
                        kerjakan kapan saja.
                      </p>
                    ) : (
                      <ul style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {entitlements.map((ent) => (
                          <li
                            key={ent.id || ent.scope}
                            style={{
                              padding: '12px 14px',
                              borderRadius: 'var(--radius-sm)',
                              background: 'var(--bg-subtle)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '12px',
                            }}
                          >
                            <div>
                              <strong style={{ display: 'block', fontSize: '14.5px' }}>
                                {scopeLabel(ent.scope, catalog)}
                              </strong>
                              <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                                Berlaku sampai {formatDate(ent.expires_at)}
                              </span>
                            </div>
                            <span className="tag tag-emerald mono">
                              <CheckCircle2 size={13} /> {daysLeft(ent.expires_at)} hari
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <p style={{ marginTop: '16px', fontSize: '13px', color: 'var(--ink-muted)' }}>
                      Butuh bantuan pembayaran? Hubungi WhatsApp admin di{' '}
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
                </div>
              </motion.div>
            )}

            {/* ==============================================================
                TAB 5B: MATERI PDF & PROGRAM REFERRAL (OPSI A)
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
                      {/* Hero Referral & Link Undangan */}
                      <section
                        className="ws-panel ws-panel-strong ws-ref-hero"
                      >
                        <div className="ws-ref-hero-top">
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
                            <div>
                              <span className="tag tag-accent mono" style={{ marginBottom: '6px' }}>
                                AJAK TEMAN · BUKA BONUS PDF
                              </span>
                              <h2 style={{ fontSize: '20px', fontWeight: 800 }}>
                                Bagikan Link Undangan & Buka PDF Materi SKD CPNS
                              </h2>
                              <p style={{ marginTop: '4px', color: 'var(--ink-secondary)', fontSize: '13.5px', maxWidth: '62ch' }}>
                                Teman yang mendaftar lewat link kamu otomatis tercatat tanpa mengisi kode manual. Begitu mereka <strong>menyelesaikan minimal 1 Tryout Gratis</strong>, akses PDF materi langsung terbuka otomatis!
                              </p>
                            </div>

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
                          </div>

                          <div className="ws-ref-hero-visual">
                            <img
                              src="/banners/banner-referral-gift.jpg"
                              alt="Maskot robot Nexora membawa hadiah PDF materi belajar"
                            />
                          </div>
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
                            style={{ fontSize: '13px', fontWeight: 700, flex: 1, minWidth: '200px', wordBreak: 'break-all' }}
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
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* Mobile Bottom Tab Bar */}
        <nav className="ws-bottom-nav" aria-label="Navigasi cepat mobile">
          {[
            { id: 'overview', label: 'Ringkasan', icon: LayoutDashboard },
            { id: 'catalog', label: 'Katalog', icon: BookOpen },
            { id: 'history', label: 'Evaluasi', icon: History },
            { id: 'leaderboard', label: 'Peringkat', icon: Trophy },
            { id: 'voucher', label: 'Voucher', icon: Ticket },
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
