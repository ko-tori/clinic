import React, { useState, useMemo } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  MessageSquareText,
  Clock,
  Phone,
  Award,
  Send,
  Calendar,
} from 'lucide-react';
import { formatDateTime, formatPhone } from '../../lib/clinicAlgorithms';

export default function ClinicAdminPromotionsTab({
  store,
  requests = [],
  onRefresh,
  onToast,
}) {
  const [noteDrafts, setNoteDrafts] = useState({});
  const [busyId, setBusyId] = useState('');

  const { pending, reviewed } = useMemo(() => {
    return {
      pending: requests.filter((r) => r.status === 'pending'),
      reviewed: requests.filter((r) => r.status !== 'pending'),
    };
  }, [requests]);

  const handleReview = async (req, action) => {
    const note = (noteDrafts[req.id] || '').trim();
    if (action === 'respond' && !note) {
      onToast('Please enter a profile note before responding.', 'error');
      return;
    }

    setBusyId(req.id);
    try {
      const res = await store.reviewPromotionRequest(req.id, action, note);
      if (!res?.ok) {
        throw new Error(res?.error || 'Could not process request.');
      }
      setNoteDrafts((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      await onRefresh();
      onToast(
        action === 'approve'
          ? `Promoted ${req.player?.name || 'player'} to Intermediate!`
          : `Sent profile note to ${req.player?.name || 'player'}.`
      );
    } catch (err) {
      onToast(err.message || 'Action failed.', 'error');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Pending Requests */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <ArrowUpCircle className="w-5 h-5 text-violet-400" />
              Pending Promotion Requests ({pending.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Accept to promote a Beginner player to Intermediate, or respond with a coach note
              that appears on their profile.
            </p>
          </div>
        </div>

        {pending.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-8 text-center text-sm text-slate-500">
            No pending promotion requests right now.
          </div>
        ) : (
          <div className="space-y-4">
            {pending.map((req) => {
              const player = req.player || {};
              const isBusy = busyId === req.id;
              const draft = noteDrafts[req.id] || '';
              const recentNotes = (player.profile_notes || []).slice(0, 3);

              return (
                <div
                  key={req.id}
                  className="rounded-2xl border border-violet-500/30 bg-slate-950/70 p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-bold text-white">
                          {player.name || 'Unknown Player'}
                        </span>
                        <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                          {player.skill_level || 'Beginner'}
                        </span>
                        {player.preferred_position && (
                          <span className="rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                            {player.preferred_position}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-slate-500" />
                          {formatPhone(req.player_phone)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-500" />
                          {player.attendance_count || 0} clinic
                          {(player.attendance_count || 0) === 1 ? '' : 's'} attended
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-500" />
                          Requested {formatDateTime(req.created_at)}
                        </span>
                      </div>
                    </div>

                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/35 px-2.5 py-1 text-xs font-semibold text-amber-300">
                      <Clock className="w-3.5 h-3.5" />
                      Pending
                    </span>
                  </div>

                  {req.player_note && (
                    <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-3.5 py-2.5 text-xs text-slate-200">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-1">
                        Player Note
                      </span>
                      <p className="whitespace-pre-wrap leading-relaxed">{req.player_note}</p>
                    </div>
                  )}

                  {recentNotes.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <MessageSquareText className="w-3.5 h-3.5 text-cyan-400" />
                        Existing Coach Notes ({player.profile_notes.length})
                      </div>
                      <div className="space-y-1.5">
                        {recentNotes.map((n) => (
                          <div
                            key={n.id}
                            className="rounded-lg border border-slate-800/80 bg-slate-900/50 px-3 py-2 text-xs text-slate-300"
                          >
                            <p className="whitespace-pre-wrap">{n.note}</p>
                            <span className="text-[10px] text-slate-500 block mt-0.5">
                              {formatDateTime(n.created_at)}
                              {n.author_name ? ` · ${n.author_name}` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Admin Feedback & Actions */}
                  <div className="pt-2 border-t border-slate-800/80 space-y-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        Profile Note / Feedback{' '}
                        <span className="text-slate-500">
                          (required to respond, optional if accepting)
                        </span>
                      </label>
                      <textarea
                        rows={2}
                        value={draft}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="e.g. Great progress on passing! Work on consistent serve receive and we'll revisit next month."
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isBusy || !draft.trim()}
                        onClick={() => handleReview(req, 'respond')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40 disabled:cursor-not-allowed transition"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {isBusy ? 'Saving...' : 'Respond with Profile Note'}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleReview(req, 'approve')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
                      >
                        <Award className="w-3.5 h-3.5" />
                        {isBusy ? 'Promoting...' : 'Accept & Promote to Intermediate'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Reviewed Requests History */}
      {reviewed.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-300">
            Reviewed Requests ({reviewed.length})
          </h3>
          <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/50 overflow-hidden">
            {reviewed.map((req) => (
              <div
                key={req.id}
                className="p-3.5 flex flex-wrap items-start justify-between gap-3 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white">
                      {req.player?.name || 'Unknown'}
                    </span>
                    <span className="text-slate-400">{formatPhone(req.player_phone)}</span>
                    {req.reviewed_at && (
                      <span className="text-slate-500">
                        · Reviewed {formatDateTime(req.reviewed_at)}
                        {req.reviewed_by_name ? ` by ${req.reviewed_by_name}` : ''}
                      </span>
                    )}
                  </div>
                  {req.admin_response && (
                    <p className="text-slate-300 whitespace-pre-wrap">
                      Note: {req.admin_response}
                    </p>
                  )}
                </div>

                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold shrink-0 ${
                    req.status === 'approved'
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
                  }`}
                >
                  {req.status === 'approved' ? (
                    <>
                      <CheckCircle2 className="w-3 h-3" />
                      Promoted
                    </>
                  ) : (
                    <>
                      <MessageSquareText className="w-3 h-3" />
                      Responded
                    </>
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
