import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Shuffle,
  Users,
  UserPlus,
  Copy,
  Trash2,
  RotateCcw,
  ArrowLeftRight,
  GripVertical,
  X,
  Calendar,
  Sparkles,
  CheckCircle2,
  LayoutGrid,
} from 'lucide-react';
import {
  SCRIM_COURT_SLOTS,
  VOLLEYBALL_POSITIONS,
  autoBalanceClinicScrimTeams,
  formatSessionDate,
  normalizePhone,
  suggestTeamLineup,
} from '../../lib/clinicAlgorithms';
import PlayerSelector from '../PlayerSelector';

const TEAM_COLORS = [
  'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  'border-amber-500/40 bg-amber-500/10 text-amber-300',
  'border-violet-500/40 bg-violet-500/10 text-violet-300',
];

const POSITION_ORDER = {
  Setter: 0,
  'Outside Hitter': 1,
  Opposite: 2,
  'Middle Blocker': 3,
  'Libero / DS': 4,
};

const POSITION_META = {
  Setter: { short: 'S', cls: 'bg-cyan-500/15 border-cyan-500/35 text-cyan-200' },
  'Outside Hitter': { short: 'OH', cls: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200' },
  Opposite: { short: 'OPP', cls: 'bg-amber-500/15 border-amber-500/35 text-amber-200' },
  'Middle Blocker': { short: 'MB', cls: 'bg-violet-500/15 border-violet-500/35 text-violet-200' },
  'Libero / DS': { short: 'L/DS', cls: 'bg-rose-500/15 border-rose-500/35 text-rose-200' },
};

const TEAM_COUNT_OPTIONS = [2, 3, 4];

const EMPTY_LINEUP = () => ({
  lf: null,
  mf: null,
  rf: null,
  lb: null,
  mb: null,
  rb: null,
});

function hasPreferredPosition(player) {
  return Boolean(
    (Array.isArray(player?.preferred_positions) && player.preferred_positions.length > 0) ||
      player?.preferred_position
  );
}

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
    <span className="inline-flex items-center gap-0.5 flex-wrap" title={fullTooltip}>
      <span
        className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${meta.cls}`}
      >
        {meta.short}
      </span>
      {secondary.length > 0 && (
        <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-500 leading-none">
          /{secondary.map((p) => POSITION_META[p]?.short || p).join(',')}
        </span>
      )}
    </span>
  );
}

function LevelBadge({ skillLevel }) {
  const isInt = skillLevel === 'Intermediate';
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none shrink-0 ${
        isInt
          ? 'bg-violet-500/15 border-violet-500/35 text-violet-200'
          : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
      }`}
    >
      {isInt ? 'Int' : 'Beg'}
    </span>
  );
}

function formatPositionSummary(members) {
  const counts = {};
  for (const p of members) {
    const pos =
      (Array.isArray(p.preferred_positions) && p.preferred_positions[0]) ||
      p.preferred_position ||
      null;
    if (!pos) continue;
    counts[pos] = (counts[pos] || 0) + 1;
  }
  const ordered = Object.entries(counts).sort(
    (a, b) => (POSITION_ORDER[a[0]] ?? 99) - (POSITION_ORDER[b[0]] ?? 99)
  );
  if (ordered.length === 0) return 'No positions set';
  return ordered
    .map(([pos, cnt]) => `${cnt} ${POSITION_META[pos]?.short || pos}`)
    .join(' · ');
}

function toScrimPlayer(player, fallbackId = null) {
  const norm = normalizePhone(player.phone);
  const posList =
    Array.isArray(player.preferred_positions) && player.preferred_positions.length > 0
      ? player.preferred_positions
      : player.preferred_position
        ? [player.preferred_position]
        : [];
  return {
    id: norm || fallbackId || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    phone: player.phone || null,
    name: player.name || 'Player',
    skill_level: player.skill_level || 'Beginner',
    preferred_position: posList[0] || null,
    preferred_positions: posList,
    opengym_rating:
      player.opengym_rating != null && !Number.isNaN(Number(player.opengym_rating))
        ? Number(player.opengym_rating)
        : null,
    opengym_matches_played: Number(player.opengym_matches_played) || 0,
    isWalkIn: Boolean(player.isWalkIn),
  };
}

function findPlayerSlot(lineups, playerId) {
  for (const [tKey, lineup] of Object.entries(lineups || {})) {
    if (!lineup) continue;
    for (const slot of SCRIM_COURT_SLOTS) {
      if (lineup[slot.id] === playerId) {
        return { team: Number(tKey), slotId: slot.id };
      }
    }
  }
  return null;
}

function clearPlayerFromLineups(lineups, playerId) {
  const next = {};
  for (const [tKey, lineup] of Object.entries(lineups || {})) {
    if (!lineup) continue;
    const copy = { ...lineup };
    for (const slot of SCRIM_COURT_SLOTS) {
      if (copy[slot.id] === playerId) copy[slot.id] = null;
    }
    next[tKey] = copy;
  }
  return next;
}

function sanitizeLineups(rawLineups, numTeams, validPlayerIds, assignments) {
  const next = {};
  for (let t = 1; t <= numTeams; t++) {
    const src = rawLineups?.[t] || {};
    const lineup = EMPTY_LINEUP();
    const used = new Set();
    for (const slot of SCRIM_COURT_SLOTS) {
      const pid = src[slot.id];
      if (
        pid &&
        validPlayerIds.has(pid) &&
        Number(assignments?.[pid]) === t &&
        !used.has(pid)
      ) {
        lineup[slot.id] = pid;
        used.add(pid);
      }
    }
    next[t] = lineup;
  }
  return next;
}

const DEFAULT_TOGGLES = {
  includeConfirmed: true,
  includeSelected: true,
  includeHelpers: true,
  includeHost: false,
  includeSpectators: false,
  includeWaitlist: false,
};

function getStorageKey(sessionId) {
  return `ccuc_clinic_scrim_planner_v1:${sessionId || 'default'}`;
}

function readSavedState(key) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeSavedState(key, payload) {
  try {
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export default function ClinicAdminScrimPlannerTab({ data, onToast }) {
  const { activeSession, signups = [], players = [] } = data || {};
  const storageKey = getStorageKey(activeSession?.id);
  const initialSavedRef = useRef(readSavedState(storageKey));
  const hydratedKeyRef = useRef(storageKey);

  // Auto-populate inclusion toggles
  const [includeConfirmed, setIncludeConfirmed] = useState(
    () => initialSavedRef.current?.toggles?.includeConfirmed ?? DEFAULT_TOGGLES.includeConfirmed
  );
  const [includeSelected, setIncludeSelected] = useState(
    () => initialSavedRef.current?.toggles?.includeSelected ?? DEFAULT_TOGGLES.includeSelected
  );
  const [includeHelpers, setIncludeHelpers] = useState(
    () => initialSavedRef.current?.toggles?.includeHelpers ?? DEFAULT_TOGGLES.includeHelpers
  );
  const [includeHost, setIncludeHost] = useState(
    () => initialSavedRef.current?.toggles?.includeHost ?? DEFAULT_TOGGLES.includeHost
  );
  const [includeSpectators, setIncludeSpectators] = useState(
    () => initialSavedRef.current?.toggles?.includeSpectators ?? DEFAULT_TOGGLES.includeSpectators
  );
  const [includeWaitlist, setIncludeWaitlist] = useState(
    () => initialSavedRef.current?.toggles?.includeWaitlist ?? DEFAULT_TOGGLES.includeWaitlist
  );

  // Scrimmage roster & team state
  const [roster, setRoster] = useState(() =>
    Array.isArray(initialSavedRef.current?.roster) ? initialSavedRef.current.roster : []
  );
  const [numTeams, setNumTeams] = useState(() => {
    const saved = Number(initialSavedRef.current?.numTeams);
    return TEAM_COUNT_OPTIONS.includes(saved) ? saved : 2;
  });
  const [assignments, setAssignments] = useState(() =>
    initialSavedRef.current?.assignments && typeof initialSavedRef.current.assignments === 'object'
      ? initialSavedRef.current.assignments
      : {}
  );
  const [lineups, setLineups] = useState(() =>
    initialSavedRef.current?.lineups && typeof initialSavedRef.current.lineups === 'object'
      ? initialSavedRef.current.lineups
      : {}
  );
  const [lastRatingSpread, setLastRatingSpread] = useState(() =>
    initialSavedRef.current?.lastRatingSpread != null
      ? Number(initialSavedRef.current.lastRatingSpread)
      : null
  );

  // Click-to-swap & drag-and-drop
  const [swapSourceId, setSwapSourceId] = useState(null);
  const [draggingId, setDraggingId] = useState(null);
  const [dragOverZone, setDragOverZone] = useState(null); // null | 'unassigned' | 'subs:T' | 'slot:T:slotId'

  // Add walk-in player inline form
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInLevel, setWalkInLevel] = useState('Beginner');
  const [walkInPosition, setWalkInPosition] = useState('');

  // Re-hydrate when switching clinic sessions
  useEffect(() => {
    if (hydratedKeyRef.current === storageKey) return;
    const saved = readSavedState(storageKey);
    hydratedKeyRef.current = storageKey;
    setIncludeConfirmed(saved?.toggles?.includeConfirmed ?? DEFAULT_TOGGLES.includeConfirmed);
    setIncludeSelected(saved?.toggles?.includeSelected ?? DEFAULT_TOGGLES.includeSelected);
    setIncludeHelpers(saved?.toggles?.includeHelpers ?? DEFAULT_TOGGLES.includeHelpers);
    setIncludeHost(saved?.toggles?.includeHost ?? DEFAULT_TOGGLES.includeHost);
    setIncludeSpectators(saved?.toggles?.includeSpectators ?? DEFAULT_TOGGLES.includeSpectators);
    setIncludeWaitlist(saved?.toggles?.includeWaitlist ?? DEFAULT_TOGGLES.includeWaitlist);
    setRoster(Array.isArray(saved?.roster) ? saved.roster : []);
    const savedTeams = Number(saved?.numTeams);
    setNumTeams(TEAM_COUNT_OPTIONS.includes(savedTeams) ? savedTeams : 2);
    setAssignments(
      saved?.assignments && typeof saved.assignments === 'object' ? saved.assignments : {}
    );
    setLineups(saved?.lineups && typeof saved.lineups === 'object' ? saved.lineups : {});
    setLastRatingSpread(
      saved?.lastRatingSpread != null ? Number(saved.lastRatingSpread) : null
    );
    setSwapSourceId(null);
  }, [storageKey]);

  // Persist changes to localStorage for the active session
  useEffect(() => {
    if (hydratedKeyRef.current !== storageKey) return;
    writeSavedState(storageKey, {
      roster,
      numTeams,
      assignments,
      lineups,
      lastRatingSpread,
      toggles: {
        includeConfirmed,
        includeSelected,
        includeHelpers,
        includeHost,
        includeSpectators,
        includeWaitlist,
      },
    });
  }, [
    storageKey,
    roster,
    numTeams,
    assignments,
    lineups,
    lastRatingSpread,
    includeConfirmed,
    includeSelected,
    includeHelpers,
    includeHost,
    includeSpectators,
    includeWaitlist,
  ]);

  const isBeginnerSession = activeSession?.level === 'Beginner';

  const statusCounts = useMemo(() => {
    const counts = {
      confirmed: 0,
      selected: 0,
      helper: 0,
      spectator: 0,
      waitlisted: 0,
    };
    for (const s of signups) {
      if (s.status in counts) counts[s.status] += 1;
    }
    return counts;
  }, [signups]);

  const showSelectedToggle = isBeginnerSession || statusCounts.selected > 0;
  const hasHost = Boolean(activeSession?.host_phone);

  const playersByPhone = useMemo(() => {
    const map = new Map();
    for (const p of players) {
      if (p.phone) {
        map.set(p.phone, p);
        const norm = normalizePhone(p.phone);
        if (norm) map.set(norm, p);
      }
    }
    return map;
  }, [players]);

  const rosterById = useMemo(
    () => Object.fromEntries(roster.map((p) => [p.id, p])),
    [roster]
  );

  // Keep non-walk-in roster entries synced with latest player profiles & Open Gym ratings
  useEffect(() => {
    if (playersByPhone.size === 0) return;
    setRoster((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next = prev.map((p) => {
        if (p.isWalkIn || !p.phone) return p;
        const fresh =
          playersByPhone.get(p.phone) || playersByPhone.get(normalizePhone(p.phone));
        if (!fresh) return p;

        const freshPositions =
          Array.isArray(fresh.preferred_positions) && fresh.preferred_positions.length > 0
            ? fresh.preferred_positions
            : fresh.preferred_position
              ? [fresh.preferred_position]
              : [];
        const freshPrimary = freshPositions[0] || null;
        const freshName = fresh.name || p.name;
        const freshLevel = fresh.skill_level || 'Beginner';
        const freshRating =
          fresh.opengym_rating != null && !Number.isNaN(Number(fresh.opengym_rating))
            ? Number(fresh.opengym_rating)
            : null;
        const freshMatches = Number(fresh.opengym_matches_played) || 0;

        const samePositions =
          freshPositions.length === (p.preferred_positions?.length || 0) &&
          freshPositions.every((pos, idx) => pos === p.preferred_positions[idx]);

        if (
          freshName === p.name &&
          freshLevel === p.skill_level &&
          freshPrimary === p.preferred_position &&
          samePositions &&
          freshRating === p.opengym_rating &&
          freshMatches === p.opengym_matches_played
        ) {
          return p;
        }

        changed = true;
        return {
          ...p,
          name: freshName,
          skill_level: freshLevel,
          preferred_position: freshPrimary,
          preferred_positions: freshPositions,
          opengym_rating: freshRating,
          opengym_matches_played: freshMatches,
        };
      });
      return changed ? next : prev;
    });
  }, [playersByPhone]);

  const rosterPhones = useMemo(() => {
    const list = [];
    for (const p of roster) {
      if (p.phone) list.push(p.phone);
    }
    return list;
  }, [roster]);

  const sortPlayers = (list) =>
    [...list].sort((a, b) => {
      const intA = a.skill_level === 'Intermediate' ? 0 : 1;
      const intB = b.skill_level === 'Intermediate' ? 0 : 1;
      if (intA !== intB) return intA - intB;
      const posA =
        POSITION_ORDER[(a.preferred_positions && a.preferred_positions[0]) || a.preferred_position] ??
        99;
      const posB =
        POSITION_ORDER[(b.preferred_positions && b.preferred_positions[0]) || b.preferred_position] ??
        99;
      if (posA !== posB) return posA - posB;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

  const teamBuckets = useMemo(() => {
    const buckets = {};
    for (let t = 1; t <= numTeams; t++) buckets[t] = [];
    const unassigned = [];

    for (const p of roster) {
      const t = assignments[p.id];
      if (t && t >= 1 && t <= numTeams) {
        buckets[t].push(p);
      } else {
        unassigned.push(p);
      }
    }

    for (let t = 1; t <= numTeams; t++) {
      buckets[t] = sortPlayers(buckets[t]);
    }
    return { buckets, unassigned: sortPlayers(unassigned) };
  }, [roster, assignments, numTeams]);

  const sanitizedLineups = useMemo(() => {
    const validIds = new Set(roster.map((p) => p.id));
    return sanitizeLineups(lineups, numTeams, validIds, assignments);
  }, [lineups, numTeams, roster, assignments]);

  const balanceSummary = useMemo(() => {
    const assignedCount = roster.filter(
      (p) => assignments[p.id] >= 1 && assignments[p.id] <= numTeams
    ).length;
    const totalInt = roster.filter((p) => p.skill_level === 'Intermediate').length;
    const totalBeg = roster.length - totalInt;

    const teamAvgs = [];
    for (let t = 1; t <= numTeams; t++) {
      const list = teamBuckets.buckets[t];
      if (list.length === 0) continue;
      const sum = list.reduce((acc, p) => {
        const hasOg = p.opengym_rating != null && !Number.isNaN(Number(p.opengym_rating));
        const matches = Number(p.opengym_matches_played) || 0;
        const raw = hasOg ? Number(p.opengym_rating) : 1400;
        const conf = Math.min(1, matches / 5);
        const eff = hasOg ? 1400 + (raw - 1400) * (0.35 + 0.65 * conf) : 1400;
        return acc + eff;
      }, 0);
      teamAvgs.push(sum / list.length);
    }
    const spread =
      teamAvgs.length >= 2
        ? Math.round((Math.max(...teamAvgs) - Math.min(...teamAvgs)) * 10) / 10
        : lastRatingSpread ?? 0;

    return { assignedCount, totalInt, totalBeg, spread };
  }, [roster, assignments, numTeams, teamBuckets, lastRatingSpread]);

  const buildSuggestedLineups = (targetRoster, targetAssignments, count) => {
    const nextLineups = {};
    for (let t = 1; t <= count; t++) {
      const teamMembers = targetRoster.filter((p) => Number(targetAssignments[p.id]) === t);
      nextLineups[t] = suggestTeamLineup(teamMembers);
    }
    return nextLineups;
  };

  const handleAutoPopulate = () => {
    if (!activeSession) {
      onToast('No active clinic session selected.', 'error');
      return;
    }

    const allowedStatuses = new Set();
    if (includeConfirmed) allowedStatuses.add('confirmed');
    if (includeSelected) allowedStatuses.add('selected');
    if (includeHelpers) allowedStatuses.add('helper');
    if (includeSpectators) allowedStatuses.add('spectator');
    if (includeWaitlist) allowedStatuses.add('waitlisted');

    const byKey = new Map();
    for (const s of signups) {
      if (!allowedStatuses.has(s.status)) continue;
      const fullPlayer =
        playersByPhone.get(s.player_phone) ||
        playersByPhone.get(normalizePhone(s.player_phone)) ||
        s.player;
      if (!fullPlayer) continue;
      const sc = toScrimPlayer(fullPlayer, `signup-${s.id}`);
      if (!byKey.has(sc.id)) {
        byKey.set(sc.id, sc);
      }
    }

    if (includeHost && activeSession.host_phone) {
      const hostNorm = normalizePhone(activeSession.host_phone);
      const hostPlayer =
        playersByPhone.get(activeSession.host_phone) ||
        playersByPhone.get(hostNorm) || {
          phone: activeSession.host_phone,
          name: activeSession.host_name || 'Host',
          skill_level: 'Intermediate',
        };
      const sc = toScrimPlayer(hostPlayer, `host-${activeSession.id}`);
      if (!byKey.has(sc.id)) {
        byKey.set(sc.id, sc);
      }
    }

    const nextRoster = Array.from(byKey.values());
    setRoster(nextRoster);
    setAssignments({});
    setLineups({});
    setSwapSourceId(null);
    setLastRatingSpread(null);

    if (nextRoster.length === 0) {
      onToast('No players matched the selected sign-up categories.', 'error');
    } else {
      onToast(
        `Populated ${nextRoster.length} player${nextRoster.length === 1 ? '' : 's'} from "${activeSession.title}".`
      );
    }
  };

  const handleAddExistingPlayer = (player) => {
    if (!player) return;
    const sc = toScrimPlayer(player);
    if (roster.some((p) => p.id === sc.id)) {
      onToast(`${sc.name} is already in the scrimmage roster.`, 'error');
      return;
    }
    setRoster((prev) => [...prev, sc]);
  };

  const handleAddWalkIn = (e) => {
    e.preventDefault();
    const cleanName = walkInName.trim();
    if (cleanName.length < 2) {
      onToast('Enter a valid name for the walk-in player.', 'error');
      return;
    }
    const sc = toScrimPlayer(
      {
        name: cleanName,
        skill_level: walkInLevel,
        preferred_position: walkInPosition || null,
        preferred_positions: walkInPosition ? [walkInPosition] : [],
        isWalkIn: true,
      },
      `walkin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    );
    setRoster((prev) => [...prev, sc]);
    setWalkInName('');
    setWalkInPosition('');
    onToast(`Added walk-in player ${cleanName}.`);
  };

  const handleRemovePlayer = (id) => {
    setRoster((prev) => prev.filter((p) => p.id !== id));
    setAssignments((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setLineups((prev) => clearPlayerFromLineups(prev, id));
    if (swapSourceId === id) setSwapSourceId(null);
  };

  const handleAutoBalance = () => {
    if (roster.length < 2) {
      onToast('Add at least 2 players before autobalancing teams.', 'error');
      return;
    }
    const balanced = autoBalanceClinicScrimTeams(roster, numTeams);
    const nextLineups = buildSuggestedLineups(roster, balanced.assignments, balanced.teams.length);
    setAssignments(balanced.assignments);
    setLineups(nextLineups);
    setLastRatingSpread(balanced.ratingSpread);
    setSwapSourceId(null);
    onToast(
      `Autobalanced ${roster.length} players into ${balanced.teams.length} teams with suggested base positions (OG rating spread: ${balanced.ratingSpread} pts).`
    );
  };

  const handleSuggestPositions = () => {
    if (balanceSummary.assignedCount === 0) {
      onToast('Assign players to teams or click Auto-Balance first.', 'error');
      return;
    }
    const nextLineups = buildSuggestedLineups(roster, assignments, numTeams);
    setLineups(nextLineups);
    setSwapSourceId(null);
    onToast('Suggested optimal base positions for all teams.');
  };

  const handleChangeNumTeams = (nextCount) => {
    setNumTeams(nextCount);
    setAssignments((prev) => {
      const next = {};
      for (const [id, t] of Object.entries(prev)) {
        if (t >= 1 && t <= nextCount) next[id] = t;
      }
      return next;
    });
    setLineups((prev) => {
      const next = {};
      for (let t = 1; t <= nextCount; t++) {
        if (prev[t]) next[t] = prev[t];
      }
      return next;
    });
  };

  // Move player to unassigned bench OR to a team's first open slot (or subs if full)
  const handleMovePlayerToTeam = (playerId, targetTeam) => {
    const teamNum = targetTeam ? Number(targetTeam) : null;
    setAssignments((prev) => {
      const next = { ...prev };
      if (!teamNum) delete next[playerId];
      else next[playerId] = teamNum;
      return next;
    });
    setLineups((prev) => {
      const cleaned = clearPlayerFromLineups(prev, playerId);
      if (!teamNum) return cleaned;
      const teamLineup = { ...EMPTY_LINEUP(), ...(cleaned[teamNum] || {}) };
      const openSlot = SCRIM_COURT_SLOTS.find((s) => !teamLineup[s.id]);
      if (openSlot) {
        teamLineup[openSlot.id] = playerId;
      }
      cleaned[teamNum] = teamLineup;
      return cleaned;
    });
  };

  // Move player specifically into a team's Subs area (clears any court slot)
  const handleMovePlayerToSubs = (playerId, teamNum) => {
    setAssignments((prev) => ({ ...prev, [playerId]: Number(teamNum) }));
    setLineups((prev) => clearPlayerFromLineups(prev, playerId));
  };

  // Place player into a specific court slot (handles slot↔slot swaps and subs→occupied slot displacement)
  const handlePlacePlayerInSlot = (playerId, targetTeam, targetSlotId) => {
    const targetT = Number(targetTeam);
    const sourceLoc = findPlayerSlot(sanitizedLineups, playerId);
    const occupantId = sanitizedLineups?.[targetT]?.[targetSlotId] || null;

    if (sourceLoc && sourceLoc.team === targetT && sourceLoc.slotId === targetSlotId) {
      return;
    }

    const sourceTeam = assignments[playerId] ? Number(assignments[playerId]) : null;

    if (sourceLoc) {
      // Dragging from a court slot onto another court slot -> swap occupants cleanly
      setLineups((prev) => {
        const next = { ...prev };
        const srcLineup = { ...EMPTY_LINEUP(), ...(next[sourceLoc.team] || {}) };
        const tgtLineup =
          sourceLoc.team === targetT
            ? srcLineup
            : { ...EMPTY_LINEUP(), ...(next[targetT] || {}) };

        tgtLineup[targetSlotId] = playerId;
        srcLineup[sourceLoc.slotId] = occupantId || null;

        next[sourceLoc.team] = srcLineup;
        next[targetT] = tgtLineup;
        return next;
      });
      setAssignments((prev) => {
        const next = { ...prev, [playerId]: targetT };
        if (occupantId) next[occupantId] = sourceLoc.team;
        return next;
      });
    } else {
      // Dragging from Subs or Unassigned Bench onto a court slot
      // Displaced occupant stays on targetT (in Subs) — never dropped off the team
      setLineups((prev) => {
        const cleaned = clearPlayerFromLineups(prev, playerId);
        const tgtLineup = { ...EMPTY_LINEUP(), ...(cleaned[targetT] || {}) };
        tgtLineup[targetSlotId] = playerId;
        cleaned[targetT] = tgtLineup;
        return cleaned;
      });
      if (sourceTeam !== targetT) {
        setAssignments((prev) => ({ ...prev, [playerId]: targetT }));
      }
    }
  };

  // Click-to-swap across court slots, subs, and unassigned bench
  const handleSwapClick = (playerId) => {
    if (!swapSourceId) {
      setSwapSourceId(playerId);
      return;
    }
    if (swapSourceId === playerId) {
      setSwapSourceId(null);
      return;
    }

    const locA = findPlayerSlot(sanitizedLineups, swapSourceId);
    const locB = findPlayerSlot(sanitizedLineups, playerId);
    const teamA = assignments[swapSourceId] ? Number(assignments[swapSourceId]) : null;
    const teamB = assignments[playerId] ? Number(assignments[playerId]) : null;

    setAssignments((prev) => {
      const next = { ...prev };
      if (teamB) next[swapSourceId] = teamB;
      else delete next[swapSourceId];
      if (teamA) next[playerId] = teamA;
      else delete next[playerId];
      return next;
    });

    setLineups((prev) => {
      let next = clearPlayerFromLineups(prev, swapSourceId);
      next = clearPlayerFromLineups(next, playerId);
      if (locA) {
        const lineupA = { ...EMPTY_LINEUP(), ...(next[locA.team] || {}) };
        lineupA[locA.slotId] = playerId;
        next[locA.team] = lineupA;
      }
      if (locB) {
        const lineupB = { ...EMPTY_LINEUP(), ...(next[locB.team] || {}) };
        lineupB[locB.slotId] = swapSourceId;
        next[locB.team] = lineupB;
      }
      return next;
    });

    setSwapSourceId(null);
  };

  const handleDragStart = (e, playerId) => {
    setDraggingId(playerId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', playerId);
  };

  const handleDragEnd = () => {
    setDraggingId(null);
    setDragOverZone(null);
  };

  const handleDragOverZone = (e, zone) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverZone !== zone) setDragOverZone(zone);
  };

  const handleCopyTeams = async () => {
    const lines = [];
    if (activeSession) {
      lines.push(
        `*Scrimmage Teams — ${activeSession.title}* (${formatSessionDate(activeSession.session_date)})`
      );
    } else {
      lines.push('*Scrimmage Teams*');
    }

    for (let t = 1; t <= numTeams; t++) {
      const members = teamBuckets.buckets[t] || [];
      if (members.length === 0) continue;
      const lineup = sanitizedLineups[t] || EMPTY_LINEUP();
      const placedIds = new Set();

      lines.push('', `*Team ${t} (${members.length}):*`);
      for (const slot of SCRIM_COURT_SLOTS) {
        const pid = lineup[slot.id];
        const player = pid ? rosterById[pid] : null;
        if (player) {
          placedIds.add(player.id);
          lines.push(`${slot.label}: ${player.name}`);
        }
      }
      for (const p of members) {
        if (!placedIds.has(p.id)) {
          lines.push(`Sub: ${p.name}`);
        }
      }
    }

    if (teamBuckets.unassigned.length > 0) {
      lines.push(
        '',
        `*Unassigned (${teamBuckets.unassigned.length}):*`,
        ...teamBuckets.unassigned.map((p, idx) => `${idx + 1}. ${p.name}`)
      );
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onToast('Scrimmage teams copied to clipboard!');
    } catch {
      onToast('Could not copy to clipboard.', 'error');
    }
  };

  const toggleItems = [
    {
      id: 'confirmed',
      label: `Confirmed (${statusCounts.confirmed})`,
      checked: includeConfirmed,
      onChange: setIncludeConfirmed,
    },
    ...(showSelectedToggle
      ? [
          {
            id: 'selected',
            label: `Selected Int (${statusCounts.selected})`,
            checked: includeSelected,
            onChange: setIncludeSelected,
          },
        ]
      : []),
    {
      id: 'helper',
      label: `Helpers (${statusCounts.helper})`,
      checked: includeHelpers,
      onChange: setIncludeHelpers,
    },
    ...(hasHost
      ? [
          {
            id: 'host',
            label: 'Host',
            checked: includeHost,
            onChange: setIncludeHost,
          },
        ]
      : []),
    {
      id: 'spectator',
      label: `Spectators (${statusCounts.spectator})`,
      checked: includeSpectators,
      onChange: setIncludeSpectators,
    },
    {
      id: 'waitlist',
      label: `Waitlist (${statusCounts.waitlisted})`,
      checked: includeWaitlist,
      onChange: setIncludeWaitlist,
    },
  ];

  const renderCompactRow = (p, currentTeam = null) => {
    const isSwapSelected = swapSourceId === p.id;
    const isDragging = draggingId === p.id;
    const hasPref = hasPreferredPosition(p);

    return (
      <div
        key={p.id}
        draggable
        onDragStart={(e) => handleDragStart(e, p.id)}
        onDragEnd={handleDragEnd}
        className={`flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 text-xs transition ${
          isDragging
            ? 'opacity-40 border-cyan-400 bg-slate-900'
            : isSwapSelected
              ? 'border-amber-400 bg-amber-500/15'
              : 'border-slate-800/90 bg-slate-950/70 hover:border-slate-700'
        }`}
      >
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <GripVertical className="w-3.5 h-3.5 text-slate-600 shrink-0 cursor-grab active:cursor-grabbing" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 min-w-0">
              <span className="font-medium text-slate-100 truncate">{p.name}</span>
              {p.isWalkIn && (
                <span className="rounded bg-slate-800 border border-slate-700 px-1 text-[9px] font-semibold uppercase text-slate-400 shrink-0">
                  Walk-in
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1">
              <LevelBadge skillLevel={p.skill_level} />
              {hasPref ? (
                <PositionBadge
                  position={p.preferred_position}
                  positions={p.preferred_positions}
                />
              ) : (
                <span className="text-[10px] text-slate-500 italic">No pref</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => handleSwapClick(p.id)}
            title={isSwapSelected ? 'Cancel swap' : 'Swap with another player'}
            className={`rounded p-1 transition ${
              isSwapSelected
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-500 hover:text-amber-300 hover:bg-slate-800'
            }`}
          >
            <ArrowLeftRight className="w-3 h-3" />
          </button>

          <select
            aria-label={`Assign ${p.name} to team`}
            value={currentTeam || ''}
            onChange={(e) => handleMovePlayerToTeam(p.id, e.target.value)}
            className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[10px] text-slate-300"
          >
            <option value="">Bench</option>
            {Array.from({ length: numTeams }, (_, k) => k + 1).map((opt) => (
              <option key={opt} value={opt}>
                T{opt}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => handleRemovePlayer(p.id)}
            title={`Remove ${p.name} from scrimmage`}
            className="rounded p-1 text-slate-500 hover:text-rose-300 hover:bg-slate-800 transition"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header & Auto-Populate Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Shuffle className="w-5 h-5 text-cyan-400" />
              Scrim Planner
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Plan balanced scrimmage teams using player level, preferred position, and Open Gym rating as a light tie-breaker. Drag players between base positions on the court grid or between teams.
            </p>
          </div>
          {activeSession && (
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-1.5 text-xs text-slate-300 shrink-0">
              <Calendar className="w-3.5 h-3.5 text-emerald-400" />
              <span className="font-semibold text-white">{activeSession.title}</span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-400">
                {formatSessionDate(activeSession.session_date)}
              </span>
            </div>
          )}
        </div>

        {/* Auto-Populate Toggles & Button */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {toggleItems.map((item) => (
                <label
                  key={item.id}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={(e) => item.onChange(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>

            <button
              type="button"
              disabled={!activeSession}
              onClick={handleAutoPopulate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 transition shadow-sm shadow-cyan-500/20 shrink-0"
            >
              <Users className="w-3.5 h-3.5" />
              Auto-Populate from Sign-Up
            </button>
          </div>
        </div>

        {/* Add Registered Player or Walk-In */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-9">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Add Registered Player
            </label>
            <PlayerSelector
              players={players}
              excludePhones={rosterPhones}
              value={null}
              onChange={handleAddExistingPlayer}
              placeholder="Search player by name or phone to add..."
            />
          </div>
          <div className="md:col-span-3 flex justify-end">
            <button
              type="button"
              onClick={() => setShowWalkIn((v) => !v)}
              className="w-full md:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
            >
              <UserPlus className="w-3.5 h-3.5 text-emerald-400" />
              {showWalkIn ? 'Hide Walk-In' : 'Add Walk-In'}
            </button>
          </div>
        </div>

        {showWalkIn && (
          <form
            onSubmit={handleAddWalkIn}
            className="rounded-xl border border-slate-700/80 bg-slate-950/70 p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
          >
            <div className="sm:col-span-5">
              <label className="block text-xs text-slate-400 mb-1">Walk-In Name</label>
              <input
                type="text"
                required
                value={walkInName}
                onChange={(e) => setWalkInName(e.target.value)}
                placeholder="Guest Name"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs text-slate-400 mb-1">Level</label>
              <select
                value={walkInLevel}
                onChange={(e) => setWalkInLevel(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
              >
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-400 mb-1">Position</label>
              <select
                value={walkInPosition}
                onChange={(e) => setWalkInPosition(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
              >
                <option value="">Any / Unset</option>
                {VOLLEYBALL_POSITIONS.map((pos) => (
                  <option key={pos} value={pos}>
                    {pos}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="w-full rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition"
              >
                Add Guest
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Team Controls & Balance Summary */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 mr-1">
              Teams
            </span>
            {TEAM_COUNT_OPTIONS.map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => handleChangeNumTeams(cnt)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  numTeams === cnt
                    ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                }`}
              >
                {cnt} Teams
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={roster.length < 2}
              onClick={handleAutoBalance}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-sm shadow-emerald-500/20"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Auto-Balance Teams
            </button>

            <button
              type="button"
              disabled={balanceSummary.assignedCount === 0}
              onClick={handleSuggestPositions}
              className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/15 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Suggest Positions
            </button>

            <button
              type="button"
              disabled={balanceSummary.assignedCount === 0}
              onClick={handleCopyTeams}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy Teams
            </button>

            <button
              type="button"
              disabled={balanceSummary.assignedCount === 0}
              onClick={() => {
                setAssignments({});
                setLineups({});
                setLastRatingSpread(null);
                setSwapSourceId(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Clear Teams
            </button>

            <button
              type="button"
              disabled={roster.length === 0}
              onClick={() => {
                setRoster([]);
                setAssignments({});
                setLineups({});
                setLastRatingSpread(null);
                setSwapSourceId(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-40 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Roster
            </button>
          </div>
        </div>

        {roster.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-300">
              <Users className="w-3 h-3 text-cyan-400" />
              <strong className="text-white">{roster.length}</strong> total
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-300">
              <strong className="text-violet-300">{balanceSummary.totalInt} Int</strong>
              <span className="text-slate-600">·</span>
              <strong className="text-emerald-300">{balanceSummary.totalBeg} Beg</strong>
            </span>
            {balanceSummary.assignedCount > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-cyan-200">
                <CheckCircle2 className="w-3 h-3 text-cyan-400" />
                OG Rating Spread: <strong>{balanceSummary.spread} pts</strong>
              </span>
            )}
            {swapSourceId && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-amber-200">
                Click another player to swap ·{' '}
                <button
                  type="button"
                  onClick={() => setSwapSourceId(null)}
                  className="underline font-semibold"
                >
                  Cancel
                </button>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Empty State */}
      {roster.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 p-10 text-center space-y-2">
          <Users className="w-8 h-8 text-slate-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-300">Scrimmage roster is empty</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Click <strong>Auto-Populate from Sign-Up</strong> above to pull players from the active clinic session, or add registered players and walk-ins manually.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Unassigned Bench */}
          <div
            onDragOver={(e) => handleDragOverZone(e, 'unassigned')}
            onDragLeave={() => {
              if (dragOverZone === 'unassigned') setDragOverZone(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const pid = e.dataTransfer.getData('text/plain') || draggingId;
              setDraggingId(null);
              setDragOverZone(null);
              if (pid) handleMovePlayerToTeam(pid, null);
            }}
            className={`rounded-2xl border p-4 space-y-3 transition ${
              dragOverZone === 'unassigned'
                ? 'border-cyan-400 bg-cyan-950/20'
                : 'border-slate-800 bg-slate-900/70'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Unassigned / Bench ({teamBuckets.unassigned.length})
              </h3>
              {teamBuckets.unassigned.length > 0 && (
                <span className="text-[11px] text-slate-500">
                  Drag onto a court slot or click Auto-Balance Teams
                </span>
              )}
            </div>
            {teamBuckets.unassigned.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-1">
                All players are assigned to teams.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {teamBuckets.unassigned.map((p) => renderCompactRow(p, null))}
              </div>
            )}
          </div>

          {/* Team Court Grids */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {Array.from({ length: numTeams }, (_, i) => i + 1).map((t) => {
              const members = teamBuckets.buckets[t] || [];
              const intCount = members.filter((p) => p.skill_level === 'Intermediate').length;
              const begCount = members.length - intCount;
              const colorCls = TEAM_COLORS[(t - 1) % TEAM_COLORS.length];
              const lineup = sanitizedLineups[t] || EMPTY_LINEUP();
              const onCourtIds = new Set(Object.values(lineup).filter(Boolean));
              const subs = members.filter((p) => !onCourtIds.has(p.id));
              const subsZoneId = `subs:${t}`;

              return (
                <div
                  key={t}
                  className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden"
                >
                  <div className={`px-4 py-3 border-b ${colorCls}`}>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-white">
                        Team {t}{' '}
                        <span className="text-xs font-normal opacity-80">
                          ({members.length})
                        </span>
                      </h3>
                      <span className="text-[11px] font-semibold">
                        {intCount} Int · {begCount} Beg
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] opacity-80">
                      {formatPositionSummary(members)}
                    </div>
                  </div>

                  <div className="p-3 space-y-3">
                    {/* Visual Net Bar */}
                    <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      <div className="flex-1 border-t-2 border-dashed border-slate-700" />
                      <span>Net</span>
                      <div className="flex-1 border-t-2 border-dashed border-slate-700" />
                    </div>

                    {/* 2×3 Base Position Court Grid */}
                    <div className="grid grid-cols-3 gap-2">
                      {SCRIM_COURT_SLOTS.map((slot) => {
                        const pid = lineup[slot.id];
                        const player = pid ? rosterById[pid] : null;
                        const zoneId = `slot:${t}:${slot.id}`;
                        const isDragOver = dragOverZone === zoneId;
                        const isSwapSelected = player && swapSourceId === player.id;
                        const isDragging = player && draggingId === player.id;
                        const hasPref = player ? hasPreferredPosition(player) : false;

                        return (
                          <div
                            key={slot.id}
                            onDragOver={(e) => handleDragOverZone(e, zoneId)}
                            onDragLeave={() => {
                              if (dragOverZone === zoneId) setDragOverZone(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const droppedId = e.dataTransfer.getData('text/plain') || draggingId;
                              setDraggingId(null);
                              setDragOverZone(null);
                              if (droppedId) handlePlacePlayerInSlot(droppedId, t, slot.id);
                            }}
                            className={`rounded-xl border p-2 min-h-[92px] flex flex-col justify-between transition ${
                              isDragOver
                                ? 'border-cyan-400 bg-cyan-500/15 ring-1 ring-cyan-400/60'
                                : isSwapSelected
                                  ? 'border-amber-400 bg-amber-500/15'
                                  : player
                                    ? 'border-slate-700/90 bg-slate-950/80'
                                    : 'border-dashed border-slate-800 bg-slate-950/35'
                            }`}
                          >
                            {/* Slot header */}
                            <div className="flex items-center justify-between gap-1 text-[10px]">
                              <span className="font-bold text-slate-300 truncate">
                                {slot.label}
                              </span>
                              <span className="text-[9px] font-semibold uppercase text-slate-500 shrink-0">
                                {slot.rowLabel}
                              </span>
                            </div>

                            {player ? (
                              <div
                                draggable
                                onDragStart={(e) => handleDragStart(e, player.id)}
                                onDragEnd={handleDragEnd}
                                className={`mt-1.5 flex-1 flex flex-col justify-between gap-1.5 cursor-grab active:cursor-grabbing ${
                                  isDragging ? 'opacity-40' : ''
                                }`}
                              >
                                <div className="min-w-0 space-y-1">
                                  <div className="text-xs font-semibold text-slate-100 leading-tight break-words line-clamp-2">
                                    {player.name}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1">
                                    <LevelBadge skillLevel={player.skill_level} />
                                    {hasPref ? (
                                      <PositionBadge
                                        position={player.preferred_position}
                                        positions={player.preferred_positions}
                                      />
                                    ) : (
                                      <span
                                        title="No preferred position set — suggested automatically"
                                        className="inline-flex items-center rounded border border-amber-500/30 bg-amber-500/10 px-1 py-0.5 text-[9px] font-semibold leading-none text-amber-200"
                                      >
                                        Suggested
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center justify-end gap-0.5 pt-0.5 border-t border-slate-800/70">
                                  <button
                                    type="button"
                                    onClick={() => handleSwapClick(player.id)}
                                    title={isSwapSelected ? 'Cancel swap' : 'Swap with another player'}
                                    className={`rounded p-0.5 transition ${
                                      isSwapSelected
                                        ? 'bg-amber-500 text-slate-950'
                                        : 'text-slate-500 hover:text-amber-300 hover:bg-slate-800'
                                    }`}
                                  >
                                    <ArrowLeftRight className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemovePlayer(player.id)}
                                    title={`Remove ${player.name} from scrimmage`}
                                    className="rounded p-0.5 text-slate-500 hover:text-rose-300 hover:bg-slate-800 transition"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex-1 flex items-center justify-center text-[10px] text-slate-600">
                                Drop here
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Subs / Rotation Drop Zone */}
                    {(subs.length > 0 || draggingId) && (
                      <div
                        onDragOver={(e) => handleDragOverZone(e, subsZoneId)}
                        onDragLeave={() => {
                          if (dragOverZone === subsZoneId) setDragOverZone(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const droppedId = e.dataTransfer.getData('text/plain') || draggingId;
                          setDraggingId(null);
                          setDragOverZone(null);
                          if (droppedId) handleMovePlayerToSubs(droppedId, t);
                        }}
                        className={`rounded-xl border p-2.5 space-y-2 transition ${
                          dragOverZone === subsZoneId
                            ? 'border-cyan-400 bg-cyan-500/10'
                            : 'border-dashed border-slate-800 bg-slate-950/40'
                        }`}
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Subs / Rotation ({subs.length})
                        </div>
                        {subs.length > 0 ? (
                          <div className="space-y-1.5">
                            {subs.map((p) => renderCompactRow(p, t))}
                          </div>
                        ) : (
                          <div className="text-[10px] text-slate-600 italic">
                            Drop a player here to move to subs
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
