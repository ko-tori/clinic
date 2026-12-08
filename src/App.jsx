import React, { useState, useEffect, useMemo, useCallback, Suspense, lazy } from 'react';
import {
  Users,
  Calendar,
  Scale,
  Shuffle,
  LogOut,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  LogIn,
  User,
  ShieldCheck,
  ArrowUpCircle,
  Activity,
  FileText,
} from 'lucide-react';
import { createStore as createClinicStore } from './lib/clinicStore';
import { createStore as createOpenGymStore } from './lib/opengymStore';
import { isNameIncomplete } from './lib/clinicAlgorithms';
import ClinicSignup from './components/clinic/ClinicSignup';
import AdminLogin from './components/AdminLogin';
import PlayerLogin from './components/PlayerLogin';
import PlayerProfile from './components/PlayerProfile';
import CcucLogo from './components/CcucLogo';

const ClinicAdminSessionsTab = lazy(() =>
  import('./components/clinic/ClinicAdminSessionsTab')
);
const ClinicAdminPlayersTab = lazy(() =>
  import('./components/clinic/ClinicAdminPlayersTab')
);
const ClinicAdminPromotionsTab = lazy(() =>
  import('./components/clinic/ClinicAdminPromotionsTab')
);
const AdminAuditLogTab = lazy(() =>
  import('./components/AdminAuditLogTab')
);
const IntermediateRequirements = lazy(() =>
  import('./components/clinic/IntermediateRequirements')
);
const OpenGymSignup = lazy(() => import('./components/opengym/OpenGymSignup'));
const OpenGymAdminLotteryTab = lazy(() =>
  import('./components/opengym/OpenGymAdminLotteryTab')
);
const OpenGymAdminPlayersTab = lazy(() =>
  import('./components/opengym/OpenGymAdminPlayersTab')
);
const OpenGymAdminTeamsTab = lazy(() =>
  import('./components/opengym/OpenGymAdminTeamsTab')
);
const AdminManagersPanel = lazy(() => import('./components/AdminManagersPanel'));
const AdminActivityLogTab = lazy(() => import('./components/AdminActivityLogTab'));
const BingoApp = lazy(() => import('./components/bingo/BingoApp'));

const ROUTE_TITLES = {
  clinic: 'CCUC Clinic Sign-Up',
  'clinic-admin': 'CCUC Clinic Admin',
  opengym: 'CCUC Open Gym Sign-Up',
  'opengym-admin': 'CCUC Open Gym Admin',
  login: 'Player Login · CCUC',
  profile: 'My Profile · CCUC',
  requirements: 'Intermediate Requirements · CCUC Clinic',
  bingo: 'CCUC Clinic Bingo',
};

function getRouteFromPath(rawPath) {
  const path = String(rawPath || '/').replace(/\/+$/, '');
  if (path.endsWith('/opengym/admin') || path.endsWith('/opengym/admin/index.html')) {
    return 'opengym-admin';
  }
  if (path.endsWith('/opengym') || path.endsWith('/opengym/index.html')) {
    return 'opengym';
  }
  if (path.endsWith('/bingo') || path.endsWith('/bingo/index.html')) {
    return 'bingo';
  }
  if (path.endsWith('/admin') || path.endsWith('/admin/index.html')) {
    return 'clinic-admin';
  }
  if (path.endsWith('/login') || path.endsWith('/login/index.html')) {
    return 'login';
  }
  if (path.endsWith('/profile') || path.endsWith('/profile/index.html')) {
    return 'profile';
  }
  if (path.endsWith('/requirements') || path.endsWith('/requirements/index.html')) {
    return 'requirements';
  }
  return 'clinic';
}

function getBasePath(initialPath) {
  const cleaned = String(initialPath || '/')
    .replace(/\/index\.html$/, '')
    .replace(/\/+$/, '');
  const stripped = cleaned.replace(
    /\/(opengym\/admin|opengym|bingo|admin|login|profile|requirements)$/,
    ''
  );
  return stripped ? `${stripped}/` : '/';
}

function getRoutePath(basePath, target) {
  if (target === 'clinic') return basePath;
  if (target === 'clinic-admin') return `${basePath}admin/`;
  if (target === 'opengym') return `${basePath}opengym/`;
  if (target === 'opengym-admin') return `${basePath}opengym/admin/`;
  if (target === 'login') return `${basePath}login/`;
  if (target === 'profile') return `${basePath}profile/`;
  if (target === 'requirements') return `${basePath}requirements/`;
  if (target === 'bingo') return `${basePath}bingo/`;
  return basePath;
}

function LoadingSpinner({ label = 'Loading...' }) {
  return (
    <div className="flex items-center justify-center py-24 text-slate-400">
      <RefreshCw className="w-5 h-5 animate-spin mr-2" />
      {label}
    </div>
  );
}

export default function App() {
  const basePath = useMemo(() => getBasePath(window.location.pathname), []);
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const route = useMemo(() => getRouteFromPath(pathname), [pathname]);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.title = ROUTE_TITLES[route] || 'CCUC Clinic';
  }, [route]);

  const navigate = useCallback(
    (target, search = '') => {
      const nextPath = getRoutePath(basePath, target);
      const nextUrl = `${nextPath}${search || ''}`;
      if (window.location.pathname + window.location.search !== nextUrl) {
        window.history.pushState({}, '', nextUrl);
      }
      setPathname(nextPath);
      window.scrollTo(0, 0);
    },
    [basePath]
  );

  // Bingo has its own standalone full-screen theme
  if (route === 'bingo') {
    return (
      <Suspense fallback={<LoadingSpinner label="Loading Clinic Bingo..." />}>
        <BingoApp />
      </Suspense>
    );
  }

  return <UnifiedApp route={route} basePath={basePath} navigate={navigate} />;
}

function UnifiedApp({ route, basePath, navigate }) {
  const clinicStore = useMemo(() => createClinicStore(), []);
  const openGymStore = useMemo(() => createOpenGymStore(), []);

  const routeHref = useCallback(
    (target, search = '') => `${getRoutePath(basePath, target)}${search || ''}`,
    [basePath]
  );

  const onNavClick = useCallback(
    (target, search = '') => (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      navigate(target, search);
    },
    [navigate]
  );

  const [lastSection, setLastSection] = useState(() => {
    if (route === 'opengym' || route === 'opengym-admin') return 'opengym';
    if (route === 'clinic' || route === 'clinic-admin' || route === 'requirements') return 'clinic';
    try {
      const params = new URLSearchParams(window.location.search);
      const hint = params.get('from') || params.get('next') || '';
      if (hint.includes('opengym')) return 'opengym';
      const stored = window.sessionStorage.getItem('ccuc_last_section');
      if (stored === 'opengym' || stored === 'clinic') return stored;
    } catch {
      // ignore
    }
    return 'clinic';
  });

  useEffect(() => {
    if (route === 'opengym' || route === 'opengym-admin') {
      setLastSection('opengym');
      try {
        window.sessionStorage.setItem('ccuc_last_section', 'opengym');
      } catch {
        // ignore
      }
    } else if (route === 'clinic' || route === 'clinic-admin' || route === 'requirements') {
      setLastSection('clinic');
      try {
        window.sessionStorage.setItem('ccuc_last_section', 'clinic');
      } catch {
        // ignore
      }
    }
  }, [route]);

  const isOpenGymSection =
    route === 'opengym' ||
    route === 'opengym-admin' ||
    ((route === 'profile' || route === 'login') && lastSection === 'opengym');
  const isClinicAdminRoute = route === 'clinic-admin';
  const isOpenGymAdminRoute = route === 'opengym-admin';
  const isAnyAdminRoute = isClinicAdminRoute || isOpenGymAdminRoute;

  // Shared auth state (cookie-backed across all routes)
  const [playerSession, setPlayerSession] = useState(null);
  const [playerProfileName, setPlayerProfileName] = useState(null); // null = not yet loaded
  const [clinicAdminSession, setClinicAdminSession] = useState(null);
  const [openGymAdminSession, setOpenGymAdminSession] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);

  // Clinic Admin state
  const [clinicAdminTab, setClinicAdminTab] = useState('sessions');
  const [selectedClinicSessionId, setSelectedClinicSessionId] = useState(null);
  const [clinicDashboard, setClinicDashboard] = useState(null);
  const [loadingClinicDash, setLoadingClinicDash] = useState(false);

  // Open Gym Admin state
  const [openGymAdminTab, setOpenGymAdminTab] = useState('lottery');
  const [openGymDashboard, setOpenGymDashboard] = useState(null);
  const [loadingOpenGymDash, setLoadingOpenGymDash] = useState(false);

  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  }, []);

  // Load shared player + admin auth sessions once
  useEffect(() => {
    let active = true;
    setAuthChecked(false);
    Promise.all([
      clinicStore.getPlayerSession().catch(() => null),
      clinicStore.getAdminSession().catch(() => null),
      openGymStore.getAdminSession().catch(() => null),
    ]).then(([pSess, cAdmin, ogAdmin]) => {
      if (!active) return;
      setPlayerSession(pSess);
      setClinicAdminSession(cAdmin);
      setOpenGymAdminSession(ogAdmin);
      setAuthChecked(true);
    });
    return () => {
      active = false;
    };
  }, [clinicStore, openGymStore]);

  // Fetch player's saved name whenever signed in so we can flag missing/incomplete names
  useEffect(() => {
    let active = true;
    if (!playerSession) {
      setPlayerProfileName(null);
      return;
    }
    clinicStore
      .getMyPlayerProfile()
      .then((res) => {
        if (!active) return;
        if (res?.ok) {
          setPlayerProfileName(res.player?.name || '');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [clinicStore, playerSession]);

  const needsFullName =
    Boolean(playerSession) &&
    playerProfileName !== null &&
    isNameIncomplete(playerProfileName);

  // Clinic admin dashboard loader
  const isClinicHostOnly = Boolean(clinicAdminSession?.isHostOnly);
  const refreshClinicDashboard = useCallback(
    async (overrideSessionId = selectedClinicSessionId) => {
      if (!clinicAdminSession) return;
      setLoadingClinicDash(true);
      try {
        const data = await clinicStore.loadAdminDashboard(overrideSessionId, {
          isHostOnly: Boolean(clinicAdminSession?.isHostOnly),
        });
        setClinicDashboard(data);
        if (!overrideSessionId && data.activeSession) {
          setSelectedClinicSessionId(data.activeSession.id);
        }
      } catch (err) {
        showToast(err.message || 'Failed to load clinic admin data.', 'error');
      } finally {
        setLoadingClinicDash(false);
      }
    },
    [clinicStore, clinicAdminSession, selectedClinicSessionId, showToast]
  );

  useEffect(() => {
    if (isClinicHostOnly && clinicAdminTab !== 'sessions') {
      setClinicAdminTab('sessions');
    }
  }, [isClinicHostOnly, clinicAdminTab]);

  useEffect(() => {
    if (isClinicAdminRoute && clinicAdminSession) {
      refreshClinicDashboard(selectedClinicSessionId);
    }
  }, [isClinicAdminRoute, clinicAdminSession]); // eslint-disable-line react-hooks/exhaustive-deps

  // Open Gym admin dashboard loader
  const refreshOpenGymDashboard = useCallback(async () => {
    if (!openGymAdminSession) return;
    setLoadingOpenGymDash(true);
    try {
      const data = await openGymStore.loadAdminDashboard();
      setOpenGymDashboard(data);
    } catch (err) {
      showToast(err.message || 'Failed to load open gym admin data.', 'error');
    } finally {
      setLoadingOpenGymDash(false);
    }
  }, [openGymStore, openGymAdminSession, showToast]);

  useEffect(() => {
    if (isOpenGymAdminRoute && openGymAdminSession) {
      refreshOpenGymDashboard();
    }
  }, [isOpenGymAdminRoute, openGymAdminSession, refreshOpenGymDashboard]);

  const handleAccountDeleted = async () => {
    await clinicStore.signOutPlayer().catch(() => {});
    setPlayerSession(null);
    setPlayerProfileName(null);
    setClinicAdminSession(null);
    setOpenGymAdminSession(null);
    setClinicDashboard(null);
    setOpenGymDashboard(null);
    showToast('Your profile has been permanently deleted.');
    navigate('clinic');
  };
  const handleSignOut = async () => {
    await clinicStore.signOutPlayer();
    setPlayerSession(null);
    setClinicAdminSession(null);
    setOpenGymAdminSession(null);
    setClinicDashboard(null);
    setOpenGymDashboard(null);
    showToast('Signed out.');
    if (route === 'profile') {
      navigate('clinic');
    }
  };

  const isSignedIn = Boolean(playerSession || clinicAdminSession || openGymAdminSession);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Unified Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-6 min-w-0">
            <a
              href={routeHref(isOpenGymSection ? 'opengym' : 'clinic')}
              onClick={onNavClick(isOpenGymSection ? 'opengym' : 'clinic')}
              className="flex items-center gap-3 hover:opacity-90 transition shrink-0"
            >
              <CcucLogo className="w-8 h-8 sm:w-10 sm:h-10 shrink-0 shadow-md rounded-full" />
              <div className="hidden sm:block font-bold text-white leading-tight">
                {isOpenGymSection ? 'CCUC Open Gym' : 'CCUC Clinic'}
              </div>
            </a>

            <nav className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900/90 p-1 shrink-0">
              <a
                href={routeHref('clinic')}
                onClick={onNavClick('clinic')}
                className={`rounded-lg px-2.5 sm:px-3 py-1 text-xs font-semibold whitespace-nowrap transition ${
                  !isOpenGymSection
                    ? 'bg-emerald-500/20 border border-emerald-500/35 text-emerald-200'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/80'
                }`}
              >
                Clinic
              </a>
              <a
                href={routeHref('opengym')}
                onClick={onNavClick('opengym')}
                className={`rounded-lg px-2.5 sm:px-3 py-1 text-xs font-semibold whitespace-nowrap transition ${
                  isOpenGymSection
                    ? 'bg-emerald-500/20 border border-emerald-500/35 text-emerald-200'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/80'
                }`}
              >
                Open Gym
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Admin link for the respective section */}
            {authChecked && !isAnyAdminRoute && (
              isOpenGymSection ? (
                openGymAdminSession && (
                  <a
                    href={routeHref('opengym-admin')}
                    onClick={onNavClick('opengym-admin')}
                    title="Open Gym Admin"
                    aria-label="Open Gym Admin"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 p-2 sm:px-3 sm:py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 transition"
                  >
                    <ShieldCheck className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    <span className="hidden sm:inline">Admin</span>
                  </a>
                )
              ) : (
                clinicAdminSession && (
                  <a
                    href={routeHref('clinic-admin')}
                    onClick={onNavClick('clinic-admin')}
                    title={isClinicHostOnly ? 'Manage Hosted Clinic' : 'Clinic Admin'}
                    aria-label={isClinicHostOnly ? 'Manage Hosted Clinic' : 'Clinic Admin'}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 p-2 sm:px-3 sm:py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 transition"
                  >
                    <ShieldCheck className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    <span className="hidden sm:inline">
                      {isClinicHostOnly ? 'Host' : 'Admin'}
                    </span>
                  </a>
                )
              )
            )}

            {/* My Profile / Log In */}
            {authChecked &&
              (playerSession ? (
                route !== 'profile' && (
                  <a
                    href={routeHref('profile', isOpenGymSection ? '?from=opengym' : '')}
                    onClick={onNavClick('profile', isOpenGymSection ? '?from=opengym' : '')}
                    title={needsFullName ? 'Please set your full name in your profile' : 'My Profile'}
                    aria-label={needsFullName ? 'My Profile (action needed)' : 'My Profile'}
                    className={`relative inline-flex items-center gap-1.5 rounded-lg p-2 sm:px-3 sm:py-1.5 text-xs font-semibold transition ${
                      needsFullName
                        ? 'border border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                        : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    }`}
                  >
                    <User className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    <span className="hidden sm:inline">My Profile</span>
                    {needsFullName && (
                      <span
                        className="absolute -top-0.5 -right-0.5 sm:static sm:ml-0.5 flex h-2 w-2"
                        aria-label="Action needed: set your full name"
                      >
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-400" />
                      </span>
                    )}
                  </a>
                )
              ) : (
                !isAnyAdminRoute &&
                route !== 'login' && (
                  <a
                    href={routeHref('login')}
                    onClick={onNavClick('login')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 whitespace-nowrap transition"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    Log In
                  </a>
                )
              ))}

            {isSignedIn && (
              <button
                type="button"
                onClick={handleSignOut}
                title="Sign Out"
                aria-label="Sign Out"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 p-2 sm:px-3 sm:py-1.5 text-xs font-medium text-slate-300 hover:text-rose-300 hover:border-rose-500/40 transition"
              >
                <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm">
          <div
            className={`rounded-xl border px-4 py-3 text-sm shadow-2xl flex items-center gap-2.5 ${
              toast.type === 'error'
                ? 'border-rose-500/40 bg-rose-950/95 text-rose-100'
                : 'border-emerald-500/40 bg-emerald-950/95 text-emerald-100'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Main Route Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-8">
        {needsFullName && !isAnyAdminRoute && route !== 'profile' && route !== 'login' && (
          <div className="max-w-2xl mx-auto mb-6 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-100">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                {!playerProfileName
                  ? 'Please set your full name (first and last name) on your profile so coaches and groupmates can identify you.'
                  : `Your profile name (“${playerProfileName}”) looks incomplete. Please update it to your full first and last name.`}
              </span>
            </div>
            <a
              href={routeHref('profile')}
              onClick={onNavClick('profile')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-300 transition shrink-0"
            >
              <User className="w-3.5 h-3.5" />
              Set Full Name
            </a>
          </div>
        )}

        <Suspense fallback={<LoadingSpinner />}>
          {route === 'clinic' ? (
            <ClinicSignup
              store={clinicStore}
              playerSession={playerSession}
              onNavigate={navigate}
            />
          ) : route === 'opengym' ? (
            <OpenGymSignup
              store={openGymStore}
              clinicStore={clinicStore}
              playerSession={playerSession}
              onNavigate={navigate}
            />
          ) : route === 'login' ? (
            !authChecked ? (
              <LoadingSpinner label="Checking session..." />
            ) : playerSession ? (
              <div className="max-w-md mx-auto py-12 text-center space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
                <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
                <h1 className="text-lg font-bold text-white">You&apos;re already logged in</h1>
                <div className="flex items-center justify-center gap-3">
                  <a
                    href={routeHref('clinic')}
                    onClick={onNavClick('clinic')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 transition"
                  >
                    Go to Sign-Up Form
                  </a>
                  <a
                    href={routeHref('profile')}
                    onClick={onNavClick('profile')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-5 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-700 transition"
                  >
                    My Profile
                  </a>
                </div>
              </div>
            ) : (
              <PlayerLogin
                store={clinicStore}
                onSuccess={async (sess) => {
                  setPlayerSession(sess);
                  // Also refresh admin status in case this phone is linked to an admin
                  Promise.all([
                    clinicStore.getAdminSession().catch(() => null),
                    openGymStore.getAdminSession().catch(() => null),
                  ]).then(([cAdm, ogAdm]) => {
                    if (cAdm) setClinicAdminSession(cAdm);
                    if (ogAdm) setOpenGymAdminSession(ogAdm);
                  });
                  const nextParam = new URLSearchParams(window.location.search).get('next');
                  if (nextParam && nextParam.includes('opengym')) {
                    navigate('opengym');
                  } else if (nextParam && nextParam.includes('profile')) {
                    navigate('profile');
                  } else {
                    navigate('clinic');
                  }
                }}
              />
            )
          ) : route === 'profile' ? (
            !authChecked ? (
              <LoadingSpinner label="Checking session..." />
            ) : !playerSession ? (
              <PlayerLogin
                store={clinicStore}
                onSuccess={(sess) => {
                  setPlayerSession(sess);
                  showToast('Signed in!');
                }}
              />
            ) : (
              <PlayerProfile
                store={clinicStore}
                onSignOut={handleSignOut}
                onAccountDeleted={handleAccountDeleted}
                onNameUpdated={(nextName) => setPlayerProfileName(nextName)}
                onNavigate={navigate}
                routeHref={routeHref}
              />
            )
          ) : route === 'requirements' ? (
            <IntermediateRequirements
              playerSession={playerSession}
              onNavigate={navigate}
              routeHref={routeHref}
            />
          ) : isClinicAdminRoute ? (
            !authChecked ? (
              <LoadingSpinner label="Checking admin session..." />
            ) : !clinicAdminSession ? (
              <AdminLogin
                store={clinicStore}
                title="Clinic Admin Sign In"
                onSuccess={(sess) => {
                  setClinicAdminSession(sess);
                  showToast('Signed in to Clinic Admin Dashboard.');
                }}
              />
            ) : (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setClinicAdminTab('sessions')}
                      className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                        clinicAdminTab === 'sessions'
                          ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                          : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <Calendar className="w-4 h-4" />
                      {isClinicHostOnly ? 'Hosted Clinic' : 'Clinic Weeks & Lottery'}
                    </button>

                    {!isClinicHostOnly && (
                      <>
                        <button
                          type="button"
                          onClick={() => setClinicAdminTab('players')}
                          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                            clinicAdminTab === 'players'
                              ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <Users className="w-4 h-4" />
                          Manage Players
                        </button>

                        <button
                          type="button"
                          onClick={() => setClinicAdminTab('promotions')}
                          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                            clinicAdminTab === 'promotions'
                              ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <ArrowUpCircle className="w-4 h-4" />
                          Feedback
                          {(() => {
                            const pendingCount = (clinicDashboard?.promotionRequests || []).filter(
                              (r) => r.status === 'pending'
                            ).length;
                            return pendingCount > 0 ? (
                              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-950 leading-none">
                                {pendingCount}
                              </span>
                            ) : null;
                          })()}
                        </button>

                        <button
                          type="button"
                          onClick={() => setClinicAdminTab('activity')}
                          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                            clinicAdminTab === 'activity'
                              ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <Activity className="w-4 h-4" />
                          Activity Log
                        </button>

                        <button
                          type="button"
                          onClick={() => setClinicAdminTab('audit')}
                          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                            clinicAdminTab === 'audit'
                              ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <FileText className="w-4 h-4" />
                          Audit Log
                        </button>

                        <button
                          type="button"
                          onClick={() => setClinicAdminTab('admins')}
                          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                            clinicAdminTab === 'admins'
                              ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <ShieldCheck className="w-4 h-4" />
                          Admins
                        </button>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => refreshClinicDashboard(selectedClinicSessionId)}
                    className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800 transition"
                    title="Refresh dashboard"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${loadingClinicDash ? 'animate-spin' : ''}`}
                    />
                  </button>
                </div>

                {!clinicDashboard ? (
                  <LoadingSpinner label="Loading clinic dashboard..." />
                ) : clinicAdminTab === 'sessions' || isClinicHostOnly ? (
                  <ClinicAdminSessionsTab
                    store={clinicStore}
                    data={clinicDashboard}
                    selectedSessionId={selectedClinicSessionId}
                    onSelectSession={setSelectedClinicSessionId}
                    onRefresh={refreshClinicDashboard}
                    onToast={showToast}
                    isHostOnly={isClinicHostOnly}
                    currentAdminPhone={clinicAdminSession?.admin?.player_phone || playerSession?.phone || null}
                  />
                ) : clinicAdminTab === 'players' ? (
                  <ClinicAdminPlayersTab
                    store={clinicStore}
                    players={clinicDashboard.players}
                    onRefresh={() => refreshClinicDashboard(selectedClinicSessionId)}
                    onToast={showToast}
                  />
                ) : clinicAdminTab === 'promotions' ? (
                  <ClinicAdminPromotionsTab
                    store={clinicStore}
                    requests={clinicDashboard.promotionRequests || []}
                    onRefresh={() => refreshClinicDashboard(selectedClinicSessionId)}
                    onToast={showToast}
                  />
                ) : clinicAdminTab === 'activity' ? (
                  <AdminActivityLogTab
                    store={clinicStore}
                    pageScope="clinic"
                    onToast={showToast}
                  />
                ) : clinicAdminTab === 'audit' ? (
                  <AdminAuditLogTab
                    store={clinicStore}
                    pageScope="clinic"
                    onToast={showToast}
                  />
                ) : (
                  <AdminManagersPanel
                    store={clinicStore}
                    scope="clinic"
                    players={clinicDashboard.players}
                    onToast={showToast}
                  />
                )}
              </div>
            )
          ) : !authChecked ? (
            <LoadingSpinner label="Checking admin session..." />
          ) : !openGymAdminSession ? (
            <AdminLogin
              store={openGymStore}
              title="Open Gym Admin Sign In"
              onSuccess={(sess) => {
                setOpenGymAdminSession(sess);
                showToast('Signed in to Open Gym Admin Dashboard.');
              }}
            />
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOpenGymAdminTab('lottery')}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                      openGymAdminTab === 'lottery'
                        ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                        : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Shuffle className="w-4 h-4" />
                    Lottery &amp; Sign-Ups
                  </button>

                  <button
                    type="button"
                    onClick={() => setOpenGymAdminTab('teams')}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                      openGymAdminTab === 'teams'
                        ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                        : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Scale className="w-4 h-4" />
                    Teams, Autobalance &amp; Scores
                  </button>

                  <button
                    type="button"
                    onClick={() => setOpenGymAdminTab('players')}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                      openGymAdminTab === 'players'
                        ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                        : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Users className="w-4 h-4" />
                    Players, Blacklist &amp; Notes
                  </button>

                  <button
                    type="button"
                    onClick={() => setOpenGymAdminTab('activity')}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                      openGymAdminTab === 'activity'
                        ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                        : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Activity className="w-4 h-4" />
                    Activity Log
                  </button>

                  <button
                    type="button"
                    onClick={() => setOpenGymAdminTab('audit')}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                      openGymAdminTab === 'audit'
                        ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                        : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <FileText className="w-4 h-4" />
                    Audit Log
                  </button>

                  <button
                    type="button"
                    onClick={() => setOpenGymAdminTab('admins')}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                      openGymAdminTab === 'admins'
                        ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                        : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    Admins
                  </button>
                </div>

                <button
                  type="button"
                  onClick={refreshOpenGymDashboard}
                  className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800 transition"
                  title="Refresh dashboard"
                >
                  <RefreshCw
                    className={`w-4 h-4 ${loadingOpenGymDash ? 'animate-spin' : ''}`}
                  />
                </button>
              </div>

              {!openGymDashboard ? (
                <LoadingSpinner label="Loading open gym dashboard..." />
              ) : openGymAdminTab === 'lottery' ? (
                <OpenGymAdminLotteryTab
                  store={openGymStore}
                  data={openGymDashboard}
                  onRefresh={refreshOpenGymDashboard}
                  onToast={showToast}
                />
              ) : openGymAdminTab === 'players' ? (
                <OpenGymAdminPlayersTab
                  store={openGymStore}
                  players={openGymDashboard.players}
                  onRefresh={refreshOpenGymDashboard}
                  onToast={showToast}
                />
              ) : openGymAdminTab === 'teams' ? (
                <OpenGymAdminTeamsTab
                  store={openGymStore}
                  data={openGymDashboard}
                  onRefresh={refreshOpenGymDashboard}
                  onToast={showToast}
                />
              ) : openGymAdminTab === 'activity' ? (
                <AdminActivityLogTab
                  store={openGymStore}
                  pageScope="opengym"
                  onToast={showToast}
                />
              ) : openGymAdminTab === 'audit' ? (
                <AdminAuditLogTab
                  store={openGymStore}
                  pageScope="opengym"
                  onToast={showToast}
                />
              ) : (
                <AdminManagersPanel
                  store={openGymStore}
                  scope="opengym"
                  players={openGymDashboard.players}
                  onToast={showToast}
                />
              )}
            </div>
          )}
        </Suspense>
      </main>
    </div>
  );
}
