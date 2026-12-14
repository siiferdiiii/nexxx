import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Edit3,
  ExternalLink,
  FileText,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useFeedback } from '../components/FeedbackContext.jsx';
import {
  adminFetchStudyMaterials,
  adminSaveStudyMaterial,
  adminDeleteStudyMaterial,
  adminUploadStudyPdf,
  adminFetchReferralLogs,
} from '../lib/api.js';
import { CATEGORIES, categoryLabel } from '../lib/scoring.js';

const EMPTY_MATERIAL = {
  id: null,
  title: '',
  description: '',
  category: 'cpns',
  file_url: '',
  required_referrals: 1,
  is_active: true,
  sort_order: 1,
};

export default function AdminReferralTab() {
  const { notify, confirm } = useFeedback();

  const [materials, setMaterials] = useState([]);
  const [referrals, setReferrals] = useState([]);
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);

  const loadAll = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      try {
        const [mats, refs] = await Promise.all([
          adminFetchStudyMaterials(),
          adminFetchReferralLogs(),
        ]);
        setMaterials(mats);
        setReferrals(refs);
      } catch (err) {
        notify.error(err.message || 'Gagal memuat data materi PDF & referral.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleUploadPdf = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPdf(true);
    try {
      const url = await adminUploadStudyPdf(file);
      setEditing((prev) => ({ ...prev, file_url: url }));
      notify.success('File PDF berhasil diunggah ke Supabase Storage!');
    } catch (err) {
      notify.error(err.message);
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!editing?.title?.trim()) {
      notify.error('Judul materi wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      await adminSaveStudyMaterial(editing);
      notify.success('Bonus PDF materi berhasil disimpan.');
      setEditing(null);
      await loadAll({ silent: true });
    } catch (err) {
      notify.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (mat) => {
    const ok = await confirm({
      title: `Hapus Materi "${mat.title}"?`,
      description: 'Materi PDF ini akan dihapus dari daftar bonus referral peserta.',
      confirmLabel: 'Hapus Materi',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await adminDeleteStudyMaterial(mat.id);
      notify.success('Materi dihapus.');
      await loadAll({ silent: true });
    } catch (err) {
      notify.error(err.message);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
      <div className="adm-page-head">
        <div>
          <h2 style={{ fontSize: '21px', fontWeight: 800 }}>Bonus PDF Materi & Referral (Opsi A)</h2>
          <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
            Upload file PDF langsung atau tempel link Google Drive. Akses link hanya terbuka setelah teman yang diajak peserta menyelesaikan 1 Tryout Gratis.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-accent btn-sm"
          onClick={() =>
            setEditing({
              ...EMPTY_MATERIAL,
              sort_order: materials.length + 1,
            })
          }
        >
          <Plus size={15} /> Tambah Materi PDF
        </button>
      </div>

      {/* Form Tambah / Edit Materi */}
      <AnimatePresence>
        {editing && (
          <motion.form
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            onSubmit={handleSave}
            className="ws-panel ws-panel-strong"
            style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 800 }}>
                {editing.id ? 'Edit Materi PDF Bonus' : 'Tambah Materi PDF Baru'}
              </h3>
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => setEditing(null)}
              >
                <X size={15} /> Batal
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
                gap: '12px',
              }}
            >
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="field-label">Judul Materi PDF</label>
                <input
                  className="input"
                  placeholder="Contoh: Rangkuman Pilar Negara & Pasal Kunci UUD 1945"
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  required
                />
              </div>

              <div className="field">
                <label className="field-label">Kategori</label>
                <select
                  className="select"
                  value={editing.category}
                  onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label className="field-label">Syarat Teman Aktif (Selesai Tryout)</label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  className="input mono"
                  value={editing.required_referrals}
                  onChange={(e) =>
                    setEditing({ ...editing, required_referrals: Number(e.target.value) || 0 })
                  }
                  required
                />
                <span className="field-hint">Isi 1 agar terbuka setelah 1 teman selesai Tryout Gratis (0 = langsung gratis).</span>
              </div>

              <div className="field">
                <label className="field-label">Urutan Tampil</label>
                <input
                  type="number"
                  min="1"
                  className="input mono"
                  value={editing.sort_order}
                  onChange={(e) =>
                    setEditing({ ...editing, sort_order: Number(e.target.value) || 1 })
                  }
                />
              </div>

              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="field-label">Deskripsi Singkat</label>
                <textarea
                  className="textarea"
                  placeholder="Jelaskan manfaat ringkasan materi PDF ini bagi peserta..."
                  value={editing.description || ''}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                />
              </div>

              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="field-label">Link PDF (Google Drive / URL Langsung / Upload PDF)</label>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <input
                    type="url"
                    className="input"
                    style={{ flex: 1, minWidth: '220px' }}
                    placeholder="https://drive.google.com/file/d/... atau hasil upload di kanan"
                    value={editing.file_url || ''}
                    onChange={(e) => setEditing({ ...editing, file_url: e.target.value })}
                  />
                  <label className="btn btn-outline btn-sm">
                    <Upload size={14} /> {uploadingPdf ? 'Mengunggah...' : 'Upload File .pdf'}
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      disabled={uploadingPdf}
                      onChange={handleUploadPdf}
                      style={{ display: 'none' }}
                    />
                  </label>
                </div>
              </div>
            </div>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={editing.is_active !== false}
                onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })}
              />
              Aktifkan materi ini untuk peserta
            </label>

            <div>
              <button type="submit" className="btn btn-primary" disabled={saving || uploadingPdf}>
                <Check size={16} /> {saving ? 'Menyimpan...' : 'Simpan Materi PDF'}
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Daftar Materi PDF */}
      {loading ? (
        <div className="ws-panel">Memuat daftar materi PDF...</div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
            gap: '14px',
          }}
        >
          {materials.map((mat) => (
            <article
              key={mat.id}
              className="ws-panel"
              style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '6px' }}>
                    <span className="tag tag-cobalt mono">{categoryLabel(mat.category)}</span>
                    <span className="tag tag-neutral mono">Syarat: {mat.required_referrals} Teman</span>
                    {!mat.is_active && <span className="tag tag-amber">Nonaktif</span>}
                  </div>
                  <h3 style={{ fontSize: '16.5px', fontWeight: 800 }}>{mat.title}</h3>
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm"
                    aria-label="Edit materi"
                    onClick={() => setEditing({ ...mat })}
                  >
                    <Edit3 size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    aria-label="Hapus materi"
                    onClick={() => handleDelete(mat)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {mat.description && (
                <p style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>{mat.description}</p>
              )}

              <div style={{ marginTop: 'auto', paddingTop: '4px' }}>
                {mat.file_url ? (
                  <a
                    href={mat.file_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-outline btn-sm"
                    style={{ width: '100%' }}
                  >
                    <FileText size={14} /> Cek Tautan PDF <ExternalLink size={13} />
                  </a>
                ) : (
                  <span className="tag tag-amber">Belum ada link / file PDF — klik ikon pensil untuk mengisi</span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Log Undangan Referral Peserta */}
      <div className="adm-toolbar-row" style={{ marginTop: '8px' }}>
        <div>
          <h2 style={{ fontSize: '20px', fontWeight: 800 }}>Log Undangan Referral Peserta</h2>
          <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
            Pantau peserta yang mendaftar via tautan referral dan status kualifikasi (Opsi A: selesai 1 Tryout Gratis).
          </p>
        </div>
        <button type="button" className="btn btn-subtle btn-sm" onClick={() => loadAll()}>
          <RefreshCw size={14} /> Segarkan
        </button>
      </div>

      {referrals.length === 0 ? (
        <div className="ws-panel" style={{ color: 'var(--ink-secondary)', fontSize: '14px' }}>
          Belum ada catatan referral peserta. Bagikan kartu hasil atau link undangan untuk mulai melacak undangan.
        </div>
      ) : (
        <>
          <div className="ws-table-wrap adm-desktop-table">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Pengundang</th>
                  <th>Teman yang Diundang</th>
                  <th>Kode</th>
                  <th>Status Opsi A</th>
                  <th>Waktu Daftar</th>
                </tr>
              </thead>
              <tbody>
                {referrals.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.referrer_name}</strong>
                      <span className="mono" style={{ display: 'block', fontSize: '12px', color: 'var(--ink-muted)' }}>
                        {r.referrer_email}
                      </span>
                    </td>
                    <td>
                      <strong>{r.referred_name}</strong>
                      <span className="mono" style={{ display: 'block', fontSize: '12px', color: 'var(--cobalt)' }}>
                        {r.referred_email}
                      </span>
                    </td>
                    <td className="mono">{r.referral_code_used}</td>
                    <td>
                      {r.status === 'qualified' ? (
                        <span className="tag tag-emerald">Terkualifikasi ✓</span>
                      ) : (
                        <span className="tag tag-amber">Menunggu Tryout Gratis</span>
                      )}
                    </td>
                    <td style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                      {new Date(r.created_at).toLocaleString('id-ID')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="adm-mobile-cards">
            {referrals.map((r) => (
              <article key={r.id} className="adm-m-card">
                <div className="adm-m-card-top">
                  <div>
                    <strong style={{ fontSize: '15px' }}>{r.referred_name}</strong>
                    <span className="mono" style={{ display: 'block', fontSize: '12px', color: 'var(--cobalt)' }}>
                      Diundang oleh: {r.referrer_name} ({r.referral_code_used})
                    </span>
                  </div>
                  {r.status === 'qualified' ? (
                    <span className="tag tag-emerald">Aktif ✓</span>
                  ) : (
                    <span className="tag tag-amber">Menunggu Tryout</span>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
