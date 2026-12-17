import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Trophy,
  RefreshCw,
  Search,
  Calendar,
  BarChart3,
  Users,
  Scale,
  Flame,
  ChevronDown,
  ChevronUp,
  Trash2,
  UserMinus,
  RotateCcw,
  ArrowUpDown,
  Sparkles,
} from 'lucide-react';
import {
  DEFAULT_RATING,
  formatDateTime,
  formatPhone,
  formatSessionDate,
} from '../../lib/opengymAlgorithms';

const SUB_VIEWS = [
  { id: 'matches', label: 'Match Log', icon: Trophy },
  { id: 'players', label: 'Player Analytics', icon: Users },
  { id: 'insights', label: 'Balance & Insights', icon: BarChart3 },
];

export default function OpenGymAdminMatchHistoryTab({
  store,
  sessions = [],
  players = [],
  onRefreshDashboard,
  onToast,
}) {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [subView, setSubView] = useState('matches'); // 'matches' | 'players' | 'insights'
  const [sessionFilter, setSessionFilter] = useState('all');
  const [modeFilter, setModeFilter] = useState('all'); // 'all' | 'manual' | 'autobalanced'
  const [query, setQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [playerSort, setPlayerSort] = useState({ key: 'winRate', dir: 'desc' });

  const loadMatches = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await store.listAllMatchHistory();
      setMatches(rows || []);
    } catch (err) {
      onToast(err.message || 'Failed to load match history.', 'error');
    } finally {
      setLoading(false);
    }
  }, [store, onToast]);

  useEffect(() => {
    loadMatches();
  }, [loadMatches]);

  const sessionsById = useMemo(
    () => Object.fromEntries((sessions || []).map((s) => [s.id, s])),
    [sessions]
  );

  const playersByPhone = useMemo(
    () => Object.fromEntries((players || []).map((p) => [p.phone, p])),
    [players]
  );

  const sessionsWithMatches = useMemo(() => {
    const ids = new Set(matches.map((m) => m.session_id));
    return (sessions || []).filter((s) => ids.has(s.id));
  }, [matches, sessions]);

  const enrichedMatches = useMemo(() => {
    return matches.map((m) => {
      const sess = sessionsById[m.session_id] || null;
      const scoreA = Number(m.score_a) || 0;
      const scoreB = Number(m.score_b) || 0;
      const avgA = Number(m.team_a_avg_rating) || DEFAULT_RATING;
      const avgB = Number(m.team_b_avg_rating) || DEFAULT_RATING;
      const deltaA = Number(m.rating_delta_a) || 0;
      const deltaB = Number(m.rating_delta_b) || 0;
      const margin = Math.abs(scoreA - scoreB);
      const totalPoints = scoreA + scoreB;
      const ratingSpread = Math.abs(avgA - avgB);
      const winnerSide = scoreA > scoreB ? 'a' : scoreB > scoreA ? 'b' : 'tie';
      const favoredSide = avgA > avgB ? 'a' : avgB > avgA ? 'b' : 'even';
      const isUpset =
        winnerSide !== 'tie' && favoredSide !== 'even' && winnerSide !== favoredSide;
      const phonesA = Array.isArray(m.team_a_player_phones) ? m.team_a_player_phones : [];
      const phonesB = Array.isArray(m.team_b_player_phones) ? m.team_b_player_phones : [];
      const namesA = phonesA.map((ph) => playersByPhone[ph]?.name || formatPhone(ph));
      const namesB = phonesB.map((ph) => playersByPhone[ph]?.name || formatPhone(ph));

      return {
        ...m,
        session: sess,
        teamAssignmentMode:
          m.team_assignment_mode === 'autobalanced' ? 'autobalanced' : 'manual',
        scoreA,
        scoreB,
        avgA,
        avgB,
        deltaA,
        deltaB,
        margin,
        totalPoints,
        ratingSpread,
        winnerSide,
        favoredSide,
        isUpset,
        phonesA,
        phonesB,
        namesA,
        namesB,
      };
    });
  }, [matches, sessionsById, playersByPhone]);

  const modeCounts = useMemo(() => {
    let manual = 0;
    let autobalanced = 0;
    for (const m of enrichedMatches) {
      if (sessionFilter !== 'all' && m.session_id !== sessionFilter) continue;
      if (m.teamAssignmentMode === 'autobalanced') autobalanced += 1;
      else manual += 1;
    }
    return { manual, autobalanced, total: manual + autobalanced };
  }, [enrichedMatches, sessionFilter]);

  const filteredMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedMatches.filter((m) => {
      if (sessionFilter !== 'all' && m.session_id !== sessionFilter) return false;
      if (modeFilter !== 'all' && m.teamAssignmentMode !== modeFilter) return false;
      if (!q) return true;
      const haystack = [
        m.session?.title || '',
        m.session?.session_date || '',
        m.teamAssignmentMode,
        `team ${m.team_a}`,
        `team ${m.team_b}`,
        ...m.namesA,
        ...m.namesB,
        ...m.phonesA,
        ...m.phonesB,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [enrichedMatches, sessionFilter, modeFilter, query]);

  // Summary KPIs over filteredMatches
  const summary = useMemo(() => {
    const count = filteredMatches.length;
    if (count === 0) {
      return {
        count: 0,
        sessionCount: 0,
        avgMargin: 0,
        closeGames: 0,
        closePct: 0,
        avgSpread: 0,
        favWins: 0,
        ratedDecided: 0,
        favWinPct: 0,
        upsetCount: 0,
        avgTotalPoints: 0,
        deuceGames: 0,
      };
    }

    const sessionIds = new Set();
    let sumMargin = 0;
    let closeGames = 0;
    let sumSpread = 0;
    let favWins = 0;
    let ratedDecided = 0;
    let upsetCount = 0;
    let sumTotalPoints = 0;
    let deuceGames = 0;

    for (const m of filteredMatches) {
      sessionIds.add(m.session_id);
      sumMargin += m.margin;
      if (m.margin <= 3) closeGames += 1;
      sumSpread += m.ratingSpread;
      sumTotalPoints += m.totalPoints;
      if (Math.max(m.scoreA, m.scoreB) > 21 && m.margin === 2) deuceGames += 1;
      if (m.winnerSide !== 'tie' && m.favoredSide !== 'even') {
        ratedDecided += 1;
        if (m.winnerSide === m.favoredSide) favWins += 1;
        else upsetCount += 1;
      }
    }

    return {
      count,
      sessionCount: sessionIds.size,
      avgMargin: Math.round((sumMargin / count) * 10) / 10,
      closeGames,
      closePct: Math.round((closeGames / count) * 100),
      avgSpread: Math.round((sumSpread / count) * 10) / 10,
      favWins,
      ratedDecided,
      favWinPct: ratedDecided > 0 ? Math.round((favWins / ratedDecided) * 100) : 0,
      upsetCount,
      avgTotalPoints: Math.round((sumTotalPoints / count) * 10) / 10,
      deuceGames,
    };
  }, [filteredMatches]);

  // Player-level analytics across filteredMatches
  const playerStats = useMemo(() => {
    const map = new Map();
    const ensure = (phone) => {
      if (!map.has(phone)) {
        const p = playersByPhone[phone];
        map.set(phone, {
          phone,
          name: p?.name || formatPhone(phone),
          currentRating: p?.rating != null ? Number(p.rating) : DEFAULT_RATING,
          matches: 0,
          wins: 0,
          losses: 0,
          ties: 0,
          pf: 0,
          pa: 0,
          netDelta: 0,
        });
      }
      return map.get(phone);
    };

    for (const m of filteredMatches) {
      for (const ph of m.phonesA) {
        const st = ensure(ph);
        st.matches += 1;
        if (m.winnerSide === 'a') st.wins += 1;
        else if (m.winnerSide === 'b') st.losses += 1;
        else st.ties += 1;
        st.pf += m.scoreA;
        st.pa += m.scoreB;
        st.netDelta += m.deltaA;
      }
      for (const ph of m.phonesB) {
        const st = ensure(ph);
        st.matches += 1;
        if (m.winnerSide === 'b') st.wins += 1;
        else if (m.winnerSide === 'a') st.losses += 1;
        else st.ties += 1;
        st.pf += m.scoreB;
        st.pa += m.scoreA;
        st.netDelta += m.deltaB;
      }
    }

    const q = query.trim().toLowerCase();
    const rows = Array.from(map.values())
      .map((st) => ({
        ...st,
        winRate: st.matches > 0 ? (st.wins / st.matches) * 100 : 0,
        avgDiff: st.matches > 0 ? (st.pf - st.pa) / st.matches : 0,
        netDelta: Math.round(st.netDelta * 10) / 10,
      }))
      .filter((st) => {
        if (!q) return true;
        return st.name.toLowerCase().includes(q) || st.phone.includes(q);
      });

    const { key, dir } = playerSort;
    const mult = dir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      if (key === 'name') return a.name.localeCompare(b.name) * mult;
      const diff = (Number(a[key]) - Number(b[key])) * mult;
      if (diff !== 0) return diff;
      return b.matches - a.matches || b.currentRating - a.currentRating;
    });
    return rows;
  }, [filteredMatches, playersByPhone, query, playerSort]);

  // Balance & Upset Insights
  const insights = useMemo(() => {
    const buckets = [
      { label: 'Very Balanced (< 15 pts)', min: 0, max: 15, matches: 0, sumMargin: 0, favWins: 0, decided: 0 },
      { label: 'Moderate Spread (15–40 pts)', min: 15, max: 40, matches: 0, sumMargin: 0, favWins: 0, decided: 0 },
      { label: 'Wide Spread (40+ pts)', min: 40, max: Infinity, matches: 0, sumMargin: 0, favWins: 0, decided: 0 },
    ];

    for (const m of filteredMatches) {
      const b = buckets.find((bk) => m.ratingSpread >= bk.min && m.ratingSpread < bk.max);
      if (!b) continue;
      b.matches += 1;
      b.sumMargin += m.margin;
      if (m.winnerSide !== 'tie' && m.favoredSide !== 'even') {
        b.decided += 1;
        if (m.winnerSide === m.favoredSide) b.favWins += 1;
      }
    }

    const modeComparison = ['manual', 'autobalanced'].map((modeKey) => {
      const list = filteredMatches.filter((m) => m.teamAssignmentMode === modeKey);
      const count = list.length;
      let sumMargin = 0;
      let closeGames = 0;
      let sumSpread = 0;
      let favWins = 0;
      let decided = 0;
      for (const m of list) {
        sumMargin += m.margin;
        if (m.margin <= 3) closeGames += 1;
        sumSpread += m.ratingSpread;
        if (m.winnerSide !== 'tie' && m.favoredSide !== 'even') {
          decided += 1;
          if (m.winnerSide === m.favoredSide) favWins += 1;
        }
      }
      return {
        key: modeKey,
        label: modeKey === 'autobalanced' ? 'Autobalanced Teams' : 'Manual Teams',
        matches: count,
        avgMargin: count > 0 ? (sumMargin / count).toFixed(1) : '—',
        closePct: count > 0 ? `${Math.round((closeGames / count) * 100)}%` : '—',
        avgSpread: count > 0 ? (sumSpread / count).toFixed(1) : '—',
        favWinPct: decided > 0 ? `${Math.round((favWins / decided) * 100)}%` : '—',
      };
    });

    const closestGames = [...filteredMatches]
      .sort((a, b) => a.margin - b.margin || b.totalPoints - a.totalPoints)
      .slice(0, 5);

    const biggestUpsets = filteredMatches
      .filter((m) => m.isUpset)
      .sort((a, b) => b.ratingSpread - a.ratingSpread || b.margin - a.margin)
      .slice(0, 5);

    return { buckets, modeComparison, closestGames, biggestUpsets };
  }, [filteredMatches]);

  // Group filteredMatches by session for the Match Log
  const groupedBySession = useMemo(() => {
    const groups = [];
    const byId = new Map();
    for (const m of filteredMatches) {
      if (!byId.has(m.session_id)) {
        const entry = {
          sessionId: m.session_id,
          session: m.session,
          matches: [],
        };
        byId.set(m.session_id, entry);
        groups.push(entry);
      }
      byId.get(m.session_id).matches.push(m);
    }
    return groups;
  }, [filteredMatches]);

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSort = (key) => {
    setPlayerSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: key === 'name' ? 'asc' : 'desc' }
    );
  };

  const handleDeleteMatch = async (m) => {
    if (
      !window.confirm(
        `Undo match Team ${m.team_a} (${m.scoreA}) vs Team ${m.team_b} (${m.scoreB}) and revert all player rating changes?`
      )
    ) {
      return;
    }
    setBusyId(m.id);
    try {
      await store.deleteMatch(m.id);
      onToast('Match deleted and player ratings reverted.');
      await loadMatches();
      if (onRefreshDashboard) await onRefreshDashboard();
    } catch (err) {
      onToast(err.message || 'Failed to delete match.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const handleRemovePlayerFromMatch = async (m, phone, displayName) => {
    if (
      !window.confirm(
        `Remove ${displayName} from Team ${m.phonesA.includes(phone) ? m.team_a : m.team_b} in this match and recalculate ratings?`
      )
    ) {
      return;
    }
    setBusyId(`${m.id}:${phone}`);
    try {
      await store.removePlayerFromMatch(m.id, phone);
      onToast(`Removed ${displayName} from match and recalculated ratings.`);
      await loadMatches();
      if (onRefreshDashboard) await onRefreshDashboard();
    } catch (err) {
      onToast(err.message || 'Failed to remove player from match.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const resetFilters = () => {
    setSessionFilter('all');
    setModeFilter('all');
    setQuery('');
  };

  return (
    <div className="space-y-4">
      {/* Header + Filters */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-400" />
              Open Gym Match History &amp; Analytics ({filteredMatches.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Full recorded match log across all Open Gym sessions with win rates, rating accuracy,
              and balance insights.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {(sessionFilter !== 'all' || modeFilter !== 'all' || query) && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={loadMatches}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Search + Session Dropdown + Sub-View Switcher */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by player name, phone, team, or session..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-slate-500 shrink-0" />
            <select
              value={sessionFilter}
              onChange={(e) => setSessionFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value="all">All Sessions ({sessionsWithMatches.length})</option>
              {sessionsWithMatches.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatSessionDate(s.session_date)} · {s.title}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <Scale className="w-4 h-4 text-slate-500 shrink-0" />
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value="all">All Team Modes ({modeCounts.total})</option>
              <option value="manual">Manual Teams ({modeCounts.manual})</option>
              <option value="autobalanced">Autobalanced ({modeCounts.autobalanced})</option>
            </select>
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
            {SUB_VIEWS.map((v) => {
              const Icon = v.icon;
              const active = subView === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSubView(v.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{v.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Matches Recorded
          </div>
          <div className="mt-1 text-2xl font-bold text-white tabular-nums">{summary.count}</div>
          <div className="text-xs text-slate-500 mt-0.5">
            Across {summary.sessionCount} {summary.sessionCount === 1 ? 'session' : 'sessions'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Avg Point Margin
          </div>
          <div className="mt-1 text-2xl font-bold text-cyan-300 tabular-nums">
            {summary.avgMargin}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            {summary.closeGames} close games (≤ 3 pts · {summary.closePct}%)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Favorite Win Rate
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-300 tabular-nums">
            {summary.ratedDecided > 0 ? `${summary.favWinPct}%` : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            Avg spread {summary.avgSpread} pts · {summary.upsetCount} upsets
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Avg Total Points
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-300 tabular-nums">
            {summary.avgTotalPoints}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            {summary.deuceGames} deuce / overtime {summary.deuceGames === 1 ? 'game' : 'games'}
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {loading && matches.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-12 text-center text-sm text-slate-400 flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin" />
          Loading match history...
        </div>
      ) : filteredMatches.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-12 text-center text-sm text-slate-500">
          No recorded matches match the current filters.
        </div>
      ) : subView === 'matches' ? (
        /* MATCH LOG VIEW */
        <div className="space-y-4">
          {groupedBySession.map((grp) => (
            <div
              key={grp.sessionId}
              className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-cyan-400" />
                  <span className="text-sm font-semibold text-white">
                    {grp.session
                      ? `${formatSessionDate(grp.session.session_date)} · ${grp.session.title}`
                      : 'Open Gym Session'}
                  </span>
                </div>
                <span className="text-xs text-slate-400">
                  {grp.matches.length} {grp.matches.length === 1 ? 'match' : 'matches'}
                </span>
              </div>

              <div className="divide-y divide-slate-800/80">
                {grp.matches.map((m) => {
                  const isExpanded = expandedIds.has(m.id);
                  return (
                    <div key={m.id} className="px-4 py-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
                          <div className="flex items-center gap-2 text-sm font-bold">
                            <span
                              className={
                                m.winnerSide === 'a' ? 'text-emerald-300' : 'text-slate-300'
                              }
                            >
                              Team {m.team_a}
                            </span>
                            <span className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-white tabular-nums">
                              {m.scoreA} – {m.scoreB}
                            </span>
                            <span
                              className={
                                m.winnerSide === 'b' ? 'text-emerald-300' : 'text-slate-300'
                              }
                            >
                              Team {m.team_b}
                            </span>
                          </div>

                          {m.teamAssignmentMode === 'autobalanced' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 border border-cyan-500/35 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-200">
                              <Sparkles className="w-3 h-3" />
                              Autobalanced
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-slate-800 border border-slate-700 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              Manual
                            </span>
                          )}

                          {m.isUpset && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                              <Flame className="w-3 h-3" />
                              Upset
                            </span>
                          )}

                          <span className="text-xs text-slate-400">
                            Avg {m.avgA.toFixed(0)} vs {m.avgB.toFixed(0)} (Δ{' '}
                            <span className={m.deltaA >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                              {m.deltaA >= 0 ? '+' : ''}
                              {m.deltaA}
                            </span>{' '}
                            /{' '}
                            <span className={m.deltaB >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                              {m.deltaB >= 0 ? '+' : ''}
                              {m.deltaB}
                            </span>
                            )
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-slate-500 whitespace-nowrap">
                            {formatDateTime(m.played_at)}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleExpand(m.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white hover:border-slate-700 transition"
                          >
                            Rosters
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === m.id}
                            onClick={() => handleDeleteMatch(m)}
                            title="Undo match & revert ratings"
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 disabled:opacity-40 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          {[
                            {
                              label: `Team ${m.team_a}`,
                              phones: m.phonesA,
                              avg: m.avgA,
                              delta: m.deltaA,
                              won: m.winnerSide === 'a',
                            },
                            {
                              label: `Team ${m.team_b}`,
                              phones: m.phonesB,
                              avg: m.avgB,
                              delta: m.deltaB,
                              won: m.winnerSide === 'b',
                            },
                          ].map((side) => (
                            <div
                              key={side.label}
                              className={`rounded-xl border p-3 space-y-2 ${
                                side.won
                                  ? 'border-emerald-500/35 bg-emerald-950/15'
                                  : 'border-slate-800 bg-slate-950/70'
                              }`}
                            >
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-bold text-white">
                                  {side.label} ({side.phones.length})
                                </span>
                                <span className="text-slate-400">
                                  Avg {side.avg.toFixed(1)} ·{' '}
                                  <span
                                    className={
                                      side.delta >= 0
                                        ? 'text-emerald-400 font-semibold'
                                        : 'text-rose-400 font-semibold'
                                    }
                                  >
                                    {side.delta >= 0 ? '+' : ''}
                                    {side.delta}
                                  </span>
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {side.phones.map((ph) => {
                                  const name = playersByPhone[ph]?.name || formatPhone(ph);
                                  const removing = busyId === `${m.id}:${ph}`;
                                  return (
                                    <span
                                      key={ph}
                                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2 py-0.5 text-xs text-slate-200"
                                    >
                                      <span>{name}</span>
                                      {side.phones.length > 1 && (
                                        <button
                                          type="button"
                                          disabled={removing}
                                          onClick={() => handleRemovePlayerFromMatch(m, ph, name)}
                                          title={`Remove ${name} from this match`}
                                          className="text-slate-500 hover:text-rose-300 transition"
                                        >
                                          <UserMinus className="w-3 h-3" />
                                        </button>
                                      )}
                                    </span>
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
            </div>
          ))}
        </div>
      ) : subView === 'players' ? (
        /* PLAYER ANALYTICS TABLE */
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left">
              <thead className="bg-slate-950/80 border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  {[
                    { key: 'name', label: 'Player', align: 'left' },
                    { key: 'matches', label: 'Matches', align: 'right' },
                    { key: 'winRate', label: 'W–L (Win %)', align: 'right' },
                    { key: 'avgDiff', label: 'Avg Pt Diff', align: 'right' },
                    { key: 'netDelta', label: 'Net Rating Δ', align: 'right' },
                    { key: 'currentRating', label: 'Current Rating', align: 'right' },
                  ].map((col) => (
                    <th
                      key={col.key}
                      className={`px-4 py-3 font-semibold ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={`inline-flex items-center gap-1 hover:text-white transition ${
                          playerSort.key === col.key ? 'text-cyan-300' : ''
                        }`}
                      >
                        {col.label}
                        <ArrowUpDown className="w-3 h-3 opacity-70" />
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {playerStats.map((st) => (
                  <tr
                    key={st.phone}
                    onClick={() => {
                      setQuery(st.name);
                      setSubView('matches');
                    }}
                    title="Click to filter Match Log for this player"
                    className="hover:bg-slate-800/40 cursor-pointer transition"
                  >
                    <td className="px-4 py-2.5 font-semibold text-white">{st.name}</td>
                    <td className="px-4 py-2.5 text-right text-slate-300 tabular-nums">
                      {st.matches}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      <span className="text-slate-200 font-medium">
                        {st.wins}–{st.losses}
                        {st.ties > 0 ? `–${st.ties}` : ''}
                      </span>{' '}
                      <span
                        className={`text-xs font-semibold ${
                          st.winRate >= 55
                            ? 'text-emerald-400'
                            : st.winRate <= 45
                              ? 'text-rose-400'
                              : 'text-slate-400'
                        }`}
                      >
                        ({Math.round(st.winRate)}%)
                      </span>
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-semibold tabular-nums ${
                        st.avgDiff > 0
                          ? 'text-emerald-400'
                          : st.avgDiff < 0
                            ? 'text-rose-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {st.avgDiff > 0 ? '+' : ''}
                      {st.avgDiff.toFixed(1)}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-semibold tabular-nums ${
                        st.netDelta > 0
                          ? 'text-emerald-400'
                          : st.netDelta < 0
                            ? 'text-rose-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {st.netDelta > 0 ? '+' : ''}
                      {st.netDelta.toFixed(1)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-cyan-300 tabular-nums">
                      {st.currentRating.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 border-t border-slate-800 bg-slate-950/50 text-[11px] text-slate-500">
            Click any player row to view their individual matches in the Match Log.
          </div>
        </div>
      ) : (
        /* BALANCE & INSIGHTS VIEW */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Manual vs Autobalanced Comparison */}
          <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              Manual vs. Autobalanced Teams
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {insights.modeComparison.map((row) => (
                <div
                  key={row.key}
                  className={`rounded-xl border p-4 space-y-2 ${
                    row.key === 'autobalanced'
                      ? 'border-cyan-500/30 bg-cyan-950/15'
                      : 'border-slate-800 bg-slate-950/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      {row.key === 'autobalanced' && (
                        <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                      )}
                      {row.label}
                    </span>
                    <span className="text-xs font-bold text-white tabular-nums">
                      {row.matches} {row.matches === 1 ? 'match' : 'matches'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Avg Margin
                      </div>
                      <div className="font-semibold text-cyan-300 tabular-nums">
                        {row.avgMargin}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Close (≤3)
                      </div>
                      <div className="font-semibold text-white tabular-nums">{row.closePct}</div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Avg Spread
                      </div>
                      <div className="font-semibold text-slate-200 tabular-nums">
                        {row.avgSpread}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Fav Win %
                      </div>
                      <div className="font-semibold text-emerald-300 tabular-nums">
                        {row.favWinPct}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Rating Spread Buckets */}
          <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Scale className="w-4 h-4 text-cyan-400" />
              Autobalance &amp; Rating Spread Performance
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {insights.buckets.map((bk) => {
                const avgM = bk.matches > 0 ? (bk.sumMargin / bk.matches).toFixed(1) : '—';
                const favPct =
                  bk.decided > 0 ? `${Math.round((bk.favWins / bk.decided) * 100)}%` : '—';
                return (
                  <div
                    key={bk.label}
                    className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-1.5"
                  >
                    <div className="text-xs font-semibold text-slate-200">{bk.label}</div>
                    <div className="text-2xl font-bold text-white tabular-nums">
                      {bk.matches}{' '}
                      <span className="text-xs font-normal text-slate-400">
                        {bk.matches === 1 ? 'match' : 'matches'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400">
                      Avg margin: <strong className="text-cyan-300">{avgM}</strong> · Favorite win:{' '}
                      <strong className="text-emerald-300">{favPct}</strong>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Closest Games */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Trophy className="w-4 h-4 text-emerald-400" />
              Closest Matches
            </h3>
            <div className="divide-y divide-slate-800/70">
              {insights.closestGames.map((m) => (
                <div key={m.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-white">
                      Team {m.team_a} {m.scoreA}–{m.scoreB} Team {m.team_b}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {m.session ? formatSessionDate(m.session.session_date) : formatDateTime(m.played_at)}{' '}
                      · Spread {m.ratingSpread.toFixed(1)} pts
                    </div>
                  </div>
                  <span className="rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 shrink-0">
                    Margin {m.margin}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Biggest Upsets */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-400" />
              Biggest Upsets
            </h3>
            {insights.biggestUpsets.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                No rating upsets recorded in this filter.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {insights.biggestUpsets.map((m) => (
                  <div key={m.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-white">
                        Team {m.team_a} {m.scoreA}–{m.scoreB} Team {m.team_b}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {m.session ? formatSessionDate(m.session.session_date) : formatDateTime(m.played_at)}{' '}
                        · Avg {m.avgA.toFixed(0)} vs {m.avgB.toFixed(0)}
                      </div>
                    </div>
                    <span className="rounded-full bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 text-[11px] font-semibold text-amber-300 shrink-0">
                      -{m.ratingSpread.toFixed(1)} underdog
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
