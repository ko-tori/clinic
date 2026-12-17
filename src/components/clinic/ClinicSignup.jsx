import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Calendar,
  Clock,
  RefreshCw,
  MapPin,
  User,
  Ticket,
  Sparkles,
  UserMinus,
  LogIn,
  Eye,
  Shield,
  Compass,
  Grid3X3,
  Disc3,
  MessageSquarePlus,
  Award,
  BookOpen,
  Gamepad2,
  ChevronDown,
  HelpCircle,
} from 'lucide-react';
import {
  formatDateTime,
  formatPhone,
  formatSessionDate,
  isClinicSessionRunning,
  normalizePhone,
  playerLotteryWeight,
} from '../../lib/clinicAlgorithms';
import PlayerSelector from '../PlayerSelector';
import PlayerChip from '../PlayerChip';
import { confirmDialog } from '../../lib/confirmDialog';

export default function PublicSignup({
  store,
  playerSession,
  onNavigate,
  routeHref,
  isClinicRunning: isClinicRunningProp,
}) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  // Logged-in player info
  const [loggedInProfile, setLoggedInProfile] = useState(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  // Optional Intermediate groupmates selected via PlayerSelector (up to 3 -> 4 total)
  const [groupmates, setGroupmates] = useState([]);
  const [intermediatePlayers, setIntermediatePlayers] = useState([]);

  // Optional intake fields + help popovers
  const [heardAbout, setHeardAbout] = useState('');
  const [selfSkill, setSelfSkill] = useState('');
  const [showHeardAboutHelp, setShowHeardAboutHelp] = useState(false);
  const [showSelfSkillHelp, setShowSelfSkillHelp] = useState(false);

  // Withdraw state
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [withdrawPhone, setWithdrawPhone] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawResult, setWithdrawResult] = useState(null);

  // Mobile collapse state for Clinic Extras subsections (collapsed by default on mobile)
  const [resourcesOpenMobile, setResourcesOpenMobile] = useState(false);
  const [minigamesOpenMobile, setMinigamesOpenMobile] = useState(false);

  const loadState = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await store.getPublicState();
      setState(data);
    } catch (err) {
      setError(err.message || 'Failed to load clinic status.');
    } finally {
      setLoading(false);
    }
  }, [store]);

  const loadLoggedInProfile = useCallback(async () => {
    if (!playerSession) {
      setLoggedInProfile(null);
      return;
    }
    setLoadingProfile(true);
    try {
      const res = await store.getMyPlayerProfile();
      if (res?.ok) {
        setLoggedInProfile(res);
        setHeardAbout((prev) => prev || res.player?.heard_about_clinic || '');
        setSelfSkill((prev) => prev || res.player?.self_reported_skill || '');
      }
    } catch {
      // fall back gracefully
    } finally {
      setLoadingProfile(false);
    }
  }, [store, playerSession]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  // Automatically draw & display lottery results if the page is left open across signup_closes_at
  const activeSessionClosesAt = state?.session?.signup_closes_at;
  const activeSessionIsOpen = state?.session?.is_open;
  const activeSessionDrawnAt = state?.session?.lottery_drawn_at;
  useEffect(() => {
    if (!activeSessionIsOpen || activeSessionDrawnAt || !activeSessionClosesAt) return;
    const closesMs = new Date(activeSessionClosesAt).getTime();
    if (Number.isNaN(closesMs)) return;
    const delay = closesMs - Date.now();
    if (delay < 0 || delay > 24 * 60 * 60 * 1000) return;
    const timer = setTimeout(() => {
      loadState();
    }, delay + 500);
    return () => clearTimeout(timer);
  }, [activeSessionIsOpen, activeSessionDrawnAt, activeSessionClosesAt, loadState]);

  useEffect(() => {
    loadLoggedInProfile();
  }, [loadLoggedInProfile]);

  // Load registered Intermediate players when an Intermediate player views a Beginner clinic
  useEffect(() => {
    let active = true;
    const shouldLoad =
      Boolean(playerSession) &&
      state?.session?.level === 'Beginner' &&
      loggedInProfile?.player?.skill_level === 'Intermediate';
    if (!shouldLoad || !store.listIntermediatePlayers) {
      setIntermediatePlayers([]);
      return;
    }
    store
      .listIntermediatePlayers()
      .then((list) => {
        if (active) setIntermediatePlayers(list || []);
      })
      .catch(() => {
        if (active) setIntermediatePlayers([]);
      });
    return () => {
      active = false;
    };
  }, [playerSession, state?.session?.level, loggedInProfile?.player?.skill_level, store]);

  const submitSignup = async (asSpectator = false) => {
    if (!state?.session?.id) return;

    setError('');
    setResult(null);
    setWithdrawResult(null);

    const loggedInPlayer = loggedInProfile?.player;
    const targetName = (loggedInPlayer?.name || name).trim();
    const targetPhone = loggedInPlayer?.phone || playerSession?.phone || phone.trim();
    const cleanPhone = normalizePhone(targetPhone);

    if (targetName.length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (cleanPhone.length < 10) {
      setError('Please enter a valid 10-digit phone number.');
      return;
    }

    const useGroupSubmission =
      !asSpectator &&
      state.session.level === 'Beginner' &&
      loggedInPlayer?.skill_level === 'Intermediate' &&
      groupmates.length > 0;

    setSubmitting(true);
    try {
      const res = useGroupSubmission
        ? await store.submitIntermediateGroupSignup(state.session.id, [
            { name: targetName, phone: targetPhone },
            ...groupmates.map((g) => ({
              name: g.name,
              ...(g.phone ? { phone: g.phone } : {}),
              ...(g.player_token ? { player_token: g.player_token } : {}),
            })),
          ])
        : await store.submitPublicSignup(state.session.id, targetName, targetPhone, asSpectator, {
            heardAbout,
            selfSkill,
          });
      if (!res.ok) {
        setError(res.error || 'Could not complete sign-up.');
      } else {
        setResult(res);
        setName('');
        setPhone('');
        setGroupmates([]);
        await Promise.all([loadState(), loadLoggedInProfile()]);
      }
    } catch (err) {
      setError(err.message || 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await submitSignup(false);
  };

  const handleWithdraw = async (withdrawGroup = false) => {
    if (!state?.session?.id) return;
    if (
      withdrawGroup &&
      !(await confirmDialog({
        title: 'Withdraw Entire Group?',
        message: 'Withdraw your entire group from the Intermediate lottery?',
        confirmLabel: 'Withdraw Group',
        tone: 'danger',
      }))
    ) {
      return;
    }

    setError('');
    setResult(null);
    setWithdrawResult(null);

    const targetPhone = loggedInProfile?.player?.phone || playerSession?.phone || withdrawPhone.trim();
    const cleanPhone = normalizePhone(targetPhone);
    if (cleanPhone.length < 10) {
      setError('Please enter the 10-digit phone number you used to sign up.');
      return;
    }

    setWithdrawing(true);
    try {
      const res = await store.withdrawPublicSignup(
        state.session.id,
        targetPhone,
        withdrawGroup
      );
      if (!res.ok) {
        setError(res.error || 'Could not withdraw sign-up.');
      } else {
        setWithdrawResult(res);
        setWithdrawPhone('');
        setShowWithdraw(false);
        await Promise.all([loadState(), loadLoggedInProfile()]);
      }
    } catch (err) {
      setError(err.message || 'Withdrawal failed.');
    } finally {
      setWithdrawing(false);
    }
  };

  if (loading && !state) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400">
        <RefreshCw className="w-5 h-5 animate-spin mr-2" />
        Loading clinic sign-up...
      </div>
    );
  }

  const session = state?.session;
  const resultsVisible = Boolean(
    session?.lottery_drawn_at && session?.lottery_results_visible
  );
  const confirmedPlayers = state?.confirmed_players || [];
  const selectedIntermediate = resultsVisible
    ? state?.selected_intermediate_players || []
    : [];
  const waitlistedIntermediate = resultsVisible
    ? state?.waitlisted_intermediate_players || []
    : [];
  const spectatorPlayers = state?.spectator_players || [];
  const pendingIntermediateCount = state?.pending_intermediate_count || 0;
  const isSessionHost = Boolean(state?.is_host);

  const isBeginnerSession = session?.level === 'Beginner';
  const loggedInPlayer = loggedInProfile?.player || null;
  const isIntermediateOnBeginner =
    Boolean(playerSession) &&
    isBeginnerSession &&
    loggedInPlayer?.skill_level === 'Intermediate';
  const isBlockedBeginner =
    Boolean(playerSession) &&
    session?.level === 'Intermediate' &&
    Boolean(loggedInPlayer) &&
    loggedInPlayer.skill_level !== 'Intermediate';
  const activeSignupForLoggedIn =
    playerSession && session && !isSessionHost
      ? state?.my_signup ||
        (loggedInProfile?.clinic_history || []).find(
          (h) =>
            h.session_date === session.session_date &&
            h.title === session.title &&
            h.status !== 'withdrawn' &&
            h.status !== 'host' &&
            !h.is_host
        ) ||
        null
      : null;
  const myGroupMembers = state?.my_signup?.group_members || [];
  const isScheduledFuture =
    Boolean(session) &&
    !session.is_open &&
    session.raw_is_open !== false &&
    Boolean(session.signup_opens_at) &&
    new Date(session.signup_opens_at).getTime() > Date.now();

  const clinicRunning =
    typeof isClinicRunningProp === 'boolean'
      ? isClinicRunningProp
      : isClinicSessionRunning(session);

  const handleExtraNav = (target) => (e) => {
    if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(target);
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Separate Clinic Extras Navigation */}
      <nav
        aria-label="Clinic Extras"
        className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3 sm:p-4 shadow-lg space-y-2.5 sm:space-y-3.5"
      >
        <div className="hidden sm:inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          <Sparkles className="w-4 h-4 text-cyan-400" />
          Clinic Extras
        </div>

        {/* Resources Subsection */}
        <div>
          <button
            type="button"
            onClick={() => setResourcesOpenMobile((v) => !v)}
            aria-expanded={resourcesOpenMobile}
            className="w-full flex items-center justify-between gap-2 text-left sm:pointer-events-none cursor-pointer sm:cursor-default py-0.5 sm:py-0"
          >
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300 sm:text-slate-400">
              <BookOpen className="w-3.5 h-3.5 text-cyan-400 sm:text-slate-400" />
              Resources
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform sm:hidden ${
                resourcesOpenMobile ? 'rotate-180' : ''
              }`}
            />
          </button>

          <div
            className={`${
              resourcesOpenMobile ? 'grid' : 'hidden'
            } sm:grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2`}
          >
            <a
              href={routeHref ? routeHref('requirements') : './requirements/'}
              onClick={handleExtraNav('requirements')}
              className="flex items-center gap-2.5 rounded-xl border border-sky-500/25 bg-sky-500/10 px-3.5 py-2.5 text-left hover:bg-sky-500/20 hover:border-sky-400/40 transition"
            >
              <Award className="w-4 h-4 text-sky-300 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">Requirements</div>
                <div className="text-[11px] text-sky-200/80 truncate">Intermediate skills</div>
              </div>
            </a>

            <a
              href={routeHref ? routeHref('rotations') : './rotations/'}
              onClick={handleExtraNav('rotations')}
              className="flex items-center gap-2.5 rounded-xl border border-cyan-500/25 bg-cyan-500/10 px-3.5 py-2.5 text-left hover:bg-cyan-500/20 hover:border-cyan-400/40 transition"
            >
              <Compass className="w-4 h-4 text-cyan-300 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">5-1 Rotation Sim</div>
                <div className="text-[11px] text-cyan-200/80 truncate">Rotations, overlaps &amp; quiz</div>
              </div>
            </a>

            <a
              href={routeHref ? routeHref('feedback') : './feedback/'}
              onClick={handleExtraNav('feedback')}
              className="flex items-center gap-2.5 rounded-xl border border-violet-500/25 bg-violet-500/10 px-3.5 py-2.5 text-left hover:bg-violet-500/20 hover:border-violet-400/40 transition"
            >
              <MessageSquarePlus className="w-4 h-4 text-violet-300 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">Clinic Feedback</div>
                <div className="text-[11px] text-violet-200/80 truncate">Any feedback is appreciated</div>
              </div>
            </a>
          </div>
        </div>

        {/* Minigames Subsection */}
        <div className="pt-2.5 border-t border-slate-800/80">
          <button
            type="button"
            onClick={() => setMinigamesOpenMobile((v) => !v)}
            aria-expanded={minigamesOpenMobile}
            className="w-full flex flex-wrap items-center justify-between gap-2 text-left sm:pointer-events-none cursor-pointer sm:cursor-default py-0.5 sm:py-0"
          >
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300 sm:text-slate-400">
              <Gamepad2 className="w-3.5 h-3.5 text-emerald-400 sm:text-slate-400" />
              Minigames
            </span>
            <span className="inline-flex items-center gap-2">
              {clinicRunning ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {session?.extras_active ? 'Extras Active' : 'Clinic Live'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                  <Lock className="w-3 h-3" />
                  <span className="sm:hidden">Read-Only</span>
                  <span className="hidden sm:inline">Read-Only (Clinic Not Running)</span>
                </span>
              )}
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform sm:hidden ${
                  minigamesOpenMobile ? 'rotate-180' : ''
                }`}
              />
            </span>
          </button>

          <div
            className={`${
              minigamesOpenMobile ? 'grid' : 'hidden'
            } sm:grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2`}
          >
            <a
              href={routeHref ? routeHref('bingo') : './bingo/'}
              onClick={handleExtraNav('bingo')}
              className="flex items-center gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-left hover:bg-emerald-500/20 hover:border-emerald-400/40 transition"
            >
              <Grid3X3 className="w-4 h-4 text-emerald-300 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">Clinic Bingo</div>
                <div className="text-[11px] text-emerald-200/80 truncate">5×5 court actions</div>
              </div>
            </a>

            <a
              href={routeHref ? routeHref('wheel') : './wheel/'}
              onClick={handleExtraNav('wheel')}
              className="flex items-center gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-left hover:bg-amber-500/20 hover:border-amber-400/40 transition"
            >
              <Disc3 className="w-4 h-4 text-amber-300 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">Modifier Wheel</div>
                <div className="text-[11px] text-amber-200/80 truncate">Scrimmage twists</div>
              </div>
            </a>
          </div>
        </div>
      </nav>

      {/* Session Header Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-emerald-400">
                <MapPin className="w-3.5 h-3.5" />
                {session?.location || 'CCUC South'}
              </span>
              {session && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                    isBeginnerSession
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : session.level === 'All Levels'
                        ? 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
                        : 'bg-violet-500/15 border-violet-500/30 text-violet-300'
                  }`}
                >
                  {session.level === 'All Levels' ? 'All Levels' : `${session.level} Week`}
                </span>
              )}
            </div>

            <h1 className="mt-1.5 text-2xl font-bold text-white">
              {session ? session.title : 'No Active Clinic Session'}
            </h1>

            {session && (
              <div className="mt-2 space-y-1.5">
                <div className="flex flex-wrap items-center gap-4 text-sm text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-slate-500" />
                    {formatSessionDate(session.session_date)}
                    {session.event_time ? ` · ${session.event_time}` : ''}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-slate-500" />
                    {isBeginnerSession
                      ? `${confirmedPlayers.length} confirmed · ${
                          resultsVisible
                            ? `${selectedIntermediate.length}/${session.intermediate_slot_cap} intermediate selected`
                            : `${pendingIntermediateCount} intermediate in lottery (${session.intermediate_slot_cap} max)`
                        }`
                      : `${confirmedPlayers.length} signed up`}
                    {spectatorPlayers.length > 0
                      ? ` · ${spectatorPlayers.length} spectator${spectatorPlayers.length === 1 ? '' : 's'}`
                      : ''}
                  </span>
                  {session.host_name && (
                    <span className="inline-flex items-center gap-1.5 text-slate-300">
                      <Shield className="w-3.5 h-3.5 text-violet-400" />
                      Host: {session.host_name}
                    </span>
                  )}
                </div>

                {(session.signup_opens_at || session.signup_closes_at) && (
                  <div className="inline-flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    <span>
                      Sign-up window:{' '}
                      {session.signup_opens_at
                        ? formatDateTime(session.signup_opens_at)
                        : 'Now'}{' '}
                      –{' '}
                      {session.signup_closes_at
                        ? formatDateTime(session.signup_closes_at)
                        : 'Until closed'}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {session ? (
              session.is_open ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-semibold text-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  Sign-Ups Open
                </span>
              ) : isScheduledFuture ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 px-3 py-1 text-xs font-semibold text-cyan-300">
                  <Clock className="w-3.5 h-3.5" />
                  Opens Soon
                </span>
              ) : resultsVisible ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 px-3 py-1 text-xs font-semibold text-cyan-300">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Lottery Drawn
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 px-3 py-1 text-xs font-semibold text-amber-300">
                  <Lock className="w-3.5 h-3.5" />
                  Sign-Ups Closed
                </span>
              )
            ) : null}

            <button
              type="button"
              onClick={loadState}
              className="rounded-lg border border-slate-700 bg-slate-800/80 p-2 text-slate-300 hover:bg-slate-700 transition"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Beginner Clinic Intermediate Lottery Notice */}
        {isBeginnerSession && (
          <div className="mt-4 rounded-xl border border-cyan-500/25 bg-cyan-500/10 px-4 py-3 text-xs text-cyan-200 flex items-start gap-2.5">
            <Ticket className="w-4 h-4 shrink-0 mt-0.5 text-cyan-400" />
            <span>
              <strong>Beginner Clinic Policy:</strong> Beginner players are confirmed
              automatically. Intermediate players who sign up are entered into a
              weighted pity lottery for up to{' '}
              <strong>{session.intermediate_slot_cap} spots</strong>.
            </span>
          </div>
        )}
      </div>

      {/* Submission Result Banner */}
      {result && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          {result.status === 'lottery_pending' ? (
            <div className="flex items-start gap-3 text-cyan-300">
              <Ticket className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  {result.registered?.length > 1
                    ? `Group entered into the Intermediate lottery! (${result.registered.join(', ')})`
                    : result.already_signed_up
                      ? `${result.name}, you're already in the Intermediate lottery!`
                      : `${result.name}, you've been entered into the Intermediate lottery!`}
                </p>
                <p className="text-sm text-cyan-200/80 mt-0.5">
                  Up to {session?.intermediate_slot_cap ?? 6} Intermediate players will be
                  drawn by weighted pity lottery (groups drawn together) once sign-ups close.
                </p>
              </div>
            </div>
          ) : result.status === 'spectator' ? (
            <div className="flex items-start gap-3 text-slate-200">
              <Eye className="w-5 h-5 shrink-0 mt-0.5 text-cyan-400" />
              <div>
                <p className="font-semibold">
                  {result.already_signed_up
                    ? `${result.name}, you're already signed up as a spectator!`
                    : `You're signed up as a spectator, ${result.name}!`}
                </p>
                <p className="text-sm text-slate-400 mt-0.5">
                  You&apos;re on the spectator list for {session?.title} on{' '}
                  {formatSessionDate(session?.session_date)}.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3 text-emerald-300">
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  {result.already_signed_up
                    ? `${result.name}, you're already signed up!`
                    : `You're confirmed, ${result.name}!`}
                </p>
                <p className="text-sm text-emerald-200/80 mt-0.5">
                  You are on the roster for {session?.title} on{' '}
                  {formatSessionDate(session?.session_date)}.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Withdrawal Result Banner */}
      {withdrawResult && (
        <div className="rounded-2xl border border-amber-500/30 bg-slate-900 p-5">
          <div className="flex items-start gap-3 text-amber-300">
            <UserMinus className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                {withdrawResult.is_group
                  ? 'Your group has been withdrawn.'
                  : `${withdrawResult.name}, you have been withdrawn.`}
              </p>
              <p className="text-sm text-amber-200/80 mt-0.5">
                {withdrawResult.is_group && withdrawResult.withdrawn_names?.length > 0
                  ? `Removed from ${session?.title}: ${withdrawResult.withdrawn_names.join(', ')}`
                  : `Your sign-up for ${session?.title} on ${formatSessionDate(session?.session_date)} has been removed.`}
              </p>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Host Card (hosts cannot sign up; they are already counted as attending) */}
      {session && isSessionHost ? (
        <div className="rounded-2xl border border-violet-500/40 bg-violet-500/10 p-6 flex flex-wrap items-center justify-between gap-4 shadow-xl">
          <div className="flex items-start gap-3">
            <Shield className="w-5 h-5 text-violet-300 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-white">
                You&apos;re Hosting This Clinic
              </h2>
              <p className="text-xs text-violet-200/85 mt-0.5">
                As the host, you&apos;re already counted toward attendance and don&apos;t need to sign up. You can edit clinic details and manage sign-ups from the host dashboard.
              </p>
            </div>
          </div>
          <a
            href="./admin/"
            onClick={(e) => {
              if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              onNavigate('clinic-admin');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-500 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-400 transition shrink-0"
          >
            <Shield className="w-4 h-4" />
            Manage Clinic
          </a>
        </div>
      ) : session?.is_open ? (
        playerSession ? (
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4 shadow-xl"
          >
            {loadingProfile && !loggedInPlayer ? (
              <div className="flex items-center justify-center py-4 text-sm text-slate-400">
                <RefreshCw className="w-4 h-4 animate-spin mr-2" />
                Loading your account...
              </div>
            ) : activeSignupForLoggedIn ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-base font-semibold text-white">
                        {activeSignupForLoggedIn.status === 'lottery_pending'
                          ? `You're in the Intermediate lottery, ${loggedInPlayer?.name || 'Player'}!`
                          : activeSignupForLoggedIn.status === 'spectator'
                            ? `You're signed up as a spectator, ${loggedInPlayer?.name || 'Player'}!`
                            : activeSignupForLoggedIn.status === 'helper'
                              ? `You're listed as a clinic helper, ${loggedInPlayer?.name || 'Player'}!`
                              : `You're signed up, ${loggedInPlayer?.name || 'Player'}!`}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {formatPhone(loggedInPlayer?.phone || playerSession.phone)} ·{' '}
                        {loggedInPlayer?.skill_level || 'Beginner'}
                        {isIntermediateOnBeginner && (
                          <>
                            {' · '}
                            <span className="text-cyan-300 font-medium">
                              {loggedInPlayer?.extra_tickets ?? 0} pity (
                              {playerLotteryWeight(loggedInPlayer?.extra_tickets ?? 0)}x weight)
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={withdrawing}
                      onClick={() => handleWithdraw(false)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50 transition"
                    >
                      <UserMinus className="w-4 h-4" />
                      {withdrawing
                        ? 'Withdrawing...'
                        : myGroupMembers.length > 1
                          ? 'Withdraw Myself'
                          : 'Withdraw Sign-Up'}
                    </button>
                    {myGroupMembers.length > 1 && (
                      <button
                        type="button"
                        disabled={withdrawing}
                        onClick={() => handleWithdraw(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/25 px-4 py-2 text-xs font-semibold text-rose-100 hover:bg-rose-500/35 disabled:opacity-50 transition"
                      >
                        <Users className="w-4 h-4" />
                        Withdraw Group ({myGroupMembers.length})
                      </button>
                    )}
                  </div>
                </div>

                {myGroupMembers.length > 1 && (
                  <div className="pt-3 border-t border-slate-800 space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Your Lottery Group
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {myGroupMembers.map((m) => (
                        <PlayerChip
                          key={m.phone}
                          player={m}
                          className={
                            m.is_me
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-100'
                              : ''
                          }
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold text-white">Clinic Sign-Up</h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Signed in as{' '}
                      <strong className="text-slate-200">
                        {loggedInPlayer?.name || formatPhone(playerSession.phone)}
                      </strong>
                      {loggedInPlayer?.name && (
                        <> · {formatPhone(loggedInPlayer.phone || playerSession.phone)}</>
                      )}
                      {loggedInPlayer?.skill_level && <> · {loggedInPlayer.skill_level}</>}
                    </p>
                    {isIntermediateOnBeginner && (
                      <p className="inline-flex items-center gap-1.5 text-xs text-cyan-300 mt-1.5 font-medium">
                        <Ticket className="w-3.5 h-3.5" />
                        Pity: {loggedInPlayer?.extra_tickets ?? 0}{' '}
                        {(loggedInPlayer?.extra_tickets ?? 0) === 1 ? 'ticket' : 'tickets'} (
                        {playerLotteryWeight(loggedInPlayer?.extra_tickets ?? 0)}x lottery weight)
                      </p>
                    )}
                    {isBlockedBeginner && (
                      <p className="text-xs text-amber-300 mt-1">
                        Intermediate Clinic only for players — Beginner players can still sign up as a spectator.
                      </p>
                    )}
                  </div>

                  {(loggedInPlayer?.name || isBlockedBeginner) && (
                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                      {!isBlockedBeginner && (
                        <button
                          type="submit"
                          disabled={submitting}
                          className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 rounded-xl px-6 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-lg ${
                            isIntermediateOnBeginner
                              ? 'bg-cyan-400 hover:bg-cyan-300 disabled:hover:bg-cyan-400 shadow-cyan-500/20'
                              : 'bg-emerald-500 hover:bg-emerald-400 disabled:hover:bg-emerald-500 shadow-emerald-500/20'
                          }`}
                        >
                          {isIntermediateOnBeginner && <Ticket className="w-4 h-4" />}
                          {submitting
                            ? isIntermediateOnBeginner
                              ? 'Entering Lottery...'
                              : 'Signing Up...'
                            : isIntermediateOnBeginner
                              ? groupmates.length > 0
                                ? `Enter Group in Lottery (${groupmates.length + 1})`
                                : 'Enter Intermediate Lottery'
                              : 'Sign Up for Clinic'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => submitSignup(true)}
                        className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40 transition"
                      >
                        <Eye className="w-4 h-4 text-cyan-400" />
                        {submitting ? 'Signing Up...' : 'Sign Up as Spectator'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Optional Intermediate Lottery Groupmate Selector (existing Intermediate players only) */}
                {isIntermediateOnBeginner && (
                  <div className="space-y-2 pt-3 border-t border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-medium text-slate-300">
                        Add Intermediate Groupmates (optional, up to 3)
                      </label>
                      <span className="text-[11px] text-slate-400">
                        {groupmates.length + 1} / 4 in group
                      </span>
                    </div>
                    <PlayerSelector
                      multiple
                      maxSelected={3}
                      players={intermediatePlayers}
                      value={groupmates}
                      onChange={setGroupmates}
                      excludePhones={[loggedInPlayer?.phone || playerSession?.phone].filter(Boolean)}
                      showSkillLevel={false}
                      placeholder="Search Intermediate players by name or phone..."
                      emptyMessage="No matching registered Intermediate players found."
                    />
                    <p className="text-[11px] text-slate-500">
                      Groups are drawn together all-or-nothing, weighted by average pity. Only registered Intermediate players can be added.
                    </p>
                  </div>
                )}

                {/* Optional Intake Questions (How did you hear about clinic & Volleyball skill level) */}
                {!isBlockedBeginner && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-800/80">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <label
                          htmlFor="clinic-heard-about"
                          className="text-xs font-medium text-slate-300"
                        >
                          How did you hear about clinic?{' '}
                          <span className="text-slate-500 font-normal">(optional)</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowHeardAboutHelp((v) => !v)}
                          aria-expanded={showHeardAboutHelp}
                          aria-label="Help for how did you hear about clinic"
                          title="Helps the organizers out. If someone invited you we can try to get you on the same teams."
                          className={`inline-flex items-center justify-center rounded-full p-0.5 transition ${
                            showHeardAboutHelp
                              ? 'text-cyan-300 bg-cyan-500/15'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {showHeardAboutHelp && (
                        <p className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-200/90 leading-relaxed">
                          Helps the organizers out. If someone invited you we can try to get you on
                          the same teams.
                        </p>
                      )}
                      <input
                        id="clinic-heard-about"
                        type="text"
                        maxLength={200}
                        value={heardAbout}
                        onChange={(e) => setHeardAbout(e.target.value)}
                        placeholder="e.g. Friend (name), Instagram, church..."
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <label
                          htmlFor="clinic-self-skill"
                          className="text-xs font-medium text-slate-300"
                        >
                          What is your volleyball skill level?{' '}
                          <span className="text-slate-500 font-normal">(optional)</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowSelfSkillHelp((v) => !v)}
                          aria-expanded={showSelfSkillHelp}
                          aria-label="Help for volleyball skill level"
                          title="e.g. beginner, high school experience, C/B/BB. Helps us balance teams if we don't already know you!"
                          className={`inline-flex items-center justify-center rounded-full p-0.5 transition ${
                            showSelfSkillHelp
                              ? 'text-cyan-300 bg-cyan-500/15'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {showSelfSkillHelp && (
                        <p className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-200/90 leading-relaxed">
                          e.g. beginner, high school experience, C/B/BB. Helps us balance teams if
                          we don&apos;t already know you!
                        </p>
                      )}
                      <input
                        id="clinic-self-skill"
                        type="text"
                        maxLength={200}
                        value={selfSkill}
                        onChange={(e) => setSelfSkill(e.target.value)}
                        placeholder="e.g. Beginner, HS experience, B/BB..."
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {/* First-time SMS user without a saved name yet */}
                {!loggedInPlayer?.name && !isBlockedBeginner && (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                    <div className="flex-1">
                      <label className="block text-xs text-slate-400 mb-1.5">Full Name</label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Jane Doe"
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition shadow-lg shadow-emerald-500/20"
                      >
                        {submitting ? 'Signing Up...' : 'Sign Up for Clinic'}
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => submitSignup(true)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50 transition"
                      >
                        <Eye className="w-4 h-4 text-cyan-400" />
                        Spectator
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </form>
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-8 text-center space-y-4 shadow-xl">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <LogIn className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-white">
                Log In to Sign Up for Clinic
              </h2>
              <p className="text-sm text-slate-400 max-w-md mx-auto">
                Sign in with your phone number (SMS or WhatsApp) to register for this
                Saturday&apos;s clinic or manage your sign-up.
              </p>
            </div>
            <div>
              <a
                href="./login/"
                onClick={(e) => {
                  if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  onNavigate('login');
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 transition shadow-lg shadow-emerald-500/20"
              >
                <LogIn className="w-4 h-4" />
                Log In with Phone
              </a>
            </div>
          </div>
        )
      ) : isScheduledFuture ? (
        <div className="rounded-2xl border border-cyan-500/30 bg-slate-900/80 p-8 text-center space-y-2">
          <Clock className="w-8 h-8 text-cyan-400 mx-auto" />
          <h2 className="text-lg font-semibold text-white">Sign-Ups Open Soon</h2>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Sign-ups for this clinic open{' '}
            <strong className="text-slate-200">
              {formatDateTime(session.signup_opens_at)}
            </strong>
            {session.signup_closes_at && (
              <>
                {' '}
                and close{' '}
                <strong className="text-slate-200">
                  {formatDateTime(session.signup_closes_at)}
                </strong>
              </>
            )}
            .
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-8 text-center space-y-2">
          <Lock className="w-8 h-8 text-amber-400 mx-auto" />
          <h2 className="text-lg font-semibold text-white">
            Sign-Ups Are Currently Closed
          </h2>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            {resultsVisible
              ? 'The Intermediate lottery has been drawn for this clinic. Check the roster below!'
              : 'Sign-ups are closed for this session. Check back once lottery results are posted or when the next week opens.'}
          </p>
        </div>
      )}

      {/* Withdraw from Clinic Option (logged-in players when sign-ups are closed) */}
      {session && playerSession && !isSessionHost && !session.is_open && activeSignupForLoggedIn && (
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-400">
              Can&apos;t make it anymore? Withdraw your sign-up for this clinic.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={withdrawing}
                onClick={() => handleWithdraw(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 transition"
              >
                <UserMinus className="w-3.5 h-3.5" />
                {withdrawing
                  ? 'Withdrawing...'
                  : myGroupMembers.length > 1
                    ? 'Withdraw Myself'
                    : 'Withdraw Sign-Up'}
              </button>
              {myGroupMembers.length > 1 && (
                <button
                  type="button"
                  disabled={withdrawing}
                  onClick={() => handleWithdraw(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/30 disabled:opacity-50 transition"
                >
                  <Users className="w-3.5 h-3.5" />
                  Withdraw Group ({myGroupMembers.length})
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Public Confirmed Roster (names only) */}
      {confirmedPlayers.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            {isBeginnerSession ? 'Confirmed Beginners' : 'Confirmed Roster'} (
            {confirmedPlayers.length})
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {confirmedPlayers.map((p, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-sm"
              >
                <span className="text-slate-100 font-medium">
                  <span className="text-slate-500 mr-2 text-xs">{idx + 1}.</span>
                  {p.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Selected Intermediate Players (Beginner Clinic after lottery draw) */}
      {isBeginnerSession && selectedIntermediate.length > 0 && (
        <div className="rounded-2xl border border-cyan-500/30 bg-slate-900/80 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-cyan-400" />
              Selected Intermediate Players ({selectedIntermediate.length}/
              {session.intermediate_slot_cap})
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {selectedIntermediate.map((p, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between rounded-lg border border-cyan-500/20 bg-cyan-950/20 px-3 py-2 text-sm"
              >
                <span className="text-slate-100 font-medium">
                  <span className="text-cyan-400/70 mr-2 text-xs">{idx + 1}.</span>
                  {p.name}
                </span>
                <span className="rounded-full bg-violet-500/15 border border-violet-500/30 px-2 py-0.5 text-[11px] font-medium text-violet-300">
                  Intermediate
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Waitlisted Intermediate Players */}
      {isBeginnerSession && waitlistedIntermediate.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-3">
          <h2 className="text-sm font-semibold text-slate-300">
            Intermediate Waitlist ({waitlistedIntermediate.length})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {waitlistedIntermediate.map((p, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/50 px-3 py-1.5 text-sm text-slate-300"
              >
                <span>
                  <span className="text-slate-500 mr-2 text-xs">
                    #{p.waitlist_order ?? idx + 1}
                  </span>
                  {p.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Spectators */}
      {spectatorPlayers.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-3">
          <h2 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
            <Eye className="w-4 h-4 text-cyan-400" />
            Spectators ({spectatorPlayers.length})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {spectatorPlayers.map((p, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/50 px-3 py-1.5 text-sm text-slate-300"
              >
                <span>
                  <span className="text-slate-500 mr-2 text-xs">{idx + 1}.</span>
                  {p.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
