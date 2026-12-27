import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Scale,
  Trophy,
  Trash2,
  ArrowLeftRight,
  CheckCircle2,
  Sparkles,
  Users,
  RotateCcw,
  GripVertical,
  Radio,
  X,
  ClipboardList,
  UserPlus,
  Phone,
  Eye,
  EyeOff,
  Maximize2,
  ChevronDown,
  ChevronUp,
  UserMinus,
  AlertTriangle,
  Info,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  DEFAULT_NUM_TEAMS,
  DEFAULT_RATING,
  RATING_IMBALANCE_NOTICE_THRESHOLD,
  auditManualTeams,
  autoBalanceTeams,
  calculateMatchRatingUpdate,
  formatPhone,
  generateDynamicOpenGymMatchups,
  getLiveGameWinner,
} from '../../lib/opengymAlgorithms';
import PlayerSelector from '../PlayerSelector';
import AdminPlayerProfileModal from '../AdminPlayerProfileModal';
import OpenGymLiveScoreboard from './OpenGymLiveScoreboard';
import { confirmDialog } from '../../lib/confirmDialog';

const TEAM_COLORS = [
  'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  'border-amber-500/40 bg-amber-500/10 text-amber-300',
  'border-violet-500/40 bg-violet-500/10 text-violet-300',
  'border-rose-500/40 bg-rose-500/10 text-rose-300',
  'border-blue-500/40 bg-blue-500/10 text-blue-300',
];

const POSITION_SORT_ORDER = {
  Setter: 0,
  'Outside Hitter': 1,
  Opposite: 2,
  'Middle Blocker': 3,
  'Libero / DS': 4,
};

const PLAYER_SORT_OPTIONS = [
  { id: 'name', label: 'A–Z' },
  { id: 'rating', label: 'Rating' },
  { id: 'position', label: 'Position' },
];

const POSITION_META = {
  Setter: { short: 'S', cls: 'bg-cyan-500/15 border-cyan-500/35 text-cyan-200' },
  'Outside Hitter': { short: 'OH', cls: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200' },
  Opposite: { short: 'OPP', cls: 'bg-amber-500/15 border-amber-500/35 text-amber-200' },
  'Middle Blocker': { short: 'MB', cls: 'bg-violet-500/15 border-violet-500/35 text-violet-200' },
  'Libero / DS': { short: 'L/DS', cls: 'bg-rose-500/15 border-rose-500/35 text-rose-200' },
};

function PositionBadge({ position, positions }) {
  const list =
    Array.isArray(positions) && positions.length > 0
      ? positions
      : position
        ? [position]
        : [];
  if (list.length === 0) return null;
  const primary = list[0];
  const secondary = list.slice(1);
  const meta = POSITION_META[primary] || {
    short: primary,
    cls: 'bg-slate-800 border-slate-700 text-slate-300',
  };
  const ordinals = ['1st', '2nd', '3rd', '4th', '5th'];
  const fullTooltip = list
    .map((p, idx) => `${ordinals[idx] || `#${idx + 1}`}: ${p}`)
    .join(' · ');

  return (
    <span className="inline-flex items-center gap-1" title={fullTooltip}>
      <span
        className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${meta.cls}`}
      >
        {meta.short}
      </span>
      {secondary.length > 0 && (
        <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-500 leading-none">
          /
          {secondary
            .map((p) => (POSITION_META[p]?.short || p))
            .join(',')}
        </span>
      )}
    </span>
  );
}

export default function AdminTeamsTab({
  store,
  data,
  onRefresh,
  onToast,
  view = 'all',
}) {
  const { activeSession, signups, matches, players = [], scorers = [], pastTeamHistory = [] } = data;
  const maxAssignedTeam = useMemo(() => {
    let maxT = 0;
    for (const s of signups) {
      if (s.status === 'selected' && s.team_number && Number(s.team_number) > maxT) {
        maxT = Number(s.team_number);
      }
    }
    return maxT;
  }, [signups]);
  const [numTeams, setNumTeams] = useState(() =>
    maxAssignedTeam >= 2 ? maxAssignedTeam : DEFAULT_NUM_TEAMS
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (maxAssignedTeam > numTeams && maxAssignedTeam <= 6) {
      setNumTeams(maxAssignedTeam);
    }
  }, [maxAssignedTeam, numTeams]);

  // Per-session scorer management state
  const [selectedNewScorer, setSelectedNewScorer] = useState(null);
  const [scorerBusy, setScorerBusy] = useState(false);

  // Matchup score recorder state
  const [teamA, setTeamA] = useState(1);
  const [teamB, setTeamB] = useState(2);
  const [scoreA, setScoreA] = useState('21');
  const [scoreB, setScoreB] = useState('17');
  const [selectedChipId, setSelectedChipId] = useState('r1');
  const [manualRecorderOpen, setManualRecorderOpen] = useState(false);

  // Live game setup state
  const [liveGame, setLiveGame] = useState(data.liveGame || null);
  const [winningScoreMode, setWinningScoreMode] = useState('21'); // '21' | '25' | 'custom'
  const [customWinningScore, setCustomWinningScore] = useState('15');
  const [settingLive, setSettingLive] = useState(false);
  const [scoreboardOpen, setScoreboardOpen] = useState(false);
  const [expandedMatchId, setExpandedMatchId] = useState(null);

  const playersByPhone = useMemo(
    () => Object.fromEntries((players || []).map((p) => [p.phone, p])),
    [players]
  );

  useEffect(() => {
    setLiveGame(data.liveGame || null);
  }, [data.liveGame]);

  useEffect(() => {
    if (!activeSession?.id || !store.subscribeToLiveGame) return undefined;
    return store.subscribeToLiveGame(activeSession.id, (next) => {
      setLiveGame(next);
      if (!next) {
        setScoreboardOpen(false);
      }
    });
  }, [activeSession?.id, store]);

  const handleCloseScoreboard = useCallback(() => {
    setScoreboardOpen(false);
  }, []);

  const handleUpdateLiveScore = useCallback(
    async (nextScoreA, nextScoreB) => {
      if (!activeSession?.id) return;
      const updated = await store.updateLiveScore(activeSession.id, nextScoreA, nextScoreB);
      if (updated) {
        setLiveGame(updated);
      }
    },
    [activeSession?.id, store]
  );

  const requestFullscreenAndOpenScoreboard = useCallback(() => {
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
      Promise.resolve(window.screen?.orientation?.lock?.('landscape')).catch(() => {});
    }
    setScoreboardOpen(true);
  }, []);

  const effectiveWinningScore =
    winningScoreMode === 'custom'
      ? Math.max(1, Math.min(99, Math.round(Number(customWinningScore) || 0)))
      : Number(winningScoreMode);

  // Click-to-swap helper
  const [swapSource, setSwapSource] = useState(null);

  // Manual team audit mode toggle (hidden by default)
  const [auditMode, setAuditMode] = useState(false);

  // Keep sign-up groups together during autobalance & audit (off by default)
  const [preserveGroups, setPreserveGroups] = useState(false);

  // Auto-collapse the Team Arrangement & Autobalance controls card on mobile (< 768px)
  const [teamControlsExpanded, setTeamControlsExpanded] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  // Player sort order inside team cards & unassigned pool (alphabetical by default)
  const [playerSortBy, setPlayerSortBy] = useState('name'); // 'name' | 'rating' | 'position'
  const [inspectingPlayer, setInspectingPlayer] = useState(null);

  // Drag-and-drop state
  const [draggingSignup, setDraggingSignup] = useState(null);
  const [dragOverZone, setDragOverZone] = useState(null); // null | 'unassigned' | teamNumber (1..N)

  const selectedSignups = useMemo(
    () => signups.filter((s) => s.status === 'selected' && s.player),
    [signups]
  );

  const teamBuckets = useMemo(() => {
    const buckets = {};
    for (let t = 1; t <= numTeams; t++) buckets[t] = [];
    const unassigned = [];

    for (const s of selectedSignups) {
      const t = s.team_number;
      if (t && t >= 1 && t <= numTeams) {
        buckets[t].push(s);
      } else {
        unassigned.push(s);
      }
    }

    const compareSignups = (a, b) => {
      const nameA = String(a.player?.name || '');
      const nameB = String(b.player?.name || '');
      if (playerSortBy === 'rating') {
        const diff =
          Number(b.player?.rating || DEFAULT_RATING) -
          Number(a.player?.rating || DEFAULT_RATING);
        if (diff !== 0) return diff;
        return nameA.localeCompare(nameB);
      }
      if (playerSortBy === 'position') {
        const rankA = POSITION_SORT_ORDER[a.player?.preferred_position] ?? 99;
        const rankB = POSITION_SORT_ORDER[b.player?.preferred_position] ?? 99;
        if (rankA !== rankB) return rankA - rankB;
        return nameA.localeCompare(nameB);
      }
      return nameA.localeCompare(nameB);
    };

    for (let t = 1; t <= numTeams; t++) {
      buckets[t].sort(compareSignups);
    }
    unassigned.sort(compareSignups);

    return { buckets, unassigned };
  }, [selectedSignups, numTeams, playerSortBy]);

  const teamAvgs = useMemo(() => {
    const avgs = {};
    for (let t = 1; t <= numTeams; t++) {
      const list = teamBuckets.buckets[t];
      avgs[t] =
        list.length > 0
          ? list.reduce((sum, s) => sum + Number(s.player?.rating || DEFAULT_RATING), 0) /
            list.length
          : 0;
    }
    return avgs;
  }, [teamBuckets, numTeams]);

  const ratingSpread = useMemo(() => {
    const activeAvgs = Object.values(teamAvgs).filter((v) => v > 0);
    if (activeAvgs.length < 2) return 0;
    return Math.round((Math.max(...activeAvgs) - Math.min(...activeAvgs)) * 10) / 10;
  }, [teamAvgs]);

  // Map multi-player signup groups to short labels (G1, G2, ...) for visual reference
  const multiGroupLabels = useMemo(() => {
    const counts = {};
    for (const s of selectedSignups) {
      if (s.group_id) counts[s.group_id] = (counts[s.group_id] || 0) + 1;
    }
    const labels = {};
    let idx = 1;
    for (const [gid, cnt] of Object.entries(counts)) {
      if (cnt >= 2) {
        labels[gid] = `G${idx++}`;
      }
    }
    return labels;
  }, [selectedSignups]);

  const manualAudit = useMemo(
    () =>
      auditManualTeams({
        buckets: teamBuckets.buckets,
        numTeams,
        pastTeamHistory,
        ratingImbalanceThreshold: RATING_IMBALANCE_NOTICE_THRESHOLD,
        preserveGroups,
      }),
    [teamBuckets.buckets, numTeams, pastTeamHistory, preserveGroups]
  );

  const standings = useMemo(() => {
    const table = {};
    for (let t = 1; t <= numTeams; t++) {
      table[t] = { team: t, wins: 0, losses: 0, pf: 0, pa: 0 };
    }
    for (const m of matches) {
      if (!table[m.team_a]) table[m.team_a] = { team: m.team_a, wins: 0, losses: 0, pf: 0, pa: 0 };
      if (!table[m.team_b]) table[m.team_b] = { team: m.team_b, wins: 0, losses: 0, pf: 0, pa: 0 };
      table[m.team_a].pf += Number(m.score_a);
      table[m.team_a].pa += Number(m.score_b);
      table[m.team_b].pf += Number(m.score_b);
      table[m.team_b].pa += Number(m.score_a);
      if (Number(m.score_a) > Number(m.score_b)) {
        table[m.team_a].wins += 1;
        table[m.team_b].losses += 1;
      } else if (Number(m.score_b) > Number(m.score_a)) {
        table[m.team_b].wins += 1;
        table[m.team_a].losses += 1;
      }
    }
    return Object.values(table).sort(
      (a, b) => b.wins - a.wins || (b.pf - b.pa) - (a.pf - a.pa)
    );
  }, [matches, numTeams]);

  const matchupChips = useMemo(
    () => generateDynamicOpenGymMatchups(numTeams, matches),
    [numTeams, matches]
  );

  const matchPreview = useMemo(() => {
    const listA = teamBuckets.buckets[teamA] || [];
    const listB = teamBuckets.buckets[teamB] || [];
    if (teamA === teamB || listA.length === 0 || listB.length === 0) return null;
    return calculateMatchRatingUpdate(
      listA.map((s) => Number(s.player?.rating || DEFAULT_RATING)),
      listB.map((s) => Number(s.player?.rating || DEFAULT_RATING)),
      Number(scoreA),
      Number(scoreB)
    );
  }, [teamBuckets, teamA, teamB, scoreA, scoreB]);

  const handleAutoBalance = async () => {
    if (selectedSignups.length < 2) {
      onToast('Select players via the lottery first before autobalancing teams.', 'error');
      return;
    }
    setBusy(true);
    try {
      const payload = selectedSignups.map((s) => ({
        signupId: s.id,
        playerId: s.player_phone,
        name: s.player?.name || 'Player',
        rating: Number(s.player?.rating || DEFAULT_RATING),
        groupId: s.group_id || null,
      }));
      const balanced = autoBalanceTeams(payload, numTeams, { preserveGroups });
      await store.updateTeamAssignments(balanced.assignments, {
        sessionId: activeSession?.id,
        mode: 'autobalanced',
      });
      await onRefresh();
      onToast(
        preserveGroups && balanced.preservedGroupCount > 0
          ? `Autobalanced ${selectedSignups.length} players into ${numTeams} teams while keeping ${balanced.preservedGroupCount} sign-up ${balanced.preservedGroupCount === 1 ? 'group' : 'groups'} together (effective spread: ${balanced.effectiveSpread} pts, raw spread: ${balanced.spread} pts).`
          : `Autobalanced ${selectedSignups.length} players into ${numTeams} teams (rating spread: ${balanced.spread} pts).`
      );
    } catch (err) {
      onToast(err.message || 'Autobalance failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const isLive = Boolean(activeSession?.is_active);
  const publicVisibility = activeSession?.public_visibility || 'hidden';
  const teamAssignmentMode =
    activeSession?.team_assignment_mode === 'autobalanced' ? 'autobalanced' : 'manual';
  const hasAssignedTeams = selectedSignups.some((s) => s.team_number != null);
  const teamsVisible = publicVisibility === 'teams';

  const handleClearTeams = async () => {
    setBusy(true);
    try {
      const cleared = {};
      selectedSignups.forEach((s) => {
        cleared[s.id] = null;
      });
      await store.updateTeamAssignments(cleared, {
        sessionId: activeSession?.id,
        mode: 'manual',
      });
      if (publicVisibility === 'teams') {
        await store.setPublicVisibility(activeSession.id, 'roster');
      }
      await onRefresh();
      onToast('Cleared all team assignments.');
    } catch (err) {
      onToast(err.message || 'Failed to clear teams.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleTeamsVisible = async (showTeams) => {
    if (!activeSession) return;
    const nextVisibility = showTeams ? 'teams' : 'roster';
    if (showTeams) {
      const isFromHidden = publicVisibility === 'hidden';
      const unassignedCount = teamBuckets.unassigned.length;
      const auditWarnings = manualAudit.warnings || [];
      if ((isLive && isFromHidden) || unassignedCount > 0 || auditWarnings.length > 0) {
        const parts = [];
        if (isLive && isFromHidden) {
          parts.push(
            'Lottery results are currently hidden — showing teams will also publish the selected roster and waitlist on the sign-up page.'
          );
        }
        if (unassignedCount > 0) {
          parts.push(
            `${unassignedCount} selected player${
              unassignedCount === 1 ? ' is' : 's are'
            } still unassigned to a team.`
          );
        }
        if (auditWarnings.length > 0) {
          const preview = auditWarnings
            .slice(0, 4)
            .map((w) => `• ${w.title}`)
            .join('\n');
          const more =
            auditWarnings.length > 4 ? `\n…and ${auditWarnings.length - 4} more.` : '';
          parts.push(
            `Team Audit found ${auditWarnings.length} ${
              auditWarnings.length === 1 ? 'warning' : 'warnings'
            }:\n${preview}${more}`
          );
        }
        if (
          !(await confirmDialog({
            title: isLive
              ? auditWarnings.length > 0
                ? `Show Teams (${auditWarnings.length} Audit ${
                    auditWarnings.length === 1 ? 'Warning' : 'Warnings'
                  })?`
                : 'Show Teams?'
              : auditWarnings.length > 0
                ? `Start Scoring (${auditWarnings.length} Audit ${
                    auditWarnings.length === 1 ? 'Warning' : 'Warnings'
                  })?`
                : 'Start Scoring?',
            message: `${parts.join('\n\n')}\n\n${
              isLive
                ? 'Continue publishing teams to the sign-up page?'
                : 'Continue to Scoring anyway?'
            }`,
            confirmLabel: isLive ? 'Show Teams Anyway' : 'Start Scoring Anyway',
            tone: 'amber',
          }))
        ) {
          return;
        }
      }
    }
    setBusy(true);
    try {
      await store.setPublicVisibility(activeSession.id, nextVisibility);
      await onRefresh();
      onToast(
        showTeams
          ? isLive
            ? 'Teams are now visible on the sign-up page!'
            : 'Teams confirmed! Ready for scoring.'
          : isLive
            ? 'Teams hidden on the sign-up page (roster remains visible).'
            : 'Returned to Team Creation.'
      );
    } catch (err) {
      onToast(err.message || 'Failed to update team visibility.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApplySuggestedFix = async (fix) => {
    if (!fix || !activeSession) return;
    setBusy(true);
    try {
      if (fix.kind === 'swap') {
        await store.updateTeamAssignments(
          {
            [fix.signupA]: fix.teamB,
            [fix.signupB]: fix.teamA,
          },
          { sessionId: activeSession.id, mode: 'manual' }
        );
        await onRefresh();
        onToast(`Applied swap: ${fix.nameA} (T${fix.teamB}) ↔ ${fix.nameB} (T${fix.teamA}).`);
      } else if (fix.kind === 'move') {
        await store.updateTeamAssignments(
          {
            [fix.signupA]: fix.toTeam,
          },
          { sessionId: activeSession.id, mode: 'manual' }
        );
        await onRefresh();
        onToast(`Moved ${fix.nameA} from Team ${fix.fromTeam} to Team ${fix.toTeam}.`);
      }
    } catch (err) {
      onToast(err.message || 'Failed to apply suggested fix.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleMovePlayer = async (signupId, newTeam) => {
    setBusy(true);
    try {
      await store.updateTeamAssignments(
        { [signupId]: newTeam ? Number(newTeam) : null },
        { sessionId: activeSession?.id, mode: 'manual' }
      );
      await onRefresh();
    } catch (err) {
      onToast(err.message || 'Failed to move player.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDragStart = (e, signup) => {
    setDraggingSignup(signup);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', signup.id);
  };

  const handleDragEnd = () => {
    setDraggingSignup(null);
    setDragOverZone(null);
  };

  const handleDragOverZone = (e, zone) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverZone !== zone) {
      setDragOverZone(zone);
    }
  };

  const handleDropOnZone = async (e, targetZone) => {
    e.preventDefault();
    const signupId = e.dataTransfer.getData('text/plain') || draggingSignup?.id;
    const currentTeam = draggingSignup?.team_number || null;
    const nextTeam = targetZone === 'unassigned' ? null : Number(targetZone);

    setDraggingSignup(null);
    setDragOverZone(null);

    if (!signupId || currentTeam === nextTeam) return;
    await handleMovePlayer(signupId, nextTeam);
  };

  const handleSwapClick = async (signup) => {
    if (!swapSource) {
      setSwapSource(signup);
      return;
    }
    if (swapSource.id === signup.id) {
      setSwapSource(null);
      return;
    }
    setBusy(true);
    try {
      await store.updateTeamAssignments(
        {
          [swapSource.id]: signup.team_number || null,
          [signup.id]: swapSource.team_number || null,
        },
        { sessionId: activeSession?.id, mode: 'manual' }
      );
      setSwapSource(null);
      await onRefresh();
      onToast(`Swapped ${swapSource.player?.name} and ${signup.player?.name}.`);
    } catch (err) {
      onToast(err.message || 'Swap failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSetLiveMatchup = async () => {
    if (!activeSession) return;
    if (Number(teamA) === Number(teamB)) {
      onToast('Team A and Team B must be different teams.', 'error');
      return;
    }
    const targetScore =
      winningScoreMode === 'custom'
        ? Math.round(Number(customWinningScore))
        : Number(winningScoreMode);
    if (!targetScore || Number.isNaN(targetScore) || targetScore < 1 || targetScore > 99) {
      onToast('Enter a valid winning score between 1 and 99.', 'error');
      return;
    }

    setSettingLive(true);
    try {
      const next = await store.setLiveGame(activeSession.id, {
        teamA: Number(teamA),
        teamB: Number(teamB),
        winningScore: targetScore,
      });
      setLiveGame(next);
      onToast(
        `Live game set: Team ${teamA} vs Team ${teamB} (0–0, first to ${targetScore}).`
      );
    } catch (err) {
      onToast(err.message || 'Failed to set live matchup.', 'error');
    } finally {
      setSettingLive(false);
    }
  };

  const handleClearLiveGame = async () => {
    if (!activeSession) return;
    setSettingLive(true);
    try {
      await store.clearLiveGame(activeSession.id);
      setLiveGame(null);
      onToast('Live game cleared.');
    } catch (err) {
      onToast(err.message || 'Failed to clear live game.', 'error');
    } finally {
      setSettingLive(false);
    }
  };

  const handleAddScorer = async () => {
    if (!activeSession?.id || !selectedNewScorer?.phone) return;
    setScorerBusy(true);
    try {
      await store.addScorer(activeSession.id, selectedNewScorer.phone);
      onToast(
        `Added ${selectedNewScorer.name || formatPhone(selectedNewScorer.phone)} as a scorer for this Open Gym.`
      );
      setSelectedNewScorer(null);
      await onRefresh();
    } catch (err) {
      onToast(err.message || 'Failed to add scorer.', 'error');
    } finally {
      setScorerBusy(false);
    }
  };

  const handleRemoveScorer = async (phone, displayName) => {
    if (!activeSession?.id) return;
    setScorerBusy(true);
    try {
      await store.removeScorer(activeSession.id, phone);
      onToast(`Removed ${displayName || formatPhone(phone)} from scorers for this Open Gym.`);
      await onRefresh();
    } catch (err) {
      onToast(err.message || 'Failed to remove scorer.', 'error');
    } finally {
      setScorerBusy(false);
    }
  };

  const findRecentDuplicateMatch = (tA, tB, sA, sB) => {
    const now = Date.now();
    const EXACT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes for identical matchup + score
    const MATCHUP_WINDOW_MS = 3 * 60 * 1000; // 3 minutes for same two teams regardless of score

    for (const m of matches || []) {
      const playedAtMs = m.played_at ? new Date(m.played_at).getTime() : NaN;
      if (Number.isNaN(playedAtMs)) continue;
      const elapsedMs = now - playedAtMs;
      if (elapsedMs < 0 || elapsedMs > EXACT_WINDOW_MS) continue;

      const sameOrder = Number(m.team_a) === tA && Number(m.team_b) === tB;
      const swappedOrder = Number(m.team_a) === tB && Number(m.team_b) === tA;
      if (!sameOrder && !swappedOrder) continue;

      const exactScoreMatch = sameOrder
        ? Number(m.score_a) === sA && Number(m.score_b) === sB
        : Number(m.score_a) === sB && Number(m.score_b) === sA;

      if (exactScoreMatch || elapsedMs <= MATCHUP_WINDOW_MS) {
        return { match: m, elapsedMs, exactScoreMatch };
      }
    }
    return null;
  };

  const confirmIfDuplicateMatch = async (tA, tB, sA, sB, { landscapeOnMobile = false } = {}) => {
    const dup = findRecentDuplicateMatch(tA, tB, sA, sB);
    if (!dup) return true;

    const secs = Math.max(1, Math.round(dup.elapsedMs / 1000));
    const agoLabel =
      secs < 60
        ? `${secs} second${secs === 1 ? '' : 's'} ago`
        : `${Math.round(secs / 60)} minute${Math.round(secs / 60) === 1 ? '' : 's'} ago`;
    const prev = dup.match;
    const prevSummary = `Team ${prev.team_a} (${prev.score_a}) – (${prev.score_b}) Team ${prev.team_b}`;

    return confirmDialog({
      title: 'Possible Duplicate Match',
      message: dup.exactScoreMatch
        ? `${prevSummary} was already recorded ${agoLabel}.\n\nAre you sure you want to record this match again?`
        : `A match between Team ${tA} and Team ${tB} (${prevSummary}) was already recorded ${agoLabel}.\n\nAre you sure you want to record another match for these teams?`,
      confirmLabel: 'Record Anyway',
      tone: 'amber',
      landscapeOnMobile,
    });
  };

  const handleRecordMatch = async (e) => {
    e.preventDefault();
    if (!activeSession) return;
    const tA = Number(teamA);
    const tB = Number(teamB);
    if (tA === tB) {
      onToast('Team A and Team B must be different teams.', 'error');
      return;
    }
    const listA = teamBuckets.buckets[tA] || [];
    const listB = teamBuckets.buckets[tB] || [];
    if (listA.length === 0 || listB.length === 0) {
      onToast('Both teams must have at least 1 player assigned.', 'error');
      return;
    }
    const sA = Number(scoreA);
    const sB = Number(scoreB);
    if (Number.isNaN(sA) || Number.isNaN(sB) || sA < 0 || sB < 0) {
      onToast('Enter valid non-negative scores.', 'error');
      return;
    }

    if (!(await confirmIfDuplicateMatch(tA, tB, sA, sB))) {
      return;
    }

    setBusy(true);
    try {
      const match = await store.recordMatch({
        sessionId: activeSession.id,
        teamA: tA,
        teamB: tB,
        scoreA: sA,
        scoreB: sB,
        teamAPlayers: listA.map((s) => s.player),
        teamBPlayers: listB.map((s) => s.player),
        teamAssignmentMode,
      });
      if (
        liveGame &&
        ((Number(liveGame.team_a) === tA && Number(liveGame.team_b) === tB) ||
          (Number(liveGame.team_a) === tB && Number(liveGame.team_b) === tA))
      ) {
        try {
          await store.clearLiveGame(activeSession.id);
          setLiveGame(null);
        } catch {
          // non-fatal; match is already recorded
        }
      }
      await onRefresh();
      onToast(
        `Match recorded (Team ${tA} ${sA}–${sB} Team ${tB}). Ratings updated (${
          match.rating_delta_a >= 0 ? '+' : ''
        }${match.rating_delta_a} / ${match.rating_delta_b >= 0 ? '+' : ''}${
          match.rating_delta_b
        }).`
      );
    } catch (err) {
      onToast(err.message || 'Failed to record match.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenScoreboard = async () => {
    if (!activeSession) return;
    if (liveGame) {
      requestFullscreenAndOpenScoreboard();
      return;
    }
    if (Number(teamA) === Number(teamB)) {
      onToast('Select two different teams before opening the scoreboard.', 'error');
      return;
    }
    const targetScore =
      winningScoreMode === 'custom'
        ? Math.round(Number(customWinningScore))
        : Number(winningScoreMode);
    if (!targetScore || Number.isNaN(targetScore) || targetScore < 1 || targetScore > 99) {
      onToast('Enter a valid winning score between 1 and 99.', 'error');
      return;
    }
    requestFullscreenAndOpenScoreboard();
    setSettingLive(true);
    try {
      const next = await store.setLiveGame(activeSession.id, {
        teamA: Number(teamA),
        teamB: Number(teamB),
        winningScore: targetScore,
      });
      setLiveGame(next);
    } catch (err) {
      setScoreboardOpen(false);
      onToast(err.message || 'Failed to start live scoreboard.', 'error');
    } finally {
      setSettingLive(false);
    }
  };

  const handleRecordLiveMatch = async (liveScoreA, liveScoreB) => {
    if (!activeSession || !liveGame) return;
    const tA = Number(liveGame.team_a);
    const tB = Number(liveGame.team_b);
    if (tA === tB) {
      throw new Error('Team A and Team B must be different teams.');
    }
    const listA = teamBuckets.buckets[tA] || [];
    const listB = teamBuckets.buckets[tB] || [];
    if (listA.length === 0 || listB.length === 0) {
      throw new Error('Both teams must have at least 1 player assigned.');
    }
    const sA = Number(liveScoreA);
    const sB = Number(liveScoreB);
    if (Number.isNaN(sA) || Number.isNaN(sB) || sA < 0 || sB < 0 || sA === sB) {
      throw new Error('Enter valid non-tied scores.');
    }

    if (
      !(await confirmIfDuplicateMatch(tA, tB, sA, sB, { landscapeOnMobile: true }))
    ) {
      return { cancelled: true };
    }

    const match = await store.recordMatch({
      sessionId: activeSession.id,
      teamA: tA,
      teamB: tB,
      scoreA: sA,
      scoreB: sB,
      teamAPlayers: listA.map((s) => s.player),
      teamBPlayers: listB.map((s) => s.player),
      teamAssignmentMode,
    });
    try {
      await store.clearLiveGame(activeSession.id);
      setLiveGame(null);
    } catch {
      // non-fatal; match is already recorded
    }
    await onRefresh();
    onToast(
      `Match recorded (Team ${tA} ${sA}–${sB} Team ${tB}). Ratings updated (${
        match.rating_delta_a >= 0 ? '+' : ''
      }${match.rating_delta_a} / ${match.rating_delta_b >= 0 ? '+' : ''}${
        match.rating_delta_b
      }).`
    );
    return { cancelled: false, match };
  };

  const handleRemovePlayerFromMatch = async (match, phone, teamNum) => {
    const playerName = playersByPhone[phone]?.name || formatPhone(phone);
    if (
      !(await confirmDialog({
        title: `Remove ${playerName} from Match?`,
        message: `Remove ${playerName} from Team ${teamNum} in Team ${match.team_a} (${match.score_a}) – (${match.score_b}) Team ${match.team_b}?\n\nTheir match count and rating change will be reverted, and the remaining players' rating changes for this match will be recalculated.`,
        confirmLabel: 'Remove Player',
        tone: 'danger',
      }))
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await store.removePlayerFromMatch(match.id, phone);
      await onRefresh();
      onToast(
        `Removed ${res.playerName} from Team ${res.removedTeam}. Recalculated deltas: ${
          res.deltaA >= 0 ? '+' : ''
        }${res.deltaA} / ${res.deltaB >= 0 ? '+' : ''}${res.deltaB}.`
      );
    } catch (err) {
      onToast(err.message || 'Failed to remove player from match.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMatch = async (match) => {
    if (
      !(await confirmDialog({
        title: 'Undo Match?',
        message: `Undo match Team ${match.team_a} (${match.score_a}) vs Team ${match.team_b} (${match.score_b}) and revert all player rating changes?`,
        confirmLabel: 'Undo Match',
        tone: 'danger',
      }))
    ) {
      return;
    }
    setBusy(true);
    try {
      await store.deleteMatch(match.id);
      await onRefresh();
      onToast('Match deleted and player ratings reverted.');
    } catch (err) {
      onToast(err.message || 'Failed to undo match.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (selectedSignups.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-10 text-center space-y-2">
        <Users className="w-8 h-8 text-slate-500 mx-auto" />
        <h2 className="text-lg font-semibold text-white">No Selected Players Yet</h2>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Close the sign-up form and run the 32-player lottery in the{' '}
          <strong className="text-slate-200">Lottery & Sign-Ups</strong> tab first. Once
          players are selected, you can arrange or autobalance teams and record matchups here.
        </p>
      </div>
    );
  }

  const showTeamsSection = view === 'all' || view === 'teams';
  const showScoringSection = view === 'all' || view === 'scoring';

  return (
    <div className="space-y-6">
      {showTeamsSection && (
        <>
          {/* Top Team Builder Controls */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold text-white flex flex-wrap items-center gap-2">
                  <Scale className="w-5 h-5 text-cyan-400 shrink-0" />
                  <span>Team Arrangement &amp; Autobalance</span>
                  {hasAssignedTeams && (
                    teamAssignmentMode === 'autobalanced' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 border border-cyan-500/35 px-2.5 py-0.5 text-xs font-semibold text-cyan-200">
                        <Sparkles className="w-3 h-3" />
                        Autobalanced
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 border border-slate-700 px-2.5 py-0.5 text-xs font-semibold text-slate-300">
                        Manual Teams
                      </span>
                    )
                  )}
                  {view === 'all' && hasAssignedTeams && (
                    teamsVisible ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                        <Eye className="w-3 h-3" />
                        Teams Public
                      </span>
                    ) : publicVisibility === 'roster' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 border border-violet-500/35 px-2.5 py-0.5 text-xs font-semibold text-violet-200">
                        <EyeOff className="w-3 h-3" />
                        Teams Hidden
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 border border-violet-500/35 px-2.5 py-0.5 text-xs font-semibold text-violet-200">
                        <EyeOff className="w-3 h-3" />
                        Roster &amp; Teams Hidden
                      </span>
                    )
                  )}
                </h2>
                {teamControlsExpanded ? (
                  <p className="text-xs text-slate-400 mt-1">
                    {selectedSignups.length} selected players · Drag players between teams or use
                    Autobalance · Rating spread:{' '}
                    <strong className="text-cyan-300">{ratingSpread} pts</strong> ·{' '}
                    {teamsVisible
                      ? isLive
                        ? 'Visible on public sign-up page'
                        : 'Teams confirmed for scoring (not live)'
                      : isLive
                        ? 'Hidden on public sign-up page until you click Confirm and Show Teams'
                        : 'Finalize teams, then click Start Scoring'}
                    {swapSource && (
                      <span className="ml-2 text-amber-300">
                        · Click another player to swap with {swapSource.player?.name}
                      </span>
                    )}
                  </p>
                ) : (
                  <p className="text-xs text-slate-400 mt-1">
                    {selectedSignups.length} players · Spread:{' '}
                    <strong className="text-cyan-300">{ratingSpread} pts</strong>
                    {swapSource && (
                      <span className="ml-2 text-amber-300">
                        · Swapping {swapSource.player?.name}
                      </span>
                    )}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setTeamControlsExpanded((prev) => !prev)}
                aria-expanded={teamControlsExpanded}
                title={teamControlsExpanded ? 'Collapse team controls' : 'Expand team controls'}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-600 transition shrink-0"
              >
                <span>{teamControlsExpanded ? 'Hide' : 'Controls'}</span>
                {teamControlsExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {teamControlsExpanded && (
              <div className="flex flex-wrap items-center gap-2.5 pt-1 border-t border-slate-800/80">
              {view === 'all' && hasAssignedTeams && (
                teamsVisible ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleToggleTeamsVisible(false)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/15 px-3.5 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-50 transition"
                  >
                    <EyeOff className="w-4 h-4" />
                    {isLive ? 'Hide Teams' : 'Back to Teams'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleToggleTeamsVisible(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition shadow-lg shadow-emerald-500/15"
                  >
                    <Eye className="w-4 h-4" />
                    {isLive ? 'Show Teams' : 'Start Scoring'}
                  </button>
                )
              )}

              <label className="flex items-center gap-2 text-xs text-slate-400">
                Teams:
                <select
                  value={numTeams}
                  onChange={(e) => setNumTeams(Number(e.target.value))}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                >
                  {[2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n} Teams
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={() => setAuditMode((prev) => !prev)}
                title="Toggle Manual Team Audit Mode to flag repeat teammates, position stacking, and rating imbalance"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                  auditMode
                    ? manualAudit.warnings.length > 0
                      ? 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                      : manualAudit.notices.length > 0
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                        : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {manualAudit.warnings.length > 0 ? (
                  <ShieldAlert className="w-4 h-4" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                <span>Audit Mode</span>
                {hasAssignedTeams && (manualAudit.warnings.length > 0 || manualAudit.notices.length > 0) && (
                  <span className="inline-flex items-center gap-1 ml-0.5">
                    {manualAudit.warnings.length > 0 && (
                      <span className="rounded-full bg-rose-500/30 px-1.5 py-0.5 text-[10px] font-bold text-rose-100 tabular-nums">
                        {manualAudit.warnings.length}W
                      </span>
                    )}
                    {manualAudit.notices.length > 0 && (
                      <span className="rounded-full bg-amber-500/30 px-1.5 py-0.5 text-[10px] font-bold text-amber-100 tabular-nums">
                        {manualAudit.notices.length}N
                      </span>
                    )}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setPreserveGroups((prev) => !prev)}
                title="When enabled, Autobalance keeps sign-up groups together using a synergy rating boost (for balancing only), and Audit Mode flags split groups."
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  preserveGroups
                    ? 'border-violet-400/60 bg-violet-500/20 text-violet-200 hover:bg-violet-500/30'
                    : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Keep Groups</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                    preserveGroups
                      ? 'bg-violet-400/25 text-violet-100'
                      : 'bg-slate-900 text-slate-500'
                  }`}
                >
                  {preserveGroups ? 'On' : 'Off'}
                </span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={handleAutoBalance}
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition shadow-lg shadow-cyan-500/15"
              >
                <Sparkles className="w-4 h-4" />
                Autobalance by Rating
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={handleClearTeams}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear
              </button>
              </div>
            )}
          </div>

          {/* Manual Team Audit Panel */}
          {auditMode && hasAssignedTeams && (
            <div
              className={`rounded-2xl border p-4 space-y-3 ${
                manualAudit.warnings.length > 0
                  ? 'border-rose-500/35 bg-rose-950/15'
                  : manualAudit.notices.length > 0
                    ? 'border-amber-500/35 bg-amber-950/15'
                    : 'border-emerald-500/30 bg-emerald-950/15'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {manualAudit.warnings.length > 0 ? (
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                  ) : manualAudit.notices.length > 0 ? (
                    <Info className="w-4 h-4 text-amber-400 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  )}
                  <h3 className="text-sm font-bold text-white">Manual Team Audit</h3>
                  <span className="text-[11px] text-slate-400">
                    ({pastTeamHistory.length} prior{' '}
                    {pastTeamHistory.length === 1 ? 'session' : 'sessions'} checked)
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <span
                    className={`rounded-full border px-2 py-0.5 ${
                      manualAudit.warnings.length > 0
                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                        : 'border-slate-700 bg-slate-900/70 text-slate-400'
                    }`}
                  >
                    {manualAudit.warnings.length}{' '}
                    {manualAudit.warnings.length === 1 ? 'Warning' : 'Warnings'}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 ${
                      manualAudit.notices.length > 0
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                        : 'border-slate-700 bg-slate-900/70 text-slate-400'
                    }`}
                  >
                    {manualAudit.notices.length}{' '}
                    {manualAudit.notices.length === 1 ? 'Notice' : 'Notices'}
                  </span>
                </div>
              </div>

              {manualAudit.totalIssues === 0 ? (
                <p className="text-xs text-emerald-200/90">
                  All clear — no consecutive repeat teammates, position stacking (3+ same primary),
                  or rating imbalance (≥ {RATING_IMBALANCE_NOTICE_THRESHOLD} pts) detected.
                </p>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {/* Warnings Tier */}
                  {manualAudit.warnings.length > 0 && (
                    <div className="rounded-xl border border-rose-500/30 bg-slate-950/70 p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-300">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Warnings ({manualAudit.warnings.length})
                      </div>
                      <ul className="space-y-1.5">
                        {manualAudit.warnings.map((w) => (
                          <li
                            key={w.id}
                            className="rounded-lg border border-rose-500/20 bg-rose-500/5 px-2.5 py-2 text-xs space-y-1.5"
                          >
                            <div>
                              <div className="font-semibold text-rose-200">{w.title}</div>
                              <div className="text-[11px] text-slate-400 mt-0.5">{w.detail}</div>
                            </div>
                            {w.suggestedFix && (
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-rose-500/15">
                                <span className="text-[11px] text-cyan-200/90">
                                  Suggested: <strong>{w.suggestedFix.label}</strong>
                                  <span className="text-slate-400 ml-1">
                                    (spread {w.suggestedFix.nextSpread} pts)
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleApplySuggestedFix(w.suggestedFix)}
                                  className="inline-flex items-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40 transition shrink-0"
                                >
                                  <ArrowLeftRight className="w-3 h-3" />
                                  {w.suggestedFix.kind === 'move' ? 'Apply Move' : 'Apply Swap'}
                                </button>
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Notices Tier */}
                  {manualAudit.notices.length > 0 && (
                    <div className="rounded-xl border border-amber-500/30 bg-slate-950/70 p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                        <Info className="w-3.5 h-3.5" />
                        Notices ({manualAudit.notices.length})
                      </div>
                      <ul className="space-y-1.5">
                        {manualAudit.notices.map((n) => (
                          <li
                            key={n.id}
                            className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-2.5 py-1.5 text-xs"
                          >
                            <div className="font-semibold text-amber-200">{n.title}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">{n.detail}</div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Hidden Teams Banner */}
          {view === 'all' && hasAssignedTeams && !teamsVisible && (
            <div className="rounded-2xl border border-violet-500/40 bg-violet-500/10 px-5 py-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <EyeOff className="w-5 h-5 text-violet-300 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-white">
                    {isLive
                      ? 'Teams Are Currently Hidden on the Sign-Up Page'
                      : 'Teams Ready to Finalize'}
                  </p>
                  <p className="text-xs text-violet-200/85 mt-0.5">
                    {isLive ? (
                      <>
                        Finalize team assignments below, then click <strong>Show Teams</strong> when
                        you&apos;re ready for players to see their teams.
                      </>
                    ) : (
                      <>
                        Finalize team assignments below, then click <strong>Start Scoring</strong> when
                        you&apos;re ready to record matches.
                      </>
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleToggleTeamsVisible(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition shrink-0"
              >
                <Eye className="w-4 h-4" />
                {isLive ? 'Show Teams' : 'Start Scoring'}
              </button>
            </div>
          )}

      {/* Sort Players Bar (always accessible even when top controls are collapsed on mobile) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-slate-400">
          Sort players in teams &amp; pool:
        </span>
        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900/80 p-1">
          {PLAYER_SORT_OPTIONS.map((opt) => {
            const active = playerSortBy === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPlayerSortBy(opt.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  active
                    ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Unassigned Players Pool (also acts as a drop zone to bench a player) */}
      {(teamBuckets.unassigned.length > 0 || draggingSignup?.team_number) && (
        <div
          onDragOver={(e) => handleDragOverZone(e, 'unassigned')}
          onDragLeave={() => {
            if (dragOverZone === 'unassigned') setDragOverZone(null);
          }}
          onDrop={(e) => handleDropOnZone(e, 'unassigned')}
          className={`rounded-2xl border p-4 space-y-3 transition ${
            dragOverZone === 'unassigned'
              ? 'border-amber-400 bg-amber-500/10 ring-2 ring-amber-400/50'
              : 'border-amber-500/30 bg-slate-900/80'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-amber-300">
            <span>Unassigned Selected Players ({teamBuckets.unassigned.length})</span>
            {draggingSignup?.team_number && (
              <span className="text-[11px] font-normal normal-case text-amber-200">
                Drop here to unassign
              </span>
            )}
          </div>
          {teamBuckets.unassigned.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {teamBuckets.unassigned.map((s) => (
                <div
                  key={s.id}
                  draggable={!busy}
                  onDragStart={(e) => handleDragStart(e, s)}
                  onDragEnd={handleDragEnd}
                  className={`flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs cursor-grab active:cursor-grabbing select-none transition ${
                    draggingSignup?.id === s.id ? 'opacity-40 scale-95' : 'hover:border-slate-500'
                  }`}
                >
                  <GripVertical className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <button
                    type="button"
                    onClick={() => setInspectingPlayer(s.player)}
                    title="View player profile"
                    className="font-medium text-slate-100 hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                  >
                    {s.player?.name}
                  </button>
                  <PositionBadge
                    position={s.player?.preferred_position}
                    positions={s.player?.preferred_positions}
                  />
                  <span className="text-cyan-300">
                    {Math.round(Number(s.player?.rating || DEFAULT_RATING))}
                  </span>
                  <select
                    value=""
                    disabled={busy}
                    onChange={(e) => handleMovePlayer(s.id, e.target.value)}
                    className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-200"
                  >
                    <option value="">Assign...</option>
                    {Array.from({ length: numTeams }, (_, i) => i + 1).map((t) => (
                      <option key={t} value={t}>
                        Team {t}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4-Team Grid (each team card is a drop zone) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {Array.from({ length: numTeams }, (_, i) => i + 1).map((t) => {
          const members = teamBuckets.buckets[t] || [];
          const avg = teamAvgs[t];
          const badgeStyle = TEAM_COLORS[(t - 1) % TEAM_COLORS.length];
          const isOver = dragOverZone === t;
          const tFlag = auditMode ? manualAudit.teamFlags[t] : null;
          const hasTeamWarning = Boolean(tFlag && tFlag.warnings.length > 0);
          const hasTeamNotice = Boolean(tFlag && tFlag.notices.length > 0);

          return (
            <div
              key={t}
              onDragOver={(e) => handleDragOverZone(e, t)}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget) && dragOverZone === t) {
                  setDragOverZone(null);
                }
              }}
              onDrop={(e) => handleDropOnZone(e, t)}
              className={`rounded-2xl border p-4 flex flex-col gap-3 transition ${
                isOver
                  ? 'border-cyan-400 bg-cyan-500/10 ring-2 ring-cyan-400/50'
                  : hasTeamWarning
                    ? 'border-rose-500/50 bg-slate-900/80 ring-1 ring-rose-500/25'
                    : hasTeamNotice
                      ? 'border-amber-500/40 bg-slate-900/80'
                      : 'border-slate-800 bg-slate-900/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${badgeStyle}`}
                  >
                    Team {t} ({members.length})
                  </span>
                  {auditMode && hasTeamWarning && (
                    <span
                      title={tFlag.warnings.map((w) => w.title).join('\n')}
                      className="inline-flex items-center gap-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 px-1.5 py-0.5 text-[10px] font-bold text-rose-200"
                    >
                      <AlertTriangle className="w-2.5 h-2.5" />
                      {tFlag.warnings.length}
                    </span>
                  )}
                  {auditMode && hasTeamNotice && (
                    <span
                      title={tFlag.notices.map((n) => n.title).join('\n')}
                      className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-200"
                    >
                      <Info className="w-2.5 h-2.5" />
                      {tFlag.notices.length}
                    </span>
                  )}
                </div>
                <span className="text-xs text-slate-400">
                  Avg:{' '}
                  <strong className="text-white">
                    {avg ? avg.toFixed(1) : '—'}
                  </strong>
                </span>
              </div>

              {(() => {
                const posCounts = {};
                for (const m of members) {
                  const pos = m.player?.preferred_position;
                  if (pos) posCounts[pos] = (posCounts[pos] || 0) + 1;
                }
                const entries = Object.entries(posCounts);
                if (entries.length === 0) return null;
                return (
                  <div className="flex flex-wrap items-center gap-1.5 -mt-1">
                    {entries.map(([pos, cnt]) => {
                      const isOverloaded = Boolean(tFlag?.overloadedPositions?.has(pos));
                      const meta = POSITION_META[pos] || {
                        short: pos,
                        cls: 'bg-slate-800 border-slate-700 text-slate-300',
                      };
                      return (
                        <span
                          key={pos}
                          title={
                            isOverloaded
                              ? `Warning: ${cnt} ${pos}s on Team ${t}`
                              : `${cnt} ${pos}`
                          }
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                            isOverloaded
                              ? 'bg-rose-500/25 border-rose-400/70 text-rose-100 ring-1 ring-rose-400/40'
                              : meta.cls
                          }`}
                        >
                          {cnt} {meta.short}
                        </span>
                      );
                    })}
                  </div>
                );
              })()}

              <div className="divide-y divide-slate-800/80 flex-1 min-h-[120px]">
                {members.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    {isOver ? `Drop to assign to Team ${t}` : 'Drag players here'}
                  </p>
                ) : (
                  members.map((s) => {
                    const isSwapSelected = swapSource?.id === s.id;
                    const isDragging = draggingSignup?.id === s.id;
                    const streakInfo = tFlag?.playerStreaks?.[s.player?.phone] || null;
                    return (
                      <div
                        key={s.id}
                        draggable={!busy}
                        onDragStart={(e) => handleDragStart(e, s)}
                        onDragEnd={handleDragEnd}
                        className={`py-2 flex items-center justify-between gap-2 text-xs cursor-grab active:cursor-grabbing select-none transition ${
                          isDragging ? 'opacity-40' : ''
                        } ${
                          isSwapSelected ? 'bg-amber-500/10 -mx-2 px-2 rounded-lg' : ''
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <GripVertical className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => setInspectingPlayer(s.player)}
                                title="View player profile"
                                className="font-medium text-slate-100 truncate hover:text-cyan-300 hover:underline underline-offset-2 text-left transition"
                              >
                                {s.player?.name}
                              </button>
                              {preserveGroups && multiGroupLabels[s.group_id] && (
                                <span
                                  title="Signed up together in the same group"
                                  className="inline-flex items-center rounded border border-violet-500/40 bg-violet-500/15 px-1 py-0.2 text-[10px] font-bold text-violet-200 leading-tight shrink-0"
                                >
                                  {multiGroupLabels[s.group_id]}
                                </span>
                              )}
                              {streakInfo && streakInfo.maxStreak >= 2 && (
                                <span
                                  title={streakInfo.peers
                                    .map((p) => `${p.streak}× in a row with ${p.name}`)
                                    .join('\n')}
                                  className={`inline-flex items-center rounded-full border px-1.5 py-0.2 text-[10px] font-bold leading-tight shrink-0 ${
                                    streakInfo.maxStreak >= 3
                                      ? 'bg-rose-500/20 border-rose-500/45 text-rose-200'
                                      : 'bg-amber-500/20 border-amber-500/45 text-amber-200'
                                  }`}
                                >
                                  {streakInfo.maxStreak}×
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-cyan-300/90">
                              <span>{Number(s.player?.rating || DEFAULT_RATING).toFixed(1)}</span>
                              <PositionBadge
                                position={s.player?.preferred_position}
                                positions={s.player?.preferred_positions}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSwapClick(s)}
                            title="Swap player with another player"
                            className={`rounded p-1 transition ${
                              isSwapSelected
                                ? 'bg-amber-500 text-slate-950'
                                : 'text-slate-500 hover:text-amber-300 hover:bg-slate-800'
                            }`}
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                          </button>

                          <select
                            value={t}
                            disabled={busy}
                            onChange={(e) => handleMovePlayer(s.id, e.target.value)}
                            className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[11px] text-slate-300"
                          >
                            <option value="">Bench</option>
                            {Array.from({ length: numTeams }, (_, k) => k + 1).map((opt) => (
                              <option key={opt} value={opt}>
                                T{opt}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
        </>
      )}

      {/* Set Matchup + Live Scoring & Match Recorder + Standings */}
      {showScoringSection && (
        <>
          {/* Set Matchup Card */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Radio className="w-5 h-5 text-cyan-400" />
                Set Matchup
              </h2>
              <span className="text-xs text-slate-400">
                First to {effectiveWinningScore || 21}
              </span>
            </div>

            {/* Dynamic Matchup Quick Pickers */}
            <div className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                Quick-Fill Matchups
              </div>
              <div className="flex flex-wrap gap-1.5">
                {matchupChips.map((m) => {
                  const active =
                    m.ready &&
                    selectedChipId === m.id &&
                    Number(teamA) === m.teamA &&
                    Number(teamB) === m.teamB;
                  const isLiveMatchup =
                    m.ready &&
                    liveGame &&
                    Number(liveGame.team_a) === m.teamA &&
                    Number(liveGame.team_b) === m.teamB &&
                    Number(liveGame.winning_score || 21) === m.defaultWinningScore;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={!m.ready}
                      title={
                        !m.ready
                          ? m.lockedReason || 'Record R1 and R2 results first to unlock this matchup'
                          : `${m.label}${m.subtitle ? ` (${m.subtitle})` : ''} (first to ${m.defaultWinningScore})`
                      }
                      onClick={() => {
                        if (!m.ready) return;
                        setSelectedChipId(m.id);
                        setTeamA(m.teamA);
                        setTeamB(m.teamB);
                        setWinningScoreMode(String(m.defaultWinningScore));
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        !m.ready
                          ? 'border-slate-800 bg-slate-950/50 text-slate-500 cursor-not-allowed'
                          : active
                            ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                            : m.played
                              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400/60'
                              : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {isLiveMatchup ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      ) : m.played ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      ) : null}
                      <span>{m.label}</span>
                      {m.defaultWinningScore === 25 && (
                        <span className="rounded bg-amber-500/20 border border-amber-400/30 px-1 py-0.2 text-[10px] font-bold text-amber-200 leading-tight">
                          25
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Game Controls: Teams + Winning Score Selector + Set Matchup Button */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Matchup Team A"
                      value={teamA}
                      onChange={(e) => setTeamA(Number(e.target.value))}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white"
                    >
                      {Array.from({ length: numTeams }, (_, i) => i + 1).map((t) => (
                        <option key={t} value={t}>
                          Team {t}
                        </option>
                      ))}
                    </select>
                    <span className="text-xs text-slate-500 font-semibold">vs</span>
                    <select
                      aria-label="Matchup Team B"
                      value={teamB}
                      onChange={(e) => setTeamB(Number(e.target.value))}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white"
                    >
                      {Array.from({ length: numTeams }, (_, i) => i + 1).map((t) => (
                        <option key={t} value={t}>
                          Team {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                      Winning Score
                    </span>
                    <div className="flex items-center gap-1.5">
                      {['21', '25', 'custom'].map((opt) => {
                        const selected = winningScoreMode === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setWinningScoreMode(opt)}
                            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                              selected
                                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                            }`}
                          >
                            {opt === 'custom' ? 'Custom' : opt}
                          </button>
                        );
                      })}
                      {winningScoreMode === 'custom' && (
                        <input
                          type="number"
                          min={1}
                          max={99}
                          value={customWinningScore}
                          onChange={(e) => setCustomWinningScore(e.target.value)}
                          placeholder="Pts"
                          aria-label="Custom winning score"
                          className="w-16 rounded-lg border border-emerald-500/50 bg-slate-900 px-2 py-1 text-xs font-semibold text-white text-center focus:border-emerald-400 focus:outline-none"
                        />
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={
                    settingLive ||
                    busy ||
                    Number(teamA) === Number(teamB) ||
                    !effectiveWinningScore
                  }
                  onClick={handleSetLiveMatchup}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 transition shadow-md shadow-cyan-500/15"
                >
                  <Radio className="w-3.5 h-3.5" />
                  {settingLive ? 'Setting...' : `Set Matchup (T${teamA} vs T${teamB})`}
                </button>
              </div>

              {liveGame && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-800/80 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-slate-200">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      Live
                    </span>
                    <span className="font-semibold">
                      Team {liveGame.team_a} ({liveGame.score_a}) – ({liveGame.score_b}) Team{' '}
                      {liveGame.team_b}
                    </span>
                    <span className="text-slate-400">· First to {liveGame.winning_score}</span>
                    {getLiveGameWinner(liveGame) && (
                      <span className="rounded-full bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                        Team {getLiveGameWinner(liveGame)} Wins
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={requestFullscreenAndOpenScoreboard}
                      className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-cyan-400 transition"
                    >
                      <Maximize2 className="w-3 h-3" />
                      Fullscreen Scoreboard
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTeamA(Number(liveGame.team_a));
                        setTeamB(Number(liveGame.team_b));
                        setScoreA(String(liveGame.score_a));
                        setScoreB(String(liveGame.score_b));
                        setManualRecorderOpen(true);
                      }}
                      className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 transition"
                    >
                      Use Live Score
                    </button>
                    <button
                      type="button"
                      disabled={settingLive}
                      onClick={handleClearLiveGame}
                      title="End live game display"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-400 hover:text-rose-300 hover:border-rose-500/40 transition"
                    >
                      <X className="w-3 h-3" />
                      End
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-400" />
                Live Scoring &amp; Match Recorder
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {liveGame
                  ? `Live matchup: Team ${liveGame.team_a} (${liveGame.score_a}) – (${liveGame.score_b}) Team ${liveGame.team_b} · First to ${liveGame.winning_score}`
                  : 'Set a live matchup or open the fullscreen scoreboard to track scores and record matches.'}
              </p>
            </div>

            <button
              type="button"
              disabled={settingLive || busy}
              onClick={handleOpenScoreboard}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 transition shadow-lg shadow-cyan-500/20"
            >
              <Maximize2 className="w-4 h-4" />
              {liveGame ? 'Open Fullscreen Scoreboard' : `Open Fullscreen Scoreboard (T${teamA} vs T${teamB})`}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
        {/* Record Score Manually Form (collapsed by default) */}
        <form
          onSubmit={handleRecordMatch}
          className="lg:col-span-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4"
        >
          <button
            type="button"
            onClick={() => setManualRecorderOpen((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 text-left"
          >
            <div className="flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
              <h3 className="text-base font-semibold text-white">
                Record Score Manually
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">Updates hidden ratings</span>
              {manualRecorderOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </div>
          </button>

          {manualRecorderOpen && (
            <div className="space-y-4 pt-1">
              <div className="grid grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2">
                  <label className="block text-xs text-slate-400">Team A</label>
                  <select
                    value={teamA}
                    onChange={(e) => setTeamA(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold text-white"
                  >
                    {Array.from({ length: numTeams }, (_, i) => i + 1).map((t) => (
                      <option key={t} value={t}>
                        Team {t} (Avg {teamAvgs[t] ? teamAvgs[t].toFixed(1) : '—'})
                      </option>
                    ))}
                  </select>
                  <label className="block text-xs text-slate-400 pt-1">Score A</label>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    required
                    value={scoreA}
                    onChange={(e) => setScoreA(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xl font-bold text-white text-center focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2">
                  <label className="block text-xs text-slate-400">Team B</label>
                  <select
                    value={teamB}
                    onChange={(e) => setTeamB(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold text-white"
                  >
                    {Array.from({ length: numTeams }, (_, i) => i + 1).map((t) => (
                      <option key={t} value={t}>
                        Team {t} (Avg {teamAvgs[t] ? teamAvgs[t].toFixed(1) : '—'})
                      </option>
                    ))}
                  </select>
                  <label className="block text-xs text-slate-400 pt-1">Score B</label>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    required
                    value={scoreB}
                    onChange={(e) => setScoreB(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xl font-bold text-white text-center focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Live Rating Delta Preview */}
              {matchPreview && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-400">
                    Expected T{teamA} win: {(matchPreview.expectedA * 100).toFixed(0)}% · Margin{' '}
                    {matchPreview.marginMultiplier}x
                  </span>
                  <div className="flex items-center gap-3 font-semibold">
                    <span
                      className={
                        matchPreview.deltaA >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }
                    >
                      Team {teamA}: {matchPreview.deltaA >= 0 ? '+' : ''}
                      {matchPreview.deltaA}
                    </span>
                    <span
                      className={
                        matchPreview.deltaB >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }
                    >
                      Team {teamB}: {matchPreview.deltaB >= 0 ? '+' : ''}
                      {matchPreview.deltaB}
                    </span>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !matchPreview}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 transition"
              >
                <CheckCircle2 className="w-4 h-4" />
                Record Match & Update Player Ratings
              </button>
            </div>
          )}
        </form>

        {/* Session Standings + Match History + Session Scorers */}
        <div className="lg:col-span-2 space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-emerald-400" />
                Session Scorers ({scorers.length})
              </h3>
              <span className="text-[11px] text-slate-500">This Open Gym only</span>
            </div>
            <p className="text-xs text-slate-400">
              Scorers can open the live scoreboard on the sign-up page for{' '}
              <strong className="text-slate-200">{activeSession?.title || 'this session'}</strong>.
              They cannot view ratings, change teams, or set the active matchup.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="flex-1 min-w-0">
                <PlayerSelector
                  players={players}
                  value={selectedNewScorer}
                  onChange={setSelectedNewScorer}
                  excludePhones={scorers.map((s) => s.player_phone)}
                  showSkillLevel={false}
                  placeholder="Search player to add as scorer..."
                  emptyMessage="No matching player found."
                />
              </div>
              <button
                type="button"
                disabled={scorerBusy || !selectedNewScorer}
                onClick={handleAddScorer}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed transition shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
            {scorers.length === 0 ? (
              <p className="text-xs text-slate-500 py-2 text-center">
                No scorers added for this session. Admins always have scoring access.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80 border-t border-slate-800/80">
                {scorers.map((sc) => {
                  const player = players.find((p) => p.phone === sc.player_phone);
                  const displayName = player?.name || formatPhone(sc.player_phone);
                  return (
                    <div
                      key={sc.player_phone}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="font-semibold text-white truncate">{displayName}</span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <Phone className="w-3 h-3" />
                          {formatPhone(sc.player_phone)}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={scorerBusy}
                        onClick={() => handleRemoveScorer(sc.player_phone, displayName)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-40 transition shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                        Remove
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white">Session Standings</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-1.5">Team</th>
                    <th className="py-1.5 text-center">W-L</th>
                    <th className="py-1.5 text-right">PF / PA</th>
                    <th className="py-1.5 text-right">Diff</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {standings.map((row) => {
                    const diff = row.pf - row.pa;
                    return (
                      <tr key={row.team}>
                        <td className="py-2 font-semibold text-slate-100">
                          Team {row.team}
                        </td>
                        <td className="py-2 text-center text-slate-200">
                          {row.wins}–{row.losses}
                        </td>
                        <td className="py-2 text-right text-slate-400">
                          {row.pf} / {row.pa}
                        </td>
                        <td
                          className={`py-2 text-right font-semibold ${
                            diff > 0
                              ? 'text-emerald-400'
                              : diff < 0
                              ? 'text-rose-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {diff > 0 ? `+${diff}` : diff}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white">
              Recorded Matches ({matches.length})
            </h3>
            {matches.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                No matches recorded yet for this session.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80 max-h-[28rem] overflow-y-auto pr-1 space-y-2">
                {matches.map((m) => {
                  const phonesA = Array.isArray(m.team_a_player_phones)
                    ? m.team_a_player_phones
                    : [];
                  const phonesB = Array.isArray(m.team_b_player_phones)
                    ? m.team_b_player_phones
                    : [];
                  const isExpanded = expandedMatchId === m.id;
                  return (
                    <div key={m.id} className="pt-2.5 first:pt-0 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-100">
                            <span>
                              Team {m.team_a}{' '}
                              <span className="text-emerald-300">{m.score_a}</span> –{' '}
                              <span className="text-emerald-300">{m.score_b}</span> Team{' '}
                              {m.team_b}
                            </span>
                            {m.team_assignment_mode === 'autobalanced' ? (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/35 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-200">
                                <Sparkles className="w-2.5 h-2.5" />
                                Auto
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                                Manual
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            Avg {Number(m.team_a_avg_rating).toFixed(0)} vs{' '}
                            {Number(m.team_b_avg_rating).toFixed(0)} · Δ{' '}
                            {Number(m.rating_delta_a) >= 0 ? '+' : ''}
                            {m.rating_delta_a} / {Number(m.rating_delta_b) >= 0 ? '+' : ''}
                            {m.rating_delta_b}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedMatchId((prev) => (prev === m.id ? null : m.id))
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 sm:px-2 sm:py-1 text-[11px] font-medium transition ${
                              isExpanded
                                ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                                : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600 hover:text-white'
                            }`}
                            title="View or remove players from this match"
                          >
                            <Users className="w-3 h-3" />
                            <span>{phonesA.length + phonesB.length}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDeleteMatch(m)}
                            className="rounded-lg p-2 sm:p-1.5 text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition"
                            title="Undo match & revert ratings"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {[
                            { teamNum: m.team_a, phones: phonesA },
                            { teamNum: m.team_b, phones: phonesB },
                          ].map(({ teamNum, phones }) => (
                            <div key={teamNum} className="space-y-1.5">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                Team {teamNum} ({phones.length})
                              </div>
                              <div className="space-y-1">
                                {phones.map((ph) => {
                                  const name = playersByPhone[ph]?.name || formatPhone(ph);
                                  const isLastOnTeam = phones.length <= 1;
                                  return (
                                    <div
                                      key={ph}
                                      className="flex items-center justify-between gap-1.5 rounded-lg border border-slate-800/80 bg-slate-900/70 px-2 py-1"
                                    >
                                      <span className="text-[11px] text-slate-200 truncate">
                                        {name}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={busy || isLastOnTeam}
                                        onClick={() =>
                                          handleRemovePlayerFromMatch(m, ph, teamNum)
                                        }
                                        title={
                                          isLastOnTeam
                                            ? 'Cannot remove the last player on a team — delete the match instead'
                                            : `Remove ${name} from this match & recalculate ratings`
                                        }
                                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-30 disabled:cursor-not-allowed transition shrink-0"
                                      >
                                        <UserMinus className="w-3 h-3" />
                                        Remove
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
        </>
      )}

      {scoreboardOpen && liveGame && (
        <OpenGymLiveScoreboard
          liveGame={liveGame}
          onUpdateScore={handleUpdateLiveScore}
          onRecordMatch={handleRecordLiveMatch}
          onClose={handleCloseScoreboard}
        />
      )}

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
