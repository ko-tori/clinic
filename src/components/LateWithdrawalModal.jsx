import React from 'react';
import { AlertTriangle, ShieldAlert, X } from 'lucide-react';

/**
 * Confirmation modal shown when a player attempts to withdraw after sign-ups have closed.
 * Displays each affected player's current warning count and whether anyone will be
 * automatically blacklisted for 4 weeks (after 2 warnings, i.e. 3rd+ late withdrawal).
 */
export default function LateWithdrawalModal({
  open,
  sessionTitle,
  isGroup = false,
  affectedPlayers = [],
  busy = false,
  onCancel,
  onConfirm,
  blacklistThreshold = 2,
  banDurationLabel = '4-week',
  banNoun = 'blacklist',
  subtitleText = null,
  cutoffLabel = 'after sign-ups close',
}) {
  if (!open) return null;

  const willBlacklist = affectedPlayers.filter(
    (p) => (p.late_withdrawal_warnings ?? 0) >= blacklistThreshold
  );
  const hasBlacklist = willBlacklist.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3 sm:p-4 pt-safe pb-safe"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain rounded-2xl border bg-slate-900 p-5 sm:p-6 shadow-2xl space-y-4 ${
          hasBlacklist ? 'border-rose-500/50' : 'border-amber-500/45'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                hasBlacklist
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-400'
              }`}
            >
              {hasBlacklist ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-white">
                {hasBlacklist
                  ? `Automatic ${banDurationLabel} ${banNoun === 'blacklist' ? 'Blacklist' : 'Ban'} Warning`
                  : 'Late Withdrawal Warning'}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {subtitleText || (
                  <>
                    Sign-ups for <strong className="text-slate-200">{sessionTitle}</strong> have
                    already closed.
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg p-1 text-slate-400 hover:text-white hover:bg-slate-800 transition"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
          Withdrawing {cutoffLabel} adds <strong className="text-amber-300">+1 warning</strong>{' '}
          {isGroup ? 'to each player in your group' : 'to your profile'}. After{' '}
          {blacklistThreshold} {blacklistThreshold === 1 ? 'warning' : 'warnings'}, withdrawing
          triggers an automatic{' '}
          <strong className="text-rose-300">
            {banDurationLabel} {banNoun}
          </strong>{' '}
          (warnings do not reset).
        </p>

        {/* Per-player warning breakdown */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 divide-y divide-slate-800/80 overflow-hidden">
          {affectedPlayers.map((p, idx) => {
            const current = p.late_withdrawal_warnings ?? 0;
            const next = current + 1;
            const triggersBlacklist = current >= blacklistThreshold;
            return (
              <div
                key={p.phone || p.name || idx}
                className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <span className="font-semibold text-white">
                  {p.name}
                  {p.is_me && <span className="text-slate-400 font-normal"> (You)</span>}
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">
                    {current} →{' '}
                    <strong className={triggersBlacklist ? 'text-rose-300' : 'text-amber-300'}>
                      {next} {next === 1 ? 'warning' : 'warnings'}
                    </strong>
                  </span>
                  {triggersBlacklist && (
                    <span className="rounded-full bg-rose-500/20 border border-rose-500/45 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                      {banDurationLabel} {banNoun === 'blacklist' ? 'Blacklist' : 'Ban'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Blacklist summary callout */}
        {hasBlacklist ? (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>
              <strong>
                {willBlacklist.map((p) => p.name).join(', ')}
              </strong>{' '}
              will be automatically placed on a <strong>{banDurationLabel} {banNoun}</strong> if
              you confirm this withdrawal.
            </span>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-800 bg-slate-950/50 px-3.5 py-2 text-xs text-slate-400">
            No one will be banned from this withdrawal.
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
          >
            Keep Sign-Up
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 transition ${
              hasBlacklist
                ? 'bg-rose-600 hover:bg-rose-500'
                : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
            }`}
          >
            {busy
              ? 'Withdrawing...'
              : isGroup
                ? `Confirm Group Withdrawal (${affectedPlayers.length})`
                : 'Confirm Withdrawal'}
          </button>
        </div>
      </div>
    </div>
  );
}
