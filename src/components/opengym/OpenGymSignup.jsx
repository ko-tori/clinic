import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Calendar,
  Clock,
  RefreshCw,
  ShieldAlert,
  MapPin,
  Phone,
  User,
  UserPlus,
  UserMinus,
  LogIn,
} from 'lucide-react';
import {
  areTeamsVisible,
  formatDateTime,
  formatPhone,
  formatSessionDate,
  getSessionStartTime,
  normalizePhone,
} from '../../lib/opengymAlgorithms';
import PlayerSelector from '../PlayerSelector';
import PlayerChip from '../PlayerChip';
import LateWithdrawalModal from '../LateWithdrawalModal';

export default function PublicSignup({ store, clinicStore, playerSession, onNavigate }) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [primaryName, setPrimaryName] = useState('');
  const [primaryLockedName, setPrimaryLockedName] = useState('');
  const [primaryPhone, setPrimaryPhone] = useState('');
  const [myWarnings, setMyWarnings] = useState(null);
  const [myBlacklistedUntil, setMyBlacklistedUntil] = useState(null);
  const [groupmates, setGroupmates] = useState([]);
  const [registeredPlayers, setRegisteredPlayers] = useState([]);
  const [showNewGuest, setShowNewGuest] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestError, setGuestError] = useState('');
  const [pendingGuestWarning, setPendingGuestWarning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawResult, setWithdrawResult] = useState(null);
  const [lateWithdrawConfirm, setLateWithdrawConfirm] = useState(null); // { withdrawGroup: boolean } | null
  const [now, setNow] = useState(() => new Date());

  const loadState = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await store.getPublicState();
      setState(data);
    } catch (err) {
      setError(err.message || 'Failed to load open gym status.');
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  // Automatically draw & reveal lottery results if the page is left open across signup_closes_at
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

  // Automatically reveal teams if the page is left open across the session start time
  const activeSessionDate = state?.session?.session_date;
  const activeSessionTime = state?.session?.event_time;
  useEffect(() => {
    const current = new Date();
    setNow(current);
    const startTime = getSessionStartTime({
      session_date: activeSessionDate,
      event_time: activeSessionTime,
    });
    if (!startTime) return;
    const delay = startTime.getTime() - current.getTime();
    if (delay <= 0 || delay > 24 * 60 * 60 * 1000) return;
    const timer = setTimeout(() => setNow(new Date()), delay + 250);
    return () => clearTimeout(timer);
  }, [activeSessionDate, activeSessionTime]);

  // Load logged-in player's profile + registered players list for groupmate selector
  useEffect(() => {
    let active = true;
    if (!playerSession) {
      setPrimaryPhone('');
      setPrimaryName('');
      setPrimaryLockedName('');
      setMyWarnings(null);
      setMyBlacklistedUntil(null);
      setRegisteredPlayers([]);
      return;
    }

    if (clinicStore) {
      clinicStore
        .getMyPlayerProfile()
        .then((res) => {
          if (!active) return;
          const p = res?.ok ? res.player : null;
          const verifiedPhone = p?.phone || playerSession.phone || '';
          const verifiedName = p?.name || '';
          setPrimaryPhone(verifiedPhone);
          setPrimaryLockedName(verifiedName);
          if (verifiedName) setPrimaryName(verifiedName);
          setMyWarnings(p?.late_withdrawal_warnings ?? 0);
          setMyBlacklistedUntil(p?.blacklisted_until || null);
        })
        .catch(() => {
          if (active) setPrimaryPhone(playerSession.phone || '');
        });
    } else {
      setPrimaryPhone(playerSession.phone || '');
    }

    if (store.listRegisteredPlayers) {
      store
        .listRegisteredPlayers()
        .then((list) => {
          if (active) setRegisteredPlayers(list || []);
        })
        .catch(() => {
          if (active) setRegisteredPlayers([]);
        });
    }

    return () => {
      active = false;
    };
  }, [playerSession, clinicStore, store]);

  const handleAddNewGuest = () => {
    setGuestError('');
    if (groupmates.length >= 3) {
      setGuestError('A group can have at most 4 players (you + 3 groupmates).');
      return;
    }
    const cleanName = guestName.trim();
    const cleanPhone = normalizePhone(guestPhone);
    if (cleanName.length < 2) {
      setGuestError('Please enter a valid full name.');
      return;
    }
    if (cleanPhone.length < 10) {
      setGuestError('Please enter a valid 10-digit phone number.');
      return;
    }
    const myPhone = normalizePhone(primaryPhone || playerSession?.phone || '');
    if (cleanPhone === myPhone) {
      setGuestError('You are already included as Player 1.');
      return;
    }
    if (groupmates.some((g) => g.phone && normalizePhone(g.phone) === cleanPhone)) {
      setGuestError('That player is already in your group.');
      return;
    }
    // If the phone already exists in registeredPlayers, use their saved name
    const existing = registeredPlayers.find(
      (p) => p.phone && normalizePhone(p.phone) === cleanPhone
    );
    setGroupmates((prev) => [
      ...prev,
      existing ? existing : { name: cleanName, phone: cleanPhone },
    ]);
    setGuestName('');
    setGuestPhone('');
    setPendingGuestWarning(false);
    setShowNewGuest(false);
  };

  const hasPendingGuestDraft =
    showNewGuest &&
    groupmates.length < 3 &&
    (guestName.trim().length > 0 || guestPhone.trim().length > 0);

  const submitSignupPayload = async () => {
    if (!state?.session?.id) return;

    setError('');
    setResult(null);
    setWithdrawResult(null);
    setPendingGuestWarning(false);

    const finalPrimaryName = (primaryLockedName || primaryName).trim();
    const finalPrimaryPhone = normalizePhone(primaryPhone || playerSession?.phone || '');

    if (finalPrimaryName.length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (finalPrimaryPhone.length < 10) {
      setError('Could not determine your verified phone number. Please log in again.');
      return;
    }

    const payload = [
      { name: finalPrimaryName, phone: finalPrimaryPhone },
      ...groupmates.map((g) => ({
        name: g.name,
        ...(g.phone ? { phone: g.phone } : {}),
        ...(g.player_token ? { player_token: g.player_token } : {}),
      })),
    ];

    setSubmitting(true);
    try {
      const res = await store.submitPublicSignup(state.session.id, payload);
      if (!res.ok) {
        setError(res.error || 'Could not complete sign-up.');
      } else {
        setResult(res);
        setGroupmates([]);
        setGuestName('');
        setGuestPhone('');
        setShowNewGuest(false);
        await loadState();
      }
    } catch (err) {
      setError(err.message || 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!state?.session?.id) return;

    if (hasPendingGuestDraft) {
      setPendingGuestWarning(true);
      return;
    }

    await submitSignupPayload();
  };

  const executeWithdraw = async (withdrawGroup = false) => {
    if (!state?.session?.id) return;
    setError('');
    setResult(null);
    setWithdrawResult(null);
    setWithdrawing(true);
    try {
      const res = await store.withdrawPublicSignup(state.session.id, withdrawGroup);
      if (!res.ok) {
        setError(res.error || 'Could not withdraw sign-up.');
      } else {
        setWithdrawResult(res);
        setLateWithdrawConfirm(null);
        await loadState();
      }
    } catch (err) {
      setError(err.message || 'Withdrawal failed.');
    } finally {
      setWithdrawing(false);
    }
  };

  const handleWithdraw = async (withdrawGroup = false) => {
    if (!state?.session?.id) return;
    if (!state.session.is_open) {
      setLateWithdrawConfirm({ withdrawGroup });
      return;
    }
    if (
      withdrawGroup &&
      !window.confirm('Withdraw your entire group from this Open Gym session?')
    ) {
      return;
    }
    await executeWithdraw(withdrawGroup);
  };

  if (loading && !state) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400">
        <RefreshCw className="w-5 h-5 animate-spin mr-2" />
        Loading open gym status...
      </div>
    );
  }

  const session = state?.session;
  const selectedPlayers = state?.selected_players || [];
  const waitlistedPlayers = state?.waitlisted_players || [];
  const signupCount = state?.signup_count || 0;
  const mySignup = playerSession ? state?.my_signup || null : null;
  const myGroupMembers = mySignup?.group_members || [];
  const sessionStartTime = getSessionStartTime(session);
  const teamsVisible = areTeamsVisible(session, now);
  const isScheduledFuture =
    Boolean(session) &&
    !session.is_open &&
    session.raw_is_open !== false &&
    Boolean(session.signup_opens_at) &&
    new Date(session.signup_opens_at).getTime() > Date.now();

  const totalGroupSize = 1 + groupmates.length;

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Session Header Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-400">
              <MapPin className="w-3.5 h-3.5" />
              {session?.location || 'CCUC Chinatown'}
            </div>
            <h1 className="mt-1 text-2xl font-bold text-white">
              {session ? session.title : 'No Active Session'}
            </h1>
            {session && (
              <div className="mt-2 space-y-1">
                <div className="flex flex-wrap items-center gap-4 text-sm text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-slate-500" />
                    {formatSessionDate(session.session_date)}
                    {session.event_time ? ` · ${session.event_time}` : ''}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-slate-500" />
                    {signupCount} signed up · {session.capacity} spots
                  </span>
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
              ) : session.lottery_drawn_at ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 px-3 py-1 text-xs font-semibold text-cyan-300">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Roster Selected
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

        {/* Open Gym Drop Policy & Player Warning Counter */}
        {(() => {
          const effectiveWarnings =
            mySignup?.late_withdrawal_warnings ?? myWarnings;
          const isSuspended =
            Boolean(myBlacklistedUntil) && new Date(myBlacklistedUntil) > new Date();
          return (
            <div
              className={`mt-4 rounded-xl border px-4 py-3 text-xs flex flex-wrap items-start justify-between gap-2.5 ${
                isSuspended || (effectiveWarnings ?? 0) >= 2
                  ? 'border-rose-500/35 bg-rose-500/10 text-rose-200'
                  : (effectiveWarnings ?? 0) === 1
                    ? 'border-amber-500/35 bg-amber-500/10 text-amber-100'
                    : 'border-slate-800 bg-slate-950/60 text-slate-300'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    isSuspended || (effectiveWarnings ?? 0) >= 2
                      ? 'text-rose-400'
                      : (effectiveWarnings ?? 0) === 1
                        ? 'text-amber-400'
                        : 'text-slate-400'
                  }`}
                />
                <span>
                  <strong className="text-white">Drop &amp; Late Policy:</strong> Dropping after
                  sign-ups close or arriving more than <strong>30 minutes past start time</strong>{' '}
                  without communication adds <strong>+1 warning</strong>. After{' '}
                  <strong>2 warnings</strong>, any further late drop or late arrival triggers an
                  automatic <strong>4-week Open Gym blacklist</strong> (warnings do not reset).
                  {isSuspended && (
                    <span className="block mt-1 text-rose-300 font-semibold">
                      Your account is currently blacklisted until{' '}
                      {formatDateTime(myBlacklistedUntil)}.
                    </span>
                  )}
                </span>
              </div>

              {playerSession && effectiveWarnings !== null && effectiveWarnings !== undefined && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold shrink-0 ${
                    effectiveWarnings >= 2
                      ? 'border-rose-500/45 bg-rose-500/20 text-rose-200'
                      : effectiveWarnings === 1
                        ? 'border-amber-500/45 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-slate-900 text-slate-300'
                  }`}
                >
                  Your Warnings: {effectiveWarnings}
                </span>
              )}
            </div>
          );
        })()}
      </div>

      {/* Submission Result Banner */}
      {result && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-3">
          {result.registered?.length > 0 && (
            <div className="flex items-start gap-3 text-emerald-300">
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Group sign-up received!</p>
                <p className="text-sm text-emerald-200/80 mt-0.5">
                  Registered: {result.registered.join(', ')}
                </p>
              </div>
            </div>
          )}

          {result.deleted_duplicates?.length > 0 && (
            <div className="flex items-start gap-3 text-amber-300 border-t border-slate-800 pt-3">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Previous duplicate submission(s) updated</p>
                <p className="text-sm text-amber-200/80 mt-0.5">
                  Earlier sign-up replaced with your latest group for:{' '}
                  {result.deleted_duplicates.join(', ')}
                </p>
              </div>
            </div>
          )}

          {result.blacklisted?.length > 0 && (
            <div className="flex items-start gap-3 text-rose-300 border-t border-slate-800 pt-3">
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Unable to register suspended player(s)</p>
                <p className="text-sm text-rose-200/80 mt-0.5">
                  {result.blacklisted.map((b) => b.name).join(', ')} — currently on a
                  4-week suspension and cannot attend.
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
                  : 'You have been withdrawn.'}
              </p>
              {withdrawResult.withdrawn_names?.length > 0 && (
                <p className="text-sm text-amber-200/80 mt-0.5">
                  Removed: {withdrawResult.withdrawn_names.join(', ')}
                </p>
              )}
              {withdrawResult.is_late_withdrawal && withdrawResult.penalties?.length > 0 && (
                <div className="mt-2 space-y-1 text-xs text-rose-200">
                  {withdrawResult.penalties.map((p, idx) => (
                    <p key={idx}>
                      <strong>{p.name}:</strong> Late-withdrawal warning #{p.warnings}
                      {p.blacklisted ? ' — automatically blacklisted for 4 weeks.' : '.'}
                    </p>
                  ))}
                </div>
              )}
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

      {/* Already Signed Up Card (hides sign-up form; offers solo & group withdrawal) */}
      {session && mySignup ? (
        <div className="rounded-2xl border border-emerald-500/30 bg-slate-900/80 p-6 space-y-4 shadow-xl">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-lg font-semibold text-white">
                  {mySignup.status === 'selected'
                    ? "You're selected for Open Gym!"
                    : mySignup.status === 'waitlisted'
                      ? `You're on the waitlist (#${mySignup.waitlist_order || '?'})`
                      : "You're signed up for Open Gym!"}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {myGroupMembers.length > 1
                    ? `Signed up as a group of ${myGroupMembers.length} players.`
                    : `Signed up solo for ${session.title}.`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={withdrawing}
                onClick={() => handleWithdraw(false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50 transition"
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
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/25 px-3.5 py-2 text-xs font-semibold text-rose-100 hover:bg-rose-500/35 disabled:opacity-50 transition"
                >
                  <Users className="w-3.5 h-3.5" />
                  Withdraw Group ({myGroupMembers.length})
                </button>
              )}
            </div>
          </div>

          {myGroupMembers.length > 1 && (
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Your Group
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
      ) : session?.is_open ? (
        !playerSession ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-8 text-center space-y-4 shadow-xl">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <LogIn className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-white">
                Log In to Sign Up for Open Gym
              </h2>
              <p className="text-sm text-slate-400 max-w-md mx-auto">
                Sign in with your phone number (WhatsApp or SMS) to submit a solo or group
                sign-up for this session.
              </p>
            </div>
            <div>
              <a
                href="../login/?next=../opengym/"
                onClick={(e) => {
                  if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  onNavigate('login', '?next=opengym');
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 transition shadow-lg shadow-emerald-500/20"
              >
                <LogIn className="w-4 h-4" />
                Log In with Phone
              </a>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-5 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-white">
                  Group Sign-Up (1–4 Players)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Groups are entered into the {session.capacity}-player lottery together.
                </p>
              </div>
              <span className="rounded-full bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-300 shrink-0">
                {totalGroupSize} / 4
              </span>
            </div>

            {/* Player 1 (Signed-in Primary Player) */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Player 1 (You)
              </span>
              {primaryLockedName ? (
                <div className="flex flex-wrap items-center gap-2">
                  <PlayerChip
                    player={{
                      name: primaryLockedName,
                      phone: primaryPhone || playerSession.phone,
                    }}
                    className="border-emerald-500/40 bg-emerald-500/15 text-emerald-100"
                  />
                  <span className="text-xs text-slate-500">
                    {formatPhone(primaryPhone || playerSession.phone)}
                  </span>
                </div>
              ) : (
                <div className="relative">
                  <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={primaryName}
                    onChange={(e) => setPrimaryName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Groupmates Selector (up to 3 additional players — existing or new) */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-300">
                  Add Groupmates (optional, up to 3)
                </label>
                {groupmates.length < 3 && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewGuest((v) => {
                        if (v) {
                          setGuestName('');
                          setGuestPhone('');
                        }
                        return !v;
                      });
                      setGuestError('');
                      setPendingGuestWarning(false);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-cyan-200 transition"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {showNewGuest ? 'Cancel new player' : 'Add new player (not listed)'}
                  </button>
                )}
              </div>

              <PlayerSelector
                multiple
                maxSelected={3}
                players={registeredPlayers}
                value={groupmates}
                onChange={setGroupmates}
                excludePhones={[primaryPhone || playerSession.phone].filter(Boolean)}
                showSkillLevel={false}
                placeholder="Search existing players by name or phone..."
                emptyMessage="No matching player found — click 'Add new player (not listed)' above."
              />

              {showNewGuest && groupmates.length < 3 && (
                <div className="rounded-xl border border-cyan-500/30 bg-slate-950/80 p-3.5 space-y-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300/90">
                    Add New Player to Group
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={guestName}
                        onChange={(e) => {
                          setGuestName(e.target.value);
                          setPendingGuestWarning(false);
                        }}
                        placeholder="Full Name"
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        value={guestPhone}
                        onChange={(e) => {
                          setGuestPhone(e.target.value);
                          setPendingGuestWarning(false);
                        }}
                        placeholder="(555) 123-4567"
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  {guestError && (
                    <p className="text-xs text-rose-300">{guestError}</p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {hasPendingGuestDraft ? (
                      <span className="text-[11px] text-amber-300/90">
                        Click &ldquo;Add to Group&rdquo; to include this player before submitting.
                      </span>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={handleAddNewGuest}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Add to Group
                    </button>
                  </div>
                </div>
              )}
            </div>

            {pendingGuestWarning && hasPendingGuestDraft && (
              <div className="rounded-xl border border-amber-500/45 bg-amber-500/10 p-4 space-y-3">
                <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-100">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-amber-200">
                      New player not added to your group yet
                    </p>
                    <p className="text-xs text-amber-100/85 mt-0.5">
                      You entered{' '}
                      <strong className="text-white">
                        {guestName.trim() || guestPhone.trim()}
                      </strong>{' '}
                      but haven&apos;t clicked <strong>Add to Group</strong>. They won&apos;t be
                      included unless you confirm adding them first.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleAddNewGuest}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Add to Group
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={submitSignupPayload}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50 transition"
                  >
                    Submit Without Them
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition shadow-lg shadow-emerald-500/20"
              >
                {submitting
                  ? 'Submitting...'
                  : groupmates.length > 0
                    ? `Submit Group Sign-Up (${totalGroupSize})`
                    : 'Submit Sign-Up'}
              </button>
            </div>
          </form>
        )
      ) : isScheduledFuture ? (
        <div className="rounded-2xl border border-cyan-500/30 bg-slate-900/80 p-8 text-center space-y-2">
          <Clock className="w-8 h-8 text-cyan-400 mx-auto" />
          <h2 className="text-lg font-semibold text-white">Sign-Ups Open Soon</h2>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Sign-ups for this session open{' '}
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
            {session?.lottery_drawn_at
              ? 'The lottery has been drawn for this session. Check the selected roster below!'
              : 'Sign-ups have closed for this session. Check back once the lottery is drawn or when next week opens.'}
          </p>
        </div>
      )}

      {/* Selected Roster (publicly visible after lottery is drawn; names only) */}
      {selectedPlayers.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-cyan-400" />
              Selected Roster ({selectedPlayers.length})
            </h2>
            <span className="text-xs text-slate-400">
              {!teamsVisible
                ? `Teams revealed ${sessionStartTime ? formatDateTime(sessionStartTime) : 'at start time'}`
                : selectedPlayers.some((p) => p.team_number)
                  ? 'Teams assigned'
                  : 'Teams pending'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {selectedPlayers.map((p, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-sm"
              >
                <span className="text-slate-100 font-medium">
                  <span className="text-slate-500 mr-2 text-xs">{idx + 1}.</span>
                  {p.name}
                </span>
                {teamsVisible && p.team_number && (
                  <span className="rounded-md bg-cyan-500/15 border border-cyan-500/30 px-2 py-0.5 text-xs font-semibold text-cyan-300">
                    Team {p.team_number}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Waitlist (publicly visible after lottery is drawn; names only) */}
      {waitlistedPlayers.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-3">
          <h2 className="text-sm font-semibold text-slate-300">
            Waitlist ({waitlistedPlayers.length})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {waitlistedPlayers.map((p, idx) => (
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

      <LateWithdrawalModal
        open={Boolean(lateWithdrawConfirm)}
        sessionTitle={session?.title || 'Open Gym'}
        isGroup={Boolean(lateWithdrawConfirm?.withdrawGroup)}
        busy={withdrawing}
        affectedPlayers={
          lateWithdrawConfirm?.withdrawGroup && myGroupMembers.length > 1
            ? myGroupMembers
            : [
                {
                  name: mySignup?.name || primaryLockedName || primaryName || 'You',
                  phone: primaryPhone || playerSession?.phone,
                  is_me: true,
                  late_withdrawal_warnings: mySignup?.late_withdrawal_warnings ?? 0,
                },
              ]
        }
        onCancel={() => setLateWithdrawConfirm(null)}
        onConfirm={() => executeWithdraw(Boolean(lateWithdrawConfirm?.withdrawGroup))}
      />
    </div>
  );
}
