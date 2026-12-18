import React, { useState, useMemo } from 'react';
import {
  Calendar,
  RefreshCw,
  Search,
  Users,
  BarChart3,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ArrowUpDown,
  MapPin,
  Clock,
  Star,
  Award,
  UserCheck,
  ExternalLink,
} from 'lucide-react';
import {
  formatPhone,
  formatSessionDate,
  hasSessionHappened,
  isClinicAttendanceStatus,
} from '../../lib/clinicAlgorithms';
import AdminPlayerProfileModal from '../AdminPlayerProfileModal';

const SUB_VIEWS = [
  { id: 'sessions', label: 'Session Log', icon: Calendar },
  { id: 'players', label: 'Attendance Analytics', icon: Users },
  { id: 'insights', label: 'Host & Level Insights', icon: BarChart3 },
];

function levelBadgeClass(level) {
  if (level === 'Intermediate') {
    return 'bg-cyan-500/15 border-cyan-500/35 text-cyan-200';
  }
  if (level === 'All Levels') {
    return 'bg-violet-500/15 border-violet-500/35 text-violet-200';
  }
  return 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200';
}

export default function ClinicAdminHistoryTab({
  sessions = [],
  players = [],
  allSignups = [],
  onOpenSession,
  onRefresh,
  refreshing = false,
}) {
  const [subView, setSubView] = useState('sessions'); // 'sessions' | 'players' | 'insights'
  const [levelFilter, setLevelFilter] = useState('all');
  const [timeFilter, setTimeFilter] = useState('all'); // 'all' | 'past' | 'upcoming'
  const [query, setQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [playerSort, setPlayerSort] = useState({ key: 'attended', dir: 'desc' });
  const [inspectingPlayer, setInspectingPlayer] = useState(null);

  const playersByPhone = useMemo(
    () => Object.fromEntries((players || []).map((p) => [p.phone, p])),
    [players]
  );

  const openPlayerProfile = (phone) => {
    const found = phone ? playersByPhone[phone] : null;
    if (found) setInspectingPlayer(found);
  };

  const enrichedSessions = useMemo(() => {
    const signupsBySession = {};
    for (const s of allSignups || []) {
      if (!signupsBySession[s.session_id]) signupsBySession[s.session_id] = [];
      signupsBySession[s.session_id].push(s);
    }

    return (sessions || []).map((sess) => {
      const raw = signupsBySession[sess.id] || [];
      const happened = hasSessionHappened(sess.session_date, sess.event_time);
      const hostPhone = sess.host_phone || null;
      const hostName = hostPhone
        ? playersByPhone[hostPhone]?.name || sess.host_name || formatPhone(hostPhone)
        : null;

      const attended = [];
      const waitlisted = [];
      const pending = [];
      const withdrawn = [];
      const seenActivePhones = new Set();

      for (const row of raw) {
        const pl = playersByPhone[row.player_phone] || null;
        const item = {
          ...row,
          name: pl?.name || formatPhone(row.player_phone),
          skill_level: pl?.skill_level || 'Beginner',
          isHost: Boolean(hostPhone && hostPhone === row.player_phone),
        };
        if (row.withdrawn_at || row.status === 'withdrawn') {
          withdrawn.push(item);
        } else if (isClinicAttendanceStatus(row.status) || item.isHost) {
          seenActivePhones.add(row.player_phone);
          attended.push(item);
        } else if (row.status === 'waitlisted') {
          seenActivePhones.add(row.player_phone);
          waitlisted.push(item);
        } else {
          seenActivePhones.add(row.player_phone);
          pending.push(item);
        }
      }

      // Include host in attended roster if host isn't already listed in signups
      if (hostPhone && !seenActivePhones.has(hostPhone)) {
        const pl = playersByPhone[hostPhone] || null;
        attended.unshift({
          id: `host-${sess.id}`,
          session_id: sess.id,
          player_phone: hostPhone,
          name: pl?.name || hostName || formatPhone(hostPhone),
          skill_level: pl?.skill_level || 'Intermediate',
          status: 'host',
          is_guaranteed: false,
          isHost: true,
        });
      }

      attended.sort((a, b) => Number(b.isHost) - Number(a.isHost) || a.name.localeCompare(b.name));
      waitlisted.sort(
        (a, b) =>
          (a.waitlist_order ?? 9999) - (b.waitlist_order ?? 9999) ||
          a.name.localeCompare(b.name)
      );
      pending.sort((a, b) => a.name.localeCompare(b.name));
      withdrawn.sort((a, b) => a.name.localeCompare(b.name));

      const totalDemand = attended.length + waitlisted.length + pending.length;

      return {
        ...sess,
        level: sess.level || 'Beginner',
        happened,
        hostPhone,
        hostName,
        attended,
        waitlisted,
        pending,
        withdrawn,
        totalDemand,
      };
    });
  }, [sessions, allSignups, playersByPhone]);

  const distinctLevels = useMemo(() => {
    const set = new Set(enrichedSessions.map((s) => s.level));
    return ['Beginner', 'Intermediate', 'All Levels'].filter((l) => set.has(l));
  }, [enrichedSessions]);

  const filteredSessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedSessions.filter((s) => {
      if (levelFilter !== 'all' && s.level !== levelFilter) return false;
      if (timeFilter === 'past' && !s.happened) return false;
      if (timeFilter === 'upcoming' && s.happened) return false;
      if (!q) return true;
      const haystack = [
        s.title || '',
        s.session_date || '',
        s.level || '',
        s.location || '',
        s.hostName || '',
        ...s.attended.map((p) => `${p.name} ${p.player_phone}`),
        ...s.waitlisted.map((p) => `${p.name} ${p.player_phone}`),
        ...s.pending.map((p) => `${p.name} ${p.player_phone}`),
        ...s.withdrawn.map((p) => `${p.name} ${p.player_phone}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [enrichedSessions, levelFilter, timeFilter, query]);

  // Summary KPIs
  const summary = useMemo(() => {
    const count = filteredSessions.length;
    if (count === 0) {
      return {
        count: 0,
        pastCount: 0,
        upcomingCount: 0,
        totalAttended: 0,
        avgAttended: 0,
        uniqueAttendees: 0,
        repeatPct: 0,
        avgDemand: 0,
        totalWaitlisted: 0,
        totalWithdrawn: 0,
      };
    }

    let pastCount = 0;
    let totalAttended = 0;
    let totalDemand = 0;
    let totalWaitlisted = 0;
    let totalWithdrawn = 0;
    const attendeeCounts = new Map();

    for (const s of filteredSessions) {
      if (s.happened) pastCount += 1;
      totalAttended += s.attended.length;
      totalDemand += s.totalDemand;
      totalWaitlisted += s.waitlisted.length;
      totalWithdrawn += s.withdrawn.length;
      for (const p of s.attended) {
        attendeeCounts.set(p.player_phone, (attendeeCounts.get(p.player_phone) || 0) + 1);
      }
    }

    const uniqueAttendees = attendeeCounts.size;
    let repeatPlayers = 0;
    for (const cnt of attendeeCounts.values()) {
      if (cnt >= 2) repeatPlayers += 1;
    }

    return {
      count,
      pastCount,
      upcomingCount: count - pastCount,
      totalAttended,
      avgAttended: Math.round((totalAttended / count) * 10) / 10,
      uniqueAttendees,
      repeatPct: uniqueAttendees > 0 ? Math.round((repeatPlayers / uniqueAttendees) * 100) : 0,
      avgDemand: Math.round((totalDemand / count) * 10) / 10,
      totalWaitlisted,
      totalWithdrawn,
    };
  }, [filteredSessions]);

  // Player-level attendance analytics across filteredSessions
  const playerStats = useMemo(() => {
    const map = new Map();
    const ensure = (phone, fallbackName, fallbackLevel) => {
      if (!map.has(phone)) {
        const pl = playersByPhone[phone];
        map.set(phone, {
          phone,
          name: pl?.name || fallbackName || formatPhone(phone),
          skill_level: pl?.skill_level || fallbackLevel || 'Beginner',
          attended: 0,
          waitlisted: 0,
          withdrawn: 0,
          hosted: 0,
          lastDate: '',
        });
      }
      return map.get(phone);
    };

    for (const s of filteredSessions) {
      for (const p of s.attended) {
        const st = ensure(p.player_phone, p.name, p.skill_level);
        st.attended += 1;
        if (p.isHost) st.hosted += 1;
        if (s.session_date && s.session_date > st.lastDate) st.lastDate = s.session_date;
      }
      for (const p of s.waitlisted) {
        const st = ensure(p.player_phone, p.name, p.skill_level);
        st.waitlisted += 1;
        if (s.session_date && s.session_date > st.lastDate) st.lastDate = s.session_date;
      }
      for (const p of s.withdrawn) {
        const st = ensure(p.player_phone, p.name, p.skill_level);
        st.withdrawn += 1;
      }
    }

    const q = query.trim().toLowerCase();
    const rows = Array.from(map.values())
      .map((st) => {
        const total = st.attended + st.waitlisted;
        return {
          ...st,
          selectRate: total > 0 ? (st.attended / total) * 100 : 0,
        };
      })
      .filter((st) => {
        if (!q) return true;
        return (
          st.name.toLowerCase().includes(q) ||
          st.phone.includes(q) ||
          st.skill_level.toLowerCase().includes(q)
        );
      });

    const { key, dir } = playerSort;
    const mult = dir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      if (key === 'name' || key === 'lastDate') {
        return String(a[key] || '').localeCompare(String(b[key] || '')) * mult;
      }
      const diff = (Number(a[key]) - Number(b[key])) * mult;
      if (diff !== 0) return diff;
      return b.attended - a.attended || a.name.localeCompare(b.name);
    });
    return rows;
  }, [filteredSessions, playersByPhone, query, playerSort]);

  // Host & Level Insights
  const insights = useMemo(() => {
    const levelMap = new Map();
    const hostMap = new Map();

    for (const s of filteredSessions) {
      if (!levelMap.has(s.level)) {
        levelMap.set(s.level, {
          level: s.level,
          sessions: 0,
          sumAttended: 0,
          sumDemand: 0,
          sumWaitlist: 0,
        });
      }
      const lv = levelMap.get(s.level);
      lv.sessions += 1;
      lv.sumAttended += s.attended.length;
      lv.sumDemand += s.totalDemand;
      lv.sumWaitlist += s.waitlisted.length;

      if (s.hostPhone) {
        if (!hostMap.has(s.hostPhone)) {
          hostMap.set(s.hostPhone, {
            phone: s.hostPhone,
            name: s.hostName || formatPhone(s.hostPhone),
            hostedCount: 0,
            lastDate: '',
          });
        }
        const h = hostMap.get(s.hostPhone);
        h.hostedCount += 1;
        if (s.session_date && s.session_date > h.lastDate) h.lastDate = s.session_date;
      }
    }

    const byLevel = ['Beginner', 'Intermediate', 'All Levels']
      .filter((l) => levelMap.has(l))
      .map((l) => levelMap.get(l));

    const topHosts = Array.from(hostMap.values()).sort(
      (a, b) => b.hostedCount - a.hostedCount || a.name.localeCompare(b.name)
    );

    const topAttendees = [...playerStats]
      .filter((p) => p.attended > 0)
      .sort((a, b) => b.attended - a.attended || a.name.localeCompare(b.name))
      .slice(0, 10);

    return { byLevel, topHosts, topAttendees };
  }, [filteredSessions, playerStats]);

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

  const resetFilters = () => {
    setLevelFilter('all');
    setTimeFilter('all');
    setQuery('');
  };

  return (
    <div className="space-y-4">
      {/* Header + Filters */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Calendar className="w-5 h-5 text-cyan-400" />
              Clinic History &amp; Attendance ({filteredSessions.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Full archive of clinic sessions, rosters, waitlists, hosts, and player attendance
              analytics.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {(levelFilter !== 'all' || timeFilter !== 'all' || query) && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            )}
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            )}
          </div>
        </div>

        {/* Search + Level + Time + Sub-View Switcher */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by clinic title, host, location, or player name..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white focus:border-cyan-500 focus:outline-none"
          >
            <option value="all">All Levels</option>
            {distinctLevels.map((lv) => (
              <option key={lv} value={lv}>
                {lv}
              </option>
            ))}
          </select>

          <select
            value={timeFilter}
            onChange={(e) => setTimeFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white focus:border-cyan-500 focus:outline-none"
          >
            <option value="all">All Dates</option>
            <option value="past">Past Clinics</option>
            <option value="upcoming">Upcoming</option>
          </select>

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
            Clinic Sessions
          </div>
          <div className="mt-1 text-2xl font-bold text-white tabular-nums">{summary.count}</div>
          <div className="text-xs text-slate-500 mt-0.5">
            {summary.pastCount} past · {summary.upcomingCount} upcoming
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Total Attendance
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-300 tabular-nums">
            {summary.totalAttended}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            Avg {summary.avgAttended} players / clinic
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Unique Players
          </div>
          <div className="mt-1 text-2xl font-bold text-cyan-300 tabular-nums">
            {summary.uniqueAttendees}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            {summary.repeatPct}% attended 2+ clinics
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Avg Sign-Up Demand
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-300 tabular-nums">
            {summary.avgDemand}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            {summary.totalWaitlisted} waitlisted · {summary.totalWithdrawn} dropped
          </div>
        </div>
      </div>

      {/* Main Content */}
      {filteredSessions.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-12 text-center text-sm text-slate-500">
          No clinic sessions match the current filters.
        </div>
      ) : subView === 'sessions' ? (
        /* SESSION LOG VIEW */
        <div className="space-y-3">
          {filteredSessions.map((s) => {
            const isExpanded = expandedIds.has(s.id);
            return (
              <div
                key={s.id}
                className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden"
              >
                <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">
                        {formatSessionDate(s.session_date)} · {s.title}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${levelBadgeClass(
                          s.level
                        )}`}
                      >
                        {s.level}
                      </span>
                      {!s.happened && (
                        <span className="rounded-full bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                          Upcoming
                        </span>
                      )}
                      {s.is_active && (
                        <span className="rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          Active
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                      {s.event_time && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-500" />
                          {s.event_time}
                        </span>
                      )}
                      {s.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-slate-500" />
                          {s.location}
                        </span>
                      )}
                      {s.hostName && (
                        <span className="inline-flex items-center gap-1 text-cyan-300/90">
                          <Award className="w-3 h-3" />
                          Host: {s.hostName}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 font-semibold text-emerald-300 tabular-nums">
                        {s.attended.length} {s.happened ? 'attended' : 'selected'}
                      </span>
                      {s.waitlisted.length > 0 && (
                        <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 font-semibold text-amber-200 tabular-nums">
                          {s.waitlisted.length} waitlisted
                        </span>
                      )}
                      {s.pending.length > 0 && (
                        <span className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-medium text-slate-300 tabular-nums">
                          {s.pending.length} pending
                        </span>
                      )}
                      {s.withdrawn.length > 0 && (
                        <span className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-2 py-1 font-medium text-rose-300 tabular-nums">
                          {s.withdrawn.length} dropped
                        </span>
                      )}
                    </div>

                    {onOpenSession && (
                      <button
                        type="button"
                        onClick={() => onOpenSession(s.id)}
                        title="Open this clinic in Clinic Weeks & Lottery"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-cyan-200 hover:border-cyan-500/40 transition"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Open
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleExpand(s.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:text-white hover:border-slate-600 transition"
                    >
                      Roster
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-800/80 bg-slate-950/60 px-4 py-3.5 space-y-3">
                    {/* Attended / Selected */}
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                        {s.happened ? 'Attended' : 'Selected / Confirmed'} ({s.attended.length})
                      </div>
                      {s.attended.length === 0 ? (
                        <p className="text-xs text-slate-500">None recorded.</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {s.attended.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => openPlayerProfile(p.player_phone)}
                              title="View player profile"
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs transition hover:border-cyan-500/50 ${
                                p.isHost
                                  ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200 font-semibold'
                                  : 'border-slate-700/80 bg-slate-900 text-slate-200'
                              }`}
                            >
                              {p.isHost && <Award className="w-3 h-3 text-cyan-300" />}
                              {p.is_guaranteed && !p.isHost && (
                                <Star className="w-3 h-3 text-amber-400" />
                              )}
                              <span>{p.name}</span>
                              {p.isHost && (
                                <span className="text-[10px] uppercase text-cyan-300">Host</span>
                              )}
                              {!p.isHost && p.status === 'helper' && (
                                <span className="text-[10px] uppercase text-sky-300">Helper</span>
                              )}
                              {!p.isHost && p.status === 'spectator' && (
                                <span className="text-[10px] uppercase text-slate-400">
                                  Spectator
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Waitlisted */}
                    {s.waitlisted.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                          Waitlisted ({s.waitlisted.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {s.waitlisted.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => openPlayerProfile(p.player_phone)}
                              title="View player profile"
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/25 bg-amber-500/5 px-2 py-0.5 text-xs text-amber-200/90 hover:border-amber-400/50 transition"
                            >
                              {p.waitlist_order != null && (
                                <span className="text-[10px] text-amber-400">
                                  #{p.waitlist_order}
                                </span>
                              )}
                              <span>{p.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Pending */}
                    {s.pending.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          Pending ({s.pending.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {s.pending.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => openPlayerProfile(p.player_phone)}
                              title="View player profile"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-slate-300 hover:border-slate-500 transition"
                            >
                              <span>{p.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Dropped / Withdrawn */}
                    {s.withdrawn.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                          Dropped / Withdrawn ({s.withdrawn.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {s.withdrawn.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => openPlayerProfile(p.player_phone)}
                              title="View player profile"
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/25 bg-rose-500/5 px-2 py-0.5 text-xs text-rose-200/80 hover:border-rose-400/50 transition"
                            >
                              <span>{p.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : subView === 'players' ? (
        /* ATTENDANCE ANALYTICS TABLE */
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left">
              <thead className="bg-slate-950/80 border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  {[
                    { key: 'name', label: 'Player', align: 'left' },
                    { key: 'attended', label: 'Attended', align: 'right' },
                    { key: 'waitlisted', label: 'Waitlisted', align: 'right' },
                    { key: 'withdrawn', label: 'Dropped', align: 'right' },
                    { key: 'hosted', label: 'Hosted', align: 'right' },
                    { key: 'selectRate', label: 'Selection %', align: 'right' },
                    { key: 'lastDate', label: 'Most Recent', align: 'right' },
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
                      setSubView('sessions');
                    }}
                    title="Click to filter Session Log for this player"
                    className="hover:bg-slate-800/40 cursor-pointer transition"
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openPlayerProfile(st.phone);
                          }}
                          title="View player profile"
                          className="font-semibold text-white hover:text-cyan-300 hover:underline decoration-cyan-400/70 underline-offset-2 transition text-left"
                        >
                          {st.name}
                        </button>
                        <span
                          className={`rounded-full border px-1.5 py-0.2 text-[10px] font-semibold ${levelBadgeClass(
                            st.skill_level
                          )}`}
                        >
                          {st.skill_level === 'Intermediate' ? 'Int' : 'Beg'}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-emerald-300 tabular-nums">
                      {st.attended}
                    </td>
                    <td className="px-4 py-2.5 text-right text-amber-200/90 tabular-nums">
                      {st.waitlisted}
                    </td>
                    <td className="px-4 py-2.5 text-right text-rose-300/80 tabular-nums">
                      {st.withdrawn}
                    </td>
                    <td className="px-4 py-2.5 text-right text-cyan-300 tabular-nums">
                      {st.hosted || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-300 tabular-nums">
                      {st.attended + st.waitlisted > 0 ? `${Math.round(st.selectRate)}%` : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-400 tabular-nums whitespace-nowrap">
                      {st.lastDate ? formatSessionDate(st.lastDate) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 border-t border-slate-800 bg-slate-950/50 text-[11px] text-slate-500">
            Click any player row to view their clinic sessions in the Session Log.
          </div>
        </div>
      ) : (
        /* HOST & LEVEL INSIGHTS VIEW */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Breakdown by Level */}
          <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-cyan-400" />
              Breakdown by Clinic Level
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {insights.byLevel.map((lv) => (
                <div
                  key={lv.level}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-1.5"
                >
                  <span
                    className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${levelBadgeClass(
                      lv.level
                    )}`}
                  >
                    {lv.level}
                  </span>
                  <div className="text-2xl font-bold text-white tabular-nums">
                    {lv.sessions}{' '}
                    <span className="text-xs font-normal text-slate-400">
                      {lv.sessions === 1 ? 'clinic' : 'clinics'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400">
                    Avg attended:{' '}
                    <strong className="text-emerald-300">
                      {(lv.sumAttended / lv.sessions).toFixed(1)}
                    </strong>{' '}
                    · Avg waitlist:{' '}
                    <strong className="text-amber-300">
                      {(lv.sumWaitlist / lv.sessions).toFixed(1)}
                    </strong>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Top Hosts */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-cyan-400" />
              Clinic Hosts ({insights.topHosts.length})
            </h3>
            {insights.topHosts.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                No hosts assigned in the filtered clinics.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {insights.topHosts.map((h) => (
                  <div key={h.phone} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <button
                        type="button"
                        onClick={() => openPlayerProfile(h.phone)}
                        title="View player profile"
                        className="font-semibold text-white hover:text-cyan-300 hover:underline decoration-cyan-400/70 underline-offset-2 transition text-left"
                      >
                        {h.name}
                      </button>
                      {h.lastDate && (
                        <div className="text-[11px] text-slate-400">
                          Last hosted {formatSessionDate(h.lastDate)}
                        </div>
                      )}
                    </div>
                    <span className="rounded-full bg-cyan-500/15 border border-cyan-500/35 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-200 shrink-0 tabular-nums">
                      {h.hostedCount} {h.hostedCount === 1 ? 'clinic' : 'clinics'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Most Active Attendees */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-emerald-400" />
              Most Active Attendees
            </h3>
            {insights.topAttendees.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No attendance recorded.</p>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {insights.topAttendees.map((p, idx) => (
                  <div key={p.phone} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11px] font-bold text-slate-500 w-4 text-right tabular-nums">
                        {idx + 1}.
                      </span>
                      <button
                        type="button"
                        onClick={() => openPlayerProfile(p.phone)}
                        title="View player profile"
                        className="font-semibold text-white truncate hover:text-cyan-300 hover:underline decoration-cyan-400/70 underline-offset-2 transition text-left"
                      >
                        {p.name}
                      </button>
                    </div>
                    <span className="rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 shrink-0 tabular-nums">
                      {p.attended} {p.attended === 1 ? 'clinic' : 'clinics'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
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
