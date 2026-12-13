import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Bell,
  RefreshCw,
  Search,
  Calendar,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertTriangle,
  Clock,
  User,
  Shuffle,
  MessageSquare,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { formatDateTime, formatPhone } from '../lib/clinicAlgorithms';

const EVENT_TYPE_CONFIG = {
  beginner_clinic_signup: {
    label: 'Beginner Sign-Up',
    icon: Calendar,
    cls: 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300',
  },
  beginner_clinic_lottery_results: {
    label: 'Beginner Lottery',
    icon: Shuffle,
    cls: 'bg-amber-500/15 border-amber-500/35 text-amber-300',
  },
  intermediate_clinic_signup: {
    label: 'Intermediate Sign-Up',
    icon: Sparkles,
    cls: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
  },
  feedback_results: {
    label: 'Feedback & Promotions',
    icon: MessageSquare,
    cls: 'bg-violet-500/15 border-violet-500/35 text-violet-300',
  },
  opengym_signup: {
    label: 'Open Gym Sign-Up',
    icon: Calendar,
    cls: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
  },
  opengym_lottery_results: {
    label: 'Open Gym Lottery',
    icon: Shuffle,
    cls: 'bg-indigo-500/15 border-indigo-500/35 text-indigo-300',
  },
};

const SCOPE_EVENT_TYPES = {
  clinic: [
    'beginner_clinic_signup',
    'beginner_clinic_lottery_results',
    'intermediate_clinic_signup',
    'feedback_results',
  ],
  opengym: ['opengym_signup', 'opengym_lottery_results'],
};

const DAY_OPTIONS = [
  { value: 1, label: '1d' },
  { value: 7, label: '7d' },
  { value: 30, label: '30d' },
  { value: 90, label: '90d' },
  { value: 0, label: 'All' },
];

const PAGE_SIZE = 20;

function fallbackTitleForRow(row) {
  if (row.title) return row.title;
  switch (row.event_type) {
    case 'beginner_clinic_signup':
      return 'Beginner Clinic Sign-Up Open';
    case 'beginner_clinic_lottery_results':
      return 'Beginner Clinic Lottery Results';
    case 'intermediate_clinic_signup':
      return 'Intermediate Clinic Sign-Up Open';
    case 'opengym_signup':
      return 'Open Gym Sign-Up Open';
    case 'opengym_lottery_results':
      return 'Open Gym Lottery Results';
    case 'feedback_results': {
      const key = String(row.event_key || '');
      if (key.startsWith('profile_note:')) return 'New Coach Feedback';
      if (key.endsWith(':approve') || key.endsWith(':promote')) {
        return 'Congratulations! Promoted to Intermediate';
      }
      return 'Coach Feedback Available';
    }
    default:
      return row.event_type || 'Push Notification';
  }
}

export default function AdminPushHistoryTab({ store, pageScope = 'clinic', onToast }) {
  const allowedTypes = SCOPE_EVENT_TYPES[pageScope] || SCOPE_EVENT_TYPES.clinic;

  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [days, setDays] = useState(30);
  const [enabledTypes, setEnabledTypes] = useState(() => new Set(allowedTypes));
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [page, setPage] = useState(1);

  useEffect(() => {
    setEnabledTypes(new Set(SCOPE_EVENT_TYPES[pageScope] || SCOPE_EVENT_TYPES.clinic));
    setPage(1);
  }, [pageScope]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await store.listPushNotificationHistory({ days });
      setLogs(rows || []);
    } catch (err) {
      onToast(err.message || 'Failed to load push notification history.', 'error');
    } finally {
      setLoading(false);
    }
  }, [store, days, onToast]);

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
    setPage(1);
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
    setEnabledTypes(new Set(allowedTypes));
    setDays(30);
    setQuery('');
    setPage(1);
  };

  const scopedLogs = useMemo(() => {
    const allowedSet = new Set(allowedTypes);
    return logs.filter((row) => allowedSet.has(row.event_type));
  }, [logs, allowedTypes]);

  const typeCounts = useMemo(() => {
    const counts = {};
    for (const t of allowedTypes) counts[t] = 0;
    for (const row of scopedLogs) {
      if (counts[row.event_type] !== undefined) counts[row.event_type] += 1;
    }
    return counts;
  }, [scopedLogs, allowedTypes]);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scopedLogs.filter((row) => {
      if (!enabledTypes.has(row.event_type)) return false;
      if (!q) return true;
      const recipients = Array.isArray(row.recipients) ? row.recipients : [];
      const recipientMatch = recipients.some(
        (r) =>
          (r.player_name || '').toLowerCase().includes(q) ||
          (r.player_phone || '').includes(q)
      );
      return (
        fallbackTitleForRow(row).toLowerCase().includes(q) ||
        (row.body || '').toLowerCase().includes(q) ||
        (row.session_title || '').toLowerCase().includes(q) ||
        (row.session_date || '').toLowerCase().includes(q) ||
        (row.event_key || '').toLowerCase().includes(q) ||
        (row.triggered_by || '').toLowerCase().includes(q) ||
        (row.player_phone || '').includes(q) ||
        recipientMatch
      );
    });
  }, [scopedLogs, enabledTypes, query]);

  const totals = useMemo(() => {
    let dispatches = filteredLogs.length;
    let sent = 0;
    let targeted = 0;
    let failedOrStale = 0;
    for (const row of filteredLogs) {
      sent += Number(row.sent_count || 0);
      targeted += Number(row.recipient_count || 0);
      failedOrStale += Number(row.failed_count || 0) + Number(row.removed_stale || 0);
    }
    return { dispatches, sent, targeted, failedOrStale };
  }, [filteredLogs]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedLogs = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredLogs.slice(start, start + PAGE_SIZE);
  }, [filteredLogs, safePage]);

  const scopeLabel = pageScope === 'opengym' ? 'Open Gym' : 'Clinic';

  return (
    <div className="space-y-4">
      {/* Header + Stats + Filters */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Bell className="w-5 h-5 text-cyan-400" />
              {scopeLabel} Push Notification History ({filteredLogs.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Log of web push notifications dispatched to subscribed players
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

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-400">Dispatches</div>
            <div className="text-lg font-bold text-white mt-0.5">{totals.dispatches}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-400">Delivered</div>
            <div className="text-lg font-bold text-emerald-400 mt-0.5">{totals.sent}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-400">Targeted Devices</div>
            <div className="text-lg font-bold text-cyan-300 mt-0.5">{totals.targeted}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-400">Failed / Stale</div>
            <div className="text-lg font-bold text-amber-300 mt-0.5">{totals.failedOrStale}</div>
          </div>
        </div>

        {/* Search + Timeframe */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search by title, session, recipient name/phone, or trigger..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
            <Calendar className="w-3.5 h-3.5 text-slate-500 ml-1.5 mr-0.5" />
            {DAY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setDays(opt.value);
                  setPage(1);
                }}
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
            const cfg = EVENT_TYPE_CONFIG[type];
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

      {/* History List */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 divide-y divide-slate-800/80 overflow-hidden">
        {loading && logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin" />
            Loading push notification history...
          </div>
        ) : paginatedLogs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No push notifications found matching the selected filters.
          </div>
        ) : (
          paginatedLogs.map((row) => {
            const cfg = EVENT_TYPE_CONFIG[row.event_type] || {
              label: row.event_type || 'Notification',
              icon: Bell,
              cls: 'bg-slate-800 border-slate-700 text-slate-300',
            };
            const Icon = cfg.icon;
            const recipients = Array.isArray(row.recipients) ? row.recipients : [];
            const isExpanded = expandedIds.has(row.id);
            const sentCount = Number(row.sent_count || 0);
            const recipientCount = Number(row.recipient_count || 0);
            const failedCount = Number(row.failed_count || 0);
            const removedStale = Number(row.removed_stale || 0);
            const isCron = row.trigger_source === 'cron';

            let deliveryBadgeCls =
              'bg-slate-800 border-slate-700 text-slate-400';
            if (recipientCount > 0 && sentCount === recipientCount && failedCount === 0) {
              deliveryBadgeCls =
                'bg-emerald-500/15 border-emerald-500/35 text-emerald-300';
            } else if (recipientCount > 0 && sentCount > 0) {
              deliveryBadgeCls =
                'bg-amber-500/15 border-amber-500/35 text-amber-300';
            } else if (recipientCount > 0 && sentCount === 0) {
              deliveryBadgeCls =
                'bg-rose-500/15 border-rose-500/35 text-rose-300';
            }

            return (
              <div key={row.id} className="px-4 py-3.5 space-y-2 text-xs sm:text-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
                      >
                        <Icon className="w-3 h-3" />
                        {cfg.label}
                      </span>

                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${deliveryBadgeCls}`}
                      >
                        {recipientCount === 0 ? (
                          '0 subscribers'
                        ) : (
                          <>
                            {sentCount === recipientCount && failedCount === 0 ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <AlertTriangle className="w-3 h-3" />
                            )}
                            Sent {sentCount}/{recipientCount}
                          </>
                        )}
                      </span>

                      {failedCount > 0 && (
                        <span className="rounded-full bg-rose-500/15 border border-rose-500/35 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                          {failedCount} failed
                        </span>
                      )}

                      {removedStale > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 border border-slate-700 px-2 py-0.5 text-[10px] font-medium text-slate-400">
                          <Trash2 className="w-2.5 h-2.5" />
                          {removedStale} stale removed
                        </span>
                      )}

                      {row.triggered_by && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                            isCron
                              ? 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                              : 'bg-slate-950 border-slate-800 text-slate-400'
                          }`}
                        >
                          {isCron ? (
                            <Clock className="w-2.5 h-2.5" />
                          ) : (
                            <User className="w-2.5 h-2.5" />
                          )}
                          {row.triggered_by}
                        </span>
                      )}
                    </div>

                    <div className="font-semibold text-white">
                      {fallbackTitleForRow(row)}
                      {row.session_title && (
                        <span className="font-normal text-slate-400">
                          {' '}
                          — {row.session_title}
                          {row.session_date ? ` (${row.session_date})` : ''}
                        </span>
                      )}
                    </div>

                    {row.body ? (
                      <p className="text-xs text-slate-300 leading-relaxed">{row.body}</p>
                    ) : (
                      <p className="text-[11px] text-slate-500 font-mono truncate">
                        {row.event_key}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleExpand(row.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:border-slate-700 transition"
                    >
                      {recipients.length > 0
                        ? `Recipients (${recipients.length})`
                        : 'Details'}
                      {isExpanded ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                    <span className="text-[11px] text-slate-500 whitespace-nowrap">
                      {formatDateTime(row.created_at)}
                    </span>
                  </div>
                </div>

                {isExpanded && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3 space-y-2.5 text-xs">
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
                      <span>
                        Event Key:{' '}
                        <code className="text-slate-300">{row.event_key}</code>
                      </span>
                      {row.player_phone && (
                        <span>
                          Target Phone:{' '}
                          <span className="text-slate-300">
                            {formatPhone(row.player_phone)}
                          </span>
                        </span>
                      )}
                    </div>

                    {recipients.length > 0 ? (
                      <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 overflow-hidden">
                        {recipients.map((rec, idx) => (
                          <div
                            key={`${rec.player_phone || 'p'}-${idx}`}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-900/50"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-medium text-slate-200 truncate">
                                {rec.player_name || 'Unknown Player'}
                              </span>
                              {rec.player_phone && (
                                <span className="text-[11px] text-slate-500">
                                  {formatPhone(rec.player_phone)}
                                </span>
                              )}
                              {rec.signup_status && (
                                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                                  {rec.signup_status === 'waitlisted' && rec.waitlist_order
                                    ? `Waitlist #${rec.waitlist_order}`
                                    : rec.signup_status}
                                </span>
                              )}
                            </div>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                                rec.status === 'sent'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : rec.status === 'stale'
                                    ? 'bg-slate-800 text-slate-400'
                                    : 'bg-rose-500/15 text-rose-300'
                              }`}
                            >
                              {rec.status}
                              {rec.status_code ? ` (${rec.status_code})` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        {recipientCount === 0
                          ? 'No subscribed devices matched this notification event.'
                          : 'Per-recipient breakdown was not recorded for this earlier dispatch.'}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 bg-slate-950/40 text-xs text-slate-400">
            <span>
              Showing {(safePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safePage * PAGE_SIZE, filteredLogs.length)} of {filteredLogs.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                Prev
              </button>
              <span className="font-medium text-slate-300">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
