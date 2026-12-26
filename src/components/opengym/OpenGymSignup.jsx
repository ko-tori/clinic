import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  Maximize2,
  Trophy,
} from 'lucide-react';
import {
  formatDateTime,
  formatPhone,
  formatSessionDate,
  getLiveGameWinner,
  normalizePhone,
} from '../../lib/opengymAlgorithms';
import PlayerSelector from '../PlayerSelector';
import PlayerChip from '../PlayerChip';
import LateWithdrawalModal from '../LateWithdrawalModal';
import OpenGymLiveScoreboard from './OpenGymLiveScoreboard';
import { confirmDialog } from '../../lib/confirmDialog';

const TEAM_BADGE_STYLES = [
  'border-cyan-500/40 bg-cyan-500/15 text-cyan-200',
  'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
  'border-amber-500/40 bg-amber-500/15 text-amber-200',
  'border-violet-500/40 bg-violet-500/15 text-violet-200',
  'border-rose-500/40 bg-rose-500/15 text-rose-200',
  'border-blue-500/40 bg-blue-500/15 text-blue-200',
];

const TEAM_SCORE_TEXT = [
  'text-cyan-300',
  'text-emerald-300',
  'text-amber-300',
  'text-violet-300',
  'text-rose-300',
  'text-blue-300',
];

function getTeamBadgeStyle(teamNumber) {
  return TEAM_BADGE_STYLES[Math.max(0, (Number(teamNumber) || 1) - 1) % TEAM_BADGE_STYLES.length];
}

function getTeamScoreText(teamNumber) {
  return TEAM_SCORE_TEXT[Math.max(0, (Number(teamNumber) || 1) - 1) % TEAM_SCORE_TEXT.length];
}

function formatChipDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = String(dateStr).split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export default function PublicSignup({ store, clinicStore, playerSession, onNavigate }) {
  const [state, setState] = useState(null);
  const [selectedSessionId, setSelectedSessionId] = useState(null);
  const selectedSessionIdRef = useRef(null);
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
  const [liveGame, setLiveGame] = useState(null);
  const [scoreboardOpen, setScoreboardOpen] = useState(false);

  const loadState = useCallback(
    async (overrideSessionId) => {
      const targetId =
        overrideSessionId !== undefined ? overrideSessionId : selectedSessionIdRef.current;
      setLoading(true);
      setError('');
      try {
        const data = await store.getPublicState(targetId);
        setState(data);
        setLiveGame(data?.live_game || null);
        const resolvedId = data?.session?.id || null;
        selectedSessionIdRef.current = resolvedId;
        setSelectedSessionId(resolvedId);
      } catch (err) {
        setError(err.message || 'Failed to load open gym status.');
      } finally {
        setLoading(false);
      }
    },
    [store]
  );

  const handleSelectSession = useCallback(
    (sessionId) => {
      if (!sessionId || sessionId === selectedSessionIdRef.current) return;
      selectedSessionIdRef.current = sessionId;
      setSelectedSessionId(sessionId);
      setResult(null);
      setWithdrawResult(null);
      setError('');
      setLateWithdrawConfirm(null);
      setPendingGuestWarning(false);
      setScoreboardOpen(false);
      loadState(sessionId);
    },
    [loadState]
  );

  useEffect(() => {
    loadState();
  }, [loadState, playerSession]);

  // Subscribe to realtime live game score updates for the active session
  const activeSessionId = state?.session?.id;
  useEffect(() => {
    if (!activeSessionId || !store.subscribeToLiveGame) return undefined;
    return store.subscribeToLiveGame(activeSessionId, (nextLiveGame) => {
      setLiveGame(nextLiveGame);
      if (!nextLiveGame) {
        setScoreboardOpen(false);
      }
    });
  }, [activeSessionId, store]);

  const handleCloseScoreboard = useCallback(() => {
    setScoreboardOpen(false);
  }, []);

  const handleUpdateLiveScore = useCallback(
    async (scoreA, scoreB) => {
      if (!activeSessionId) return;
      const updated = await store.updateLiveScore(activeSessionId, scoreA, scoreB);
      if (updated) {
        setLiveGame(updated);
      }
    },
    [activeSessionId, store]
  );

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
      !(await confirmDialog({
        title: 'Withdraw Entire Group?',
        message: 'Withdraw your entire group from this Open Gym session?',
        confirmLabel: 'Withdraw Group',
        tone: 'danger',
      }))
    ) {
      return;
    }
    await executeWithdraw(withdrawGroup);
  };

  const session = state?.session;
  const activeSessions = state?.active_sessions || [];
  const publicVisibility = session?.public_visibility || 'hidden';
  const resultsVisible = Boolean(
    session?.lottery_drawn_at &&
      (publicVisibility === 'roster' || publicVisibility === 'teams')
  );
  const selectedPlayers = resultsVisible ? state?.selected_players || [] : [];
  const waitlistedPlayers = resultsVisible ? state?.waitlisted_players || [] : [];
  const signupCount = state?.signup_count || 0;
  const canScore = Boolean(state?.can_score);
  const mySignup = playerSession ? state?.my_signup || null : null;
  const myGroupMembers = mySignup?.group_members || [];
  const teamsVisible = Boolean(
    session?.lottery_drawn_at && publicVisibility === 'teams'
  );
  const hasAssignedTeams =
    teamsVisible && selectedPlayers.some((p) => p.team_number != null);

  const groupedRoster = useMemo(() => {
    if (!hasAssignedTeams) return null;
    const byTeam = new Map();
    const unassigned = [];
    for (const p of selectedPlayers) {
      if (p.team_number != null) {
        const t = Number(p.team_number);
        if (!byTeam.has(t)) byTeam.set(t, []);
        byTeam.get(t).push(p);
      } else {
        unassigned.push(p);
      }
    }

    const activeTeams = liveGame
      ? [Number(liveGame.team_a), Number(liveGame.team_b)].filter((t) => byTeam.has(t))
      : [];
    const activeSet = new Set(activeTeams);
    const otherTeams = Array.from(byTeam.keys())
      .filter((t) => !activeSet.has(t))
      .sort((a, b) => a - b);

    const orderedTeams = [...activeTeams, ...otherTeams].map((teamNumber) => ({
      teamNumber,
      players: byTeam.get(teamNumber),
      isPlaying: activeSet.has(teamNumber),
    }));

    return { teams: orderedTeams, unassigned };
  }, [hasAssignedTeams, selectedPlayers, liveGame]);

  if (loading && !state) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400">
        <RefreshCw className="w-5 h-5 animate-spin mr-2" />
        Loading open gym status...
      </div>
    );
  }

  const liveWinnerTeam = getLiveGameWinner(liveGame);
  const isScheduledFuture =
    Boolean(session) &&
    !session.is_open &&
    session.raw_is_open !== false &&
    Boolean(session.signup_opens_at) &&
    new Date(session.signup_opens_at).getTime() > Date.now();

  const totalGroupSize = 1 + groupmates.length;

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Live Session Switcher Chips (hidden when 0 or 1 active session) */}
      {activeSessions.length > 1 && (
        <div
          role="tablist"
          aria-label="Live Open Gym sessions"
          className="flex flex-wrap items-center gap-2"
        >
          {activeSessions.map((s) => {
            const isSelected = s.id === (selectedSessionId || session?.id);
            const chipVis = s.public_visibility || 'hidden';
            const chipResultsVisible = Boolean(
              s.lottery_drawn_at && (chipVis === 'roster' || chipVis === 'teams')
            );
            const chipScheduled =
              !s.is_open &&
              s.raw_is_open !== false &&
              Boolean(s.signup_opens_at) &&
              new Date(s.signup_opens_at).getTime() > Date.now();

            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSelectSession(s.id)}
                className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  isSelected
                    ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-100 shadow-sm shadow-emerald-500/15'
                    : 'border-slate-700/80 bg-slate-900/80 text-slate-300 hover:border-slate-500 hover:text-white'
                }`}
              >
                {s.is_open ? (
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                ) : chipScheduled ? (
                  <Clock className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                ) : chipResultsVisible ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                ) : (
                  <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                )}
                <span>{formatChipDate(s.session_date)}</span>
                {s.title && (
                  <span
                    className={`font-normal ${
                      isSelected ? 'text-emerald-200/80' : 'text-slate-400'
                    }`}
                  >
                    · {s.title}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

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
              ) : resultsVisible ? (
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
              onClick={() => loadState()}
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
                  {resultsVisible && mySignup.status === 'selected'
                    ? "You're selected for Open Gym!"
                    : resultsVisible && mySignup.status === 'waitlisted'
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
            {resultsVisible
              ? 'The lottery has been drawn for this session. Check the selected roster below!'
              : 'Sign-ups have closed for this session. Check back once the lottery results are posted or when next week opens.'}
          </p>
        </div>
      )}

      {/* Live Game Display (shown above Selected Roster when in scoring phase and an admin sets a live matchup) */}
      {teamsVisible && liveGame && (
        <div className="rounded-2xl border border-emerald-500/35 bg-slate-900/90 p-5 sm:p-6 space-y-4 shadow-xl shadow-emerald-950/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                Live Game
              </span>
              <span className="text-xs text-slate-400">
                First to {liveGame.winning_score} · Win by 2
              </span>
              {liveWinnerTeam && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/50 px-2.5 py-0.5 text-xs font-bold text-amber-200">
                  <Trophy className="w-3.5 h-3.5 text-amber-300" />
                  Team {liveWinnerTeam} Wins!
                </span>
              )}
            </div>

            {canScore && (
              <button
                type="button"
                onClick={() => {
                  const docEl = document.documentElement;
                  const reqFs =
                    docEl.requestFullscreen ||
                    docEl.webkitRequestFullscreen ||
                    docEl.msRequestFullscreen;
                  if (reqFs) {
                    Promise.resolve(reqFs.call(docEl))
                      .then(() => window.screen?.orientation?.lock?.('landscape'))
                      .catch(() => {});
                  } else {
                    Promise.resolve(window.screen?.orientation?.lock?.('landscape')).catch(
                      () => {}
                    );
                  }
                  setScoreboardOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition shadow-lg shadow-cyan-500/20"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Open Scoreboard
              </button>
            )}
          </div>

          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-5 rounded-xl border border-slate-800 bg-slate-950/75 p-4 sm:p-5">
            <div className="flex flex-col items-center text-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-xs sm:text-sm font-bold ${getTeamBadgeStyle(
                  liveGame.team_a
                )}`}
              >
                {liveWinnerTeam === Number(liveGame.team_a) && (
                  <Trophy className="w-3.5 h-3.5 text-amber-300" />
                )}
                Team {liveGame.team_a}
              </span>
              <span
                className={`text-4xl sm:text-6xl font-black tabular-nums leading-none ${getTeamScoreText(
                  liveGame.team_a
                )}`}
              >
                {liveGame.score_a}
              </span>
            </div>

            <span className="text-xs sm:text-sm font-bold uppercase tracking-widest text-slate-500">
              vs
            </span>

            <div className="flex flex-col items-center text-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-xs sm:text-sm font-bold ${getTeamBadgeStyle(
                  liveGame.team_b
                )}`}
              >
                {liveWinnerTeam === Number(liveGame.team_b) && (
                  <Trophy className="w-3.5 h-3.5 text-amber-300" />
                )}
                Team {liveGame.team_b}
              </span>
              <span
                className={`text-4xl sm:text-6xl font-black tabular-nums leading-none ${getTeamScoreText(
                  liveGame.team_b
                )}`}
              >
                {liveGame.score_b}
              </span>
            </div>
          </div>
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
              {hasAssignedTeams ? 'Teams assigned' : 'Teams pending'}
            </span>
          </div>

          {groupedRoster ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {groupedRoster.teams.map(({ teamNumber, players, isPlaying }) => (
                  <div
                    key={teamNumber}
                    className={`rounded-xl border p-3.5 space-y-2.5 transition ${
                      isPlaying
                        ? 'border-emerald-500/45 bg-emerald-950/20 shadow-md shadow-emerald-950/20'
                        : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-bold ${getTeamBadgeStyle(
                          teamNumber
                        )}`}
                      >
                        Team {teamNumber} ({players.length})
                      </span>
                      {isPlaying && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          Playing Now
                        </span>
                      )}
                    </div>
                    <ul className="divide-y divide-slate-800/70">
                      {players.map((p, idx) => (
                        <li
                          key={`${p.name}-${idx}`}
                          className="py-1.5 text-sm text-slate-100 font-medium flex items-center gap-2"
                        >
                          <span className="text-slate-500 text-xs w-4 text-right shrink-0">
                            {idx + 1}.
                          </span>
                          <span className="truncate">{p.name}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              {groupedRoster.unassigned.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Unassigned ({groupedRoster.unassigned.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {groupedRoster.unassigned.map((p, idx) => (
                      <div key={`${p.name}-${idx}`} className="text-sm text-slate-300">
                        <span className="text-slate-500 mr-1.5 text-xs">{idx + 1}.</span>
                        {p.name}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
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
                </div>
              ))}
            </div>
          )}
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

      {scoreboardOpen && teamsVisible && liveGame && canScore && (
        <OpenGymLiveScoreboard
          liveGame={liveGame}
          onUpdateScore={handleUpdateLiveScore}
          onClose={handleCloseScoreboard}
        />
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
