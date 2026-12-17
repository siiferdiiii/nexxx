import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Clock,
  Flag,
  ChevronDown,
  Menu,
  X,
  ArrowRight,
  ArrowUpRight,
  Play,
  ShieldCheck,
  BarChart3,
  BookOpenCheck,
} from 'lucide-react';
import { ThemeToggleButton } from '../components/ThemeContext.jsx';
import BrandLogo from '../components/BrandLogo.jsx';
import LynkCheckoutModal from '../components/LynkCheckoutModal.jsx';
import { useLenisScrollTo } from '../components/SmoothScroll.jsx';
import {
  ADMIN_WA_DISPLAY,
  buildWaUrl,
  isSupabaseConfigured,
} from '../lib/supabase.js';
import {
  compareLandingPackages,
  fetchPublicLandingPackages,
  resolveTryoutBanner,
} from '../lib/api.js';
import { DEFAULT_PAYMENT_PRODUCTS } from '../lib/demoSeed.js';
import './LandingPage.css';

gsap.registerPlugin(ScrollTrigger);

const HERO_SAMPLES = [
  {
    id: 'tiu',
    code: 'TIU · Deret',
    subtest: 'TIU',
    question: 'Perhatikan pola barisan: 4, 9, 19, 39, 79, ... Suku berikutnya adalah...',
    options: ['149', '157', '158', '159', '161'],
    correctIndex: 3,
    isTkp: false,
    explanation: 'Pola Un = 2 × U(n−1) + 1. Maka suku ke-6 adalah 2 × 79 + 1 = 159 (+5 poin SKD).',
  },
  {
    id: 'tkp',
    code: 'TKP · Bobot 1–5',
    subtest: 'TKP',
    question:
      'Pemohon lansia kesulitan menggunakan mesin antrean mandiri saat loket sedang ramai. Sikap Anda...',
    options: [
      'Menunjuk papan alur di dinding agar dibaca mandiri',
      'Menyapa ramah dan memandu melalui jalur layanan prioritas lansia',
      'Meminta antrean di belakangnya untuk mengisikan formulir',
      'Menyarankan kembali besok bersama pendamping keluarga',
    ],
    correctIndex: 1,
    scores: [2, 5, 3, 1],
    isTkp: true,
    explanation:
      'Pada TKP setiap opsi memiliki bobot 1–5. Opsi B bernilai 5 penuh karena solutif dan sesuai standar layanan kelompok rentan.',
  },
  {
    id: 'utbk',
    code: 'UTBK · Fungsi',
    subtest: 'PK',
    question: 'Jika f(x) = 3x − 4 dan g(f(x)) = 9x² − 24x + 21, maka nilai dari g(5) adalah...',
    options: ['26', '30', '32', '36', '41'],
    correctIndex: 1,
    isTkp: false,
    explanation:
      'Cari x pembuat f(x) = 5 -> 3x − 4 = 5 -> x = 3. Substitusikan ke g(f(3)) = 9(9) − 24(3) + 21 = 30.',
  },
];

const PACKAGES = [
  {
    id: 'pkg-cpns',
    category: 'cpns',
    featured: true,
    code: 'CAT-SKD',
    name: 'Akses Intensif SKD CPNS',
    subtitle: 'Simulasi penuh TWK, TIU, TKP sesuai KepmenPANRB terbaru',
    available: true,
    durations: [
      { days: 30, label: '30 Hari', price: 99000, strike: 125000 },
      { days: 90, label: '90 Hari · Hemat', price: 249000, strike: 297000 },
    ],
    features: [
      'Penilaian presisi CAT BKN (TWK/TIU +5, TKP skala 1–5)',
      'Evaluasi ambang batas (Passing Grade) Umum, Cumlaude, Disabilitas, Papua',
      'Timer tersinkronisasi server & penanda soal Ragu-ragu',
      'Pembahasan langkah demi langkah & papan peringkat nasional',
      'Seluruh paket CPNS baru selama masa aktif otomatis terbuka',
    ],
  },
  {
    id: 'pkg-utbk',
    category: 'utbk',
    featured: false,
    code: 'SNBT-IRT',
    name: 'Akses UTBK-SNBT',
    subtitle: 'Penalaran Umum, Kuantitatif, Matematika & Literasi',
    available: true,
    durations: [
      { days: 30, label: '30 Hari', price: 89000, strike: 115000 },
      { days: 90, label: '90 Hari · Hemat', price: 229000, strike: 279000 },
    ],
    features: [
      'Skala skor terstandar 0–1000 per paket simulasi',
      'Subtes Penalaran Umum, PK, Penalaran Matematika & Literasi',
      'Navigasi cepat via keyboard (A–E, panah, tombol R)',
      'Bedah pembahasan terstruktur pasca pengumpulan',
    ],
  },
  {
    id: 'pkg-all',
    category: 'all',
    featured: false,
    code: 'ALL-PASS',
    name: 'Akses Bundel Semua Kategori',
    subtitle: 'CPNS, Sekolah Kedinasan, UTBK-SNBT & Mandiri dalam satu akun',
    available: true,
    durations: [
      { days: 90, label: '90 Hari', price: 329000, strike: 420000 },
      { days: 180, label: '180 Hari · Semester', price: 549000, strike: 690000 },
    ],
    features: [
      'Membuka seluruh katalog tryout lintas kategori tanpa batas',
      'Rekam jejak grafik perkembangan skor & kecepatan pengerjaan',
      'Prioritas pembaruan bank soal HOTS terbaru',
      'Aktivasi akses otomatis instan via pembayaran QRIS / Virtual Account',
    ],
  },
];

const STORY_CHAPTERS = [
  {
    num: '01 / RUANG UJIAN',
    title: 'Timer dikunci server, progres tersimpan di setiap klik.',
    desc: 'Menutup tab atau terputus koneksi tidak mengulang maupun menghentikan hitungan waktu. Jawaban serta tanda Ragu-ragu tersimpan otomatis dan bisa dilanjutkan dari perangkat mana pun.',
    bullets: [
      'Sinkronisasi selisih jam server anti-manipulasi',
      'Pintasan keyboard penuh: tombol A–E, panah soal, dan R untuk Ragu-ragu',
    ],
  },
  {
    num: '02 / DIAGNOSTIK SKD',
    title: 'Kalkulasi ambang batas per formasi secara instan.',
    desc: 'Begitu ujian dikumpulkan, mesin skoring memisahkan capaian TWK, TIU, dan TKP lalu membandingkannya langsung dengan standar passing grade formasi yang kamu pilih di profil.',
    bullets: [
      'Visualisasi posisi skor terhadap garis batas minimal tiap subtes',
      'Mendukung formasi Umum, Cumlaude, Disabilitas, dan Papua',
    ],
  },
  {
    num: '03 / EVALUASI & PERINGKAT',
    title: 'Bukan sekadar angka akhir: bedah alasan tiap opsi.',
    desc: 'Filter langsung soal yang salah, kosong, atau belum meraih poin 5 pada TKP. Bandingkan skor dan durasi pengerjaan terbaikmu di papan peringkat peserta.',
    bullets: [
      'Pembahasan konseptual terbuka setelah sesi selesai',
      'Peringkat mengambil skor terbaik & waktu tercepat tiap peserta',
    ],
  },
];

const FAQS = [
  {
    q: 'Kapan masa aktif paket mulai dihitung?',
    a: 'Masa aktif paket (misalnya 30 atau 90 hari) mulai berjalan otomatis tepat pada detik pembayaran QRIS / Virtual Account / E-Wallet kamu berhasil diverifikasi sistem.',
  },
  {
    q: 'Apa yang terjadi jika browser tertutup atau listrik padam saat tryout?',
    a: 'Jawaban dan daftar soal Ragu-ragu tersimpan otomatis setiap kali kamu memilih opsi. Saat masuk kembali, sistem langsung membuka kembali nomor soal terakhir selama waktu ujian belum habis.',
  },
  {
    q: 'Bagaimana sistem penilaian SKD CPNS dihitung?',
    a: 'Subtes TWK dan TIU memberi 5 poin untuk jawaban benar dan 0 untuk salah/kosong. Subtes TKP memiliki bobot bertingkat 1 sampai 5 di setiap pilihan jawaban. Hasil akhirnya dievaluasi terhadap passing grade sesuai jenis formasi di profilmu.',
  },
  {
    q: 'Apakah tersedia paket tryout gratis sebelum membeli paket berbayar?',
    a: 'Ya. Tersedia paket diagnostik SKD CPNS dan UTBK-SNBT gratis yang langsung terbuka begitu kamu membuat akun peserta.',
  },
  {
    q: 'Bagaimana cara membeli paket akses dan mengaktifkannya?',
    a: 'Pilih paket lalu klik Beli Otomatis (QRIS / VA / E-Wallet) untuk pembayaran instan via Lynk.id. Pastikan mengisi email akunmu saat checkout agar paket langsung aktif otomatis dalam hitungan detik!',
  },
];

const rupiah = (n) => 'Rp ' + Number(n).toLocaleString('id-ID');

export default function LandingPage({ onOpenAuth, onQuickDemo }) {
  const rootRef = useRef(null);
  const scrollBarRef = useRef(null);
  const scrollTo = useLenisScrollTo();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Interactive Hero Mini-CAT State
  const [sampleIdx, setSampleIdx] = useState(0);
  const [sampleAnswers, setSampleAnswers] = useState({});
  const [sampleFlags, setSampleFlags] = useState({});

  // Scroll-storytelling active chapter (0, 1, 2)
  const [activeStory, setActiveStory] = useState(0);

  // Catalog filter & live payment products
  const [catFilter, setCatFilter] = useState('semua');
  const [products, setProducts] = useState(() =>
    isSupabaseConfigured ? [] : [...DEFAULT_PAYMENT_PRODUCTS].sort(compareLandingPackages)
  );
  const [checkoutProd, setCheckoutProd] = useState(null);

  useEffect(() => {
    fetchPublicLandingPackages()
      .then((list) => {
        if (Array.isArray(list)) setProducts(list);
      })
      .catch(() => {});
  }, []);

  // FAQ accordion
  const [openFaq, setOpenFaq] = useState(0);

  const activeSample = HERO_SAMPLES[sampleIdx];
  const pickedOption = sampleAnswers[activeSample.id];
  const isFlagged = Boolean(sampleFlags[activeSample.id]);

  const filteredPackages = useMemo(() => {
    const base =
      catFilter === 'semua'
        ? products
        : products.filter((p) => (p.tryouts?.category || p.category) === catFilter);
    return [...base].sort(compareLandingPackages);
  }, [catFilter, products]);

  useLayoutEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return undefined;

    const ctx = gsap.context(() => {
      // Top navbar scroll progress bar
      if (scrollBarRef.current) {
        gsap.to(scrollBarRef.current, {
          scaleX: 1,
          ease: 'none',
          scrollTrigger: {
            trigger: rootRef.current,
            start: 'top top',
            end: 'bottom bottom',
            scrub: 0.15,
          },
        });
      }

      // Hero editorial staggered reveal
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.from('.js-hero-meta', { y: -12, opacity: 0, duration: 0.55 })
        .from('.js-hero-line', { yPercent: 110, duration: 0.78, stagger: 0.09 }, '-=0.3')
        .from('.js-hero-fade', { y: 18, opacity: 0, duration: 0.6, stagger: 0.08 }, '-=0.42')
        .from(
          '.js-hero-widget',
          { y: 28, opacity: 0, scale: 0.98, duration: 0.75 },
          '-=0.55'
        );

      // Desktop ScrollTrigger Storytelling (scrubbed telemetry rail + chapter triggers)
      const mm = gsap.matchMedia();
      mm.add('(min-width: 1025px)', () => {
        gsap.to('.js-story-rail-fill', {
          scaleY: 1,
          ease: 'none',
          scrollTrigger: {
            trigger: '.js-story-grid',
            start: 'top 25%',
            end: 'bottom 75%',
            scrub: 0.35,
          },
        });

        gsap.utils.toArray('.js-story-step').forEach((stepEl, index) => {
          ScrollTrigger.create({
            trigger: stepEl,
            start: 'top 58%',
            end: 'bottom 42%',
            onEnter: () => setActiveStory(index),
            onEnterBack: () => setActiveStory(index),
          });
        });
      });

      // Mobile/tablet chapter activation on scroll
      mm.add('(max-width: 1024px)', () => {
        gsap.utils.toArray('.js-story-step').forEach((stepEl, index) => {
          gsap.from(stepEl, {
            y: 24,
            opacity: 0,
            duration: 0.55,
            ease: 'power2.out',
            scrollTrigger: {
              trigger: stepEl,
              start: 'top 86%',
              onEnter: () => setActiveStory(index),
            },
          });
        });
      });

      // Staggered reveal for package cards & workflow cards
      if (gsap.utils.toArray('.js-pkg-card').length > 0) {
        gsap.from('.js-pkg-card', {
          y: 30,
          opacity: 0,
          duration: 0.65,
          stagger: 0.1,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: '.ed-packages-grid',
            start: 'top 84%',
          },
        });
      }

      gsap.from('.js-flow-card', {
        y: 26,
        opacity: 0,
        duration: 0.55,
        stagger: 0.08,
        ease: 'power2.out',
        scrollTrigger: {
          trigger: '.ed-workflow-grid',
          start: 'top 86%',
        },
      });
    }, rootRef);

    return () => ctx.revert();
  }, []);

  useEffect(() => {
    ScrollTrigger.refresh();
  }, [filteredPackages.length]);

  const navGo = (hash) => {
    setMobileNavOpen(false);
    scrollTo(hash);
  };

  return (
    <div className="ed-page" ref={rootRef}>
      {/* Sticky Header */}
      <header className="ed-header">
        <div className="container-ed ed-header-inner">
          <a
            href="#beranda"
            aria-label="Nexora, kembali ke atas"
            onClick={(e) => {
              e.preventDefault();
              scrollTo(0);
            }}
          >
            <BrandLogo size={38} badge={{ text: 'CAT v2', tone: 'tag-neutral' }} />
          </a>

          <nav className="ed-nav-links" aria-label="Navigasi beranda">
            <button type="button" className="ed-nav-btn" onClick={() => navGo('#anatomi')}>
              Anatomi Sistem
            </button>
            <button type="button" className="ed-nav-btn" onClick={() => navGo('#paket')}>
              Paket Akses
            </button>
            <button type="button" className="ed-nav-btn" onClick={() => navGo('#alur')}>
              Alur Latihan
            </button>
            <button type="button" className="ed-nav-btn" onClick={() => navGo('#faq')}>
              Tanya Jawab
            </button>
          </nav>

          <div className="ed-header-actions">
            <ThemeToggleButton compact />
            <button
              type="button"
              className="btn btn-subtle btn-sm hide-mobile"
              onClick={() => onOpenAuth('masuk')}
            >
              Masuk
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm hide-mobile"
              onClick={() => onOpenAuth('daftar')}
            >
              Daftar Akun
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm ed-mobile-toggle"
              aria-expanded={mobileNavOpen}
              aria-label="Buka menu navigasi"
              onClick={() => setMobileNavOpen((v) => !v)}
            >
              {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
        <div className="ed-scroll-bar" ref={scrollBarRef} aria-hidden="true" />

        <AnimatePresence>
          {mobileNavOpen && (
            <motion.div
              className="ed-mobile-drawer"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
            >
              <button type="button" className="ed-nav-btn" style={{ textAlign: 'left' }} onClick={() => navGo('#anatomi')}>
                Anatomi Sistem
              </button>
              <button type="button" className="ed-nav-btn" style={{ textAlign: 'left' }} onClick={() => navGo('#paket')}>
                Paket Akses
              </button>
              <button type="button" className="ed-nav-btn" style={{ textAlign: 'left' }} onClick={() => navGo('#alur')}>
                Alur Latihan
              </button>
              <button type="button" className="ed-nav-btn" style={{ textAlign: 'left' }} onClick={() => navGo('#faq')}>
                Tanya Jawab
              </button>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', paddingTop: '8px' }}>
                <button
                  type="button"
                  className="btn btn-subtle"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onOpenAuth('masuk');
                  }}
                >
                  Masuk
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onOpenAuth('daftar');
                  }}
                >
                  Daftar
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <main id="beranda">
        {/* HERO SECTION */}
        <section className="ed-hero">
          <div className="container-ed">
            <div className="ed-hero-meta js-hero-meta">
              <span className="mono">EDISI SELEKSI NASIONAL · SKD CPNS / KEDINASAN / UTBK-SNBT</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <ShieldCheck size={15} style={{ color: 'var(--emerald)' }} />
                Timer dikunci server · Pembahasan terverifikasi
              </span>
            </div>

            <div className="ed-hero-grid">
              {/* Left Copy */}
              <div>
                <h1 className="ed-hero-title">
                  <span className="ed-line-mask">
                    <span className="ed-line-inner js-hero-line">Latihan ujian dengan</span>
                  </span>
                  <span className="ed-line-mask">
                    <span className="ed-line-inner js-hero-line">
                      presisi <span className="serif-italic">ruang tes asli.</span>
                    </span>
                  </span>
                </h1>

                <p className="ed-hero-lead js-hero-fade">
                  Simulasi CAT untuk SKD CPNS, Sekolah Kedinasan, dan UTBK-SNBT. Hitungan waktu
                  dijaga server, evaluasi passing grade dihitung per subtes, dan setiap soal
                  dilengkapi pembahasan konseptual.
                </p>

                <div className="ed-hero-ctas js-hero-fade">
                  <button
                    type="button"
                    className="btn btn-accent btn-lg"
                    onClick={() =>
                      isSupabaseConfigured ? onOpenAuth('daftar') : onQuickDemo('student')
                    }
                  >
                    <Play size={16} fill="currentColor" />
                    Mulai Tryout Gratis
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-lg"
                    onClick={() => navGo('#paket')}
                  >
                    Lihat Paket Akses
                  </button>
                </div>

                <div className="ed-hero-specs js-hero-fade">
                  <div className="ed-spec-item">
                    <strong>TWK · TIU · TKP</strong>
                    <span>Skoring CAT BKN murni (+5 & bobot 1–5)</span>
                  </div>
                  <div className="ed-spec-item">
                    <strong>Auto-Resume</strong>
                    <span>Refresh tab tidak mengulang sisa waktu</span>
                  </div>
                  <div className="ed-spec-item">
                    <strong>A–E + R</strong>
                    <span>Navigasi soal & Ragu-ragu via keyboard</span>
                  </div>
                </div>
              </div>

              {/* Right Interactive Mini-CAT Widget */}
              <div className="mini-cat js-hero-widget" aria-label="Simulator soal interaktif">
                <div className="mini-cat-top">
                  <div className="mini-cat-tabs" role="tablist" aria-label="Contoh subtes">
                    {HERO_SAMPLES.map((s, idx) => (
                      <button
                        key={s.id}
                        type="button"
                        role="tab"
                        aria-selected={sampleIdx === idx}
                        className={`mini-cat-tab ${sampleIdx === idx ? 'is-active' : ''}`}
                        onClick={() => setSampleIdx(idx)}
                      >
                        {s.code}
                      </button>
                    ))}
                  </div>
                  <span className="tag tag-cobalt mono">
                    <Clock size={13} /> UJI INTERAKTIF
                  </span>
                </div>

                <div className="mini-cat-body">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={activeSample.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.18 }}
                    >
                      <div className="mini-cat-qmeta">
                        <span className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)', fontWeight: 700 }}>
                          CUPLIKAN SOAL #{sampleIdx + 1} · SUBTES {activeSample.subtest}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSampleFlags((f) => ({ ...f, [activeSample.id]: !f[activeSample.id] }))
                          }
                          className={`tag ${isFlagged ? 'tag-amber' : 'tag-neutral'}`}
                          style={{ cursor: 'pointer' }}
                        >
                          <Flag size={12} />
                          {isFlagged ? 'Ditandai Ragu-ragu' : 'Tandai Ragu'}
                        </button>
                      </div>

                      <p className="mini-cat-qtext">{activeSample.question}</p>

                      <div className="mini-cat-opts">
                        {activeSample.options.map((opt, idx) => {
                          const hasAnswered = pickedOption !== undefined;
                          const isThisPicked = pickedOption === idx;
                          const isBest = idx === activeSample.correctIndex;

                          let cls = 'mini-opt';
                          if (hasAnswered) {
                            if (isBest) cls += ' is-correct';
                            else if (isThisPicked) cls += ' is-wrong';
                          } else if (isThisPicked) {
                            cls += ' is-picked';
                          }

                          return (
                            <button
                              key={opt}
                              type="button"
                              className={cls}
                              onClick={() =>
                                setSampleAnswers((prev) => ({ ...prev, [activeSample.id]: idx }))
                              }
                            >
                              <span className="mini-opt-letter">{String.fromCharCode(65 + idx)}</span>
                              <span style={{ flex: 1 }}>{opt}</span>
                              {hasAnswered && activeSample.isTkp && (
                                <span className="tag tag-neutral mono">
                                  +{activeSample.scores[idx]}
                                </span>
                              )}
                              {hasAnswered && !activeSample.isTkp && isBest && (
                                <Check size={16} style={{ color: 'var(--emerald)', flexShrink: 0 }} />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {pickedOption !== undefined ? (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          className="mini-cat-exp"
                        >
                          <strong style={{ color: 'var(--ink-primary)', display: 'block', marginBottom: '2px' }}>
                            {activeSample.isTkp
                              ? `Skor Pilihanmu: ${activeSample.scores[pickedOption]} dari 5 Poin`
                              : pickedOption === activeSample.correctIndex
                              ? 'Jawaban Tepat!'
                              : `Jawaban Terbaik: Pilihan ${String.fromCharCode(65 + activeSample.correctIndex)}`}
                          </strong>
                          {activeSample.explanation}
                        </motion.div>
                      ) : (
                        <p style={{ marginTop: '12px', fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                          Klik salah satu pilihan A–D di atas untuk melihat simulasi penilaian & pembahasan langsung.
                        </p>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>

                <div className="mini-cat-foot">
                  <span>Ingin mencoba ruang ujian penuh dengan timer?</span>
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm"
                    onClick={() =>
                      isSupabaseConfigured ? onOpenAuth('daftar') : onQuickDemo('student')
                    }
                  >
                    Mulai Simulasi Penuh <ArrowUpRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* PINNED SCROLL-STORYTELLING: ANATOMI SISTEM */}
        <section className="ed-story-section" id="anatomi">
          <div className="container-ed">
            <span className="ed-section-kicker">Anatomi Sistem v2</span>
            <h2 className="ed-section-title">
              Dirancang untuk ketenangan berpikir di bawah tekanan waktu.
            </h2>

            <div className="ed-story-grid js-story-grid">
              {/* Left Scrolling Chapters */}
              <div className="ed-story-steps">
                {STORY_CHAPTERS.map((ch, idx) => (
                  <article
                    key={ch.num}
                    className={`ed-story-step js-story-step ${activeStory === idx ? 'is-active' : ''}`}
                  >
                    <span className="ed-step-num">{ch.num}</span>
                    <h3>{ch.title}</h3>
                    <p>{ch.desc}</p>
                    <ul className="ed-story-bullets">
                      {ch.bullets.map((b) => (
                        <li key={b} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <Check size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>

              {/* Right Pinned Visual Stage */}
              <div className="ed-story-stage-wrap">
                <div className="ed-story-rail" aria-hidden="true">
                  <div className="ed-story-rail-fill js-story-rail-fill" />
                </div>
                <div className="ed-story-stage js-story-stage">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingBottom: '16px',
                      borderBottom: '1px solid var(--line)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {activeStory === 0 && <Clock size={18} style={{ color: 'var(--cobalt)' }} />}
                      {activeStory === 1 && <BarChart3 size={18} style={{ color: 'var(--emerald)' }} />}
                      {activeStory === 2 && <BookOpenCheck size={18} style={{ color: 'var(--accent)' }} />}
                      <strong style={{ fontSize: '14.5px' }}>
                        {activeStory === 0 && 'Telemetri Sesi Ujian CAT'}
                        {activeStory === 1 && 'Evaluasi Passing Grade SKD'}
                        {activeStory === 2 && 'Bedah Kunci & Peringkat Peserta'}
                      </strong>
                    </div>
                    <span className="tag tag-neutral mono">TAHAP 0{activeStory + 1} / 03</span>
                  </div>

                  <div style={{ flex: 1, padding: '20px 0' }}>
                    <AnimatePresence mode="wait">
                      {activeStory === 0 && (
                        <motion.div
                          key="stage-0"
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -12 }}
                          transition={{ duration: 0.24 }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'baseline',
                              padding: '14px 16px',
                              borderRadius: 'var(--radius-md)',
                              background: 'var(--bg-subtle)',
                            }}
                          >
                            <div>
                              <span style={{ fontSize: '12px', color: 'var(--ink-muted)', display: 'block' }}>
                                SISA WAKTU SERVER
                              </span>
                              <strong className="mono" style={{ fontSize: '28px' }}>
                                01:18:42
                              </strong>
                            </div>
                            <div style={{ textAlign: 'right' }}>
                              <span className="tag tag-emerald">Auto-Save Aktif</span>
                              <small style={{ display: 'block', marginTop: '4px', color: 'var(--ink-muted)' }}>
                                14 Terjawab · 2 Ragu-ragu
                              </small>
                            </div>
                          </div>

                          <div className="stage-omr-grid">
                            {Array.from({ length: 18 }, (_, i) => {
                              const n = i + 1;
                              const state =
                                n === 5 || n === 11
                                  ? 'flag'
                                  : n === 15
                                  ? 'active'
                                  : n < 15
                                  ? 'done'
                                  : '';
                              return (
                                <div key={n} className={`stage-omr-cell ${state}`}>
                                  {String(n).padStart(2, '0')}
                                </div>
                              );
                            })}
                          </div>
                        </motion.div>
                      )}

                      {activeStory === 1 && (
                        <motion.div
                          key="stage-1"
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -12 }}
                          transition={{ duration: 0.24 }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              marginBottom: '12px',
                            }}
                          >
                            <div>
                              <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                                TOTAL SKOR SIMULASI
                              </span>
                              <strong className="mono" style={{ display: 'block', fontSize: '30px' }}>
                                418 <span style={{ fontSize: '15px', color: 'var(--ink-muted)' }}>/ 550</span>
                              </strong>
                            </div>
                            <span className="tag tag-emerald">Memenuhi Passing Grade</span>
                          </div>

                          <div className="stage-pg-bars">
                            {[
                              { code: 'TWK', val: 105, max: 150, min: 65 },
                              { code: 'TIU', val: 130, max: 175, min: 80 },
                              { code: 'TKP', val: 183, max: 225, min: 166 },
                            ].map((row) => (
                              <div key={row.code}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 700 }}>
                                  <span>
                                    {row.code} <span style={{ color: 'var(--ink-muted)', fontWeight: 500 }}>(Min. {row.min})</span>
                                  </span>
                                  <span className="mono">
                                    {row.val} / {row.max}
                                  </span>
                                </div>
                                <div className="stage-pg-track">
                                  <motion.div
                                    className="stage-pg-fill"
                                    initial={{ width: 0 }}
                                    animate={{ width: `${(row.val / row.max) * 100}%` }}
                                    transition={{ duration: 0.6, ease: 'easeOut' }}
                                  />
                                  <div
                                    className="stage-pg-marker"
                                    style={{ left: `${(row.min / row.max) * 100}%` }}
                                    title={`Ambang batas ${row.min}`}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </motion.div>
                      )}

                      {activeStory === 2 && (
                        <motion.div
                          key="stage-2"
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -12 }}
                          transition={{ duration: 0.24 }}
                          style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
                        >
                          <div
                            style={{
                              padding: '14px',
                              borderRadius: 'var(--radius-md)',
                              border: '1px solid var(--line)',
                              background: 'var(--bg-paper)',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                              <span className="tag tag-cobalt mono">SOAL #14 · TIU</span>
                              <span className="tag tag-emerald">Benar (+5)</span>
                            </div>
                            <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
                              <strong>Pembahasan:</strong> Beban kerja tersisa = 12 × 15 = 180 orang-hari.
                              Dibagi sisa 12 hari efektif = 15 orang (tambahan 3 staf).
                            </p>
                          </div>

                          <div
                            style={{
                              padding: '12px 14px',
                              borderRadius: 'var(--radius-md)',
                              background: 'var(--bg-subtle)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '8px',
                            }}
                          >
                            {[
                              { rank: '#01', name: 'Nadia Putri M.', score: '442', time: '78 mnt' },
                              { rank: '#02', name: 'Kamu (Simulasi)', score: '418', time: '84 mnt', me: true },
                              { rank: '#03', name: 'Fajar Nugroho', score: '405', time: '89 mnt' },
                            ].map((r) => (
                              <div
                                key={r.rank}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  fontSize: '13px',
                                  fontWeight: r.me ? 800 : 500,
                                  color: r.me ? 'var(--accent)' : 'var(--ink-primary)',
                                }}
                              >
                                <span>
                                  <span className="mono">{r.rank}</span> · {r.name}
                                </span>
                                <span className="mono">
                                  {r.score} pts ({r.time})
                                </span>
                              </div>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  <div
                    style={{
                      paddingTop: '14px',
                      borderTop: '1px solid var(--line)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '12.5px',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    <span>Gunakan tombol di bawah untuk berpindah tahap manual:</span>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {[0, 1, 2].map((i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setActiveStory(i)}
                          className={`btn btn-sm ${activeStory === i ? 'btn-primary' : 'btn-subtle'}`}
                          style={{ minHeight: '30px', padding: '0 10px' }}
                        >
                          0{i + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* PACKAGE CATALOG */}
        <section className="ed-catalog-section" id="paket">
          <div className="container-ed">
            <div className="ed-catalog-head">
              <div>
                <span className="ed-section-kicker">Katalog Akses</span>
                <h2 className="ed-section-title">Pembayaran QRIS otomatis, akses langsung aktif.</h2>
              </div>

              <div className="ed-filter-bar" role="group" aria-label="Filter kategori paket">
                {[
                  { id: 'semua', label: 'Semua Paket' },
                  { id: 'cpns', label: 'SKD CPNS' },
                  { id: 'utbk', label: 'UTBK-SNBT' },
                  { id: 'kedinasan', label: 'Kedinasan' },
                  { id: 'sekolah', label: 'Mandiri' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`ed-filter-pill ${catFilter === f.id ? 'is-active' : ''}`}
                    onClick={() => setCatFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredPackages.length === 0 ? (
              <div
                className="ws-panel"
                style={{
                  padding: '28px 24px',
                  marginBottom: '22px',
                  textAlign: 'center',
                  color: 'var(--ink-secondary)',
                }}
              >
                <strong style={{ display: 'block', fontSize: '17px', color: 'var(--ink-primary)', marginBottom: '4px' }}>
                  Daftar paket tryout sedang disiapkan
                </strong>
                <span>
                  Daftar atau masuk ke akun peserta untuk melihat paket simulasi terbaru di Katalog Tryout.
                </span>
              </div>
            ) : (
              <div className="ed-packages-grid">
                {filteredPackages.map((prod) => {
                  const isComingSoon = Boolean(prod.is_coming_soon);
                  const isFreePkg = !isComingSoon && Boolean(prod.is_free || Number(prod.price_idr || 0) <= 0);
                  const hasLynkUrl = Boolean((prod.checkout_url || '').trim());
                  const waOrderUrl = buildWaUrl(
                    `Halo Admin Nexora, saya ingin membeli paket "${prod.display_name}" (${prod.duration_days} hari, ${rupiah(prod.price_idr)}).`
                  );
                  const featList = Array.isArray(prod.features) ? prod.features : [];
                  const pkgCategory = String(prod.tryouts?.category || prod.category || 'umum').toUpperCase();
                  const pkgDurationMin = prod.tryouts?.duration_minutes || 90;
                  const pkgBanner = resolveTryoutBanner(prod);

                  return (
                    <article
                      key={prod.id || prod.product_code}
                      className={`ed-pkg-card js-pkg-card ${prod.is_featured ? 'is-featured' : ''} ${
                        isComingSoon ? 'is-coming-soon' : ''
                      }`}
                    >
                      <div
                        className="nx-banner-head is-compact"
                        style={{ backgroundImage: `url(${pkgBanner})` }}
                      >
                        <div className="nx-banner-content">
                          <div className="nx-banner-badges">
                            {isComingSoon ? (
                              <span className="tag tag-neutral">
                                <Clock size={11} /> Segera Hadir
                              </span>
                            ) : isFreePkg ? (
                              <span className="tag tag-emerald">Gratis</span>
                            ) : (
                              prod.is_featured && <span className="tag tag-accent">Utama</span>
                            )}
                            <span className="mono nx-banner-kicker">
                              {isComingSoon
                                ? `${pkgCategory} · ${pkgDurationMin} MNT`
                                : isFreePkg
                                ? `${pkgCategory} · ${pkgDurationMin} MNT`
                                : `${prod.product_code} · ${prod.duration_days} HARI`}
                            </span>
                          </div>
                          <h3 className="nx-banner-title" style={{ fontSize: '18px' }}>
                            {prod.display_name}
                          </h3>
                        </div>
                      </div>

                      <div className="ed-pkg-body">
                        {prod.subtitle && (
                          <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)', marginBottom: '2px' }}>
                            {prod.subtitle}
                          </p>
                        )}
                        <div className="ed-pkg-price">
                          {isComingSoon ? (
                            <>
                              <strong style={{ color: 'var(--ink-secondary)', fontSize: '21px' }}>
                                Segera Hadir
                              </strong>
                              <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ink-muted)' }}>
                                Dalam penyusunan soal
                              </span>
                            </>
                          ) : isFreePkg ? (
                            <>
                              <strong style={{ color: 'var(--emerald)' }}>Gratis</strong>
                              <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ink-muted)' }}>
                                Rp 0 · Langsung Kerjakan
                              </span>
                            </>
                          ) : (
                            <>
                              <strong>{rupiah(prod.price_idr)}</strong>
                              {prod.strike_price_idr && <s>{rupiah(prod.strike_price_idr)}</s>}
                            </>
                          )}
                        </div>

                        <ul className="ed-pkg-features">
                          {featList.map((feat) => (
                            <li key={feat}>
                              <Check size={16} style={{ color: 'var(--emerald)', flexShrink: 0, marginTop: '3px' }} />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>

                        {isComingSoon ? (
                          <button
                            type="button"
                            disabled
                            className="btn btn-subtle"
                            style={{ width: '100%', marginTop: '8px' }}
                          >
                            <Clock size={15} /> Segera Hadir
                          </button>
                        ) : isFreePkg ? (
                          <button
                            type="button"
                            onClick={() =>
                              isSupabaseConfigured ? onOpenAuth('daftar') : onQuickDemo('student')
                            }
                            className="btn btn-primary"
                            style={{ width: '100%', marginTop: '8px' }}
                          >
                            Mulai Tryout Gratis <ArrowRight size={15} />
                          </button>
                        ) : hasLynkUrl ? (
                          <button
                            type="button"
                            onClick={() => setCheckoutProd(prod)}
                            className={`btn ${prod.is_featured ? 'btn-accent' : 'btn-primary'}`}
                            style={{ width: '100%', marginTop: '8px' }}
                          >
                            Beli Otomatis (QRIS / VA) <ArrowUpRight size={15} />
                          </button>
                        ) : (
                          <a
                            href={waOrderUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`btn ${prod.is_featured ? 'btn-accent' : 'btn-primary'}`}
                            style={{ width: '100%', marginTop: '8px' }}
                          >
                            Pesan Paket via WhatsApp <ArrowUpRight size={15} />
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <div className="ed-free-callout">
              <div
                className="nx-banner-head"
                style={{ backgroundImage: 'url(/banners/banner-landing-free.jpg)' }}
              >
                <div className="nx-banner-content">
                  <span className="tag tag-emerald mono">
                    COBA GRATIS AKSES INSTAN
                  </span>
                  <h3 className="nx-banner-title" style={{ fontSize: 'clamp(18px, 2.2vw, 22px)' }}>
                    Ingin menguji kualitas soal & antarmuka CAT lebih dulu?
                  </h3>
                </div>
              </div>

              <div className="ed-free-callout-foot">
                <p style={{ color: 'var(--ink-secondary)', fontSize: '14.5px', maxWidth: '58ch' }}>
                  Paket diagnostik SKD CPNS & UTBK-SNBT dapat langsung dikerjakan gratis begitu kamu masuk.
                </p>
                <div className="ed-free-callout-actions">
                  {isSupabaseConfigured ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => onOpenAuth('daftar')}
                      >
                        Daftar Akun Gratis
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => onOpenAuth('masuk')}
                      >
                        Masuk Akun
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => onQuickDemo('student')}
                      >
                        Masuk Sandbox Peserta
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => onQuickDemo('admin')}
                      >
                        Uji Panel Admin Studio
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* WORKFLOW STRIP */}
        <section className="ed-workflow-section" id="alur">
          <div className="container-ed">
            <span className="ed-section-kicker">Alur Pengerjaan</span>
            <h2 className="ed-section-title">Empat langkah dari pendaftaran hingga evaluasi skor.</h2>

            <div className="ed-workflow-grid">
              {[
                {
                  no: 'LANGKAH 01',
                  title: 'Buat Akun & Pilih Formasi',
                  desc: 'Daftar dengan email lalu tetapkan acuan formasi SKD (Umum, Cumlaude, Disabilitas, atau Papua) di profil.',
                },
                {
                  no: 'LANGKAH 02',
                  title: 'Kerjakan Paket Gratis / Beli Akses Instan',
                  desc: 'Mulai langsung dari paket diagnostik gratis atau buka paket intensif berbayar via QRIS otomatis.',
                },
                {
                  no: 'LANGKAH 03',
                  title: 'Simulasi di Ruang CAT',
                  desc: 'Jawab soal dengan bantuan navigasi nomor, tanda Ragu-ragu, dan timer server anti-reset.',
                },
                {
                  no: 'LANGKAH 04',
                  title: 'Bedah Pembahasan & Peringkat',
                  desc: 'Pelajari pembahasan tiap butir soal yang masih keliru dan pantau posisimu di papan peringkat.',
                },
              ].map((st) => (
                <article key={st.no} className="ed-flow-card js-flow-card">
                  <span className="mono">{st.no}</span>
                  <h3>{st.title}</h3>
                  <p>{st.desc}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ SECTION */}
        <section className="ed-faq-section" id="faq">
          <div className="container-ed ed-faq-layout">
            <div>
              <span className="ed-section-kicker">Tanya Jawab Teknis</span>
              <h2 className="ed-section-title">Hal penting seputar sistem ujian & kode akses.</h2>
              <p style={{ marginTop: '14px', color: 'var(--ink-secondary)', fontSize: '14.5px' }}>
                Masih memiliki pertanyaan terkait pembelian kelas atau bimbel kolektif? Hubungi tim
                kami langsung melalui WhatsApp resmi.
              </p>
              <a
                href={buildWaUrl('Halo Admin Nexora, saya ingin bertanya mengenai paket tryout.')}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-outline"
                style={{ marginTop: '20px' }}
              >
                Hubungi WhatsApp {ADMIN_WA_DISPLAY}
              </a>
            </div>

            <div className="ed-faq-list">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q} className="ed-faq-item">
                    <button
                      type="button"
                      className="ed-faq-q"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    >
                      <span>{item.q}</span>
                      <motion.span
                        animate={{ rotate: isOpen ? 180 : 0 }}
                        transition={{ duration: 0.2 }}
                        style={{ display: 'inline-grid', placeItems: 'center', flexShrink: 0 }}
                      >
                        <ChevronDown size={18} />
                      </motion.span>
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.22 }}
                          style={{ overflow: 'hidden' }}
                        >
                          <p className="ed-faq-a">{item.a}</p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="ed-footer">
        <div className="container-ed">
          <div className="ed-footer-inner">
            <div style={{ maxWidth: '380px' }}>
              <BrandLogo size={38} />
              <p style={{ marginTop: '10px', color: 'var(--ink-secondary)', fontSize: '14px' }}>
                Platform simulasi Computer Assisted Test (CAT) untuk persiapan SKD CPNS, Sekolah
                Kedinasan, dan UTBK-SNBT dengan evaluasi berbasis data.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '48px', flexWrap: 'wrap' }}>
              <div>
                <strong style={{ fontSize: '13px', display: 'block', marginBottom: '10px' }}>
                  Navigasi
                </strong>
                <ul style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '14px', color: 'var(--ink-secondary)' }}>
                  <li>
                    <button type="button" className="ed-nav-btn" onClick={() => navGo('#anatomi')}>
                      Anatomi Sistem
                    </button>
                  </li>
                  <li>
                    <button type="button" className="ed-nav-btn" onClick={() => navGo('#paket')}>
                      Katalog Paket
                    </button>
                  </li>
                  <li>
                    <button type="button" className="ed-nav-btn" onClick={() => navGo('#faq')}>
                      Tanya Jawab
                    </button>
                  </li>
                </ul>
              </div>

              <div>
                <strong style={{ fontSize: '13px', display: 'block', marginBottom: '10px' }}>
                  Layanan Peserta
                </strong>
                <ul style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '14px', color: 'var(--ink-secondary)' }}>
                  <li>
                    <a
                      href={buildWaUrl('Halo Admin Nexora, saya membutuhkan bantuan akun peserta.')}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      WhatsApp {ADMIN_WA_DISPLAY}
                    </a>
                  </li>
                  <li>
                    <button type="button" className="ed-nav-btn" onClick={() => onOpenAuth('masuk')}>
                      Masuk Akun Peserta
                    </button>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="ed-footer-bottom">
            <span>© {new Date().getFullYear()} Nexora Simulasi Terukur. Seluruh hak cipta dilindungi.</span>
            <span className="mono">NEXORA CAT ENGINE v2.0</span>
          </div>
        </div>
      </footer>
      <LynkCheckoutModal
        product={checkoutProd}
        onClose={() => setCheckoutProd(null)}
      />
    </div>
  );
}
