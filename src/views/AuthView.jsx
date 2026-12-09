import { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Eye, EyeOff, Play, Shield, Sparkles } from 'lucide-react';
import { signIn, signUp, isDemoModeActive } from '../lib/api.js';
import { ThemeToggleButton } from '../components/ThemeContext.jsx';
import BrandLogo from '../components/BrandLogo.jsx';
import './AuthView.css';

export default function AuthView({ initialMode = 'masuk', onBack, onQuickDemo }) {
  const [mode, setMode] = useState(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const isRegister = mode === 'daftar';
  const demoActive = isDemoModeActive();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setNotice(null);
    if (isRegister && !fullName.trim()) {
      setNotice({ type: 'error', text: 'Nama lengkap wajib diisi.' });
      return;
    }
    setBusy(true);
    try {
      if (isRegister) {
        const res = await signUp({ fullName, email, password });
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
        <button type="button" className="btn btn-subtle btn-sm" onClick={onBack}>
          <ArrowLeft size={15} /> Beranda
        </button>
        <BrandLogo size={30} />
        <ThemeToggleButton compact />
      </header>

      {/* Left Editorial Column (Desktop) / Sandbox Quick Access below form (Mobile) */}
      <aside className="auth-aside">
        <div className="auth-aside-top">
          <button type="button" className="btn btn-subtle btn-sm" onClick={onBack}>
            <ArrowLeft size={15} /> Beranda
          </button>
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
          </div>

          {/* Sandbox Quick Access Box */}
          <div className="auth-sandbox-box">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '14px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                <Sparkles size={15} style={{ color: 'var(--accent)' }} />
                Akses Cepat Mode Sandbox
              </strong>
              <span className="tag tag-cobalt mono">
                {demoActive ? 'PENYIMPANAN LOKAL' : 'DEMO TERSEDIA'}
              </span>
            </div>
            <p style={{ marginTop: '6px', fontSize: '13px', color: 'var(--ink-secondary)' }}>
              Masuk dalam 1 klik untuk menguji ruang ujian CAT penuh, tukar voucher{' '}
              <code className="mono">NXR-CPNS-2026</code>, atau mengelola bank soal di Admin Studio.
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
                <Play size={13} fill="currentColor" /> Masuk sebagai Peserta
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => onQuickDemo('admin')}
              >
                <Shield size={14} /> Masuk sebagai Admin
              </button>
            </div>
          </div>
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
              className={`btn btn-sm ${!isRegister ? 'btn-primary' : ''}`}
              style={{ background: !isRegister ? undefined : 'transparent', border: 0 }}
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

          <h2 style={{ fontSize: '23px', fontWeight: 800, letterSpacing: '-0.02em' }}>
            {isRegister ? 'Buat akun peserta' : 'Selamat datang kembali'}
          </h2>
          <p style={{ marginTop: '4px', color: 'var(--ink-secondary)', fontSize: '14px' }}>
            {isRegister
              ? 'Daftar gratis untuk langsung mengerjakan paket diagnostik.'
              : 'Masuk untuk melanjutkan sesi latihan dan melihat riwayat skor.'}
          </p>

          <form
            onSubmit={handleSubmit}
            style={{ marginTop: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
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

            <div className="field">
              <label className="field-label" htmlFor="auth-password">
                Kata Sandi
              </label>
              <div className="auth-pw-wrap">
                <input
                  id="auth-password"
                  className="input"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Minimal 6 karakter"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={6}
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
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

            <button type="submit" className="btn btn-primary btn-lg" disabled={busy} style={{ marginTop: '4px', width: '100%' }}>
              {busy ? 'Memproses...' : isRegister ? 'Buat Akun & Masuk' : 'Masuk ke Ruang Kerja'}
            </button>
          </form>
        </motion.div>
      </main>
    </div>
  );
}
