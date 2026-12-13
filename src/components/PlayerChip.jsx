import React, { useState, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { formatPhone } from '../lib/clinicAlgorithms';

/**
 * Displays a player's name as a compact chip with their formatted phone number
 * shown in a tooltip on hover (desktop) or tap (mobile/touch).
 */
export default function PlayerChip({
  player,
  onRemove,
  className = '',
}) {
  const [tappedOpen, setTappedOpen] = useState(false);
  const chipRef = useRef(null);

  useEffect(() => {
    if (!tappedOpen) return undefined;
    const onPointerDown = (e) => {
      if (chipRef.current && !chipRef.current.contains(e.target)) {
        setTappedOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [tappedOpen]);

  if (!player) return null;
  const formattedPhone =
    player.display_phone || (player.phone ? formatPhone(player.phone) : '');

  return (
    <span
      ref={chipRef}
      onClick={() => {
        if (formattedPhone) setTappedOpen((v) => !v);
      }}
      className={`group relative inline-flex items-center gap-1.5 rounded-full border border-cyan-500/35 bg-cyan-500/15 px-3 py-1 text-xs font-semibold text-cyan-100 select-none ${
        formattedPhone ? 'cursor-pointer' : ''
      } ${className}`}
      title={formattedPhone}
    >
      <span>{player.name}</span>

      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove(player);
          }}
          className="rounded-full p-1 -mr-1 text-cyan-300/80 hover:bg-cyan-500/30 hover:text-white transition"
          aria-label={`Remove ${player.name}`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {/* Hover (desktop) & tap (touch) tooltip showing formatted phone number */}
      {formattedPhone && (
        <span
          role="tooltip"
          className={`pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-200 shadow-xl transition duration-150 z-40 ${
            tappedOpen
              ? 'opacity-100 scale-100'
              : 'opacity-0 scale-95 group-hover:opacity-100 group-hover:scale-100'
          }`}
        >
          {formattedPhone}
        </span>
      )}
    </span>
  );
}
