import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, CheckCircle2, Copy, ShieldCheck, X } from 'lucide-react';
import { useFeedback } from './FeedbackContext.jsx';
import { buildWaUrl } from '../lib/supabase.js';

const rupiah = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');

export default function LynkCheckoutModal({ product, userEmail = '', onClose }) {
  const { notify } = useFeedback();

  const copyEmail = async () => {
    if (!userEmail) return;
    try {
      await navigator.clipboard.writeText(userEmail);
      notify.success('Email akun disalin! Tempelkan saat mengisi form di Lynk.id.');
    } catch {
      notify.info('Salin email akunmu secara manual: ' + userEmail);
    }
  };

  return (
    <AnimatePresence>
      {product && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            className="modal-box"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lynk-modal-title"
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '480px', display: 'flex', flexDirection: 'column', gap: '16px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
              <div>
                <span className="tag tag-emerald mono" style={{ marginBottom: '6px' }}>
                  <ShieldCheck size={13} /> AKTIVASI OTOMATIS 24 JAM
                </span>
                <h3 id="lynk-modal-title" style={{ fontSize: '19px', fontWeight: 800 }}>
                  {product.display_name}
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                aria-label="Tutup"
                onClick={onClose}
                style={{ padding: '6px 8px', minHeight: '34px' }}
              >
                <X size={16} />
              </button>
            </div>

            <div
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-subtle)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
                Masa Aktif <strong>{product.duration_days} Hari</strong>
              </span>
              <strong className="mono" style={{ fontSize: '19px' }}>
                {rupiah(product.price_idr)}
              </strong>
            </div>

            <div
              style={{
                padding: '14px',
                borderRadius: 'var(--radius-md)',
                border: '1.5px solid var(--cobalt)',
                background: 'var(--cobalt-soft)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <strong style={{ fontSize: '13.5px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <CheckCircle2 size={16} style={{ color: 'var(--cobalt)', flexShrink: 0 }} />
                Penting Saat Mengisi Checkout Lynk.id:
              </strong>

              {userEmail ? (
                <>
                  <p style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                    Masukkan alamat email akun Nexora kamu di bawah ini pada kolom{' '}
                    <strong>Email</strong> dan <strong>Catatan Pembelian</strong> di Lynk.id agar
                    paket langsung aktif otomatis begitu pembayaran selesai:
                  </p>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-xs)',
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--line)',
                    }}
                  >
                    <code className="mono" style={{ fontSize: '13px', fontWeight: 700, wordBreak: 'break-all' }}>
                      {userEmail}
                    </code>
                    <button type="button" className="btn btn-subtle btn-sm" onClick={copyEmail}>
                      <Copy size={13} /> Salin
                    </button>
                  </div>
                </>
              ) : (
                <p style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                  Tuliskan <strong>email aktif kamu</strong> pada kolom <strong>Email</strong> dan{' '}
                  <strong>Catatan Pembelian</strong> di Lynk.id. Setelah pembayaran selesai, masuk
                  atau daftar akun di Nexora menggunakan email yang sama dan paketmu otomatis aktif!
                </p>
              )}
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-subtle" onClick={onClose}>
                Batal
              </button>
              {String(product.checkout_url || '').trim() ? (
                <a
                  href={product.checkout_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-accent"
                  onClick={onClose}
                >
                  Lanjut Bayar di Lynk.id <ArrowUpRight size={16} />
                </a>
              ) : (
                <a
                  href={buildWaUrl(
                    `Halo Admin Nexora, saya ingin membeli paket "${product.display_name}"${
                      userEmail ? ` untuk akun ${userEmail}` : ''
                    }.`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-accent"
                  onClick={onClose}
                >
                  Pesan Paket via WhatsApp <ArrowUpRight size={16} />
                </a>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
