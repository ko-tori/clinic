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
  Trash2,
  ArrowUpCircle,
  ArrowDownCircle,
  Calendar,
  Ticket,
  Star,
  Copy,
  AlertTriangle,
  Pencil,
  Eye,
  EyeOff,
  Shield,
  HandHelping,
  Sparkles,
  ListOrdered,
} from 'lucide-react';
import {
  DEFAULT_BEGINNER_CAP,
  DEFAULT_EVENT_TIME,
  DEFAULT_INTERMEDIATE_CAP,
  DEFAULT_LOCATION,
  DEFAULT_PITY_TICKETS_GAIN,
  formatDateTime,
  formatPhone,
  formatSessionDate,
  formatShortSessionDate,
  fromDateTimeLocalValue,
  getAlternatingLevelForDate,
  getDefaultSignupClosesAt,
  getDropPenaltyStartsAt,
  getNextAlternatingSessionDefaults,
  getSessionWindowState,
  normalizePhone,
  playerLotteryWeight,
  toDateTimeLocalValue,
} from '../../lib/clinicAlgorithms';
import PlayerSelector from '../PlayerSelector';
import AdminPlayerProfileModal from '../AdminPlayerProfileModal';
import ClinicSchedule, { DEFAULT_CLINIC_SCHEDULE_TEMPLATE } from './ClinicSchedule';
import { confirmDialog } from '../../lib/confirmDialog';

function getSignupOptionValue(status, lotteryPool) {
  if (status === 'lottery_pending' || status === 'selected' || status === 'waitlisted') {
    const pool = lotteryPool === 'intermediate' ? 'intermediate' : 'main';
    return `${pool}:${status}`;
  }
  return status || 'confirmed';
}

function parseSignupOptionValue(optionValue) {
  const val = String(optionValue || 'confirmed');
  if (val.startsWith('main:')) {
    return { status: val.slice(5), lotteryPool: 'main' };
  }
  if (val.startsWith('intermediate:')) {
    return { status: val.slice(13), lotteryPool: 'intermediate' };
  }
  return { status: val, lotteryPool: 'main' };
}

function getSignupStatusLabel(status, lotteryPool, isBeginnerSession) {
  const isInt = lotteryPool === 'intermediate';
  switch (status) {
    case 'confirmed':
      return 'Confirmed';
    case 'lottery_pending':
      if (isInt) return 'Intermediate Lottery';
      return isBeginnerSession ? 'Beginner Lottery' : 'Clinic Lottery';
    case 'selected':
      if (isInt) return 'Selected (Intermediate)';
      return isBeginnerSession ? 'Selected (Beginner)' : 'Selected (Lottery)';
    case 'waitlisted':
      if (isInt) return 'Waitlisted (Intermediate)';
      return isBeginnerSession ? 'Waitlisted (Beginner)' : 'Waitlisted';
    case 'helper':
      return 'Helper';
    case 'spectator':
      return 'Spectator';
    default:
      return status || 'Unknown';
  }
}

export default function AdminSessionsTab({
  store,
  data,
  selectedSessionId,
  onSelectSession,
  onRefresh,
  onToast,
  isHostOnly = false,
  currentAdminPhone = null,
}) {
  const { sessions = [], activeSession, players = [], signups = [] } = data;
  const [busy, setBusy] = useState(false);

  // Latest session chronologically for alternating Saturday defaults
  const latestSession = sessions[0] || null;
  const nextDefaults = useMemo(
    () => getNextAlternatingSessionDefaults(latestSession),
    [latestSession]
  );

  // New Week Form state
  const [showNewForm, setShowNewForm] = useState(false);
  const [newDate, setNewDate] = useState(nextDefaults.sessionDate);
  const [newLevel, setNewLevel] = useState(nextDefaults.level);
  const [newTitle, setNewTitle] = useState(nextDefaults.title);
  const [newEventTime, setNewEventTime] = useState(DEFAULT_EVENT_TIME);
  const [newLocation, setNewLocation] = useState(DEFAULT_LOCATION);
  const [newCap, setNewCap] = useState(DEFAULT_INTERMEDIATE_CAP);
  const [newIsLottery, setNewIsLottery] = useState(nextDefaults.level === 'Beginner');
  const [newSlotCap, setNewSlotCap] = useState(DEFAULT_BEGINNER_CAP);
  const [newPityGain, setNewPityGain] = useState(DEFAULT_PITY_TICKETS_GAIN);
  const [newOpensAt, setNewOpensAt] = useState('');
  const [newClosesAt, setNewClosesAt] = useState(
    () => getDefaultSignupClosesAt(nextDefaults.sessionDate).closesLocal
  );
  const [newIsOpen, setNewIsOpen] = useState(true);
  const [newHostPhone, setNewHostPhone] = useState(currentAdminPhone || '');

  useEffect(() => {
    if (!showNewForm) {
      setNewDate(nextDefaults.sessionDate);
      setNewLevel(nextDefaults.level);
      setNewTitle(nextDefaults.title);
      setNewIsLottery(nextDefaults.level === 'Beginner');
      setNewSlotCap(DEFAULT_BEGINNER_CAP);
      setNewOpensAt('');
      setNewClosesAt(getDefaultSignupClosesAt(nextDefaults.sessionDate).closesLocal);
      setNewIsOpen(true);
      setNewHostPhone(currentAdminPhone || '');
    }
  }, [nextDefaults, showNewForm, currentAdminPhone]);

  // Consolidated Clinic Info Editor state (name, level, date, time, location, window, host)
  const [showInfoEditor, setShowInfoEditor] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editLevel, setEditLevel] = useState('Beginner');
  const [editDate, setEditDate] = useState('');
  const [editEventTime, setEditEventTime] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editIsLottery, setEditIsLottery] = useState(false);
  const [editSlotCap, setEditSlotCap] = useState(DEFAULT_BEGINNER_CAP);
  const [editOpensAt, setEditOpensAt] = useState('');
  const [editClosesAt, setEditClosesAt] = useState('');
  const [editHostPhone, setEditHostPhone] = useState('');

  // Clinic Schedule Editor state (available to hosts & admins)
  const [showScheduleEditor, setShowScheduleEditor] = useState(false);
  const [editSchedule, setEditSchedule] = useState('');

  useEffect(() => {
    setShowScheduleEditor(false);
    setEditSchedule('');
  }, [activeSession?.id]);

  // Lottery controls
  const [mainLotteryCap, setMainLotteryCap] = useState(
    activeSession?.slot_cap ?? DEFAULT_BEGINNER_CAP
  );
  const [lotteryCap, setLotteryCap] = useState(
    activeSession?.intermediate_slot_cap ?? DEFAULT_INTERMEDIATE_CAP
  );
  const [pityGain, setPityGain] = useState(
    activeSession?.pity_tickets_gain ?? DEFAULT_PITY_TICKETS_GAIN
  );

  useEffect(() => {
    setMainLotteryCap(activeSession?.slot_cap ?? DEFAULT_BEGINNER_CAP);
    setLotteryCap(activeSession?.intermediate_slot_cap ?? DEFAULT_INTERMEDIATE_CAP);
    setPityGain(activeSession?.pity_tickets_gain ?? DEFAULT_PITY_TICKETS_GAIN);
  }, [
    activeSession?.id,
    activeSession?.slot_cap,
    activeSession?.intermediate_slot_cap,
    activeSession?.pity_tickets_gain,
  ]);

  // Manual add player form
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [addExistingPhone, setAddExistingPhone] = useState('');
  const [addName, setAddName] = useState('');
  const [addPhone, setAddPhone] = useState('');
  const [addSkillLevel, setAddSkillLevel] = useState('Beginner');
  const [addStatus, setAddStatus] = useState('confirmed');
  const [inspectingPlayer, setInspectingPlayer] = useState(null);

  const signupsByPhone = useMemo(() => {
    const map = new Map();
    for (const s of signups) {
      if (s.player_phone) {
        map.set(s.player_phone, s);
        const norm = normalizePhone(s.player_phone);
        if (norm) map.set(norm, s);
      }
    }
    return map;
  }, [signups]);

  const existingSignupForForm = useMemo(() => {
    const lookupKey = addExistingPhone || normalizePhone(addPhone);
    if (!lookupKey) return null;
    return signupsByPhone.get(lookupKey) || signupsByPhone.get(normalizePhone(lookupKey)) || null;
  }, [addExistingPhone, addPhone, signupsByPhone]);

  const stats = useMemo(() => {
    const confirmed = signups.filter((s) => s.status === 'confirmed');
    const isIntPool = (s) => s.lottery_pool === 'intermediate';

    const mainLotteryPending = signups
      .filter((s) => s.status === 'lottery_pending' && !isIntPool(s))
      .sort(
        (a, b) =>
          (b.player?.extra_tickets || 0) - (a.player?.extra_tickets || 0) ||
          a.player.name.localeCompare(b.player.name)
      );
    const mainSelected = signups
      .filter((s) => s.status === 'selected' && !isIntPool(s))
      .sort((a, b) => a.player.name.localeCompare(b.player.name));
    const mainWaitlisted = signups
      .filter((s) => s.status === 'waitlisted' && !isIntPool(s))
      .sort((a, b) => (a.waitlist_order || 999) - (b.waitlist_order || 999));

    const lotteryPending = signups
      .filter((s) => s.status === 'lottery_pending' && isIntPool(s))
      .sort(
        (a, b) =>
          (b.player?.extra_tickets || 0) - (a.player?.extra_tickets || 0) ||
          a.player.name.localeCompare(b.player.name)
      );
    const selected = signups
      .filter((s) => s.status === 'selected' && isIntPool(s))
      .sort((a, b) => a.player.name.localeCompare(b.player.name));
    const waitlisted = signups
      .filter((s) => s.status === 'waitlisted' && isIntPool(s))
      .sort((a, b) => (a.waitlist_order || 999) - (b.waitlist_order || 999));
    const helpers = signups
      .filter((s) => s.status === 'helper')
      .sort((a, b) => a.player.name.localeCompare(b.player.name));
    const spectators = signups
      .filter((s) => s.status === 'spectator')
      .sort((a, b) => a.player.name.localeCompare(b.player.name));

    const groupCounts = {};
    const groupPools = {};
    const groupMembers = {};
    for (const s of signups) {
      if (s.group_id) {
        groupCounts[s.group_id] = (groupCounts[s.group_id] || 0) + 1;
        if (!groupPools[s.group_id]) groupPools[s.group_id] = new Set();
        groupPools[s.group_id].add(isIntPool(s) ? 'intermediate' : 'main');
        if (!groupMembers[s.group_id]) groupMembers[s.group_id] = [];
        groupMembers[s.group_id].push(s);
      }
    }
    const groupLabels = {};
    const groupsList = [];
    let groupIdx = 0;
    for (const [gid, count] of Object.entries(groupCounts)) {
      if (count > 1) {
        const letter = String.fromCharCode(65 + (groupIdx % 26));
        const isMixed = groupPools[gid]?.size > 1;
        const label = isMixed
          ? `Group ${letter} (${count} · Mixed)`
          : `Group ${letter} (${count})`;
        groupLabels[gid] = label;
        const members = [...(groupMembers[gid] || [])].sort((a, b) =>
          (a.player?.name || '').localeCompare(b.player?.name || '')
        );
        groupsList.push({ gid, label, isMixed, members });
        groupIdx++;
      }
    }

    const guaranteedPendingCount = lotteryPending.filter((s) => s.is_guaranteed).length;
    const mainGuaranteedPendingCount = mainLotteryPending.filter((s) => s.is_guaranteed).length;

    return {
      confirmed,
      mainLotteryPending,
      mainSelected,
      mainWaitlisted,
      mainGuaranteedPendingCount,
      lotteryPending,
      selected,
      waitlisted,
      helpers,
      spectators,
      groupLabels,
      groupsList,
      guaranteedPendingCount,
    };
  }, [signups]);

  const handleCopyRoster = async () => {
    if (!activeSession) return;
    const lines = [
      `*${activeSession.title}* (${formatSessionDate(activeSession.session_date)}${
        activeSession.event_time ? ` · ${activeSession.event_time}` : ''
      })`,
      activeSession.location || DEFAULT_LOCATION,
    ];

    if (stats.mainSelected.length > 0) {
      lines.push(
        '',
        `*${isBeginnerSession ? 'Selected Beginners' : 'Selected Players'} (${stats.mainSelected.length}/${activeSession.slot_cap ?? DEFAULT_BEGINNER_CAP}):*`,
        ...stats.mainSelected.map((s, idx) => `${idx + 1}. ${s.player.name}`)
      );
    }

    if (stats.mainWaitlisted.length > 0) {
      lines.push(
        '',
        `*${isBeginnerSession ? 'Beginner Waitlist' : 'Waitlist'} (${stats.mainWaitlisted.length}):*`,
        ...stats.mainWaitlisted.map(
          (s, idx) => `#${s.waitlist_order ?? idx + 1} ${s.player.name}`
        )
      );
    }

    if (stats.confirmed.length > 0) {
      lines.push(
        '',
        `*${isBeginnerSession ? 'Confirmed Beginners' : 'Confirmed Roster'} (${stats.confirmed.length}):*`,
        ...stats.confirmed.map((s, idx) => `${idx + 1}. ${s.player.name}`)
      );
    }

    if (isBeginnerSession && stats.selected.length > 0) {
      lines.push(
        '',
        `*Selected Intermediates (${stats.selected.length}/${activeSession.intermediate_slot_cap}):*`,
        ...stats.selected.map((s, idx) => `${idx + 1}. ${s.player.name}`)
      );
    }

    if (isBeginnerSession && stats.waitlisted.length > 0) {
      lines.push(
        '',
        `*Intermediate Waitlist (${stats.waitlisted.length}):*`,
        ...stats.waitlisted.map(
          (s, idx) => `#${s.waitlist_order ?? idx + 1} ${s.player.name}`
        )
      );
    }

    if (stats.spectators.length > 0) {
      lines.push(
        '',
        `*Spectators (${stats.spectators.length}):*`,
        ...stats.spectators.map((s, idx) => `${idx + 1}. ${s.player.name}`)
      );
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onToast('Roster copied to clipboard!');
    } catch {
      onToast('Could not copy to clipboard.', 'error');
    }
  };

  const windowState = getSessionWindowState(activeSession);
  const isBeginnerSession = activeSession?.level === 'Beginner';

  const runAction = async (fn, successMsg) => {
    setBusy(true);
    try {
      await fn();
      await onRefresh(selectedSessionId);
      if (successMsg) onToast(successMsg);
    } catch (err) {
      onToast(err.message || 'Action failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const getDefaultTitleForLevel = (lvl) =>
    lvl === 'All Levels' ? 'Open Gym' : `${lvl} Clinic`;

  const isDefaultClinicTitle = (title) => {
    const trimmed = (title || '').trim();
    return (
      !trimmed ||
      trimmed === 'Beginner Clinic' ||
      trimmed === 'Intermediate Clinic' ||
      trimmed === 'Open Gym'
    );
  };

  const handleNewDateChange = (dateStr) => {
    setNewDate(dateStr);
    const suggestedLevel = getAlternatingLevelForDate(dateStr);
    setNewLevel(suggestedLevel);
    setNewIsLottery(suggestedLevel === 'Beginner');
    setNewClosesAt(getDefaultSignupClosesAt(dateStr).closesLocal);
    if (isDefaultClinicTitle(newTitle)) {
      setNewTitle(getDefaultTitleForLevel(suggestedLevel));
    }
  };

  const handleNewLevelChange = (lvl) => {
    setNewLevel(lvl);
    setNewIsLottery(lvl === 'Beginner');
    if (isDefaultClinicTitle(newTitle)) {
      setNewTitle(getDefaultTitleForLevel(lvl));
    }
  };

  const handleCreateSession = async (e) => {
    e.preventDefault();
    const opensISO = fromDateTimeLocalValue(newOpensAt);
    const closesISO = fromDateTimeLocalValue(newClosesAt);
    if (opensISO && closesISO && new Date(closesISO) <= new Date(opensISO)) {
      onToast('Close time must be after open time.', 'error');
      return;
    }

    setBusy(true);
    try {
      const created = await store.createNewSession({
        title: newTitle.trim() || getDefaultTitleForLevel(newLevel),
        level: newLevel,
        sessionDate: newDate,
        eventTime: newEventTime.trim() || DEFAULT_EVENT_TIME,
        location: newLocation.trim() || DEFAULT_LOCATION,
        isLottery: newIsLottery,
        slotCap: Number(newSlotCap) || DEFAULT_BEGINNER_CAP,
        intermediateSlotCap: Number(newCap) || DEFAULT_INTERMEDIATE_CAP,
        pityTicketsGain: Number(newPityGain) || DEFAULT_PITY_TICKETS_GAIN,
        isOpen: newIsOpen,
        signupOpensAt: opensISO,
        signupClosesAt: closesISO,
        hostPhone: newHostPhone || null,
      });
      setShowNewForm(false);
      setNewOpensAt('');
      setNewClosesAt('');
      onSelectSession(created.id);
      await onRefresh(created.id);
      onToast(`Created ${created.title} (${formatSessionDate(created.session_date)}).`);
    } catch (err) {
      onToast(err.message || 'Failed to create clinic session.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveClinicInfo = async (e) => {
    e.preventDefault();
    if (!activeSession) return;
    const opensISO = fromDateTimeLocalValue(editOpensAt);
    const closesISO = fromDateTimeLocalValue(editClosesAt);
    if (opensISO && closesISO && new Date(closesISO) <= new Date(opensISO)) {
      onToast('Close time must be after open time.', 'error');
      return;
    }
    const patch = {
      title: editTitle.trim() || `${editLevel} Clinic`,
      level: editLevel,
      session_date: editDate || activeSession.session_date,
      event_time: editEventTime.trim() || DEFAULT_EVENT_TIME,
      location: editLocation.trim() || DEFAULT_LOCATION,
      is_lottery: Boolean(editIsLottery),
      slot_cap: Math.max(1, Number(editSlotCap) || DEFAULT_BEGINNER_CAP),
      signup_opens_at: opensISO,
      signup_closes_at: closesISO,
    };
    if (!isHostOnly) {
      patch.host_phone = editHostPhone || null;
    }
    await runAction(
      () => store.updateSession(activeSession.id, patch),
      'Clinic details updated.'
    );
    setShowInfoEditor(false);
  };

  const handleSaveSchedule = async (e) => {
    e.preventDefault();
    if (!activeSession) return;
    const normalized = editSchedule.trim() ? editSchedule.replace(/\r\n/g, '\n').trim() : null;
    await runAction(
      () => store.updateSession(activeSession.id, { schedule: normalized }),
      normalized
        ? 'Clinic schedule saved and visible on the sign-up page.'
        : 'Clinic schedule cleared and hidden from the sign-up page.'
    );
    setShowScheduleEditor(false);
  };

  const handleClearSchedule = async () => {
    if (!activeSession) return;
    await runAction(
      () => store.updateSession(activeSession.id, { schedule: null }),
      'Clinic schedule cleared and hidden from the sign-up page.'
    );
    setEditSchedule('');
    setShowScheduleEditor(false);
  };

  const isJointBeginnerLottery =
    isBeginnerSession && Boolean(activeSession?.is_lottery);

  const handleDrawMainLottery = async () => {
    if (!activeSession) return;
    if (isJointBeginnerLottery) {
      if (stats.mainLotteryPending.length + stats.lotteryPending.length === 0) {
        onToast('No pending lottery sign-ups to draw.', 'error');
        return;
      }
      await runAction(async () => {
        const res = await store.runClinicLottery(activeSession.id, {
          mainCap: Number(mainLotteryCap) || DEFAULT_BEGINNER_CAP,
          intermediateCap: Number(lotteryCap) || DEFAULT_INTERMEDIATE_CAP,
          pityGain: Number(pityGain) >= 0 ? Number(pityGain) : DEFAULT_PITY_TICKETS_GAIN,
        });
        onToast(
          `Joint lottery drawn! Selected ${res.mainSelectedCount} Beginner / ${res.intermediateSelectedCount} Intermediate, waitlisted ${res.mainWaitlistedCount} Beginner / ${res.intermediateWaitlistedCount} Intermediate (+${pityGain} pity ticket${Number(pityGain) === 1 ? '' : 's'}). Results remain hidden until you click "Show Results".`
        );
      });
      return;
    }
    if (stats.mainLotteryPending.length === 0) {
      onToast('No pending lottery sign-ups to draw.', 'error');
      return;
    }
    await runAction(async () => {
      const res = await store.runClinicLottery(activeSession.id, {
        pool: 'main',
        cap: Number(mainLotteryCap) || DEFAULT_BEGINNER_CAP,
        pityGain: Number(pityGain) >= 0 ? Number(pityGain) : DEFAULT_PITY_TICKETS_GAIN,
      });
      onToast(
        `Main lottery drawn! Selected ${res.selectedCount} player(s), waitlisted ${res.waitlistedCount} (+${pityGain} pity ticket${Number(pityGain) === 1 ? '' : 's'}). Results remain hidden until you click "Show Lottery Results".`
      );
    });
  };

  const handleResetMainLottery = async () => {
    if (!activeSession) return;
    if (
      !(await confirmDialog({
        title: isJointBeginnerLottery
          ? 'Reset Beginner & Intermediate Lotteries?'
          : 'Reset Main Lottery?',
        message: isJointBeginnerLottery
          ? 'Reset all selected and waitlisted players in both the Beginner and Intermediate pools back to pending and restore pity tickets?'
          : 'Reset all selected and waitlisted players in the main lottery back to pending and restore pity tickets?',
        confirmLabel: 'Reset Lottery',
        tone: 'amber',
      }))
    ) {
      return;
    }
    await runAction(
      () => store.resetClinicLottery(activeSession.id, isJointBeginnerLottery ? 'all' : 'main'),
      isJointBeginnerLottery
        ? 'Both Beginner and Intermediate lotteries reset and pity tickets restored.'
        : 'Main lottery reset and pity tickets restored.'
    );
  };

  const handleDrawLottery = async () => {
    if (!activeSession) return;
    if (isJointBeginnerLottery) {
      await handleDrawMainLottery();
      return;
    }
    if (stats.lotteryPending.length === 0) {
      onToast('No pending Intermediate sign-ups to draw.', 'error');
      return;
    }
    await runAction(async () => {
      const res = await store.runIntermediateLottery(
        activeSession.id,
        Number(lotteryCap) || DEFAULT_INTERMEDIATE_CAP,
        Number(pityGain) >= 0 ? Number(pityGain) : DEFAULT_PITY_TICKETS_GAIN
      );
      onToast(
        `Lottery drawn! Selected ${res.selectedCount} Intermediate player(s), waitlisted ${res.waitlistedCount} (+${pityGain} pity ticket${Number(pityGain) === 1 ? '' : 's'}). Results are hidden on the sign-up page until you click "Show Lottery Results".`
      );
    });
  };

  const handleResetLottery = async () => {
    if (!activeSession) return;
    if (isJointBeginnerLottery) {
      await handleResetMainLottery();
      return;
    }
    if (
      !(await confirmDialog({
        title: 'Reset Intermediate Lottery?',
        message:
          'Reset the Intermediate lottery for this session? This returns selected/waitlisted players to pending and restores their previous pity tickets.',
        confirmLabel: 'Reset Draw',
        tone: 'amber',
      }))
    ) {
      return;
    }
    await runAction(
      () => store.resetIntermediateLottery(activeSession.id),
      'Intermediate lottery reset and pity tickets restored.'
    );
  };

  const handleFillWaitlist = async () => {
    if (!activeSession) return;
    await runAction(async () => {
      const res = await store.fillClinicWaitlist(activeSession.id);
      const count = res?.promoted_count || 0;
      onToast(
        count > 0
          ? `Promoted ${count} player${count === 1 ? '' : 's'} from the waitlist.`
          : 'No eligible waitlisted players fit the remaining open spots.'
      );
    });
  };

  const handleManualAdd = async (e) => {
    e.preventDefault();
    if (!activeSession) return;

    let name = addName.trim();
    let phone = addPhone.trim();
    let skillLevel = addSkillLevel;

    if (addExistingPhone) {
      const found = players.find((p) => p.phone === addExistingPhone);
      if (found) {
        name = found.name;
        phone = found.phone;
        skillLevel = found.skill_level;
      }
    }

    const { status: parsedStatus, lotteryPool: parsedPool } = parseSignupOptionValue(addStatus);
    const targetWaitlist = parsedPool === 'intermediate' ? stats.waitlisted : stats.mainWaitlisted;
    const maxWaitlistOrder = targetWaitlist.reduce(
      (max, item) => Math.max(max, Number(item.waitlist_order) || 0),
      0
    );

    if (existingSignupForForm) {
      const displayName =
        name ||
        existingSignupForForm.player?.name ||
        formatPhone(existingSignupForForm.player_phone);
      const samePool =
        (existingSignupForForm.lottery_pool === 'intermediate' ? 'intermediate' : 'main') ===
        parsedPool;
      const nextWaitlistOrder =
        parsedStatus === 'waitlisted'
          ? (samePool && existingSignupForForm.waitlist_order) || maxWaitlistOrder + 1
          : null;

      await runAction(
        async () => {
          await store.updateSignupStatus(
            existingSignupForForm.id,
            parsedStatus,
            nextWaitlistOrder,
            parsedPool
          );
          setAddExistingPhone('');
          setAddName('');
          setAddPhone('');
          setShowAddPlayer(false);
        },
        `Updated ${displayName}'s status to ${getSignupStatusLabel(
          parsedStatus,
          parsedPool,
          isBeginnerSession
        )}.`
      );
      return;
    }

    const nextWaitlistOrder = parsedStatus === 'waitlisted' ? maxWaitlistOrder + 1 : null;

    await runAction(async () => {
      await store.addManualSignup(activeSession.id, {
        name,
        phone,
        skillLevel,
        status: parsedStatus,
        lotteryPool: parsedPool,
        waitlistOrder: nextWaitlistOrder,
      });
      setAddExistingPhone('');
      setAddName('');
      setAddPhone('');
      setShowAddPlayer(false);
    }, `Added ${name} to session.`);
  };

  return (
    <div className="space-y-6">
      {/* Top Bar: Session Switcher + New Week Button */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0 max-w-full">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 shrink-0">
              Clinic Week
            </label>
            <select
              value={activeSession?.id || ''}
              onChange={(e) => {
                onSelectSession(e.target.value);
                onRefresh(e.target.value);
              }}
              className="max-w-full min-w-0 truncate rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
            >
              {sessions.map((s) => {
                const title = s.title || '';
                const levelIncluded =
                  Boolean(s.level) &&
                  title.toLowerCase().includes(String(s.level).toLowerCase());
                return (
                  <option key={s.id} value={s.id}>
                    {formatShortSessionDate(s.session_date)} — {title}
                    {s.level && !levelIncluded ? ` (${s.level})` : ''}
                    {s.is_active ? ' ★ Live' : ''}
                  </option>
                );
              })}
            </select>

            {!isHostOnly && activeSession && !activeSession.is_active && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    () => store.setActiveSession(activeSession.id),
                    `Set "${activeSession.title}" as the active public sign-up week.`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition"
              >
                <Star className="w-3.5 h-3.5" />
                Set Live
              </button>
            )}

            {isHostOnly && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/40 bg-violet-500/15 px-3 py-1 text-xs font-semibold text-violet-200">
                <Shield className="w-3.5 h-3.5" />
                Host Access
              </span>
            )}
          </div>

          {!isHostOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowNewForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition"
              >
                <Plus className="w-4 h-4" />
                New Clinic Week
              </button>
            </div>
          )}
        </div>

        {/* New Week Creation Form */}
        {!isHostOnly && showNewForm && (
          <form
            onSubmit={handleCreateSession}
            className="rounded-xl border border-cyan-500/30 bg-slate-950/80 p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Set Up Next Saturday Clinic
                </h3>
                <p className="text-xs text-slate-400">
                  Defaults alternate Beginner / Intermediate every Saturday (starting Sat
                  12/5 Beginner). Creating a week makes it live on{' '}
                  <code className="text-cyan-300">/clinic</code>.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Saturday Date</label>
                <input
                  type="date"
                  required
                  value={newDate}
                  onChange={(e) => handleNewDateChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Clinic Level</label>
                <select
                  value={newLevel}
                  onChange={(e) => handleNewLevelChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
                >
                  <option value="Beginner">Beginner</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="All Levels">All Levels</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Session Title</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Beginner Clinic"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Time</label>
                <input
                  type="text"
                  value={newEventTime}
                  onChange={(e) => setNewEventTime(e.target.value)}
                  placeholder="9am-1pm"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Location</label>
                <input
                  type="text"
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  placeholder="CCUC South"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-cyan-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newIsLottery}
                    onChange={(e) => setNewIsLottery(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                  />
                  <span>Lottery System (1–4 Player Groups)</span>
                </label>
                {newIsLottery && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                    <span>{newLevel === 'Beginner' ? 'Beginner Cap:' : 'Slot Cap:'}</span>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={newSlotCap}
                      onChange={(e) => setNewSlotCap(e.target.value)}
                      className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white text-center focus:border-cyan-500 focus:outline-none"
                    />
                  </label>
                )}
              </div>

              {newLevel === 'Beginner' && (
                <>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      Intermediate Lottery Cap
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="40"
                      value={newCap}
                      onChange={(e) => setNewCap(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      Pity Tickets per Loss
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="20"
                      value={newPityGain}
                      onChange={(e) => setNewPityGain(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Sign-Up Opens (optional)
                </label>
                <input
                  type="datetime-local"
                  value={newOpensAt}
                  onChange={(e) => setNewOpensAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Sign-Up Closes (optional)
                </label>
                <input
                  type="datetime-local"
                  value={newClosesAt}
                  onChange={(e) => setNewClosesAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-400 mb-1">
                  Clinic Host (defaults to you)
                </label>
                <PlayerSelector
                  players={players}
                  value={players.find((p) => p.phone === newHostPhone) || null}
                  onChange={(p) => setNewHostPhone(p ? p.phone : '')}
                  placeholder="Select host player..."
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsOpen}
                  onChange={(e) => setNewIsOpen(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-900 text-cyan-500"
                />
                Open sign-ups immediately
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewForm(false)}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  Create &amp; Activate Week
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Active Session Details & Controls */}
      {activeSession && (
        <>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-bold text-white">{activeSession.title}</h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold border ${
                      isBeginnerSession
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                        : activeSession.level === 'All Levels'
                          ? 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
                          : 'bg-violet-500/15 border-violet-500/30 text-violet-300'
                    }`}
                  >
                    {activeSession.level}
                  </span>
                  {activeSession.is_active && (
                    <span className="rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2.5 py-0.5 text-xs font-semibold text-cyan-300">
                      Live
                    </span>
                  )}
                  {activeSession.extras_active && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                      <Sparkles className="w-3 h-3" />
                      Extras Active
                    </span>
                  )}
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    {formatSessionDate(activeSession.session_date)} · {activeSession.event_time}
                  </span>
                  <span>{activeSession.location}</span>
                  {activeSession.host_name && (
                    !isHostOnly && activeSession.host_phone && players.find((p) => p.phone === activeSession.host_phone) ? (
                      <button
                        type="button"
                        onClick={() =>
                          setInspectingPlayer(
                            players.find((p) => p.phone === activeSession.host_phone) || null
                          )
                        }
                        title="View host profile"
                        className="inline-flex items-center gap-1 text-violet-300 hover:text-violet-200 hover:underline decoration-violet-400/70 underline-offset-2 transition"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        Host: {activeSession.host_name}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-violet-300">
                        <Shield className="w-3.5 h-3.5" />
                        Host: {activeSession.host_name}
                      </span>
                    )
                  )}
                  {(activeSession.signup_opens_at || activeSession.signup_closes_at) && (
                    <span className="inline-flex items-center gap-1 text-cyan-300">
                      <Clock className="w-3.5 h-3.5" />
                      {activeSession.signup_opens_at
                        ? formatDateTime(activeSession.signup_opens_at)
                        : 'Now'}{' '}
                      –{' '}
                      {activeSession.signup_closes_at
                        ? formatDateTime(activeSession.signup_closes_at)
                        : 'Manual close'}
                    </span>
                  )}
                  {getDropPenaltyStartsAt(activeSession) && (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <Clock className="w-3.5 h-3.5" />
                      Free drops until {formatDateTime(getDropPenaltyStartsAt(activeSession))}
                    </span>
                  )}
                  {activeSession.waitlist_auto_filled_at && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-200">
                      <CheckCircle2 className="w-3 h-3" />
                      Waitlist Filled
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      () =>
                        store.updateSession(activeSession.id, {
                          is_open: !activeSession.is_open,
                        }),
                      activeSession.is_open
                        ? 'Sign-ups closed.'
                        : 'Sign-ups opened.'
                    )
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    windowState === 'open'
                      ? 'border border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                      : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  }`}
                >
                  {activeSession.is_open ? (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      Close Sign-Ups
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      Open Sign-Ups
                    </>
                  )}
                </button>

                {!isHostOnly && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        () =>
                          store.updateSession(activeSession.id, {
                            extras_active: !activeSession.extras_active,
                          }),
                        activeSession.extras_active
                          ? 'Clinic extras deactivated (will still auto-activate during clinic hours).'
                          : 'Clinic extras activated! Minigames are now unlocked.'
                      )
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      activeSession.extras_active
                        ? 'border border-emerald-500/45 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                        : 'border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {activeSession.extras_active ? 'Deactivate Extras' : 'Activate Extras'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (!showScheduleEditor) {
                      setEditSchedule(
                        activeSession.schedule?.trim()
                          ? activeSession.schedule
                          : DEFAULT_CLINIC_SCHEDULE_TEMPLATE
                      );
                    }
                    setShowScheduleEditor((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                    activeSession.schedule?.trim()
                      ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                      : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                  {activeSession.schedule?.trim() ? 'Edit Schedule' : 'Set Schedule'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditTitle(activeSession.title || '');
                    setEditLevel(activeSession.level || 'Beginner');
                    setEditDate(activeSession.session_date || '');
                    setEditEventTime(activeSession.event_time || DEFAULT_EVENT_TIME);
                    setEditLocation(activeSession.location || DEFAULT_LOCATION);
                    setEditIsLottery(Boolean(activeSession.is_lottery));
                    setEditSlotCap(activeSession.slot_cap ?? DEFAULT_BEGINNER_CAP);
                    setEditOpensAt(toDateTimeLocalValue(activeSession.signup_opens_at));
                    setEditClosesAt(toDateTimeLocalValue(activeSession.signup_closes_at));
                    setEditHostPhone(activeSession.host_phone || '');
                    setShowInfoEditor((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit Clinic
                </button>

                <button
                  type="button"
                  onClick={() => setShowAddPlayer((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Add / Edit Player
                </button>

                {(stats.confirmed.length > 0 || stats.selected.length > 0) && (
                  <button
                    type="button"
                    onClick={handleCopyRoster}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 transition"
                    title="Copy formatted roster for WhatsApp / group chat"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy Roster
                  </button>
                )}

                {!isHostOnly && sessions.length > 1 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        !(await confirmDialog({
                          title: 'Delete Clinic Session?',
                          message: `Delete "${activeSession.title}" (${formatSessionDate(activeSession.session_date)}) and all its sign-ups?`,
                          confirmLabel: 'Delete Session',
                          tone: 'danger',
                        }))
                      ) {
                        return;
                      }
                      runAction(async () => {
                        await store.deleteSession(activeSession.id);
                        onSelectSession(null);
                      }, 'Session deleted.');
                    }}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-rose-300 hover:bg-rose-500/20 transition"
                    title="Delete session"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Summary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[11px] text-slate-400">
                  {isBeginnerSession ? 'Confirmed Beginners' : 'Confirmed Players'}
                </div>
                <div className="text-xl font-bold text-emerald-300 mt-0.5">
                  {stats.confirmed.length}
                </div>
              </div>

              {isBeginnerSession && (
                <>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                    <div className="text-[11px] text-slate-400">Intermediate Pending</div>
                    <div className="text-xl font-bold text-amber-300 mt-0.5">
                      {stats.lotteryPending.length}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                    <div className="text-[11px] text-slate-400">
                      Intermediate Selected
                    </div>
                    <div className="text-xl font-bold text-cyan-300 mt-0.5">
                      {stats.selected.length} / {activeSession.intermediate_slot_cap}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                    <div className="text-[11px] text-slate-400">Intermediate Waitlist</div>
                    <div className="text-xl font-bold text-slate-300 mt-0.5">
                      {stats.waitlisted.length}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Clinic Schedule Editor */}
            {showScheduleEditor && (
              <form
                onSubmit={handleSaveSchedule}
                className="rounded-xl border border-cyan-500/30 bg-slate-950/85 p-4 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                      <ListOrdered className="w-3.5 h-3.5" />
                      Clinic Schedule
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      One item per line using <code className="text-cyan-300">time - activity</code>. Leave a blank line for a visual break. Visible on the sign-up page once saved.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditSchedule(DEFAULT_CLINIC_SCHEDULE_TEMPLATE)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition"
                  >
                    Reset Template
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Schedule Text
                    </label>
                    <textarea
                      rows={8}
                      value={editSchedule}
                      onChange={(e) => setEditSchedule(e.target.value)}
                      placeholder={DEFAULT_CLINIC_SCHEDULE_TEMPLATE}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs sm:text-sm font-mono text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none leading-relaxed"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Sign-Up Page Preview
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 min-h-[168px]">
                      {editSchedule.trim() ? (
                        <ClinicSchedule schedule={editSchedule} compact />
                      ) : (
                        <div className="h-full min-h-[140px] flex items-center justify-center text-xs text-slate-500 text-center px-4">
                          Empty schedule — saving will hide the schedule card on the sign-up page.
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div>
                    {activeSession.schedule?.trim() && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleClearSchedule}
                        className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 transition"
                      >
                        Clear Schedule
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowScheduleEditor(false)}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg bg-cyan-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                    >
                      Save Schedule
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* Consolidated Clinic Info Editor */}
            {showInfoEditor && (
              <form
                onSubmit={handleSaveClinicInfo}
                className="rounded-xl border border-slate-700 bg-slate-950/80 p-4 space-y-3"
              >
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Edit Clinic Details
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Session Title</label>
                    <input
                      type="text"
                      required
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Beginner Clinic"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Clinic Level</label>
                    <select
                      value={editLevel}
                      onChange={(e) => {
                        const nextLvl = e.target.value;
                        setEditLevel(nextLvl);
                        if (isDefaultClinicTitle(editTitle)) {
                          setEditTitle(getDefaultTitleForLevel(nextLvl));
                        }
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    >
                      <option value="Beginner">Beginner</option>
                      <option value="Intermediate">Intermediate</option>
                      <option value="All Levels">All Levels</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Date</label>
                    <input
                      type="date"
                      required
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Time</label>
                    <input
                      type="text"
                      value={editEventTime}
                      onChange={(e) => setEditEventTime(e.target.value)}
                      placeholder="9am-1pm"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Location</label>
                    <input
                      type="text"
                      value={editLocation}
                      onChange={(e) => setEditLocation(e.target.value)}
                      placeholder="CCUC South"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Sign-Up Opens</label>
                    <input
                      type="datetime-local"
                      value={editOpensAt}
                      onChange={(e) => setEditOpensAt(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Sign-Up Closes</label>
                    <input
                      type="datetime-local"
                      value={editClosesAt}
                      onChange={(e) => setEditClosesAt(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                  {!isHostOnly && (
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Clinic Host</label>
                      <PlayerSelector
                        players={players}
                        value={players.find((p) => p.phone === editHostPhone) || null}
                        onChange={(p) => setEditHostPhone(p ? p.phone : '')}
                        placeholder="Assign host..."
                      />
                    </div>
                  )}
                  <div className="sm:col-span-2 flex flex-wrap items-center gap-4 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-cyan-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editIsLottery}
                        onChange={(e) => setEditIsLottery(e.target.checked)}
                        className="rounded border-slate-600 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                      />
                      <span>Lottery System (Group Sign-Ups)</span>
                    </label>
                    {editIsLottery && (
                      <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                        <span>{editLevel === 'Beginner' ? 'Beginner Cap:' : 'Slot Cap:'}</span>
                        <input
                          type="number"
                          min="1"
                          max="100"
                          value={editSlotCap}
                          onChange={(e) => setEditSlotCap(e.target.value)}
                          className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white text-center focus:border-cyan-500 focus:outline-none"
                        />
                      </label>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditOpensAt('');
                      setEditClosesAt('');
                    }}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    Clear Window
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowInfoEditor(false)}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-cyan-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            )}

            {/* Manual Add / Edit Player Form */}
            {showAddPlayer && (
              <form
                onSubmit={handleManualAdd}
                className="rounded-xl border border-slate-700 bg-slate-950/80 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    {existingSignupForForm ? 'Edit Signed-Up Player' : 'Add or Edit Player in Session'}
                  </h3>
                  {existingSignupForForm && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-medium text-cyan-200">
                      Already signed up — current status:{' '}
                      <strong className="font-semibold">
                        {getSignupStatusLabel(
                          existingSignupForForm.status,
                          existingSignupForForm.lottery_pool,
                          isBeginnerSession
                        )}
                      </strong>
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-slate-400 mb-1">
                      Existing Player (optional)
                    </label>
                    <PlayerSelector
                      players={players}
                      value={players.find((item) => item.phone === addExistingPhone) || null}
                      onChange={(p) => {
                        if (p) {
                          setAddExistingPhone(p.phone);
                          setAddName(p.name);
                          setAddPhone(p.phone);
                          setAddSkillLevel(p.skill_level);
                          const existing =
                            signupsByPhone.get(p.phone) ||
                            signupsByPhone.get(normalizePhone(p.phone));
                          if (existing) {
                            setAddStatus(
                              getSignupOptionValue(existing.status, existing.lottery_pool)
                            );
                          }
                        } else {
                          setAddExistingPhone('');
                          setAddName('');
                          setAddPhone('');
                        }
                      }}
                      placeholder="Search player by name or phone (new or already signed up)..."
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Name</label>
                    <input
                      type="text"
                      required={!addExistingPhone}
                      value={addName}
                      onChange={(e) => {
                        setAddExistingPhone('');
                        setAddName(e.target.value);
                      }}
                      placeholder="Full Name"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Phone</label>
                    <input
                      type="tel"
                      required={!addExistingPhone}
                      value={addPhone}
                      onChange={(e) => {
                        setAddExistingPhone('');
                        setAddPhone(e.target.value);
                      }}
                      placeholder="10-digit phone"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Status</label>
                    <select
                      value={addStatus}
                      onChange={(e) => setAddStatus(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                    >
                      <option value="confirmed">Confirmed</option>
                      {(activeSession.is_lottery ||
                        (existingSignupForForm &&
                          existingSignupForForm.lottery_pool !== 'intermediate' &&
                          ['lottery_pending', 'selected', 'waitlisted'].includes(
                            existingSignupForForm.status
                          ))) && (
                        <>
                          <option value="main:lottery_pending">
                            {isBeginnerSession ? 'Beginner Lottery' : 'Clinic Lottery'}
                          </option>
                          <option value="main:selected">
                            {isBeginnerSession ? 'Selected (Beginner)' : 'Selected (Lottery)'}
                          </option>
                          <option value="main:waitlisted">
                            {isBeginnerSession ? 'Waitlisted (Beginner)' : 'Waitlisted'}
                          </option>
                        </>
                      )}
                      {(isBeginnerSession ||
                        (existingSignupForForm &&
                          existingSignupForForm.lottery_pool === 'intermediate' &&
                          ['lottery_pending', 'selected', 'waitlisted'].includes(
                            existingSignupForForm.status
                          ))) && (
                        <>
                          <option value="intermediate:lottery_pending">Intermediate Lottery</option>
                          <option value="intermediate:selected">Selected (Intermediate)</option>
                          <option value="intermediate:waitlisted">Waitlisted (Intermediate)</option>
                        </>
                      )}
                      <option value="helper">Helper (attendance only)</option>
                      <option value="spectator">Spectator</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  {!(addExistingPhone || existingSignupForForm) && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-400">New Player Level:</span>
                      <select
                        value={addSkillLevel}
                        onChange={(e) => setAddSkillLevel(e.target.value)}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white"
                      >
                        <option value="Beginner">Beginner</option>
                        <option value="Intermediate">Intermediate</option>
                      </select>
                    </div>
                  )}
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      onClick={() => setShowAddPlayer(false)}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={
                        busy ||
                        Boolean(
                          existingSignupForForm &&
                            getSignupOptionValue(
                              existingSignupForForm.status,
                              existingSignupForForm.lottery_pool
                            ) === addStatus
                        )
                      }
                      className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed transition"
                    >
                      {existingSignupForForm ? 'Update Status' : 'Add Player'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>

          {/* Sign-Up Groups Summary Card */}
          {stats.groupsList.length > 0 && (
            <div className="rounded-2xl border border-violet-500/30 bg-slate-900/80 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-violet-400" />
                  Sign-Up Groups ({stats.groupsList.length})
                </h3>
                <span className="text-[11px] text-slate-400">
                  Drawn together all-or-nothing
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {stats.groupsList.map((g) => (
                  <div
                    key={g.gid}
                    className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-violet-500/15 border border-violet-500/35 px-2.5 py-0.5 text-[11px] font-semibold text-violet-200">
                        {g.label}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {g.members.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setInspectingPlayer(m.player)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-200 hover:border-cyan-500/40 hover:text-cyan-200 transition"
                        >
                          <span>{m.player?.name || formatPhone(m.player_phone)}</span>
                          <span
                            className={`text-[10px] font-semibold ${
                              m.lottery_pool === 'intermediate'
                                ? 'text-violet-300'
                                : 'text-emerald-300/85'
                            }`}
                          >
                            {m.lottery_pool === 'intermediate' ? 'Int' : 'Beg'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Main / Beginner Lottery Panel (when is_lottery is enabled) */}
          {activeSession.is_lottery && (
            <div className="rounded-2xl border border-emerald-500/30 bg-slate-900/80 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-white flex flex-wrap items-center gap-2">
                    <Ticket className="w-5 h-5 text-emerald-400" />
                    {isBeginnerSession ? 'Beginner Player Lottery' : 'Clinic Player Lottery'} (Groups of 1–4)
                    {activeSession.lottery_drawn_at &&
                      (activeSession.lottery_results_visible ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2.5 py-0.5 text-xs font-semibold text-cyan-300">
                          <Eye className="w-3 h-3" />
                          Results Public
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 border border-violet-500/35 px-2.5 py-0.5 text-xs font-semibold text-violet-200">
                          <EyeOff className="w-3 h-3" />
                          Results Hidden
                        </span>
                      ))}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isJointBeginnerLottery ? (
                      <>
                        Mixed Beginner + Intermediate groups are drawn together across separate caps (
                        <strong className="text-slate-200">{mainLotteryCap || DEFAULT_BEGINNER_CAP}</strong> Beginner /{' '}
                        <strong className="text-slate-200">{lotteryCap || DEFAULT_INTERMEDIATE_CAP}</strong> Intermediate). Winners reset to 0 pity tickets; waitlisted players gain{' '}
                        <strong className="text-cyan-300">+{pityGain}</strong>.
                      </>
                    ) : (
                      <>
                        Weighted group lottery (default cap <strong className="text-slate-200">24</strong>). Winners reset to 0 pity tickets; waitlisted players gain{' '}
                        <strong className="text-cyan-300">+{pityGain}</strong>.
                      </>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 text-xs text-slate-300">
                    <span>Max Slots:</span>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={mainLotteryCap}
                      onChange={(e) => setMainLotteryCap(e.target.value)}
                      className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white text-center"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={
                      busy ||
                      (isJointBeginnerLottery
                        ? stats.mainLotteryPending.length + stats.lotteryPending.length === 0
                        : stats.mainLotteryPending.length === 0)
                    }
                    onClick={handleDrawMainLottery}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 transition"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    {isJointBeginnerLottery
                      ? `Draw Both (${stats.mainLotteryPending.length + stats.lotteryPending.length})`
                      : `Draw (${stats.mainLotteryPending.length})`}
                  </button>
                  {(stats.mainSelected.length > 0 || stats.mainWaitlisted.length > 0) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleResetMainLottery}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40 transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset
                    </button>
                  )}
                  {activeSession.lottery_drawn_at &&
                    stats.mainWaitlisted.length > 0 &&
                    stats.mainSelected.length < (activeSession.slot_cap ?? DEFAULT_BEGINNER_CAP) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleFillWaitlist}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 transition"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Fill Waitlist
                      </button>
                    )}
                  {activeSession.lottery_drawn_at && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            store.setLotteryResultsVisible(
                              activeSession.id,
                              !activeSession.lottery_results_visible
                            ),
                          activeSession.lottery_results_visible
                            ? 'Lottery results hidden.'
                            : 'Lottery results published!'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 transition"
                    >
                      {activeSession.lottery_results_visible ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          Hide Results
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          Show Results
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {stats.mainLotteryPending.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                    Pending Lottery Entries ({stats.mainLotteryPending.length})
                  </div>
                  <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                    {stats.mainLotteryPending.map((s) => (
                      <div
                        key={s.id}
                        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInspectingPlayer(s.player)}
                            className="font-medium text-white hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                          >
                            {s.player.name}
                          </button>
                          <span className="text-xs text-slate-400">
                            {formatPhone(s.player_phone)}
                          </span>
                          {s.group_id && stats.groupLabels[s.group_id] && (
                            <span className="rounded-full bg-violet-500/15 border border-violet-500/35 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
                              {stats.groupLabels[s.group_id]}
                            </span>
                          )}
                          <span className="text-[11px] text-cyan-300">
                            {playerLotteryWeight(s.player?.extra_tickets || 0)}x
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () =>
                                  store.toggleLotteryGuaranteed(activeSession.id, {
                                    signupId: s.id,
                                    groupId: s.group_id,
                                    isGuaranteed: !s.is_guaranteed,
                                  }),
                                s.is_guaranteed
                                  ? 'Removed guaranteed spot.'
                                  : 'Marked guaranteed spot.'
                              )
                            }
                            className={`rounded-lg border p-1.5 transition ${
                              s.is_guaranteed
                                ? 'border-amber-400/60 bg-amber-500/20 text-amber-300'
                                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-amber-300'
                            }`}
                            title={s.is_guaranteed ? 'Remove guaranteed spot' : 'Guarantee spot'}
                          >
                            <Star className={`w-3.5 h-3.5 ${s.is_guaranteed ? 'fill-amber-300' : ''}`} />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => store.updateSignupStatus(s.id, 'selected', null),
                                `Selected ${s.player.name}.`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20"
                          >
                            Select
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => store.removeSignup(s.id),
                                `Removed ${s.player.name}.`
                              )
                            }
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {stats.mainSelected.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                    Selected ({stats.mainSelected.length}/{activeSession.slot_cap ?? DEFAULT_BEGINNER_CAP})
                  </div>
                  <div className="divide-y divide-slate-800/80 rounded-xl border border-emerald-500/25 bg-emerald-950/15 overflow-hidden">
                    {stats.mainSelected.map((s, idx) => (
                      <div
                        key={s.id}
                        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-emerald-400/70 w-5">{idx + 1}.</span>
                          <button
                            type="button"
                            onClick={() => setInspectingPlayer(s.player)}
                            className="font-medium text-white hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                          >
                            {s.player.name}
                          </button>
                          <span className="text-xs text-slate-400">
                            {formatPhone(s.player_phone)}
                          </span>
                          {s.group_id && stats.groupLabels[s.group_id] && (
                            <span className="rounded-full bg-violet-500/15 border border-violet-500/35 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
                              {stats.groupLabels[s.group_id]}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () =>
                                  store.updateSignupStatus(
                                    s.id,
                                    'waitlisted',
                                    stats.mainWaitlisted.length + 1
                                  ),
                                `Moved ${s.player.name} to waitlist.`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-300 hover:bg-amber-500/20"
                          >
                            <ArrowDownCircle className="w-3.5 h-3.5" />
                            Waitlist
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => store.removeSignup(s.id),
                                `Removed ${s.player.name}.`
                              )
                            }
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {stats.mainWaitlisted.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Waitlist ({stats.mainWaitlisted.length})
                  </div>
                  <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                    {stats.mainWaitlisted.map((s, idx) => (
                      <div
                        key={s.id}
                        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-slate-500 w-7">
                            #{s.waitlist_order ?? idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => setInspectingPlayer(s.player)}
                            className="font-medium text-slate-200 hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                          >
                            {s.player.name}
                          </button>
                          <span className="text-xs text-slate-400">
                            {formatPhone(s.player_phone)}
                          </span>
                          {s.group_id && stats.groupLabels[s.group_id] && (
                            <span className="rounded-full bg-violet-500/15 border border-violet-500/35 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
                              {stats.groupLabels[s.group_id]}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => store.updateSignupStatus(s.id, 'selected', null),
                                `Promoted ${s.player.name} from waitlist.`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20"
                          >
                            <ArrowUpCircle className="w-3.5 h-3.5" />
                            Promote
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => store.removeSignup(s.id),
                                `Removed ${s.player.name}.`
                              )
                            }
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {stats.mainLotteryPending.length === 0 &&
                stats.mainSelected.length === 0 &&
                stats.mainWaitlisted.length === 0 && (
                  <p className="text-xs text-slate-500 italic">
                    No players have entered this lottery yet.
                  </p>
                )}
            </div>
          )}

          {/* Beginner Clinic: Intermediate Pity Lottery Panel */}
          {isBeginnerSession && (
            <div className="rounded-2xl border border-cyan-500/30 bg-slate-900/80 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-white flex flex-wrap items-center gap-2">
                    <Ticket className="w-5 h-5 text-cyan-400" />
                    Intermediate Player Lottery (Pity System)
                    {activeSession.lottery_drawn_at && (
                      activeSession.lottery_results_visible ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2.5 py-0.5 text-xs font-semibold text-cyan-300">
                          <Eye className="w-3 h-3" />
                          Results Public
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 border border-violet-500/35 px-2.5 py-0.5 text-xs font-semibold text-violet-200">
                          <EyeOff className="w-3 h-3" />
                          Results Hidden
                        </span>
                      )
                    )}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Each player gets <strong className="text-slate-200">1 + pity tickets</strong>{' '}
                    entries. Winners reset to 0 pity tickets; waitlisted players gain{' '}
                    <strong className="text-cyan-300">+{pityGain}</strong> pity ticket
                    {Number(pityGain) === 1 ? '' : 's'} for next time.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 text-xs text-slate-300">
                    <span>Max Slots:</span>
                    <input
                      type="number"
                      min="0"
                      max="40"
                      value={lotteryCap}
                      onChange={(e) => setLotteryCap(e.target.value)}
                      className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white text-center"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 text-xs text-slate-300">
                    <span>Pity +</span>
                    <input
                      type="number"
                      min="0"
                      max="20"
                      value={pityGain}
                      onChange={(e) => setPityGain(e.target.value)}
                      className="w-14 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white text-center"
                    />
                  </div>

                  {stats.guaranteedPendingCount > 0 && (() => {
                    const effectiveCap = Number(lotteryCap) || 0;
                    const available = Math.max(0, effectiveCap - stats.selected.length);
                    const overCap = stats.guaranteedPendingCount > available;
                    return (
                      <span
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                          overCap
                            ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                            : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                        }`}
                        title={
                          overCap
                            ? `Guaranteed entries (${stats.guaranteedPendingCount}) exceed available slots (${available})`
                            : `${stats.guaranteedPendingCount} of ${available} available slots guaranteed`
                        }
                      >
                        {overCap ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-300" />
                        ) : (
                          <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                        )}
                        {stats.guaranteedPendingCount} / {available} guaranteed
                      </span>
                    );
                  })()}

                  <button
                    type="button"
                    disabled={
                      busy ||
                      (isJointBeginnerLottery
                        ? stats.mainLotteryPending.length + stats.lotteryPending.length === 0
                        : stats.lotteryPending.length === 0)
                    }
                    onClick={handleDrawLottery}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 transition"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    {isJointBeginnerLottery
                      ? `Draw Both (${stats.mainLotteryPending.length + stats.lotteryPending.length})`
                      : `Draw Lottery (${stats.lotteryPending.length})`}
                  </button>

                  {activeSession.lottery_drawn_at &&
                    stats.waitlisted.length > 0 &&
                    stats.selected.length < (activeSession.intermediate_slot_cap ?? DEFAULT_INTERMEDIATE_CAP) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleFillWaitlist}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 transition"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Fill Waitlist
                      </button>
                    )}

                  {activeSession.lottery_drawn_at && (
                    activeSession.lottery_results_visible ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            () => store.setLotteryResultsVisible(activeSession.id, false),
                            'Intermediate lottery results hidden on the sign-up page.'
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/15 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-50 transition"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        Hide Lottery Results
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          if (
                            await confirmDialog({
                              title: 'Publish Lottery Results?',
                              message:
                                'Publish Intermediate lottery results to the public clinic sign-up page? Players will immediately see who was selected and waitlisted.',
                              confirmLabel: 'Show Results',
                              tone: 'emerald',
                            })
                          ) {
                            runAction(
                              () => store.setLotteryResultsVisible(activeSession.id, true),
                              'Intermediate lottery results are now visible on the sign-up page!'
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Show Lottery Results
                      </button>
                    )
                  )}

                  {(activeSession.lottery_drawn_at ||
                    stats.selected.length > 0 ||
                    stats.waitlisted.length > 0) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleResetLottery}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Draw
                    </button>
                  )}
                </div>
              </div>

              {/* Hidden Results Banner */}
              {activeSession.lottery_drawn_at && !activeSession.lottery_results_visible && (
                <div className="rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <EyeOff className="w-4 h-4 text-violet-300 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-white">
                        Intermediate Lottery Results Are Currently Hidden on the Sign-Up Page
                      </p>
                      <p className="text-xs text-violet-200/85 mt-0.5">
                        Review the selected and waitlisted players below, then click{' '}
                        <strong>Show Lottery Results</strong> to publish them to players.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await confirmDialog({
                          title: 'Publish Lottery Results?',
                          message:
                            'Publish Intermediate lottery results to the public clinic sign-up page? Players will immediately see who was selected and waitlisted.',
                          confirmLabel: 'Show Results',
                          tone: 'emerald',
                        })
                      ) {
                        runAction(
                          () => store.setLotteryResultsVisible(activeSession.id, true),
                          'Intermediate lottery results are now visible on the sign-up page!'
                        );
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition shrink-0"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Show Lottery Results
                  </button>
                </div>
              )}

              {/* Pending Lottery Pool */}
              {stats.lotteryPending.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                    Pending Lottery Entries ({stats.lotteryPending.length})
                  </div>
                  <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                    {stats.lotteryPending.map((s) => {
                      const extra = s.player?.extra_tickets || 0;
                      const weight = playerLotteryWeight(extra);
                      return (
                        <div
                          key={s.id}
                          className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setInspectingPlayer(s.player)}
                              title="View player profile"
                              className="font-medium text-white hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                            >
                              {s.player.name}
                            </button>
                            <span className="text-xs text-slate-400">
                              {formatPhone(s.player_phone)}
                            </span>
                            {s.group_id && stats.groupLabels[s.group_id] && (
                              <span className="rounded-full bg-violet-500/15 border border-violet-500/35 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
                                {stats.groupLabels[s.group_id]}
                              </span>
                            )}
                            <span className="rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2 py-0.5 text-[11px] font-semibold text-cyan-300">
                              {weight}x weight ({extra} pity)
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(
                                  () =>
                                    store.toggleLotteryGuaranteed(activeSession.id, {
                                      signupId: s.id,
                                      groupId: s.group_id || null,
                                      isGuaranteed: !s.is_guaranteed,
                                    }),
                                  s.is_guaranteed
                                    ? `Removed guaranteed entry for ${
                                        s.group_id && stats.groupLabels[s.group_id]
                                          ? stats.groupLabels[s.group_id]
                                          : s.player.name
                                      }.`
                                    : `Marked ${
                                        s.group_id && stats.groupLabels[s.group_id]
                                          ? stats.groupLabels[s.group_id]
                                          : s.player.name
                                      } for guaranteed entry.`
                                )
                              }
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                s.is_guaranteed
                                  ? 'border-amber-400/60 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                                  : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                              }`}
                              title="Guarantee entry when the lottery is drawn"
                            >
                              <Star
                                className={`w-3 h-3 ${s.is_guaranteed ? 'fill-amber-300 text-amber-300' : ''}`}
                              />
                              {s.is_guaranteed ? 'Guaranteed' : 'Guarantee'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(
                                  () => store.updateSignupStatus(s.id, 'selected', null),
                                  `Manually selected ${s.player.name}.`
                                )
                              }
                              className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20"
                              title="Manually select"
                            >
                              Select
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(
                                  () => store.removeSignup(s.id),
                                  `Removed ${s.player.name}.`
                                )
                              }
                              className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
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
              )}

              {/* Selected Intermediate Players */}
              {stats.selected.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                    Selected Intermediate Players ({stats.selected.length}/
                    {activeSession.intermediate_slot_cap})
                  </div>
                  <div className="divide-y divide-slate-800/80 rounded-xl border border-cyan-500/25 bg-cyan-950/15 overflow-hidden">
                    {stats.selected.map((s, idx) => (
                      <div
                        key={s.id}
                        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-cyan-400/70 w-5">{idx + 1}.</span>
                          <button
                            type="button"
                            onClick={() => setInspectingPlayer(s.player)}
                            title="View player profile"
                            className="font-medium text-white hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                          >
                            {s.player.name}
                          </button>
                          <span className="text-xs text-slate-400">
                            {formatPhone(s.player_phone)}
                          </span>
                          {s.group_id && stats.groupLabels[s.group_id] && (
                            <span className="rounded-full bg-violet-500/15 border border-violet-500/35 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
                              {stats.groupLabels[s.group_id]}
                            </span>
                          )}
                          {s.lottery_weight && (
                            <span className="text-[11px] text-slate-400">
                              (drawn at {Number(s.lottery_weight)}x)
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () =>
                                  store.updateSignupStatus(
                                    s.id,
                                    'waitlisted',
                                    stats.waitlisted.length + 1
                                  ),
                                `Moved ${s.player.name} to waitlist.`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-300 hover:bg-amber-500/20"
                          >
                            <ArrowDownCircle className="w-3.5 h-3.5" />
                            Waitlist
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => store.removeSignup(s.id),
                                `Removed ${s.player.name}.`
                              )
                            }
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Waitlisted Intermediate Players */}
              {stats.waitlisted.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Intermediate Waitlist ({stats.waitlisted.length})
                  </div>
                  <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                    {stats.waitlisted.map((s, idx) => (
                      <div
                        key={s.id}
                        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-slate-500 w-6">
                            #{s.waitlist_order ?? idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => setInspectingPlayer(s.player)}
                            title="View player profile"
                            className="font-medium text-slate-200 hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                          >
                            {s.player.name}
                          </button>
                          <span className="text-xs text-slate-400">
                            {formatPhone(s.player_phone)}
                          </span>
                          {s.group_id && stats.groupLabels[s.group_id] && (
                            <span className="rounded-full bg-violet-500/15 border border-violet-500/35 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
                              {stats.groupLabels[s.group_id]}
                            </span>
                          )}
                          <span className="text-[11px] text-cyan-300/80">
                            Now {s.player?.extra_tickets || 0} pity tickets
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => store.updateSignupStatus(s.id, 'selected', null),
                                `Promoted ${s.player.name} from waitlist.`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20"
                          >
                            <ArrowUpCircle className="w-3.5 h-3.5" />
                            Promote
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => store.updateSignupStatus(s.id, 'helper', null),
                                `Moved ${s.player.name} to Helper.`
                              )
                            }
                            title="Move from waitlist to Clinic Helper"
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-xs text-sky-300 hover:bg-sky-500/20"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            Helper
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => store.removeSignup(s.id),
                                `Removed ${s.player.name}.`
                              )
                            }
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {stats.lotteryPending.length === 0 &&
                stats.selected.length === 0 &&
                stats.waitlisted.length === 0 && (
                  <p className="text-xs text-slate-500 italic">
                    No Intermediate players have signed up for this Beginner clinic yet.
                  </p>
                )}
            </div>
          )}

          {/* Confirmed Roster List */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              {isBeginnerSession ? 'Confirmed Beginners' : 'Confirmed Sign-Ups'} (
              {stats.confirmed.length})
            </h3>

            {stats.confirmed.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500">
                No confirmed sign-ups yet for this session.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                {stats.confirmed.map((s, idx) => (
                  <div
                    key={s.id}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-slate-500 w-5">{idx + 1}.</span>
                        <button
                          type="button"
                          onClick={() => setInspectingPlayer(s.player)}
                          title="View player profile"
                          className="font-medium text-white hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                        >
                          {s.player.name}
                        </button>
                        <span className="text-xs text-slate-400">
                          {formatPhone(s.player_phone)}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium border ${
                            s.player.skill_level === 'Intermediate'
                              ? 'bg-violet-500/15 border-violet-500/30 text-violet-300'
                              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                          }`}
                        >
                          {s.player.skill_level}
                        </span>
                      </div>
                      {(s.heard_about_clinic ||
                        s.player?.heard_about_clinic ||
                        s.self_reported_skill ||
                        s.player?.self_reported_skill) && (
                        <div className="pl-7 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
                          {(s.self_reported_skill || s.player?.self_reported_skill) && (
                            <span>
                              Skill:{' '}
                              <strong className="text-cyan-200 font-medium">
                                {s.self_reported_skill || s.player?.self_reported_skill}
                              </strong>
                            </span>
                          )}
                          {(s.heard_about_clinic || s.player?.heard_about_clinic) && (
                            <span>
                              Heard via:{' '}
                              <strong className="text-slate-200 font-medium">
                                {s.heard_about_clinic || s.player?.heard_about_clinic}
                              </strong>
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () => store.removeSignup(s.id),
                          `Removed ${s.player.name}.`
                        )
                      }
                      className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                      title="Remove signup"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Helpers (Admin-only, hidden from public signup lists, counts toward attendance) */}
          <div className="rounded-2xl border border-sky-500/25 bg-slate-900/80 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <HandHelping className="w-5 h-5 text-sky-400" />
                  Helpers ({stats.helpers.length})
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Not shown on public sign-up lists, but counted toward clinic attendance.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAddStatus('helper');
                  setShowAddPlayer(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 transition"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add Helper
              </button>
            </div>

            {stats.helpers.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-500">
                No helpers added for this session.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                {stats.helpers.map((s, idx) => (
                  <div
                    key={s.id}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-slate-500 w-5">{idx + 1}.</span>
                      <button
                        type="button"
                        onClick={() => setInspectingPlayer(s.player)}
                        title="View player profile"
                        className="font-medium text-white hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                      >
                        {s.player.name}
                      </button>
                      <span className="text-xs text-slate-400">
                        {formatPhone(s.player_phone)}
                      </span>
                      <span className="rounded-full bg-sky-500/15 border border-sky-500/35 px-2 py-0.5 text-[11px] font-medium text-sky-300">
                        Helper
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () => store.removeSignup(s.id),
                          `Removed helper ${s.player.name}.`
                        )
                      }
                      className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                      title="Remove helper"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Spectators */}
          {stats.spectators.length > 0 && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Eye className="w-5 h-5 text-cyan-400" />
                Spectators ({stats.spectators.length})
              </h3>
              <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                {stats.spectators.map((s, idx) => (
                  <div
                    key={s.id}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-slate-500 w-5">{idx + 1}.</span>
                      <button
                        type="button"
                        onClick={() => setInspectingPlayer(s.player)}
                        title="View player profile"
                        className="font-medium text-white hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                      >
                        {s.player.name}
                      </button>
                      <span className="text-xs text-slate-400">
                        {formatPhone(s.player_phone)}
                      </span>
                      <span className="rounded-full bg-slate-800 border border-slate-700 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                        {s.player.skill_level}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () => store.removeSignup(s.id),
                          `Removed spectator ${s.player.name}.`
                        )
                      }
                      className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                      title="Remove spectator"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {inspectingPlayer && (
        <AdminPlayerProfileModal
          player={inspectingPlayer}
          scope="clinic"
          onClose={() => setInspectingPlayer(null)}
        />
      )}
    </div>
  );
}
