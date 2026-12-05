import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  User,
  Phone,
  Award,
  Calendar,
  MapPin,
  Clock,
  MessageSquareText,
  RefreshCw,
  AlertTriangle,
  LogOut,
  CheckCircle2,
  Ticket,
  Pencil,
  Save,
  X,
  Trash2,
  ArrowUpCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Trophy,
  Users,
} from 'lucide-react';
import {
  formatDateTime,
  formatPhone,
  formatSessionDate,
  hasSessionHappened,
  isClinicAttendanceStatus,
  isNameIncomplete,
  VOLLEYBALL_POSITIONS,
} from '../lib/clinicAlgorithms';

function statusBadge(status, waitlistOrder) {
  switch (status) {
    case 'confirmed':
      return {
        label: 'Confirmed',
        cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300',
      };
    case 'selected':
      return {
        label: 'Selected (Lottery)',
        cls: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300',
      };
    case 'lottery_pending':
      return {
        label: 'In Lottery',
        cls: 'bg-amber-500/15 border-amber-500/30 text-amber-300',
      };
    case 'waitlisted':
      return {
        label: waitlistOrder ? `Waitlist #${waitlistOrder}` : 'Waitlisted',
        cls: 'bg-slate-800 border-slate-700 text-slate-300',
      };
    case 'helper':
      return {
        label: 'Helper',
        cls: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
      };
    case 'spectator':
      return {
        label: 'Spectator',
        cls: 'bg-slate-800 border-slate-700 text-slate-300',
      };
    case 'host':
      return {
        label: 'Host',
        cls: 'bg-violet-500/15 border-violet-500/35 text-violet-300',
      };
    case 'withdrawn':
      return {
        label: 'Withdrawn',
        cls: 'bg-rose-500/10 border-rose-500/30 text-rose-300',
      };
    default:
      return {
        label: status || 'Recorded',
        cls: 'bg-slate-800 border-slate-700 text-slate-300',
      };
  }
}

export default function PlayerProfile({
  store,
  onSignOut,
  onAccountDeleted,
  onNameUpdated,
  onNavigate,
  routeHref,
}) {
  const [profile, setProfile] = useState(null);
  const [openGymMatches, setOpenGymMatches] = useState([]);
  const [expandedSessions, setExpandedSessions] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [historyFilter, setHistoryFilter] = useState('all'); // all | clinic | opengym
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [nameFeedback, setNameFeedback] = useState(null);
  const [savingPosition, setSavingPosition] = useState(false);
  const [positionFeedback, setPositionFeedback] = useState(null);
  const [showPromoForm, setShowPromoForm] = useState(false);
  const [promoNote, setPromoNote] = useState('');
  const [submittingPromo, setSubmittingPromo] = useState(false);
  const [promoFeedback, setPromoFeedback] = useState(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [data, matchesRes] = await Promise.all([
        store.getMyPlayerProfile(),
        store.getMyOpenGymMatches ? store.getMyOpenGymMatches().catch(() => null) : null,
      ]);
      if (!data?.ok) {
        setError(data?.error || 'Could not load player profile.');
      } else {
        setProfile(data);
        setOpenGymMatches(
          matchesRes?.ok && Array.isArray(matchesRes.matches) ? matchesRes.matches : []
        );
      }
    } catch (err) {
      setError(err.message || 'Failed to load profile.');
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleSaveName = async (e) => {
    e.preventDefault();
    setNameFeedback(null);
    const trimmed = nameDraft.trim();
    if (trimmed.length < 2) {
      setNameFeedback({ type: 'error', text: 'Name must be at least 2 characters.' });
      return;
    }
    setSavingName(true);
    try {
      const res = await store.updateMyPlayerName(trimmed);
      if (!res?.ok) {
        setNameFeedback({ type: 'error', text: res?.error || 'Could not update name.' });
      } else {
        setEditingName(false);
        setNameFeedback({ type: 'success', text: 'Name updated!' });
        if (onNameUpdated) onNameUpdated(trimmed);
        await loadProfile();
      }
    } catch (err) {
      setNameFeedback({ type: 'error', text: err.message || 'Failed to update name.' });
    } finally {
      setSavingName(false);
    }
  };

  const handleSelectPosition = async (nextPosition) => {
    setPositionFeedback(null);
    setSavingPosition(true);
    try {
      const res = await store.updateMyPreferredPosition(nextPosition);
      if (!res?.ok) {
        setPositionFeedback({
          type: 'error',
          text: res?.error || 'Could not update preferred position.',
        });
      } else {
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                player: {
                  ...prev.player,
                  preferred_position: res.preferred_position || null,
                },
              }
            : prev
        );
        setPositionFeedback({
          type: 'success',
          text: res.preferred_position
            ? `Preferred position set to ${res.preferred_position}.`
            : 'Preferred position cleared.',
        });
      }
    } catch (err) {
      setPositionFeedback({
        type: 'error',
        text: err.message || 'Failed to update preferred position.',
      });
    } finally {
      setSavingPosition(false);
    }
  };

  const handleRequestPromotion = async (e) => {
    e.preventDefault();
    setPromoFeedback(null);
    setSubmittingPromo(true);
    try {
      const res = await store.requestIntermediatePromotion(promoNote.trim());
      if (!res?.ok) {
        setPromoFeedback({
          type: 'error',
          text: res?.error || 'Could not submit feedback request.',
        });
      } else {
        setShowPromoForm(false);
        setPromoNote('');
        setPromoFeedback({
          type: 'success',
          text: res.already_pending
            ? 'Your feedback request is already pending coach review.'
            : 'Feedback request submitted! Coaches will review it and follow up here.',
        });
        await loadProfile();
      }
    } catch (err) {
      setPromoFeedback({
        type: 'error',
        text: err.message || 'Failed to submit feedback request.',
      });
    } finally {
      setSubmittingPromo(false);
    }
  };

  const handleDeleteAccount = async (e) => {
    e.preventDefault();
    setDeleteError('');
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Please type DELETE to confirm.');
      return;
    }
    setDeletingAccount(true);
    try {
      const res = await store.deleteMyPlayerAccount();
      if (!res?.ok) {
        setDeleteError(res?.error || 'Could not delete your profile.');
        return;
      }
      if (onAccountDeleted) {
        await onAccountDeleted();
      } else if (onSignOut) {
        await onSignOut();
      }
    } catch (err) {
      setDeleteError(err.message || 'Failed to delete profile.');
    } finally {
      setDeletingAccount(false);
    }
  };

  const matchesIndex = useMemo(() => {
    const bySessionId = new Map();
    const byDate = new Map();
    for (const m of openGymMatches) {
      if (m.session_id) {
        if (!bySessionId.has(m.session_id)) bySessionId.set(m.session_id, []);
        bySessionId.get(m.session_id).push(m);
      }
      const dateKey = String(m.session_date || '').slice(0, 10);
      if (dateKey) {
        if (!byDate.has(dateKey)) byDate.set(dateKey, []);
        byDate.get(dateKey).push(m);
      }
    }
    return { bySessionId, byDate };
  }, [openGymMatches]);

  const getMatchesForSession = useCallback(
    (item) => {
      if (item.type !== 'opengym') return [];
      if (item.session_id && matchesIndex.bySessionId.has(item.session_id)) {
        return matchesIndex.bySessionId.get(item.session_id);
      }
      if (item.id && matchesIndex.bySessionId.has(item.id)) {
        return matchesIndex.bySessionId.get(item.id);
      }
      const dateKey = String(item.session_date || '').slice(0, 10);
      if (dateKey && matchesIndex.byDate.has(dateKey)) {
        const sameDate = matchesIndex.byDate.get(dateKey);
        const byTitle = sameDate.filter((m) => m.session_title === item.title);
        return byTitle.length > 0 ? byTitle : sameDate;
      }
      return [];
    },
    [matchesIndex]
  );

  const toggleSessionExpanded = (key) => {
    setExpandedSessions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const combinedHistory = useMemo(() => {
    if (!profile) return [];
    const clinic = (profile.clinic_history || []).filter(
      (s) =>
        s.status !== 'withdrawn' &&
        !(s.status === 'host' && !hasSessionHappened(s.session_date, s.event_time))
    );
    const opengym = (profile.opengym_history || []).filter((s) => s.status !== 'withdrawn');
    const all =
      historyFilter === 'clinic'
        ? clinic
        : historyFilter === 'opengym'
          ? opengym
          : [...clinic, ...opengym];
    return [...all].sort((a, b) =>
      String(b.session_date || '').localeCompare(String(a.session_date || ''))
    );
  }, [profile, historyFilter]);

  if (loading && !profile) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400">
        <RefreshCw className="w-5 h-5 animate-spin mr-2" />
        Loading your profile...
      </div>
    );
  }

  if (error && !profile) {
    return (
      <div className="max-w-xl mx-auto rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center space-y-3">
        <AlertTriangle className="w-7 h-7 text-rose-400 mx-auto" />
        <p className="text-sm text-rose-200">{error}</p>
        <button
          type="button"
          onClick={loadProfile}
          className="rounded-lg border border-rose-500/40 px-4 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
        >
          Retry
        </button>
      </div>
    );
  }

  const player = profile?.player || {};
  const notes = profile?.profile_notes || [];
  const promotionRequest = profile?.promotion_request || null;
  const isBeginner = (player.skill_level || 'Beginner') !== 'Intermediate';
  const hasPendingPromo = promotionRequest?.status === 'pending';
  const nameNeedsAttention = isNameIncomplete(player.name);
  const clinicCount = (profile?.clinic_history || []).filter(
    (s) =>
      (isClinicAttendanceStatus(s.status) || s.is_host) &&
      hasSessionHappened(s.session_date, s.event_time)
  ).length;
  const openGymCount = (profile?.opengym_history || []).filter(
    (s) => s.status === 'selected' && hasSessionHappened(s.session_date, s.event_time)
  ).length;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Incomplete / Missing Full Name Callout */}
      {nameNeedsAttention && !editingName && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3 text-sm text-amber-100">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-200">
                {!player.name ? 'Set Your Full Name' : 'Complete Your Full Name'}
              </p>
              <p className="text-xs text-amber-100/85 mt-0.5">
                {!player.name
                  ? 'Please enter your first and last name so coaches and groupmates can recognize you on sign-up rosters.'
                  : `Your current name (“${player.name}”) looks incomplete. Please update it to your full first and last name.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setNameDraft(player.name || '');
              setNameFeedback(null);
              setEditingName(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300 transition shrink-0"
          >
            <Pencil className="w-3.5 h-3.5" />
            {!player.name ? 'Set Full Name' : 'Update Name'}
          </button>
        </div>
      )}

      {/* Player Identity Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <User className="w-7 h-7" />
            </div>
            <div>
              {editingName ? (
                <form onSubmit={handleSaveName} className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    required
                    autoFocus
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="Your Full Name"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm font-semibold text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingName}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingName ? 'Saving...' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingName(false);
                      setNameFeedback(null);
                    }}
                    className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:text-slate-200 transition"
                    title="Cancel"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl font-bold text-white">
                    {player.name || 'Set Your Name'}
                  </h1>
                  <button
                    type="button"
                    onClick={() => {
                      setNameDraft(player.name || '');
                      setNameFeedback(null);
                      setEditingName(true);
                    }}
                    title={nameNeedsAttention ? 'Please enter your full first and last name' : 'Edit Name'}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      nameNeedsAttention
                        ? 'border border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                        : 'border border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    <Pencil className="w-3 h-3" />
                    {player.name ? 'Edit Name' : 'Set Name'}
                    {nameNeedsAttention && (
                      <span
                        className="relative flex h-2 w-2"
                        aria-label="Action needed: set your full name"
                      >
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-400" />
                      </span>
                    )}
                  </button>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-semibold border ${
                      player.skill_level === 'Intermediate'
                        ? 'bg-violet-500/15 border-violet-500/30 text-violet-300'
                        : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    }`}
                  >
                    <Award className="w-3.5 h-3.5" />
                    {player.skill_level || 'Beginner'}
                  </span>
                </div>
              )}

              {nameFeedback && (
                <p
                  className={`mt-1 text-xs ${
                    nameFeedback.type === 'error' ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {nameFeedback.text}
                </p>
              )}

              <div className="mt-1.5 flex flex-wrap items-center gap-4 text-sm text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-slate-500" />
                  {formatPhone(player.phone)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadProfile}
              className="rounded-lg border border-slate-700 bg-slate-800/80 p-2 text-slate-300 hover:bg-slate-700 transition"
              title="Refresh profile"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:text-rose-300 hover:border-rose-500/40 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {/* Active Open Gym 4-Week Suspension Notice */}
        {player.blacklisted_until && new Date(player.blacklisted_until) > new Date() && (
          <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>
              <strong>Active Open Gym Suspension:</strong> Your Open Gym profile is currently
              blacklisted until{' '}
              <strong className="text-white">{formatDateTime(player.blacklisted_until)}</strong>{' '}
              due to repeated late Open Gym withdrawals.
            </span>
          </div>
        )}

        {/* Quick Stats */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] text-slate-400">Skill Level</div>
            <div className="text-lg font-bold text-white mt-0.5">
              {player.skill_level || 'Beginner'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] text-slate-400">Clinics Attended</div>
            <div className="text-lg font-bold text-emerald-300 mt-0.5">{clinicCount}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] text-slate-400">Open Gyms Attended</div>
            <div className="text-lg font-bold text-cyan-300 mt-0.5">{openGymCount}</div>
          </div>
          <div
            className={`rounded-xl border p-3 ${
              (player.late_withdrawal_warnings ?? 0) >= 2
                ? 'border-rose-500/40 bg-rose-500/10'
                : (player.late_withdrawal_warnings ?? 0) === 1
                  ? 'border-amber-500/40 bg-amber-500/10'
                  : 'border-slate-800 bg-slate-950/60'
            }`}
            title="Dropping after sign-ups close or arriving 30+ minutes past start time without communication adds 1 warning. After 2 warnings, another triggers an automatic 4-week Open Gym blacklist."
          >
            <div className="text-[11px] text-slate-400">Open Gym Warnings</div>
            <div
              className={`text-lg font-bold mt-0.5 ${
                (player.late_withdrawal_warnings ?? 0) >= 2
                  ? 'text-rose-300'
                  : (player.late_withdrawal_warnings ?? 0) === 1
                    ? 'text-amber-300'
                    : 'text-slate-200'
              }`}
            >
              {player.late_withdrawal_warnings ?? 0}
            </div>
          </div>
        </div>

        {/* Preferred Position Selector */}
        <div className="mt-5 pt-4 border-t border-slate-800/80 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Preferred Position
            </span>
            {player.preferred_position && (
              <span className="rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                {player.preferred_position}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {['No Preference', ...VOLLEYBALL_POSITIONS].map((pos) => {
              const isSelected =
                pos === 'No Preference'
                  ? !player.preferred_position
                  : player.preferred_position === pos;
              return (
                <button
                  key={pos}
                  type="button"
                  disabled={savingPosition}
                  onClick={() => handleSelectPosition(pos === 'No Preference' ? '' : pos)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold border transition disabled:opacity-50 ${
                    isSelected
                      ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                      : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                  }`}
                >
                  {pos}
                </button>
              );
            })}
          </div>
          {positionFeedback && (
            <p
              className={`text-xs ${
                positionFeedback.type === 'error' ? 'text-rose-300' : 'text-emerald-300'
              }`}
            >
              {positionFeedback.text}
            </p>
          )}
        </div>

        {/* Beginner -> Intermediate Feedback Request */}
        {isBeginner && (
          <div className="mt-5 pt-4 border-t border-slate-800/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Skill Level Progression
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  {hasPendingPromo
                    ? `Requested ${formatDateTime(promotionRequest.created_at)} — waiting for coach review.`
                    : 'Want coach feedback on moving up to Intermediate? Review the requirements and request feedback from coaches.'}
                </p>
                <a
                  href={routeHref ? routeHref('requirements') : '../requirements/'}
                  onClick={(e) => {
                    if (
                      !onNavigate ||
                      e.metaKey ||
                      e.ctrlKey ||
                      e.shiftKey ||
                      e.altKey ||
                      e.button !== 0
                    ) {
                      return;
                    }
                    e.preventDefault();
                    onNavigate('requirements');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200 underline underline-offset-2 mt-1.5"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  View Intermediate Clinic Requirements
                </a>
              </div>

              {hasPendingPromo ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/15 px-3.5 py-2 text-xs font-semibold text-violet-200 shrink-0">
                  <Clock className="w-3.5 h-3.5" />
                  Feedback Requested
                </span>
              ) : (
                !showPromoForm && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowPromoForm(true);
                      setPromoFeedback(null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/45 bg-violet-500/15 px-3.5 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/25 transition shrink-0"
                  >
                    <MessageSquareText className="w-4 h-4" />
                    Request Feedback
                  </button>
                )
              )}
            </div>

            {showPromoForm && !hasPendingPromo && (
              <form
                onSubmit={handleRequestPromotion}
                className="rounded-xl border border-violet-500/30 bg-slate-950/70 p-4 space-y-3"
              >
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Optional Note for Coaches
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={promoNote}
                    onChange={(e) => setPromoNote(e.target.value)}
                    placeholder="e.g. Experience level, positions you play, or anything you'd like feedback on..."
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={submittingPromo}
                    onClick={() => {
                      setShowPromoForm(false);
                      setPromoNote('');
                    }}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingPromo}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-violet-400 disabled:opacity-50 transition"
                  >
                    <MessageSquareText className="w-3.5 h-3.5" />
                    {submittingPromo ? 'Submitting...' : 'Submit Request'}
                  </button>
                </div>
              </form>
            )}

            {promoFeedback && (
              <p
                className={`text-xs ${
                  promoFeedback.type === 'error' ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {promoFeedback.text}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Admin / Coach Notes */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <MessageSquareText className="w-5 h-5 text-cyan-400" />
            Coach &amp; Admin Notes ({notes.length})
          </h2>
        </div>

        {notes.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-6 text-center text-sm text-slate-500">
            No coach or admin notes on your profile yet.
          </div>
        ) : (
          <div className="space-y-3">
            {notes.map((n) => (
              <div
                key={n.id}
                className="rounded-xl border border-cyan-500/20 bg-slate-950/70 p-4 space-y-2"
              >
                <p className="text-sm text-slate-100 whitespace-pre-wrap leading-relaxed">
                  {n.note}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>{formatDateTime(n.created_at)}</span>
                  {(n.author_name || n.author_email) && (
                    <span>From {n.author_name || n.author_email}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Session History */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <Calendar className="w-5 h-5 text-emerald-400" />
            Session History ({combinedHistory.length})
          </h2>

          <div className="flex items-center gap-1.5">
            {['all', 'clinic', 'opengym'].map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setHistoryFilter(tab)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  historyFilter === tab
                    ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                    : 'border border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab === 'all' ? 'All' : tab === 'clinic' ? 'Clinic' : 'Open Gym'}
              </button>
            ))}
          </div>
        </div>

        {combinedHistory.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-8 text-center text-sm text-slate-500">
            No sessions recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
            {combinedHistory.map((item) => {
              const rowKey = `${item.type}-${item.id}`;
              const badge = statusBadge(item.status, item.waitlist_order);
              const sessionMatches = getMatchesForSession(item);
              const canExpand = item.type === 'opengym' && sessionMatches.length > 0;
              const isExpanded = Boolean(expandedSessions[rowKey]);

              let wins = 0;
              let losses = 0;
              let ties = 0;
              for (const m of sessionMatches) {
                const myScore = m.my_team === 'a' ? Number(m.score_a) : Number(m.score_b);
                const oppScore = m.my_team === 'a' ? Number(m.score_b) : Number(m.score_a);
                if (myScore > oppScore) wins += 1;
                else if (myScore < oppScore) losses += 1;
                else ties += 1;
              }
              const recordLabel = ties > 0 ? `${wins}–${losses}–${ties}` : `${wins}–${losses}`;

              return (
                <div key={rowKey}>
                  <div
                    role={canExpand ? 'button' : undefined}
                    tabIndex={canExpand ? 0 : undefined}
                    aria-expanded={canExpand ? isExpanded : undefined}
                    onClick={canExpand ? () => toggleSessionExpanded(rowKey) : undefined}
                    onKeyDown={
                      canExpand
                        ? (e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleSessionExpanded(rowKey);
                            }
                          }
                        : undefined
                    }
                    className={`p-4 flex flex-wrap items-center justify-between gap-3 ${
                      canExpand
                        ? 'cursor-pointer hover:bg-slate-900/70 transition select-none'
                        : ''
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-white">{item.title}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider border ${
                            item.type === 'clinic'
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                              : 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                          }`}
                        >
                          {item.type === 'clinic' ? 'Clinic' : 'Open Gym'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-500" />
                          {formatSessionDate(item.session_date)}
                        </span>
                        {item.event_time && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-slate-500" />
                            {item.event_time}
                          </span>
                        )}
                        {item.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-500" />
                            {item.location}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canExpand && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-200">
                          <Trophy className="w-3.5 h-3.5 text-amber-400" />
                          {sessionMatches.length}{' '}
                          {sessionMatches.length === 1 ? 'match' : 'matches'} · {recordLabel}
                        </span>
                      )}

                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${badge.cls}`}
                      >
                        {item.status === 'confirmed' || item.status === 'selected' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : item.status === 'lottery_pending' ? (
                          <Ticket className="w-3.5 h-3.5" />
                        ) : null}
                        {badge.label}
                      </span>

                      {canExpand && (
                        <span className="text-slate-400 ml-0.5">
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  {canExpand && isExpanded && (
                    <div className="border-t border-slate-800/80 bg-slate-900/50 px-4 py-4 space-y-3">
                      <div className="flex items-center justify-between text-xs text-slate-400">
                        <span className="font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                          <Trophy className="w-3.5 h-3.5 text-amber-400" />
                          Your Matches ({sessionMatches.length})
                        </span>
                        <span>Record: {recordLabel}</span>
                      </div>

                      <div className="space-y-3">
                        {sessionMatches.map((m, idx) => {
                          const scoreA = Number(m.score_a);
                          const scoreB = Number(m.score_b);
                          const myScore = m.my_team === 'a' ? scoreA : scoreB;
                          const oppScore = m.my_team === 'a' ? scoreB : scoreA;
                          const outcome =
                            myScore > oppScore ? 'win' : myScore < oppScore ? 'loss' : 'tie';
                          const teamAPlayers = Array.isArray(m.team_a_players)
                            ? m.team_a_players
                            : [];
                          const teamBPlayers = Array.isArray(m.team_b_players)
                            ? m.team_b_players
                            : [];

                          return (
                            <div
                              key={m.id || idx}
                              className="rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 space-y-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                    Match {idx + 1}
                                  </span>
                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                      outcome === 'win'
                                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                        : outcome === 'loss'
                                          ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                                          : 'border-slate-700 bg-slate-800 text-slate-300'
                                    }`}
                                  >
                                    {outcome === 'win'
                                      ? 'Win'
                                      : outcome === 'loss'
                                        ? 'Loss'
                                        : 'Tie'}
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 text-sm font-semibold">
                                  <span
                                    className={
                                      m.my_team === 'a' ? 'text-cyan-300' : 'text-slate-300'
                                    }
                                  >
                                    Team {m.team_a}
                                  </span>
                                  <span className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-0.5 font-mono text-white">
                                    <span
                                      className={
                                        scoreA > scoreB ? 'text-emerald-300' : 'text-slate-300'
                                      }
                                    >
                                      {scoreA}
                                    </span>
                                    <span className="text-slate-500 mx-1.5">–</span>
                                    <span
                                      className={
                                        scoreB > scoreA ? 'text-emerald-300' : 'text-slate-300'
                                      }
                                    >
                                      {scoreB}
                                    </span>
                                  </span>
                                  <span
                                    className={
                                      m.my_team === 'b' ? 'text-cyan-300' : 'text-slate-300'
                                    }
                                  >
                                    Team {m.team_b}
                                  </span>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                {[
                                  {
                                    side: 'a',
                                    teamNum: m.team_a,
                                    players: teamAPlayers,
                                  },
                                  {
                                    side: 'b',
                                    teamNum: m.team_b,
                                    players: teamBPlayers,
                                  },
                                ].map((team) => {
                                  const isMyTeam = m.my_team === team.side;
                                  return (
                                    <div
                                      key={team.side}
                                      className={`rounded-lg border p-2.5 space-y-1.5 ${
                                        isMyTeam
                                          ? 'border-cyan-500/35 bg-cyan-500/5'
                                          : 'border-slate-800/80 bg-slate-900/50'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between text-[11px] font-semibold">
                                        <span
                                          className={`inline-flex items-center gap-1 ${
                                            isMyTeam ? 'text-cyan-300' : 'text-slate-300'
                                          }`}
                                        >
                                          <Users className="w-3 h-3" />
                                          Team {team.teamNum}
                                        </span>
                                        {isMyTeam && (
                                          <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] text-cyan-200">
                                            Your Team
                                          </span>
                                        )}
                                      </div>

                                      <div className="flex flex-wrap gap-1.5">
                                        {team.players.map((pl, pIdx) => (
                                          <span
                                            key={pIdx}
                                            className={`rounded-md px-2 py-0.5 text-xs ${
                                              pl.is_me
                                                ? 'bg-emerald-500/20 border border-emerald-500/40 font-semibold text-emerald-200'
                                                : 'bg-slate-800/80 text-slate-200'
                                            }`}
                                          >
                                            {pl.name}
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Danger Zone: Delete Profile */}
      <div className="rounded-2xl border border-rose-500/25 bg-slate-900/60 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-rose-200 flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-rose-400" />
              Delete My Profile
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Permanently delete your player profile, active sign-ups, pity tickets, ratings,
              and session history. This cannot be undone.
            </p>
          </div>

          {!showDeleteConfirm && (
            <button
              type="button"
              onClick={() => {
                setShowDeleteConfirm(true);
                setDeleteConfirmText('');
                setDeleteError('');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete My Profile
            </button>
          )}
        </div>

        {showDeleteConfirm && (
          <form
            onSubmit={handleDeleteAccount}
            className="rounded-xl border border-rose-500/40 bg-rose-950/25 p-4 space-y-3"
          >
            <p className="text-xs text-rose-200">
              Type <strong className="font-mono text-white">DELETE</strong> below to permanently
              remove your player profile and sign out.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => {
                  setDeleteConfirmText(e.target.value);
                  setDeleteError('');
                }}
                placeholder="Type DELETE"
                className="w-44 rounded-lg border border-rose-500/40 bg-slate-950 px-3 py-1.5 text-xs font-mono text-white placeholder-slate-500 focus:border-rose-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={
                  deletingAccount || deleteConfirmText.trim().toUpperCase() !== 'DELETE'
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {deletingAccount ? 'Deleting...' : 'Confirm Permanent Delete'}
              </button>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteConfirmText('');
                  setDeleteError('');
                }}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 transition"
              >
                Cancel
              </button>
            </div>
            {deleteError && <p className="text-xs text-rose-300">{deleteError}</p>}
          </form>
        )}
      </div>
    </div>
  );
}
