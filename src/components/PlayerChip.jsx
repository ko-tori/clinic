import React from 'react';
import { X } from 'lucide-react';
import { formatPhone } from '../lib/clinicAlgorithms';

/**
 * Displays a player's name as a compact chip with their formatted phone number
 * shown in a tooltip on hover.
 */
export default function PlayerChip({
  player,
  onRemove,
  className = '',
}) {
  if (!player) return null;
  const formattedPhone =
    player.display_phone || (player.phone ? formatPhone(player.phone) : '');

  return (
    <span
      className={`group relative inline-flex items-center gap-1.5 rounded-full border border-cyan-500/35 bg-cyan-500/15 px-3 py-1 text-xs font-semibold text-cyan-100 select-none ${className}`}
      title={formattedPhone}
    >
      <span>{player.name}</span>

      {onRemove && (
        <button
          type="button"
          onClick={() => onRemove(player)}
          className="rounded-full p-0.5 text-cyan-300/80 hover:bg-cyan-500/30 hover:text-white transition"
          aria-label={`Remove ${player.name}`}
        >
          <X className="w-3 h-3" />
        </button>
      )}

      {/* Custom hover tooltip showing formatted phone number */}
      {formattedPhone && (
        <span
          role="tooltip"
          className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-200 shadow-xl opacity-0 scale-95 transition duration-150 group-hover:opacity-100 group-hover:scale-100 z-40"
        >
          {formattedPhone}
        </span>
      )}
    </span>
  );
}
