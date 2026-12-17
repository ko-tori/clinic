import React, { useState, useMemo } from 'react';
import {
  Search,
  Ban,
  ShieldCheck,
  StickyNote,
  Save,
  TrendingUp,
  ChevronDown,
  ChevronUp,
  Trash2,
  Bell,
} from 'lucide-react';
import {
  blacklistDaysRemaining,
  formatPhone,
  isPlayerBlacklisted,
  playerLotteryWeight,
} from '../../lib/opengymAlgorithms';
import { confirmDialog } from '../../lib/confirmDialog';

export default function AdminPlayersTab({ store, players, onRefresh, onToast }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all'); // all | blacklisted | noted
  const [sortBy, setSortBy] = useState('name'); // name | rating | losses
  const [expandedId, setExpandedId] = useState(null);
  const [noteDrafts, setNoteDrafts] = useState({});
  const [ratingDrafts, setRatingDrafts] = useState({});
  const [ticketDrafts, setTicketDrafts] = useState({});
  const [warningDrafts, setWarningDrafts] = useState({});
  const [busyId, setBusyId] = useState(null);

  const pushEnabledCount = useMemo(
    () => players.filter((p) => (p.push_subscription_count || 0) > 0).length,
    [players]
  );

  const filteredPlayers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return players
      .filter((p) => {
        if (filter === 'blacklisted' && !isPlayerBlacklisted(p)) return false;
        if (filter === 'noted' && !p.notes?.trim()) return false;
        if (filter === 'push' && !(p.push_subscription_count > 0)) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.phone || '').includes(q) ||
          (p.notes || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'rating') return Number(b.rating) - Number(a.rating);
        if (sortBy === 'tickets')
          return (b.extra_tickets || 0) - (a.extra_tickets || 0);
        if (sortBy === 'attendance')
          return (b.attendance_count || 0) - (a.attendance_count || 0);
        return a.name.localeCompare(b.name);
      });
  }, [players, query, filter, sortBy]);

  const toggleExpand = (player) => {
    if (expandedId === player.id) {
      setExpandedId(null);
    } else {
      setExpandedId(player.id);
      setNoteDrafts((prev) => ({ ...prev, [player.id]: player.notes || '' }));
      setRatingDrafts((prev) => ({
        ...prev,
        [player.id]: String(Math.round(Number(player.rating || 1400))),
      }));
      setTicketDrafts((prev) => ({
        ...prev,
        [player.id]: String(player.extra_tickets ?? 0),
      }));
      setWarningDrafts((prev) => ({
        ...prev,
        [player.id]: String(player.late_withdrawal_warnings ?? 0),
      }));
    }
  };

  const handleSaveNotes = async (player) => {
    setBusyId(player.id);
    try {
      await store.updatePlayerNotes(player.id, noteDrafts[player.id] ?? '');
      await onRefresh();
      onToast(`Saved notes for ${player.name}.`);
    } catch (err) {
      onToast(err.message || 'Failed to save notes.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveRating = async (player) => {
    setBusyId(player.id);
    try {
      await store.updatePlayerRating(player.id, Number(ratingDrafts[player.id]));
      await onRefresh();
      onToast(`Updated hidden rating for ${player.name}.`);
    } catch (err) {
      onToast(err.message || 'Failed to update rating.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveExtraTickets = async (player) => {
    setBusyId(player.id);
    try {
      await store.updatePlayerExtraTickets(player.id, Number(ticketDrafts[player.id]));
      await onRefresh();
      onToast(`Updated extra lottery tickets for ${player.name}.`);
    } catch (err) {
      onToast(err.message || 'Failed to update extra tickets.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveWarnings = async (player) => {
    setBusyId(player.id);
    try {
      await store.updatePlayerWarnings(player.id, Number(warningDrafts[player.id]));
      await onRefresh();
      onToast(`Updated Open Gym warnings for ${player.name}.`);
    } catch (err) {
      onToast(err.message || 'Failed to update warnings.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleBlacklistToggle = async (player) => {
    const currentlyBanned = isPlayerBlacklisted(player);
    setBusyId(player.id);
    try {
      if (currentlyBanned) {
        await store.unblacklistPlayer(player.id);
        onToast(`Lifted blacklist for ${player.name}.`);
      } else {
        await store.blacklistPlayer(player.id);
        onToast(`${player.name} blacklisted for 4 weeks (28 days).`);
      }
      await onRefresh();
    } catch (err) {
      onToast(err.message || 'Failed to update blacklist.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePlayer = async (player) => {
    if (
      !(await confirmDialog({
        title: `Delete ${player.name}?`,
        message: `Permanently delete ${player.name} (${formatPhone(player.phone)})? This also removes their signups, notes, rating history, and Bingo profile.`,
        confirmLabel: 'Delete Player',
        tone: 'danger',
      }))
    ) {
      return;
    }
    setBusyId(player.id);
    try {
      await store.deletePlayer(player.id);
      if (expandedId === player.id) setExpandedId(null);
      await onRefresh();
      onToast(`Deleted ${player.name}.`);
    } catch (err) {
      onToast(err.message || 'Failed to delete player.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, phone, or notes..."
            className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="all">All Players ({players.length})</option>
            <option value="push">Push Enabled ({pushEnabledCount})</option>
            <option value="blacklisted">Blacklisted Only</option>
            <option value="noted">With Notes</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="name">Sort: Name</option>
            <option value="attendance">Sort: Attendance</option>
            <option value="tickets">Sort: Extra Tickets</option>
            <option value="rating">Sort: Hidden Rating</option>
          </select>
        </div>
      </div>

      {/* Player List */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 divide-y divide-slate-800/80 overflow-hidden">
        {filteredPlayers.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No matching players found.
          </div>
        ) : (
          filteredPlayers.map((player) => {
            const banned = isPlayerBlacklisted(player);
            const daysLeft = blacklistDaysRemaining(player);
            const isExpanded = expandedId === player.id;
            const entries = playerLotteryWeight(player.extra_tickets);

            return (
              <div key={player.id} className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white">{player.name}</span>
                      <span className="text-xs text-slate-400">
                        {formatPhone(player.phone)}
                      </span>
                      {player.skill_level && (
                        <span className="rounded-full bg-slate-800 border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300">
                          {player.skill_level}
                        </span>
                      )}
                      {banned && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 text-xs font-semibold text-rose-300">
                          <Ban className="w-3 h-3" />
                          Blacklisted ({daysLeft}d left)
                        </span>
                      )}
                      {(player.late_withdrawal_warnings ?? 0) > 0 && (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            player.late_withdrawal_warnings >= 2
                              ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                              : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                          }`}
                        >
                          {player.late_withdrawal_warnings}{' '}
                          {player.late_withdrawal_warnings === 1 ? 'Warning' : 'Warnings'}
                        </span>
                      )}
                      {player.notes?.trim() && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-xs text-amber-300">
                          <StickyNote className="w-3 h-3" />
                          Note
                        </span>
                      )}
                      {(player.push_subscription_count || 0) > 0 && (
                        <span
                          title={`Push notifications enabled: ${(player.push_devices || []).join(', ')}`}
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-medium text-emerald-300"
                        >
                          <Bell className="w-3 h-3" />
                          Push
                          {player.push_subscription_count > 1
                            ? ` (${player.push_subscription_count})`
                            : ''}
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1 text-cyan-300 font-medium">
                        <TrendingUp className="w-3.5 h-3.5" />
                        Hidden Rating: {Number(player.rating || 1400).toFixed(1)}
                      </span>
                      <span>
                        Attended:{' '}
                        <strong className="text-slate-200">
                          {player.attendance_count || 0}
                        </strong>
                      </span>
                      <span>Matches: {player.matches_played || 0}</span>
                      <span>
                        Lottery Entries:{' '}
                        <strong className="text-slate-200">{entries}</strong> (
                        {player.extra_tickets || 0} extra)
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === player.id}
                      onClick={() => handleBlacklistToggle(player)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        banned
                          ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                          : 'border border-rose-500/40 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                      }`}
                    >
                      {banned ? (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Lift Ban
                        </>
                      ) : (
                        <>
                          <Ban className="w-3.5 h-3.5" />
                          Blacklist 4 Wks
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleExpand(player)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
                    >
                      <StickyNote className="w-3.5 h-3.5" />
                      Notes & Rating
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Expanded Notes & Hidden Rating Editor */}
                {isExpanded && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="md:col-span-3 flex flex-wrap items-center gap-2 text-xs text-slate-400 border-b border-slate-800/80 pb-3">
                      <Bell className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="font-medium text-slate-300">Push Notifications:</span>
                      {(player.push_subscription_count || 0) > 0 ? (
                        <span className="text-emerald-300">
                          Enabled on {player.push_subscription_count}{' '}
                          {player.push_subscription_count === 1 ? 'device' : 'devices'} (
                          {(player.push_devices || []).join(', ')})
                        </span>
                      ) : (
                        <span className="text-slate-500">Not enabled</span>
                      )}
                    </div>
                    <div className="md:col-span-2 space-y-2">
                      <label className="block text-xs font-medium text-slate-400">
                        Admin Freeform Notes (private — hidden from players)
                      </label>
                      <textarea
                        rows={3}
                        value={noteDrafts[player.id] ?? ''}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({
                            ...prev,
                            [player.id]: e.target.value,
                          }))
                        }
                        placeholder="Skill observations, position preferences, attendance notes..."
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={busyId === player.id}
                        onClick={() => handleSaveNotes(player)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition"
                      >
                        <Save className="w-3.5 h-3.5" />
                        Save Notes
                      </button>
                    </div>

                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-400">
                          Hidden Rating Override (Admin Only)
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            step="1"
                            value={ratingDrafts[player.id] ?? '1400'}
                            onChange={(e) =>
                              setRatingDrafts((prev) => ({
                                ...prev,
                                [player.id]: e.target.value,
                              }))
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyId === player.id}
                            onClick={() => handleSaveRating(player)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
                          >
                            <Save className="w-3.5 h-3.5" />
                            Save
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-400">
                          Late-Withdrawal Warnings (4-wk ban after 2)
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={warningDrafts[player.id] ?? '0'}
                            onChange={(e) =>
                              setWarningDrafts((prev) => ({
                                ...prev,
                                [player.id]: e.target.value,
                              }))
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyId === player.id}
                            onClick={() => handleSaveWarnings(player)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
                          >
                            <Save className="w-3.5 h-3.5" />
                            Save
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-400">
                          Extra Pity Tickets (+5/loss, -1/win)
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={ticketDrafts[player.id] ?? '0'}
                            onChange={(e) =>
                              setTicketDrafts((prev) => ({
                                ...prev,
                                [player.id]: e.target.value,
                              }))
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyId === player.id}
                            onClick={() => handleSaveExtraTickets(player)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
                          >
                            <Save className="w-3.5 h-3.5" />
                            Save
                          </button>
                        </div>
                      </div>

                      {banned && (
                        <p className="text-[11px] text-rose-300/80 pt-1">
                          Blacklisted until{' '}
                          {new Date(player.blacklisted_until).toLocaleDateString()}
                        </p>
                      )}

                      <div className="pt-2 border-t border-slate-800/80">
                        <button
                          type="button"
                          disabled={busyId === player.id}
                          onClick={() => handleDeletePlayer(player)}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete Player
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
