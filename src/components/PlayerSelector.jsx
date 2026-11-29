import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Search, UserCheck } from 'lucide-react';
import { formatPhone, normalizePhone } from '../lib/clinicAlgorithms';
import PlayerChip from './PlayerChip';

/**
 * Searchable player selector (by name or phone number) that renders selected
 * players as PlayerChip pills (name only, phone tooltip on hover).
 *
 * Props:
 * - players: Array<{ phone: string, name: string, skill_level?: string }>
 * - multiple?: boolean (default false)
 * - value: single player object | null (when !multiple) OR array of player objects (when multiple)
 * - onChange: (nextValue) => void
 * - maxSelected?: number (for multiple mode)
 * - excludePhones?: string[] | Set<string>
 * - placeholder?: string
 * - showSkillLevel?: boolean (default true)
 * - emptyMessage?: string
 */
function playerKey(p) {
  if (!p) return '';
  return normalizePhone(p.phone) || p.player_token || p.name || '';
}

function playerDisplayPhone(p) {
  if (!p) return '';
  return p.display_phone || (p.phone ? formatPhone(p.phone) : '');
}

export default function PlayerSelector({
  players = [],
  multiple = false,
  value = null,
  onChange,
  maxSelected,
  excludePhones,
  placeholder = 'Search player by name or phone...',
  showSkillLevel = true,
  emptyMessage = 'No matching players found.',
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  const selectedList = useMemo(() => {
    if (multiple) return Array.isArray(value) ? value : [];
    return value ? [value] : [];
  }, [multiple, value]);

  const excludedSet = useMemo(() => {
    const s = new Set();
    for (const p of selectedList) {
      const ph = normalizePhone(p.phone);
      if (ph) s.add(ph);
      if (p.player_token) s.add(p.player_token);
    }
    if (excludePhones) {
      for (const ph of excludePhones) {
        const norm = normalizePhone(ph);
        if (norm) s.add(norm);
      }
    }
    return s;
  }, [selectedList, excludePhones]);

  const atLimit = multiple && maxSelected != null && selectedList.length >= maxSelected;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qDigits = normalizePhone(q);

    return players
      .filter((p) => {
        const ph = normalizePhone(p.phone);
        if (ph && excludedSet.has(ph)) return false;
        if (p.player_token && excludedSet.has(p.player_token)) return false;
        return true;
      })
      .filter((p) => {
        if (!q) return true;
        const nameMatch = (p.name || '').toLowerCase().includes(q);
        const rawPhone = p.phone || '';
        const dispPhone = (p.display_phone || '').toLowerCase();
        const last4 = p.last4 || '';
        const phoneMatch =
          rawPhone.includes(q) ||
          dispPhone.includes(q) ||
          (qDigits.length > 0 && rawPhone && normalizePhone(rawPhone).includes(qDigits)) ||
          (qDigits.length > 0 &&
            last4 &&
            (last4.includes(qDigits) || (qDigits.length >= 4 && qDigits.endsWith(last4))));
        return nameMatch || phoneMatch;
      })
      .slice(0, 30);
  }, [players, excludedSet, query]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleSelect = (player) => {
    if (multiple) {
      if (atLimit) return;
      onChange([...selectedList, player]);
      setQuery('');
    } else {
      onChange(player);
      setQuery('');
      setOpen(false);
    }
  };

  const handleRemove = (player) => {
    if (multiple) {
      const targetKey = playerKey(player);
      onChange(selectedList.filter((p) => playerKey(p) !== targetKey));
    } else {
      onChange(null);
    }
  };

  return (
    <div ref={containerRef} className="space-y-2">
      {/* Selected Player Chips */}
      {selectedList.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {selectedList.map((player) => (
            <PlayerChip
              key={playerKey(player)}
              player={player}
              onRemove={handleRemove}
            />
          ))}
        </div>
      )}

      {/* Search Input (hidden when single-select already has a value or multi-select hits limit) */}
      {(!atLimit && (multiple || selectedList.length === 0)) && (
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
            }}
            placeholder={placeholder}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
          />

          {open && (
            <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-700 bg-slate-950 shadow-2xl z-40 divide-y divide-slate-800/70">
              {filtered.length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-slate-500">{emptyMessage}</div>
              ) : (
                filtered.map((p) => (
                  <button
                    key={playerKey(p)}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelect(p)}
                    className="w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 hover:bg-slate-800/80 transition"
                  >
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-medium text-white truncate">
                        {p.name}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {playerDisplayPhone(p)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {showSkillLevel && p.skill_level && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
                            p.skill_level === 'Intermediate'
                              ? 'bg-violet-500/15 border-violet-500/30 text-violet-300'
                              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                          }`}
                        >
                          {p.skill_level}
                        </span>
                      )}
                      <UserCheck className="w-3.5 h-3.5 text-slate-500" />
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
