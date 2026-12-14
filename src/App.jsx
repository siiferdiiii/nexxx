import { useCallback, useEffect, useRef, useState } from 'react';
import { ThemeProvider } from './components/ThemeContext.jsx';
import { FeedbackProvider, useFeedback } from './components/FeedbackContext.jsx';
import { SmoothScrollProvider } from './components/SmoothScroll.jsx';
import LandingPage from './views/LandingPage.jsx';
import AuthView from './views/AuthView.jsx';
import StudentWorkspace from './views/StudentWorkspace.jsx';
import CatExamRoom from './views/CatExamRoom.jsx';
import AdminStudio from './views/AdminStudio.jsx';
import {
  getInitialSession,
  subscribeAuth,
  quickDemoLogin,
  signOut,
  fetchMyProfile,
  fetchPassingGrades,
  fetchCatalog,
  fetchEntitlements,
  fetchMyAttempts,
  fetchLeaderboard,
  checkOpenAttempts,
  fetchPaymentProducts,
  claimPendingOrders,
  captureReferralFromUrl,
  fetchReferralDashboard,
  fetchStudyMaterials,
} from './lib/api.js';
import { DEFAULT_PASSING_GRADES } from './lib/scoring.js';

const SCREEN_STORAGE_KEY = 'nxr_v2_screen';

function readSavedScreen() {
  if (typeof window === 'undefined') return 'student';
  try {
    return window.sessionStorage.getItem(SCREEN_STORAGE_KEY) === 'admin' ? 'admin' : 'student';
  } catch {
    return 'student';
  }
}

function writeSavedScreen(nextScreen) {
  if (typeof window === 'undefined') return;
  try {
    if (nextScreen === 'admin') {
      window.sessionStorage.setItem(SCREEN_STORAGE_KEY, 'admin');
    } else if (nextScreen === 'student') {
      window.sessionStorage.setItem(SCREEN_STORAGE_KEY, 'student');
    }
  } catch {
    // abaikan jika sessionStorage dibatasi browser
  }
}

function AppShell() {
  const { notify } = useFeedback();
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState(null);
  const [authMode, setAuthMode] = useState(null); // null | 'masuk' | 'daftar' | 'lupa'
  const [recoveryMode, setRecoveryMode] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.location.search.includes('reset=1') ||
      window.location.hash.includes('type=recovery')
    );
  });

  const [profile, setProfile] = useState(null);
  const [passingGrades, setPassingGrades] = useState(DEFAULT_PASSING_GRADES);
  const [catalog, setCatalog] = useState([]);
  const [entitlements, setEntitlements] = useState([]);
  const [attempts, setAttempts] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [paymentProducts, setPaymentProducts] = useState([]);
  const [referralSummary, setReferralSummary] = useState({
    referral_code: '',
    qualified_count: 0,
    registered_count: 0,
    items: [],
  });
  const [studyMaterials, setStudyMaterials] = useState([]);
  const [openAttempt, setOpenAttempt] = useState(null);
  const [workspaceReady, setWorkspaceReady] = useState(false);

  // Active Screen inside signed-in app: 'student' | 'exam' | 'admin'
  const [screen, setScreenState] = useState(readSavedScreen);
  const [activeExamTryout, setActiveExamTryout] = useState(null);
  const [activeReviewAttempt, setActiveReviewAttempt] = useState(null);
  const loadedUserIdRef = useRef(null);

  const setScreen = useCallback((nextScreen) => {
    setScreenState(nextScreen);
    writeSavedScreen(nextScreen);
  }, []);

  useEffect(() => {
    captureReferralFromUrl();

    let mounted = true;
    getInitialSession().then((sess) => {
      if (!mounted) return;
      setSession(sess);
      setBooting(false);
    });

    const unsub = subscribeAuth((sess, event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
      }
      if (!sess) {
        loadedUserIdRef.current = null;
        setSession(null);
        setAuthMode(null);
        setRecoveryMode(false);
        setProfile(null);
        setScreen('student');
        setActiveExamTryout(null);
        setActiveReviewAttempt(null);
        setWorkspaceReady(false);
        return;
      }
      // Pertahankan referensi session bila user ID sama (misal TOKEN_REFRESHED di background)
      // agar tidak pernah memicu re-mount atau keluar dari Admin Studio / Ruang Ujian
      setSession((prev) => (prev?.user?.id === sess?.user?.id ? prev : sess));
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, [setScreen]);

  const refreshWorkspace = useCallback(async (userId) => {
    if (!userId) return;
    try {
      const claimedCount = await claimPendingOrders();
      if (claimedCount > 0) {
        notifyRef.current.success(
          'Pembayaran Lynk.id terdeteksi! Paket akses kamu sudah aktif otomatis.'
        );
      }

      const [prof, pg, openAtt, prods] = await Promise.all([
        fetchMyProfile(userId),
        fetchPassingGrades(),
        checkOpenAttempts(userId),
        fetchPaymentProducts(),
      ]);
      const [cat, ents, myAtts, lb, refSum, mats] = await Promise.all([
        fetchCatalog(userId),
        fetchEntitlements(userId),
        fetchMyAttempts(userId),
        fetchLeaderboard(null),
        fetchReferralDashboard(userId),
        fetchStudyMaterials(userId),
      ]);

      setProfile(prof);
      setPassingGrades(pg);
      setOpenAttempt(openAtt);
      setPaymentProducts(prods);
      setCatalog(cat);
      setEntitlements(ents);
      setAttempts(myAtts);
      setLeaderboard(lb);
      setReferralSummary(refSum);
      setStudyMaterials(mats);
      setWorkspaceReady(true);
    } catch (err) {
      notifyRef.current.error(err.message || 'Gagal memuat data ruang kerja.');
      setWorkspaceReady(true);
    }
  }, []);

  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid) return;
    if (loadedUserIdRef.current === uid) return;
    loadedUserIdRef.current = uid;

    setWorkspaceReady(false);
    refreshWorkspace(uid).then(() => {
      if (session.isDemo && session.profile?.role === 'admin') {
        setScreen('admin');
      }
    });
  }, [session?.user?.id, session?.isDemo, session?.profile?.role, refreshWorkspace, setScreen]);

  const handleQuickDemo = async (role = 'student') => {
    const demoSession = await quickDemoLogin(role);
    setAuthMode(null);
    setSession(demoSession);
    if (role === 'admin') {
      setScreen('admin');
    } else {
      setScreen('student');
    }
  };

  const handleSignOut = async () => {
    await signOut();
  };

  if (booting) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <span className="mono" style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
          MEMUAT NEXORA v2...
        </span>
      </div>
    );
  }

  const isLanding = !session && !authMode && !recoveryMode;
  const activeRouteKey = `${Boolean(session)}:${recoveryMode}:${authMode || 'none'}:${screen}:${activeExamTryout?.id || ''}`;

  return (
    <SmoothScrollProvider enabled={true} routeKey={activeRouteKey}>
      {recoveryMode ? (
        <AuthView
          initialMode="pemulihan"
          isRecoveryLock={true}
          onRecoveryComplete={() => {
            if (typeof window !== 'undefined') {
              window.history.replaceState({}, '', window.location.pathname);
            }
            setRecoveryMode(false);
            notify.success('Kata sandi baru berhasil disimpan!');
          }}
          onBack={() => setRecoveryMode(false)}
          onQuickDemo={handleQuickDemo}
        />
      ) : (
        <>
      {isLanding && (
        <LandingPage
          onOpenAuth={(mode) => setAuthMode(mode)}
          onQuickDemo={handleQuickDemo}
        />
      )}

      {!session && authMode && (
        <AuthView
          initialMode={authMode}
          onBack={() => setAuthMode(null)}
          onQuickDemo={handleQuickDemo}
        />
      )}

      {session && !workspaceReady && (
        <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
          <div style={{ textAlign: 'center' }}>
            <span className="tag tag-cobalt mono">SINKRONISASI RUANG KERJA</span>
            <p style={{ marginTop: '8px', fontSize: '14px', color: 'var(--ink-secondary)' }}>
              Menyiapkan katalog paket dan riwayat evaluasi...
            </p>
          </div>
        </div>
      )}

      {session && workspaceReady && screen === 'exam' && activeExamTryout && (
        <CatExamRoom
          userId={session.user.id}
          studentName={profile?.full_name || session.user.email || 'Peserta Nexora'}
          tryoutSummary={activeExamTryout}
          reviewAttempt={activeReviewAttempt}
          passingGrades={passingGrades}
          formationType={profile?.formation_type || 'umum'}
          referralSummary={referralSummary}
          studyMaterials={studyMaterials}
          onRefreshMaterials={() => refreshWorkspace(session.user.id)}
          onExit={async () => {
            setScreen('student');
            setActiveExamTryout(null);
            setActiveReviewAttempt(null);
            await refreshWorkspace(session.user.id);
          }}
        />
      )}

      {session &&
        workspaceReady &&
        screen === 'admin' &&
        (profile?.role === 'admin' || profile?.role === 'coadmin') && (
          <AdminStudio
            currentUser={profile}
            passingGrades={passingGrades}
            onExitToStudent={async () => {
              setScreen('student');
              await refreshWorkspace(session.user.id);
            }}
          />
        )}

      {session &&
        workspaceReady &&
        (screen === 'student' ||
          (screen === 'admin' && profile?.role !== 'admin' && profile?.role !== 'coadmin')) && (
          <StudentWorkspace
            session={session}
            profile={profile}
            catalog={catalog}
            entitlements={entitlements}
            attempts={attempts}
            leaderboard={leaderboard}
            paymentProducts={paymentProducts}
            referralSummary={referralSummary}
            studyMaterials={studyMaterials}
            passingGrades={passingGrades}
            openAttempt={openAttempt}
            onStartTryout={(tryout) => {
              setActiveReviewAttempt(null);
              setActiveExamTryout(tryout);
              setScreen('exam');
            }}
            onOpenReview={(attemptRow) => {
              const found = catalog.find((t) => t.id === attemptRow.tryout_id);
              setActiveReviewAttempt(attemptRow);
              setActiveExamTryout(
                found || {
                  id: attemptRow.tryout_id,
                  title: attemptRow.tryouts?.title || 'Paket Tryout',
                  scoring_mode: attemptRow.tryouts?.scoring_mode || 'skd',
                  is_free: Boolean(attemptRow.tryouts?.is_free),
                }
              );
              setScreen('exam');
            }}
            onOpenAdmin={() => setScreen('admin')}
            onRefreshAll={() => refreshWorkspace(session.user.id)}
            onProfileUpdated={(nextProf) => setProfile(nextProf)}
            onSignOut={handleSignOut}
          />
        )}
        </>
      )}
    </SmoothScrollProvider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <FeedbackProvider>
        <AppShell />
      </FeedbackProvider>
    </ThemeProvider>
  );
}
