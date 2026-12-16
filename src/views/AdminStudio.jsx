import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Plus,
  Edit3,
  Trash2,
  Upload,
  Download,
  Copy,
  FileSpreadsheet,
  Ticket,
  Users,
  BookOpen,
  CreditCard,
  Trophy,
  Check,
  X,
  KeyRound,
  Eye,
  EyeOff,
  RefreshCw,
  FileText,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Image as ImageIcon,
} from 'lucide-react';
import AdminLynkTab from './AdminLynkTab.jsx';
import AdminReferralTab from './AdminReferralTab.jsx';
import { ThemeToggleButton } from '../components/ThemeContext.jsx';
import BrandLogo from '../components/BrandLogo.jsx';
import { useFeedback } from '../components/FeedbackContext.jsx';
import {
  adminFetchTryouts,
  adminSaveTryout,
  adminUploadTryoutBanner,
  adminDeleteTryout,
  BANNER_TEMPLATES,
  resolveTryoutBanner,
  adminFetchQuestions,
  adminSaveQuestion,
  adminUploadQuestionImage,
  adminBulkInsertQuestions,
  adminDeleteQuestion,
  adminClearQuestions,
  adminFetchVouchers,
  adminGenerateVouchers,
  adminDeleteVoucher,
  adminFetchStudents,
  adminSetUserRole,
  adminResetUserPassword,
  fetchLeaderboard,
  adminDeleteAttempt,
} from '../lib/api.js';
import {
  CATEGORIES,
  categoryLabel,
  scopeLabel,
} from '../lib/scoring.js';
import {
  downloadQuestionTemplate,
  parseQuestionsExcel,
  exportLeaderboardToExcel,
} from '../lib/excel.js';
import './StudentWorkspace.css';
import './AdminStudio.css';

const ADMIN_NAV_GROUPS = [
  {
    label: 'Konten & Produk',
    items: [
      { id: 'tryouts', label: 'Bank Tryout & Soal', icon: BookOpen },
      { id: 'payments', label: 'Lynk.id & Transaksi', icon: CreditCard },
      { id: 'materials', label: 'Materi PDF & Referral', icon: FileText },
    ],
  },
  {
    label: 'Operasional & Data',
    items: [
      { id: 'vouchers', label: 'Kode Voucher', icon: Ticket },
      { id: 'results', label: 'Hasil & Ekspor', icon: Trophy },
      { id: 'students', label: 'Peserta', icon: Users },
    ],
  },
];

const ADMIN_TABS = ADMIN_NAV_GROUPS.flatMap((g) => g.items);

const EMPTY_TRYOUT = {
  id: null,
  title: '',
  subtitle: '',
  category: 'cpns',
  scoring_mode: 'skd',
  difficulty: 'Sedang',
  duration_minutes: 100,
  is_free: false,
  is_published: false,
  banner_url: '',
};

const EMPTY_QUESTION = {
  id: null,
  subtest: 'TWK',
  topic: '',
  body: '',
  image_url: '',
  options: ['', '', '', '', ''],
  option_images: ['', '', '', '', ''],
  key: {
    correct_index: 0,
    option_scores: [1, 2, 3, 4, 5],
    weight: 5,
    explanation: '',
  },
};

async function copyClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function generateRandomPass() {
  const digits = Math.floor(100000 + Math.random() * 900000);
  return `Nxr-${digits}`;
}

export default function AdminStudio({ currentUser, passingGrades, onExitToStudent }) {
  const { notify, confirm } = useFeedback();
  const userRole = currentUser?.role || 'admin';
  const isFullAdmin = userRole === 'admin';
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);

  const [tab, setTabState] = useState(() => {
    if (typeof window === 'undefined') return 'tryouts';
    try {
      const saved = window.sessionStorage.getItem('nxr_v2_admin_tab');
      return ADMIN_TABS.some((t) => t.id === saved) ? saved : 'tryouts';
    } catch {
      return 'tryouts';
    }
  });

  const setTab = useCallback((nextTab) => {
    setTabState(nextTab);
    try {
      window.sessionStorage.setItem('nxr_v2_admin_tab', nextTab);
    } catch {
      // abaikan
    }
  }, []);

  // Tryouts & Question Workbench state
  const [tryouts, setTryouts] = useState([]);
  const [loadingTryouts, setLoadingTryouts] = useState(true);
  const [editingTryout, setEditingTryout] = useState(null);
  const [savingTryout, setSavingTryout] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingQImg, setUploadingQImg] = useState(null); // null | 'body' | 'opt-0'..'opt-4'
  const [showUrlSlot, setShowUrlSlot] = useState({});

  const [activeBank, setActiveBank] = useState(null);
  const [bankQuestions, setBankQuestions] = useState([]);
  const [editingQuestion, setEditingQuestion] = useState(null);
  const [excelPreview, setExcelPreview] = useState(null);
  const [importingExcel, setImportingExcel] = useState(false);

  // Vouchers state
  const [vouchers, setVouchers] = useState([]);
  const [vForm, setVForm] = useState({
    count: 5,
    scope: 'cpns',
    days: 30,
    maxUses: 1,
    note: '',
  });
  const [freshCodes, setFreshCodes] = useState([]);
  const [creatingVouchers, setCreatingVouchers] = useState(false);

  // Results state
  const [selectedResultTryout, setSelectedResultTryout] = useState('');
  const [resultRows, setResultRows] = useState([]);

  // Students state
  const [studentQuery, setStudentQuery] = useState('');
  const [students, setStudents] = useState([]);
  const [roleBusyId, setRoleBusyId] = useState(null);

  // Manual Password Reset Modal state (bypass Brevo SMTP limit)
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPass, setResetPass] = useState('');
  const [showResetPass, setShowResetPass] = useState(true);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetDonePass, setResetDonePass] = useState(null);

  const loadTryouts = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoadingTryouts(true);
      try {
        const list = await adminFetchTryouts();
        setTryouts(list);
        if (list.length > 0) {
          setSelectedResultTryout((prev) => prev || list[0].id);
        }
      } catch (err) {
        notify.error(err.message || 'Gagal memuat daftar tryout.');
      } finally {
        if (!silent) setLoadingTryouts(false);
      }
    },
    [notify]
  );

  const loadBankQuestions = useCallback(
    async (tryoutId) => {
      try {
        const qs = await adminFetchQuestions(tryoutId);
        setBankQuestions(qs);
      } catch (err) {
        notify.error(err.message || 'Gagal memuat butir soal.');
      }
    },
    [notify]
  );

  const loadVouchers = useCallback(async () => {
    try {
      const list = await adminFetchVouchers();
      setVouchers(list);
    } catch (err) {
      notify.error(err.message || 'Gagal memuat daftar voucher.');
    }
  }, [notify]);

  useEffect(() => {
    loadTryouts();
    loadVouchers();
  }, [loadTryouts, loadVouchers]);

  useEffect(() => {
    if (tab !== 'results') return;
    fetchLeaderboard(selectedResultTryout || null)
      .then(setResultRows)
      .catch((e) => notify.error(e.message));
  }, [tab, selectedResultTryout, notify]);

  useEffect(() => {
    if (tab !== 'students') return undefined;
    const timer = setTimeout(() => {
      adminFetchStudents(studentQuery)
        .then(setStudents)
        .catch((e) => notify.error(e.message));
    }, 220);
    return () => clearTimeout(timer);
  }, [tab, studentQuery, notify]);

  const handleUploadBannerFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingBanner(true);
    try {
      const url = await adminUploadTryoutBanner(file);
      setEditingTryout((prev) => (prev ? { ...prev, banner_url: url } : prev));
      notify.success('Gambar banner berhasil diunggah!');
    } catch (err) {
      notify.error(err.message || 'Gagal mengunggah gambar banner.');
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleSaveTryout = async (e) => {
    e.preventDefault();
    if (!editingTryout.title.trim()) {
      notify.error('Judul paket wajib diisi.');
      return;
    }
    setSavingTryout(true);
    try {
      await adminSaveTryout(editingTryout);
      notify.success(
        editingTryout.id ? 'Pengaturan paket diperbarui.' : 'Paket tryout baru berhasil dibuat.'
      );
      setEditingTryout(null);
      await loadTryouts({ silent: true });
    } catch (err) {
      notify.error(err.message);
    } finally {
      setSavingTryout(false);
    }
  };

  const handleTogglePublish = async (t) => {
    if (!t.is_published && t.question_count === 0) {
      notify.error('Tambahkan minimal 1 butir soal sebelum menerbitkan paket ini.');
      return;
    }
    try {
      await adminSaveTryout({ ...t, is_published: !t.is_published });
      notify.success(t.is_published ? 'Paket dikembalikan ke status Draf.' : 'Paket diterbitkan!');
      await loadTryouts({ silent: true });
    } catch (err) {
      notify.error(err.message);
    }
  };

  const handleToggleFree = async (t) => {
    try {
      await adminSaveTryout({ ...t, is_free: !t.is_free });
      notify.success(
        !t.is_free ? 'Paket kini dapat diakses Gratis.' : 'Paket diubah menjadi Berbayar.'
      );
      await loadTryouts({ silent: true });
    } catch (err) {
      notify.error(err.message);
    }
  };

  const handleDeleteTryout = async (t) => {
    const ok = await confirm({
      title: `Hapus Paket "${t.title}"?`,
      description:
        'Seluruh butir soal dan riwayat skor peserta pada paket ini akan ikut terhapus secara permanen.',
      confirmLabel: 'Hapus Paket',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await adminDeleteTryout(t.id);
      if (activeBank?.id === t.id) setActiveBank(null);
      notify.success('Paket tryout dihapus.');
      await loadTryouts({ silent: true });
    } catch (err) {
      notify.error(err.message);
    }
  };

  const openQuestionWorkbench = async (t) => {
    setActiveBank(t);
    setEditingQuestion(null);
    setExcelPreview(null);
    await loadBankQuestions(t.id);
  };

  const uploadImgForQuestion = async (file, target) => {
    if (!file) return;
    const busyKey = target === 'body' ? 'body' : `opt-${target}`;
    setUploadingQImg(busyKey);
    try {
      const url = await adminUploadQuestionImage(file);
      setEditingQuestion((prev) => {
        if (!prev) return prev;
        if (target === 'body') {
          return { ...prev, image_url: url };
        }
        const nextImgs = [...(prev.option_images || ['', '', '', '', ''])];
        while (nextImgs.length < 5) nextImgs.push('');
        nextImgs[target] = url;
        return { ...prev, option_images: nextImgs };
      });
      notify.success(
        target === 'body'
          ? 'Gambar soal berhasil dilampirkan!'
          : `Gambar opsi ${String.fromCharCode(65 + target)} berhasil dilampirkan!`
      );
    } catch (err) {
      notify.error(err.message || 'Gagal mengunggah gambar soal.');
    } finally {
      setUploadingQImg(null);
    }
  };

  const handlePasteQuestionImage = (e, target) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          e.preventDefault();
          uploadImgForQuestion(blob, target);
          return;
        }
      }
    }
  };

  const handleSaveQuestion = async (e) => {
    e.preventDefault();
    const qImg = String(editingQuestion.image_url || '').trim();
    const rawBody = String(editingQuestion.body || '').trim();

    if (!rawBody && !qImg) {
      notify.error('Isi teks pertanyaan atau unggah gambar soal.');
      return;
    }

    const activeSlots = [];
    [0, 1, 2, 3, 4].forEach((i) => {
      const text = String(editingQuestion.options?.[i] || '').trim();
      const img = String(editingQuestion.option_images?.[i] || '').trim();
      const score = Number(editingQuestion.key?.option_scores?.[i]) || 1;
      if (text || img) {
        activeSlots.push({ origIdx: i, text, img, score });
      }
    });

    if (activeSlots.length < 2) {
      notify.error('Isi minimal 2 pilihan jawaban (berupa teks atau gambar).');
      return;
    }

    const isTkp =
      activeBank.scoring_mode === 'skd' &&
      editingQuestion.subtest.trim().toUpperCase() === 'TKP';

    const cleanOpts = activeSlots.map((s) => s.text);
    const cleanOptImgs = activeSlots.some((s) => s.img) ? activeSlots.map((s) => s.img) : [];
    const activeScores = activeSlots.map((s) => s.score);
    const mappedCorrect = activeSlots.findIndex(
      (s) => s.origIdx === Number(editingQuestion.key.correct_index)
    );

    const payload = {
      ...editingQuestion,
      body: rawBody || 'Perhatikan gambar berikut.',
      image_url: qImg,
      subtest: editingQuestion.subtest.trim().toUpperCase() || 'UMUM',
      options: cleanOpts,
      option_images: cleanOptImgs,
      key: {
        ...editingQuestion.key,
        option_scores: isTkp ? activeScores : null,
        correct_index: isTkp
          ? activeScores.indexOf(Math.max(...activeScores))
          : mappedCorrect >= 0
          ? mappedCorrect
          : 0,
      },
    };

    try {
      await adminSaveQuestion(activeBank.id, payload);
      notify.success(editingQuestion.id ? 'Butir soal diperbarui.' : 'Butir soal baru ditambahkan.');
      setEditingQuestion(null);
      await loadBankQuestions(activeBank.id);
      await loadTryouts({ silent: true });
    } catch (err) {
      notify.error(err.message);
    }
  };

  const handleExcelSelect = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseQuestionsExcel(file);
      setExcelPreview(parsed);
    } catch (err) {
      notify.error(err.message || 'Gagal membaca file Excel.');
    }
  };

  const handleConfirmExcelImport = async () => {
    if (!excelPreview || excelPreview.questions.length === 0) return;
    setImportingExcel(true);
    try {
      const count = await adminBulkInsertQuestions(activeBank.id, excelPreview.questions);
      notify.success(`${count} butir soal dari Excel berhasil ditambahkan.`);
      setExcelPreview(null);
      await loadBankQuestions(activeBank.id);
      await loadTryouts({ silent: true });
    } catch (err) {
      notify.error(err.message);
    } finally {
      setImportingExcel(false);
    }
  };

  const handleClearAllQuestions = async () => {
    const ok = await confirm({
      title: 'Kosongkan Seluruh Soal di Paket Ini?',
      description: `Semua (${bankQuestions.length}) butir soal di "${activeBank.title}" akan dihapus dan tidak dapat dibatalkan.`,
      confirmLabel: 'Kosongkan Soal',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await adminClearQuestions(activeBank.id);
      notify.success('Seluruh soal di paket ini telah dihapus.');
      await loadBankQuestions(activeBank.id);
      await loadTryouts({ silent: true });
    } catch (err) {
      notify.error(err.message);
    }
  };

  const handleCreateVouchers = async (e) => {
    e.preventDefault();
    setCreatingVouchers(true);
    try {
      const created = await adminGenerateVouchers(vForm);
      setFreshCodes(created);
      notify.success(`${created.length} kode voucher baru berhasil dibuat.`);
      await loadVouchers();
    } catch (err) {
      notify.error(err.message);
    } finally {
      setCreatingVouchers(false);
    }
  };

  const handleCopyVoucherMsg = async (v) => {
    const msg = `Terima kasih telah memesan akses Nexora.\nKode Voucher: ${v.code}\nPaket: ${scopeLabel(v.scope, tryouts)} (${v.duration_days} hari).\nMasukkan di menu Beli Paket & Voucher setelah masuk akun.`;
    if (await copyClipboard(msg)) {
      notify.success('Pesan siap kirim untuk pembeli telah disalin.');
    }
  };

  const handleRemoveVoucher = async (v) => {
    const ok = await confirm({
      title: `Hapus Kode ${v.code}?`,
      description: 'Kode voucher ini tidak akan bisa ditukarkan lagi oleh peserta.',
      confirmLabel: 'Hapus Voucher',
      tone: 'danger',
    });
    if (!ok) return;
    await adminDeleteVoucher(v.id);
    notify.success('Kode voucher dihapus.');
    await loadVouchers();
  };

  const handleRemoveResult = async (r) => {
    const ok = await confirm({
      title: 'Hapus Hasil Ujian Ini?',
      description: `Skor ${r.score} milik ${r.full_name} akan dihapus permanen.`,
      confirmLabel: 'Hapus',
      tone: 'danger',
    });
    if (!ok) return;
    await adminDeleteAttempt(r.attempt_id);
    setResultRows((prev) => prev.filter((x) => x.attempt_id !== r.attempt_id));
    notify.success('Data hasil dihapus.');
  };

  const handleChangeUserRole = async (studentRow, nextRole) => {
    if (!isFullAdmin || nextRole === studentRow.role) return;
    const toCoadmin = nextRole === 'coadmin';
    const ok = await confirm({
      title: toCoadmin
        ? `Jadikan "${studentRow.full_name || studentRow.email}" sebagai Co-Admin?`
        : `Ubah "${studentRow.full_name || studentRow.email}" kembali menjadi Peserta?`,
      description: toCoadmin
        ? 'Co-Admin dapat mengakses seluruh fitur Admin Studio (kelola soal, voucher, transaksi, & reset sandi peserta), KECUALI mengubah URL checkout produk Lynk.id dan mengubah peran akun peserta.'
        : 'Akun ini tidak lagi memiliki akses ke panel Admin Studio dan kembali menjadi akun Peserta biasa.',
      confirmLabel: toCoadmin ? 'Angkat Jadi Co-Admin' : 'Ubah Jadi Peserta',
      tone: toCoadmin ? 'primary' : 'danger',
    });
    if (!ok) return;

    setRoleBusyId(studentRow.id);
    try {
      const updated = await adminSetUserRole(studentRow.id, nextRole);
      setStudents((prev) =>
        prev.map((item) =>
          item.id === studentRow.id ? { ...item, role: updated?.role || nextRole } : item
        )
      );
      notify.success(
        toCoadmin
          ? `${studentRow.full_name || studentRow.email} kini berstatus Co-Admin!`
          : `Peran ${studentRow.full_name || studentRow.email} dikembalikan menjadi Peserta.`
      );
    } catch (err) {
      notify.error(err.message || 'Gagal mengubah peran pengguna.');
    } finally {
      setRoleBusyId(null);
    }
  };

  const openResetPasswordModal = (studentRow) => {
    setResetTarget(studentRow);
    setResetPass(generateRandomPass());
    setShowResetPass(true);
    setResetDonePass(null);
  };

  const handleConfirmResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPass.length < 6) {
      notify.error('Kata sandi baru minimal 6 karakter.');
      return;
    }
    setResetBusy(true);
    try {
      await adminResetUserPassword(resetTarget.id, resetPass);
      setResetDonePass(resetPass);
      notify.success(`Kata sandi ${resetTarget.email} berhasil diperbarui tanpa kuota email!`);
    } catch (err) {
      notify.error(err.message || 'Gagal mereset kata sandi.');
    } finally {
      setResetBusy(false);
    }
  };

  const activeTabMeta = ADMIN_TABS.find((t) => t.id === tab) || ADMIN_TABS[0];

  const renderAdminNav = (isCollapsedView = false) => (
    <>
      {ADMIN_NAV_GROUPS.map((group) => (
        <div key={group.label} className="ws-nav-group">
          {!isCollapsedView && <span className="ws-nav-label">{group.label}</span>}
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setMobileMenu(false);
                }}
                aria-current={active ? 'page' : undefined}
                title={isCollapsedView ? item.label : undefined}
                className={`ws-nav-item ${active ? 'is-active' : ''}`}
                style={{ justifyContent: isCollapsedView ? 'center' : 'flex-start' }}
              >
                {active && (
                  <motion.span
                    layoutId="admNavIndicator"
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
    </>
  );

  return (
    <div className={`ws-shell ${collapsed ? 'is-collapsed' : ''}`}>
      {/* Desktop Collapsible Admin Sidebar */}
      <aside className="ws-sidebar" aria-label="Menu Admin Studio">
        <div className="ws-brand-row" style={{ flexDirection: collapsed ? 'column' : 'row' }}>
          <BrandLogo
            size={collapsed ? 30 : 34}
            label="Nexora Studio"
            showText={!collapsed}
            badge={
              !collapsed
                ? {
                    text: isFullAdmin ? 'ADMIN' : 'CO-ADMIN',
                    tone: isFullAdmin ? 'tag-accent' : 'tag-cobalt',
                  }
                : undefined
            }
          />
          <button
            type="button"
            className="btn btn-subtle btn-sm"
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Perluas bilah menu admin' : 'Ciutkan bilah menu admin'}
            onClick={() => setCollapsed((c) => !c)}
            style={{ padding: '6px 8px' }}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <nav style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {renderAdminNav(collapsed)}
        </nav>

        <div className="ws-sidebar-foot">
          {!collapsed && (
            <div>
              <strong
                style={{
                  fontSize: '13.5px',
                  display: 'block',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {currentUser?.full_name || 'Pengelola Nexora'}
              </strong>
              <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                {isFullAdmin ? 'Administrator Penuh' : 'Co-Admin Konten'}
              </span>
            </div>
          )}
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={onExitToStudent}
            title="Lihat Ruang Peserta"
            style={{ width: '100%' }}
          >
            <ArrowLeft size={15} />
            {!collapsed && <span>Ruang Peserta</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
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
                <BrandLogo
                  size={34}
                  label="Nexora Studio"
                  badge={{
                    text: isFullAdmin ? 'ADMIN' : 'CO-ADMIN',
                    tone: isFullAdmin ? 'tag-accent' : 'tag-cobalt',
                  }}
                />
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  aria-label="Tutup menu admin"
                  onClick={() => setMobileMenu(false)}
                >
                  <X size={17} />
                </button>
              </div>

              <nav style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                {renderAdminNav(false)}
              </nav>

              <div className="ws-sidebar-foot">
                <div>
                  <strong style={{ fontSize: '13.5px', display: 'block' }}>
                    {currentUser?.full_name || 'Pengelola Nexora'}
                  </strong>
                  <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                    {isFullAdmin ? 'Administrator Penuh' : 'Co-Admin Konten'}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setMobileMenu(false);
                    onExitToStudent();
                  }}
                >
                  <ArrowLeft size={15} /> Lihat Ruang Peserta
                </button>
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Wrap */}
      <div className="ws-main-wrap">
        <header className="ws-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <button
              type="button"
              className="btn btn-subtle btn-sm ws-mobile-menu-btn"
              aria-label="Buka menu navigasi admin"
              onClick={() => setMobileMenu(true)}
            >
              <Menu size={18} />
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flexWrap: 'wrap' }}>
              <h1 style={{ fontSize: 'clamp(18px, 2.2vw, 23px)', fontWeight: 800, letterSpacing: '-0.025em' }}>
                {activeTabMeta?.label || 'Admin Studio'}
              </h1>
              <span className={`tag ${isFullAdmin ? 'tag-accent' : 'tag-cobalt'} adm-topbar-role`}>
                {isFullAdmin ? 'ADMIN' : 'CO-ADMIN'}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            <ThemeToggleButton compact />
            <button type="button" className="btn btn-outline btn-sm" onClick={onExitToStudent}>
              <ArrowLeft size={15} />
              <span>
                <span className="adm-back-text-full">Lihat </span>Ruang Peserta
              </span>
            </button>
          </div>
        </header>

        <main className="adm-main">
        {/* ====================================================================
            TAB 1: BANK TRYOUT & VISUAL QUESTION WORKBENCH
           ==================================================================== */}
        {tab === 'tryouts' && (
          <>
            {!activeBank ? (
              <>
                <div className="adm-page-head">
                  <div>
                    <h1 style={{ fontSize: 'clamp(21px, 2.5vw, 25px)', fontWeight: 800 }}>
                      Manajemen Paket Simulasi
                    </h1>
                    <p style={{ color: 'var(--ink-secondary)', fontSize: '14px', marginTop: '2px' }}>
                      Buat paket baru, atur skema skoring (SKD BKN / Skala 1000 / Standar), dan kelola bank soal.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-accent"
                    onClick={() => setEditingTryout({ ...EMPTY_TRYOUT })}
                  >
                    <Plus size={16} /> Buat Paket Tryout
                  </button>
                </div>

                {/* Inline Create/Edit Form */}
                <AnimatePresence>
                  {editingTryout && (
                    <motion.form
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      onSubmit={handleSaveTryout}
                      className="ws-panel ws-panel-strong"
                      style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                        <h2 style={{ fontSize: '18px', fontWeight: 800 }}>
                          {editingTryout.id ? 'Edit Pengaturan Paket' : 'Buat Paket Tryout Baru'}
                        </h2>
                        <button
                          type="button"
                          className="btn btn-subtle btn-sm"
                          onClick={() => setEditingTryout(null)}
                        >
                          <X size={15} /> Batal
                        </button>
                      </div>

                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))',
                          gap: '14px',
                        }}
                      >
                        <div className="field" style={{ gridColumn: '1 / -1' }}>
                          <label className="field-label">Judul Paket Simulasi</label>
                          <input
                            className="input"
                            placeholder="Contoh: Tryout Akbar SKD CPNS Nasional — Paket #03"
                            value={editingTryout.title}
                            onChange={(e) =>
                              setEditingTryout({ ...editingTryout, title: e.target.value })
                            }
                            required
                          />
                        </div>

                        <div className="field" style={{ gridColumn: '1 / -1' }}>
                          <label className="field-label">Deskripsi Singkat</label>
                          <input
                            className="input"
                            placeholder="Ringkasan cakupan materi dan subtes..."
                            value={editingTryout.subtitle || ''}
                            onChange={(e) =>
                              setEditingTryout({ ...editingTryout, subtitle: e.target.value })
                            }
                          />
                        </div>

                        <div className="field">
                          <label className="field-label">Kategori</label>
                          <select
                            className="select"
                            value={editingTryout.category}
                            onChange={(e) => {
                              const cat = e.target.value;
                              const mode =
                                CATEGORIES.find((c) => c.id === cat)?.defaultMode || 'standard';
                              setEditingTryout({
                                ...editingTryout,
                                category: cat,
                                scoring_mode: mode,
                              });
                            }}
                          >
                            {CATEGORIES.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field">
                          <label className="field-label">Sistem Skoring</label>
                          <select
                            className="select"
                            value={editingTryout.scoring_mode}
                            onChange={(e) =>
                              setEditingTryout({ ...editingTryout, scoring_mode: e.target.value })
                            }
                          >
                            <option value="skd">CAT SKD BKN (TWK/TIU +5, TKP 1–5)</option>
                            <option value="irt">UTBK / Terstandar (Skala 0–1000)</option>
                            <option value="standard">Standar Akademik (Skala 0–100)</option>
                          </select>
                        </div>

                        <div className="field">
                          <label className="field-label">Tingkat Kesulitan</label>
                          <select
                            className="select"
                            value={editingTryout.difficulty}
                            onChange={(e) =>
                              setEditingTryout({ ...editingTryout, difficulty: e.target.value })
                            }
                          >
                            <option value="Mudah">Mudah</option>
                            <option value="Sedang">Sedang</option>
                            <option value="Sulit">Sulit</option>
                          </select>
                        </div>

                        <div className="field">
                          <label className="field-label">Durasi Ujian (Menit)</label>
                          <input
                            type="number"
                            min="1"
                            max="360"
                            className="input mono"
                            value={editingTryout.duration_minutes}
                            onChange={(e) =>
                              setEditingTryout({
                                ...editingTryout,
                                duration_minutes: e.target.value,
                              })
                            }
                            required
                          />
                        </div>
                      </div>

                      {/* Pemilih Template Banner & Upload Custom */}
                      <div className="field" style={{ gap: '10px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <label className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <ImageIcon size={15} /> Banner Kartu Paket (Template / Upload Sendiri)
                          </label>
                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <label className="btn btn-outline btn-sm" style={{ cursor: uploadingBanner ? 'wait' : 'pointer' }}>
                              <Upload size={14} /> {uploadingBanner ? 'Mengunggah...' : 'Upload Foto Sendiri'}
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                disabled={uploadingBanner}
                                onChange={handleUploadBannerFile}
                                style={{ display: 'none' }}
                              />
                            </label>
                            {editingTryout.banner_url && (
                              <button
                                type="button"
                                className="btn btn-subtle btn-sm"
                                onClick={() => setEditingTryout({ ...editingTryout, banner_url: '' })}
                              >
                                Reset Otomatis
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Pratinjau Langsung Banner Full-Bleed */}
                        <div
                          className="adm-banner-preview"
                          style={{
                            backgroundImage: `url(${resolveTryoutBanner(editingTryout)})`,
                          }}
                        >
                          <div className="adm-banner-preview-overlay">
                            <span className="tag tag-cobalt mono">
                              {categoryLabel(editingTryout.category)} · {editingTryout.duration_minutes || 100} MENIT
                            </span>
                            <strong>{editingTryout.title?.trim() || 'Pratinjau Judul Paket Tryout'}</strong>
                          </div>
                        </div>

                        {/* Pilihan Template Bawaan */}
                        <div className="adm-banner-tpl-grid">
                          {BANNER_TEMPLATES.map((tpl) => {
                            const selected = (editingTryout.banner_url || '') === tpl.url;
                            return (
                              <button
                                key={tpl.id}
                                type="button"
                                onClick={() => setEditingTryout({ ...editingTryout, banner_url: tpl.url })}
                                className={`adm-banner-tpl-btn ${selected ? 'is-selected' : ''}`}
                              >
                                <img src={tpl.url} alt={tpl.label} />
                                <span>{tpl.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '18px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
                          <input
                            type="checkbox"
                            checked={Boolean(editingTryout.is_free)}
                            onChange={(e) =>
                              setEditingTryout({ ...editingTryout, is_free: e.target.checked })
                            }
                          />
                          Buka Gratis untuk semua pendaftar (tanpa voucher)
                        </label>
                      </div>

                      <div style={{ display: 'flex', gap: '10px' }}>
                        <button type="submit" className="btn btn-primary" disabled={savingTryout}>
                          <Check size={16} /> {savingTryout ? 'Menyimpan...' : 'Simpan Paket'}
                        </button>
                      </div>
                    </motion.form>
                  )}
                </AnimatePresence>

                {loadingTryouts ? (
                  <div className="ws-panel">Memuat daftar paket...</div>
                ) : (
                  <>
                    {/* Desktop Table (> 960px) */}
                    <div className="ws-table-wrap adm-desktop-table">
                      <table className="ws-table">
                        <thead>
                          <tr>
                            <th>Judul Paket</th>
                            <th>Kategori & Mode</th>
                            <th>Durasi</th>
                            <th>Soal</th>
                            <th>Akses</th>
                            <th>Status</th>
                            <th>Tindakan</th>
                          </tr>
                        </thead>
                        <tbody>
                          {tryouts.map((t) => (
                            <tr key={t.id}>
                              <td>
                                <strong style={{ display: 'block' }}>{t.title}</strong>
                                <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                                  {t.difficulty} · {t.attempt_count || 0} pengerjaan
                                </span>
                              </td>
                              <td>
                                <span className="tag tag-cobalt mono">{categoryLabel(t.category)}</span>
                                <span style={{ fontSize: '12px', color: 'var(--ink-muted)', display: 'block', marginTop: '3px' }}>
                                  {t.scoring_mode.toUpperCase()}
                                </span>
                              </td>
                              <td className="mono">{t.duration_minutes} mnt</td>
                              <td className="mono" style={{ fontWeight: 800 }}>
                                {t.question_count}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  onClick={() => handleToggleFree(t)}
                                  className={`tag ${t.is_free ? 'tag-emerald' : 'tag-amber'}`}
                                  title="Klik untuk ubah Gratis / Berbayar"
                                >
                                  {t.is_free ? 'Gratis' : 'Berbayar'}
                                </button>
                              </td>
                              <td>
                                <span className={`tag ${t.is_published ? 'tag-emerald' : 'tag-neutral'}`}>
                                  {t.is_published ? 'Terbit' : 'Draf'}
                                </span>
                              </td>
                              <td>
                                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={() => openQuestionWorkbench(t)}
                                  >
                                    Kelola Soal ({t.question_count})
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-subtle btn-sm"
                                    onClick={() => setEditingTryout({ ...t })}
                                    aria-label="Edit pengaturan paket"
                                  >
                                    <Edit3 size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-outline btn-sm"
                                    onClick={() => handleTogglePublish(t)}
                                  >
                                    {t.is_published ? 'Tarik' : 'Terbitkan'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-sm"
                                    onClick={() => handleDeleteTryout(t)}
                                    aria-label="Hapus paket"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile & Tablet Cards (<= 960px) */}
                    <div className="adm-mobile-cards">
                      {tryouts.map((t) => (
                        <article key={t.id} className="adm-m-card">
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                            <span className="tag tag-cobalt mono">{categoryLabel(t.category)}</span>
                            <span className={`tag ${t.is_published ? 'tag-emerald' : 'tag-neutral'}`}>
                              {t.is_published ? 'Terbit' : 'Draf'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleFree(t)}
                              className={`tag ${t.is_free ? 'tag-emerald' : 'tag-amber'}`}
                            >
                              {t.is_free ? 'Gratis' : 'Berbayar'}
                            </button>
                          </div>

                          <div>
                            <h3 style={{ fontSize: '16.5px', fontWeight: 800, lineHeight: 1.32 }}>
                              {t.title}
                            </h3>
                            <div className="adm-m-meta" style={{ marginTop: '6px' }}>
                              <span className="mono">{t.question_count} Soal</span>
                              <span>•</span>
                              <span className="mono">{t.duration_minutes} Menit</span>
                              <span>•</span>
                              <span>{t.difficulty}</span>
                              <span>•</span>
                              <span>Mode {t.scoring_mode.toUpperCase()}</span>
                            </div>
                          </div>

                          <div className="adm-m-actions">
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ flex: '1 1 auto' }}
                              onClick={() => openQuestionWorkbench(t)}
                            >
                              Kelola Soal ({t.question_count})
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => handleTogglePublish(t)}
                            >
                              {t.is_published ? 'Tarik' : 'Terbitkan'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-subtle btn-sm"
                              onClick={() => setEditingTryout({ ...t })}
                              aria-label="Edit pengaturan paket"
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleDeleteTryout(t)}
                              aria-label="Hapus paket"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  </>
                )}
              </>
            ) : (
              /* ==============================================================
                 VISUAL QUESTION WORKBENCH + EXCEL IMPORTER
                 ============================================================== */
              <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                <div className="adm-page-head">
                  <div>
                    <button
                      type="button"
                      className="btn btn-subtle btn-sm"
                      onClick={() => setActiveBank(null)}
                      style={{ marginBottom: '8px', width: 'auto' }}
                    >
                      <ArrowLeft size={14} /> Kembali ke Daftar Paket
                    </button>
                    <h1 style={{ fontSize: 'clamp(19px, 2.4vw, 23px)', fontWeight: 800 }}>
                      Bank Soal: {activeBank.title}
                    </h1>
                    <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
                      Mode Skoring: <strong>{activeBank.scoring_mode.toUpperCase()}</strong> · Total{' '}
                      <strong>{bankQuestions.length}</strong> butir soal
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-accent"
                      onClick={() => {
                        setShowUrlSlot({});
                        setEditingQuestion({
                          ...EMPTY_QUESTION,
                          options: ['', '', '', '', ''],
                          option_images: ['', '', '', '', ''],
                          subtest: activeBank.scoring_mode === 'skd' ? 'TWK' : 'PU',
                          key: { ...EMPTY_QUESTION.key, option_scores: [1, 2, 3, 4, 5] },
                        });
                      }}
                    >
                      <Plus size={16} /> Tambah Soal Manual
                    </button>
                    {bankQuestions.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-danger"
                        onClick={handleClearAllQuestions}
                      >
                        Kosongkan Semua
                      </button>
                    )}
                  </div>
                </div>

                {/* Excel Import & Template Box */}
                <section className="ws-panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div className="adm-toolbar-row">
                    <div style={{ maxWidth: '600px' }}>
                      <strong style={{ fontSize: '16px', display: 'block' }}>
                        Impor Massal via Excel (.xlsx)
                      </strong>
                      <span style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
                        Mendukung format 2-Sheet SKD CPNS (TWK/TIU + TKP bobot 1–5) maupun 1-Sheet
                        Reguler/UTBK lengkap dengan kolom Pembahasan.
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', width: 'auto' }}>
                      <button
                        type="button"
                        className="btn btn-subtle btn-sm"
                        onClick={() =>
                          downloadQuestionTemplate(
                            activeBank.scoring_mode === 'skd' ? 'skd' : 'reguler'
                          )
                        }
                      >
                        <Download size={14} /> Unduh Template
                      </button>

                      <label className="btn btn-outline btn-sm">
                        <Upload size={14} /> Pilih File .xlsx
                        <input
                          type="file"
                          accept=".xlsx"
                          onChange={handleExcelSelect}
                          style={{ display: 'none' }}
                        />
                      </label>
                    </div>
                  </div>

                  {excelPreview && (
                    <div
                      style={{
                        padding: '14px 16px',
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--line-strong)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                      }}
                    >
                      <strong>
                        Pratinjau Impor: {excelPreview.questions.length} soal valid siap disimpan
                        {excelPreview.isSkd
                          ? ` (Format SKD: TWK ${excelPreview.counts.TWK}, TIU ${excelPreview.counts.TIU}, TKP ${excelPreview.counts.TKP})`
                          : ''}
                      </strong>
                      {excelPreview.errors.length > 0 && (
                        <ul style={{ color: 'var(--crimson)', fontSize: '13px' }}>
                          {excelPreview.errors.slice(0, 8).map((er) => (
                            <li key={er}>• {er}</li>
                          ))}
                        </ul>
                      )}
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-accent btn-sm"
                          disabled={importingExcel || excelPreview.questions.length === 0}
                          onClick={handleConfirmExcelImport}
                        >
                          {importingExcel
                            ? 'Mengimpor...'
                            : `Simpan ${excelPreview.questions.length} Soal`}
                        </button>
                        <button
                          type="button"
                          className="btn btn-subtle btn-sm"
                          onClick={() => setExcelPreview(null)}
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  )}
                </section>

                {/* Manual Question Editor Card */}
                <AnimatePresence>
                  {editingQuestion && (
                    <motion.form
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      onSubmit={handleSaveQuestion}
                      className="ws-panel ws-panel-strong"
                      style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                        <h3 style={{ fontSize: '18px', fontWeight: 800 }}>
                          {editingQuestion.id ? 'Edit Butir Soal' : 'Tambah Butir Soal Baru'}
                        </h3>
                        <button
                          type="button"
                          className="btn btn-subtle btn-sm"
                          onClick={() => setEditingQuestion(null)}
                        >
                          <X size={15} /> Tutup
                        </button>
                      </div>

                      <div className="adm-q-meta-grid">
                        <div className="field">
                          <label className="field-label">Kode Subtes</label>
                          <input
                            className="input mono"
                            placeholder="TWK / TIU / TKP"
                            value={editingQuestion.subtest}
                            onChange={(e) =>
                              setEditingQuestion({
                                ...editingQuestion,
                                subtest: e.target.value.toUpperCase(),
                              })
                            }
                            required
                          />
                        </div>
                        <div className="field field-topic">
                          <label className="field-label">Topik Materi (Opsional)</label>
                          <input
                            className="input"
                            placeholder="Contoh: Silogisme / Pelayanan Publik"
                            value={editingQuestion.topic || ''}
                            onChange={(e) =>
                              setEditingQuestion({ ...editingQuestion, topic: e.target.value })
                            }
                          />
                        </div>
                        <div className="field">
                          <label className="field-label">Bobot Poin</label>
                          <input
                            type="number"
                            min="1"
                            className="input mono"
                            value={editingQuestion.key.weight}
                            onChange={(e) =>
                              setEditingQuestion({
                                ...editingQuestion,
                                key: { ...editingQuestion.key, weight: Number(e.target.value) || 5 },
                              })
                            }
                          />
                        </div>
                      </div>

                      <div className="field">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <label className="field-label">
                            Naskah & Gambar Pertanyaan{' '}
                            <span style={{ fontWeight: 500, color: 'var(--ink-muted)' }}>
                              (bisa langsung Ctrl+V paste screenshot!)
                            </span>
                          </label>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <label
                              className="btn btn-outline btn-sm"
                              style={{ cursor: uploadingQImg === 'body' ? 'wait' : 'pointer' }}
                            >
                              <ImageIcon size={14} />{' '}
                              {uploadingQImg === 'body'
                                ? 'Mengunggah...'
                                : editingQuestion.image_url
                                ? 'Ganti Gambar Soal'
                                : 'Gambar Soal'}
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/svg+xml,image/gif"
                                disabled={uploadingQImg === 'body'}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  if (f) uploadImgForQuestion(f, 'body');
                                }}
                                style={{ display: 'none' }}
                              />
                            </label>
                            <button
                              type="button"
                              className="btn btn-subtle btn-sm"
                              onClick={() =>
                                setShowUrlSlot((prev) => ({ ...prev, body: !prev.body }))
                              }
                            >
                              Link URL
                            </button>
                          </div>
                        </div>

                        <textarea
                          className="textarea"
                          placeholder="Tulis teks pertanyaan (atau tekan Ctrl+V di sini untuk menempel gambar soal TIU Figural)..."
                          value={editingQuestion.body}
                          onPaste={(e) => handlePasteQuestionImage(e, 'body')}
                          onChange={(e) =>
                            setEditingQuestion({ ...editingQuestion, body: e.target.value })
                          }
                          required={!String(editingQuestion.image_url || '').trim()}
                        />

                        {(showUrlSlot.body || editingQuestion.image_url?.startsWith('http')) && (
                          <input
                            className="input mono"
                            style={{ fontSize: '12.5px' }}
                            placeholder="https://... (URL gambar soal opsional)"
                            value={editingQuestion.image_url || ''}
                            onChange={(e) =>
                              setEditingQuestion({ ...editingQuestion, image_url: e.target.value })
                            }
                          />
                        )}

                        {editingQuestion.image_url && (
                          <div className="adm-q-img-preview">
                            <img src={editingQuestion.image_url} alt="Pratinjau gambar soal" />
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() =>
                                setEditingQuestion({ ...editingQuestion, image_url: '' })
                              }
                            >
                              <Trash2 size={13} /> Hapus Gambar
                            </button>
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <span className="field-label">
                          Pilihan Jawaban — Teks & Gambar Figural{' '}
                          {activeBank.scoring_mode === 'skd' &&
                          editingQuestion.subtest.trim().toUpperCase() === 'TKP'
                            ? '(Isi Bobot 1–5 untuk tiap opsi TKP)'
                            : '(Ketuk huruf A–E untuk menetapkan kunci; bisa Ctrl+V gambar di kotak opsi)'}
                        </span>

                        {[0, 1, 2, 3, 4].map((idx) => {
                          const letter = String.fromCharCode(65 + idx);
                          const isTkp =
                            activeBank.scoring_mode === 'skd' &&
                            editingQuestion.subtest.trim().toUpperCase() === 'TKP';
                          const optImg = editingQuestion.option_images?.[idx] || '';
                          const isUploadingOpt = uploadingQImg === `opt-${idx}`;

                          return (
                            <div key={letter} className="adm-opt-block">
                              <div className="adm-opt-row">
                                {!isTkp ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingQuestion({
                                        ...editingQuestion,
                                        key: { ...editingQuestion.key, correct_index: idx },
                                      })
                                    }
                                    className={`btn btn-sm mono ${
                                      editingQuestion.key.correct_index === idx
                                        ? 'btn-accent'
                                        : 'btn-subtle'
                                    }`}
                                    style={{ width: '40px', flexShrink: 0 }}
                                    title={`Jadikan ${letter} sebagai kunci jawaban`}
                                  >
                                    {letter}
                                  </button>
                                ) : (
                                  <span
                                    className="tag tag-neutral mono"
                                    style={{ width: '36px', justifyContent: 'center', flexShrink: 0 }}
                                  >
                                    {letter}
                                  </span>
                                )}

                                <input
                                  className="input"
                                  style={{ flex: 1, minWidth: '160px' }}
                                  placeholder={
                                    optImg
                                      ? `Keterangan gambar ${letter} (boleh dikosongkan)`
                                      : `Teks pilihan ${letter} atau Ctrl+V gambar...`
                                  }
                                  value={editingQuestion.options[idx] || ''}
                                  onPaste={(e) => handlePasteQuestionImage(e, idx)}
                                  onChange={(e) => {
                                    const nextOpts = [...editingQuestion.options];
                                    nextOpts[idx] = e.target.value;
                                    setEditingQuestion({ ...editingQuestion, options: nextOpts });
                                  }}
                                />

                                <label
                                  className={`btn btn-sm ${optImg ? 'btn-outline' : 'btn-subtle'}`}
                                  title={`Unggah gambar opsi ${letter}`}
                                  style={{
                                    flexShrink: 0,
                                    padding: '0 10px',
                                    cursor: isUploadingOpt ? 'wait' : 'pointer',
                                  }}
                                >
                                  <ImageIcon size={15} />
                                  <span className="adm-opt-img-label">
                                    {isUploadingOpt ? '...' : optImg ? 'Ganti' : 'Gambar'}
                                  </span>
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp,image/svg+xml,image/gif"
                                    disabled={isUploadingOpt}
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      e.target.value = '';
                                      if (f) uploadImgForQuestion(f, idx);
                                    }}
                                    style={{ display: 'none' }}
                                  />
                                </label>

                                {isTkp && (
                                  <select
                                    className="select mono adm-tkp-score"
                                    style={{ width: '104px', flexShrink: 0 }}
                                    value={editingQuestion.key.option_scores?.[idx] ?? 1}
                                    onChange={(e) => {
                                      const scores = [
                                        ...(editingQuestion.key.option_scores || [1, 2, 3, 4, 5]),
                                      ];
                                      scores[idx] = Number(e.target.value);
                                      setEditingQuestion({
                                        ...editingQuestion,
                                        key: { ...editingQuestion.key, option_scores: scores },
                                      });
                                    }}
                                  >
                                    {[5, 4, 3, 2, 1].map((pt) => (
                                      <option key={pt} value={pt}>
                                        Skor {pt}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>

                              {optImg && (
                                <div className="adm-opt-img-preview">
                                  <img src={optImg} alt={`Gambar opsi ${letter}`} />
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-sm"
                                    onClick={() => {
                                      const nextImgs = [
                                        ...(editingQuestion.option_images || ['', '', '', '', '']),
                                      ];
                                      nextImgs[idx] = '';
                                      setEditingQuestion({
                                        ...editingQuestion,
                                        option_images: nextImgs,
                                      });
                                    }}
                                  >
                                    <X size={13} /> Hapus Gambar {letter}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="field">
                        <label className="field-label">Pembahasan / Penjelasan Konsep</label>
                        <textarea
                          className="textarea"
                          placeholder="Jelaskan alasan jawaban benar agar peserta dapat belajar saat meninjau hasil..."
                          value={editingQuestion.key.explanation || ''}
                          onChange={(e) =>
                            setEditingQuestion({
                              ...editingQuestion,
                              key: { ...editingQuestion.key, explanation: e.target.value },
                            })
                          }
                        />
                      </div>

                      <div>
                        <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                          <Check size={16} /> Simpan Butir Soal
                        </button>
                      </div>
                    </motion.form>
                  )}
                </AnimatePresence>

                {/* Existing Questions List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {bankQuestions.length === 0 ? (
                    <div className="ws-panel" style={{ textAlign: 'center', padding: '32px 20px' }}>
                      <p style={{ color: 'var(--ink-secondary)' }}>
                        Paket ini belum memiliki soal. Tambahkan manual atau unggah file Excel di
                        atas.
                      </p>
                    </div>
                  ) : (
                    bankQuestions.map((q, idx) => (
                      <article key={q.id} className="ws-panel" style={{ padding: '16px 18px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                            <span className="tag tag-neutral mono">#{idx + 1}</span>
                            <span className="tag tag-cobalt mono">{q.subtest}</span>
                            {q.topic && (
                              <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                                {q.topic}
                              </span>
                            )}
                            <span className="tag tag-emerald mono">
                              Kunci: {String.fromCharCode(65 + (q.key?.correct_index ?? 0))}
                            </span>
                            {(q.image_url || (q.option_images || []).some(Boolean)) && (
                              <span className="tag tag-amber mono">
                                <ImageIcon size={11} /> Gambar Figural
                              </span>
                            )}
                          </div>

                          <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                            <button
                              type="button"
                              className="btn btn-subtle btn-sm"
                              onClick={() => {
                                setShowUrlSlot({});
                                const padded = [...(q.options || [])];
                                while (padded.length < 5) padded.push('');
                                const paddedImgs = [...(q.option_images || [])];
                                while (paddedImgs.length < 5) paddedImgs.push('');
                                setEditingQuestion({
                                  ...q,
                                  image_url: q.image_url || '',
                                  options: padded,
                                  option_images: paddedImgs,
                                  key: {
                                    correct_index: q.key?.correct_index ?? 0,
                                    option_scores: q.key?.option_scores || [1, 2, 3, 4, 5],
                                    weight: q.key?.weight ?? 5,
                                    explanation: q.key?.explanation ?? '',
                                  },
                                });
                              }}
                              aria-label="Edit soal ini"
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={async () => {
                                const ok = await confirm({
                                  title: `Hapus Soal Nomor ${idx + 1}?`,
                                  description: 'Butir soal ini akan dihapus dari paket tryout.',
                                  confirmLabel: 'Hapus',
                                  tone: 'danger',
                                });
                                if (!ok) return;
                                await adminDeleteQuestion(q.id);
                                notify.success('Soal dihapus.');
                                await loadBankQuestions(activeBank.id);
                                await loadTryouts();
                              }}
                              aria-label="Hapus soal ini"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>

                        <p style={{ fontWeight: 600, fontSize: '14.5px', marginTop: '10px' }}>{q.body}</p>
                        {q.image_url && (
                          <div className="adm-list-q-thumb">
                            <img src={q.image_url} alt={`Gambar soal #${idx + 1}`} loading="lazy" />
                          </div>
                        )}
                        {Array.isArray(q.option_images) && q.option_images.some(Boolean) && (
                          <div className="adm-list-opt-thumbs">
                            {q.option_images.map((imgUrl, oIdx) =>
                              imgUrl ? (
                                <div key={oIdx} className="adm-list-opt-thumb">
                                  <span className="mono">{String.fromCharCode(65 + oIdx)}</span>
                                  <img src={imgUrl} alt={`Opsi ${String.fromCharCode(65 + oIdx)}`} loading="lazy" />
                                </div>
                              ) : null
                            )}
                          </div>
                        )}
                        {q.key?.explanation && (
                          <p style={{ marginTop: '6px', fontSize: '13px', color: 'var(--ink-secondary)' }}>
                            <strong>Pembahasan:</strong> {q.key.explanation}
                          </p>
                        )}
                      </article>
                    ))
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {/* ====================================================================
            TAB 2: VOUCHER GENERATOR & LIST
           ==================================================================== */}
        {tab === 'vouchers' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <form className="ws-panel ws-panel-strong" onSubmit={handleCreateVouchers}>
              <h2 style={{ fontSize: '20px', fontWeight: 800, marginBottom: '14px' }}>
                Generator Kode Voucher Akses
              </h2>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))',
                  gap: '14px',
                }}
              >
                <div className="field">
                  <label className="field-label">Jumlah Kode</label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    className="input mono"
                    value={vForm.count}
                    onChange={(e) => setVForm({ ...vForm, count: e.target.value })}
                    required
                  />
                </div>
                <div className="field">
                  <label className="field-label">Cakupan Paket / Kategori</label>
                  <select
                    className="select"
                    value={vForm.scope}
                    onChange={(e) => setVForm({ ...vForm, scope: e.target.value })}
                  >
                    {tryouts.some((t) => !t.is_free) && (
                      <optgroup label="Paket Tryout Berbayar Spesifik">
                        {tryouts
                          .filter((t) => !t.is_free)
                          .map((t) => (
                            <option key={t.id} value={`tryout:${t.id}`}>
                              [{categoryLabel(t.category)}] {t.title} ({t.question_count} Soal)
                            </option>
                          ))}
                      </optgroup>
                    )}
                    <optgroup label="Bundel Kategori">
                      <option value="all">Semua Kategori (All-Access)</option>
                      {CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          Semua Paket {c.name}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>
                <div className="field">
                  <label className="field-label">Masa Aktif (Hari)</label>
                  <input
                    type="number"
                    min="1"
                    max="1095"
                    className="input mono"
                    value={vForm.days}
                    onChange={(e) => setVForm({ ...vForm, days: e.target.value })}
                    required
                  />
                </div>
                <div className="field">
                  <label className="field-label">Kuota Peserta / Kode</label>
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    className="input mono"
                    value={vForm.maxUses}
                    onChange={(e) => setVForm({ ...vForm, maxUses: e.target.value })}
                    required
                  />
                </div>
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label className="field-label">Catatan Pesanan / Nama Pembeli (Opsional)</label>
                  <input
                    className="input"
                    placeholder="Contoh: Batch Bimbel Intensif Oktober / Pembeli WA"
                    value={vForm.note}
                    onChange={(e) => setVForm({ ...vForm, note: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ marginTop: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>Durasi cepat:</span>
                  {[30, 90, 180, 365].map((d) => (
                    <button
                      key={d}
                      type="button"
                      className="btn btn-subtle btn-sm"
                      onClick={() => setVForm({ ...vForm, days: d })}
                    >
                      {d}h
                    </button>
                  ))}
                </div>
                <button type="submit" className="btn btn-accent" disabled={creatingVouchers}>
                  <Ticket size={15} /> {creatingVouchers ? 'Membuat...' : 'Buat Kode Voucher'}
                </button>
              </div>
            </form>

            {freshCodes.length > 0 && (
              <div className="ws-panel" style={{ background: 'var(--bg-subtle)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '8px', flexWrap: 'wrap' }}>
                  <strong>Kode Baru Dibuat ({freshCodes.length})</strong>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={async () => {
                      const ok = await copyClipboard(freshCodes.map((c) => c.code).join('\n'));
                      if (ok) notify.success('Seluruh kode baru disalin ke clipboard.');
                    }}
                  >
                    <Copy size={14} /> Salin Semua
                  </button>
                </div>
                <pre className="mono" style={{ margin: 0, fontSize: '14px', whiteSpace: 'pre-wrap' }}>
                  {freshCodes.map((c) => c.code).join('\n')}
                </pre>
              </div>
            )}

            {/* Desktop Voucher Table */}
            <div className="ws-table-wrap adm-desktop-table">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>Kode Voucher</th>
                    <th>Cakupan</th>
                    <th>Durasi</th>
                    <th>Pemakaian</th>
                    <th>Catatan</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {vouchers.map((v) => (
                    <tr key={v.id}>
                      <td className="mono" style={{ fontWeight: 800 }}>
                        {v.code}
                      </td>
                      <td>{scopeLabel(v.scope, tryouts)}</td>
                      <td className="mono">{v.duration_days} hari</td>
                      <td>
                        <span
                          className={`tag mono ${
                            v.used_count >= v.max_uses ? 'tag-neutral' : 'tag-emerald'
                          }`}
                        >
                          {v.used_count} / {v.max_uses} peserta
                        </span>
                      </td>
                      <td style={{ color: 'var(--ink-secondary)' }}>{v.note || '-'}</td>
                      <td>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            type="button"
                            className="btn btn-subtle btn-sm"
                            onClick={() => handleCopyVoucherMsg(v)}
                          >
                            <Copy size={13} /> Pesan WA
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            aria-label="Hapus voucher"
                            onClick={() => handleRemoveVoucher(v)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Voucher Cards */}
            <div className="adm-mobile-cards">
              {vouchers.map((v) => (
                <article key={v.id} className="adm-m-card">
                  <div className="adm-m-card-top">
                    <strong className="mono" style={{ fontSize: '16px', letterSpacing: '0.04em' }}>
                      {v.code}
                    </strong>
                    <span
                      className={`tag mono ${
                        v.used_count >= v.max_uses ? 'tag-neutral' : 'tag-emerald'
                      }`}
                    >
                      {v.used_count}/{v.max_uses} peserta
                    </span>
                  </div>

                  <div className="adm-m-meta">
                    <span>{scopeLabel(v.scope, tryouts)}</span>
                    <span>•</span>
                    <span className="mono">{v.duration_days} hari</span>
                  </div>

                  {v.note && (
                    <p style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>{v.note}</p>
                  )}

                  <div className="adm-m-actions">
                    <button
                      type="button"
                      className="btn btn-subtle btn-sm"
                      style={{ flex: 1 }}
                      onClick={async () => {
                        if (await copyClipboard(v.code)) notify.success('Kode disalin.');
                      }}
                    >
                      <Copy size={13} /> Salin Kode
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => handleCopyVoucherMsg(v)}
                    >
                      <Copy size={13} /> Pesan WA
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      aria-label="Hapus voucher"
                      onClick={() => handleRemoveVoucher(v)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}

        {/* ====================================================================
            TAB 3: RESULTS & EXCEL EXPORT
           ==================================================================== */}
        {tab === 'results' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div className="adm-toolbar-row">
              <div>
                <h2 style={{ fontSize: '21px', fontWeight: 800 }}>Rekap Hasil & Peringkat Peserta</h2>
                <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
                  File Excel diunduh tanpa alamat email peserta sehingga aman dibagikan ke grup belajar.
                </p>
              </div>

              <div className="adm-toolbar-controls" style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <select
                  className="select"
                  value={selectedResultTryout}
                  onChange={(e) => setSelectedResultTryout(e.target.value)}
                  style={{ width: 'auto' }}
                >
                  <option value="">Semua Paket Tryout</option>
                  {tryouts.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>

                {resultRows.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-accent"
                    onClick={() => {
                      const title =
                        tryouts.find((t) => t.id === selectedResultTryout)?.title || 'Semua-Tryout';
                      exportLeaderboardToExcel(title, resultRows, passingGrades);
                      notify.success('Rekap Excel berhasil diunduh.');
                    }}
                  >
                    <FileSpreadsheet size={16} /> Unduh Excel (.xlsx)
                  </button>
                )}
              </div>
            </div>

            {resultRows.length === 0 ? (
              <div className="ws-panel">Belum ada hasil pengerjaan untuk filter ini.</div>
            ) : (
              <>
                <div className="ws-table-wrap adm-desktop-table">
                  <table className="ws-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Nama Peserta</th>
                        <th>Paket</th>
                        <th>Skor</th>
                        <th>Durasi (Mnt)</th>
                        <th>Waktu Selesai</th>
                        <th>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {resultRows.map((r, i) => (
                        <tr key={r.attempt_id}>
                          <td className="mono">#{i + 1}</td>
                          <td>
                            <strong>{r.full_name}</strong>
                          </td>
                          <td>{r.tryout_title}</td>
                          <td className="mono" style={{ fontWeight: 800 }}>
                            {r.score}
                          </td>
                          <td className="mono">
                            {r.duration_seconds ? Math.round((r.duration_seconds / 60) * 10) / 10 : '-'}
                          </td>
                          <td style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                            {new Date(r.finished_at).toLocaleString('id-ID')}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              aria-label="Hapus hasil ujian ini"
                              onClick={() => handleRemoveResult(r)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Result Cards */}
                <div className="adm-mobile-cards">
                  {resultRows.map((r, i) => (
                    <article key={r.attempt_id} className="adm-m-card">
                      <div className="adm-m-card-top">
                        <div>
                          <span className="tag tag-neutral mono" style={{ marginBottom: '4px' }}>
                            PERINGKAT #{i + 1}
                          </span>
                          <strong style={{ display: 'block', fontSize: '16px' }}>
                            {r.full_name}
                          </strong>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <span style={{ fontSize: '11px', color: 'var(--ink-muted)', display: 'block' }}>
                            SKOR
                          </span>
                          <strong className="mono" style={{ fontSize: '22px' }}>
                            {r.score}
                          </strong>
                        </div>
                      </div>

                      <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
                        {r.tryout_title}
                      </p>

                      <div className="adm-m-actions" style={{ justifyContent: 'space-between' }}>
                        <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                          {r.duration_seconds
                            ? `${Math.round((r.duration_seconds / 60) * 10) / 10} mnt · `
                            : ''}
                          {new Date(r.finished_at).toLocaleDateString('id-ID')}
                        </span>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleRemoveResult(r)}
                        >
                          <Trash2 size={14} /> Hapus
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* ====================================================================
            TAB 4: STUDENTS DIRECTORY
           ==================================================================== */}
        {tab === 'students' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div className="adm-toolbar-row">
              <div>
                <h2 style={{ fontSize: '21px', fontWeight: 800 }}>Direktori Akun Peserta & Co-Admin</h2>
                <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
                  {isFullAdmin
                    ? 'Atur peran Co-Admin secara manual dan reset kata sandi peserta secara instan tanpa memakai kuota email Brevo.'
                    : 'Cari akun peserta terdaftar dan bantu reset kata sandi peserta secara manual bila email reset sedang penuh.'}
                </p>
              </div>
              <div className="adm-toolbar-controls">
                <input
                  type="search"
                  className="input"
                  placeholder="Cari nama atau email..."
                  aria-label="Cari peserta"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  style={{ maxWidth: '300px' }}
                />
              </div>
            </div>

            {/* Desktop Students Table */}
            <div className="ws-table-wrap adm-desktop-table">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>Nama Lengkap</th>
                    <th>Email</th>
                    <th>Peran</th>
                    <th>Formasi SKD</th>
                    <th>Target</th>
                    <th>Terdaftar</th>
                    <th>Tindakan Manual</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => {
                    const isSelf = s.id === currentUser?.id;
                    const canEditRole = isFullAdmin && s.role !== 'admin' && !isSelf;
                    const canResetPass =
                      s.role !== 'admin' &&
                      !isSelf &&
                      (isFullAdmin || s.role === 'student');

                    return (
                      <tr key={s.id}>
                        <td>
                          <strong>{s.full_name || '-'}</strong>
                          {isSelf && (
                            <span className="tag tag-neutral mono" style={{ marginLeft: '6px', fontSize: '10.5px' }}>
                              ANDA
                            </span>
                          )}
                        </td>
                        <td className="mono" style={{ fontSize: '13px' }}>
                          {s.email}
                        </td>
                        <td>
                          {canEditRole ? (
                            <select
                              className="select"
                              aria-label={`Ubah peran ${s.full_name || s.email}`}
                              value={s.role === 'coadmin' ? 'coadmin' : 'student'}
                              disabled={roleBusyId === s.id}
                              onChange={(e) => handleChangeUserRole(s, e.target.value)}
                              style={{
                                width: 'auto',
                                minHeight: '32px',
                                padding: '4px 10px',
                                fontSize: '12.5px',
                                fontWeight: 700,
                              }}
                            >
                              <option value="student">Peserta (student)</option>
                              <option value="coadmin">Co-Admin</option>
                            </select>
                          ) : (
                            <span
                              className={`tag ${
                                s.role === 'admin'
                                  ? 'tag-accent'
                                  : s.role === 'coadmin'
                                  ? 'tag-cobalt'
                                  : 'tag-neutral'
                              }`}
                            >
                              {s.role === 'coadmin' ? 'co-admin' : s.role}
                            </span>
                          )}
                        </td>
                        <td style={{ textTransform: 'capitalize' }}>{s.formation_type || 'umum'}</td>
                        <td className="mono" style={{ textTransform: 'uppercase' }}>
                          {s.target_exam || 'cpns'}
                        </td>
                        <td style={{ color: 'var(--ink-muted)', fontSize: '13px' }}>
                          {s.created_at
                            ? new Date(s.created_at).toLocaleDateString('id-ID')
                            : '-'}
                        </td>
                        <td>
                          {canResetPass ? (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openResetPasswordModal(s)}
                            >
                              <KeyRound size={13} /> Reset Sandi
                            </button>
                          ) : (
                            <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Student Cards */}
            <div className="adm-mobile-cards">
              {students.map((s) => {
                const isSelf = s.id === currentUser?.id;
                const canEditRole = isFullAdmin && s.role !== 'admin' && !isSelf;
                const canResetPass =
                  s.role !== 'admin' &&
                  !isSelf &&
                  (isFullAdmin || s.role === 'student');

                return (
                  <article key={s.id} className="adm-m-card">
                    <div className="adm-m-card-top">
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ fontSize: '16px', display: 'block' }}>
                          {s.full_name || '-'}
                        </strong>
                        <span
                          className="mono"
                          style={{
                            fontSize: '12.5px',
                            color: 'var(--ink-secondary)',
                            wordBreak: 'break-all',
                          }}
                        >
                          {s.email}
                        </span>
                      </div>
                      <span
                        className={`tag ${
                          s.role === 'admin'
                            ? 'tag-accent'
                            : s.role === 'coadmin'
                            ? 'tag-cobalt'
                            : 'tag-neutral'
                        }`}
                      >
                        {s.role === 'coadmin' ? 'co-admin' : s.role}
                      </span>
                    </div>

                    <div className="adm-m-meta">
                      <span className="tag tag-cobalt mono">
                        {(s.target_exam || 'cpns').toUpperCase()}
                      </span>
                      <span style={{ textTransform: 'capitalize' }}>
                        Formasi {s.formation_type || 'umum'}
                      </span>
                      {s.created_at && (
                        <>
                          <span>•</span>
                          <span>Daftar {new Date(s.created_at).toLocaleDateString('id-ID')}</span>
                        </>
                      )}
                    </div>

                    {(canEditRole || canResetPass) && (
                      <div className="adm-m-actions" style={{ alignItems: 'center' }}>
                        {canEditRole && (
                          <select
                            className="select"
                            aria-label={`Ubah peran ${s.full_name || s.email}`}
                            value={s.role === 'coadmin' ? 'coadmin' : 'student'}
                            disabled={roleBusyId === s.id}
                            onChange={(e) => handleChangeUserRole(s, e.target.value)}
                            style={{ flex: 1, minHeight: '36px', fontSize: '13px', fontWeight: 700 }}
                          >
                            <option value="student">Peran: Peserta</option>
                            <option value="coadmin">Peran: Co-Admin</option>
                          </select>
                        )}
                        {canResetPass && (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            style={{ flex: canEditRole ? '0 0 auto' : 1 }}
                            onClick={() => openResetPasswordModal(s)}
                          >
                            <KeyRound size={13} /> Reset Sandi
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* ====================================================================
            TAB 5: LYNK.ID AUTOMATIC PAYMENTS & TRANSACTION LOG
           ==================================================================== */}
        {tab === 'payments' && (
          <AdminLynkTab
            tryouts={tryouts}
            userRole={userRole}
            onNavigateToTryouts={() => setTab('tryouts')}
          />
        )}

        {/* ====================================================================
            TAB 6: BONUS MATERI PDF & LOG REFERRAL
           ==================================================================== */}
        {tab === 'materials' && <AdminReferralTab />}
        </main>
      </div>

      {/* Modal Reset Kata Sandi Manual (Bebas Limit Brevo / Email SMTP) */}
      <AnimatePresence>
        {resetTarget && (
          <motion.div
            className="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !resetBusy && setResetTarget(null)}
          >
            <motion.div
              className="modal-box"
              role="dialog"
              aria-modal="true"
              aria-labelledby="reset-pass-modal-title"
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: '460px', display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                <div>
                  <span className="tag tag-cobalt mono" style={{ marginBottom: '6px' }}>
                    TANPA KUOTA EMAIL BREVO
                  </span>
                  <h3 id="reset-pass-modal-title" style={{ fontSize: '19px', fontWeight: 800 }}>
                    Reset Kata Sandi Manual
                  </h3>
                </div>
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  aria-label="Tutup"
                  disabled={resetBusy}
                  onClick={() => setResetTarget(null)}
                >
                  <X size={15} />
                </button>
              </div>

              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-subtle)',
                  fontSize: '13.5px',
                }}
              >
                <strong style={{ display: 'block' }}>{resetTarget.full_name || 'Peserta'}</strong>
                <span className="mono" style={{ color: 'var(--ink-secondary)', fontSize: '12.5px' }}>
                  {resetTarget.email}
                </span>
              </div>

              {resetDonePass ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div
                    style={{
                      padding: '14px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--emerald-soft)',
                      border: '1px solid var(--emerald)',
                    }}
                  >
                    <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--emerald)', display: 'block' }}>
                      KATA SANDI BARU AKTIF SEKARANG:
                    </span>
                    <strong className="mono" style={{ fontSize: '20px', display: 'block', marginTop: '4px' }}>
                      {resetDonePass}
                    </strong>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-subtle btn-sm"
                      style={{ flex: 1 }}
                      onClick={async () => {
                        if (await copyClipboard(resetDonePass)) {
                          notify.success('Kata sandi baru disalin.');
                        }
                      }}
                    >
                      <Copy size={14} /> Salin Sandi
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ flex: 1 }}
                      onClick={async () => {
                        const msg = `Halo ${resetTarget.full_name || 'Peserta'}, kata sandi akun Nexora kamu (${resetTarget.email}) telah direset oleh Admin.\n\nKata Sandi Baru: ${resetDonePass}\n\nSilakan langsung masuk di ${window.location.origin}`;
                        if (await copyClipboard(msg)) {
                          notify.success('Pesan siap kirim untuk WhatsApp berhasil disalin!');
                        }
                      }}
                    >
                      <Copy size={14} /> Salin Pesan WA
                    </button>
                  </div>

                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setResetTarget(null)}
                  >
                    Selesai
                  </button>
                </div>
              ) : (
                <form onSubmit={handleConfirmResetPassword} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div className="field">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label className="field-label" htmlFor="manual-reset-pass">
                        Kata Sandi Baru (Min. 6 Karakter)
                      </label>
                      <button
                        type="button"
                        className="btn btn-subtle btn-sm"
                        style={{ minHeight: '26px', padding: '2px 8px', fontSize: '11.5px' }}
                        onClick={() => setResetPass(generateRandomPass())}
                      >
                        <RefreshCw size={11} /> Acak Sandi
                      </button>
                    </div>

                    <div style={{ position: 'relative' }}>
                      <input
                        id="manual-reset-pass"
                        type={showResetPass ? 'text' : 'password'}
                        className="input mono"
                        value={resetPass}
                        onChange={(e) => setResetPass(e.target.value)}
                        minLength={6}
                        style={{ paddingRight: '42px', fontWeight: 700 }}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowResetPass((v) => !v)}
                        aria-label={showResetPass ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                        style={{
                          position: 'absolute',
                          right: '8px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--ink-muted)',
                          padding: '6px',
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        {showResetPass ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                    <span className="field-hint">
                      Kata sandi langsung aktif detik ini juga tanpa mengirim email Brevo/Supabase.
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-subtle"
                      disabled={resetBusy}
                      onClick={() => setResetTarget(null)}
                    >
                      Batal
                    </button>
                    <button type="submit" className="btn btn-accent" disabled={resetBusy}>
                      <KeyRound size={15} /> {resetBusy ? 'Menyimpan...' : 'Simpan Sandi Baru'}
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
