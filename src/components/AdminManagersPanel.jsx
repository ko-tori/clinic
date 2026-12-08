import React, { useState, useEffect, useCallback } from 'react';
import { ShieldCheck, RefreshCw, Save, Mail, Phone, UserCheck } from 'lucide-react';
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

  const scopeLabel = scope === 'opengym' ? 'Open Gym' : 'Clinic';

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
    </div>
  );
}
