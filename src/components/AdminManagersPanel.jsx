import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  RefreshCw,
  Save,
  Mail,
  Phone,
  UserCheck,
  ClipboardList,
  UserPlus,
  Trash2,
} from 'lucide-react';
import { formatPhone } from '../lib/clinicAlgorithms';
import PlayerSelector from './PlayerSelector';

/**
 * In-app Admin Manager for Clinic or Open Gym admins.
 * Allows existing admins to view authorized admins, update their display name,
 * and link/unlink a player phone number (enabling WhatsApp/SMS admin login).
 */
export default function AdminManagersPanel({
  store,
  scope = 'clinic',
  players = [],
  onToast,
}) {
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState('');

  // Open Gym Scorers state (only used when scope === 'opengym')
  const [scorers, setScorers] = useState([]);
  const [loadingScorers, setLoadingScorers] = useState(false);
  const [selectedNewScorer, setSelectedNewScorer] = useState(null);
  const [scorerBusy, setScorerBusy] = useState(false);

  const scopeLabel = scope === 'opengym' ? 'Open Gym' : 'Clinic';

  const loadScorers = useCallback(async () => {
    if (scope !== 'opengym' || !store.listScorers) return;
    setLoadingScorers(true);
    try {
      const list = await store.listScorers();
      setScorers(list || []);
    } catch (err) {
      onToast(err.message || 'Failed to load scorers.', 'error');
    } finally {
      setLoadingScorers(false);
    }
  }, [scope, store, onToast]);

  useEffect(() => {
    loadScorers();
  }, [loadScorers]);

  const handleAddScorer = async () => {
    if (!selectedNewScorer?.phone) return;
    setScorerBusy(true);
    try {
      await store.addScorer(selectedNewScorer.phone);
      onToast(`Added ${selectedNewScorer.name || formatPhone(selectedNewScorer.phone)} as a scorer.`);
      setSelectedNewScorer(null);
      await loadScorers();
    } catch (err) {
      onToast(err.message || 'Failed to add scorer.', 'error');
    } finally {
      setScorerBusy(false);
    }
  };

  const handleRemoveScorer = async (phone, displayName) => {
    setScorerBusy(true);
    try {
      await store.removeScorer(phone);
      onToast(`Removed ${displayName || formatPhone(phone)} from scorers.`);
      await loadScorers();
    } catch (err) {
      onToast(err.message || 'Failed to remove scorer.', 'error');
    } finally {
      setScorerBusy(false);
    }
  };

  const loadAdmins = useCallback(async () => {
    setLoading(true);
    try {
      const list = await store.listSiteAdmins(scope);
      setAdmins(list);
      const nextDrafts = {};
      for (const adm of list) {
        const linkedPlayer = adm.player_phone
          ? players.find((p) => p.phone === adm.player_phone) || {
              phone: adm.player_phone,
              name: adm.name || formatPhone(adm.player_phone),
            }
          : null;
        nextDrafts[adm.user_id] = {
          name: adm.name || '',
          linkedPlayer,
        };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      onToast(err.message || 'Failed to load admins.', 'error');
    } finally {
      setLoading(false);
    }
  }, [store, scope, players, onToast]);

  useEffect(() => {
    loadAdmins();
  }, [loadAdmins]);

  const handleSave = async (adminRow) => {
    const draft = drafts[adminRow.user_id];
    if (!draft) return;
    setSavingId(adminRow.user_id);
    try {
      const res = await store.updateSiteAdmin(scope, adminRow.user_id, {
        name: draft.name.trim(),
        playerPhone: draft.linkedPlayer?.phone || '',
      });
      if (res && res.ok === false) {
        throw new Error(res.error || 'Could not update admin.');
      }
      onToast(`Updated admin ${draft.name.trim() || adminRow.email}.`);
      await loadAdmins();
    } catch (err) {
      onToast(err.message || 'Failed to save admin.', 'error');
    } finally {
      setSavingId('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-cyan-400" />
            {scopeLabel} Admins ({admins.length})
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Link a player phone number to allow an admin to sign in with WhatsApp or SMS OTP,
            and set the display name shown on coach notes.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAdmins}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {loading && admins.length === 0 ? (
        <div className="flex items-center justify-center py-12 text-slate-400 text-sm">
          <RefreshCw className="w-4 h-4 animate-spin mr-2" />
          Loading admins...
        </div>
      ) : (
        <div className="space-y-3">
          {admins.map((adm) => {
            const draft = drafts[adm.user_id] || { name: adm.name || '', linkedPlayer: null };
            const isSaving = savingId === adm.user_id;
            const hasChanges =
              (draft.name || '').trim() !== (adm.name || '').trim() ||
              (draft.linkedPlayer?.phone || '') !== (adm.player_phone || '');

            return (
              <div
                key={adm.user_id}
                className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
                      <Mail className="w-4 h-4 text-slate-500" />
                      {adm.email || adm.user_id}
                    </span>
                    {adm.player_phone && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                        <Phone className="w-3 h-3" />
                        {formatPhone(adm.player_phone)}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isSaving || !hasChanges}
                    onClick={() => handleSave(adm)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed transition"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {isSaving ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      Display Name
                    </label>
                    <input
                      type="text"
                      value={draft.name}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [adm.user_id]: { ...draft, name: e.target.value },
                        }))
                      }
                      placeholder="e.g. Alex Shi"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      Linked Player Phone (for WhatsApp/SMS Login)
                    </label>
                    <PlayerSelector
                      players={players}
                      value={draft.linkedPlayer}
                      onChange={(selected) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [adm.user_id]: {
                            ...draft,
                            linkedPlayer: selected,
                            name: draft.name || selected?.name || '',
                          },
                        }))
                      }
                      showSkillLevel={false}
                      placeholder="Search player to link..."
                      emptyMessage="No matching player found."
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-4 text-xs text-slate-400 flex items-start gap-2.5">
        <UserCheck className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
        <span>
          To grant admin access to a brand-new user account, add their Supabase Auth User ID to{' '}
          <code className="text-slate-300">
            public.{scope === 'opengym' ? 'opengym_admins' : 'clinic_admins'}
          </code>{' '}
          in Supabase, then link their phone number here.
        </span>
      </div>

      {/* Open Gym Scorers Management */}
      {scope === 'opengym' && (
        <div className="pt-4 space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <ClipboardList className="w-5 h-5 text-emerald-400" />
                  Open Gym Scorers ({scorers.length})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Scorers can open the full-screen live scoreboard on the Open Gym sign-up page
                  to update live game scores. They cannot view ratings, change teams, or set the
                  active matchup.
                </p>
              </div>
              <button
                type="button"
                onClick={loadScorers}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingScorers ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
              <div className="flex-1">
                <label className="block text-xs text-slate-400 mb-1">
                  Add Player as Scorer
                </label>
                <PlayerSelector
                  players={players}
                  value={selectedNewScorer}
                  onChange={setSelectedNewScorer}
                  excludePhones={scorers.map((s) => s.player_phone)}
                  showSkillLevel={false}
                  placeholder="Search player by name or phone..."
                  emptyMessage="No matching player found."
                />
              </div>
              <button
                type="button"
                disabled={scorerBusy || !selectedNewScorer}
                onClick={handleAddScorer}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed transition shrink-0"
              >
                <UserPlus className="w-4 h-4" />
                Add Scorer
              </button>
            </div>

            {scorers.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center border-t border-slate-800/80">
                No scorers added yet. Admins always have scoring access.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80 border-t border-slate-800/80">
                {scorers.map((sc) => {
                  const player = players.find((p) => p.phone === sc.player_phone);
                  const displayName = player?.name || formatPhone(sc.player_phone);
                  return (
                    <div
                      key={sc.player_phone}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="font-semibold text-white truncate">{displayName}</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300">
                          <Phone className="w-3 h-3 text-slate-400" />
                          {formatPhone(sc.player_phone)}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={scorerBusy}
                        onClick={() => handleRemoveScorer(sc.player_phone, displayName)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-40 transition shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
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
}
