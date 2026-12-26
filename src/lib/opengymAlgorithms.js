// Core algorithms for Open Gym:
// 1. Phone normalization & formatting
// 2. Blacklist helpers (4-week / 28-day window)
// 3. Weighted group lottery (all-or-nothing groups of up to 4, higher odds after losses)
// 4. Score-aware team Elo rating updates (first to 21)
// 5. Team autobalancing (snake draft + pairwise local search optimization)

export const DEFAULT_RATING = 1400;
export const DEFAULT_CAPACITY = 32;
export const DEFAULT_NUM_TEAMS = 4;
export const DEFAULT_TARGET_SCORE = 21;
export const BLACKLIST_DAYS = 28; // 4 weeks
export const DEFAULT_PITY_TICKETS_GAIN = 5;
export const DEFAULT_PITY_TICKETS_DECAY = 1;

function toLocalISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns the upcoming Thursday (or today if today is Thursday) as YYYY-MM-DD.
 */
export function getNextThursdayISO(fromDate = new Date()) {
  const d = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const daysUntilThu = (4 - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + daysUntilThu);
  return toLocalISODate(d);
}

/**
 * Returns the Thursday strictly after `dateStr` (YYYY-MM-DD), or the next upcoming
 * Thursday if `dateStr` is omitted.
 */
export function getFollowingThursdayISO(dateStr) {
  if (!dateStr) return getNextThursdayISO();
  const [y, m, d] = String(dateStr).split('-').map(Number);
  if (!y || !m || !d) return getNextThursdayISO();
  const base = new Date(y, m - 1, d);
  const daysToAdd = ((4 - base.getDay() + 7) % 7) || 7;
  base.setDate(base.getDate() + daysToAdd);
  return toLocalISODate(base);
}

/**
 * Formats a YYYY-MM-DD date string as "Thu, Nov 26, 2026" without UTC shift.
 */
export function formatSessionDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = String(dateStr).split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Formats a Date into a YYYY-MM-DDTHH:mm string in local time for <input type="datetime-local">.
 */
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

/**
 * Converts a <input type="datetime-local"> string to an ISO UTC string (or null).
 */
export function fromDateTimeLocalValue(localStr) {
  if (!localStr) return null;
  const d = new Date(localStr);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Default sign-up window for a session date (typically Thursday):
 * Opens Tuesday at 10:00 AM -> Closes Wednesday at 12:00 AM (local time).
 */
export function getDefaultSignupWindow(sessionDateStr) {
  const [y, m, d] = String(sessionDateStr || getNextThursdayISO()).split('-').map(Number);
  const eventDate = new Date(y, m - 1, d);
  const daysBackToTuesday = ((eventDate.getDay() - 2 + 7) % 7) || 7;

  const opens = new Date(eventDate);
  opens.setDate(eventDate.getDate() - daysBackToTuesday);
  opens.setHours(10, 0, 0, 0);

  const closes = new Date(opens);
  closes.setDate(opens.getDate() + 1);
  closes.setHours(0, 0, 0, 0);

  return {
    opensLocal: toDateTimeLocalValue(opens),
    closesLocal: toDateTimeLocalValue(closes),
    opensISO: opens.toISOString(),
    closesISO: closes.toISOString(),
  };
}

/**
 * Formats an ISO timestamp as e.g. "Tue, Dec 1, 10:00 AM".
 */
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

/**
 * Returns 'open' | 'scheduled' | 'closed' combining manual is_open toggle with
 * optional signup_opens_at / signup_closes_at window.
 */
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

export function isSessionEffectivelyOpen(session, now = new Date()) {
  return getSessionWindowState(session, now) === 'open';
}

/**
 * Parses a session's `session_date` (YYYY-MM-DD) and `event_time` (e.g. "7:00-10:15pm",
 * "7pm-10pm", "9:00-1:00pm", "19:00-22:15") into a local Date for the start time.
 * Returns null if the date or time cannot be parsed.
 */
export function getSessionStartTime(session) {
  if (!session?.session_date) return null;
  const [y, m, d] = String(session.session_date).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;

  const rawTime = String(session.event_time || '7:00-10:15pm').trim();
  const match = rawTime.match(
    /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s*(?:[-–—]|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?/i
  );
  if (!match) return null;

  let startHour = Number(match[1]);
  const startMinute = match[2] ? Number(match[2]) : 0;
  let startMeridiem = match[3] ? match[3].toLowerCase() : null;
  const endHour = match[4] ? Number(match[4]) : null;
  const endMeridiem = match[6] ? match[6].toLowerCase() : null;

  if (Number.isNaN(startHour) || Number.isNaN(startMinute) || startMinute > 59) return null;

  // Infer start am/pm from end am/pm when omitted (e.g. "7:00-10:15pm" -> 7pm, "9:00-1:00pm" -> 9am)
  if (!startMeridiem && endMeridiem && startHour >= 1 && startHour <= 12) {
    if (endMeridiem === 'pm') {
      if (endHour === 12 && startHour < 12) {
        startMeridiem = 'am';
      } else if (startHour === 12) {
        startMeridiem = 'pm';
      } else if (endHour !== null && startHour > endHour) {
        startMeridiem = 'am';
      } else {
        startMeridiem = 'pm';
      }
    } else if (endMeridiem === 'am') {
      if (endHour !== null && startHour > endHour && startHour !== 12) {
        startMeridiem = 'pm';
      } else {
        startMeridiem = 'am';
      }
    }
  }

  if (startMeridiem === 'pm' && startHour < 12) {
    startHour += 12;
  } else if (startMeridiem === 'am' && startHour === 12) {
    startHour = 0;
  }

  if (startHour < 0 || startHour > 23) return null;
  return new Date(y, m - 1, d, startHour, startMinute, 0, 0);
}

/**
 * Returns true once the session's start time has been reached (so teams can be shown publicly).
 */
export function areTeamsVisible(session, now = new Date()) {
  const startTime = getSessionStartTime(session);
  if (!startTime) return true;
  return now.getTime() >= startTime.getTime();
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

export function isPlayerBlacklisted(player, now = new Date()) {
  if (!player?.blacklisted_until) return false;
  return new Date(player.blacklisted_until).getTime() > now.getTime();
}

export function blacklistDaysRemaining(player, now = new Date()) {
  if (!isPlayerBlacklisted(player, now)) return 0;
  const diffMs = new Date(player.blacklisted_until).getTime() - now.getTime();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

export function fourWeeksFromNowISO(now = new Date()) {
  const target = new Date(now.getTime() + BLACKLIST_DAYS * 24 * 60 * 60 * 1000);
  return target.toISOString();
}

/**
 * Lottery ticket count (weight) for a player based on their extra pity tickets.
 * 0 extra tickets -> 1 entry, 5 extra tickets -> 6 entries, etc.
 */
export function playerLotteryWeight(extraTickets = 0) {
  return 1 + Math.max(0, Number(extraTickets) || 0);
}

/**
 * Weighted sampling without replacement by group (all-or-nothing).
 * Groups larger than remaining spots are skipped and placed on the waitlist.
 *
 * @param {Array<{ groupId: string, members: Array<{ signupId: string, playerId: string, player: object }> }>} groups
 * @param {number} capacity
 * @param {() => number} rng
 */
export function runWeightedGroupLottery(groups, capacity = DEFAULT_CAPACITY, rng = Math.random) {
  const now = new Date();
  const blacklistedSignups = [];
  const eligibleGroups = [];

  for (const group of groups) {
    const eligibleMembers = [];
    for (const member of group.members) {
      if (isPlayerBlacklisted(member.player, now)) {
        blacklistedSignups.push({
          signupId: member.signupId,
          playerId: member.playerId,
          weight: 0,
        });
      } else {
        const w = playerLotteryWeight(member.player?.extra_tickets ?? 0);
        eligibleMembers.push({
          ...member,
          weight: w,
        });
      }
    }

    if (eligibleMembers.length > 0) {
      const avgWeight =
        eligibleMembers.reduce((sum, m) => sum + m.weight, 0) / eligibleMembers.length;
      eligibleGroups.push({
        groupId: group.groupId,
        members: eligibleMembers,
        isGuaranteed: Boolean(group.isGuaranteed),
        weight: Math.round(avgWeight * 100) / 100,
      });
    }
  }

  const selectedSignups = [];
  const waitlistedSignups = [];
  let spotsLeft = capacity;

  // 1. Select all guaranteed groups first
  const remaining = [];
  for (const group of eligibleGroups) {
    if (group.isGuaranteed) {
      for (const member of group.members) {
        selectedSignups.push({
          signupId: member.signupId,
          playerId: member.playerId,
          weight: member.weight,
        });
      }
      spotsLeft = Math.max(0, spotsLeft - group.members.length);
    } else {
      remaining.push(group);
    }
  }

  // Pick groups weighted by group average weight until no remaining group fits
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
      selectedSignups.push({
        signupId: member.signupId,
        playerId: member.playerId,
        weight: member.weight,
      });
    }

    spotsLeft -= chosen.members.length;
    const idx = remaining.findIndex((g) => g.groupId === chosen.groupId);
    if (idx !== -1) remaining.splice(idx, 1);
  }

  // Order remaining groups into a weighted waitlist for dropouts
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
      waitlistedSignups.push({
        signupId: member.signupId,
        playerId: member.playerId,
        weight: member.weight,
        waitlistOrder: waitlistPos++,
      });
    }

    const idx = remaining.findIndex((g) => g.groupId === chosen.groupId);
    if (idx !== -1) remaining.splice(idx, 1);
  }

  return {
    selectedSignups,
    waitlistedSignups,
    blacklistedSignups,
  };
}

/**
 * Score-aware Team Elo rating update (typically first to 21).
 * Uses team average ratings and a margin-of-victory multiplier based on point spread.
 */
export function calculateMatchRatingUpdate(
  teamARatings,
  teamBRatings,
  scoreA,
  scoreB,
  kFactor = 24
) {
  const avgA =
    teamARatings.length > 0
      ? teamARatings.reduce((s, r) => s + Number(r), 0) / teamARatings.length
      : DEFAULT_RATING;
  const avgB =
    teamBRatings.length > 0
      ? teamBRatings.reduce((s, r) => s + Number(r), 0) / teamBRatings.length
      : DEFAULT_RATING;

  const sA = Number(scoreA) || 0;
  const sB = Number(scoreB) || 0;

  const expectedA = 1 / (1 + Math.pow(10, (avgB - avgA) / 400));
  const actualA = sA > sB ? 1 : sA < sB ? 0 : 0.5;

  const maxScore = Math.max(sA, sB, DEFAULT_TARGET_SCORE);
  const marginMultiplier = 1 + Math.abs(sA - sB) / maxScore;

  const rawDeltaA = kFactor * marginMultiplier * (actualA - expectedA);
  const deltaA = Math.round(rawDeltaA * 100) / 100;
  const deltaB = Math.round(-rawDeltaA * 100) / 100;

  return {
    avgA: Math.round(avgA * 100) / 100,
    avgB: Math.round(avgB * 100) / 100,
    expectedA: Math.round(expectedA * 1000) / 1000,
    marginMultiplier: Math.round(marginMultiplier * 100) / 100,
    deltaA,
    deltaB,
  };
}

export const GROUP_SYNERGY_BASE_BONUS = {
  2: 20,
  3: 30,
};

/**
 * Per-player effective rating inflation applied ONLY during group-preserving
 * team balancing to account for chemistry/synergy of players who signed up together.
 * Stored player ratings and post-match Elo updates are never inflated.
 */
export function getGroupSynergyBonus(groupSize, groupAvgRating = DEFAULT_RATING) {
  if (!groupSize || groupSize < 2) return 0;
  const base = GROUP_SYNERGY_BASE_BONUS[groupSize] ?? 35;
  const skillScale = 1 + Math.max(0, (Number(groupAvgRating) - 1400) / 800);
  return Math.round(base * skillScale * 10) / 10;
}

/**
 * Autobalance players into `numTeams` teams (default 4 teams of 8 for 32 players)
 * by minimizing variance and spread of team average ratings.
 *
 * When `options.preserveGroups` is true, players sharing a `groupId` (size >= 2)
 * are kept together on the same team and balanced using an inflated effective rating
 * (chemistry/synergy bonus) while leaving actual stored ratings untouched.
 *
 * @param {Array<{ signupId: string, playerId: string, name: string, rating: number, groupId?: string }>} players
 * @param {number} numTeams
 * @param {{ preserveGroups?: boolean }} [options]
 */
export function autoBalanceTeams(players, numTeams = DEFAULT_NUM_TEAMS, options = {}) {
  const { preserveGroups = false } = options || {};
  const count = Math.max(2, Math.min(8, numTeams));

  const teamAvg = (team) =>
    team.length === 0
      ? DEFAULT_RATING
      : team.reduce((s, p) => s + Number(p.rating), 0) / team.length;

  const globalAvg =
    players.length === 0
      ? DEFAULT_RATING
      : players.reduce((s, p) => s + Number(p.rating), 0) / players.length;

  // Pure Open Gym rating tiers (top ~25% anchors and bottom ~25% developing players)
  // so autobalance avoids stacking 3+ top-rated players ("stars & scrubs") on one team.
  const rankedByRating = [...players].sort((a, b) => Number(b.rating) - Number(a.rating));
  const tierSize =
    players.length >= count * 2
      ? Math.min(Math.floor(players.length / 3), Math.max(count, Math.round(players.length * 0.25)))
      : 0;
  const topTierIds = new Set(rankedByRating.slice(0, tierSize).map((p) => p.signupId));
  const bottomTierIds = new Set(
    tierSize > 0 ? rankedByRating.slice(rankedByRating.length - tierSize).map((p) => p.signupId) : []
  );
  const tierMin = Math.floor(tierSize / count);
  const tierMax = Math.ceil(tierSize / count);

  const ratingTierPenalty = (teamLists) => {
    if (tierSize === 0) return 0;
    let penalty = 0;
    for (const team of teamLists) {
      let topCount = 0;
      let bottomCount = 0;
      for (const p of team) {
        if (topTierIds.has(p.signupId)) topCount += 1;
        if (bottomTierIds.has(p.signupId)) bottomCount += 1;
      }
      const topExcess = Math.max(0, topCount - tierMax);
      const topDeficit = Math.max(0, tierMin - topCount);
      if (topExcess > 0) penalty += topExcess * topExcess * 2500;
      if (topDeficit > 0) penalty += topDeficit * topDeficit * 1250;

      const botExcess = Math.max(0, bottomCount - tierMax);
      const botDeficit = Math.max(0, tierMin - bottomCount);
      if (botExcess > 0) penalty += botExcess * botExcess * 1200;
      if (botDeficit > 0) penalty += botDeficit * botDeficit * 600;
    }
    return penalty;
  };

  if (!preserveGroups) {
    const sorted = [...players].sort((a, b) => Number(b.rating) - Number(a.rating));
    const teams = Array.from({ length: count }, () => []);

    // Phase 1: Snake draft for balanced sizes, even rating-tier shape, and strong initial solution
    sorted.forEach((player, idx) => {
      const round = Math.floor(idx / count);
      const offset = idx % count;
      const teamIdx = round % 2 === 0 ? offset : count - 1 - offset;
      teams[teamIdx].push(player);
    });

    const objective = () => {
      const avgs = teams.map(teamAvg);
      const variance = avgs.reduce((s, a) => s + Math.pow(a - globalAvg, 2), 0);
      const spread = Math.max(...avgs) - Math.min(...avgs);
      return variance + spread * 0.5 + ratingTierPenalty(teams);
    };

    // Phase 2: Pairwise swap local search until no improving swap exists
    let improved = true;
    let iterations = 0;
    while (improved && iterations < 200) {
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

    const assignments = {};
    teams.forEach((team, idx) => {
      team.sort((a, b) => Number(b.rating) - Number(a.rating));
      team.forEach((p) => {
        assignments[p.signupId] = idx + 1;
      });
    });

    const avgs = teams.map(teamAvg);
    const spread =
      avgs.length > 0 ? Math.round((Math.max(...avgs) - Math.min(...avgs)) * 10) / 10 : 0;

    return {
      teams,
      assignments,
      spread,
      effectiveSpread: spread,
      globalAvg: Math.round(globalAvg * 10) / 10,
      preservedGroupCount: 0,
    };
  }

  // =========================================================================
  // GROUP-PRESERVING AUTOBALANCE (with chemistry/synergy rating inflation)
  // =========================================================================
  const groupBuckets = new Map();
  const units = [];
  let soloIdx = 0;

  for (const p of players) {
    if (p.groupId) {
      if (!groupBuckets.has(p.groupId)) groupBuckets.set(p.groupId, []);
      groupBuckets.get(p.groupId).push(p);
    } else {
      units.push({
        id: `solo-${soloIdx++}`,
        isGroup: false,
        members: [{ ...p, effectiveRating: Number(p.rating), synergyBonus: 0 }],
      });
    }
  }

  let preservedGroupCount = 0;
  for (const [gid, members] of groupBuckets.entries()) {
    if (members.length >= 2) {
      preservedGroupCount += 1;
      const gAvg = members.reduce((s, m) => s + Number(m.rating), 0) / members.length;
      const bonus = getGroupSynergyBonus(members.length, gAvg);
      units.push({
        id: `grp-${gid}`,
        groupId: gid,
        isGroup: true,
        members: members.map((m) => ({
          ...m,
          effectiveRating: Math.round((Number(m.rating) + bonus) * 10) / 10,
          synergyBonus: bonus,
        })),
      });
    } else {
      const m = members[0];
      units.push({
        id: `solo-${soloIdx++}`,
        isGroup: false,
        members: [{ ...m, effectiveRating: Number(m.rating), synergyBonus: 0 }],
      });
    }
  }

  const maxCap = Math.ceil(players.length / count);
  const teamUnits = Array.from({ length: count }, () => []);

  const teamPlayers = (tIdx) => teamUnits[tIdx].flatMap((u) => u.members);
  const teamEffAvg = (tIdx) => {
    const list = teamPlayers(tIdx);
    if (list.length === 0) return DEFAULT_RATING;
    return list.reduce((s, p) => s + p.effectiveRating, 0) / list.length;
  };
  const teamGroupCount = (tIdx) => teamUnits[tIdx].filter((u) => u.isGroup).length;

  const allEffPlayers = units.flatMap((u) => u.members);
  const globalEffAvg =
    allEffPlayers.length === 0
      ? DEFAULT_RATING
      : allEffPlayers.reduce((s, p) => s + p.effectiveRating, 0) / allEffPlayers.length;

  // Phase 1: Place larger groups first, spreading groups across teams and balancing effective ratings
  const sortedUnits = [...units].sort((a, b) => {
    if (b.members.length !== a.members.length) return b.members.length - a.members.length;
    const avgA = a.members.reduce((s, p) => s + p.effectiveRating, 0) / a.members.length;
    const avgB = b.members.reduce((s, p) => s + p.effectiveRating, 0) / b.members.length;
    return avgB - avgA;
  });

  for (const unit of sortedUnits) {
    let bestTeam = 0;
    let bestRank = Infinity;
    for (let t = 0; t < count; t++) {
      const curSize = teamPlayers(t).length;
      const overflow = Math.max(0, curSize + unit.members.length - maxCap);
      const grpPenalty = unit.isGroup ? teamGroupCount(t) * 1000 : 0;
      const sizePenalty = curSize * 50;
      const effSum = teamPlayers(t).reduce((s, p) => s + p.effectiveRating, 0);
      const rank = overflow * 100000 + grpPenalty + sizePenalty + effSum * 0.01;
      if (rank < bestRank) {
        bestRank = rank;
        bestTeam = t;
      }
    }
    teamUnits[bestTeam].push(unit);
  }

  const objective = () => {
    const teamLists = Array.from({ length: count }, (_, t) => teamPlayers(t));
    const effAvgs = Array.from({ length: count }, (_, t) => teamEffAvg(t));
    const variance = effAvgs.reduce((s, a) => s + Math.pow(a - globalEffAvg, 2), 0);
    const spread = Math.max(...effAvgs) - Math.min(...effAvgs);
    const sizes = teamLists.map((list) => list.length);
    const sizeSpread = Math.max(...sizes) - Math.min(...sizes);
    const grpCounts = Array.from({ length: count }, (_, t) => teamGroupCount(t));
    const grpSpread = Math.max(...grpCounts) - Math.min(...grpCounts);
    return (
      variance +
      spread * 0.5 +
      Math.max(0, sizeSpread - 1) * 50000 +
      Math.max(0, grpSpread - 1) * 150 +
      ratingTierPenalty(teamLists)
    );
  };

  // Phase 2: Local search — equal-size unit swaps (solo↔solo, duo↔duo) + group↔N-solos swaps
  let improved = true;
  let iterations = 0;
  while (improved && iterations < 200) {
    improved = false;
    iterations++;
    let bestScore = objective();

    // 2a. Equal-size unit swaps across teams
    for (let t1 = 0; t1 < count; t1++) {
      for (let t2 = t1 + 1; t2 < count; t2++) {
        for (let i = 0; i < teamUnits[t1].length; i++) {
          for (let j = 0; j < teamUnits[t2].length; j++) {
            const u1 = teamUnits[t1][i];
            const u2 = teamUnits[t2][j];
            if (u1.members.length !== u2.members.length) continue;

            teamUnits[t1][i] = u2;
            teamUnits[t2][j] = u1;
            const sc = objective();
            if (sc < bestScore - 1e-6) {
              bestScore = sc;
              improved = true;
            } else {
              teamUnits[t1][i] = u1;
              teamUnits[t2][j] = u2;
            }
          }
        }
      }
    }

    // 2b. 1 group (size k=2..3) ↔ k solos on another team
    for (let t1 = 0; t1 < count; t1++) {
      for (let i = 0; i < teamUnits[t1].length; i++) {
        const grp = teamUnits[t1][i];
        const k = grp.members.length;
        if (k < 2 || k > 3) continue;

        for (let t2 = 0; t2 < count; t2++) {
          if (t2 === t1) continue;
          const soloIndices = [];
          for (let j = 0; j < teamUnits[t2].length; j++) {
            if (teamUnits[t2][j].members.length === 1) soloIndices.push(j);
          }
          if (soloIndices.length < k) continue;

          // Try pairs (k=2) or first few triples (k=3) of solos
          const combos = [];
          if (k === 2) {
            for (let a = 0; a < soloIndices.length; a++) {
              for (let b = a + 1; b < soloIndices.length; b++) {
                combos.push([soloIndices[a], soloIndices[b]]);
              }
            }
          } else if (k === 3) {
            const limit = Math.min(soloIndices.length, 6);
            for (let a = 0; a < limit; a++) {
              for (let b = a + 1; b < limit; b++) {
                for (let c = b + 1; c < limit; c++) {
                  combos.push([soloIndices[a], soloIndices[b], soloIndices[c]]);
                }
              }
            }
          }

          let swapped = false;
          for (const idxs of combos) {
            const origT1 = teamUnits[t1];
            const origT2 = teamUnits[t2];
            const idxSet = new Set(idxs);
            const pickedSolos = idxs.map((idx) => origT2[idx]);

            teamUnits[t1] = [...origT1.slice(0, i), ...origT1.slice(i + 1), ...pickedSolos];
            teamUnits[t2] = [...origT2.filter((_, idx) => !idxSet.has(idx)), grp];

            const sc = objective();
            if (sc < bestScore - 1e-6) {
              bestScore = sc;
              improved = true;
              swapped = true;
              break;
            } else {
              teamUnits[t1] = origT1;
              teamUnits[t2] = origT2;
            }
          }
          if (swapped) break;
        }
      }
    }
  }

  const teams = Array.from({ length: count }, (_, t) =>
    teamPlayers(t).sort((a, b) => Number(b.rating) - Number(a.rating))
  );
  const assignments = {};
  teams.forEach((team, idx) => {
    team.forEach((p) => {
      assignments[p.signupId] = idx + 1;
    });
  });

  const rawAvgs = teams.map(teamAvg);
  const spread =
    rawAvgs.length > 0 ? Math.round((Math.max(...rawAvgs) - Math.min(...rawAvgs)) * 10) / 10 : 0;
  const effAvgs = Array.from({ length: count }, (_, t) => teamEffAvg(t));
  const effectiveSpread =
    effAvgs.length > 0 ? Math.round((Math.max(...effAvgs) - Math.min(...effAvgs)) * 10) / 10 : 0;

  return {
    teams,
    assignments,
    spread,
    effectiveSpread,
    globalAvg: Math.round(globalAvg * 10) / 10,
    preservedGroupCount,
  };
}

export const RATING_IMBALANCE_NOTICE_THRESHOLD = 35;

/**
 * Audits manually arranged Open Gym teams for potential issues in two tiers:
 *   Warnings:
 *     - Uneven team sizes (max - min > 1, or any active team < 6 players)
 *     - Two players on the same team 3+ times in a row (across shared sessions)
 *     - Repeat trio (3+ players on the same team who were on the same team in the prior session)
 *     - 3+ players with the same primary preferred position on one team (unless 2nd-choice flex relief covers the excess)
 *   Notices:
 *     - 3+ same primary preferred position with 2nd-choice flex relief available
 *     - Two players on the same team 2 times in a row (across shared sessions)
 *     - High co-teammate frequency (same team >= 4 of last 6 shared sessions)
 *     - Anchor stacking (3+ of the top 2*numTeams rated players on one team while another has <= 1)
 *     - Uncalibrated players clustered (3+ players with <= 2 matches on a team, >= 2 more than the lowest team)
 *     - Rating imbalance (team average rating spread >= threshold)
 *
 * When `includeSuggestions` is true, attaches a `suggestedFix` (best 1-for-1 swap or move)
 * to each Warning when a fix strictly reduces warnings.
 */
export function auditManualTeams({
  buckets = {},
  numTeams = DEFAULT_NUM_TEAMS,
  pastTeamHistory = [],
  ratingImbalanceThreshold = RATING_IMBALANCE_NOTICE_THRESHOLD,
  preserveGroups = false,
  includeSuggestions = true,
}) {
  const warnings = [];
  const notices = [];
  const teamFlags = {};

  const ensureTeamFlag = (t) => {
    if (!teamFlags[t]) {
      teamFlags[t] = {
        warnings: [],
        notices: [],
        overloadedPositions: new Set(),
        playerStreaks: {},
      };
    }
    return teamFlags[t];
  };

  const recordPlayerStreak = (teamNum, phone, peerName, peerPhone, streak, severity) => {
    const tf = ensureTeamFlag(teamNum);
    if (!tf.playerStreaks[phone]) {
      tf.playerStreaks[phone] = { maxStreak: 0, peers: [] };
    }
    if (streak > tf.playerStreaks[phone].maxStreak) {
      tf.playerStreaks[phone].maxStreak = streak;
    }
    tf.playerStreaks[phone].peers.push({
      name: peerName,
      phone: peerPhone,
      streak,
      severity,
    });
  };

  const activeTeamAvgs = [];
  const allAssigned = [];
  const uncalByTeam = [];

  for (let t = 1; t <= numTeams; t++) {
    const members = buckets[t] || [];
    ensureTeamFlag(t);
    if (members.length === 0) continue;

    for (const s of members) {
      allAssigned.push({ signup: s, team: t, rating: Number(s.player?.rating || DEFAULT_RATING) });
    }

    // 1. Track team average rating & uncalibrated count
    const avg =
      members.reduce((sum, s) => sum + Number(s.player?.rating || DEFAULT_RATING), 0) /
      members.length;
    activeTeamAvgs.push({ team: t, avg: Math.round(avg * 10) / 10, count: members.length });

    const uncalMembers = members.filter((s) => (Number(s.player?.matches_played) || 0) <= 2);
    uncalByTeam.push({ team: t, count: uncalMembers.length, members: uncalMembers });

    // 2. Check for 3+ of the same primary preferred position on this team (with 2nd-choice flex relief)
    const byPos = {};
    for (const s of members) {
      const pos = s.player?.preferred_position;
      if (!pos) continue;
      if (!byPos[pos]) byPos[pos] = [];
      byPos[pos].push(s);
    }
    for (const [pos, list] of Object.entries(byPos)) {
      if (list.length >= 3) {
        const flexPlayers = list.filter((s) => {
          const secondChoice = s.player?.preferred_positions?.[1];
          if (!secondChoice || secondChoice === pos) return false;
          const secondCount = (byPos[secondChoice] || []).length;
          return secondCount < 2;
        });
        const hasFlexRelief = list.length - flexPlayers.length <= 2;

        const flexNotes = list
          .map((s) => {
            const p = s.player;
            const alts = (p?.preferred_positions || []).slice(1);
            return alts.length > 0 ? `${p?.name} (2nd: ${alts[0]})` : p?.name;
          })
          .join(', ');

        if (hasFlexRelief) {
          const issue = {
            id: `pos-flex-${t}-${pos}`,
            type: 'position_overload_flex',
            severity: 'notice',
            team: t,
            position: pos,
            count: list.length,
            candidateSignupIds: list.map((s) => s.id),
            title: `Team ${t}: ${list.length} ${pos}s (2nd-choice flex available)`,
            detail: flexNotes,
          };
          notices.push(issue);
          teamFlags[t].notices.push(issue);
        } else {
          const issue = {
            id: `pos-${t}-${pos}`,
            type: 'position_overload',
            severity: 'warning',
            team: t,
            position: pos,
            count: list.length,
            candidateSignupIds: list.map((s) => s.id),
            title: `Team ${t}: ${list.length} ${pos}s`,
            detail: flexNotes,
          };
          warnings.push(issue);
          teamFlags[t].warnings.push(issue);
          teamFlags[t].overloadedPositions.add(pos);
        }
      }
    }

    // 3. Repeat Trio (Warning): 3+ players on this team who were on the same team in the most recent prior session
    const lastSess = (pastTeamHistory || [])[0];
    if (lastSess?.teamsByPhone) {
      const byLastTeam = {};
      for (const s of members) {
        const ph = s.player?.phone;
        const prevT = ph ? lastSess.teamsByPhone[ph] : null;
        if (prevT == null) continue;
        if (!byLastTeam[prevT]) byLastTeam[prevT] = [];
        byLastTeam[prevT].push(s);
      }
      for (const [prevT, group] of Object.entries(byLastTeam)) {
        if (group.length >= 3) {
          const names = group.map((s) => s.player?.name || s.player_phone);
          const issue = {
            id: `trio-${t}-prev${prevT}`,
            type: 'repeat_trio',
            severity: 'warning',
            team: t,
            count: group.length,
            candidateSignupIds: group.map((s) => s.id),
            title: `Team ${t}: ${group.length} players returning together from Team ${prevT}`,
            detail: `${names.join(', ')}${lastSess.sessionDate ? ` (${lastSess.sessionDate})` : ''}`,
          };
          warnings.push(issue);
          teamFlags[t].warnings.push(issue);
        }
      }
    }

    // 4. Consecutive streaks & high co-teammate frequency for every pair on this team
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const s1 = members[i];
        const s2 = members[j];
        const p1 = s1.player;
        const p2 = s2.player;
        if (!p1?.phone || !p2?.phone) continue;

        let streak = 1;
        let streakBroken = false;
        let sharedCount = 1; // includes current session
        let togetherCount = 1; // includes current session
        const prevDates = [];

        for (const sess of pastTeamHistory || []) {
          const t1 = sess.teamsByPhone?.[p1.phone];
          const t2 = sess.teamsByPhone?.[p2.phone];
          if (t1 == null || t2 == null) continue;
          const same = Number(t1) === Number(t2);
          if (!streakBroken) {
            if (same) {
              streak += 1;
              if (sess.sessionDate) prevDates.push(sess.sessionDate);
            } else {
              streakBroken = true;
            }
          }
          if (sharedCount < 6) {
            sharedCount += 1;
            if (same) togetherCount += 1;
          }
          if (streakBroken && sharedCount >= 6) break;
        }

        if (streak >= 3) {
          const issue = {
            id: `streak-${t}-${p1.phone}-${p2.phone}`,
            type: 'repeat_teammates_3',
            severity: 'warning',
            team: t,
            streak,
            players: [p1.name, p2.name],
            candidateSignupIds: [s1.id, s2.id],
            title: `Team ${t}: ${p1.name} & ${p2.name} (${streak}× in a row)`,
            detail:
              prevDates.length > 0
                ? `Also teammates on ${prevDates.slice(0, 3).join(', ')}`
                : `Paired on the same team ${streak} consecutive sessions`,
          };
          warnings.push(issue);
          teamFlags[t].warnings.push(issue);
          recordPlayerStreak(t, p1.phone, p2.name, p2.phone, streak, 'warning');
          recordPlayerStreak(t, p2.phone, p1.name, p1.phone, streak, 'warning');
        } else if (streak === 2) {
          const issue = {
            id: `streak-${t}-${p1.phone}-${p2.phone}`,
            type: 'repeat_teammates_2',
            severity: 'notice',
            team: t,
            streak,
            players: [p1.name, p2.name],
            candidateSignupIds: [s1.id, s2.id],
            title: `Team ${t}: ${p1.name} & ${p2.name} (2× in a row)`,
            detail:
              prevDates.length > 0
                ? `Also teammates on ${prevDates[0]}`
                : 'Paired on the same team in the previous shared session',
          };
          notices.push(issue);
          teamFlags[t].notices.push(issue);
          recordPlayerStreak(t, p1.phone, p2.name, p2.phone, streak, 'notice');
          recordPlayerStreak(t, p2.phone, p1.name, p1.phone, streak, 'notice');
        }

        // High co-teammate frequency: >= 4 of last 6 shared sessions (skip if already a 3× warning)
        if (streak < 3 && togetherCount >= 4) {
          const issue = {
            id: `freq-${t}-${p1.phone}-${p2.phone}`,
            type: 'high_frequency',
            severity: 'notice',
            team: t,
            togetherCount,
            sharedCount,
            players: [p1.name, p2.name],
            title: `Team ${t}: ${p1.name} & ${p2.name} (${togetherCount} of last ${sharedCount} shared)`,
            detail: 'Frequently paired on the same team across recent Open Gyms',
          };
          notices.push(issue);
          teamFlags[t].notices.push(issue);
        }
      }
    }
  }

  // 5. Uneven team sizes (Warning): diff > 1 or any active team < 6 players
  if (activeTeamAvgs.length >= 2) {
    const bySize = [...activeTeamAvgs].sort((a, b) => b.count - a.count);
    const largest = bySize[0];
    const smallest = bySize[bySize.length - 1];
    const sizeDiff = largest.count - smallest.count;
    if (sizeDiff > 1) {
      const issue = {
        id: `uneven-${largest.team}-${smallest.team}`,
        type: 'uneven_team_sizes',
        severity: 'warning',
        team: largest.team,
        targetTeam: smallest.team,
        title: `Uneven team sizes: Team ${largest.team} (${largest.count}) vs Team ${smallest.team} (${smallest.count})`,
        detail: `Teams differ by ${sizeDiff} players (aim for at most a 1-player difference)`,
      };
      warnings.push(issue);
      teamFlags[largest.team].warnings.push(issue);
      teamFlags[smallest.team].warnings.push(issue);
    }
    for (const info of activeTeamAvgs) {
      if (info.count < 6) {
        const alreadyCovered = sizeDiff > 1 && info.team === smallest.team;
        if (!alreadyCovered) {
          const issue = {
            id: `short-team-${info.team}`,
            type: 'uneven_team_sizes',
            severity: 'warning',
            team: largest.team !== info.team ? largest.team : info.team,
            targetTeam: info.team,
            title: `Team ${info.team} is short-handed (${info.count} players)`,
            detail: 'Fewer than 6 players assigned to this team',
          };
          warnings.push(issue);
          teamFlags[info.team].warnings.push(issue);
        }
      }
    }
  }

  // 6. Anchor stacking (Notice): 3+ of the top (2 * numTeams) rated players on one team while another has <= 1
  if (activeTeamAvgs.length >= 2 && allAssigned.length >= activeTeamAvgs.length * 2) {
    const topN = activeTeamAvgs.length * 2;
    const topPlayers = [...allAssigned]
      .sort((a, b) => b.rating - a.rating)
      .slice(0, topN);
    const topByTeam = {};
    for (const info of activeTeamAvgs) topByTeam[info.team] = [];
    for (const entry of topPlayers) {
      topByTeam[entry.team].push(entry);
    }
    const minTop = Math.min(...Object.values(topByTeam).map((arr) => arr.length));
    for (const [tStr, list] of Object.entries(topByTeam)) {
      const t = Number(tStr);
      if (list.length >= 3 && minTop <= 1) {
        const issue = {
          id: `anchor-${t}`,
          type: 'anchor_stacking',
          severity: 'notice',
          team: t,
          title: `Team ${t}: Anchor stacking (${list.length} of top ${topN} players)`,
          detail: list
            .map((e) => `${e.signup.player?.name} (${Math.round(e.rating)})`)
            .join(', '),
        };
        notices.push(issue);
        teamFlags[t].notices.push(issue);
      }
    }
  }

  // 7. Uncalibrated players clustered (Notice): >= 3 uncalibrated (<= 2 matches) AND >= min + 2
  if (uncalByTeam.length >= 2) {
    const minUncal = Math.min(...uncalByTeam.map((u) => u.count));
    for (const u of uncalByTeam) {
      if (u.count >= 3 && u.count >= minUncal + 2) {
        const issue = {
          id: `uncal-${u.team}`,
          type: 'uncalibrated_cluster',
          severity: 'notice',
          team: u.team,
          title: `Team ${u.team}: ${u.count} uncalibrated players clustered`,
          detail: `Players with ≤ 2 matches: ${u.members.map((s) => s.player?.name).join(', ')}`,
        };
        notices.push(issue);
        teamFlags[u.team].notices.push(issue);
      }
    }
  }

  // 8. Rating imbalance check (Notice)
  let currentSpread = 0;
  if (activeTeamAvgs.length >= 2) {
    const sorted = [...activeTeamAvgs].sort((a, b) => b.avg - a.avg);
    const highest = sorted[0];
    const lowest = sorted[sorted.length - 1];
    currentSpread = Math.round((highest.avg - lowest.avg) * 10) / 10;
    if (currentSpread >= ratingImbalanceThreshold) {
      const issue = {
        id: 'rating-imbalance',
        type: 'rating_imbalance',
        severity: 'notice',
        spread: currentSpread,
        highestTeam: highest.team,
        lowestTeam: lowest.team,
        title: `Rating imbalance: ${currentSpread} pt spread`,
        detail: `Team ${highest.team} avg (${highest.avg.toFixed(1)}) vs Team ${lowest.team} avg (${lowest.avg.toFixed(1)}) — threshold ${ratingImbalanceThreshold} pts`,
      };
      notices.push(issue);
      teamFlags[highest.team].notices.push(issue);
      teamFlags[lowest.team].notices.push(issue);
    }
  }

  // 8b. Split sign-up group check (Warning, only when preserveGroups is enabled)
  if (preserveGroups && allAssigned.length > 0) {
    const byGroupId = new Map();
    for (const entry of allAssigned) {
      const gid = entry.signup?.group_id;
      if (!gid) continue;
      if (!byGroupId.has(gid)) byGroupId.set(gid, []);
      byGroupId.get(gid).push(entry);
    }
    for (const [gid, entries] of byGroupId.entries()) {
      if (entries.length < 2) continue;
      const distinctTeams = [...new Set(entries.map((e) => e.team))];
      if (distinctTeams.length > 1) {
        const namesDetail = entries
          .map((e) => `${e.signup.player?.name || 'Player'} (T${e.team})`)
          .join(', ');
        const issue = {
          id: `split-group-${gid}`,
          type: 'split_signup_group',
          severity: 'warning',
          team: distinctTeams[0],
          groupId: gid,
          candidateSignupIds: entries.map((e) => e.signup.id),
          title: `Sign-up group split across ${distinctTeams.map((t) => `T${t}`).join(' & ')}`,
          detail: namesDetail,
        };
        warnings.push(issue);
        for (const t of distinctTeams) {
          teamFlags[t].warnings.push(issue);
        }
      }
    }
  }

  // 9. Suggested fixes for Warnings only (1-for-1 swap or move that strictly reduces warnings)
  if (includeSuggestions && warnings.length > 0 && activeTeamAvgs.length >= 2) {
    const cloneBuckets = () => {
      const next = {};
      for (let t = 1; t <= numTeams; t++) next[t] = [...(buckets[t] || [])];
      return next;
    };

    const scoreAudit = (res) =>
      res.warnings.length * 10000 + res.notices.length * 100 + (res.currentSpread || 0);

    const baseWarnCount = warnings.length;

    for (const w of warnings) {
      let bestFix = null;
      let bestScore = Infinity;

      if (w.type === 'uneven_team_sizes' && w.team && w.targetTeam && w.team !== w.targetTeam) {
        const fromMembers = buckets[w.team] || [];
        for (const sA of fromMembers) {
          const nextBuckets = cloneBuckets();
          nextBuckets[w.team] = nextBuckets[w.team].filter((x) => x.id !== sA.id);
          nextBuckets[w.targetTeam].push(sA);
          const sim = auditManualTeams({
            buckets: nextBuckets,
            numTeams,
            pastTeamHistory,
            ratingImbalanceThreshold,
            preserveGroups,
            includeSuggestions: false,
          });
          if (sim.warnings.length < baseWarnCount) {
            const sc = scoreAudit(sim);
            if (sc < bestScore) {
              bestScore = sc;
              bestFix = {
                kind: 'move',
                signupA: sA.id,
                nameA: sA.player?.name || 'Player',
                fromTeam: w.team,
                toTeam: w.targetTeam,
                label: `Move ${sA.player?.name} (T${w.team} → T${w.targetTeam})`,
                nextSpread: sim.currentSpread,
                deltaSpread: Math.round((sim.currentSpread - currentSpread) * 10) / 10,
                warningsResolved: baseWarnCount - sim.warnings.length,
              };
            }
          }
        }
      } else if (w.team && Array.isArray(w.candidateSignupIds) && w.candidateSignupIds.length > 0) {
        const teamMembers = buckets[w.team] || [];
        const candidatesA = teamMembers.filter((s) => w.candidateSignupIds.includes(s.id));

        for (const sA of candidatesA) {
          for (let tB = 1; tB <= numTeams; tB++) {
            if (tB === w.team) continue;
            const otherMembers = buckets[tB] || [];
            for (const sB of otherMembers) {
              const nextBuckets = cloneBuckets();
              nextBuckets[w.team] = nextBuckets[w.team].map((x) => (x.id === sA.id ? sB : x));
              nextBuckets[tB] = nextBuckets[tB].map((x) => (x.id === sB.id ? sA : x));
              const sim = auditManualTeams({
                buckets: nextBuckets,
                numTeams,
                pastTeamHistory,
                ratingImbalanceThreshold,
                preserveGroups,
                includeSuggestions: false,
              });
              const stillHasThisWarning = sim.warnings.some((sw) => sw.id === w.id);
              if (!stillHasThisWarning && sim.warnings.length < baseWarnCount) {
                const sc = scoreAudit(sim);
                if (sc < bestScore) {
                  bestScore = sc;
                  bestFix = {
                    kind: 'swap',
                    signupA: sA.id,
                    signupB: sB.id,
                    nameA: sA.player?.name || 'Player',
                    nameB: sB.player?.name || 'Player',
                    teamA: w.team,
                    teamB: tB,
                    label: `Swap ${sA.player?.name} (T${w.team}) ↔ ${sB.player?.name} (T${tB})`,
                    nextSpread: sim.currentSpread,
                    deltaSpread: Math.round((sim.currentSpread - currentSpread) * 10) / 10,
                    warningsResolved: baseWarnCount - sim.warnings.length,
                  };
                }
              }
            }
          }
        }
      }

      if (bestFix) {
        w.suggestedFix = bestFix;
      }
    }
  }

  return {
    warnings,
    notices,
    teamFlags,
    currentSpread,
    totalIssues: warnings.length + notices.length,
  };
}

/**
 * Generates standard round-robin matchups for 4 teams (or any N teams).
 */
export function generateRoundRobinMatchups(numTeams = 4) {
  if (numTeams === 4) {
    return [
      { round: 1, court: 'Court 1', teamA: 1, teamB: 2 },
      { round: 1, court: 'Court 2', teamA: 3, teamB: 4 },
      { round: 2, court: 'Court 1', teamA: 1, teamB: 3 },
      { round: 2, court: 'Court 2', teamA: 2, teamB: 4 },
      { round: 3, court: 'Court 1', teamA: 1, teamB: 4 },
      { round: 3, court: 'Court 2', teamA: 2, teamB: 3 },
    ];
  }

  const matchups = [];
  let idx = 0;
  for (let a = 1; a <= numTeams; a++) {
    for (let b = a + 1; b <= numTeams; b++) {
      matchups.push({
        round: Math.floor(idx / 2) + 1,
        court: idx % 2 === 0 ? 'Court 1' : 'Court 2',
        teamA: a,
        teamB: b,
      });
      idx++;
    }
  }
  return matchups;
}

/**
 * Dynamic 8-game Open Gym format for 4 teams:
 *  R1: T1 vs T2 (21)
 *  R2: T3 vs T4 (21)
 *  R3: Winner(R1) vs Winner(R2) (21)
 *  R4: Loser(R1) vs Loser(R2) (21)
 *  R5: T1 vs whoever T1 hasn't played yet (21)
 *  R6: T2 vs whoever T2 hasn't played yet (21)
 *  R7: Bottom 2 performing teams after R1–R6 (#3 vs #4) (25)
 *  R8: Top 2 performing teams after R1–R6 (#1 vs #2) (25)
 * Falls back to standard round-robin when numTeams !== 4.
 */
export function generateDynamicOpenGymMatchups(numTeams = 4, matches = []) {
  const chronological = [...(matches || [])].sort((a, b) =>
    String(a.played_at || '').localeCompare(String(b.played_at || ''))
  );

  const isPair = (m, a, b) =>
    (Number(m.team_a) === a && Number(m.team_b) === b) ||
    (Number(m.team_a) === b && Number(m.team_b) === a);

  const getOutcome = (m) => {
    if (!m) return { winner: null, loser: null };
    const sA = Number(m.score_a);
    const sB = Number(m.score_b);
    if (sA > sB) return { winner: Number(m.team_a), loser: Number(m.team_b) };
    if (sB > sA) return { winner: Number(m.team_b), loser: Number(m.team_a) };
    return { winner: null, loser: null };
  };

  if (numTeams !== 4) {
    return generateRoundRobinMatchups(numTeams).map((m, idx) => ({
      id: `rr-${idx + 1}`,
      round: m.round,
      teamA: m.teamA,
      teamB: m.teamB,
      label: `R${m.round}: T${m.teamA} vs T${m.teamB}`,
      defaultWinningScore: 21,
      ready: true,
      played: chronological.some((rec) => isPair(rec, m.teamA, m.teamB)),
    }));
  }

  const pair12Matches = chronological.filter((m) => isPair(m, 1, 2));
  const pair34Matches = chronological.filter((m) => isPair(m, 3, 4));
  const r1Match = pair12Matches[0] || null;
  const r2Match = pair34Matches[0] || null;

  const { winner: r1Winner, loser: r1Loser } = getOutcome(r1Match);
  const { winner: r2Winner, loser: r2Loser } = getOutcome(r2Match);

  // Track actual recorded opponents for T1 and T2
  const opponentsOf = (team) => {
    const set = new Set();
    for (const m of chronological) {
      if (Number(m.team_a) === team) set.add(Number(m.team_b));
      else if (Number(m.team_b) === team) set.add(Number(m.team_a));
    }
    return set;
  };

  const t1Played = opponentsOf(1);
  const t2Played = opponentsOf(2);

  // R5: T1 vs whoever T1 has not played yet from {3, 4}
  let r5Opp = null;
  if (t1Played.has(3) && !t1Played.has(4)) {
    r5Opp = 4;
  } else if (t1Played.has(4) && !t1Played.has(3)) {
    r5Opp = 3;
  } else if (r1Winner && r2Winner && r2Loser) {
    r5Opp = r1Winner === 1 ? r2Loser : r2Winner;
  }

  // R6: T2 vs whoever T2 has not played yet from {3, 4}
  let r6Opp = null;
  if (t2Played.has(3) && !t2Played.has(4)) {
    r6Opp = 4;
  } else if (t2Played.has(4) && !t2Played.has(3)) {
    r6Opp = 3;
  } else if (r1Winner && r2Winner && r2Loser) {
    r6Opp = r1Winner === 2 ? r2Loser : r2Winner;
  }

  // R7 (Bottom 2) & R8 (Top 2) are seeded from standings after the first 6 games (R1–R6)
  // so recording R7 does not alter the R7/R8 pairings.
  const finalsReady = chronological.length >= 6;
  let bottomA = null;
  let bottomB = null;
  let topA = null;
  let topB = null;

  if (finalsReady) {
    const table = {
      1: { team: 1, wins: 0, losses: 0, pf: 0, pa: 0 },
      2: { team: 2, wins: 0, losses: 0, pf: 0, pa: 0 },
      3: { team: 3, wins: 0, losses: 0, pf: 0, pa: 0 },
      4: { team: 4, wins: 0, losses: 0, pf: 0, pa: 0 },
    };
    for (const m of chronological.slice(0, 6)) {
      const tA = Number(m.team_a);
      const tB = Number(m.team_b);
      const sA = Number(m.score_a);
      const sB = Number(m.score_b);
      if (table[tA]) {
        table[tA].pf += sA;
        table[tA].pa += sB;
      }
      if (table[tB]) {
        table[tB].pf += sB;
        table[tB].pa += sA;
      }
      if (sA > sB) {
        if (table[tA]) table[tA].wins += 1;
        if (table[tB]) table[tB].losses += 1;
      } else if (sB > sA) {
        if (table[tB]) table[tB].wins += 1;
        if (table[tA]) table[tA].losses += 1;
      }
    }
    const ranked = Object.values(table).sort(
      (a, b) =>
        b.wins - a.wins ||
        (b.pf - b.pa) - (a.pf - a.pa) ||
        b.pf - a.pf ||
        a.team - b.team
    );
    topA = ranked[0].team;
    topB = ranked[1].team;
    bottomA = ranked[2].team;
    bottomB = ranked[3].team;
  }

  const postSeedMatches = chronological.slice(6);

  return [
    {
      id: 'r1',
      round: 1,
      teamA: 1,
      teamB: 2,
      label: 'R1: T1 vs T2',
      defaultWinningScore: 21,
      ready: true,
      played: pair12Matches.length >= 1,
    },
    {
      id: 'r2',
      round: 2,
      teamA: 3,
      teamB: 4,
      label: 'R2: T3 vs T4',
      defaultWinningScore: 21,
      ready: true,
      played: pair34Matches.length >= 1,
    },
    {
      id: 'r3',
      round: 3,
      teamA: r1Winner,
      teamB: r2Winner,
      label: `R3: ${r1Winner ? `T${r1Winner}` : 'W(R1)'} vs ${r2Winner ? `T${r2Winner}` : 'W(R2)'}`,
      defaultWinningScore: 21,
      ready: Boolean(r1Winner && r2Winner),
      played: Boolean(
        r1Winner && r2Winner && chronological.some((m) => isPair(m, r1Winner, r2Winner))
      ),
    },
    {
      id: 'r4',
      round: 4,
      teamA: r1Loser,
      teamB: r2Loser,
      label: `R4: ${r1Loser ? `T${r1Loser}` : 'L(R1)'} vs ${r2Loser ? `T${r2Loser}` : 'L(R2)'}`,
      defaultWinningScore: 21,
      ready: Boolean(r1Loser && r2Loser),
      played: Boolean(
        r1Loser && r2Loser && chronological.some((m) => isPair(m, r1Loser, r2Loser))
      ),
    },
    {
      id: 'r5',
      round: 5,
      teamA: 1,
      teamB: r5Opp,
      label: `R5: T1 vs ${r5Opp ? `T${r5Opp}` : 'TBD'}`,
      defaultWinningScore: 21,
      ready: Boolean(r5Opp),
      played: Boolean(r5Opp && chronological.some((m) => isPair(m, 1, r5Opp))),
    },
    {
      id: 'r6',
      round: 6,
      teamA: 2,
      teamB: r6Opp,
      label: `R6: T2 vs ${r6Opp ? `T${r6Opp}` : 'TBD'}`,
      defaultWinningScore: 21,
      ready: Boolean(r6Opp),
      played: Boolean(r6Opp && chronological.some((m) => isPair(m, 2, r6Opp))),
    },
    {
      id: 'r7',
      round: 7,
      teamA: bottomA,
      teamB: bottomB,
      label: finalsReady ? `R7: T${bottomA} vs T${bottomB}` : 'R7: #3 vs #4',
      subtitle: 'Bottom 2',
      defaultWinningScore: 25,
      ready: finalsReady,
      lockedReason: 'Record R1–R6 results first to unlock this matchup',
      played: Boolean(
        finalsReady && postSeedMatches.some((m) => isPair(m, bottomA, bottomB))
      ),
    },
    {
      id: 'r8',
      round: 8,
      teamA: topA,
      teamB: topB,
      label: finalsReady ? `R8: T${topA} vs T${topB}` : 'R8: #1 vs #2',
      subtitle: 'Top 2',
      defaultWinningScore: 25,
      ready: finalsReady,
      lockedReason: 'Record R1–R6 results first to unlock this matchup',
      played: Boolean(
        finalsReady && postSeedMatches.some((m) => isPair(m, topA, topB))
      ),
    },
  ];
}

/**
 * Returns the winning team number if either team has reached `winning_score`
 * and leads by at least 2 points; otherwise returns null.
 */
export function getLiveGameWinner(liveGame) {
  if (!liveGame) return null;
  const target = Math.max(1, Number(liveGame.winning_score) || DEFAULT_TARGET_SCORE);
  const sA = Number(liveGame.score_a) || 0;
  const sB = Number(liveGame.score_b) || 0;
  if (sA >= target && sA - sB >= 2) return Number(liveGame.team_a);
  if (sB >= target && sB - sA >= 2) return Number(liveGame.team_b);
  return null;
}
