import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Gift,
  Lock,
  Share2,
  X,
} from 'lucide-react';
import { useFeedback } from './FeedbackContext.jsx';
import {
  buildPromoShareText,
  buildReferralLink,
  renderScoreCardPng,
  shareToWhatsAppWithCard,
  triggerDownloadDataUrl,
} from '../lib/shareCard.js';

export default function ReferralRewardModal({
  open,
  onClose,
  studentName,
  tryout,
  attempt,
  skdVerdict,
  referralSummary,
  studyMaterials = [],
}) {
  const { notify } = useFeedback();

  const [cardAsset, setCardAsset] = useState(null);
  const [rendering, setRendering] = useState(false);
  const [sharing, setSharing] = useState(false);

  const referralCode = referralSummary?.referral_code || '';
  const qualifiedCount = Number(referralSummary?.qualified_count || 0);
  const referralLink = useMemo(() => buildReferralLink(referralCode), [referralCode]);

  const shareText = useMemo(
    () =>
      buildPromoShareText({
        tryoutTitle: tryout?.title || 'Paket Diagnostik Gratis',
        score: attempt?.score ?? 0,
        maxScore: attempt?.max_score || skdVerdict?.max || 550,
        skdVerdict,
        referralLink,
      }),
    [tryout?.title, attempt?.score, attempt?.max_score, skdVerdict, referralLink]
  );

  useEffect(() => {
    if (!open || !attempt) return undefined;
    let cancelled = false;
    setRendering(true);
    renderScoreCardPng({
      studentName,
      tryout,
      attempt,
      skdVerdict,
    })
      .then((res) => {
        if (!cancelled) setCardAsset(res);
      })
      .catch(() => {
        if (!cancelled) setCardAsset(null);
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, attempt, studentName, tryout, skdVerdict]);

  const minNeeded = useMemo(() => {
    const reqs = studyMaterials
      .map((m) => Number(m.required_referrals ?? 1))
      .filter((n) => n > 0);
    return reqs.length ? Math.min(...reqs) : 1;
  }, [studyMaterials]);

  const unlockedCount = studyMaterials.filter((m) => m.unlocked).length;
  const allUnlocked = studyMaterials.length > 0 && unlockedCount === studyMaterials.length;

  const handleClaimAndShare = async () => {
    setSharing(true);
    try {
      const res = await shareToWhatsAppWithCard({
        shareText,
        cardFile: cardAsset?.file,
        cardDataUrl: cardAsset?.dataUrl,
        cardFilename: cardAsset?.filename,
      });
      if (res.mode === 'native_share') {
        notify.success(
          'Menu bagikan terbuka! Kartu skor + link referral siap dikirim ke WhatsApp.'
        );
      } else if (res.mode === 'wa_url_with_download') {
        notify.success(
          'Kartu PNG otomatis terunduh & WhatsApp dibuka dengan link referral kamu! Lampirkan kartu yang terunduh saat mengirim.'
        );
      }
    } finally {
      setSharing(false);
    }
  };

  const handleCopyOnly = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      notify.success('Teks promosi & link referral otomatis disalin!');
    } catch {
      notify.info('Salin tautan berikut: ' + referralLink);
    }
  };

  return (
    <AnimatePresence>
      {open && (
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
            aria-labelledby="reward-modal-title"
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '540px',
              maxHeight: '92vh',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
              <div>
                <span className="tag tag-accent mono" style={{ marginBottom: '6px' }}>
                  <Gift size={13} /> BONUS PDF MATERI SKD CPNS
                </span>
                <h3 id="reward-modal-title" style={{ fontSize: '20px', fontWeight: 800, lineHeight: 1.25 }}>
                  {allUnlocked
                    ? 'Selamat! Bonus PDF Materi Kamu Sudah Terbuka'
                    : `Bagikan Hasilmu & Buka Bonus PDF Materi`}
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

            {/* Pratinjau Kartu Screenshot Hasil PNG */}
            <div
              style={{
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--line)',
                background: 'var(--bg-subtle)',
                padding: '10px',
                display: 'flex',
                justifyContent: 'center',
              }}
            >
              {rendering ? (
                <div style={{ padding: '40px 16px', fontSize: '13px', color: 'var(--ink-muted)' }}>
                  Menyiapkan gambar kartu hasil simulasi...
                </div>
              ) : cardAsset?.dataUrl ? (
                <img
                  src={cardAsset.dataUrl}
                  alt="Kartu Rapor Hasil Tryout Nexora"
                  style={{
                    width: '100%',
                    maxWidth: '300px',
                    height: 'auto',
                    borderRadius: 'var(--radius-sm)',
                    boxShadow: 'var(--shadow-sm)',
                    display: 'block',
                  }}
                />
              ) : (
                <div style={{ padding: '24px', textAlign: 'center', fontSize: '13px' }}>
                  Skor kamu: <strong className="mono">{attempt?.score ?? 0}</strong> poin
                </div>
              )}
            </div>

            {/* Progres Syarat Opsi A */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--radius-sm)',
                background: allUnlocked ? 'var(--emerald-soft)' : 'var(--cobalt-soft)',
                border: `1px solid ${allUnlocked ? 'var(--emerald)' : 'var(--cobalt)'}`,
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '13.5px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {allUnlocked ? (
                    <CheckCircle2 size={16} style={{ color: 'var(--emerald)' }} />
                  ) : (
                    <Lock size={15} style={{ color: 'var(--cobalt)' }} />
                  )}
                  Progres Undangan Aktif: {qualifiedCount} / {minNeeded} Teman
                </strong>
                <span className="tag tag-neutral mono" style={{ fontSize: '11.5px' }}>
                  {referralCode || 'NXR-REF'}
                </span>
              </div>
              <p style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                {allUnlocked
                  ? 'Akses seluruh PDF rangkuman materi sudah terbuka di menu "Materi PDF & Referral". Kamu tetap bisa membagikan hasil ke teman!'
                  : `Ajak minimal ${minNeeded} teman mendaftar lewat link undanganmu & menyelesaikan 1 Tryout Gratis untuk otomatis membuka Bonus PDF Materi!`}
              </p>
            </div>

            {studyMaterials.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ink-muted)' }}>
                  DAFTAR BONUS PDF ({unlockedCount}/{studyMaterials.length} TERBUKA):
                </span>
                {studyMaterials.slice(0, 3).map((m) => (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-xs)',
                      background: 'var(--bg-subtle)',
                      fontSize: '12.5px',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                      <FileText size={14} style={{ flexShrink: 0, color: m.unlocked ? 'var(--emerald)' : 'var(--ink-muted)' }} />
                      <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {m.title}
                      </strong>
                    </span>
                    {m.unlocked ? (
                      <span className="tag tag-emerald mono" style={{ fontSize: '11px' }}>Terbuka</span>
                    ) : (
                      <span className="tag tag-neutral mono" style={{ fontSize: '11px' }}>
                        {m.required_referrals} Teman
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Tombol Aksi Utama */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-accent"
                disabled={sharing || rendering}
                onClick={handleClaimAndShare}
                style={{ width: '100%' }}
              >
                <Share2 size={16} />{' '}
                {sharing ? 'Menyiapkan WhatsApp...' : 'Ambil Hadiah & Bagikan ke WhatsApp'}
              </button>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={!cardAsset?.dataUrl}
                  onClick={() => {
                    triggerDownloadDataUrl(cardAsset?.dataUrl, cardAsset?.filename);
                    notify.success('Gambar kartu hasil berhasil diunduh!');
                  }}
                >
                  <Download size={14} /> Unduh Kartu PNG
                </button>
                <button type="button" className="btn btn-subtle btn-sm" onClick={handleCopyOnly}>
                  <Copy size={14} /> Salin Link & Teks
                </button>
              </div>

              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={onClose}
                style={{ width: '100%' }}
              >
                Lihat Pembahasan Soal
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
