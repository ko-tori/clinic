// Core algorithms & helpers for CCUC Clinic Sign-Up:
// 1. Saturday scheduling & Beginner/Intermediate alternation (anchor: Sat 2026-12-05 = Beginner)
// 2. Phone normalization & formatting
// 3. Weighted intermediate lottery with pity tickets (default max 6 slots)

export const FIRST_SESSION_DATE = '2026-12-05'; // Saturday, Dec 5, 2026 (Beginner)
export const FIRST_SESSION_LEVEL = 'Beginner';
export const DEFAULT_BEGINNER_CAP = 24;
export const DEFAULT_INTERMEDIATE_CAP = 6;
export const DEFAULT_PITY_TICKETS_GAIN = 1;
export const DEFAULT_EVENT_TIME = '9am-1pm';
export const DEFAULT_LOCATION = 'CCUC South';

export const VOLLEYBALL_POSITIONS = [
  'Setter',
  'Outside Hitter',
  'Opposite',
  'Middle Blocker',
  'Libero / DS',
];

/**
 * Returns true if a player's name is missing or looks incomplete
 * (e.g. blank, single word without a last name, or first/last initial only).
 */
export function isClinicPlayerBlacklisted(player, now = new Date()) {
  const until = player?.clinic_blacklisted_until || player?.blacklisted_until;
  if (!until) return false;
  return new Date(until).getTime() > now.getTime();
}

export function isNameIncomplete(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return true;
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length < 2) return true;
  const first = parts[0].replace(/\.+$/, '');
  const last = parts[parts.length - 1].replace(/\.+$/, '');
  if (first.length < 2 || last.length < 2) return true;
  return false;
}

function toLocalISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses the start and end times from an event_time range string
 * (e.g. "9am-1pm", "7:00-10:15pm", "19:00-22:15") for a given YYYY-MM-DD local date.
 * Returns { startTime, endTime } or null if it cannot be parsed.
 */
export function getSessionTimeRange(sessionDateStr, eventTimeStr) {
  const base = parseISODateLocal(String(sessionDateStr || '').slice(0, 10));
  if (!base || !eventTimeStr) return null;

  const rawTime = String(eventTimeStr).trim();
  const match = rawTime.match(
    /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:[-–—]|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i
  );
  if (!match) return null;

  let startHour = Number(match[1]);
  const startMinute = match[2] ? Number(match[2]) : 0;
  let startMeridiem = match[3] ? match[3].toLowerCase() : null;

  let endHour = Number(match[4]);
  const endMinute = match[5] ? Number(match[5]) : 0;
  const endMeridiem = match[6] ? match[6].toLowerCase() : null;

  if (
    Number.isNaN(startHour) ||
    Number.isNaN(startMinute) ||
    startMinute > 59 ||
    Number.isNaN(endHour) ||
    Number.isNaN(endMinute) ||
    endMinute > 59
  ) {
    return null;
  }

  // Infer start meridiem when omitted (e.g. "7:00-10:15pm" -> 7:00pm-10:15pm, "11:00-1:00pm" -> 11:00am-1:00pm)
  if (!startMeridiem && endMeridiem) {
    if (endMeridiem === 'pm') {
      startMeridiem = startHour <= endHour || startHour === 12 ? 'pm' : 'am';
    } else {
      startMeridiem = startHour <= endHour ? 'am' : 'pm';
    }
  }

  if (startMeridiem === 'pm' && startHour < 12) {
    startHour += 12;
  } else if (startMeridiem === 'am' && startHour === 12) {
    startHour = 0;
  }

  let endDayOffset = 0;
  if (endMeridiem === 'pm' && endHour < 12) {
    endHour += 12;
  } else if (endMeridiem === 'am' && endHour === 12) {
    endHour = 0;
    endDayOffset = 1;
  }

  if (startHour < 0 || startHour > 23 || endHour < 0 || endHour > 23) return null;

  const startTime = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    startHour,
    startMinute,
    0,
    0
  );
  const endTime = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + endDayOffset,
    endHour,
    endMinute,
    0,
    0
  );

  if (endTime.getTime() <= startTime.getTime()) {
    endTime.setDate(endTime.getDate() + 1);
  }

  return { startTime, endTime };
}

/**
 * Parses the end time from an event_time range string (e.g. "9am-1pm", "7:00-10:15pm", "19:00-22:15")
 * for a given YYYY-MM-DD local date. Returns null if it cannot be parsed.
 */
function getSessionEndTime(sessionDateStr, eventTimeStr) {
  const range = getSessionTimeRange(sessionDateStr, eventTimeStr);
  return range ? range.endTime : null;
}

/**
 * Returns true if the given clinic session is currently running right now
 * based on its session_date and event_time window, or if an admin manually
 * activated clinic extras for the session.
 */
export function isClinicSessionRunning(session, now = new Date()) {
  if (!session) return false;
  if (session.extras_active) return true;
  if (!session.session_date) return false;
  const dateOnly = String(session.session_date).slice(0, 10);
  const range = getSessionTimeRange(dateOnly, session.event_time);
  if (range) {
    const t = now.getTime();
    return t >= range.startTime.getTime() && t < range.endTime.getTime();
  }
  return dateOnly === toLocalISODate(now);
}

/**
 * Returns true if a session has already ended (either its date is before today,
 * or it is today and its parsed end time from `eventTimeStr` has passed).
 */
export function hasSessionHappened(sessionDateStr, eventTimeStr = null, now = new Date()) {
  if (!sessionDateStr) return false;
  const dateOnly = String(sessionDateStr).slice(0, 10);
  const todayISO = toLocalISODate(now);
  if (dateOnly < todayISO) return true;
  if (dateOnly > todayISO) return false;

  const endTime = getSessionEndTime(dateOnly, eventTimeStr);
  if (!endTime) return false;
  return now.getTime() >= endTime.getTime();
}

/**
 * Returns true if a clinic signup/role status counts toward Clinics Attended
 * (confirmed players, lottery-selected intermediates, helpers, spectators, and session hosts).
 * Waitlisted and pending entries do not count toward attendance.
 */
export function isClinicAttendanceStatus(status) {
  return (
    status === 'confirmed' ||
    status === 'selected' ||
    status === 'helper' ||
    status === 'spectator' ||
    status === 'host'
  );
}

function parseISODateLocal(dateStr) {
  const [y, m, d] = String(dateStr || '').split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

/**
 * Returns the upcoming Saturday (or today if today is Saturday) as YYYY-MM-DD.
 */
export function getNextSaturdayISO(fromDate = new Date()) {
  const d = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const daysUntilSat = (6 - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + daysUntilSat);
  return toLocalISODate(d);
}

/**
 * Returns the Saturday strictly after `dateStr` (YYYY-MM-DD).
 * If `dateStr` is omitted, returns the first clinic session date (2026-12-05).
 */
export function getFollowingSaturdayISO(dateStr) {
  const base = parseISODateLocal(dateStr);
  if (!base) return FIRST_SESSION_DATE;
  const daysToAdd = ((6 - base.getDay() + 7) % 7) || 7;
  base.setDate(base.getDate() + daysToAdd);
  return toLocalISODate(base);
}

/**
 * Computes the default alternating level for a given date anchored at 2026-12-05 = Beginner.
 */
export function getAlternatingLevelForDate(dateStr) {
  const anchor = parseISODateLocal(FIRST_SESSION_DATE);
  const target = parseISODateLocal(dateStr);
  if (!anchor || !target) return FIRST_SESSION_LEVEL;
  const diffDays = Math.round((target.getTime() - anchor.getTime()) / (1000 * 60 * 60 * 24));
  const diffWeeks = Math.floor(diffDays / 7);
  return Math.abs(diffWeeks) % 2 === 0 ? 'Beginner' : 'Intermediate';
}

/**
 * Suggests the next week's clinic session defaults:
 * - First session (when no sessions exist): Saturday 2026-12-05, Beginner
 * - Subsequent sessions: following Saturday, alternating Beginner <-> Intermediate
 */
export function getNextAlternatingSessionDefaults(latestSession) {
  if (!latestSession) {
    return {
      sessionDate: FIRST_SESSION_DATE,
      level: FIRST_SESSION_LEVEL,
      title: `${FIRST_SESSION_LEVEL} Clinic`,
    };
  }
  const nextDate = getFollowingSaturdayISO(latestSession.session_date);
  const nextLevel = latestSession.level === 'Beginner' ? 'Intermediate' : 'Beginner';
  return {
    sessionDate: nextDate,
    level: nextLevel,
    title: `${nextLevel} Clinic`,
  };
}

/**
 * Formats a YYYY-MM-DD date string as "Sat, Dec 5, 2026" without UTC shift.
 */
export function formatSessionDate(dateStr) {
  const d = parseISODateLocal(dateStr);
  if (!d) return dateStr || '';
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Compact YYYY-MM-DD formatter for tight UI controls (e.g. "Dec 5" or "Dec 5 '27").
 */
export function formatShortSessionDate(dateStr) {
  const d = parseISODateLocal(dateStr);
  if (!d) return dateStr || '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const base = d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
  if (sameYear) return base;
  return `${base} '${String(d.getFullYear()).slice(-2)}`;
}

export function toDateTimeLocalValue(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}T${hh}:${mm}`;
}

export function fromDateTimeLocalValue(localStr) {
  if (!localStr) return null;
  const d = new Date(localStr);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Default sign-up close time: Thursday at 12:00 PM (noon) local time before the clinic.
 * Sign-ups open immediately on creation (signup_opens_at = null, is_open = true).
 * Players have a 24-hour penalty-free drop window until Friday at 12:00 PM.
 */
export function getDefaultSignupClosesAt(sessionDateStr) {
  const base = parseISODateLocal(sessionDateStr || FIRST_SESSION_DATE) || new Date();
  const daysBackToThursday = (base.getDay() - 4 + 7) % 7;
  const closes = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() - daysBackToThursday,
    12,
    0,
    0,
    0
  );
  return {
    closesLocal: toDateTimeLocalValue(closes),
    closesISO: closes.toISOString(),
  };
}

/**
 * Returns the ISO timestamp when late-withdrawal penalties begin (24 hours after
 * sign-ups close / lottery draw), or null if no close/draw timestamp is available.
 */
export function getDropPenaltyStartsAt(session) {
  if (!session) return null;
  if (session.drop_penalty_starts_at) return session.drop_penalty_starts_at;
  const anchor = session.signup_closes_at || session.lottery_drawn_at;
  if (!anchor) return null;
  const ms = new Date(anchor).getTime();
  if (Number.isNaN(ms)) return null;
  return new Date(ms + 24 * 60 * 60 * 1000).toISOString();
}

export function formatDateTime(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function getSessionWindowState(session, now = new Date()) {
  if (!session || !session.is_open) return 'closed';
  const t = now.getTime();
  if (session.signup_opens_at) {
    const opensAt = new Date(session.signup_opens_at).getTime();
    if (!Number.isNaN(opensAt) && t < opensAt) return 'scheduled';
  }
  if (session.signup_closes_at) {
    const closesAt = new Date(session.signup_closes_at).getTime();
    if (!Number.isNaN(closesAt) && t >= closesAt) return 'closed';
  }
  return 'open';
}

export function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) {
    return digits.slice(1);
  }
  return digits;
}

export function formatPhone(phone) {
  const d = normalizePhone(phone);
  if (d.length === 10) {
    return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  }
  return phone || '';
}

/**
 * Lottery ticket count (weight) for an intermediate player based on extra pity tickets.
 * 0 extra tickets -> 1 entry, 1 extra ticket -> 2 entries, etc.
 */
export function playerLotteryWeight(extraTickets = 0) {
  return 1 + Math.max(0, Number(extraTickets) || 0);
}

/**
 * Weighted sampling without replacement for Intermediate players in a Beginner clinic.
 * Supports all-or-nothing groups (entries sharing a `groupId`).
 * A group's weight is the average lottery weight of its members; groups larger than
 * remaining spots are skipped and placed on the waitlist.
 *
 * @param {Array<{ signupId: string, playerPhone: string, extraTickets: number, groupId?: string | null }>} entries
 * @param {number} maxSlots
 * @param {() => number} rng
 */
export function runWeightedIntermediateLottery(
  entries,
  maxSlots = DEFAULT_INTERMEDIATE_CAP,
  rng = Math.random
) {
  const groupsMap = new Map();
  for (const e of entries) {
    const extra = Math.max(0, Number(e.extraTickets) || 0);
    const key = e.groupId || `solo-${e.signupId}`;
    if (!groupsMap.has(key)) {
      groupsMap.set(key, { members: [], isGuaranteed: false });
    }
    const bucket = groupsMap.get(key);
    if (e.isGuaranteed) bucket.isGuaranteed = true;
    bucket.members.push({
      signupId: e.signupId,
      playerPhone: e.playerPhone,
      previousExtraTickets: extra,
      weight: playerLotteryWeight(extra),
    });
  }

  const allGroups = Array.from(groupsMap.entries()).map(([groupKey, bucket]) => {
    const avgWeight =
      bucket.members.reduce((sum, m) => sum + m.weight, 0) /
      Math.max(1, bucket.members.length);
    return {
      groupKey,
      members: bucket.members,
      isGuaranteed: bucket.isGuaranteed,
      weight: Math.round(avgWeight * 100) / 100,
    };
  });

  const selected = [];
  const waitlisted = [];
  let spotsLeft = Math.max(0, Number(maxSlots) || 0);

  // 1. Select all guaranteed groups first
  const remaining = [];
  for (const g of allGroups) {
    if (g.isGuaranteed) {
      for (const member of g.members) {
        selected.push(member);
      }
      spotsLeft = Math.max(0, spotsLeft - g.members.length);
    } else {
      remaining.push(g);
    }
  }

  // Draw winning groups all-or-nothing until no remaining group fits
  while (spotsLeft > 0) {
    const candidates = remaining.filter((g) => g.members.length <= spotsLeft);
    if (candidates.length === 0) break;

    const totalWeight = candidates.reduce((sum, g) => sum + g.weight, 0);
    let roll = rng() * totalWeight;
    let chosen = candidates[candidates.length - 1];

    for (const candidate of candidates) {
      roll -= candidate.weight;
      if (roll <= 0) {
        chosen = candidate;
        break;
      }
    }

    for (const member of chosen.members) {
      selected.push(member);
    }

    spotsLeft -= chosen.members.length;
    const idx = remaining.findIndex((g) => g.groupKey === chosen.groupKey);
    if (idx !== -1) remaining.splice(idx, 1);
  }

  // Order remaining groups into a weighted waitlist
  let waitlistPos = 1;
  while (remaining.length > 0) {
    const totalWeight = remaining.reduce((sum, g) => sum + g.weight, 0);
    let roll = rng() * totalWeight;
    let chosen = remaining[remaining.length - 1];

    for (const candidate of remaining) {
      roll -= candidate.weight;
      if (roll <= 0) {
        chosen = candidate;
        break;
      }
    }

    for (const member of chosen.members) {
      waitlisted.push({
        ...member,
        waitlistOrder: waitlistPos++,
      });
    }

    const idx = remaining.findIndex((g) => g.groupKey === chosen.groupKey);
    if (idx !== -1) remaining.splice(idx, 1);
  }

  return { selected, waitlisted };
}

/**
 * Joint weighted sampling without replacement across Beginner ('main') and
 * Intermediate ('intermediate') pools on a Beginner lottery clinic.
 * Mixed groups are drawn all-or-nothing and only selected when BOTH pools have
 * enough remaining spots. Waitlist positions are numbered contiguously per pool.
 *
 * @param {Array<{ signupId: string, playerPhone: string, lotteryPool?: string, extraTickets: number, groupId?: string | null, isGuaranteed?: boolean }>} entries
 * @param {{ mainCap?: number, intermediateCap?: number }} caps
 * @param {() => number} rng
 */
export function runWeightedJointClinicLottery(
  entries,
  { mainCap = DEFAULT_BEGINNER_CAP, intermediateCap = DEFAULT_INTERMEDIATE_CAP } = {},
  rng = Math.random
) {
  const groupsMap = new Map();
  for (const e of entries) {
    const extra = Math.max(0, Number(e.extraTickets) || 0);
    const pool = e.lotteryPool === 'intermediate' ? 'intermediate' : 'main';
    const key = e.groupId || `solo-${e.signupId}`;
    if (!groupsMap.has(key)) {
      groupsMap.set(key, {
        members: [],
        mainCount: 0,
        intCount: 0,
        isGuaranteed: false,
      });
    }
    const bucket = groupsMap.get(key);
    if (e.isGuaranteed) bucket.isGuaranteed = true;
    if (pool === 'intermediate') bucket.intCount += 1;
    else bucket.mainCount += 1;
    bucket.members.push({
      signupId: e.signupId,
      playerPhone: e.playerPhone,
      lotteryPool: pool,
      previousExtraTickets: extra,
      weight: playerLotteryWeight(extra),
    });
  }

  const allGroups = Array.from(groupsMap.entries()).map(([groupKey, bucket]) => {
    const avgWeight =
      bucket.members.reduce((sum, m) => sum + m.weight, 0) /
      Math.max(1, bucket.members.length);
    return {
      groupKey,
      members: bucket.members,
      mainCount: bucket.mainCount,
      intCount: bucket.intCount,
      isGuaranteed: bucket.isGuaranteed,
      weight: Math.round(avgWeight * 100) / 100,
    };
  });

  const selected = [];
  const waitlisted = [];
  let mainSpotsLeft = Math.max(0, Number(mainCap) || 0);
  let intSpotsLeft = Math.max(0, Number(intermediateCap) || 0);

  // 1. Select all guaranteed groups first
  const remaining = [];
  for (const g of allGroups) {
    if (g.isGuaranteed) {
      for (const member of g.members) {
        selected.push(member);
      }
      mainSpotsLeft = Math.max(0, mainSpotsLeft - g.mainCount);
      intSpotsLeft = Math.max(0, intSpotsLeft - g.intCount);
    } else {
      remaining.push(g);
    }
  }

  // 2. Joint weighted sampling without replacement until no remaining group fits both caps
  while (remaining.length > 0) {
    const candidates = remaining.filter(
      (g) => g.mainCount <= mainSpotsLeft && g.intCount <= intSpotsLeft
    );
    if (candidates.length === 0) break;

    const totalWeight = candidates.reduce((sum, g) => sum + g.weight, 0);
    let roll = rng() * totalWeight;
    let chosen = candidates[candidates.length - 1];

    for (const candidate of candidates) {
      roll -= candidate.weight;
      if (roll <= 0) {
        chosen = candidate;
        break;
      }
    }

    for (const member of chosen.members) {
      selected.push(member);
    }
    mainSpotsLeft -= chosen.mainCount;
    intSpotsLeft -= chosen.intCount;
    const idx = remaining.findIndex((g) => g.groupKey === chosen.groupKey);
    if (idx !== -1) remaining.splice(idx, 1);
  }

  // 3. Order remaining groups into weighted waitlists, numbered contiguously per pool
  let mainWaitlistOrder = 1;
  let intWaitlistOrder = 1;
  while (remaining.length > 0) {
    const totalWeight = remaining.reduce((sum, g) => sum + g.weight, 0);
    let roll = rng() * totalWeight;
    let chosen = remaining[remaining.length - 1];

    for (const candidate of remaining) {
      roll -= candidate.weight;
      if (roll <= 0) {
        chosen = candidate;
        break;
      }
    }

    const orderedMembers = [...chosen.members].sort((a, b) =>
      a.lotteryPool === b.lotteryPool
        ? String(a.signupId).localeCompare(String(b.signupId))
        : a.lotteryPool.localeCompare(b.lotteryPool)
    );
    for (const member of orderedMembers) {
      if (member.lotteryPool === 'intermediate') {
        waitlisted.push({ ...member, waitlistOrder: intWaitlistOrder });
        intWaitlistOrder += 1;
      } else {
        waitlisted.push({ ...member, waitlistOrder: mainWaitlistOrder });
        mainWaitlistOrder += 1;
      }
    }
    const idx = remaining.findIndex((g) => g.groupKey === chosen.groupKey);
    if (idx !== -1) remaining.splice(idx, 1);
  }

  return { selected, waitlisted };
}

const SCRIM_POSITION_ORDER = {
  Setter: 0,
  'Outside Hitter': 1,
  Opposite: 2,
  'Middle Blocker': 3,
  'Libero / DS': 4,
};

const DEFAULT_OG_RATING = 1400;

/**
 * Autobalances Clinic scrimmage teams prioritizing:
 *   1. Skill level balance (Intermediate vs Beginner counts) — highest weight
 *   2. Position balance (especially Setters, plus OH/OPP/MB/L-DS) — high weight
 *   3. Open Gym rating (shrunk gently toward 1400 by matches played) — lesser tie-breaker weight
 *
 * @param {Array<{
 *   id: string,
 *   name: string,
 *   skill_level?: string,
 *   preferred_position?: string | null,
 *   preferred_positions?: string[],
 *   opengym_rating?: number | null,
 *   opengym_matches_played?: number,
 * }>} players
 * @param {number} numTeams
 */
export function autoBalanceClinicScrimTeams(players = [], numTeams = 2) {
  const validPlayers = Array.isArray(players) ? players : [];
  if (validPlayers.length === 0) {
    return {
      teams: [],
      assignments: {},
      teamSummaries: {},
      ratingSpread: 0,
    };
  }

  const maxAllowed = Math.max(1, Math.min(6, validPlayers.length));
  const count = Math.max(
    validPlayers.length >= 2 ? 2 : 1,
    Math.min(maxAllowed, Math.round(Number(numTeams) || 2))
  );

  const normalized = validPlayers.map((p) => {
    const posList =
      Array.isArray(p.preferred_positions) && p.preferred_positions.length > 0
        ? p.preferred_positions
        : p.preferred_position
          ? [p.preferred_position]
          : [];
    const primaryPosition = posList[0] || null;
    const secondaryPosition = posList[1] || null;
    const isIntermediate = p.skill_level === 'Intermediate';
    const hasOgRating = p.opengym_rating != null && !Number.isNaN(Number(p.opengym_rating));
    const matchesPlayed = Number(p.opengym_matches_played) || 0;
    const rawRating = hasOgRating ? Number(p.opengym_rating) : DEFAULT_OG_RATING;
    const confidence = Math.min(1, matchesPlayed / 5);
    const effectiveRating = hasOgRating
      ? DEFAULT_OG_RATING + (rawRating - DEFAULT_OG_RATING) * (0.35 + 0.65 * confidence)
      : DEFAULT_OG_RATING;

    return {
      ...p,
      isIntermediate,
      primaryPosition,
      secondaryPosition,
      effectiveRating,
    };
  });

  const totalPrimarySetters = normalized.filter((p) => p.primaryPosition === 'Setter').length;
  const activePositions = [
    'Outside Hitter',
    'Opposite',
    'Middle Blocker',
    'Libero / DS',
  ];

  // Phase 1: Initial snake draft sorted by Level -> Setter -> Position -> Effective OG Rating
  const sorted = [...normalized].sort((a, b) => {
    if (a.isIntermediate !== b.isIntermediate) return a.isIntermediate ? -1 : 1;
    const aIsSetter = a.primaryPosition === 'Setter';
    const bIsSetter = b.primaryPosition === 'Setter';
    if (aIsSetter !== bIsSetter) return aIsSetter ? -1 : 1;
    const posA = a.primaryPosition || 'zzz';
    const posB = b.primaryPosition || 'zzz';
    if (posA !== posB) return posA.localeCompare(posB);
    return b.effectiveRating - a.effectiveRating;
  });

  const teams = Array.from({ length: count }, () => []);
  sorted.forEach((player, idx) => {
    const round = Math.floor(idx / count);
    const offset = idx % count;
    const teamIdx = round % 2 === 0 ? offset : count - 1 - offset;
    teams[teamIdx].push(player);
  });

  const varianceOf = (values) => {
    if (values.length === 0) return 0;
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    return values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / values.length;
  };

  const objective = () => {
    // 1. Level balance (highest priority)
    const interCounts = teams.map((t) => t.filter((p) => p.isIntermediate).length);
    const interSpread = Math.max(...interCounts) - Math.min(...interCounts);
    const levelPenalty =
      varianceOf(interCounts) * 8000 + Math.max(0, interSpread - 1) * 50000;

    // 2. Position balance (high priority)
    const setterCounts = teams.map(
      (t) => t.filter((p) => p.primaryPosition === 'Setter').length
    );
    const setterSpread = Math.max(...setterCounts) - Math.min(...setterCounts);
    let posPenalty =
      varianceOf(setterCounts) * 6000 + Math.max(0, setterSpread - 1) * 20000;

    if (totalPrimarySetters >= 1) {
      for (const team of teams) {
        const primarySetters = team.filter((p) => p.primaryPosition === 'Setter').length;
        if (primarySetters === 0) {
          const hasSecondarySetter = team.some((p) => p.secondaryPosition === 'Setter');
          posPenalty += hasSecondarySetter ? 4000 : 12000;
        }
      }
    }

    for (const pos of activePositions) {
      const counts = teams.map((t) => t.filter((p) => p.primaryPosition === pos).length);
      const spread = Math.max(...counts) - Math.min(...counts);
      let stackPenalty = 0;
      for (const c of counts) {
        if (c > 2) stackPenalty += (c - 2) * 3500;
      }
      posPenalty +=
        varianceOf(counts) * 2500 + Math.max(0, spread - 1) * 8000 + stackPenalty;
    }

    // 3. Open Gym rating balance (lesser tie-breaker priority)
    const avgRatings = teams.map((t) =>
      t.length > 0
        ? t.reduce((s, p) => s + p.effectiveRating, 0) / t.length
        : DEFAULT_OG_RATING
    );
    const ratingSpread = Math.max(...avgRatings) - Math.min(...avgRatings);
    const ratingPenalty = varianceOf(avgRatings) * 0.6 + ratingSpread * 8;

    return levelPenalty + posPenalty + ratingPenalty;
  };

  // Phase 2: Pairwise swap local search (up to 150 iterations)
  let improved = true;
  let iterations = 0;
  while (improved && iterations < 150 && count >= 2) {
    improved = false;
    iterations++;
    let bestScore = objective();

    for (let t1 = 0; t1 < count; t1++) {
      for (let t2 = t1 + 1; t2 < count; t2++) {
        for (let i = 0; i < teams[t1].length; i++) {
          for (let j = 0; j < teams[t2].length; j++) {
            const tmp = teams[t1][i];
            teams[t1][i] = teams[t2][j];
            teams[t2][j] = tmp;

            const newScore = objective();
            if (newScore < bestScore - 1e-6) {
              bestScore = newScore;
              improved = true;
            } else {
              teams[t2][j] = teams[t1][i];
              teams[t1][i] = tmp;
            }
          }
        }
      }
    }
  }

  const sortTeamPlayers = (list) =>
    [...list].sort((a, b) => {
      if (a.isIntermediate !== b.isIntermediate) return a.isIntermediate ? -1 : 1;
      const rankA = SCRIM_POSITION_ORDER[a.primaryPosition] ?? 99;
      const rankB = SCRIM_POSITION_ORDER[b.primaryPosition] ?? 99;
      if (rankA !== rankB) return rankA - rankB;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

  const assignments = {};
  const teamSummaries = {};
  const finalTeams = teams.map((team, idx) => {
    const teamNum = idx + 1;
    const ordered = sortTeamPlayers(team);
    const positionCounts = {};
    let intermediateCount = 0;
    let beginnerCount = 0;
    let ratingSum = 0;

    for (const p of ordered) {
      assignments[p.id] = teamNum;
      if (p.isIntermediate) intermediateCount += 1;
      else beginnerCount += 1;
      if (p.primaryPosition) {
        positionCounts[p.primaryPosition] = (positionCounts[p.primaryPosition] || 0) + 1;
      }
      ratingSum += p.effectiveRating;
    }

    teamSummaries[teamNum] = {
      count: ordered.length,
      intermediateCount,
      beginnerCount,
      positionCounts,
      avgRating:
        ordered.length > 0
          ? Math.round((ratingSum / ordered.length) * 10) / 10
          : DEFAULT_OG_RATING,
    };

    return ordered;
  });

  const activeAvgs = Object.values(teamSummaries)
    .filter((s) => s.count > 0)
    .map((s) => s.avgRating);
  const ratingSpread =
    activeAvgs.length >= 2
      ? Math.round((Math.max(...activeAvgs) - Math.min(...activeAvgs)) * 10) / 10
      : 0;

  return {
    teams: finalTeams,
    assignments,
    teamSummaries,
    ratingSpread,
  };
}

export const SCRIM_COURT_SLOTS = [
  { id: 'lf', label: 'OH1', rowLabel: 'LF', row: 'front', accepts: ['Outside Hitter'] },
  { id: 'mf', label: 'MB1', rowLabel: 'MF', row: 'front', accepts: ['Middle Blocker'] },
  { id: 'rf', label: 'OPP', rowLabel: 'RF', row: 'front', accepts: ['Opposite'] },
  { id: 'lb', label: 'OH2', rowLabel: 'LB', row: 'back', accepts: ['Outside Hitter'] },
  { id: 'mb', label: 'L / MB2', rowLabel: 'MB', row: 'back', accepts: ['Libero / DS', 'Middle Blocker'] },
  { id: 'rb', label: 'S', rowLabel: 'RB', row: 'back', accepts: ['Setter'] },
];

function scorePlayerForCourtSlot(player, slot) {
  const posList =
    Array.isArray(player.preferred_positions) && player.preferred_positions.length > 0
      ? player.preferred_positions
      : player.preferred_position
        ? [player.preferred_position]
        : [];

  if (posList.length === 0) {
    if (slot.id === 'rb') {
      return player.skill_level === 'Intermediate' ? 20 : 15;
    }
    return 20;
  }

  let best = 0;
  for (let idx = 0; idx < posList.length; idx++) {
    const pos = posList[idx];
    if (slot.accepts.includes(pos)) {
      let pts = 35;
      if (idx === 0) {
        pts = slot.id === 'mb' && pos === 'Middle Blocker' ? 95 : 100;
      } else if (idx === 1) {
        pts = 60;
      }
      if (pts > best) best = pts;
    } else if (
      (pos === 'Outside Hitter' && slot.id === 'rf') ||
      (pos === 'Opposite' && (slot.id === 'lf' || slot.id === 'lb'))
    ) {
      if (25 > best) best = 25;
    }
  }

  return best;
}

/**
 * Optimally assigns up to 6 players on a team to the 6 volleyball base positions
 * (OH1, MB1, OPP, OH2, L/MB2, S) using exact bitmask DP over the 6 slots.
 * Returns { lf, mf, rf, lb, mb, rb } mapping each slot ID to a player ID (or null).
 */
export function suggestTeamLineup(teamPlayers = []) {
  const empty = { lf: null, mf: null, rf: null, lb: null, mb: null, rb: null };
  if (!Array.isArray(teamPlayers) || teamPlayers.length === 0) return empty;

  // Prefer players with explicit positions first when > 6 players compete for 6 slots,
  // then Intermediate before Beginner, then name for deterministic tie-breaking.
  const ordered = [...teamPlayers].sort((a, b) => {
    const aHasPos = Boolean(
      (Array.isArray(a.preferred_positions) && a.preferred_positions.length > 0) ||
        a.preferred_position
    );
    const bHasPos = Boolean(
      (Array.isArray(b.preferred_positions) && b.preferred_positions.length > 0) ||
        b.preferred_position
    );
    if (aHasPos !== bHasPos) return aHasPos ? -1 : 1;
    const aInt = a.skill_level === 'Intermediate';
    const bInt = b.skill_level === 'Intermediate';
    if (aInt !== bInt) return aInt ? -1 : 1;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  const numSlots = SCRIM_COURT_SLOTS.length; // 6
  const fullMask = 1 << numSlots; // 64
  const dp = new Array(fullMask).fill(-1);
  const assign = Array.from({ length: fullMask }, () => null);
  dp[0] = 0;
  assign[0] = empty;

  for (const player of ordered) {
    for (let mask = fullMask - 1; mask >= 0; mask--) {
      if (dp[mask] < 0) continue;
      for (let s = 0; s < numSlots; s++) {
        if (mask & (1 << s)) continue;
        const nextMask = mask | (1 << s);
        const slot = SCRIM_COURT_SLOTS[s];
        const candidateScore = dp[mask] + 10000 + scorePlayerForCourtSlot(player, slot);
        if (candidateScore > dp[nextMask]) {
          dp[nextMask] = candidateScore;
          assign[nextMask] = {
            ...assign[mask],
            [slot.id]: player.id,
          };
        }
      }
    }
  }

  let bestMask = 0;
  for (let mask = 1; mask < fullMask; mask++) {
    if (dp[mask] > dp[bestMask]) bestMask = mask;
  }

  return assign[bestMask] || empty;
}
