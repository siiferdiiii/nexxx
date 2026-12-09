import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useFeedback } from '../components/FeedbackContext.jsx';
import {
  fetchPaymentProducts,
  adminSavePaymentProduct,
  adminDeletePaymentProduct,
  adminFetchPaymentOrders,
  adminReassignOrderEmail,
  fetchWebhookHealth,
  adminManualGrantTryout,
} from '../lib/api.js';
import { categoryLabel, scopeLabel } from '../lib/scoring.js';

const rupiah = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');

async function copyClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function makeProductCodeFromTryout(tryout) {
  const cat = String(tryout?.category || 'TO')
    .toUpperCase()
    .slice(0, 4);
  const idClean = String(tryout?.id || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
  const suffix = idClean.slice(0, 4) || String(Math.floor(1000 + Math.random() * 9000));
  return `TO-${cat}-${suffix}`;
}

function buildDraftFromTryout(tryout) {
  const code = makeProductCodeFromTryout(tryout);
  const modeDesc =
    tryout?.scoring_mode === 'skd'
      ? 'Penilaian presisi CAT BKN (TWK/TIU +5, TKP skala 1–5)'
      : tryout?.scoring_mode === 'irt'
      ? 'Skala penilaian terstandar 0–1000'
      : 'Penilaian otomatis terstandar';

  return {
    id: null,
    tryout_id: tryout?.id || '',
    product_code: code,
    display_name: tryout?.title || '',
    subtitle: tryout?.subtitle || '',
    duration_days: 30,
    price_idr: 35000,
    strike_price_idr: '',
    lynk_title_keyword: code,
    checkout_url: '',
    featuresText: [
      `${tryout?.question_count ?? 0} butir soal · Durasi ${tryout?.duration_minutes ?? 60} menit`,
      modeDesc,
      'Timer server anti-reset & penanda soal Ragu-ragu',
      'Pembahasan lengkap & papan peringkat peserta',
    ].join('\n'),
    is_featured: false,
    is_active: true,
    sort_order: 1,
  };
}

export default function AdminLynkTab({ tryouts = [], userRole = 'admin', onNavigateToTryouts }) {
  const { notify, confirm } = useFeedback();
  const isFullAdmin = userRole === 'admin';

  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  const [editingProd, setEditingProd] = useState(null);
  const [savingProd, setSavingProd] = useState(false);

  // Quick URL inline edits so Admin can paste Lynk.id links in 1 click
  const [urlDrafts, setUrlDrafts] = useState({});
  const [savingUrlId, setSavingUrlId] = useState(null);

  // Inline email fix for pending_signup orders
  const [fixOrderId, setFixOrderId] = useState(null);
  const [fixEmail, setFixEmail] = useState('');
  const [fixingBusy, setFixingBusy] = useState(false);

  // Webhook server diagnostics & 1-click manual activation
  const [webhookHealth, setWebhookHealth] = useState(null);
  const [manualForm, setManualForm] = useState({
    tryoutId: '',
    email: '',
    days: 30,
  });
  const [manualBusy, setManualBusy] = useState(false);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/lynk-webhook`
      : 'https://nexxx-ora.vercel.app/api/lynk-webhook';

  // HANYA paket tryout dari Bank Tryout & Soal yang status aksesnya TIDAK GRATIS (is_free === false)
  const paidTryouts = useMemo(() => tryouts.filter((t) => !t.is_free), [tryouts]);

  // Paket tryout berbayar yang belum didaftarkan ke produk Lynk.id
  const unlistedPaidTryouts = useMemo(
    () => paidTryouts.filter((t) => !products.some((p) => p.tryout_id === t.id)),
    [paidTryouts, products]
  );

  // Opsi dropdown saat tambah / edit produk
  const selectableTryouts = useMemo(() => {
    if (!editingProd) return unlistedPaidTryouts;
    return paidTryouts.filter(
      (t) =>
        t.id === editingProd.tryout_id ||
        !products.some((p) => p.tryout_id === t.id && p.id !== editingProd.id)
    );
  }, [editingProd, paidTryouts, products, unlistedPaidTryouts]);

  const loadAll = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      try {
        const [prods, ords] = await Promise.all([
          fetchPaymentProducts({ includeInactive: true }),
          adminFetchPaymentOrders(),
        ]);
        setProducts(prods);
        setOrders(ords);
        const drafts = {};
        prods.forEach((p) => {
          drafts[p.product_code] = p.checkout_url || '';
        });
        setUrlDrafts(drafts);
      } catch (err) {
        notify.error(err.message || 'Gagal memuat data pembayaran Lynk.id.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    loadAll();
    fetchWebhookHealth()
      .then(setWebhookHealth)
      .catch(() => setWebhookHealth(null));
  }, [loadAll]);

  useEffect(() => {
    if (!manualForm.tryoutId && paidTryouts.length > 0) {
      setManualForm((prev) => ({ ...prev, tryoutId: paidTryouts[0].id }));
    }
  }, [paidTryouts, manualForm.tryoutId]);

  const handleManualGrant = async (e) => {
    e.preventDefault();
    if (!manualForm.tryoutId || !manualForm.email.trim()) {
      notify.error('Pilih paket tryout berbayar dan isi email peserta.');
      return;
    }
    setManualBusy(true);
    try {
      const res = await adminManualGrantTryout(manualForm);
      if (res.status === 'activated') {
        notify.success(`Paket langsung aktif untuk akun ${manualForm.email.trim()}!`);
      } else {
        notify.info(
          `Akses dicatat untuk ${manualForm.email.trim()} dan akan aktif otomatis saat email tersebut mendaftar akun.`
        );
      }
      setManualForm((prev) => ({ ...prev, email: '' }));
      await loadAll({ silent: true });
    } catch (err) {
      notify.error(err.message);
    } finally {
      setManualBusy(false);
    }
  };

  const openAddFormForTryout = (tryout) => {
    const target = tryout || unlistedPaidTryouts[0];
    if (!target) {
      if (paidTryouts.length === 0) {
        notify.info(
          'Belum ada paket Berbayar di Bank Tryout & Soal. Ubah akses paket dari Gratis ke Berbayar terlebih dahulu.'
        );
      } else {
        notify.info('Seluruh paket tryout berbayar sudah ditambahkan ke daftar produk Lynk.id.');
      }
      return;
    }
    setEditingProd(buildDraftFromTryout(target));
  };

  const handleSelectTryoutInForm = (tryoutId) => {
    const picked = paidTryouts.find((t) => t.id === tryoutId);
    if (!picked) return;
    const fresh = buildDraftFromTryout(picked);
    setEditingProd((prev) => ({
      ...prev,
      tryout_id: picked.id,
      product_code: prev?.id ? prev.product_code : fresh.product_code,
      lynk_title_keyword: prev?.id ? prev.lynk_title_keyword : fresh.lynk_title_keyword,
      display_name: fresh.display_name,
      subtitle: fresh.subtitle,
      featuresText: fresh.featuresText,
    }));
  };

  const handleQuickSaveUrl = async (prod) => {
    if (!isFullAdmin) {
      notify.error('Hanya Admin Utama yang dapat mengubah URL checkout produk.');
      return;
    }
    const nextUrl = (urlDrafts[prod.product_code] || '').trim();
    setSavingUrlId(prod.product_code);
    try {
      const saved = await adminSavePaymentProduct({
        ...prod,
        checkout_url: nextUrl,
        onlyUpdatingUrl: true,
      });
      setProducts((prev) =>
        prev.map((item) =>
          item.product_code === prod.product_code
            ? { ...item, ...saved, checkout_url: nextUrl }
            : item
        )
      );
      notify.success(`Link checkout untuk ${prod.display_name} berhasil disimpan!`);
      await loadAll({ silent: true });
    } catch (err) {
      notify.error(err.message);
    } finally {
      setSavingUrlId(null);
    }
  };

  const handleSaveFullProduct = async (e) => {
    e.preventDefault();
    if (!editingProd?.tryout_id) {
      notify.error('Pilih paket tryout berbayar terlebih dahulu.');
      return;
    }
    setSavingProd(true);
    try {
      const features = String(editingProd.featuresText || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      await adminSavePaymentProduct({
        ...editingProd,
        features,
      });
      notify.success('Produk tryout berbayar berhasil disimpan ke katalog Lynk.id!');
      setEditingProd(null);
      await loadAll({ silent: true });
    } catch (err) {
      notify.error(err.message);
    } finally {
      setSavingProd(false);
    }
  };

  const handleDeleteProd = async (prod) => {
    const ok = await confirm({
      title: `Hapus Produk "${prod.display_name}" dari Lynk.id?`,
      description:
        'Produk ini dihapus dari daftar pembelian Lynk.id (paket soalnya di Bank Tryout & Soal tetap aman dan tidak ikut terhapus).',
      confirmLabel: 'Hapus dari Produk',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await adminDeletePaymentProduct(prod.id);
      notify.success('Produk dihapus dari daftar pembelian.');
      await loadAll({ silent: true });
    } catch (err) {
      notify.error(err.message);
    }
  };

  const handleFixEmail = async (order) => {
    if (!fixEmail.trim()) return;
    setFixingBusy(true);
    try {
      const res = await adminReassignOrderEmail(order.id, fixEmail);
      if (res.status === 'activated') {
        notify.success(`Paket langsung aktif untuk akun ${fixEmail.trim()}!`);
      } else {
        notify.info(
          `Email pesanan diperbarui ke ${fixEmail.trim()}. Paket akan otomatis aktif begitu email tersebut mendaftar.`
        );
      }
      setFixOrderId(null);
      setFixEmail('');
      await loadAll({ silent: true });
    } catch (err) {
      notify.error(err.message);
    } finally {
      setFixingBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {/* Panduan & Salin URL Webhook */}
      <section className="ws-panel ws-panel-strong" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div className="adm-toolbar-row">
          <div>
            <span className="tag tag-accent mono" style={{ marginBottom: '6px' }}>
              WEBHOOK OTOMATIS PER PAKET TRYOUT
            </span>
            <h2 style={{ fontSize: '20px', fontWeight: 800 }}>Integrasi Pembayaran Lynk.id</h2>
            <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)', marginTop: '4px', maxWidth: '72ch' }}>
              1. Hanya paket di <strong>Bank Tryout & Soal</strong> yang berstatus <strong>Berbayar / Voucher</strong> (tidak gratis) yang bisa dijual di sini.
              <br />
              2. Saat membuat produk di Lynk.id, cantumkan <strong>Kode Produk</strong> pada judul produk Lynk.id (contoh:{' '}
              <code className="mono">[TO-CPNS-XXXX] Tryout SKD CPNS</code>), lalu tempel link produknya di bawah. Begitu peserta membayar, hanya paket tryout tersebut yang otomatis terbuka!
            </p>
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
          <Link2 size={16} style={{ color: 'var(--cobalt)', flexShrink: 0 }} />
          <code
            className="mono"
            style={{ fontSize: '13px', fontWeight: 700, flex: 1, minWidth: '200px', wordBreak: 'break-all' }}
          >
            {webhookUrl}
          </code>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={async () => {
              if (await copyClipboard(webhookUrl)) {
                notify.success('URL Webhook disalin! Tempelkan di pengaturan Webhook Lynk.id.');
              }
            }}
          >
            <Copy size={13} /> Salin URL Webhook
          </button>
        </div>

        {webhookHealth && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {webhookHealth.supabaseReady && webhookHealth.serviceRoleValid ? (
              <span className="tag tag-emerald mono">
                ✓ SUPABASE SERVICE_ROLE AKTIF
              </span>
            ) : webhookHealth.detectedKeyRole === 'anon' ? (
              <span className="tag tag-crimson">
                ⚠ SUPABASE_SERVICE_ROLE_KEY di Vercel salah terisi Anon Key! Ganti dengan Secret / service_role Key.
              </span>
            ) : (
              <span className="tag tag-amber">
                ⚠ SUPABASE_SERVICE_ROLE_KEY belum terbaca di Vercel Environment Variables.
              </span>
            )}
            <span className={`tag mono ${webhookHealth.signatureProtection ? 'tag-cobalt' : 'tag-neutral'}`}>
              {webhookHealth.signatureProtection
                ? '✓ SIGNATURE LYNK_MERCHANT_KEY AKTIF'
                : 'SIGNATURE MERCHANT KEY BELUM DISET'}
            </span>
          </div>
        )}
      </section>

      {/* Header Daftar Produk */}
      <div className="adm-page-head">
        <div>
          <h2 style={{ fontSize: '20px', fontWeight: 800 }}>Produk Tryout Berbayar & Link Checkout Lynk.id</h2>
          <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
            Pilih paket berbayar dari Bank Tryout & Soal, tentukan harga, lalu tempel link checkout Lynk.id.
          </p>
        </div>
        {unlistedPaidTryouts.length > 0 && (
          <button
            type="button"
            className="btn btn-accent btn-sm"
            onClick={() => openAddFormForTryout(unlistedPaidTryouts[0])}
          >
            <Plus size={15} /> Tambah dari Bank Tryout ({unlistedPaidTryouts.length})
          </button>
        )}
      </div>

      {/* Shortcut 1-Klik untuk Paket Berbayar di Bank Tryout yang Belum Ditambahkan */}
      {!editingProd && unlistedPaidTryouts.length > 0 && (
        <section
          className="ws-panel"
          style={{
            background: 'var(--bg-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '14px' }}>
              Paket Berbayar di Bank Soal yang Siap Dijual ({unlistedPaidTryouts.length} paket):
            </strong>
            <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
              Klik untuk langsung mengatur harga & link Lynk.id
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {unlistedPaidTryouts.map((t) => (
              <div
                key={t.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                  flexWrap: 'wrap',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--line)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '2px' }}>
                    <span className="tag tag-cobalt mono">{categoryLabel(t.category)}</span>
                    <span className="tag tag-neutral mono">{t.question_count} Soal · {t.duration_minutes} mnt</span>
                    {!t.is_published && <span className="tag tag-amber">Masih Draf</span>}
                  </div>
                  <strong style={{ fontSize: '14.5px', display: 'block' }}>{t.title}</strong>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => openAddFormForTryout(t)}
                >
                  <Plus size={14} /> Jadikan Produk Lynk.id
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Info jika sama sekali belum ada paket berbayar di Bank Tryout & Soal */}
      {paidTryouts.length === 0 && (
        <section className="ws-panel" style={{ display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'flex-start' }}>
          <span className="tag tag-amber">BELUM ADA PAKET BERBAYAR</span>
          <h3 style={{ fontSize: '17px', fontWeight: 800 }}>
            Semua paket di Bank Tryout & Soal saat ini masih berstatus Gratis
          </h3>
          <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)', maxWidth: '64ch' }}>
            Buka tab <strong>Bank Tryout & Soal</strong>, lalu buat paket baru dengan akses <strong>Berbayar / Voucher</strong> (atau klik tombol status akses <em>Gratis</em> pada tabel paket untuk mengubahnya menjadi <em>Berbayar</em>).
          </p>
          {onNavigateToTryouts && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onNavigateToTryouts}>
              <BookOpen size={14} /> Buka Bank Tryout & Soal
            </button>
          )}
        </section>
      )}

      {/* Form Tambah / Edit Produk Berbasis Paket Tryout Berbayar */}
      <AnimatePresence>
        {editingProd && (
          <motion.form
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            onSubmit={handleSaveFullProduct}
            className="ws-panel ws-panel-strong"
            style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 800 }}>
                {editingProd.id ? 'Edit Produk Paket Tryout' : 'Tambah Produk dari Bank Tryout Berbayar'}
              </h3>
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => setEditingProd(null)}
              >
                <X size={15} /> Batal
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))',
                gap: '12px',
              }}
            >
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="field-label">Pilih Paket Tryout Berbayar (dari Bank Tryout & Soal)</label>
                <select
                  className="select"
                  value={editingProd.tryout_id || ''}
                  onChange={(e) => handleSelectTryoutInForm(e.target.value)}
                  disabled={Boolean(editingProd.id)}
                  required
                >
                  <option value="" disabled>
                    -- Pilih Paket Tryout Berbayar --
                  </option>
                  {selectableTryouts.map((t) => (
                    <option key={t.id} value={t.id}>
                      [{categoryLabel(t.category)}] {t.title} ({t.question_count} Soal · {t.duration_minutes} mnt)
                    </option>
                  ))}
                </select>
                <span className="field-hint">
                  Hanya menampilkan paket dari Bank Tryout & Soal dengan akses Berbayar / Tidak Gratis.
                </span>
              </div>

              <div className="field">
                <label className="field-label">Kode Produk Unik</label>
                <input
                  className="input mono"
                  placeholder="Contoh: TO-CPNS-01"
                  value={editingProd.product_code}
                  onChange={(e) => {
                    const up = e.target.value.toUpperCase();
                    setEditingProd({
                      ...editingProd,
                      product_code: up,
                      lynk_title_keyword: up,
                    });
                  }}
                  required
                />
                <span className="field-hint">
                  Cantumkan kode ini di judul produk Lynk.id (misal: [{editingProd.product_code || 'KODE'}]).
                </span>
              </div>

              <div className="field">
                <label className="field-label">Harga Jual (Rp)</label>
                <input
                  type="number"
                  min="0"
                  className="input mono"
                  value={editingProd.price_idr}
                  onChange={(e) => setEditingProd({ ...editingProd, price_idr: e.target.value })}
                  required
                />
              </div>

              <div className="field">
                <label className="field-label">Harga Coret (Opsional)</label>
                <input
                  type="number"
                  min="0"
                  className="input mono"
                  placeholder="50000"
                  value={editingProd.strike_price_idr || ''}
                  onChange={(e) =>
                    setEditingProd({ ...editingProd, strike_price_idr: e.target.value })
                  }
                />
              </div>

              <div className="field">
                <label className="field-label">Masa Aktif Akses (Hari)</label>
                <input
                  type="number"
                  min="1"
                  className="input mono"
                  value={editingProd.duration_days}
                  onChange={(e) =>
                    setEditingProd({ ...editingProd, duration_days: e.target.value })
                  }
                  required
                />
              </div>

              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="field-label">Nama Tampilan Produk</label>
                <input
                  className="input"
                  value={editingProd.display_name}
                  onChange={(e) =>
                    setEditingProd({ ...editingProd, display_name: e.target.value })
                  }
                  required
                />
              </div>

              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="field-label">
                  Link Checkout Produk Lynk.id {!isFullAdmin && '(Khusus Admin Utama)'}
                </label>
                <input
                  type="url"
                  className="input"
                  placeholder={
                    isFullAdmin
                      ? 'https://lynk.id/usernamekamu/xxxx'
                      : 'Hanya Admin Utama yang dapat mengisi URL checkout'
                  }
                  value={editingProd.checkout_url || ''}
                  disabled={!isFullAdmin}
                  readOnly={!isFullAdmin}
                  onChange={(e) => {
                    if (!isFullAdmin) return;
                    setEditingProd({ ...editingProd, checkout_url: e.target.value });
                  }}
                />
                {!isFullAdmin && (
                  <span className="field-hint">
                    Peran Co-Admin dapat mengatur produk & harga, namun pengubahan URL checkout dikunci khusus Admin Utama.
                  </span>
                )}
              </div>

              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="field-label">Poin Keunggulan Paket (Satu baris per poin)</label>
                <textarea
                  className="textarea"
                  value={editingProd.featuresText || ''}
                  onChange={(e) =>
                    setEditingProd({ ...editingProd, featuresText: e.target.value })
                  }
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '18px', flexWrap: 'wrap' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={Boolean(editingProd.is_featured)}
                  onChange={(e) =>
                    setEditingProd({ ...editingProd, is_featured: e.target.checked })
                  }
                />
                Sorot sebagai Paket Utama
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={editingProd.is_active !== false}
                  onChange={(e) =>
                    setEditingProd({ ...editingProd, is_active: e.target.checked })
                  }
                />
                Tampilkan di Halaman Pembelian Peserta
              </label>
            </div>

            <div>
              <button type="submit" className="btn btn-primary" disabled={savingProd}>
                <Check size={16} /> {savingProd ? 'Menyimpan...' : 'Simpan Produk Tryout'}
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Kartu Produk Tryout Berbayar yang Sudah Terhubung */}
      {loading ? (
        <div className="ws-panel">Memuat produk pembayaran...</div>
      ) : products.length === 0 ? (
        <div className="ws-panel" style={{ color: 'var(--ink-secondary)', fontSize: '14px' }}>
          Belum ada produk Lynk.id yang ditambahkan. Pilih salah satu paket tryout berbayar di atas lalu klik{' '}
          <strong>Jadikan Produk Lynk.id</strong>.
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
            gap: '16px',
          }}
        >
          {products.map((prod) => {
            const linkedTryout =
              tryouts.find((t) => t.id === prod.tryout_id) || prod.tryouts || null;
            const becameFree = Boolean(linkedTryout?.is_free);
            const isDraft = linkedTryout ? !linkedTryout.is_published : false;

            return (
              <article
                key={prod.product_code}
                className="ws-panel"
                style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                  <div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '6px' }}>
                      <span className="tag tag-cobalt mono">[{prod.product_code}]</span>
                      {linkedTryout && (
                        <span className="tag tag-neutral">{categoryLabel(linkedTryout.category)}</span>
                      )}
                      <span className="tag tag-neutral mono">{prod.duration_days} Hari</span>
                      {prod.is_featured && <span className="tag tag-accent">Utama</span>}
                    </div>
                    <h3 style={{ fontSize: '17px', fontWeight: 800 }}>{prod.display_name}</h3>
                    {linkedTryout && (
                      <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)', marginTop: '2px' }}>
                        Paket Bank Soal: <strong>{linkedTryout.title}</strong> ({linkedTryout.question_count ?? '-'} soal)
                      </p>
                    )}
                    <strong className="mono" style={{ fontSize: '16px', color: 'var(--accent)', display: 'block', marginTop: '4px' }}>
                      {rupiah(prod.price_idr)}
                    </strong>
                  </div>

                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      className="btn btn-subtle btn-sm"
                      aria-label="Edit detail produk"
                      onClick={() =>
                        setEditingProd({
                          ...prod,
                          featuresText: Array.isArray(prod.features)
                            ? prod.features.join('\n')
                            : '',
                        })
                      }
                    >
                      <Edit3 size={14} />
                    </button>
                    {(isFullAdmin || !prod.checkout_url) && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        aria-label="Hapus produk"
                        onClick={() => handleDeleteProd(prod)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {(becameFree || isDraft) && (
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-xs)',
                      background: 'var(--amber-soft)',
                      color: 'var(--amber)',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                    <span>
                      {becameFree
                        ? 'Paket ini sedang disetel Gratis di Bank Soal (otomatis disembunyikan dari halaman beli).'
                        : 'Paket ini masih berstatus Draf di Bank Soal (terbitkan agar tampil ke peserta).'}
                    </span>
                  </div>
                )}

                <div className="field">
                  <label className="field-label" style={{ fontSize: '12px' }}>
                    {isFullAdmin ? (
                      <>
                        Link Checkout Lynk.id (sertakan <code className="mono">[{prod.product_code}]</code> di judul produk Lynk.id)
                      </>
                    ) : (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <Lock size={12} /> Link Checkout Lynk.id (Dikunci khusus Admin Utama)
                      </span>
                    )}
                  </label>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <input
                      type="url"
                      className="input"
                      style={{ flex: 1, minWidth: '180px', minHeight: '38px', fontSize: '13px' }}
                      placeholder={
                        isFullAdmin
                          ? 'https://lynk.id/username/produk...'
                          : 'Belum diatur oleh Admin Utama'
                      }
                      value={urlDrafts[prod.product_code] ?? ''}
                      disabled={!isFullAdmin}
                      readOnly={!isFullAdmin}
                      onChange={(e) => {
                        if (!isFullAdmin) return;
                        setUrlDrafts((prev) => ({
                          ...prev,
                          [prod.product_code]: e.target.value,
                        }));
                      }}
                    />
                    {isFullAdmin && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={savingUrlId === prod.product_code}
                        onClick={() => handleQuickSaveUrl(prod)}
                      >
                        {savingUrlId === prod.product_code ? '...' : 'Simpan Link'}
                      </button>
                    )}
                    {prod.checkout_url && (
                      <a
                        href={prod.checkout_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-subtle btn-sm"
                        title="Buka link checkout"
                      >
                        <ExternalLink size={14} />
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Aktivasi Manual 1-Klik (Untuk Susulkan Transaksi Sebelumnya / Pembeli Manual tanpa Kode Voucher) */}
      {paidTryouts.length > 0 && (
        <form
          onSubmit={handleManualGrant}
          className="ws-panel"
          style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
        >
          <div>
            <span className="tag tag-cobalt mono" style={{ marginBottom: '4px' }}>
              AKTIVASI INSTAN KE EMAIL
            </span>
            <h3 style={{ fontSize: '17.5px', fontWeight: 800 }}>
              Buka Akses Paket Berbayar Langsung ke Email Peserta
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
              Gunakan fitur ini untuk menyusulkan transaksi yang dilakukan sebelum webhook aktif atau mengaktifkan pembeli langsung tanpa perlu kode voucher.
            </p>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
              gap: '10px',
              alignItems: 'end',
            }}
          >
            <div className="field">
              <label className="field-label">Paket Tryout Berbayar</label>
              <select
                className="select"
                value={manualForm.tryoutId}
                onChange={(e) => setManualForm({ ...manualForm, tryoutId: e.target.value })}
                required
              >
                {paidTryouts.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{categoryLabel(t.category)}] {t.title} ({t.question_count} Soal)
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label">Email Akun Peserta</label>
              <input
                type="email"
                className="input"
                placeholder="emailpeserta@gmail.com"
                value={manualForm.email}
                onChange={(e) => setManualForm({ ...manualForm, email: e.target.value })}
                required
              />
            </div>

            <div className="field">
              <label className="field-label">Masa Aktif (Hari)</label>
              <input
                type="number"
                min="1"
                className="input mono"
                value={manualForm.days}
                onChange={(e) => setManualForm({ ...manualForm, days: e.target.value })}
                required
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={manualBusy}>
              <Check size={15} /> {manualBusy ? 'Mengaktifkan...' : 'Aktifkan Sekarang'}
            </button>
          </div>
        </form>
      )}

      {/* Log Transaksi Masuk Webhook Lynk.id */}
      <div className="adm-toolbar-row" style={{ marginTop: '10px' }}>
        <div>
          <h2 style={{ fontSize: '20px', fontWeight: 800 }}>Log Transaksi Otomatis Lynk.id</h2>
          <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
            Setiap pembayaran lunas dari Lynk.id tercatat otomatis di sini. Jika pembeli salah mengetik email, klik Perbaiki Email.
          </p>
        </div>
        <button type="button" className="btn btn-subtle btn-sm" onClick={() => loadAll()}>
          <RefreshCw size={14} /> Segarkan Transaksi
        </button>
      </div>

      {orders.length === 0 ? (
        <div className="ws-panel" style={{ color: 'var(--ink-secondary)', fontSize: '14px' }}>
          Belum ada transaksi webhook Lynk.id yang masuk. Setelah webhook disambungkan dan ada pembelian selesai, datanya langsung muncul di sini.
        </div>
      ) : (
        <>
          <div className="ws-table-wrap adm-desktop-table">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Ref ID & Waktu</th>
                  <th>Pembeli & Email Akun</th>
                  <th>Paket Tryout Dibeli</th>
                  <th>Nominal</th>
                  <th>Status Aktivasi</th>
                  <th>Bantuan</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((ord) => (
                  <tr key={ord.id}>
                    <td>
                      <strong className="mono" style={{ fontSize: '13px', display: 'block' }}>
                        {ord.ref_id}
                      </strong>
                      <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                        {new Date(ord.created_at).toLocaleString('id-ID')}
                      </span>
                    </td>
                    <td>
                      <strong>{ord.buyer_name || '-'}</strong>
                      <span className="mono" style={{ display: 'block', fontSize: '12.5px', color: 'var(--cobalt)' }}>
                        {ord.resolved_email}
                      </span>
                      {ord.buyer_notes && (
                        <small style={{ color: 'var(--ink-muted)', display: 'block' }}>
                          Catatan: {ord.buyer_notes}
                        </small>
                      )}
                    </td>
                    <td>
                      <strong style={{ display: 'block', fontSize: '13.5px' }}>{ord.item_title}</strong>
                      <span className="tag tag-neutral mono" style={{ fontSize: '11px' }}>
                        {scopeLabel(ord.scope, tryouts)} · {ord.duration_days}h
                      </span>
                    </td>
                    <td className="mono" style={{ fontWeight: 700 }}>
                      {rupiah(ord.amount_paid)}
                    </td>
                    <td>
                      {ord.status === 'activated' ? (
                        <span className="tag tag-emerald">Aktif Otomatis</span>
                      ) : ord.status === 'failed' ? (
                        <span className="tag tag-crimson">Produk Belum Cocok</span>
                      ) : (
                        <span className="tag tag-amber">Menunggu Daftar Akun</span>
                      )}
                    </td>
                    <td>
                      {ord.status !== 'activated' && (
                        <>
                          {fixOrderId === ord.id ? (
                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                              <input
                                type="email"
                                className="input"
                                placeholder="emailbenar@gmail.com"
                                value={fixEmail}
                                onChange={(e) => setFixEmail(e.target.value)}
                                style={{ minHeight: '34px', width: '180px', fontSize: '12.5px' }}
                              />
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={fixingBusy}
                                onClick={() => handleFixEmail(ord)}
                              >
                                Simpan
                              </button>
                              <button
                                type="button"
                                className="btn btn-subtle btn-sm"
                                onClick={() => setFixOrderId(null)}
                              >
                                <X size={13} />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => {
                                setFixOrderId(ord.id);
                                setFixEmail(ord.resolved_email);
                              }}
                            >
                              Perbaiki Email
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Order Cards */}
          <div className="adm-mobile-cards">
            {orders.map((ord) => (
              <article key={ord.id} className="adm-m-card">
                <div className="adm-m-card-top">
                  <div>
                    <strong className="mono" style={{ fontSize: '13px', display: 'block' }}>
                      {ord.ref_id}
                    </strong>
                    <strong style={{ fontSize: '15.5px' }}>{ord.buyer_name || 'Pembeli'}</strong>
                    <span className="mono" style={{ display: 'block', fontSize: '12.5px', color: 'var(--cobalt)' }}>
                      {ord.resolved_email}
                    </span>
                  </div>
                  {ord.status === 'activated' ? (
                    <span className="tag tag-emerald">Aktif</span>
                  ) : (
                    <span className="tag tag-amber">Menunggu Akun</span>
                  )}
                </div>

                <div className="adm-m-meta">
                  <span>{scopeLabel(ord.scope, tryouts)}</span>
                  <span>•</span>
                  <strong className="mono">{rupiah(ord.amount_paid)}</strong>
                  <span>•</span>
                  <span>{ord.duration_days} hari</span>
                </div>

                {ord.status !== 'activated' && (
                  <div className="adm-m-actions">
                    {fixOrderId === ord.id ? (
                      <div style={{ display: 'flex', gap: '6px', width: '100%', flexWrap: 'wrap' }}>
                        <input
                          type="email"
                          className="input"
                          placeholder="emailbenar@gmail.com"
                          value={fixEmail}
                          onChange={(e) => setFixEmail(e.target.value)}
                          style={{ flex: 1, minHeight: '38px' }}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={fixingBusy}
                          onClick={() => handleFixEmail(ord)}
                        >
                          Simpan
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        style={{ width: '100%' }}
                        onClick={() => {
                          setFixOrderId(ord.id);
                          setFixEmail(ord.resolved_email);
                        }}
                      >
                        Perbaiki Email Pembeli
                      </button>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
