import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Eye, EyeOff, Gift, KeyRound, Play, Shield, Sparkles } from 'lucide-react';
import {
  signIn,
  signUp,
  requestPasswordReset,
  updateAccountPassword,
  isDemoModeActive,
  getPendingReferralCode,
} from '../lib/api.js';
import { ThemeToggleButton } from '../components/ThemeContext.jsx';
import BrandLogo from '../components/BrandLogo.jsx';
import './AuthView.css';

export default function AuthView({
  initialMode = 'masuk',
  isRecoveryLock = false,
  onRecoveryComplete,
  onBack,
  onQuickDemo,
}) {
  const [mode, setMode] = useState(initialMode); // 'masuk' | 'daftar' | 'lupa' | 'pemulihan'
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [pendingRef] = useState(() => getPendingReferralCode());

  useEffect(() => {
    setMode(initialMode);
    setNotice(null);
  }, [initialMode]);

  const isRegister = mode === 'daftar';
  const isForgot = mode === 'lupa';
  const isRecovery = mode === 'pemulihan';
  const demoActive = isDemoModeActive();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setNotice(null);

    if (isRecovery) {
      if (password.length < 6) {
        setNotice({ type: 'error', text: 'Kata sandi baru minimal 6 karakter.' });
        return;
      }
      if (password !== confirmPw) {
        setNotice({ type: 'error', text: 'Konfirmasi kata sandi belum sama.' });
        return;
      }
      setBusy(true);
      try {
        await updateAccountPassword(password);
        setPassword('');
        setConfirmPw('');
        if (onRecoveryComplete) onRecoveryComplete();
      } catch (err) {
        setNotice({ type: 'error', text: err.message || 'Gagal memperbarui kata sandi.' });
      } finally {
        setBusy(false);
      }
      return;
    }

    if (isForgot) {
      setBusy(true);
      try {
        const res = await requestPasswordReset(email);
        if (res.isDemo) {
          setNotice({
            type: 'ok',
            text: 'Mode Sandbox Lokal aktif: di mode ini kamu tidak memerlukan password asli, cukup masukkan email terdaftar di tab Masuk.',
          });
        } else {
          setNotice({
            type: 'ok',
            text: 'Tautan atur ulang kata sandi sudah dikirim ke email kamu. Cek Kotak Masuk atau folder Spam/Promosi.',
          });
        }
      } catch (err) {
        setNotice({ type: 'error', text: err.message || 'Gagal mengirim email reset kata sandi.' });
      } finally {
        setBusy(false);
      }
      return;
    }

    if (isRegister && !fullName.trim()) {
      setNotice({ type: 'error', text: 'Nama lengkap wajib diisi.' });
      return;
    }

    setBusy(true);
    try {
      if (isRegister) {
        const res = await signUp({ fullName, email, password, referralCode: pendingRef });
        if (res.requiresVerification) {
          setNotice({
            type: 'ok',
            text: 'Akun berhasil dibuat. Periksa kotak masuk email kamu untuk tautan verifikasi sebelum masuk.',
          });
        }
      } else {
        await signIn({ email, password });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Gagal memproses autentikasi.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell">
      {/* Compact Sticky Topbar for Mobile */}
      <header className="auth-mobile-bar">
        {!isRecoveryLock ? (
          <button type="button" className="btn btn-subtle btn-sm" onClick={onBack}>
            <ArrowLeft size={15} /> Beranda
          </button>
        ) : (
          <span className="tag tag-cobalt mono">PEMULIHAN AKUN</span>
        )}
        <BrandLogo size={30} />
        <ThemeToggleButton compact />
      </header>

      {/* Left Editorial Column (Desktop) / Sandbox Quick Access below form (Mobile) */}
      <aside className="auth-aside">
        <div className="auth-aside-top">
          {!isRecoveryLock ? (
            <button type="button" className="btn btn-subtle btn-sm" onClick={onBack}>
              <ArrowLeft size={15} /> Beranda
            </button>
          ) : (
            <span className="tag tag-cobalt mono">PEMULIHAN KATA SANDI</span>
          )}
          <ThemeToggleButton compact />
        </div>

        <div className="auth-aside-inner" style={{ maxWidth: '460px' }}>
          <div className="auth-aside-copy">
            <div style={{ marginBottom: '20px' }}>
              <BrandLogo size={40} />
            </div>
            <h1
              style={{
                fontSize: 'clamp(30px, 3.8vw, 46px)',
                lineHeight: 1.08,
                fontWeight: 800,
                letterSpacing: '-0.03em',
              }}
            >
              Persiapan terukur sebelum hari <span className="serif-italic">penentuan.</span>
            </h1>
            <p style={{ marginTop: '16px', color: 'var(--ink-secondary)', fontSize: '15.5px' }}>
              Simpan seluruh riwayat skor, pantau grafik pemenuhan passing grade SKD CPNS, dan bedah
              pembahasan setiap subtes dalam satu ruang kerja bebas distraksi.
            </p>
            <div
              className="nx-banner-head auth-mascot-banner"
              style={{ backgroundImage: 'url(/banners/banner-auth-welcome.jpg)' }}
            >
              <div className="nx-banner-content">
                <span className="tag tag-emerald mono">CAT BKN · GRATIS</span>
                <strong className="nx-banner-title" style={{ fontSize: '16.5px' }}>
                  Siap uji skor & passing grade hari ini?
                </strong>
                <span className="nx-banner-kicker">
                  Progres & riwayat otomatis tersimpan.
                </span>
              </div>
            </div>
          </div>

          {!isRecoveryLock && demoActive && (
            <div className="auth-sandbox-box">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '14px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                  <Sparkles size={15} style={{ color: 'var(--accent)' }} />
                  Mode Sandbox Lokal (Tanpa .env Supabase)
                </strong>
                <span className="tag tag-amber mono">ENV BELUM AKTIF</span>
              </div>
              <p style={{ marginTop: '6px', fontSize: '13px', color: 'var(--ink-secondary)' }}>
                Variabel <code className="mono">VITE_SUPABASE_URL</code> &{' '}
                <code className="mono">VITE_SUPABASE_ANON_KEY</code> belum dipasang (atau belum di-Redeploy di Vercel).
                Begitu dipasang, kotak Sandbox ini otomatis hilang dan aplikasi tersambung ke database asli.
              </p>
              <div
                className="auth-sandbox-actions"
                style={{ marginTop: '14px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}
              >
                <button
                  type="button"
                  className="btn btn-accent btn-sm"
                  onClick={() => onQuickDemo('student')}
                >
                  <Play size={13} fill="currentColor" /> Masuk Sandbox Peserta
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => onQuickDemo('admin')}
                >
                  <Shield size={14} /> Masuk Sandbox Admin
                </button>
              </div>
            </div>
          )}
        </div>

        <p className="mono auth-aside-foot" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
          NEXORA CAT ENGINE v2.0 · ANTI-RESET SERVER TIMER
        </p>
      </aside>

      {/* Form Column */}
      <main className="auth-main">
        <motion.div
          key={mode}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="auth-card"
        >
          {!isForgot && !isRecovery && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '6px',
                padding: '4px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-subtle)',
                marginBottom: '20px',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setMode('masuk');
                  setNotice(null);
                }}
                className={`btn btn-sm ${mode === 'masuk' ? 'btn-primary' : ''}`}
                style={{ background: mode === 'masuk' ? undefined : 'transparent', border: 0 }}
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('daftar');
                  setNotice(null);
                }}
                className={`btn btn-sm ${isRegister ? 'btn-primary' : ''}`}
                style={{ background: isRegister ? undefined : 'transparent', border: 0 }}
              >
                Daftar Baru
              </button>
            </div>
          )}

          {isRecovery && (
            <span className="tag tag-accent mono" style={{ marginBottom: '12px' }}>
              <KeyRound size={13} /> ATUR ULANG KATA SANDI
            </span>
          )}

          <h2 style={{ fontSize: '23px', fontWeight: 800, letterSpacing: '-0.02em' }}>
            {isRecovery
              ? 'Buat kata sandi baru'
              : isForgot
              ? 'Lupa kata sandi?'
              : isRegister
              ? 'Buat akun peserta'
              : 'Selamat datang kembali'}
          </h2>
          <p style={{ marginTop: '4px', color: 'var(--ink-secondary)', fontSize: '14px' }}>
            {isRecovery
              ? 'Masukkan kata sandi baru untuk akun Nexora kamu.'
              : isForgot
              ? 'Masukkan email akunmu. Kami akan mengirimkan tautan pemulihan kata sandi ke email tersebut.'
              : isRegister
              ? 'Daftar gratis untuk langsung mengerjakan paket diagnostik.'
              : 'Masuk untuk melanjutkan sesi latihan dan melihat riwayat skor.'}
          </p>

          <form
            onSubmit={handleSubmit}
            style={{ marginTop: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            {isRegister && pendingRef && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '9px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--emerald-soft)',
                  border: '1px solid var(--emerald)',
                  fontSize: '12.5px',
                  fontWeight: 600,
                }}
              >
                <Gift size={15} style={{ color: 'var(--emerald)', flexShrink: 0 }} />
                <span>
                  Terdaftar lewat undangan teman (<code className="mono">{pendingRef}</code>) — otomatis aktif!
                </span>
              </div>
            )}

            {isRegister && (
              <div className="field">
                <label className="field-label" htmlFor="auth-fullname">
                  Nama Lengkap
                </label>
                <input
                  id="auth-fullname"
                  className="input"
                  type="text"
                  placeholder="Nama sesuai identitas peserta"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  autoComplete="name"
                  required
                />
              </div>
            )}

            {!isRecovery && (
              <div className="field">
                <label className="field-label" htmlFor="auth-email">
                  Alamat Email
                </label>
                <input
                  id="auth-email"
                  className="input"
                  type="email"
                  placeholder="nama@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </div>
            )}

            {!isForgot && (
              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <label className="field-label" htmlFor="auth-password">
                    {isRecovery ? 'Kata Sandi Baru' : 'Kata Sandi'}
                  </label>
                  {mode === 'masuk' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('lupa');
                        setNotice(null);
                      }}
                      style={{
                        background: 'none',
                        border: 0,
                        padding: 0,
                        fontSize: '12.5px',
                        fontWeight: 700,
                        color: 'var(--cobalt)',
                      }}
                    >
                      Lupa kata sandi?
                    </button>
                  )}
                </div>
                <div className="auth-pw-wrap">
                  <input
                    id="auth-password"
                    className="input"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Minimal 6 karakter"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={6}
                    autoComplete={isRegister || isRecovery ? 'new-password' : 'current-password'}
                    required
                  />
                  <button
                    type="button"
                    className="auth-pw-toggle"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    title={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            )}

            {isRecovery && (
              <div className="field">
                <label className="field-label" htmlFor="auth-confirm-password">
                  Ulangi Kata Sandi Baru
                </label>
                <div className="auth-pw-wrap">
                  <input
                    id="auth-confirm-password"
                    className="input"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Ketik ulang kata sandi baru"
                    value={confirmPw}
                    onChange={(e) => setConfirmPw(e.target.value)}
                    minLength={6}
                    autoComplete="new-password"
                    required
                  />
                </div>
              </div>
            )}

            {notice && (
              <div
                role="alert"
                style={{
                  padding: '11px 14px',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  background: notice.type === 'ok' ? 'var(--emerald-soft)' : 'var(--crimson-soft)',
                  color: notice.type === 'ok' ? 'var(--emerald)' : 'var(--crimson)',
                }}
              >
                {notice.text}
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-lg"
              disabled={busy}
              style={{ marginTop: '4px', width: '100%' }}
            >
              {busy
                ? 'Memproses...'
                : isRecovery
                ? 'Simpan Kata Sandi Baru'
                : isForgot
                ? 'Kirim Tautan Reset ke Email'
                : isRegister
                ? 'Buat Akun & Masuk'
                : 'Masuk ke Ruang Kerja'}
            </button>

            {isForgot && (
              <button
                type="button"
                className="btn btn-subtle"
                onClick={() => {
                  setMode('masuk');
                  setNotice(null);
                }}
                style={{ width: '100%' }}
              >
                <ArrowLeft size={15} /> Kembali ke Halaman Masuk
              </button>
            )}
          </form>
        </motion.div>
      </main>
    </div>
  );
}
