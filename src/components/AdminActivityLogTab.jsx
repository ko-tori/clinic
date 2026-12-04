import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Activity,
  RefreshCw,
  Search,
  UserPlus,
  CheckCircle2,
  UserMinus,
  AlertTriangle,
  ShieldAlert,
  Compass,
  Pencil,
  Copy,
  RotateCcw,
  ArrowUpCircle,
  Calendar,
} from 'lucide-react';
import { formatDateTime, formatPhone } from '../lib/clinicAlgorithms';

const EVENT_CONFIG = {
  new_user: {
    label: 'New Users',
    defaultOn: true,
    icon: UserPlus,
    cls: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
  },
  signup: {
    label: 'Sign-Ups',
    defaultOn: true,
    icon: CheckCircle2,
    cls: 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300',
  },
  withdrawal: {
    label: 'Withdrawals',
    defaultOn: true,
    icon: UserMinus,
    cls: 'bg-amber-500/15 border-amber-500/35 text-amber-300',
  },
  promotion: {
    label: 'Promotions',
    defaultOn: true,
    icon: ArrowUpCircle,
    cls: 'bg-violet-500/15 border-violet-500/35 text-violet-300',
  },
  warning: {
    label: 'Warnings',
    defaultOn: true,
    icon: AlertTriangle,
    cls: 'bg-orange-500/15 border-orange-500/35 text-orange-300',
  },
  blacklist: {
    label: 'Blacklists',
    defaultOn: true,
    icon: ShieldAlert,
    cls: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
  },
  position_change: {
    label: 'Position Changes',
    defaultOn: true,
    icon: Compass,
    cls: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
  },
  name_change: {
    label: 'Name Changes',
    defaultOn: false,
    icon: Pencil,
    cls: 'bg-slate-800 border-slate-700 text-slate-300',
  },
  duplicate_submission: {
    label: 'Duplicates',
    defaultOn: false,
    icon: Copy,
    cls: 'bg-slate-800 border-slate-700 text-slate-300',
  },
};

const SCOPE_EVENT_TYPES = {
  clinic: [
    'new_user',
    'signup',
    'withdrawal',
    'promotion',
    'position_change',
    'name_change',
    'duplicate_submission',
  ],
  opengym: [
    'new_user',
    'signup',
    'withdrawal',
    'warning',
    'blacklist',
    'position_change',
    'name_change',
  ],
};

const DAY_OPTIONS = [
  { value: 1, label: '1 day' },
  { value: 3, label: '3 days' },
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
];

const POSITION_CHANGE_CONDENSE_WINDOW_MS = 60 * 1000;

function condensePositionChanges(rows) {
  const lastSeenByPlayer = new Map();
  const result = [];

  for (const row of rows) {
    if (row.event_type !== 'position_change') {
      result.push(row);
      continue;
    }

    const key = row.player_phone || row.player_name || row.id;
    const ts = new Date(row.created_at).getTime();
    const prevTs = lastSeenByPlayer.get(key);

    if (
      prevTs !== undefined &&
      !Number.isNaN(ts) &&
      !Number.isNaN(prevTs) &&
      Math.abs(prevTs - ts) <= POSITION_CHANGE_CONDENSE_WINDOW_MS
    ) {
      lastSeenByPlayer.set(key, ts);
      continue;
    }

    lastSeenByPlayer.set(key, ts);
    result.push(row);
  }

  return result;
}

function getDefaultEnabledTypes(pageScope) {
  const allowed = SCOPE_EVENT_TYPES[pageScope] || SCOPE_EVENT_TYPES.clinic;
  return new Set(allowed.filter((t) => EVENT_CONFIG[t]?.defaultOn));
}

export default function AdminActivityLogTab({ store, pageScope = 'clinic', onToast }) {
  const allowedTypes = SCOPE_EVENT_TYPES[pageScope] || SCOPE_EVENT_TYPES.clinic;

  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [days, setDays] = useState(7);
  const [enabledTypes, setEnabledTypes] = useState(() =>
    getDefaultEnabledTypes(pageScope)
  );

  useEffect(() => {
    setEnabledTypes(getDefaultEnabledTypes(pageScope));
  }, [pageScope]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await store.listActivityLogs({ scope: pageScope, days });
      setLogs(rows || []);
    } catch (err) {
      onToast(err.message || 'Failed to load activity log.', 'error');
    } finally {
      setLoading(false);
    }
  }, [store, pageScope, days, onToast]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const toggleType = (type) => {
    setEnabledTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  const resetFilters = () => {
    setEnabledTypes(getDefaultEnabledTypes(pageScope));
    setDays(7);
    setQuery('');
  };

  const condensedLogs = useMemo(() => condensePositionChanges(logs), [logs]);

  const typeCounts = useMemo(() => {
    const counts = {};
    for (const key of allowedTypes) counts[key] = 0;
    for (const row of condensedLogs) {
      if (counts[row.event_type] !== undefined) counts[row.event_type] += 1;
    }
    return counts;
  }, [condensedLogs, allowedTypes]);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return condensedLogs.filter((row) => {
      if (!enabledTypes.has(row.event_type)) return false;
      if (!q) return true;
      return (
        (row.player_name || '').toLowerCase().includes(q) ||
        (row.player_phone || '').includes(q) ||
        (row.actor_name || '').toLowerCase().includes(q) ||
        (row.session_title || '').toLowerCase().includes(q) ||
        (row.details || '').toLowerCase().includes(q)
      );
    });
  }, [condensedLogs, enabledTypes, query]);

  const scopeLabel = pageScope === 'opengym' ? 'Open Gym' : 'Clinic';

  return (
    <div className="space-y-4">
      {/* Header + Filters */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Activity className="w-5 h-5 text-cyan-400" />
              {scopeLabel} Activity Log ({filteredLogs.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Showing {scopeLabel} and shared profile activity from the last {days}{' '}
              {days === 1 ? 'day' : 'days'}.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 transition"
              title="Reset to default filters"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Defaults
            </button>
            <button
              type="button"
              onClick={loadLogs}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Search + Timeframe Switcher */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by player, phone, session, or details..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
            <Calendar className="w-3.5 h-3.5 text-slate-500 ml-1.5 mr-0.5" />
            {DAY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDays(opt.value)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  days === opt.value
                    ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Event Type Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {allowedTypes.map((type) => {
            const cfg = EVENT_CONFIG[type];
            if (!cfg) return null;
            const active = enabledTypes.has(type);
            const Icon = cfg.icon;
            return (
              <button
                key={type}
                type="button"
                onClick={() => toggleType(type)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? cfg.cls
                    : 'border-slate-800 bg-slate-950/60 text-slate-500 hover:text-slate-300 hover:border-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {cfg.label}
                <span className="opacity-75 text-[11px]">({typeCounts[type] || 0})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Activity Feed */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 divide-y divide-slate-800/80 overflow-hidden">
        {loading && logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin" />
            Loading activity log...
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No activity in the last {days} {days === 1 ? 'day' : 'days'} matches the selected
            filters.
          </div>
        ) : (
          filteredLogs.map((row) => {
            const cfg = EVENT_CONFIG[row.event_type] || {
              label: row.event_type,
              icon: Activity,
              cls: 'bg-slate-800 border-slate-700 text-slate-300',
            };
            const Icon = cfg.icon;

            return (
              <div
                key={row.id}
                className="px-4 py-3 flex flex-wrap items-start justify-between gap-3 text-xs sm:text-sm"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
                    >
                      <Icon className="w-3 h-3" />
                      {cfg.label}
                    </span>

                    <span className="rounded-full bg-slate-800/90 border border-slate-700/80 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                      {row.scope === 'opengym'
                        ? 'Open Gym'
                        : row.scope === 'clinic'
                          ? 'Clinic'
                          : 'Profile'}
                    </span>

                    {row.player_name && (
                      <span className="font-semibold text-white">{row.player_name}</span>
                    )}
                    {row.player_phone && (
                      <span className="text-xs text-slate-400">
                        {formatPhone(row.player_phone)}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">{row.details}</p>

                  {row.actor_name &&
                    row.actor_phone &&
                    row.actor_phone !== row.player_phone && (
                      <p className="text-[11px] text-slate-500">
                        Submitted by {row.actor_name} ({formatPhone(row.actor_phone)})
                      </p>
                    )}
                </div>

                <span className="text-[11px] text-slate-500 shrink-0 whitespace-nowrap">
                  {formatDateTime(row.created_at)}
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
