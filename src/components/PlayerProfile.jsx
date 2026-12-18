import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  Bell,
  BellOff,
  BellRing,
  Lock,
  Sparkles,
  ArrowDown,
  Smartphone,
  Settings,
  HelpCircle,
  Reply,
  Star,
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
import {
  getCurrentPushSubscription,
  getNotificationPermission,
  isIosDevice,
  isPushSupported,
  isStandalonePwa,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush,
} from '../lib/pushNotifications';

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

const PROFILE_TABS = new Set(['history', 'feedback', 'settings']);

function getProfileTabFromUrl() {
  if (typeof window === 'undefined') return 'history';
  const raw = new URLSearchParams(window.location.search).get('tab');
  const tab = raw === 'notifications' ? 'settings' : raw;
  return tab && PROFILE_TABS.has(tab) ? tab : 'history';
}

export default function PlayerProfile({
  store,
  onSignOut,
  onAccountDeleted,
  onNameUpdated,
  onPromotionAcknowledged,
  onNavigate,
  routeHref,
}) {
  const [profile, setProfile] = useState(null);
  const [openGymMatches, setOpenGymMatches] = useState([]);
  const [expandedSessions, setExpandedSessions] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState(getProfileTabFromUrl); // history | feedback | notifications
  const [historyFilter, setHistoryFilter] = useState('all'); // all | clinic | opengym
  const tabsSectionRef = useRef(null);

  const selectTab = useCallback((nextTab) => {
    const safeTab = PROFILE_TABS.has(nextTab) ? nextTab : 'history';
    setActiveTab(safeTab);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (safeTab === 'history') {
        params.delete('tab');
      } else {
        params.set('tab', safeTab);
      }
      const query = params.toString();
      const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setActiveTab(getProfileTabFromUrl());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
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

  // Optional player background fields (How did you hear about clinic / Volleyball skill level)
  const [heardAboutDraft, setHeardAboutDraft] = useState('');
  const [selfSkillDraft, setSelfSkillDraft] = useState('');
  const [savingIntake, setSavingIntake] = useState(false);
  const [intakeFeedback, setIntakeFeedback] = useState(null);
  const [showHeardAboutHelp, setShowHeardAboutHelp] = useState(false);
  const [showSelfSkillHelp, setShowSelfSkillHelp] = useState(false);

  // Promotion notice & notification settings state
  const [showPromotionBanner, setShowPromotionBanner] = useState(false);
  const [highlightIntermediateNotif, setHighlightIntermediateNotif] = useState(false);
  const promoAcknowledgedRef = useRef(false);
  const intermediateNotifRowRef = useRef(null);
  const [savingNotifKey, setSavingNotifKey] = useState('');
  const [notifFeedback, setNotifFeedback] = useState(null);
  const [pushSupported] = useState(() => isPushSupported());
  const [pushPermission, setPushPermission] = useState(() => getNotificationPermission());
  const [browserPushEndpoint, setBrowserPushEndpoint] = useState(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState(null);
  const needsIosInstall = useMemo(() => isIosDevice() && !isStandalonePwa(), []);

  const devicePushSubscribed = useMemo(() => {
    if (!browserPushEndpoint) return false;
    const myEndpoints = profile?.notification_preferences?.push_endpoints;
    if (!Array.isArray(myEndpoints)) return false;
    return myEndpoints.includes(browserPushEndpoint);
  }, [browserPushEndpoint, profile]);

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
        setHeardAboutDraft(data?.player?.heard_about_clinic || '');
        setSelfSkillDraft(data?.player?.self_reported_skill || '');
        setOpenGymMatches(
          matchesRes?.ok && Array.isArray(matchesRes.matches) ? matchesRes.matches : []
        );
        if (data?.player?.has_unseen_promotion && !promoAcknowledgedRef.current) {
          promoAcknowledgedRef.current = true;
          setShowPromotionBanner(true);
          store
            .acknowledgeMyPromotion?.()
            .then(() => {
              if (onPromotionAcknowledged) onPromotionAcknowledged();
            })
            .catch(() => {});
        }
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

  useEffect(() => {
    let active = true;
    if (!pushSupported) return undefined;
    setPushPermission(getNotificationPermission());
    getCurrentPushSubscription()
      .then((sub) => {
        if (active) setBrowserPushEndpoint(sub?.endpoint || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pushSupported]);

  const handleToggleNotificationPref = async (key, nextValue) => {
    setNotifFeedback(null);
    setSavingNotifKey(key);
    try {
      const res = await store.updateMyNotificationPreferences({ [key]: nextValue });
      if (!res?.ok) {
        setNotifFeedback({
          type: 'error',
          text: res?.error || 'Could not save notification setting.',
        });
      } else {
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                notification_preferences: res.notification_preferences,
              }
            : prev
        );
      }
    } catch (err) {
      setNotifFeedback({
        type: 'error',
        text: err.message || 'Failed to update notification setting.',
      });
    } finally {
      setSavingNotifKey('');
    }
  };

  const handleEnableDevicePush = async () => {
    setPushFeedback(null);
    setPushBusy(true);
    try {
      const sub = await subscribeBrowserToPush();
      const res = await store.saveMyPushSubscription(sub);
      if (!res?.ok) {
        throw new Error(res?.error || 'Could not save device subscription.');
      }
      setBrowserPushEndpoint(sub.endpoint);
      setPushPermission(getNotificationPermission());
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              notification_preferences: res.notification_preferences,
            }
          : prev
      );
      setPushFeedback({
        type: 'success',
        text: 'Push notifications enabled on this device!',
      });
    } catch (err) {
      setPushPermission(getNotificationPermission());
      setPushFeedback({
        type: 'error',
        text: err.message || 'Could not enable push notifications.',
      });
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisableDevicePush = async () => {
    setPushFeedback(null);
    setPushBusy(true);
    try {
      const endpoint = await unsubscribeBrowserFromPush();
      if (endpoint) {
        const res = await store.deleteMyPushSubscription(endpoint);
        if (res?.ok) {
          setProfile((prev) =>
            prev
              ? {
                  ...prev,
                  notification_preferences: res.notification_preferences,
                }
              : prev
          );
        }
      }
      setBrowserPushEndpoint(null);
      setPushFeedback({
        type: 'success',
        text: 'Push notifications disabled on this device.',
      });
    } catch (err) {
      setPushFeedback({
        type: 'error',
        text: err.message || 'Could not disable push notifications.',
      });
    } finally {
      setPushBusy(false);
    }
  };

  const scrollToTabs = () => {
    requestAnimationFrame(() => {
      tabsSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    });
  };

  const goToFeedbackTab = () => {
    selectTab('feedback');
    scrollToTabs();
  };

  const goToHistoryTab = (filter = 'all') => {
    setHistoryFilter(filter);
    selectTab('history');
    scrollToTabs();
  };

  const scrollToIntermediateNotif = () => {
    selectTab('settings');
    setHighlightIntermediateNotif(true);
    setTimeout(() => {
      intermediateNotifRowRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 60);
    setTimeout(() => setHighlightIntermediateNotif(false), 3500);
  };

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

  const saveRankedPositions = async (nextPositions) => {
    setPositionFeedback(null);
    setSavingPosition(true);
    try {
      const res = await store.updateMyPreferredPositions(nextPositions);
      if (!res?.ok) {
        setPositionFeedback({
          type: 'error',
          text: res?.error || 'Could not update preferred positions.',
        });
      } else {
        const saved = Array.isArray(res.preferred_positions)
          ? res.preferred_positions
          : res.preferred_position
            ? [res.preferred_position]
            : [];
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                player: {
                  ...prev.player,
                  preferred_position: res.preferred_position || null,
                  preferred_positions: saved,
                },
              }
            : prev
        );
        setPositionFeedback({
          type: 'success',
          text:
            saved.length > 0
              ? `Saved position preferences: ${saved.map((p, i) => `#${i + 1} ${p}`).join(', ')}.`
              : 'Preferred positions cleared.',
        });
      }
    } catch (err) {
      setPositionFeedback({
        type: 'error',
        text: err.message || 'Failed to update preferred positions.',
      });
    } finally {
      setSavingPosition(false);
    }
  };

  const getPlayerRankedPositions = (pl) => {
    if (Array.isArray(pl?.preferred_positions) && pl.preferred_positions.length > 0) {
      return pl.preferred_positions;
    }
    return pl?.preferred_position ? [pl.preferred_position] : [];
  };

  const handleTogglePosition = (pos) => {
    const current = getPlayerRankedPositions(profile?.player);
    if (pos === 'No Preference') {
      if (current.length > 0) saveRankedPositions([]);
      return;
    }
    const idx = current.indexOf(pos);
    const next =
      idx >= 0 ? current.filter((p) => p !== pos) : [...current, pos];
    saveRankedPositions(next);
  };

  const handleMovePositionRank = (index, delta) => {
    const current = getPlayerRankedPositions(profile?.player);
    const target = index + delta;
    if (target < 0 || target >= current.length) return;
    const next = [...current];
    [next[index], next[target]] = [next[target], next[index]];
    saveRankedPositions(next);
  };

  const handleSaveIntake = async (e) => {
    e.preventDefault();
    setIntakeFeedback(null);
    setSavingIntake(true);
    try {
      const res = await store.updateMyOnboardingInfo({
        name: null,
        heardAbout: heardAboutDraft,
        selfSkill: selfSkillDraft,
        markComplete: true,
      });
      if (!res?.ok) {
        setIntakeFeedback({
          type: 'error',
          text: res?.error || 'Could not save player info.',
        });
      } else {
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                player: {
                  ...prev.player,
                  heard_about_clinic: res.heard_about_clinic || null,
                  self_reported_skill: res.self_reported_skill || null,
                },
              }
            : prev
        );
        setIntakeFeedback({
          type: 'success',
          text: 'Saved!',
        });
      }
    } catch (err) {
      setIntakeFeedback({
        type: 'error',
        text: err.message || 'Failed to save player info.',
      });
    } finally {
      setSavingIntake(false);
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
  const feedbackSubmissions = profile?.feedback_submissions || [];
  const promotionRequest = profile?.promotion_request || null;
  const notifPrefs = profile?.notification_preferences || null;
  const isBeginner = (player.skill_level || 'Beginner') !== 'Intermediate';
  const hasPendingPromo = promotionRequest?.status === 'pending';
  const nameNeedsAttention = isNameIncomplete(player.name);

  const notificationOptions = [
    {
      key: 'beginner_clinic_signup',
      label: 'Beginner Clinic Sign-Up',
      description: 'Notify when a Beginner Clinic opens for sign-up.',
      enabled: Boolean(notifPrefs?.beginner_clinic_signup),
      editable: true,
    },
    {
      key: 'beginner_clinic_lottery_results',
      label: 'Beginner Clinic Lottery Results',
      description:
        'Notify when Beginner Clinic lottery results are posted (only if you entered the lottery).',
      enabled: Boolean(notifPrefs?.beginner_clinic_lottery_results ?? true),
      editable: Boolean(notifPrefs?.can_edit_beginner_clinic_lottery_results),
    },
    {
      key: 'intermediate_clinic_signup',
      label: 'Intermediate Clinic',
      description: 'Notify when an Intermediate Clinic opens for sign-up.',
      enabled: Boolean(notifPrefs?.intermediate_clinic_signup),
      editable: true,
      isIntermediateClinicOption: true,
    },
    {
      key: 'opengym_signup',
      label: 'Open Gym Sign-Up',
      description: 'Notify when an Open Gym session opens for sign-up.',
      enabled: Boolean(notifPrefs?.opengym_signup),
      editable: true,
    },
    {
      key: 'opengym_lottery_results',
      label: 'Open Gym Lottery Results',
      description:
        'Notify when Open Gym lottery results are posted (only if you entered the lottery).',
      enabled: Boolean(notifPrefs?.opengym_lottery_results ?? true),
      editable: true,
    },
    {
      key: 'feedback_results',
      label: 'Feedback Results',
      description:
        'Notify when coaches add a profile note, respond to your feedback request, or promote you to Intermediate.',
      enabled: Boolean(notifPrefs?.feedback_results ?? true),
      editable: true,
    },
  ];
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
      {/* Congratulations on Promotion to Intermediate Banner */}
      {showPromotionBanner && !isBeginner && (
        <div className="relative rounded-2xl border border-violet-400/50 bg-gradient-to-br from-violet-500/20 via-slate-900/90 to-emerald-500/15 p-5 shadow-xl space-y-3">
          <button
            type="button"
            onClick={() => setShowPromotionBanner(false)}
            aria-label="Dismiss promotion message"
            className="absolute top-3.5 right-3.5 rounded-lg p-1 text-slate-400 hover:text-white hover:bg-slate-800/80 transition"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="flex items-start gap-3.5 pr-6">
            <div className="w-10 h-10 rounded-xl bg-violet-500/25 border border-violet-400/40 flex items-center justify-center text-violet-200 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base sm:text-lg font-bold text-white">
                Congratulations on being promoted to Intermediate!
              </h2>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                You&apos;ve officially moved up to <strong className="text-violet-200">Intermediate</strong>.
                You can now sign up for Intermediate Clinics and customize your{' '}
                <strong className="text-emerald-200">Intermediate Clinic</strong> notification
                preference below (enabled by default for Intermediate players).
              </p>
              <div className="pt-1 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={scrollToIntermediateNotif}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-violet-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-400 transition"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  Intermediate Clinic Notification Setting
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowPromotionBanner(false)}
                  className="rounded-xl border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition"
                >
                  Got it
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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
                  <button
                    type="button"
                    onClick={goToFeedbackTab}
                    title="View skill level feedback and coach notes"
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-semibold border cursor-pointer transition hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 ${
                      player.skill_level === 'Intermediate'
                        ? 'bg-violet-500/15 border-violet-500/30 text-violet-300'
                        : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    }`}
                  >
                    <Award className="w-3.5 h-3.5" />
                    {player.skill_level || 'Beginner'}
                  </button>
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
          <button
            type="button"
            onClick={goToFeedbackTab}
            title="View skill level feedback and coach notes"
            className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-left cursor-pointer transition hover:border-violet-500/40 hover:bg-slate-900/80 focus:outline-none focus:ring-2 focus:ring-violet-500/40"
          >
            <div className="text-[11px] text-slate-400">Skill Level</div>
            <div className="text-lg font-bold text-white mt-0.5">
              {player.skill_level || 'Beginner'}
            </div>
          </button>
          <button
            type="button"
            onClick={() => goToHistoryTab('clinic')}
            title="View clinic session history"
            className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-left cursor-pointer transition hover:border-emerald-500/40 hover:bg-slate-900/80 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          >
            <div className="text-[11px] text-slate-400">Clinics Attended</div>
            <div className="text-lg font-bold text-emerald-300 mt-0.5">{clinicCount}</div>
          </button>
          <button
            type="button"
            onClick={() => goToHistoryTab('opengym')}
            title="View open gym session history"
            className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-left cursor-pointer transition hover:border-cyan-500/40 hover:bg-slate-900/80 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
          >
            <div className="text-[11px] text-slate-400">Open Gyms Attended</div>
            <div className="text-lg font-bold text-cyan-300 mt-0.5">{openGymCount}</div>
          </button>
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

        {/* Preferred Positions (Ranked) Selector */}
        {(() => {
          const rankedPositions = getPlayerRankedPositions(player);
          const ordinals = ['1st', '2nd', '3rd', '4th', '5th'];
          return (
            <div className="mt-5 pt-4 border-t border-slate-800/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Preferred Positions (Ranked)
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Tap positions in order of preference (1st choice, 2nd choice, etc.). Tap again to
                    remove.
                  </p>
                </div>
                {rankedPositions.length > 0 && (
                  <button
                    type="button"
                    disabled={savingPosition}
                    onClick={() => handleTogglePosition('No Preference')}
                    className="text-[11px] font-medium text-slate-400 hover:text-slate-200 underline underline-offset-2 disabled:opacity-50"
                  >
                    Clear all
                  </button>
                )}
              </div>

              {rankedPositions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {rankedPositions.map((pos, idx) => (
                    <div
                      key={pos}
                      className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1 text-xs font-semibold ${
                        idx === 0
                          ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                          : 'bg-slate-800/90 border-slate-700 text-slate-200'
                      }`}
                    >
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                          idx === 0
                            ? 'bg-cyan-400/25 text-cyan-100'
                            : 'bg-slate-900 text-slate-400'
                        }`}
                      >
                        {ordinals[idx] || `#${idx + 1}`}
                      </span>
                      <span>{pos}</span>
                      {rankedPositions.length > 1 && (
                        <div className="flex items-center ml-0.5">
                          <button
                            type="button"
                            disabled={savingPosition || idx === 0}
                            onClick={() => handleMovePositionRank(idx, -1)}
                            title="Move higher"
                            className="p-0.5 text-slate-400 hover:text-white disabled:opacity-25 transition"
                          >
                            <ChevronUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={savingPosition || idx === rankedPositions.length - 1}
                            onClick={() => handleMovePositionRank(idx, 1)}
                            title="Move lower"
                            className="p-0.5 text-slate-400 hover:text-white disabled:opacity-25 transition"
                          >
                            <ChevronDown className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={savingPosition}
                        onClick={() => handleTogglePosition(pos)}
                        title={`Remove ${pos}`}
                        className="p-0.5 text-slate-400 hover:text-rose-300 disabled:opacity-25 transition"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {['No Preference', ...VOLLEYBALL_POSITIONS].map((pos) => {
                  const rankIdx = pos === 'No Preference' ? -1 : rankedPositions.indexOf(pos);
                  const isSelected =
                    pos === 'No Preference' ? rankedPositions.length === 0 : rankIdx >= 0;
                  return (
                    <button
                      key={pos}
                      type="button"
                      disabled={savingPosition}
                      onClick={() => handleTogglePosition(pos)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold border transition disabled:opacity-50 ${
                        isSelected
                          ? rankIdx === 0 || pos === 'No Preference'
                            ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                            : 'bg-cyan-500/10 border-cyan-500/35 text-cyan-200/90'
                          : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      {rankIdx >= 0 && (
                        <span className="rounded bg-cyan-400/20 px-1 py-0.2 text-[10px] font-bold text-cyan-200">
                          #{rankIdx + 1}
                        </span>
                      )}
                      <span>{pos}</span>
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
          );
        })()}

        {/* Optional Player Background Fields */}
        {(() => {
          const intakeDirty =
            heardAboutDraft.trim() !== (player.heard_about_clinic || '').trim() ||
            selfSkillDraft.trim() !== (player.self_reported_skill || '').trim();
          return (
            <form
              onSubmit={handleSaveIntake}
              className="mt-5 pt-4 border-t border-slate-800/80 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Volleyball Background (Optional)
                </span>
                <button
                  type="submit"
                  disabled={savingIntake || !intakeDirty}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed transition"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingIntake ? 'Saving...' : 'Save'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <label
                      htmlFor="profile-heard-about"
                      className="text-xs font-medium text-slate-300"
                    >
                      How did you hear about clinic?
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
                      Helps the organizers out. If someone invited you we can try to get you on the
                      same teams.
                    </p>
                  )}
                  <input
                    id="profile-heard-about"
                    type="text"
                    maxLength={200}
                    value={heardAboutDraft}
                    onChange={(e) => {
                      setHeardAboutDraft(e.target.value);
                      if (intakeFeedback) setIntakeFeedback(null);
                    }}
                    placeholder="e.g. Friend (name), Instagram, church..."
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <label
                      htmlFor="profile-self-skill"
                      className="text-xs font-medium text-slate-300"
                    >
                      What is your volleyball skill level?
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
                      e.g. beginner, high school experience, C/B/BB. Helps us balance teams if we
                      don&apos;t already know you!
                    </p>
                  )}
                  <input
                    id="profile-self-skill"
                    type="text"
                    maxLength={200}
                    value={selfSkillDraft}
                    onChange={(e) => {
                      setSelfSkillDraft(e.target.value);
                      if (intakeFeedback) setIntakeFeedback(null);
                    }}
                    placeholder="e.g. Beginner, HS experience, C/B/BB..."
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {intakeFeedback && (
                <p
                  className={`text-xs ${
                    intakeFeedback.type === 'error' ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {intakeFeedback.text}
                </p>
              )}
            </form>
          );
        })()}
      </div>

      {/* Profile Section Tabs */}
      <div
        ref={tabsSectionRef}
        role="tablist"
        aria-label="Profile sections"
        className="scroll-mt-4 grid grid-cols-3 gap-1.5 rounded-2xl border border-slate-800 bg-slate-900/80 p-1.5"
      >
        {[
          {
            id: 'history',
            label: 'Session History',
            shortLabel: 'History',
            icon: Calendar,
          },
          {
            id: 'feedback',
            label: 'Feedback',
            shortLabel: 'Feedback',
            icon: MessageSquareText,
            badge: notes.length > 0 ? notes.length : null,
          },
          {
            id: 'settings',
            label: 'Settings',
            shortLabel: 'Settings',
            icon: Settings,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => selectTab(tab.id)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2.5 text-xs sm:text-sm font-semibold transition cursor-pointer ${
                isActive
                  ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 shadow-sm'
                  : 'border border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate hidden sm:inline">{tab.label}</span>
              <span className="truncate sm:hidden">{tab.shortLabel}</span>
              {tab.badge != null && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                    isActive
                      ? 'bg-cyan-400/20 text-cyan-100'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Session History */}
      {activeTab === 'history' && (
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
      )}

      {/* Tab 2: Feedback (Coach Feedback Request + Clinic Feedback Form Link + Coach & Admin Notes) */}
      {activeTab === 'feedback' && (
        <div className="space-y-6">
          {/* Coach Feedback Request (available to both Beginner & Intermediate players) */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                  <Award className="w-5 h-5 text-violet-400" />
                  {isBeginner ? 'Skill Level Progression & Coach Feedback' : 'Request Coach Feedback'}
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  {hasPendingPromo
                    ? `Requested ${formatDateTime(promotionRequest.created_at)} — waiting for coach review.`
                    : isBeginner
                      ? 'Want coach feedback on moving up to Intermediate? Review the requirements and request feedback from coaches.'
                      : 'Want personalized coaching feedback on your game? Request feedback and coaches will leave a note on your profile.'}
                </p>
                {isBeginner && (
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
                )}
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
                    Request Coach Feedback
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
                    placeholder={
                      isBeginner
                        ? "e.g. Experience level, positions you play, or anything you'd like feedback on..."
                        : "e.g. Skills, rotations, or specific areas you'd like coach feedback on..."
                    }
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

            {/* Link to Clinic Feedback Form (for giving feedback to organizers/coaches) */}
            <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-400">
                Have feedback or suggestions for the clinic organizers?
              </span>
              <a
                href={routeHref ? routeHref('feedback') : '../feedback/'}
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
                  onNavigate('feedback');
                }}
                className="inline-flex items-center gap-1.5 font-semibold text-cyan-300 hover:text-cyan-200 underline underline-offset-2 transition"
              >
                <MessageSquareText className="w-3.5 h-3.5" />
                Open Clinic Feedback Form
              </a>
            </div>
          </div>

          {/* Submitted Clinic Feedback & Organizer Replies */}
          {feedbackSubmissions.length > 0 && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                  <Reply className="w-5 h-5 text-violet-400" />
                  Your Clinic Feedback &amp; Replies ({feedbackSubmissions.length})
                </h2>
              </div>

              <div className="space-y-3">
                {feedbackSubmissions.map((fb) => {
                  const categoryLabel =
                    {
                      general: 'General',
                      drills: 'Drills & Coaching',
                      format: 'Sign-Up & Format',
                      website: 'Website / App',
                      other: 'Other',
                    }[fb.category] || 'General';
                  return (
                    <div
                      key={fb.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-violet-500/30 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-violet-200">
                            {categoryLabel}
                          </span>
                          {typeof fb.rating === 'number' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                              {fb.rating}/5
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-500">
                          {formatDateTime(fb.created_at)}
                        </span>
                      </div>

                      <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {fb.message}
                      </p>

                      {fb.admin_reply ? (
                        <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/30 p-3.5 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-cyan-300 inline-flex items-center gap-1">
                              <Reply className="w-3 h-3" />
                              Reply from {fb.replied_by_name || 'Organizer'}
                            </span>
                            {fb.replied_at && (
                              <span className="text-slate-400">
                                {formatDateTime(fb.replied_at)}
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-slate-100 whitespace-pre-wrap leading-relaxed">
                            {fb.admin_reply}
                          </p>
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-500">
                          Sent to clinic organizers · No reply yet
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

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
        </div>
      )}

      {/* Tab 3: Settings (Notification Settings + Delete Profile) */}
      {activeTab === 'settings' && (
        <div className="space-y-6">
          <div
            id="notification-settings"
            className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-5"
          >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                <Bell className="w-5 h-5 text-emerald-400" />
                Notification Settings
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Choose which push notifications you want to receive on your subscribed devices.
              </p>
            </div>
            {notifPrefs?.push_subscription_count > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                <BellRing className="w-3 h-3" />
                {notifPrefs.push_subscription_count} device
                {notifPrefs.push_subscription_count === 1 ? '' : 's'} enabled
              </span>
            )}
          </div>

          {/* Device Push Subscription Status */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2.5">
            {needsIosInstall ? (
              <div className="flex items-start gap-2.5 text-xs text-amber-200">
                <Smartphone className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-amber-100">
                    Add to Home Screen for iPhone / iPad Push Notifications
                  </p>
                  <p className="text-amber-100/80 leading-relaxed">
                    On iOS, tap <strong>Share → Add to Home Screen</strong>, then open CCUC VBall from
                    your Home Screen to enable push notifications on this device. Your preferences
                    below are still saved to your profile.
                  </p>
                </div>
              </div>
            ) : !pushSupported ? (
              <div className="flex items-start gap-2.5 text-xs text-slate-400">
                <BellOff className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <span>
                  This browser does not support Web Push notifications. Your preferences below are
                  still saved for any supported devices you sign in on.
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  {devicePushSubscribed ? (
                    <BellRing className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Bell className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="text-xs font-semibold text-white">
                      {devicePushSubscribed
                        ? 'Push notifications are enabled on this device'
                        : pushPermission === 'denied'
                          ? 'Notifications are blocked in your browser'
                          : 'Enable push notifications on this device'}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {devicePushSubscribed
                        ? 'You will receive alerts for the categories toggled on below.'
                        : pushPermission === 'denied'
                          ? 'Allow notifications for this site in your browser settings, then click Enable again.'
                          : 'Turn on browser push alerts so you get notified right away.'}
                    </p>
                  </div>
                </div>

                {devicePushSubscribed ? (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={handleDisableDevicePush}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-rose-300 hover:border-rose-500/40 disabled:opacity-50 transition shrink-0"
                  >
                    <BellOff className="w-3.5 h-3.5" />
                    {pushBusy ? 'Updating...' : 'Disable on This Device'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={handleEnableDevicePush}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition shrink-0"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    {pushBusy ? 'Enabling...' : 'Enable Push on This Device'}
                  </button>
                )}
              </div>
            )}

            {pushFeedback && (
              <p
                className={`text-xs ${
                  pushFeedback.type === 'error' ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {pushFeedback.text}
              </p>
            )}
          </div>

          {/* Per-Category Notification Toggles */}
          <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
            {notificationOptions.map((opt) => {
              const isSaving = savingNotifKey === opt.key;
              const isHighlighted =
                opt.isIntermediateClinicOption && highlightIntermediateNotif;
              return (
                <div
                  key={opt.key}
                  ref={opt.isIntermediateClinicOption ? intermediateNotifRowRef : undefined}
                  className={`px-4 py-3.5 flex items-center justify-between gap-4 transition-all ${
                    isHighlighted
                      ? 'bg-violet-500/15 ring-2 ring-inset ring-violet-400/70'
                      : ''
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-white">{opt.label}</span>
                      {!opt.editable && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800/90 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                          <Lock className="w-2.5 h-2.5" />
                          Locked
                        </span>
                      )}
                      {isHighlighted && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/50 bg-violet-500/20 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                          <Sparkles className="w-2.5 h-2.5" />
                          Unlocked for Intermediate
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400">{opt.description}</p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={opt.enabled}
                    aria-label={opt.label}
                    disabled={!opt.editable || isSaving || !notifPrefs}
                    onClick={() => handleToggleNotificationPref(opt.key, !opt.enabled)}
                    title={
                      !opt.editable
                        ? 'Only Intermediate players can change this setting'
                        : opt.enabled
                          ? `Turn off ${opt.label}`
                          : `Turn on ${opt.label}`
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                      opt.enabled
                        ? 'bg-emerald-500 border-emerald-400/60'
                        : 'bg-slate-800 border-slate-700'
                    } ${
                      !opt.editable || !notifPrefs
                        ? 'opacity-50 cursor-not-allowed'
                        : 'cursor-pointer'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        opt.enabled ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>

          {notifFeedback && (
            <p
              className={`text-xs ${
                notifFeedback.type === 'error' ? 'text-rose-300' : 'text-emerald-300'
              }`}
            >
              {notifFeedback.text}
            </p>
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
      )}
    </div>
  );
}
