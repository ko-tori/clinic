import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  FileText,
  RefreshCw,
  Search,
  Calendar,
  Users,
  Shuffle,
  UserCheck,
  ArrowUpCircle,
  ShieldCheck,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Scale,
  Trophy,
  Radio,
  ClipboardList,
} from 'lucide-react';
import { formatDateTime, formatPhone } from '../lib/clinicAlgorithms';

const CATEGORY_CONFIG = {
  session: {
    label: 'Sessions',
    icon: Calendar,
    cls: 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300',
  },
  signup: {
    label: 'Sign-Ups',
    icon: UserCheck,
    cls: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
  },
  lottery: {
    label: 'Lottery',
    icon: Shuffle,
    cls: 'bg-amber-500/15 border-amber-500/35 text-amber-300',
  },
  team: {
    label: 'Teams',
    icon: Scale,
    cls: 'bg-indigo-500/15 border-indigo-500/35 text-indigo-300',
  },
  match: {
    label: 'Matches',
    icon: Trophy,
    cls: 'bg-yellow-500/15 border-yellow-500/35 text-yellow-300',
  },
  live_game: {
    label: 'Live Game',
    icon: Radio,
    cls: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200',
  },
  scorer: {
    label: 'Scorers',
    icon: ClipboardList,
    cls: 'bg-teal-500/15 border-teal-500/35 text-teal-300',
  },
  player: {
    label: 'Players',
    icon: Users,
    cls: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
  },
  promotion: {
    label: 'Feedback',
    icon: ArrowUpCircle,
    cls: 'bg-violet-500/15 border-violet-500/35 text-violet-300',
  },
  admin: {
    label: 'Admins',
    icon: ShieldCheck,
    cls: 'bg-rose-500/15 border-rose-500/35 text-rose-300',
  },
};

const SCOPE_CATEGORIES = {
  clinic: ['session', 'signup', 'lottery', 'player', 'promotion', 'admin'],
  opengym: [
    'session',
    'signup',
    'lottery',
    'team',
    'match',
    'live_game',
    'scorer',
    'player',
    'admin',
  ],
};

const DAY_OPTIONS = [
  { value: 1, label: '1d' },
  { value: 7, label: '7d' },
  { value: 30, label: '30d' },
  { value: 90, label: '90d' },
  { value: 0, label: 'All' },
];

export default function AdminAuditLogTab({ store, pageScope = 'clinic', onToast }) {
  const allowedCategories = SCOPE_CATEGORIES[pageScope] || SCOPE_CATEGORIES.clinic;

  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [days, setDays] = useState(30);
  const [enabledCategories, setEnabledCategories] = useState(
    () => new Set(allowedCategories)
  );
  const [expandedIds, setExpandedIds] = useState(() => new Set());

  useEffect(() => {
    setEnabledCategories(new Set(SCOPE_CATEGORIES[pageScope] || SCOPE_CATEGORIES.clinic));
  }, [pageScope]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await store.listAuditLogs({ days });
      setLogs(rows || []);
    } catch (err) {
      onToast(err.message || 'Failed to load audit log.', 'error');
    } finally {
      setLoading(false);
    }
  }, [store, days, onToast]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const toggleCategory = (cat) => {
    setEnabledCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const resetFilters = () => {
    setEnabledCategories(new Set(allowedCategories));
    setDays(30);
    setQuery('');
  };

  const categoryCounts = useMemo(() => {
    const counts = {};
    for (const c of allowedCategories) counts[c] = 0;
    for (const row of logs) {
      if (counts[row.category] !== undefined) counts[row.category] += 1;
    }
    return counts;
  }, [logs, allowedCategories]);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((row) => {
      if (!enabledCategories.has(row.category)) return false;
      if (!q) return true;
      return (
        (row.summary || '').toLowerCase().includes(q) ||
        (row.action || '').toLowerCase().includes(q) ||
        (row.actor_name || '').toLowerCase().includes(q) ||
        (row.actor_email || '').toLowerCase().includes(q) ||
        (row.actor_phone || '').includes(q) ||
        (row.target_label || '').toLowerCase().includes(q) ||
        (row.target_id || '').toLowerCase().includes(q)
      );
    });
  }, [logs, enabledCategories, query]);

  const scopeLabel = pageScope === 'opengym' ? 'Open Gym' : 'Clinic';

  return (
    <div className="space-y-4">
      {/* Header + Filters */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-cyan-400" />
              {scopeLabel} Admin Audit Log ({filteredLogs.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Immutable record of all actions performed by {scopeLabel} Admins
              {pageScope === 'clinic' ? ' and Hosts' : ''}
              {days > 0 ? ` in the last ${days} ${days === 1 ? 'day' : 'days'}` : ''}.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 transition"
              title="Reset filters"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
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

        {/* Search + Timeframe */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by admin, player, session, action, or summary..."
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

        {/* Category Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {allowedCategories.map((cat) => {
            const cfg = CATEGORY_CONFIG[cat];
            if (!cfg) return null;
            const active = enabledCategories.has(cat);
            const Icon = cfg.icon;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => toggleCategory(cat)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? cfg.cls
                    : 'border-slate-800 bg-slate-950/60 text-slate-500 hover:text-slate-300 hover:border-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {cfg.label}
                <span className="opacity-75 text-[11px]">({categoryCounts[cat] || 0})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Audit Entries List */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 divide-y divide-slate-800/80 overflow-hidden">
        {loading && logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin" />
            Loading audit log...
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No admin actions found matching the selected filters.
          </div>
        ) : (
          filteredLogs.map((row) => {
            const cfg = CATEGORY_CONFIG[row.category] || {
              label: row.category,
              icon: FileText,
              cls: 'bg-slate-800 border-slate-700 text-slate-300',
            };
            const Icon = cfg.icon;
            const actorDisplay =
              row.actor_name ||
              row.actor_email ||
              (row.actor_phone ? formatPhone(row.actor_phone) : 'Unknown Admin');
            const hasMetadata =
              row.metadata &&
              typeof row.metadata === 'object' &&
              Object.keys(row.metadata).length > 0;
            const isExpanded = expandedIds.has(row.id);

            return (
              <div key={row.id} className="px-4 py-3 space-y-2 text-xs sm:text-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
                      >
                        <Icon className="w-3 h-3" />
                        {cfg.label}
                      </span>

                      <span className="font-semibold text-white">{actorDisplay}</span>

                      {row.actor_role === 'host' && (
                        <span className="rounded-full bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                          Host
                        </span>
                      )}

                      <code className="rounded bg-slate-950 border border-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                        {row.action}
                      </code>
                    </div>

                    <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                      {row.summary}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {hasMetadata && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(row.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:border-slate-700 transition"
                      >
                        Details
                        {isExpanded ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    )}
                    <span className="text-[11px] text-slate-500 whitespace-nowrap">
                      {formatDateTime(row.created_at)}
                    </span>
                  </div>
                </div>

                {isExpanded && hasMetadata && (
                  <pre className="rounded-xl border border-slate-800 bg-slate-950/90 p-3 text-[11px] text-slate-300 overflow-x-auto leading-relaxed">
                    {JSON.stringify(row.metadata, null, 2)}
                  </pre>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
