import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense, lazy } from 'react';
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
  Bell,
  WifiOff,
  Trophy,
  Megaphone,
  Wrench,
} from 'lucide-react';
import { createStore as createClinicStore } from './lib/clinicStore';
import { createStore as createOpenGymStore } from './lib/opengymStore';
import { isNameIncomplete, isClinicSessionRunning } from './lib/clinicAlgorithms';
import { unsubscribeBrowserFromPush } from './lib/pushNotifications';
import ClinicSignup from './components/clinic/ClinicSignup';
import AdminLogin from './components/AdminLogin';
import PlayerLogin from './components/PlayerLogin';
import PlayerOnboarding from './components/PlayerOnboarding';
import PlayerProfile from './components/PlayerProfile';
import CcucLogo from './components/CcucLogo';
import AdminTabBar from './components/AdminTabBar';
import ConfirmDialogHost from './components/ConfirmDialogHost';

const ClinicAdminSessionsTab = lazy(() =>
  import('./components/clinic/ClinicAdminSessionsTab')
);
const ClinicAdminPlayersTab = lazy(() =>
  import('./components/clinic/ClinicAdminPlayersTab')
);
const ClinicAdminPromotionsTab = lazy(() =>
  import('./components/clinic/ClinicAdminPromotionsTab')
);
const ClinicAdminHistoryTab = lazy(() =>
  import('./components/clinic/ClinicAdminHistoryTab')
);
const ClinicAdminScrimPlannerTab = lazy(() =>
  import('./components/clinic/ClinicAdminScrimPlannerTab')
);
const ClinicAdminScoreboardTab = lazy(() =>
  import('./components/clinic/ClinicAdminScoreboardTab')
);
const AdminAuditLogTab = lazy(() =>
  import('./components/AdminAuditLogTab')
);
const IntermediateRequirements = lazy(() =>
  import('./components/clinic/IntermediateRequirements')
);
const RotationSimulator = lazy(() =>
  import('./components/clinic/RotationSimulator')
);
const ScrimmageModifierWheel = lazy(() =>
  import('./components/clinic/ScrimmageModifierWheel')
);
const ClinicFeedback = lazy(() =>
  import('./components/clinic/ClinicFeedback')
);
const OpenGymSignup = lazy(() => import('./components/opengym/OpenGymSignup'));
const OpenGymAdminLotteryTab = lazy(() =>
  import('./components/opengym/OpenGymAdminLotteryTab')
);
const OpenGymAdminPlayersTab = lazy(() =>
  import('./components/opengym/OpenGymAdminPlayersTab')
);
const OpenGymAdminMatchHistoryTab = lazy(() =>
  import('./components/opengym/OpenGymAdminMatchHistoryTab')
);
const AdminManagersPanel = lazy(() => import('./components/AdminManagersPanel'));
const AdminActivityLogTab = lazy(() => import('./components/AdminActivityLogTab'));
const AdminPushHistoryTab = lazy(() => import('./components/AdminPushHistoryTab'));
const AdminAnnouncementsTab = lazy(() => import('./components/AdminAnnouncementsTab'));
const FeedPage = lazy(() => import('./components/FeedPage'));
const BingoApp = lazy(() => import('./components/bingo/BingoApp'));

const ROUTE_TITLES = {
  clinic: 'CCUC Clinic Sign-Up',
  'clinic-admin': 'CCUC Clinic Admin',
  opengym: 'CCUC Open Gym Sign-Up',
  'opengym-admin': 'CCUC Open Gym Admin',
  login: 'Player Login · CCUC',
  profile: 'My Profile · CCUC',
  requirements: 'Intermediate Requirements · CCUC Clinic',
  rotations: '5-1 Rotation Simulator · CCUC Clinic',
  scoreboard: 'Scoreboard · CCUC Clinic',
  wheel: 'Scrimmage Modifier Wheel · CCUC Clinic',
  feedback: 'Clinic Feedback · CCUC Clinic',
  feed: 'Feed · CCUC Volleyball',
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
  if (path.endsWith('/rotations') || path.endsWith('/rotations/index.html')) {
    return 'rotations';
  }
  if (path.endsWith('/scoreboard') || path.endsWith('/scoreboard/index.html')) {
    return 'scoreboard';
  }
  if (path.endsWith('/wheel') || path.endsWith('/wheel/index.html')) {
    return 'wheel';
  }
  if (path.endsWith('/feedback') || path.endsWith('/feedback/index.html')) {
    return 'feedback';
  }
  if (path.endsWith('/feed') || path.endsWith('/feed/index.html')) {
    return 'feed';
  }
  return 'clinic';
}

function getBasePath(initialPath) {
  const cleaned = String(initialPath || '/')
    .replace(/\/index\.html$/, '')
    .replace(/\/+$/, '');
  const stripped = cleaned.replace(
    /\/(opengym\/admin|opengym|bingo|admin|login|profile|requirements|rotations|scoreboard|wheel|feedback|feed)$/,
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
  if (target === 'rotations') return `${basePath}rotations/`;
  if (target === 'scoreboard') return `${basePath}scoreboard/`;
  if (target === 'wheel') return `${basePath}wheel/`;
  if (target === 'feedback') return `${basePath}feedback/`;
  if (target === 'feed') return `${basePath}feed/`;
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
  const clinicStore = useMemo(() => createClinicStore(), []);
  const [activeClinicSession, setActiveClinicSession] = useState(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    clinicStore
      .getPublicState()
      .then((res) => {
        if (active) setActiveClinicSession(res?.session || null);
      })
      .catch(() => {
        if (active) setActiveClinicSession(null);
      });
    const interval = setInterval(() => setNowTick(Date.now()), 60000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [clinicStore, route]);

  const isClinicRunning = useMemo(
    () => isClinicSessionRunning(activeClinicSession, new Date(nowTick)),
    [activeClinicSession, nowTick]
  );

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

  const routeHref = useCallback(
    (target, search = '') => `${getRoutePath(basePath, target)}${search || ''}`,
    [basePath]
  );

  // Bingo has its own standalone breadcrumb header
  if (route === 'bingo') {
    return (
      <>
        <Suspense fallback={<LoadingSpinner label="Loading Clinic Bingo..." />}>
          <BingoApp
            isClinicRunning={isClinicRunning}
            clinicSession={activeClinicSession}
            onNavigate={navigate}
            routeHref={routeHref}
          />
        </Suspense>
        <ConfirmDialogHost />
      </>
    );
  }

  return (
    <UnifiedApp
      route={route}
      basePath={basePath}
      navigate={navigate}
      clinicStore={clinicStore}
      activeClinicSession={activeClinicSession}
      isClinicRunning={isClinicRunning}
    />
  );
}

function UnifiedApp({
  route,
  basePath,
  navigate,
  clinicStore,
  activeClinicSession,
  isClinicRunning,
}) {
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

  const isOpenGymRoute = route === 'opengym' || route === 'opengym-admin';
  const isClinicRoute =
    route === 'clinic' ||
    route === 'clinic-admin' ||
    route === 'requirements' ||
    route === 'rotations' ||
    route === 'scoreboard' ||
    route === 'wheel' ||
    route === 'feedback';
  const isClinicAdminRoute = route === 'clinic-admin';
  const isOpenGymAdminRoute = route === 'opengym-admin';
  const isAnyAdminRoute = isClinicAdminRoute || isOpenGymAdminRoute;

  // Shared auth state (cookie-backed across all routes)
  const [playerSession, setPlayerSession] = useState(null);
  const [playerProfileName, setPlayerProfileName] = useState(null); // null = not yet loaded
  const [hasUnseenPromotion, setHasUnseenPromotion] = useState(false);
  const [feedUnreadCount, setFeedUnreadCount] = useState(0);
  const [onboardingPlayer, setOnboardingPlayer] = useState(null); // non-null when first-time onboarding is needed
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
  const [selectedOpenGymSessionId, setSelectedOpenGymSessionId] = useState(null);
  const [openGymDashboard, setOpenGymDashboard] = useState(null);
  const [loadingOpenGymDash, setLoadingOpenGymDash] = useState(false);

  useEffect(() => {
    let active = true;
    if (!playerSession) {
      setFeedUnreadCount(0);
      return;
    }
    clinicStore
      .getMyFeedUnreadCount()
      .then((count) => {
        if (active) setFeedUnreadCount(Number(count || 0));
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, [clinicStore, playerSession, route]);

  const [toast, setToast] = useState(null);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [headerHidden, setHeaderHidden] = useState(false);
  const lastScrollYRef = useRef(0);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Hide mobile header on downward scroll, reveal on upward scroll
  useEffect(() => {
    setHeaderHidden(false);
    lastScrollYRef.current = window.scrollY || 0;
  }, [route]);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY || 0;
      const lastY = lastScrollYRef.current;

      if (y <= 16) {
        setHeaderHidden(false);
        lastScrollYRef.current = y;
        return;
      }

      // Ignore iOS bottom bounce overscroll
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (maxScroll > 0 && y >= maxScroll - 8) {
        lastScrollYRef.current = y;
        return;
      }

      const delta = y - lastY;
      if (Math.abs(delta) < 8) return;

      if (delta > 0 && y > 64) {
        setHeaderHidden(true);
      } else if (delta < 0) {
        setHeaderHidden(false);
      }
      lastScrollYRef.current = y;
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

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

  // Fetch player's saved name, promotion status, and first-time onboarding status whenever signed in
  useEffect(() => {
    let active = true;
    if (!playerSession) {
      setPlayerProfileName(null);
      setHasUnseenPromotion(false);
      setOnboardingPlayer(null);
      return;
    }
    clinicStore
      .getMyPlayerProfile()
      .then((res) => {
        if (!active) return;
        if (res?.ok) {
          setPlayerProfileName(res.player?.name || '');
          setHasUnseenPromotion(Boolean(res.player?.has_unseen_promotion));
          if (!res.player?.onboarding_completed_at) {
            setOnboardingPlayer(res.player || {});
          } else {
            setOnboardingPlayer(null);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [clinicStore, playerSession]);

  const showFirstTimeOnboarding = Boolean(playerSession) && Boolean(onboardingPlayer) && !isAnyAdminRoute;

  const needsFullName =
    Boolean(playerSession) &&
    !showFirstTimeOnboarding &&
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
    const HOST_ALLOWED_CLINIC_TABS = ['sessions', 'scrim-planner'];
    if (isClinicHostOnly && !HOST_ALLOWED_CLINIC_TABS.includes(clinicAdminTab)) {
      setClinicAdminTab('sessions');
    }
  }, [isClinicHostOnly, clinicAdminTab]);

  useEffect(() => {
    if (isClinicAdminRoute && clinicAdminSession) {
      refreshClinicDashboard(selectedClinicSessionId);
    }
  }, [isClinicAdminRoute, clinicAdminSession]); // eslint-disable-line react-hooks/exhaustive-deps

  // Open Gym admin dashboard loader
  const refreshOpenGymDashboard = useCallback(
    async (overrideSessionId = selectedOpenGymSessionId) => {
      if (!openGymAdminSession) return;
      setLoadingOpenGymDash(true);
      try {
        const data = await openGymStore.loadAdminDashboard(overrideSessionId);
        setOpenGymDashboard(data);
        if (
          data.activeSession &&
          (!overrideSessionId || overrideSessionId !== data.activeSession.id)
        ) {
          setSelectedOpenGymSessionId(data.activeSession.id);
        }
      } catch (err) {
        showToast(err.message || 'Failed to load open gym admin data.', 'error');
      } finally {
        setLoadingOpenGymDash(false);
      }
    },
    [openGymStore, openGymAdminSession, selectedOpenGymSessionId, showToast]
  );

  useEffect(() => {
    if (isOpenGymAdminRoute && openGymAdminSession) {
      refreshOpenGymDashboard(selectedOpenGymSessionId);
    }
  }, [isOpenGymAdminRoute, openGymAdminSession]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAccountDeleted = async () => {
    await unsubscribeBrowserFromPush().catch(() => {});
    await clinicStore.signOutPlayer().catch(() => {});
    setPlayerSession(null);
    setPlayerProfileName(null);
    setHasUnseenPromotion(false);
    setClinicAdminSession(null);
    setOpenGymAdminSession(null);
    setClinicDashboard(null);
    setOpenGymDashboard(null);
    showToast('Your profile has been permanently deleted.');
    navigate('clinic');
  };
  const handleSignOut = async () => {
    const endpoint = await unsubscribeBrowserFromPush().catch(() => null);
    if (endpoint && playerSession) {
      await clinicStore.deleteMyPushSubscription(endpoint).catch(() => {});
    }
    await clinicStore.signOutPlayer();
    setPlayerSession(null);
    setPlayerProfileName(null);
    setHasUnseenPromotion(false);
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
  const adminTargetRoute = isOpenGymRoute
    ? openGymAdminSession
      ? 'opengym-admin'
      : null
    : isClinicRoute
      ? clinicAdminSession
        ? 'clinic-admin'
        : openGymAdminSession
          ? 'opengym-admin'
          : null
      : clinicAdminSession
        ? 'clinic-admin'
        : openGymAdminSession
          ? 'opengym-admin'
          : null;
  const hasAdminForCurrentSection = Boolean(authChecked && adminTargetRoute);

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100 flex flex-col pb-safe">
      {/* Keep iOS PWA status bar area covered when mobile header slides away */}
      <div
        aria-hidden="true"
        className="sm:hidden fixed top-0 inset-x-0 z-40 pt-safe bg-slate-950/90 backdrop-blur pointer-events-none"
      />

      {/* Unified Top Navigation Bar */}
      <header
        className={`sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur pt-safe px-safe transition-transform duration-200 ease-out will-change-transform ${
          headerHidden ? '-translate-y-full sm:translate-y-0' : 'translate-y-0'
        }`}
      >
        <div className="max-w-6xl mx-auto px-3 sm:px-4 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-6 min-w-0">
            <a
              href={routeHref(isOpenGymRoute ? 'opengym' : 'clinic')}
              onClick={onNavClick(isOpenGymRoute ? 'opengym' : 'clinic')}
              className="flex items-center gap-3 hover:opacity-90 active:scale-[0.98] transition shrink-0"
            >
              <CcucLogo className="w-8 h-8 sm:w-10 sm:h-10 shrink-0 shadow-md rounded-full" />
              <div className="font-bold text-sm sm:text-base text-white leading-tight truncate">
                {isOpenGymRoute ? 'CCUC Open Gym' : isClinicRoute ? 'CCUC Clinic' : 'CCUC Volleyball'}
              </div>
            </a>

            <nav className="hidden sm:flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900/90 p-1 shrink-0">
              <a
                href={routeHref('clinic')}
                onClick={onNavClick('clinic')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                  isClinicRoute
                    ? 'bg-emerald-500/20 border border-emerald-500/35 text-emerald-200'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/80'
                }`}
              >
                Clinic
              </a>
              <a
                href={routeHref('opengym')}
                onClick={onNavClick('opengym')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                  isOpenGymRoute
                    ? 'bg-emerald-500/20 border border-emerald-500/35 text-emerald-200'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/80'
                }`}
              >
                Open Gym
              </a>
              <a
                href={routeHref('feed')}
                onClick={onNavClick('feed')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                  route === 'feed'
                    ? 'bg-cyan-500/20 border border-cyan-500/35 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/80'
                }`}
              >
                <Bell className="w-3.5 h-3.5" />
                <span>Feed</span>
                {feedUnreadCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white tabular-nums">
                    {feedUnreadCount > 99 ? '99+' : feedUnreadCount}
                  </span>
                )}
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Admin link for the respective section */}
            {hasAdminForCurrentSection && !isAnyAdminRoute && (
              <a
                href={routeHref(adminTargetRoute)}
                onClick={onNavClick(adminTargetRoute)}
                title={
                  adminTargetRoute === 'opengym-admin'
                    ? 'Open Gym Admin'
                    : isClinicHostOnly
                      ? 'Manage Hosted Clinic'
                      : 'Clinic Admin'
                }
                aria-label={
                  adminTargetRoute === 'opengym-admin'
                    ? 'Open Gym Admin'
                    : isClinicHostOnly
                      ? 'Manage Hosted Clinic'
                      : 'Clinic Admin'
                }
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 transition"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {adminTargetRoute === 'clinic-admin' && isClinicHostOnly ? 'Host' : 'Admin'}
                </span>
              </a>
            )}

            {/* My Profile / Log In */}
            {authChecked &&
              (playerSession ? (
                route !== 'profile' && (
                  <a
                    href={routeHref('profile')}
                    onClick={onNavClick('profile')}
                    title={
                      hasUnseenPromotion
                        ? "You've been promoted to Intermediate! Visit your profile"
                        : needsFullName
                          ? 'Please set your full name in your profile'
                          : 'My Profile'
                    }
                    aria-label={
                      hasUnseenPromotion
                        ? 'My Profile (promoted to Intermediate)'
                        : needsFullName
                          ? 'My Profile (action needed)'
                          : 'My Profile'
                    }
                    className={`hidden sm:inline-flex relative items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      hasUnseenPromotion
                        ? 'border border-violet-400/60 bg-violet-500/20 text-violet-100 hover:bg-violet-500/30'
                        : needsFullName
                          ? 'border border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                          : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    }`}
                  >
                    <User className="w-3.5 h-3.5" />
                    <span>My Profile</span>
                    {(hasUnseenPromotion || needsFullName) && (
                      <span
                        className="ml-0.5 flex h-2 w-2"
                        aria-label={
                          hasUnseenPromotion
                            ? 'New promotion notice on your profile'
                            : 'Action needed: set your full name'
                        }
                      >
                        <span
                          className={`animate-ping absolute inline-flex h-2 w-2 rounded-full opacity-75 ${
                            hasUnseenPromotion ? 'bg-violet-400' : 'bg-amber-400'
                          }`}
                        />
                        <span
                          className={`relative inline-flex rounded-full h-2 w-2 ${
                            hasUnseenPromotion ? 'bg-violet-400' : 'bg-amber-400'
                          }`}
                        />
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
                    className="hidden sm:inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 whitespace-nowrap transition"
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
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 p-2 sm:px-3 sm:py-1.5 text-xs font-medium text-slate-300 hover:text-rose-300 hover:border-rose-500/40 active:scale-[0.98] transition"
              >
                <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Offline Banner */}
      {!isOnline && (
        <div className="border-b border-amber-500/40 bg-amber-950/90 px-4 py-2 text-xs text-amber-100 flex items-center justify-center gap-2 text-center">
          <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>You&apos;re offline — reconnect to Wi-Fi or cellular to submit sign-ups or updates.</span>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-20 left-4 right-4 sm:left-auto sm:bottom-5 sm:right-5 z-50 sm:max-w-sm pointer-events-none pb-safe">
          <div
            className={`pointer-events-auto rounded-xl border px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs sm:text-sm shadow-2xl flex items-start gap-2.5 ${
              toast.type === 'error'
                ? 'border-rose-500/40 bg-rose-950/95 text-rose-100'
                : 'border-emerald-500/40 bg-emerald-950/95 text-emerald-100'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            )}
            <span className="min-w-0 flex-1 break-words leading-snug">{toast.message}</span>
          </div>
        </div>
      )}

      {/* Main Route Content */}
      <main
        className={`flex-1 max-w-6xl w-full mx-auto px-4 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] ${
          isAnyAdminRoute ? 'pt-0 pb-24 sm:pb-8' : 'pt-3 pb-24 sm:py-8'
        }`}
      >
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
          {showFirstTimeOnboarding ? (
            <PlayerOnboarding
              store={clinicStore}
              initialPlayer={onboardingPlayer}
              onComplete={(saved) => {
                if (saved?.name) setPlayerProfileName(saved.name);
                setOnboardingPlayer(null);
                showToast('Welcome! Your profile is all set.');
              }}
            />
          ) : route === 'clinic' ? (
            <ClinicSignup
              store={clinicStore}
              playerSession={playerSession}
              isClinicAdmin={Boolean(clinicAdminSession)}
              onNavigate={navigate}
              routeHref={routeHref}
              isClinicRunning={isClinicRunning}
            />
          ) : route === 'rotations' ? (
            <RotationSimulator
              store={clinicStore}
              playerSession={playerSession}
              onNavigate={navigate}
              routeHref={routeHref}
            />
          ) : route === 'scoreboard' ? (
            <ClinicAdminScoreboardTab
              onNavigate={navigate}
              routeHref={routeHref}
            />
          ) : route === 'wheel' ? (
            <ScrimmageModifierWheel
              isClinicRunning={isClinicRunning}
              isAdmin={Boolean(clinicAdminSession)}
              clinicSession={activeClinicSession}
              onNavigate={navigate}
              routeHref={routeHref}
            />
          ) : route === 'feedback' ? (
            <ClinicFeedback
              store={clinicStore}
              playerSession={playerSession}
              onNavigate={navigate}
              routeHref={routeHref}
            />
          ) : route === 'feed' ? (
            <FeedPage
              store={clinicStore}
              playerSession={playerSession}
              onNavigate={navigate}
              routeHref={routeHref}
              onUnreadCountChange={setFeedUnreadCount}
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
                onPromotionAcknowledged={() => setHasUnseenPromotion(false)}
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
                  Promise.all([
                    clinicStore.getPlayerSession().catch(() => null),
                    openGymStore.getAdminSession().catch(() => null),
                  ]).then(([pSess, ogAdm]) => {
                    if (pSess) setPlayerSession(pSess);
                    if (ogAdm) setOpenGymAdminSession(ogAdm);
                  });
                  showToast('Signed in to Clinic Admin Dashboard.');
                }}
              />
            ) : (
              <div className="space-y-3 sm:space-y-6">
                <AdminTabBar
                  activeTab={clinicAdminTab}
                  onSelectTab={setClinicAdminTab}
                  onRefresh={() => refreshClinicDashboard(selectedClinicSessionId)}
                  refreshing={loadingClinicDash}
                  tabs={[
                    {
                      id: 'sessions',
                      label: isClinicHostOnly ? 'Hosted Clinic' : 'Clinic Weeks & Lottery',
                      mobileLabel: isClinicHostOnly ? 'Clinic' : 'Weeks',
                      icon: Calendar,
                    },
                    {
                      id: 'tools-menu',
                      label: 'Tools',
                      icon: Wrench,
                      children: [
                        {
                          id: 'scrim-planner',
                          label: 'Scrim Planner',
                          icon: Shuffle,
                        },
                      ],
                    },
                    ...(!isClinicHostOnly
                      ? [
                          {
                            id: 'promotions',
                            label: 'Feedback',
                            icon: ArrowUpCircle,
                            badge:
                              (clinicDashboard?.promotionRequests || []).filter(
                                (r) => r.status === 'pending'
                              ).length +
                              (clinicDashboard?.feedbackSubmissions || []).filter(
                                (f) => !f.is_reviewed
                              ).length,
                          },
                          {
                            id: 'announcements',
                            label: 'Announcements',
                            mobileLabel: 'Feed',
                            icon: Megaphone,
                          },
                          {
                            id: 'people-menu',
                            label: 'People',
                            icon: Users,
                            children: [
                              {
                                id: 'players',
                                label: 'Manage Players',
                                icon: Users,
                              },
                              {
                                id: 'admins',
                                label: 'Admins',
                                icon: ShieldCheck,
                              },
                            ],
                          },
                          {
                            id: 'logs-menu',
                            label: 'Logs',
                            icon: FileText,
                            children: [
                              {
                                id: 'activity',
                                label: 'Activity Log',
                                icon: Activity,
                              },
                              {
                                id: 'audit',
                                label: 'Audit Log',
                                icon: FileText,
                              },
                              {
                                id: 'push',
                                label: 'Push History',
                                icon: Bell,
                              },
                              {
                                id: 'history',
                                label: 'Clinic History',
                                icon: Calendar,
                              },
                            ],
                          },
                        ]
                      : []),
                  ]}
                />

                {!clinicDashboard ? (
                  <LoadingSpinner label="Loading clinic dashboard..." />
                ) : clinicAdminTab === 'scrim-planner' ? (
                  <ClinicAdminScrimPlannerTab
                    data={clinicDashboard}
                    onToast={showToast}
                  />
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
                    feedbackSubmissions={clinicDashboard.feedbackSubmissions || []}
                    players={clinicDashboard.players || []}
                    onRefresh={() => refreshClinicDashboard(selectedClinicSessionId)}
                    onToast={showToast}
                  />
                ) : clinicAdminTab === 'announcements' ? (
                  <AdminAnnouncementsTab
                    store={clinicStore}
                    scope="clinic"
                    sessions={clinicDashboard.sessions || []}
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
                ) : clinicAdminTab === 'push' ? (
                  <AdminPushHistoryTab
                    store={clinicStore}
                    pageScope="clinic"
                    onToast={showToast}
                  />
                ) : clinicAdminTab === 'history' ? (
                  <ClinicAdminHistoryTab
                    sessions={clinicDashboard.sessions || []}
                    players={clinicDashboard.players || []}
                    allSignups={clinicDashboard.allSignups || []}
                    onOpenSession={(sessionId) => {
                      setSelectedClinicSessionId(sessionId);
                      setClinicAdminTab('sessions');
                    }}
                    onRefresh={() => refreshClinicDashboard(selectedClinicSessionId)}
                    refreshing={loadingClinicDash}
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
                Promise.all([
                  clinicStore.getPlayerSession().catch(() => null),
                  clinicStore.getAdminSession().catch(() => null),
                ]).then(([pSess, cAdm]) => {
                  if (pSess) setPlayerSession(pSess);
                  if (cAdm) setClinicAdminSession(cAdm);
                });
                showToast('Signed in to Open Gym Admin Dashboard.');
              }}
            />
          ) : (
            <div className="space-y-3 sm:space-y-6">
              <AdminTabBar
                activeTab={openGymAdminTab}
                onSelectTab={setOpenGymAdminTab}
                onRefresh={() => refreshOpenGymDashboard(selectedOpenGymSessionId)}
                refreshing={loadingOpenGymDash}
                tabs={[
                  {
                    id: 'lottery',
                    label: 'Lottery, Teams & Scoring',
                    mobileLabel: 'Session',
                    icon: Shuffle,
                  },
                  {
                    id: 'announcements',
                    label: 'Announcements',
                    mobileLabel: 'Feed',
                    icon: Megaphone,
                  },
                  {
                    id: 'people-menu',
                    label: 'People',
                    icon: Users,
                    children: [
                      {
                        id: 'players',
                        label: 'Players, Blacklist & Notes',
                        icon: Users,
                      },
                      {
                        id: 'admins',
                        label: 'Admins',
                        icon: ShieldCheck,
                      },
                    ],
                  },
                  {
                    id: 'logs-menu',
                    label: 'Logs',
                    icon: FileText,
                    children: [
                      {
                        id: 'activity',
                        label: 'Activity Log',
                        icon: Activity,
                      },
                      {
                        id: 'audit',
                        label: 'Audit Log',
                        icon: FileText,
                      },
                      {
                        id: 'push',
                        label: 'Push History',
                        icon: Bell,
                      },
                      {
                        id: 'matches',
                        label: 'Match History',
                        icon: Trophy,
                      },
                    ],
                  },
                ]}
              />

              {!openGymDashboard ? (
                <LoadingSpinner label="Loading open gym dashboard..." />
              ) : openGymAdminTab === 'lottery' ? (
                <OpenGymAdminLotteryTab
                  store={openGymStore}
                  data={openGymDashboard}
                  onSelectSession={setSelectedOpenGymSessionId}
                  onRefresh={refreshOpenGymDashboard}
                  onToast={showToast}
                />
              ) : openGymAdminTab === 'announcements' ? (
                <AdminAnnouncementsTab
                  store={openGymStore}
                  scope="opengym"
                  sessions={openGymDashboard.sessions || []}
                  onToast={showToast}
                />
              ) : openGymAdminTab === 'players' ? (
                <OpenGymAdminPlayersTab
                  store={openGymStore}
                  players={openGymDashboard.players}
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
              ) : openGymAdminTab === 'push' ? (
                <AdminPushHistoryTab
                  store={openGymStore}
                  pageScope="opengym"
                  onToast={showToast}
                />
              ) : openGymAdminTab === 'matches' ? (
                <OpenGymAdminMatchHistoryTab
                  store={openGymStore}
                  sessions={openGymDashboard.sessions}
                  players={openGymDashboard.players}
                  onRefreshDashboard={refreshOpenGymDashboard}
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

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Primary mobile navigation"
        className="sm:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-800/90 bg-slate-950/95 backdrop-blur pb-safe px-safe"
      >
        <div className="flex items-stretch max-w-md mx-auto">
          <a
            href={routeHref('clinic')}
            onClick={onNavClick('clinic')}
            className={`flex-1 flex flex-col items-center justify-center gap-1 min-h-[54px] py-1.5 text-[11px] font-semibold active:scale-[0.96] transition ${
              isClinicRoute && !isAnyAdminRoute
                ? 'text-emerald-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Calendar className="w-5 h-5" />
            <span>Clinic</span>
          </a>

          <a
            href={routeHref('opengym')}
            onClick={onNavClick('opengym')}
            className={`flex-1 flex flex-col items-center justify-center gap-1 min-h-[54px] py-1.5 text-[11px] font-semibold active:scale-[0.96] transition ${
              isOpenGymRoute && !isAnyAdminRoute
                ? 'text-emerald-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="w-5 h-5" />
            <span>Open Gym</span>
          </a>

          <a
            href={routeHref('feed')}
            onClick={onNavClick('feed')}
            className={`flex-1 relative flex flex-col items-center justify-center gap-1 min-h-[54px] py-1.5 text-[11px] font-semibold active:scale-[0.96] transition ${
              route === 'feed'
                ? 'text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="relative">
              <Bell className="w-5 h-5" />
              {feedUnreadCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-[9px] font-bold text-white tabular-nums">
                  {feedUnreadCount > 99 ? '99+' : feedUnreadCount}
                </span>
              )}
            </span>
            <span>Feed</span>
          </a>

          {authChecked &&
            (playerSession ? (
              <a
                href={routeHref('profile')}
                onClick={onNavClick('profile')}
                className={`flex-1 relative flex flex-col items-center justify-center gap-1 min-h-[54px] py-1.5 text-[11px] font-semibold active:scale-[0.96] transition ${
                  route === 'profile'
                    ? 'text-emerald-300'
                    : hasUnseenPromotion
                      ? 'text-violet-300'
                      : needsFullName
                        ? 'text-amber-300'
                        : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="relative">
                  <User className="w-5 h-5" />
                  {(hasUnseenPromotion || needsFullName) && (
                    <span
                      className={`absolute -top-0.5 -right-1 flex h-2 w-2 rounded-full ${
                        hasUnseenPromotion ? 'bg-violet-400' : 'bg-amber-400'
                      }`}
                    />
                  )}
                </span>
                <span>Profile</span>
              </a>
            ) : (
              !isSignedIn && (
                <a
                  href={routeHref('login')}
                  onClick={onNavClick('login')}
                  className={`flex-1 flex flex-col items-center justify-center gap-1 min-h-[54px] py-1.5 text-[11px] font-semibold active:scale-[0.96] transition ${
                    route === 'login'
                      ? 'text-emerald-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <LogIn className="w-5 h-5" />
                  <span>Log In</span>
                </a>
              )
            ))}

          {hasAdminForCurrentSection && (
            <a
              href={routeHref(adminTargetRoute)}
              onClick={onNavClick(adminTargetRoute)}
              className={`flex-1 flex flex-col items-center justify-center gap-1 min-h-[54px] py-1.5 text-[11px] font-semibold active:scale-[0.96] transition ${
                isAnyAdminRoute
                  ? 'text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ShieldCheck className="w-5 h-5" />
              <span>{adminTargetRoute === 'clinic-admin' && isClinicHostOnly ? 'Host' : 'Admin'}</span>
            </a>
          )}
        </div>
      </nav>

      <ConfirmDialogHost />
    </div>
  );
}
