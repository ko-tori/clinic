// Core algorithms & helpers for CCUC Clinic Sign-Up:
// 1. Saturday scheduling & Beginner/Intermediate alternation (anchor: Sat 2026-12-05 = Beginner)
// 2. Phone normalization & formatting
// 3. Weighted intermediate lottery with pity tickets (default max 6 slots)

export const FIRST_SESSION_DATE = '2026-12-05'; // Saturday, Dec 5, 2026 (Beginner)
export const FIRST_SESSION_LEVEL = 'Beginner';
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
 * Default sign-up close time: Friday at 12:00 PM (noon) local time before the clinic.
 * Sign-ups open immediately on creation (signup_opens_at = null, is_open = true).
 */
export function getDefaultSignupClosesAt(sessionDateStr) {
  const base = parseISODateLocal(sessionDateStr || FIRST_SESSION_DATE) || new Date();
  const daysBackToFriday = (base.getDay() - 5 + 7) % 7;
  const closes = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() - daysBackToFriday,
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
