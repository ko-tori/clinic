import React, { useEffect } from 'react';
import {
  X,
  Phone,
  Award,
  Ticket,
  AlertTriangle,
  Calendar,
  StickyNote,
  Scale,
  Ban,
  MessageSquareText,
  User,
  EyeOff,
} from 'lucide-react';
import { formatPhone, formatSessionDate, playerLotteryWeight } from '../lib/clinicAlgorithms';

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];

export default function AdminPlayerProfileModal({
  player,
  scope = 'clinic', // 'clinic' | 'opengym'
  onClose,
}) {
  useEffect(() => {
    if (!player) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [player, onClose]);

  if (!player) return null;

  const rankedPositions =
    Array.isArray(player.preferred_positions) && player.preferred_positions.length > 0
      ? player.preferred_positions
      : player.preferred_position
        ? [player.preferred_position]
        : [];

  const isBlacklisted =
    Boolean(player.blacklisted_until) &&
    new Date(player.blacklisted_until).getTime() > Date.now();

  const profileNotes = Array.isArray(player.profile_notes) ? player.profile_notes : [];
  const clinicHistory = Array.isArray(player.clinic_history) ? player.clinic_history : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${player.name || 'Player'} Profile`}
    >
      <div
        className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-800 bg-slate-900/95 backdrop-blur px-5 py-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
              <User className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-white truncate">
                  {player.name || 'Unnamed Player'}
                </h2>
                {player.skill_level && (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                      player.skill_level === 'Intermediate'
                        ? 'bg-violet-500/15 border-violet-500/35 text-violet-200'
                        : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                    }`}
                  >
                    {player.skill_level}
                  </span>
                )}
                {player.skill_tier && (
                  <span
                    title="Hidden skill tier (admin-only)"
                    className="inline-flex items-center gap-1 rounded-full border border-fuchsia-500/35 bg-fuchsia-500/15 px-2 py-0.5 text-[11px] font-semibold text-fuchsia-200"
                  >
                    <EyeOff className="w-3 h-3 opacity-80" />
                    {player.skill_tier}
                  </span>
                )}
              </div>
              {player.phone && (
                <div className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-slate-400">
                  <Phone className="w-3 h-3" />
                  <span>{formatPhone(player.phone)}</span>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close player profile"
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white hover:bg-slate-700 transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {isBlacklisted && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-center gap-2">
              <Ban className="w-4 h-4 shrink-0 text-rose-400" />
              <span>
                Open Gym blacklisted until{' '}
                <strong>{formatSessionDate(String(player.blacklisted_until).slice(0, 10))}</strong>
              </span>
            </div>
          )}

          {/* Key Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] text-slate-400">
                {scope === 'opengym' ? 'Open Gyms Attended' : 'Clinics Attended'}
              </div>
              <div className="mt-0.5 text-lg font-bold text-white tabular-nums">
                {player.attendance_count ?? 0}
              </div>
            </div>

            {scope === 'opengym' ? (
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Scale className="w-3 h-3 text-cyan-400" />
                  Hidden Rating
                </div>
                <div className="mt-0.5 text-lg font-bold text-cyan-300 tabular-nums">
                  {player.rating != null ? Number(player.rating).toFixed(1) : '1400.0'}
                </div>
                <div className="text-[10px] text-slate-500">
                  {player.matches_played ?? 0}{' '}
                  {(player.matches_played ?? 0) === 1 ? 'match' : 'matches'}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Ticket className="w-3 h-3 text-cyan-400" />
                  Pity / Weight
                </div>
                <div className="mt-0.5 text-lg font-bold text-cyan-300 tabular-nums">
                  {playerLotteryWeight(player.extra_tickets || 0)}x
                </div>
                <div className="text-[10px] text-slate-500">
                  {player.extra_tickets || 0} pity tickets
                </div>
              </div>
            )}

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] text-slate-400 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 text-amber-400" />
                OG Warnings
              </div>
              <div
                className={`mt-0.5 text-lg font-bold tabular-nums ${
                  (player.late_withdrawal_warnings || 0) >= 2
                    ? 'text-rose-300'
                    : (player.late_withdrawal_warnings || 0) === 1
                      ? 'text-amber-300'
                      : 'text-slate-200'
                }`}
              >
                {player.late_withdrawal_warnings || 0}
              </div>
              {scope === 'opengym' && (
                <div className="text-[10px] text-slate-500">
                  {player.extra_tickets || 0} pity tickets
                </div>
              )}
            </div>
          </div>

          {/* Ranked Preferred Positions */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Preferred Positions
            </div>
            {rankedPositions.length === 0 ? (
              <p className="text-xs text-slate-500">No position preference set.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {rankedPositions.map((pos, idx) => (
                  <span
                    key={pos}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-semibold ${
                      idx === 0
                        ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                        : 'bg-slate-900 border-slate-700 text-slate-300'
                    }`}
                  >
                    <span className="text-[10px] opacity-75">
                      {ORDINALS[idx] || `#${idx + 1}`}
                    </span>
                    {pos}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Volleyball Background / Intake Info */}
          {(player.self_reported_skill || player.heard_about_clinic) && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-emerald-400" />
                Volleyball Background
              </div>
              {player.self_reported_skill && (
                <div className="text-xs">
                  <span className="text-slate-400">Self-reported skill: </span>
                  <span className="text-cyan-200 font-medium">{player.self_reported_skill}</span>
                </div>
              )}
              {player.heard_about_clinic && (
                <div className="text-xs">
                  <span className="text-slate-400">Heard about clinic via: </span>
                  <span className="text-slate-200 font-medium">{player.heard_about_clinic}</span>
                </div>
              )}
            </div>
          )}

          {/* Private Admin Notes */}
          {player.notes?.trim() && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <StickyNote className="w-3.5 h-3.5" />
                Private Admin Notes
              </div>
              <p className="text-xs text-slate-200 whitespace-pre-wrap">{player.notes}</p>
            </div>
          )}

          {/* Coach Feedback / Profile Notes (Clinic) */}
          {profileNotes.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <MessageSquareText className="w-3.5 h-3.5 text-cyan-400" />
                Coach Profile Notes ({profileNotes.length})
              </div>
              <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                {profileNotes.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-2 text-xs"
                  >
                    <p className="text-slate-200 whitespace-pre-wrap">{n.note}</p>
                    <div className="mt-1 text-[10px] text-slate-500">
                      {n.author_name || 'Coach'}
                      {n.created_at ? ` · ${formatSessionDate(String(n.created_at).slice(0, 10))}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent Clinic History */}
          {clinicHistory.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-emerald-400" />
                Recent Clinic History ({clinicHistory.length})
              </div>
              <div className="divide-y divide-slate-800/70 max-h-44 overflow-y-auto pr-1">
                {clinicHistory.slice(0, 10).map((h) => (
                  <div
                    key={h.id}
                    className="py-1.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="text-slate-200 font-medium truncate">{h.title}</div>
                      {h.session_date && (
                        <div className="text-[10px] text-slate-500">
                          {formatSessionDate(h.session_date)} · {h.level}
                        </div>
                      )}
                    </div>
                    <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-slate-300 capitalize shrink-0">
                      {h.is_host ? 'Host' : h.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
