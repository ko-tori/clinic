import React, { useState, useMemo } from 'react';
import {
  Search,
  StickyNote,
  Save,
  ChevronDown,
  ChevronUp,
  Trash2,
  UserPlus,
  Ticket,
  Users,
  MessageSquareText,
  Plus,
  Calendar,
  Bell,
  AlertTriangle,
  ShieldAlert,
  EyeOff,
} from 'lucide-react';
import {
  formatDateTime,
  formatPhone,
  formatSessionDate,
  hasSessionHappened,
  isClinicPlayerBlacklisted,
  playerLotteryWeight,
} from '../../lib/clinicAlgorithms';
import { confirmDialog } from '../../lib/confirmDialog';

function historyStatusBadge(status, waitlistOrder) {
  switch (status) {
    case 'confirmed':
      return {
        label: 'Confirmed',
        cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300',
      };
    case 'selected':
      return {
        label: 'Selected (Lottery)',
        cls: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300',
      };
    case 'lottery_pending':
      return {
        label: 'In Lottery',
        cls: 'bg-amber-500/15 border-amber-500/30 text-amber-300',
      };
    case 'waitlisted':
      return {
        label: waitlistOrder ? `Waitlist #${waitlistOrder}` : 'Waitlisted',
        cls: 'bg-slate-800 border-slate-700 text-slate-300',
      };
    case 'helper':
      return {
        label: 'Helper',
        cls: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
      };
    case 'spectator':
      return {
        label: 'Spectator',
        cls: 'bg-slate-800 border-slate-700 text-slate-300',
      };
    case 'host':
      return {
        label: 'Host',
        cls: 'bg-violet-500/15 border-violet-500/35 text-violet-300',
      };
    case 'withdrawn':
      return {
        label: 'Withdrawn',
        cls: 'bg-rose-500/10 border-rose-500/30 text-rose-300',
      };
    default:
      return {
        label: status || 'Recorded',
        cls: 'bg-slate-800 border-slate-700 text-slate-300',
      };
  }
}

const SKILL_TIERS = ['C', 'C+', 'B', 'B+', 'BB', 'BB+'];

function skillTierRank(tier) {
  const idx = SKILL_TIERS.indexOf(tier);
  return idx === -1 ? -1 : idx;
}

function skillTierSelectClass(tier) {
  if (tier === 'BB' || tier === 'BB+') {
    return 'bg-fuchsia-500/15 border-fuchsia-500/40 text-fuchsia-200';
  }
  if (tier === 'B' || tier === 'B+') {
    return 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200';
  }
  if (tier === 'C' || tier === 'C+') {
    return 'bg-teal-500/15 border-teal-500/40 text-teal-200';
  }
  return 'bg-slate-900 border-slate-700 text-slate-400';
}

export default function AdminPlayersTab({ store, players = [], onRefresh, onToast }) {
  const [query, setQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState('all'); // all | Beginner | Intermediate
  const [tierFilter, setTierFilter] = useState('all'); // all | unset | C | C+ | B | B+ | BB | BB+
  const [pushOnly, setPushOnly] = useState(false);
  const [sortBy, setSortBy] = useState('name'); // name | level | tier | tickets | attendance
  const [expandedPhone, setExpandedPhone] = useState(null);

  // Add new player state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newLevel, setNewLevel] = useState('Beginner');

  // Inline drafts per player
  const [nameDrafts, setNameDrafts] = useState({});
  const [noteDrafts, setNoteDrafts] = useState({});
  const [profileNoteDrafts, setProfileNoteDrafts] = useState({});
  const [ticketDrafts, setTicketDrafts] = useState({});
  const [busyPhone, setBusyPhone] = useState(null);

  const counts = useMemo(() => {
    let beginners = 0;
    let intermediates = 0;
    let pushEnabled = 0;
    for (const p of players) {
      if (p.skill_level === 'Intermediate') intermediates++;
      else beginners++;
      if ((p.push_subscription_count || 0) > 0) pushEnabled++;
    }
    return { beginners, intermediates, pushEnabled };
  }, [players]);

  const filteredPlayers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return players
      .filter((p) => {
        if (levelFilter !== 'all' && p.skill_level !== levelFilter) return false;
        if (tierFilter === 'unset' && p.skill_tier) return false;
        if (tierFilter !== 'all' && tierFilter !== 'unset' && p.skill_tier !== tierFilter) {
          return false;
        }
        if (pushOnly && !(p.push_subscription_count > 0)) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.phone || '').includes(q) ||
          (p.notes || '').toLowerCase().includes(q) ||
          (p.skill_tier || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'level') {
          return a.skill_level.localeCompare(b.skill_level) || a.name.localeCompare(b.name);
        }
        if (sortBy === 'tier') {
          return (
            skillTierRank(b.skill_tier) - skillTierRank(a.skill_tier) ||
            a.name.localeCompare(b.name)
          );
        }
        if (sortBy === 'tickets') {
          return (b.extra_tickets || 0) - (a.extra_tickets || 0) || a.name.localeCompare(b.name);
        }
        if (sortBy === 'attendance') {
          return (
            (b.attendance_count || 0) - (a.attendance_count || 0) ||
            a.name.localeCompare(b.name)
          );
        }
        return a.name.localeCompare(b.name);
      });
  }, [players, query, levelFilter, tierFilter, pushOnly, sortBy]);

  const toggleExpand = (player) => {
    if (expandedPhone === player.phone) {
      setExpandedPhone(null);
    } else {
      setExpandedPhone(player.phone);
      setNameDrafts((prev) => ({ ...prev, [player.phone]: player.name || '' }));
      setNoteDrafts((prev) => ({ ...prev, [player.phone]: player.notes || '' }));
      setTicketDrafts((prev) => ({
        ...prev,
        [player.phone]: String(player.extra_tickets ?? 0),
      }));
    }
  };

  const handleAddPlayer = async (e) => {
    e.preventDefault();
    setBusyPhone('__new__');
    try {
      await store.createOrUpdatePlayer({
        name: newName,
        phone: newPhone,
        skillLevel: newLevel,
      });
      setNewName('');
      setNewPhone('');
      setNewLevel('Beginner');
      setShowAddForm(false);
      await onRefresh();
      onToast('Player saved.');
    } catch (err) {
      onToast(err.message || 'Failed to add player.', 'error');
    } finally {
      setBusyPhone(null);
    }
  };

  const handleLevelChange = async (player, nextLevel) => {
    setBusyPhone(player.phone);
    try {
      await store.updatePlayer(player.phone, { skillLevel: nextLevel });
      await onRefresh();
      onToast(`Updated ${player.name} to ${nextLevel}.`);
    } catch (err) {
      onToast(err.message || 'Failed to update level.', 'error');
    } finally {
      setBusyPhone(null);
    }
  };

  const handleTierChange = async (player, nextTier) => {
    setBusyPhone(player.phone);
    try {
      const normalized = nextTier || null;
      await store.updatePlayer(player.phone, { skillTier: normalized });
      await onRefresh();
      onToast(
        normalized
          ? `${player.name} hidden tier set to ${normalized}.`
          : `Cleared hidden tier for ${player.name}.`
      );
    } catch (err) {
      onToast(err.message || 'Failed to update hidden tier.', 'error');
    } finally {
      setBusyPhone(null);
    }
  };

  const handleSaveName = async (player) => {
    const trimmed = (nameDrafts[player.phone] ?? '').trim();
    if (trimmed.length < 2) {
      onToast('Name must be at least 2 characters.', 'error');
      return;
    }
    setBusyPhone(player.phone);
    try {
      await store.updatePlayer(player.phone, { name: trimmed });
      await onRefresh();
      onToast(`Renamed player to ${trimmed}.`);
    } catch (err) {
      onToast(err.message || 'Failed to update name.', 'error');
    } finally {
      setBusyPhone(null);
    }
  };

  const handleSaveNotes = async (player) => {
    setBusyPhone(player.phone);
    try {
      await store.updatePlayerProfile(player.phone, {
        notes: noteDrafts[player.phone] ?? '',
      });
      await onRefresh();
      onToast(`Saved private notes for ${player.name}.`);
    } catch (err) {
      onToast(err.message || 'Failed to save notes.', 'error');
    } finally {
      setBusyPhone(null);
    }
  };

  const handleAddProfileNote = async (player) => {
    const text = (profileNoteDrafts[player.phone] ?? '').trim();
    if (!text) return;
    setBusyPhone(player.phone);
    try {
      await store.addPlayerProfileNote(player.phone, text);
      setProfileNoteDrafts((prev) => ({ ...prev, [player.phone]: '' }));
      await onRefresh();
      onToast(`Added profile note for ${player.name} (visible on their /profile).`);
    } catch (err) {
      onToast(err.message || 'Failed to add profile note.', 'error');
    } finally {
      setBusyPhone(null);
    }
  };

  const handleDeleteProfileNote = async (player, noteId) => {
    setBusyPhone(player.phone);
    try {
      await store.deletePlayerProfileNote(noteId);
      await onRefresh();
      onToast(`Deleted profile note for ${player.name}.`);
    } catch (err) {
      onToast(err.message || 'Failed to delete profile note.', 'error');
    } finally {
      setBusyPhone(null);
    }
  };

  const handleSaveTickets = async (player) => {
    setBusyPhone(player.phone);
    try {
      await store.updatePlayerProfile(player.phone, {
        extraTickets: Number(ticketDrafts[player.phone]),
      });
      await onRefresh();
      onToast(`Updated pity tickets for ${player.name}.`);
    } catch (err) {
      onToast(err.message || 'Failed to update pity tickets.', 'error');
    } finally {
      setBusyPhone(null);
    }
  };

  const handleDeletePlayer = async (player) => {
    if (
      !(await confirmDialog({
        title: `Delete ${player.name}?`,
        message: `Permanently delete ${player.name} (${formatPhone(player.phone)})? This removes their shared player profile across Clinic, Open Gym, and Bingo.`,
        confirmLabel: 'Delete Player',
        tone: 'danger',
      }))
    ) {
      return;
    }
    setBusyPhone(player.phone);
    try {
      await store.deletePlayer(player.phone);
      if (expandedPhone === player.phone) setExpandedPhone(null);
      await onRefresh();
      onToast(`Deleted ${player.name}.`);
    } catch (err) {
      onToast(err.message || 'Failed to delete player.', 'error');
    } finally {
      setBusyPhone(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search players by name, phone, or notes..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="all">All Levels ({players.length})</option>
              <option value="Beginner">Beginner ({counts.beginners})</option>
              <option value="Intermediate">Intermediate ({counts.intermediates})</option>
            </select>

            <select
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
              title="Filter by hidden admin-only skill tier (C / B / BB)"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="all">All Tiers (Hidden)</option>
              <option value="unset">Unset Tier</option>
              {SKILL_TIERS.map((t) => (
                <option key={t} value={t}>
                  Tier: {t}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setPushOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                pushOnly
                  ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
              }`}
              title="Filter to players with push notifications enabled"
            >
              <Bell className="w-3.5 h-3.5" />
              Push ({counts.pushEnabled})
            </button>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="name">Sort: Name</option>
              <option value="level">Sort: Level</option>
              <option value="tier">Sort: Hidden Tier</option>
              <option value="tickets">Sort: Pity Tickets</option>
              <option value="attendance">Sort: Attendance</option>
            </select>

            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Player
            </button>
          </div>
        </div>

        {/* Add Player Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddPlayer}
            className="rounded-xl border border-cyan-500/30 bg-slate-950/80 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-xs text-slate-400 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Jane Doe"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Phone Number</label>
              <input
                type="tel"
                required
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="(555) 123-4567"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Level</label>
              <select
                value={newLevel}
                onChange={(e) => setNewLevel(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
              >
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={busyPhone === '__new__'}
                className="flex-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                Save Player
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Player List */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 divide-y divide-slate-800/80 overflow-hidden">
        {filteredPlayers.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
            <Users className="w-6 h-6 text-slate-600" />
            No matching players found.
          </div>
        ) : (
          filteredPlayers.map((player) => {
            const isExpanded = expandedPhone === player.phone;
            const weight = playerLotteryWeight(player.extra_tickets);

            return (
              <div key={player.phone} className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white">{player.name}</span>
                      <span className="text-xs text-slate-400">
                        {formatPhone(player.phone)}
                      </span>
                      {player.preferred_position && (
                        <span className="rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2 py-0.5 text-[11px] font-medium text-cyan-300">
                          {player.preferred_position}
                        </span>
                      )}
                      {player.notes?.trim() && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[11px] text-amber-300">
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
                      {isClinicPlayerBlacklisted(player) ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 border border-rose-500/45 px-2 py-0.5 text-[11px] font-semibold text-rose-200">
                          <ShieldAlert className="w-3 h-3" />
                          Clinic Ban
                        </span>
                      ) : (player.clinic_warnings || 0) > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/40 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                          <AlertTriangle className="w-3 h-3" />
                          {player.clinic_warnings} warn
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      <span>
                        Clinics Attended:{' '}
                        <strong className="text-slate-200">
                          {player.attendance_count || 0}
                        </strong>
                      </span>
                      {player.self_reported_skill && (
                        <span>
                          Self-rated:{' '}
                          <strong className="text-cyan-200 font-medium">
                            {player.self_reported_skill}
                          </strong>
                        </span>
                      )}
                      {player.heard_about_clinic && (
                        <span>
                          Heard via:{' '}
                          <strong className="text-slate-200 font-medium">
                            {player.heard_about_clinic}
                          </strong>
                        </span>
                      )}
                      {player.skill_level === 'Intermediate' && (
                        <span className="inline-flex items-center gap-1 text-cyan-300">
                          <Ticket className="w-3.5 h-3.5" />
                          Lottery Weight: <strong>{weight}x</strong> ({player.extra_tickets || 0}{' '}
                          pity)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Hidden Skill Tier Selector (Admin-Only) */}
                    <div
                      className="inline-flex items-center gap-1"
                      title="Hidden skill tier (admin-only, not visible to players)"
                    >
                      <EyeOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <select
                        value={player.skill_tier || ''}
                        disabled={busyPhone === player.phone}
                        onChange={(e) => handleTierChange(player, e.target.value)}
                        aria-label={`Hidden skill tier for ${player.name}`}
                        className={`rounded-lg border px-2 py-1.5 text-xs font-semibold cursor-pointer focus:outline-none ${skillTierSelectClass(
                          player.skill_tier
                        )}`}
                      >
                        <option value="" className="bg-slate-900 text-slate-400">
                          Tier —
                        </option>
                        {SKILL_TIERS.map((t) => (
                          <option key={t} value={t} className="bg-slate-900 text-slate-100">
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Quick Level Selector */}
                    <select
                      value={player.skill_level}
                      disabled={busyPhone === player.phone}
                      onChange={(e) => handleLevelChange(player, e.target.value)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer focus:outline-none ${
                        player.skill_level === 'Intermediate'
                          ? 'bg-violet-500/15 border-violet-500/40 text-violet-200'
                          : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                      }`}
                    >
                      <option value="Beginner" className="bg-slate-900 text-slate-100">
                        Beginner
                      </option>
                      <option value="Intermediate" className="bg-slate-900 text-slate-100">
                        Intermediate
                      </option>
                    </select>

                    <button
                      type="button"
                      onClick={() => toggleExpand(player)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
                    >
                      Edit
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Expanded Editor */}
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
                    <div className="md:col-span-2 space-y-3">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-400">
                          Player Name
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={nameDrafts[player.phone] ?? ''}
                            onChange={(e) =>
                              setNameDrafts((prev) => ({
                                ...prev,
                                [player.phone]: e.target.value,
                              }))
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyPhone === player.phone}
                            onClick={() => handleSaveName(player)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                          >
                            <Save className="w-3.5 h-3.5" />
                            Save
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-400">
                          Private Admin Notes (hidden from player)
                        </label>
                        <textarea
                          rows={2}
                          value={noteDrafts[player.phone] ?? ''}
                          onChange={(e) =>
                            setNoteDrafts((prev) => ({
                              ...prev,
                              [player.phone]: e.target.value,
                            }))
                          }
                          placeholder="Internal notes only visible to admins..."
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={busyPhone === player.phone}
                          onClick={() => handleSaveNotes(player)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                        >
                          <Save className="w-3.5 h-3.5" />
                          Save Private Note
                        </button>
                      </div>

                      {/* Player-Visible Profile Notes (separate player_profile_notes table) */}
                      <div className="pt-3 border-t border-slate-800/80 space-y-2">
                        <label className="flex items-center gap-1.5 text-xs font-medium text-cyan-300">
                          <MessageSquareText className="w-3.5 h-3.5" />
                          Profile Notes (visible to player on /profile)
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={profileNoteDrafts[player.phone] ?? ''}
                            onChange={(e) =>
                              setProfileNoteDrafts((prev) => ({
                                ...prev,
                                [player.phone]: e.target.value,
                              }))
                            }
                            placeholder="Add coaching feedback or skill note for player..."
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={
                              busyPhone === player.phone ||
                              !(profileNoteDrafts[player.phone] || '').trim()
                            }
                            onClick={() => handleAddProfileNote(player)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add
                          </button>
                        </div>

                        {(player.profile_notes || []).length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            {player.profile_notes.map((pn) => (
                              <div
                                key={pn.id}
                                className="flex items-start justify-between gap-2 rounded-lg border border-cyan-500/20 bg-cyan-950/15 px-3 py-2 text-xs"
                              >
                                <div className="space-y-0.5 min-w-0">
                                  <p className="text-slate-100 whitespace-pre-wrap">
                                    {pn.note}
                                  </p>
                                  <span className="text-[10px] text-slate-500">
                                    {formatDateTime(pn.created_at)}
                                    {pn.author_name ? ` · ${pn.author_name}` : ''}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={busyPhone === player.phone}
                                  onClick={() => handleDeleteProfileNote(player, pn.id)}
                                  className="shrink-0 rounded p-1 text-rose-400 hover:bg-rose-500/20"
                                  title="Delete note"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-400">
                          Clinic Pity Tickets
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={ticketDrafts[player.phone] ?? '0'}
                            onChange={(e) =>
                              setTicketDrafts((prev) => ({
                                ...prev,
                                [player.phone]: e.target.value,
                              }))
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyPhone === player.phone}
                            onClick={() => handleSaveTickets(player)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                          >
                            <Save className="w-3.5 h-3.5" />
                            Save
                          </button>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-800/80 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-300">Clinic Drop Warnings</span>
                          <span className="font-semibold text-amber-300">
                            {player.clinic_warnings || 0}
                          </span>
                        </div>
                        {isClinicPlayerBlacklisted(player) && (
                          <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
                            Banned until {formatDateTime(player.clinic_blacklisted_until)}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            disabled={busyPhone === player.phone || (player.clinic_warnings || 0) === 0}
                            onClick={async () => {
                              setBusyPhone(player.phone);
                              try {
                                await store.updatePlayerClinicSanctions(player.phone, {
                                  warnings: Math.max(0, (player.clinic_warnings || 0) - 1),
                                });
                                await onRefresh();
                                onToast(`Decremented clinic warnings for ${player.name}.`);
                              } catch (err) {
                                onToast(err.message || 'Failed to update warnings.', 'error');
                              } finally {
                                setBusyPhone(null);
                              }
                            }}
                            className="flex-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                          >
                            -1 Warn
                          </button>
                          <button
                            type="button"
                            disabled={busyPhone === player.phone}
                            onClick={async () => {
                              setBusyPhone(player.phone);
                              try {
                                await store.updatePlayerClinicSanctions(player.phone, {
                                  warnings: (player.clinic_warnings || 0) + 1,
                                });
                                await onRefresh();
                                onToast(`Added +1 clinic warning for ${player.name}.`);
                              } catch (err) {
                                onToast(err.message || 'Failed to update warnings.', 'error');
                              } finally {
                                setBusyPhone(null);
                              }
                            }}
                            className="flex-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                          >
                            +1 Warn
                          </button>
                          {isClinicPlayerBlacklisted(player) && (
                            <button
                              type="button"
                              disabled={busyPhone === player.phone}
                              onClick={async () => {
                                setBusyPhone(player.phone);
                                try {
                                  await store.updatePlayerClinicSanctions(player.phone, {
                                    blacklistedUntil: null,
                                  });
                                  await onRefresh();
                                  onToast(`Cleared clinic ban for ${player.name}.`);
                                } catch (err) {
                                  onToast(err.message || 'Failed to clear ban.', 'error');
                                } finally {
                                  setBusyPhone(null);
                                }
                              }}
                              className="w-full rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                            >
                              Lift 1-Month Clinic Ban
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-800/80">
                        <button
                          type="button"
                          disabled={busyPhone === player.phone}
                          onClick={() => handleDeletePlayer(player)}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete Player
                        </button>
                      </div>
                    </div>

                    {/* Clinic History */}
                    <div className="md:col-span-3 pt-3 border-t border-slate-800/80 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                          <Calendar className="w-3.5 h-3.5" />
                          Clinic History ({(player.clinic_history || []).length})
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Past attended: {player.attendance_count || 0}
                        </span>
                      </div>

                      {(player.clinic_history || []).length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No clinic sign-ups recorded yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-slate-900/60 overflow-hidden">
                          {player.clinic_history.map((item) => {
                            const badge = historyStatusBadge(item.status, item.waitlist_order);
                            const upcoming = !hasSessionHappened(item.session_date, item.event_time);
                            return (
                              <div
                                key={item.id}
                                className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                  <span className="font-medium text-slate-100">
                                    {item.title}
                                  </span>
                                  <span className="text-slate-400">
                                    {formatSessionDate(item.session_date)}
                                  </span>
                                  {upcoming && (
                                    <span className="rounded-full bg-slate-800 border border-slate-700 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                                      Upcoming
                                    </span>
                                  )}
                                </div>
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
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
