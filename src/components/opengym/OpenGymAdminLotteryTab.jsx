import React, { useState, useMemo, useEffect } from 'react';
import {
  Lock,
  Unlock,
  Shuffle,
  RotateCcw,
  Plus,
  UserPlus,
  Users,
  CheckCircle2,
  Clock,
  Ban,
  Trash2,
  ArrowUpCircle,
  ArrowDownCircle,
  AlertTriangle,
  Star,
  Copy,
  UserMinus,
  Eye,
  EyeOff,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  MoreHorizontal,
  Megaphone,
} from 'lucide-react';
import {
  DEFAULT_PITY_TICKETS_GAIN,
  formatDateTime,
  formatPhone,
  formatSessionDate,
  fromDateTimeLocalValue,
  getDefaultSignupWindow,
  getFollowingThursdayISO,
  getNextThursdayISO,
  getSessionWindowState,
  isPlayerBlacklisted,
  playerLotteryWeight,
  toDateTimeLocalValue,
} from '../../lib/opengymAlgorithms';
import PlayerSelector from '../PlayerSelector';
import AdminPlayerProfileModal from '../AdminPlayerProfileModal';
import OpenGymAdminTeamsTab from './OpenGymAdminTeamsTab';
import { confirmDialog } from '../../lib/confirmDialog';

function MobileRowActionMenu({ actions = [], disabled = false }) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState(null);
  const btnRef = React.useRef(null);
  const menuRef = React.useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const onPointerDown = (e) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target) &&
        btnRef.current &&
        !btnRef.current.contains(e.target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const handleToggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = btnRef.current?.getBoundingClientRect();
    if (rect) {
      const menuHeight = actions.length * 38 + 12;
      const openUpward = rect.bottom + menuHeight > window.innerHeight - 12;
      setCoords({
        right: Math.max(12, window.innerWidth - rect.right),
        top: openUpward ? Math.max(12, rect.top - menuHeight - 6) : rect.bottom + 6,
      });
    }
    setOpen(true);
  };

  return (
    <div className="sm:hidden shrink-0">
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={handleToggle}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Player actions"
        className={`inline-flex items-center justify-center rounded-lg border p-1.5 transition disabled:opacity-50 ${
          open
            ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
            : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
        }`}
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>

      {open && coords && (
        <div
          ref={menuRef}
          role="menu"
          style={{ top: coords.top, right: coords.right }}
          className="fixed z-50 w-44 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-2xl space-y-1"
        >
          {actions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.label}
                type="button"
                role="menuitem"
                disabled={disabled}
                onClick={() => {
                  setOpen(false);
                  action.onClick();
                }}
                className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition disabled:opacity-50 ${
                  action.className || 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
                <span>{action.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const WORKFLOW_STEPS = [
  { id: 'lottery', label: '1. Lottery', phaseIndex: 0 },
  { id: 'teams', label: '2. Teams', phaseIndex: 1 },
  { id: 'scoring', label: '3. Scoring', phaseIndex: 2 },
];

function WorkflowSteps({ currentPhaseIndex, effectiveStage, onSelectStage }) {
  return (
    <div className="flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold shrink-0 whitespace-nowrap flex-wrap">
      {WORKFLOW_STEPS.map((step, idx) => {
        const isLocked = step.phaseIndex > currentPhaseIndex;
        const isViewing = effectiveStage === step.id;
        const isCompleted = step.phaseIndex < currentPhaseIndex;
        const isCurrentPhase = step.phaseIndex === currentPhaseIndex;

        const cls = isViewing
          ? step.id === 'scoring'
            ? 'border-emerald-400/70 bg-emerald-500/25 text-emerald-100 ring-1 ring-emerald-400/40'
            : 'border-cyan-400/70 bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/40'
          : isCompleted
            ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 hover:border-emerald-400/60 cursor-pointer'
            : isCurrentPhase
              ? step.id === 'scoring'
                ? 'border-emerald-400/50 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20 cursor-pointer'
                : 'border-cyan-400/50 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20 cursor-pointer'
              : 'border-slate-700 bg-slate-950 text-slate-500 cursor-not-allowed opacity-70';

        const title = isLocked
          ? 'Advance the session phase to unlock this step'
          : isViewing
            ? isCurrentPhase
              ? 'Current session phase'
              : 'Viewing previous step (session phase unchanged)'
            : isCurrentPhase
              ? 'Return to current session phase'
              : 'View this step without changing the session phase';

        return (
          <React.Fragment key={step.id}>
            {idx > 0 && <ArrowRight className="w-3 h-3 text-slate-600 shrink-0" />}
            <button
              type="button"
              disabled={isLocked}
              onClick={() => {
                if (!isLocked) onSelectStage(step.id);
              }}
              aria-current={isViewing ? 'step' : undefined}
              title={title}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 sm:px-2.5 sm:py-1 transition ${cls}`}
            >
              {isCompleted && <CheckCircle2 className="w-3 h-3 shrink-0" />}
              {isCurrentPhase && !isViewing && (
                <span className="h-1.5 w-1.5 rounded-full bg-current shrink-0" />
              )}
              <span>{step.label}</span>
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
}

function MobileWorkflowNav({
  publicVisibility,
  isLive = true,
  busy,
  hasAssignedTeams,
  onConfirmShowLottery,
  onConfirmShowTeams,
  onBackToLottery,
  onBackToTeams,
}) {
  return (
    <div className="sm:hidden flex items-center gap-1.5 shrink-0">
      {publicVisibility === 'roster' && (
        <button
          type="button"
          disabled={busy}
          title={
            isLive
              ? 'Hide lottery results on the sign-up page'
              : 'Return to Lottery step'
          }
          onClick={onBackToLottery}
          className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-50 transition whitespace-nowrap"
        >
          <ArrowLeft className="w-3 h-3 shrink-0" />
          <span>{isLive ? 'Hide Roster' : 'Back: Lottery'}</span>
        </button>
      )}

      {publicVisibility === 'teams' && (
        <button
          type="button"
          disabled={busy}
          title={
            isLive
              ? 'Hide teams on the sign-up page'
              : 'Return to Team Creation step'
          }
          onClick={onBackToTeams}
          className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-50 transition whitespace-nowrap"
        >
          <ArrowLeft className="w-3 h-3 shrink-0" />
          <span>{isLive ? 'Hide Teams' : 'Back: Teams'}</span>
        </button>
      )}

      {publicVisibility === 'hidden' && (
        <button
          type="button"
          disabled={busy}
          title={
            isLive
              ? 'Publish lottery results to the sign-up page'
              : 'Confirm roster and move to Team Creation'
          }
          onClick={onConfirmShowLottery}
          className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition shadow-sm shadow-cyan-500/20 whitespace-nowrap"
        >
          <span>{isLive ? 'Show Roster' : 'Build Teams'}</span>
          <ArrowRight className="w-3 h-3 shrink-0" />
        </button>
      )}

      {publicVisibility === 'roster' && (
        <button
          type="button"
          disabled={busy || !hasAssignedTeams}
          title={
            !hasAssignedTeams
              ? 'Assign or autobalance teams first'
              : isLive
                ? 'Publish teams to the sign-up page and open Scoring'
                : 'Confirm teams and open Scoring'
          }
          onClick={onConfirmShowTeams}
          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-sm shadow-emerald-500/20 whitespace-nowrap"
        >
          <span>{isLive ? 'Show Teams' : 'Start Scoring'}</span>
          <ArrowRight className="w-3 h-3 shrink-0" />
        </button>
      )}
    </div>
  );
}

export default function AdminLotteryTab({
  store,
  data,
  onSelectSession,
  onRefresh,
  onToast,
}) {
  const {
    sessions,
    activeSession,
    players = [],
    signups,
    droppedSignups = [],
    duplicateLogs,
  } = data;
  const [busy, setBusy] = useState(false);
  const [dropConfirmSignup, setDropConfirmSignup] = useState(null);
  const [inspectingPlayer, setInspectingPlayer] = useState(null);
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const initialDate = activeSession?.session_date
    ? getFollowingThursdayISO(activeSession.session_date)
    : getNextThursdayISO();
  const initialWindow = getDefaultSignupWindow(initialDate);
  const [newDate, setNewDate] = useState(initialDate);
  const [newEventTime, setNewEventTime] = useState('7:00-10:15pm');
  const [newLocation, setNewLocation] = useState('CCUC Chinatown');
  const [newOpensAt, setNewOpensAt] = useState(initialWindow.opensLocal);
  const [newClosesAt, setNewClosesAt] = useState(initialWindow.closesLocal);
  const [newCapacity, setNewCapacity] = useState(32);

  // Edit active session window state
  const [showWindowEditor, setShowWindowEditor] = useState(false);
  const [editOpensAt, setEditOpensAt] = useState('');
  const [editClosesAt, setEditClosesAt] = useState('');

  // Customizable pity ticket gain on lottery loss (default 5)
  const [pityGain, setPityGain] = useState(
    activeSession?.pity_tickets_gain ?? DEFAULT_PITY_TICKETS_GAIN
  );

  // Manual admin add-player state
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [addExistingPhone, setAddExistingPhone] = useState('');
  const [addName, setAddName] = useState('');
  const [addPhone, setAddPhone] = useState('');
  const [addGroupId, setAddGroupId] = useState('');
  const [addStatus, setAddStatus] = useState('selected');

  const signedUpPhones = useMemo(
    () => new Set(signups.map((s) => s.player_phone)),
    [signups]
  );

  const availableExistingPlayers = useMemo(
    () => players.filter((p) => !signedUpPhones.has(p.phone)),
    [players, signedUpPhones]
  );

  const liveSessions = useMemo(
    () => sessions.filter((s) => s.is_active),
    [sessions]
  );

  const windowState = getSessionWindowState(activeSession);
  const isEffectivelyOpen = windowState === 'open';
  const publicVisibility = activeSession?.public_visibility || 'hidden';
  const hasDrawn = Boolean(activeSession?.lottery_drawn_at);
  const isLotteryStage = !hasDrawn || publicVisibility === 'hidden';
  const currentPhase = isLotteryStage
    ? 'lottery'
    : publicVisibility === 'roster'
      ? 'teams'
      : 'scoring';
  const currentPhaseIndex =
    currentPhase === 'lottery' ? 0 : currentPhase === 'teams' ? 1 : 2;
  const [viewingStage, setViewingStage] = useState(currentPhase);

  useEffect(() => {
    setViewingStage(currentPhase);
  }, [currentPhase, activeSession?.id]);

  const effectiveStage =
    (viewingStage === 'scoring' && currentPhaseIndex < 2) ||
    (viewingStage === 'teams' && currentPhaseIndex < 1)
      ? currentPhase
      : viewingStage;

  const isDesktopViewport = () =>
    typeof window !== 'undefined' && window.innerWidth >= 640;
  const [sessionPanelOpen, setSessionPanelOpen] = useState(
    () => isLotteryStage && isDesktopViewport()
  );

  useEffect(() => {
    setSessionPanelOpen(isLotteryStage && isDesktopViewport());
  }, [isLotteryStage, activeSession?.id]);

  // Group signups by group_id for clean visual display
  const groupedStats = useMemo(() => {
    const groups = new Map();
    for (const s of signups) {
      if (!groups.has(s.group_id)) groups.set(s.group_id, []);
      groups.get(s.group_id).push(s);
    }

    const selected = signups.filter((s) => s.status === 'selected');
    const waitlisted = signups
      .filter((s) => s.status === 'waitlisted')
      .sort((a, b) => (a.waitlist_order || 999) - (b.waitlist_order || 999));

    const selectedGroupMap = new Map();
    for (const s of selected) {
      const key = s.group_id || s.id;
      if (!selectedGroupMap.has(key)) selectedGroupMap.set(key, []);
      selectedGroupMap.get(key).push(s);
    }
    const selectedGroups = Array.from(selectedGroupMap.entries())
      .map(([groupId, members]) => ({
        groupId,
        members: [...members].sort((a, b) =>
          (a.player?.name || '').localeCompare(b.player?.name || '')
        ),
      }))
      .sort(
        (a, b) =>
          b.members.length - a.members.length ||
          (a.members[0]?.player?.name || '').localeCompare(
            b.members[0]?.player?.name || ''
          )
      );

    const waitlistedGroupMap = new Map();
    for (const s of waitlisted) {
      const key = s.group_id || s.id;
      if (!waitlistedGroupMap.has(key)) waitlistedGroupMap.set(key, []);
      waitlistedGroupMap.get(key).push(s);
    }
    const waitlistedGroups = Array.from(waitlistedGroupMap.entries())
      .map(([groupId, members]) => {
        const sorted = [...members].sort(
          (a, b) => (a.waitlist_order || 999) - (b.waitlist_order || 999)
        );
        return {
          groupId,
          members: sorted,
          minOrder: sorted[0]?.waitlist_order || 999,
        };
      })
      .sort((a, b) => a.minOrder - b.minOrder);

    const pending = signups.filter((s) => s.status === 'pending');
    const blacklisted = signups.filter(
      (s) => s.status === 'blacklisted' || isPlayerBlacklisted(s.player)
    );

    const guaranteedPendingCount = pending.filter(
      (s) => s.group_is_guaranteed && !isPlayerBlacklisted(s.player)
    ).length;

    return {
      groupCount: groups.size,
      groups: Array.from(groups.entries()),
      selected,
      selectedGroups,
      waitlisted,
      waitlistedGroups,
      pending,
      blacklisted,
      guaranteedPendingCount,
    };
  }, [signups]);

  const handleCopyRoster = async () => {
    if (!activeSession) return;
    const lines = [
      `*${activeSession.title}* (${formatSessionDate(activeSession.session_date)}${
        activeSession.event_time ? ` · ${activeSession.event_time}` : ''
      })`,
      activeSession.location || 'CCUC Chinatown',
    ];

    const hasTeams = groupedStats.selected.some((s) => s.team_number);
    if (groupedStats.selected.length > 0) {
      if (hasTeams) {
        const byTeam = new Map();
        for (const s of groupedStats.selected) {
          const key = s.team_number || 0;
          if (!byTeam.has(key)) byTeam.set(key, []);
          byTeam.get(key).push(s);
        }
        const sortedTeams = Array.from(byTeam.entries()).sort((a, b) => {
          if (a[0] === 0) return 1;
          if (b[0] === 0) return -1;
          return a[0] - b[0];
        });
        for (const [teamNum, members] of sortedTeams) {
          lines.push(
            '',
            `*${teamNum ? `Team ${teamNum}` : 'Unassigned'} (${members.length}):*`,
            ...members
              .sort((a, b) => (a.player?.name || '').localeCompare(b.player?.name || ''))
              .map((s, idx) => `${idx + 1}. ${s.player?.name || 'Unknown'}`)
          );
        }
      } else {
        lines.push(
          '',
          `*Selected Players (${groupedStats.selected.length}/${activeSession.capacity || 32}):*`,
          ...groupedStats.selected
            .slice()
            .sort((a, b) => (a.player?.name || '').localeCompare(b.player?.name || ''))
            .map((s, idx) => `${idx + 1}. ${s.player?.name || 'Unknown'}`)
        );
      }
    }

    if (groupedStats.waitlisted.length > 0) {
      lines.push(
        '',
        `*Waitlist (${groupedStats.waitlisted.length}):*`,
        ...groupedStats.waitlisted.map(
          (s, idx) => `#${s.waitlist_order ?? idx + 1} ${s.player?.name || 'Unknown'}`
        )
      );
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onToast('Roster copied to clipboard!');
    } catch {
      onToast('Could not copy to clipboard.', 'error');
    }
  };

  const handleCopyAnnouncement = async () => {
    if (!activeSession || groupedStats.selected.length === 0) return;

    let weekday = 'Thursday';
    let formattedDate = activeSession.session_date || '';
    const dateParts = String(activeSession.session_date || '')
      .slice(0, 10)
      .split('-')
      .map(Number);
    if (dateParts.length === 3 && dateParts.every((n) => !Number.isNaN(n) && n > 0)) {
      const [y, m, d] = dateParts;
      const localDate = new Date(y, m - 1, d);
      weekday = localDate.toLocaleDateString('en-US', { weekday: 'long' });
      formattedDate = `${m}/${d}/${y}`;
    }

    const sortedNames = groupedStats.selected
      .slice()
      .sort((a, b) => (a.player?.name || '').localeCompare(b.player?.name || ''))
      .map((s, idx) => `${idx + 1}. ${s.player?.name || 'Unknown'}`);

    const lines = [
      `Hi Everyone! These are the people that have been selected for this ${weekday}, ${formattedDate}:`,
      '',
      ...sortedNames,
      '',
      `Doors open at 7:00PM ${weekday} for warm up (peppering & kings). Please arrive or communicate tardiness by 7:30PM at the latest! Let me know if you have any questions, thanks! 🙂`,
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onToast('Announcement copied to clipboard!');
    } catch {
      onToast('Could not copy to clipboard.', 'error');
    }
  };

  const runAction = async (fn, successMsg) => {
    setBusy(true);
    try {
      await fn();
      await onRefresh();
      if (successMsg) onToast(successMsg);
    } catch (err) {
      onToast(err.message || 'Action failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleNewDateChange = (dateStr) => {
    setNewDate(dateStr);
    const win = getDefaultSignupWindow(dateStr);
    setNewOpensAt(win.opensLocal);
    setNewClosesAt(win.closesLocal);
  };

  const createSession = async (activate = true) => {
    const opensISO = fromDateTimeLocalValue(newOpensAt);
    const closesISO = fromDateTimeLocalValue(newClosesAt);
    if (opensISO && closesISO && new Date(closesISO) <= new Date(opensISO)) {
      onToast('Close time must be after open time.', 'error');
      return;
    }
    setBusy(true);
    try {
      const created = await store.createNewSession({
        title: newTitle.trim() || 'Thursday Open Gym',
        sessionDate: newDate,
        eventTime: newEventTime.trim() || '7:00-10:15pm',
        location: newLocation.trim() || 'CCUC Chinatown',
        capacity: Number(newCapacity) || 32,
        isOpen: Boolean(activate),
        isActive: activate,
        signupOpensAt: opensISO,
        signupClosesAt: closesISO,
      });
      onSelectSession?.(created.id);
      await onRefresh(created.id);
      onToast(
        activate
          ? 'New open gym session created and set live.'
          : 'New open gym session created (not live yet).'
      );
      setShowNewForm(false);
      setNewTitle('');
      const nextThu = getFollowingThursdayISO(newDate);
      const nextWin = getDefaultSignupWindow(nextThu);
      setNewDate(nextThu);
      setNewOpensAt(nextWin.opensLocal);
      setNewClosesAt(nextWin.closesLocal);
    } catch (err) {
      onToast(err.message || 'Action failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSession = async (e) => {
    e.preventDefault();
    await createSession(true);
  };

  const handleSaveWindow = async (e) => {
    e.preventDefault();
    if (!activeSession) return;
    const opensISO = fromDateTimeLocalValue(editOpensAt);
    const closesISO = fromDateTimeLocalValue(editClosesAt);
    if (opensISO && closesISO && new Date(closesISO) <= new Date(opensISO)) {
      onToast('Close time must be after open time.', 'error');
      return;
    }
    await runAction(
      () =>
        store.updateSessionWindow(activeSession.id, {
          signupOpensAt: opensISO,
          signupClosesAt: closesISO,
        }),
      'Sign-up window updated.'
    );
    setShowWindowEditor(false);
  };

  const handleSelectExistingPlayer = (phone) => {
    setAddExistingPhone(phone);
    if (!phone) {
      setAddName('');
      setAddPhone('');
      return;
    }
    const found = players.find((p) => p.phone === phone);
    if (found) {
      setAddName(found.name);
      setAddPhone(found.phone);
    }
  };

  const handleAdminAddPlayer = async (e) => {
    e.preventDefault();
    if (!activeSession) return;
    const targetStatus = activeSession.lottery_drawn_at ? addStatus : 'pending';
    await runAction(
      () =>
        store.adminAddSignup(activeSession.id, {
          name: addName,
          phone: addPhone,
          status: targetStatus,
          groupId: !activeSession.lottery_drawn_at && addGroupId ? addGroupId : null,
        }),
      `Added ${addName.trim()} to this session (${targetStatus}).`
    );
    setAddExistingPhone('');
    setAddName('');
    setAddPhone('');
    setAddGroupId('');
  };

  const isLive = Boolean(activeSession?.is_active);
  const selectedWithTeamsCount = groupedStats.selected.filter(
    (s) => s.team_number != null
  ).length;
  const unassignedSelectedCount = groupedStats.selected.length - selectedWithTeamsCount;
  const hasAssignedTeams = selectedWithTeamsCount > 0;

  const handleConfirmShowLottery = async () => {
    if (!activeSession) return;
    if (
      await confirmDialog(
        isLive
          ? {
              title: 'Publish Lottery Results?',
              message:
                'Confirm and publish lottery results to the sign-up page? Players will immediately see who was selected and waitlisted.',
              confirmLabel: 'Show Results',
              tone: 'primary',
            }
          : {
              title: 'Confirm Roster?',
              message:
                'Confirm this roster and move to Team Creation? (This session is not live and will not appear on the sign-up page.)',
              confirmLabel: 'Continue',
              tone: 'primary',
            }
      )
    ) {
      runAction(
        () => store.setPublicVisibility(activeSession.id, 'roster'),
        isLive
          ? 'Lottery results are now live! Arrange teams below.'
          : 'Roster confirmed! Arrange teams below.'
      );
    }
  };

  const handleConfirmShowTeams = async () => {
    if (!activeSession) return;
    if (!hasAssignedTeams) {
      onToast(
        isLive
          ? 'Assign or autobalance teams before showing teams.'
          : 'Assign or autobalance teams before starting scoring.',
        'error'
      );
      return;
    }
    if (unassignedSelectedCount > 0) {
      const msg = `${unassignedSelectedCount} selected player${
        unassignedSelectedCount === 1 ? ' is' : 's are'
      } still unassigned to a team. ${
        isLive
          ? 'Confirm and show teams on the sign-up page anyway?'
          : 'Move to Scoring anyway?'
      }`;
      if (
        !(await confirmDialog({
          title: 'Unassigned Players Remaining',
          message: msg,
          confirmLabel: isLive ? 'Show Teams Anyway' : 'Start Scoring Anyway',
          tone: 'amber',
        }))
      ) {
        return;
      }
    }
    runAction(
      () => store.setPublicVisibility(activeSession.id, 'teams'),
      isLive
        ? 'Teams are now live on the sign-up page! Ready for scoring.'
        : 'Teams confirmed! Ready for scoring.'
    );
  };

  const handleBackToLottery = () => {
    if (!activeSession) return;
    runAction(
      () => store.setPublicVisibility(activeSession.id, 'hidden'),
      isLive
        ? 'Lottery results hidden on the sign-up page.'
        : 'Returned to Lottery step.'
    );
  };

  const handleBackToTeams = () => {
    if (!activeSession) return;
    runAction(
      () => store.setPublicVisibility(activeSession.id, 'roster'),
      isLive
        ? 'Teams hidden on the sign-up page (roster remains visible).'
        : 'Returned to Team Creation step.'
    );
  };

  return (
    <div className="space-y-3 sm:space-y-6">
      {/* Desktop Session Workflow Controls */}
      {activeSession && hasDrawn && (
        <div className="hidden sm:flex rounded-xl border border-cyan-500/30 bg-slate-900/90 px-4 py-2.5 items-center justify-between gap-2 overflow-x-auto flex-nowrap shadow-lg shadow-cyan-950/20">
          {/* Interactive 3-Step Indicator (click any unlocked step without changing phase) */}
          <WorkflowSteps
            currentPhaseIndex={currentPhaseIndex}
            effectiveStage={effectiveStage}
            onSelectStage={setViewingStage}
          />

          {/* Stage Transition Buttons */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 whitespace-nowrap">
            {publicVisibility === 'hidden' && (
              <button
                type="button"
                disabled={busy}
                title={
                  isLive
                    ? 'Publish lottery results to the sign-up page'
                    : 'Confirm roster and move to Team Creation'
                }
                onClick={handleConfirmShowLottery}
                className="inline-flex items-center gap-1.5 rounded-lg sm:rounded-xl bg-cyan-500 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs sm:text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition shadow-md shadow-cyan-500/20"
              >
                <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>
                  {isLive
                    ? 'Confirm and Show Lottery Results'
                    : 'Confirm Roster & Build Teams'}
                </span>
                <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              </button>
            )}

            {publicVisibility === 'roster' && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleBackToLottery}
                  title={
                    isLive
                      ? 'Go back to Lottery Results and hide roster on sign-up page'
                      : 'Return to Lottery step'
                  }
                  className="inline-flex items-center gap-1 rounded-lg sm:rounded-xl border border-violet-500/40 bg-violet-500/15 px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-50 transition"
                >
                  <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">{isLive ? 'Hide Roster' : 'Lottery'}</span>
                  <span className="hidden sm:inline">
                    {isLive ? 'Back (Hide Roster)' : 'Back to Lottery'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busy || !hasAssignedTeams}
                  title={
                    !hasAssignedTeams
                      ? 'Assign or autobalance teams first'
                      : isLive
                        ? 'Publish teams to the sign-up page and open Scoring'
                        : 'Confirm teams and open Scoring'
                  }
                  onClick={handleConfirmShowTeams}
                  className="inline-flex items-center gap-1.5 rounded-lg sm:rounded-xl bg-emerald-500 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs sm:text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-md shadow-emerald-500/20"
                >
                  <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span>
                    {isLive
                      ? 'Confirm and Show Teams'
                      : 'Confirm Teams & Start Scoring'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                </button>
              </>
            )}

            {publicVisibility === 'teams' && (
              <button
                type="button"
                disabled={busy}
                onClick={handleBackToTeams}
                title={
                  isLive
                    ? 'Go back to Team Creation and hide teams on sign-up page'
                    : 'Return to Team Creation step'
                }
                className="inline-flex items-center gap-1 rounded-lg sm:rounded-xl border border-violet-500/40 bg-violet-500/15 px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-50 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">{isLive ? 'Hide Teams' : 'Teams'}</span>
                <span className="hidden sm:inline">
                  {isLive ? 'Back to Teams (Hide Teams)' : 'Back to Teams'}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Collapsible Active Session Control Panel */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden">
        <div className="px-3.5 py-2.5 sm:px-5 sm:py-3.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSessionPanelOpen((v) => !v)}
            aria-expanded={sessionPanelOpen}
            className="flex-1 min-w-0 flex items-center gap-2 text-left hover:opacity-90 transition"
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0 flex-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 shrink-0 inline-flex items-center gap-1">
                Active Session
                {sessionPanelOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 sm:hidden" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 sm:hidden" />
                )}
              </span>
              {activeSession && (
                <span className="hidden sm:inline text-sm font-semibold text-white truncate">
                  {activeSession.title} ({formatSessionDate(activeSession.session_date)})
                </span>
              )}
              {activeSession && (
                activeSession.is_active ? (
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    Live{liveSessions.length > 1 ? ` (${liveSessions.length} active)` : ''}
                  </span>
                ) : (
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-slate-800 border border-slate-700 px-2 py-0.5 text-[11px] font-semibold text-slate-400">
                    Not Live
                  </span>
                )
              )}
              {windowState === 'open' ? (
                <span className="hidden sm:inline-block rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                  Form Open
                </span>
              ) : windowState === 'scheduled' ? (
                <span className="hidden sm:inline-block rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2 py-0.5 text-[11px] font-semibold text-cyan-300">
                  Scheduled
                </span>
              ) : (
                <span className="hidden sm:inline-block rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                  Form Closed
                </span>
              )}
              {activeSession?.lottery_drawn_at && (
                publicVisibility === 'teams' ? (
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                    {isLive && <Eye className="w-3 h-3" />}
                    {isLive ? 'Teams Public' : 'Scoring'}
                  </span>
                ) : publicVisibility === 'roster' ? (
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2 py-0.5 text-[11px] font-semibold text-cyan-300">
                    {isLive && <Eye className="w-3 h-3" />}
                    {isLive ? 'Roster Public' : 'Team Setup'}
                  </span>
                ) : (
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-violet-500/15 border border-violet-500/35 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
                    {isLive && <EyeOff className="w-3 h-3" />}
                    {isLive ? 'Results Hidden' : 'Lottery Draft'}
                  </span>
                )
              )}
            </div>
            <span className="hidden sm:inline-flex items-center gap-1 text-xs font-medium text-slate-400 shrink-0">
              <span>{sessionPanelOpen ? 'Collapse' : 'Expand'}</span>
              {sessionPanelOpen ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </span>
          </button>

          {activeSession && hasDrawn && (
            <MobileWorkflowNav
              publicVisibility={publicVisibility}
              isLive={isLive}
              busy={busy}
              hasAssignedTeams={hasAssignedTeams}
              onConfirmShowLottery={handleConfirmShowLottery}
              onConfirmShowTeams={handleConfirmShowTeams}
              onBackToLottery={handleBackToLottery}
              onBackToTeams={handleBackToTeams}
            />
          )}
        </div>

        {sessionPanelOpen && (
          <div className="px-4 pb-4 pt-3 sm:px-5 sm:pb-5 border-t border-slate-800/80 space-y-4">
            {/* Mobile Workflow Steps inside Collapsible Active Session */}
            {activeSession && hasDrawn && (
              <div className="sm:hidden pb-3 border-b border-slate-800/80 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <span>Workflow Steps</span>
                  {effectiveStage !== currentPhase && (
                    <span className="text-[10px] normal-case font-medium text-cyan-300">
                      Viewing earlier step
                    </span>
                  )}
                </div>
                <WorkflowSteps
                  currentPhaseIndex={currentPhaseIndex}
                  effectiveStage={effectiveStage}
                  onSelectStage={setViewingStage}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
              <select
                value={activeSession?.id || ''}
                disabled={busy}
                onChange={(e) => {
                  const nextId = e.target.value;
                  onSelectSession?.(nextId);
                  onRefresh(nextId);
                }}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm font-medium text-white focus:border-cyan-500 focus:outline-none"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({formatSessionDate(s.session_date)})
                    {s.is_active ? ' ★ Live' : ''}
                  </option>
                ))}
              </select>

              {activeSession && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      () =>
                        store.toggleSessionActive(
                          activeSession.id,
                          !activeSession.is_active
                        ),
                      activeSession.is_active
                        ? `Removed "${activeSession.title}" from the public sign-up page.`
                        : `Set "${activeSession.title}" live on the public sign-up page.`
                    )
                  }
                  title={
                    activeSession.is_active
                      ? 'Click to remove this session from the public sign-up page'
                      : 'Show this session on the public sign-up page (multiple sessions can be live at once)'
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                    activeSession.is_active
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:border-amber-500/40 hover:bg-amber-500/15 hover:text-amber-200'
                      : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-emerald-500/40 hover:bg-emerald-500/15 hover:text-emerald-200'
                  }`}
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      activeSession.is_active ? 'fill-current' : ''
                    }`}
                  />
                  {activeSession.is_active ? 'Live (Unset)' : 'Set Live'}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowNewForm((v) => {
                    const nextOpen = !v;
                    if (nextOpen) {
                      const nextThu = activeSession?.session_date
                        ? getFollowingThursdayISO(activeSession.session_date)
                        : getNextThursdayISO();
                      const win = getDefaultSignupWindow(nextThu);
                      setNewDate(nextThu);
                      setNewOpensAt(win.opensLocal);
                      setNewClosesAt(win.closesLocal);
                    }
                    return nextOpen;
                  });
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                New Open Gym
              </button>

              {activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    setShowWindowEditor((v) => {
                      const next = !v;
                      if (next) {
                        const fallback = getDefaultSignupWindow(activeSession.session_date);
                        setEditOpensAt(
                          activeSession.signup_opens_at
                            ? toDateTimeLocalValue(activeSession.signup_opens_at)
                            : fallback.opensLocal
                        );
                        setEditClosesAt(
                          activeSession.signup_closes_at
                            ? toDateTimeLocalValue(activeSession.signup_closes_at)
                            : fallback.closesLocal
                        );
                      }
                      return next;
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
                >
                  <Clock className="w-3.5 h-3.5" />
                  Sign-Up Window
                </button>
              )}

              {activeSession && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await confirmDialog({
                        title: 'Delete Session?',
                        message: `Permanently delete session "${activeSession.title}" (${formatSessionDate(
                          activeSession.session_date
                        )}) and all its signups and matches?`,
                        confirmLabel: 'Delete Session',
                        tone: 'danger',
                      })
                    ) {
                      setBusy(true);
                      try {
                        await store.deleteSession(activeSession.id);
                        onSelectSession?.(null);
                        await onRefresh(null);
                        onToast(`Deleted session "${activeSession.title}".`);
                      } catch (err) {
                        onToast(err.message || 'Action failed.', 'error');
                      } finally {
                        setBusy(false);
                      }
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 transition"
                  title="Delete this session"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Session
                </button>
              )}
            </div>
          </div>

          {activeSession && (
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Open / Close Form Button */}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    () => store.toggleSessionOpen(activeSession.id, !isEffectivelyOpen),
                    isEffectivelyOpen
                      ? 'Sign-up form closed. You can now run the lottery.'
                      : 'Sign-up form opened for public submissions.'
                  )
                }
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${isEffectivelyOpen
                    ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                    : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                  }`}
              >
                {isEffectivelyOpen ? (
                  <>
                    <Lock className="w-4 h-4" />
                    Close Sign-Up Form
                  </>
                ) : (
                  <>
                    <Unlock className="w-4 h-4" />
                    Open Now
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Active Session Details & Sign-Up Window Summary */}
        {activeSession && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-400 border-t border-slate-800/80 pt-3">
            <span>
              <strong className="text-emerald-300">
                {activeSession.location || 'CCUC Chinatown'}
              </strong>{' '}
              · {activeSession.event_time || '7:00-10:15pm'}
            </span>
            {(activeSession.signup_opens_at || activeSession.signup_closes_at) && (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                <span className="text-slate-300 font-medium">Sign-Up Window:</span>
                <span>
                  Opens{' '}
                  <strong className="text-slate-200">
                    {activeSession.signup_opens_at
                      ? formatDateTime(activeSession.signup_opens_at)
                      : 'Immediately'}
                  </strong>
                </span>
                <span>→</span>
                <span>
                  Closes{' '}
                  <strong className="text-slate-200">
                    {activeSession.signup_closes_at
                      ? formatDateTime(activeSession.signup_closes_at)
                      : 'Manual close'}
                  </strong>
                </span>
              </span>
            )}
          </div>
        )}

        {/* Edit Active Session Window Inline Form */}
        {showWindowEditor && activeSession && (
          <form
            onSubmit={handleSaveWindow}
            className="border-t border-slate-800 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
          >
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Sign-Ups Open (Local Time)
              </label>
              <input
                type="datetime-local"
                value={editOpensAt}
                onChange={(e) => setEditOpensAt(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Sign-Ups Close (Local Time)
              </label>
              <input
                type="datetime-local"
                value={editClosesAt}
                onChange={(e) => setEditClosesAt(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-lg bg-cyan-500 px-3 py-1.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 transition"
              >
                Save Window
              </button>
              <button
                type="button"
                onClick={() => setShowWindowEditor(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-700 transition"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* New Session Inline Form */}
        {showNewForm && (
          <form
            onSubmit={handleCreateSession}
            className="border-t border-slate-800 pt-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Session Title</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Thursday Open Gym"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Event Date (Thu)</label>
                <input
                  type="date"
                  required
                  value={newDate}
                  onChange={(e) => handleNewDateChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Time</label>
                <input
                  type="text"
                  required
                  value={newEventTime}
                  onChange={(e) => setNewEventTime(e.target.value)}
                  placeholder="7:00-10:15pm"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Location</label>
                <input
                  type="text"
                  required
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  placeholder="CCUC Chinatown"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Spots</label>
                <input
                  type="number"
                  min={4}
                  max={128}
                  value={newCapacity}
                  onChange={(e) => setNewCapacity(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Sign-Ups Open (default Tue 10:00 AM)
                </label>
                <input
                  type="datetime-local"
                  value={newOpensAt}
                  onChange={(e) => setNewOpensAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Sign-Ups Close (default Wed 12:00 AM)
                </label>
                <input
                  type="datetime-local"
                  value={newClosesAt}
                  onChange={(e) => setNewClosesAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={(e) => {
                  if (e.currentTarget.form?.reportValidity()) createSession(false);
                }}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-1.5 text-sm font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50 transition"
              >
                Create (Don&apos;t Activate)
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-500 px-4 py-1.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
              >
                Create &amp; Activate
              </button>
            </div>
          </form>
        )}

        {/* KPI Row */}
        <div className="grid grid-cols-3 gap-3 pt-1">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-xs text-slate-400">Total Sign-Ups</div>
            <div className="mt-1 text-xl font-bold text-white">
              {signups.length}{' '}
              <span className="text-xs font-normal text-slate-400">
                ({groupedStats.groupCount} groups)
              </span>
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-xs text-slate-400">Selected</div>
            <div className="mt-1 text-xl font-bold text-emerald-400">
              {groupedStats.selected.length} / {activeSession?.capacity || 32}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-xs text-slate-400">Waitlisted</div>
            <div className="mt-1 text-xl font-bold text-amber-400">
              {groupedStats.waitlisted.length}
            </div>
          </div>
        </div>
          </div>
        )}
      </div>

      {/* Stage 2: Team Creation UI */}
      {hasDrawn && effectiveStage === 'teams' ? (
        <OpenGymAdminTeamsTab
          store={store}
          data={data}
          onRefresh={onRefresh}
          onToast={onToast}
          view="teams"
        />
      ) : hasDrawn && effectiveStage === 'scoring' ? (
        /* Stage 3: Scoring UI */
        <OpenGymAdminTeamsTab
          store={store}
          data={data}
          onRefresh={onRefresh}
          onToast={onToast}
          view="scoring"
        />
      ) : (
        <>
      {/* Lottery & Roster Action Bar (outside Active Session card, above Selected/Signed-Up Players) */}
      {activeSession && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAddPlayer((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add Player
              </button>

              {groupedStats.selected.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleCopyRoster}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 transition"
                    title="Copy formatted roster for WhatsApp / group chat"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy Roster
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyAnnouncement}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/15 px-3 py-1.5 text-xs font-semibold text-violet-200 hover:bg-violet-500/25 transition"
                    title="Copy announcement message with selected players list"
                  >
                    <Megaphone className="w-3.5 h-3.5" />
                    Copy Announcement
                  </button>
                </>
              )}
            </div>

            {!activeSession.lottery_drawn_at ? (
              <div className="flex flex-wrap items-center gap-2">
                {groupedStats.guaranteedPendingCount > 0 && (() => {
                  const cap = activeSession.capacity || 32;
                  const overCap = groupedStats.guaranteedPendingCount > cap;
                  return (
                    <span
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold ${
                        overCap
                          ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                          : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                      }`}
                      title={
                        overCap
                          ? `Guaranteed spots (${groupedStats.guaranteedPendingCount}) exceed session capacity (${cap})`
                          : `${groupedStats.guaranteedPendingCount} of ${cap} spots guaranteed`
                      }
                    >
                      {overCap ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-300" />
                      ) : (
                        <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                      )}
                      {groupedStats.guaranteedPendingCount} / {cap} guaranteed
                    </span>
                  );
                })()}

                <label
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300"
                  title="Extra pity tickets awarded to each player who misses the lottery"
                >
                  <span className="text-slate-400">Loss +</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={pityGain}
                    onChange={(e) => setPityGain(e.target.value)}
                    className="w-11 rounded bg-slate-900 px-1.5 py-0.5 text-center text-xs font-semibold text-cyan-300 focus:outline-none"
                  />
                  <span className="text-slate-400">tix</span>
                </label>

                <button
                  type="button"
                  disabled={busy || isEffectivelyOpen || signups.length === 0}
                  title={
                    isEffectivelyOpen
                      ? 'Close the sign-up form first to run the lottery'
                      : 'Pull 32 players using weighted group lottery'
                  }
                  onClick={() =>
                    runAction(
                      () => store.runLottery(activeSession.id, Number(pityGain)),
                      `Lottery drawn! Selected up to ${activeSession.capacity} players (winners -1 extra ticket, waitlisted +${Number(pityGain)} extra tickets). Review the roster below, then click "Confirm and Show Lottery Results".`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed transition"
                >
                  <Shuffle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  Run {activeSession.capacity}-Player Lottery
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (
                    await confirmDialog({
                      title: 'Reset Lottery?',
                      message:
                        'Reset lottery results for this session back to pending? (Players can be re-drawn.)',
                      confirmLabel: 'Reset Lottery',
                      tone: 'amber',
                    })
                  ) {
                    runAction(
                      () => store.resetLottery(activeSession.id),
                      'Lottery reset to pending.'
                    );
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Lottery
              </button>
            )}
          </div>

          {showAddPlayer && (
            <form
              onSubmit={handleAdminAddPlayer}
              className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                  Manually Add Player to Session
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddPlayer(false)}
                  className="text-xs text-slate-400 hover:text-slate-200"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Pick Existing Player
                  </label>
                  <PlayerSelector
                    players={availableExistingPlayers}
                    value={players.find((p) => p.phone === addExistingPhone) || null}
                    onChange={(p) => handleSelectExistingPlayer(p ? p.phone : '')}
                    placeholder="Search player by name or phone..."
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={addName}
                    onChange={(e) => setAddName(e.target.value)}
                    placeholder="Jane Doe"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Phone Number</label>
                  <input
                    type="tel"
                    required
                    value={addPhone}
                    onChange={(e) => setAddPhone(e.target.value)}
                    placeholder="(312) 555-1234"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                {activeSession.lottery_drawn_at ? (
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Add As</label>
                    <select
                      value={addStatus}
                      onChange={(e) => setAddStatus(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="selected">Selected (Playing)</option>
                      <option value="waitlisted">Waitlisted</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Group</label>
                    <select
                      value={addGroupId}
                      onChange={(e) => setAddGroupId(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="">New Solo Group</option>
                      {groupedStats.groups
                        .map(([gid, mems], idx) => ({ gid, mems, idx }))
                        .filter((g) => g.mems.length < 4)
                        .map((g) => (
                          <option key={g.gid} value={g.gid}>
                            Join Group #{g.idx + 1} ({g.mems[0]?.player?.name}
                            {g.mems.length > 1 ? ` +${g.mems.length - 1}` : ''})
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-emerald-500 px-4 py-1.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
                >
                  Add to Sign-Up
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Lottery Results OR Pending Groups */}
      {activeSession?.lottery_drawn_at ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Selected Players (Grouped) */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                Selected Players ({groupedStats.selected.length})
              </h2>
              <span className="text-xs text-slate-400">
                {groupedStats.selectedGroups.length} groups · -1 extra ticket
              </span>
            </div>
            <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
              {(() => {
                let runningIdx = 0;
                return groupedStats.selectedGroups.map((grp, gIdx) => {
                  const isMulti = grp.members.length > 1;
                  const drawnWeight = grp.members[0]?.lottery_weight;
                  return (
                    <div
                      key={grp.groupId}
                      className={`rounded-xl border p-3 space-y-2 ${
                        isMulti
                          ? 'border-cyan-500/25 bg-slate-950/70'
                          : 'border-slate-800/90 bg-slate-950/45'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span
                          className={`font-semibold uppercase tracking-wider ${
                            isMulti ? 'text-cyan-300' : 'text-slate-500'
                          }`}
                        >
                          {isMulti
                            ? `Group #${gIdx + 1} (${grp.members.length} players)`
                            : 'Solo'}
                        </span>
                        {drawnWeight ? (
                          <span className="text-slate-500">Drawn at {drawnWeight}x</span>
                        ) : null}
                      </div>
                      <div className="divide-y divide-slate-800/70">
                        {grp.members.map((s) => {
                          runningIdx += 1;
                          const handleWaitlist = () =>
                            runAction(
                              () => store.moveToWaitlist(s.id),
                              `Moved ${s.player?.name} to the waitlist.`
                            );
                          const handleLate = async () => {
                            if (s.marked_late_at) {
                              if (
                                !(await confirmDialog({
                                  title: 'Undo Late Mark?',
                                  message: `Undo "Late" mark for ${s.player?.name}? This will revert 1 Open Gym warning.`,
                                  confirmLabel: 'Undo Late',
                                  tone: 'amber',
                                }))
                              ) {
                                return;
                              }
                              runAction(
                                () => store.undoMarkPlayerLate(s.id),
                                `Undid late mark for ${s.player?.name}.`
                              );
                              return;
                            }
                            const curr = s.player?.late_withdrawal_warnings ?? 0;
                            const next = curr + 1;
                            const warnNote =
                              curr >= 2
                                ? `\n\nWARNING: ${s.player?.name} already has ${curr} warnings — this will trigger an automatic 4-week blacklist!`
                                : '';
                            if (
                              !(await confirmDialog({
                                title: `Mark ${s.player?.name} Late?`,
                                message: `Mark ${s.player?.name} as late (30+ min past start without communication)? This adds +1 Open Gym warning (${curr} → ${next}).${warnNote}`,
                                confirmLabel: curr >= 2 ? 'Mark Late (Blacklist)' : 'Mark Late',
                                tone: curr >= 2 ? 'danger' : 'amber',
                              }))
                            ) {
                              return;
                            }
                            runAction(async () => {
                              const res = await store.markSelectedPlayerLate(s.id);
                              onToast(
                                res?.blacklisted
                                  ? `Marked ${s.player?.name} as late (warning #${res.warnings} — auto-blacklisted for 4 weeks).`
                                  : `Marked ${s.player?.name} as late (warning #${res?.warnings ?? next}).`
                              );
                            });
                          };
                          const handleDrop = () => setDropConfirmSignup(s);

                          return (
                            <div
                              key={s.id}
                              className="py-2 first:pt-0.5 last:pb-0 flex items-center justify-between gap-2 text-sm"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-slate-100 truncate">
                                  <span className="text-slate-500 text-xs mr-2">
                                    {runningIdx}.
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setInspectingPlayer(s.player)}
                                    title="View player profile"
                                    className="hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                                  >
                                    {s.player?.name}
                                  </button>
                                </div>
                                <div className="hidden sm:block text-xs text-slate-400">
                                  {formatPhone(s.player?.phone)} · Rating{' '}
                                  <span className="text-cyan-300 font-medium">
                                    {Math.round(Number(s.player?.rating || 1400))}
                                  </span>
                                </div>
                              </div>
                              <div className="hidden sm:flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={handleWaitlist}
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/25 transition"
                                  title="Move to waitlist"
                                >
                                  <ArrowDownCircle className="w-3.5 h-3.5" />
                                  Waitlist
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={handleLate}
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                                    s.marked_late_at
                                      ? 'border-orange-400/50 bg-orange-500/25 text-orange-200 hover:bg-orange-500/35'
                                      : 'border-orange-500/30 bg-orange-500/10 text-orange-300 hover:bg-orange-500/20'
                                  }`}
                                  title={
                                    s.marked_late_at
                                      ? 'Marked late — click to undo'
                                      : 'Mark as late (+1 Open Gym warning)'
                                  }
                                >
                                  <Clock className="w-3.5 h-3.5" />
                                  {s.marked_late_at ? 'Late ✓' : 'Late'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={handleDrop}
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/25 transition"
                                  title="Mark player as dropped"
                                >
                                  <UserMinus className="w-3.5 h-3.5" />
                                  Drop
                                </button>
                              </div>
                              <MobileRowActionMenu
                                disabled={busy}
                                actions={[
                                  {
                                    label: 'Move to Waitlist',
                                    icon: ArrowDownCircle,
                                    onClick: handleWaitlist,
                                    className: 'text-amber-300 hover:bg-amber-500/15',
                                  },
                                  {
                                    label: s.marked_late_at ? 'Undo Late ✓' : 'Mark Late',
                                    icon: Clock,
                                    onClick: handleLate,
                                    className: 'text-orange-300 hover:bg-orange-500/15',
                                  },
                                  {
                                    label: 'Drop Player',
                                    icon: UserMinus,
                                    onClick: handleDrop,
                                    className: 'text-rose-300 hover:bg-rose-500/15',
                                  },
                                ]}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          {/* Waitlist (Grouped) */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <Clock className="w-5 h-5 text-amber-400" />
                Waitlist ({groupedStats.waitlisted.length})
              </h2>
              <span className="text-xs text-slate-400">
                {groupedStats.waitlistedGroups.length} groups · +
                {activeSession?.pity_tickets_gain ?? pityGain} extra tix
              </span>
            </div>
            {groupedStats.waitlistedGroups.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                No waitlisted players — everyone who signed up got in!
              </p>
            ) : (
              <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                {groupedStats.waitlistedGroups.map((grp) => {
                  const isMulti = grp.members.length > 1;
                  const firstOrder = grp.members[0]?.waitlist_order;
                  const lastOrder = grp.members[grp.members.length - 1]?.waitlist_order;
                  return (
                    <div
                      key={grp.groupId}
                      className={`rounded-xl border p-3 space-y-2 ${
                        isMulti
                          ? 'border-amber-500/25 bg-slate-950/70'
                          : 'border-slate-800/90 bg-slate-950/45'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span
                          className={`font-semibold uppercase tracking-wider ${
                            isMulti ? 'text-amber-300' : 'text-slate-500'
                          }`}
                        >
                          {isMulti
                            ? `Waitlist Group (${grp.members.length} players)`
                            : 'Solo'}
                        </span>
                        {firstOrder ? (
                          <span className="text-slate-500">
                            {isMulti && lastOrder && lastOrder !== firstOrder
                              ? `#${firstOrder}–#${lastOrder}`
                              : `#${firstOrder}`}
                          </span>
                        ) : null}
                      </div>
                      <div className="divide-y divide-slate-800/70">
                        {grp.members.map((s) => {
                          const handlePromote = () =>
                            runAction(
                              () => store.promoteFromWaitlist(s.id),
                              `Promoted ${s.player?.name} to selected roster.`
                            );
                          const handleRemove = async () => {
                            if (
                              !(await confirmDialog({
                                title: 'Remove from Waitlist?',
                                message: `Remove ${s.player?.name || 'this player'} from the waitlist?`,
                                confirmLabel: 'Remove',
                                tone: 'danger',
                              }))
                            ) {
                              return;
                            }
                            runAction(
                              () => store.removeSignup(s.id),
                              `Removed ${s.player?.name || 'player'} from the waitlist.`
                            );
                          };
                          return (
                            <div
                              key={s.id}
                              className="py-2 first:pt-0.5 last:pb-0 flex items-center justify-between gap-2 text-sm"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-slate-100 truncate">
                                  <span className="text-amber-400 text-xs font-semibold mr-2">
                                    #{s.waitlist_order}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setInspectingPlayer(s.player)}
                                    title="View player profile"
                                    className="hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                                  >
                                    {s.player?.name}
                                  </button>
                                </div>
                                <div className="hidden sm:block text-xs text-slate-400">
                                  {formatPhone(s.player?.phone)} · Next draw entries:{' '}
                                  <span className="text-amber-300 font-semibold">
                                    {playerLotteryWeight(s.player?.extra_tickets)}
                                  </span>{' '}
                                  ({s.player?.extra_tickets || 0} extra)
                                </div>
                              </div>
                              <div className="hidden sm:flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={handlePromote}
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition"
                                >
                                  <ArrowUpCircle className="w-3.5 h-3.5" />
                                  Promote
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={handleRemove}
                                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 transition"
                                  title="Remove from waitlist"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <MobileRowActionMenu
                                disabled={busy}
                                actions={[
                                  {
                                    label: 'Promote',
                                    icon: ArrowUpCircle,
                                    onClick: handlePromote,
                                    className: 'text-emerald-300 hover:bg-emerald-500/15',
                                  },
                                  {
                                    label: 'Remove',
                                    icon: Trash2,
                                    onClick: handleRemove,
                                    className: 'text-rose-300 hover:bg-rose-500/15',
                                  },
                                ]}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Dropped Players */}
          <div className="lg:col-span-2 rounded-2xl border border-rose-500/25 bg-slate-900/80 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <UserMinus className="w-5 h-5 text-rose-400" />
                Dropped Players ({droppedSignups.length})
              </h2>
            </div>

            {droppedSignups.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                No dropped players for this session.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {droppedSignups.map((s) => {
                  const warnings = s.player?.late_withdrawal_warnings ?? 0;
                  return (
                    <div
                      key={s.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 font-medium text-slate-100">
                          <button
                            type="button"
                            onClick={() => setInspectingPlayer(s.player)}
                            title="View player profile"
                            className="truncate hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                          >
                            {s.player?.name || 'Unknown'}
                          </button>
                          <span
                            className={`hidden sm:inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                              warnings >= 2
                                ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                                : warnings === 1
                                  ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                                  : 'bg-slate-800 border-slate-700 text-slate-300'
                            }`}
                          >
                            {warnings} {warnings === 1 ? 'Warning' : 'Warnings'}
                          </span>
                        </div>
                        <div className="hidden sm:block text-xs text-slate-400">
                          {formatPhone(s.player?.phone || s.player_phone)}
                          {s.withdrawn_at ? ` · Dropped ${formatDateTime(s.withdrawn_at)}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            () => store.undoDropPlayer(s.id),
                            `Undid drop for ${s.player?.name} — moved back to Selected Players.`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 transition"
                        title="Restore player to Selected Players and revert 1 warning"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Undo Drop
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Pending Groups List before Lottery */
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-cyan-400" />
              Signed-Up Players ({signups.length})
            </h2>
            <p className="hidden sm:block text-xs text-slate-400">
              Groups are drawn all-or-nothing weighted by average member entries (1 + extra tickets; +{pityGain} on loss, -1 on win).
            </p>
          </div>

          {groupedStats.groups.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No sign-ups yet for this session.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {groupedStats.groups.map(([groupId, members], gIdx) => {
                const avgWeight =
                  members.reduce(
                    (sum, m) => sum + playerLotteryWeight(m.player?.extra_tickets),
                    0
                  ) / members.length;
                const isGuaranteed = Boolean(members[0]?.group_is_guaranteed);

                return (
                  <div
                    key={groupId}
                    className={`rounded-xl border p-3.5 space-y-2 ${
                      isGuaranteed
                        ? 'border-amber-400/50 bg-amber-950/15'
                        : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-300">
                        Group #{gIdx + 1} · {members.length}{' '}
                        {members.length === 1 ? 'player' : 'players'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            runAction(
                              () => store.toggleGroupGuaranteed(groupId, !isGuaranteed),
                              isGuaranteed
                                ? `Removed guaranteed entry for Group #${gIdx + 1}.`
                                : `Marked Group #${gIdx + 1} for guaranteed entry.`
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                            isGuaranteed
                              ? 'border-amber-400/60 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                              : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                          }`}
                          title="Guarantee this group gets selected when the lottery runs"
                        >
                          <Star
                            className={`w-3 h-3 ${isGuaranteed ? 'fill-amber-300 text-amber-300' : ''}`}
                          />
                          {isGuaranteed ? 'Guaranteed' : 'Guarantee'}
                        </button>
                        <span className="rounded-md bg-cyan-500/15 border border-cyan-500/30 px-2 py-0.5 text-cyan-300 font-semibold">
                          Weight {avgWeight.toFixed(1)}x
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {members.map((m) => {
                        const banned = isPlayerBlacklisted(m.player);
                        return (
                          <div
                            key={m.id}
                            className="flex items-center justify-between text-sm"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <button
                                type="button"
                                onClick={() => setInspectingPlayer(m.player)}
                                title="View player profile"
                                className={`truncate font-medium hover:text-cyan-300 hover:underline underline-offset-2 text-left transition ${
                                  banned ? 'line-through text-rose-400' : 'text-slate-100'
                                }`}
                              >
                                {m.player?.name}
                              </button>
                              {banned && (
                                <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                                  <Ban className="w-3 h-3" />
                                  Blacklisted
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0 text-xs text-slate-400">
                              <span>{playerLotteryWeight(m.player?.extra_tickets)} tix</span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  runAction(
                                    () => store.removeSignup(m.id),
                                    `Removed ${m.player?.name}.`
                                  )
                                }
                                className="text-slate-500 hover:text-rose-400 transition"
                                title="Remove signup"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Deleted Duplicate Submissions Audit Log */}
      {duplicateLogs.length > 0 && (
        <div className="rounded-2xl border border-rose-500/25 bg-slate-900/80 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            Deleted Duplicate Submissions ({duplicateLogs.length})
          </h2>
          <div className="divide-y divide-slate-800/80 max-h-48 overflow-y-auto text-xs">
            {duplicateLogs.map((log) => (
              <div key={log.id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <span className="font-medium text-slate-200">{log.submitted_name}</span>{' '}
                  <span className="text-slate-400">({formatPhone(log.submitted_phone)})</span>
                  <span className="text-slate-500"> — {log.reason}</span>
                </div>
                <span className="text-slate-500 shrink-0">
                  {new Date(log.created_at).toLocaleTimeString([], {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
        </>
      )}
      {/* Drop Player Confirmation Modal */}
      {dropConfirmSignup && (() => {
        const curr = dropConfirmSignup.player?.late_withdrawal_warnings ?? 0;
        const next = curr + 1;
        const willBlacklist = curr >= 2;
        const playerName = dropConfirmSignup.player?.name || 'this player';

        const confirmDrop = (addWarning) => {
          const target = dropConfirmSignup;
          setDropConfirmSignup(null);
          runAction(async () => {
            const res = await store.dropSelectedPlayer(target.id, addWarning);
            if (!addWarning) {
              onToast(`Dropped ${playerName} without adding a warning.`);
            } else if (res?.blacklisted) {
              onToast(
                `Dropped ${playerName} (warning #${res.warnings} — auto-blacklisted for 4 weeks).`
              );
            } else {
              onToast(`Dropped ${playerName} (warning #${res?.warnings ?? next}).`);
            }
          });
        };

        return (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3 sm:p-4 pt-safe pb-safe"
            role="dialog"
            aria-modal="true"
          >
            <div
              className={`w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain rounded-2xl border bg-slate-900 p-5 sm:p-6 shadow-2xl space-y-4 ${
                willBlacklist ? 'border-rose-500/50' : 'border-amber-500/40'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
                  <UserMinus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    Drop {playerName}?
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Current Open Gym warnings:{' '}
                    <strong className="text-slate-200">{curr}</strong>
                  </p>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Choose whether to add a late-withdrawal warning when moving{' '}
                <strong className="text-white">{playerName}</strong> to Dropped Players.
              </p>

              {willBlacklist && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>
                    Adding a warning ({curr} → {next}) will{' '}
                    <strong>automatically blacklist {playerName} for 4 weeks</strong>.
                  </span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setDropConfirmSignup(null)}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => confirmDrop(false)}
                  className="rounded-xl border border-slate-600 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 transition"
                >
                  Drop (No Warning)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => confirmDrop(true)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    willBlacklist
                      ? 'bg-rose-600 text-white hover:bg-rose-500'
                      : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  }`}
                >
                  {willBlacklist
                    ? `Drop + Warning #${next} (4-wk Blacklist)`
                    : `Drop + Add Warning (${curr} → ${next})`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {inspectingPlayer && (
        <AdminPlayerProfileModal
          player={inspectingPlayer}
          scope="opengym"
          onClose={() => setInspectingPlayer(null)}
        />
      )}
    </div>
  );
}
