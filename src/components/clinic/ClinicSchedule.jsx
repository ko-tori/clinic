import React, { useMemo } from 'react';
import { Clock, ListOrdered } from 'lucide-react';

export const DEFAULT_CLINIC_SCHEDULE_TEMPLATE = [
  '9am - doors open, set up net',
  '9:15am - dynamic stretching, talk, discussion groups',
  '9:45am - warm up',
  '',
  '1pm - end',
].join('\n');

const TIME_DASH_RE =
  /^(\d{1,2}(?::\d{2})?\s*(?:am|pm)?(?:\s*[-–—]\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?)\s*[-–—]\s*(.+)$/i;
const TIME_COLON_RE = /^(\d{1,2}(?::\d{2})?\s*(?:am|pm))\s*:\s*(.+)$/i;

export function parseClinicSchedule(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];

  const rawLines = rawText.split(/\r?\n/);

  // Trim leading and trailing blank lines
  let start = 0;
  let end = rawLines.length - 1;
  while (start <= end && !rawLines[start].trim()) start += 1;
  while (end >= start && !rawLines[end].trim()) end -= 1;

  if (start > end) return [];

  const entries = [];
  let prevWasGap = false;

  for (let i = start; i <= end; i += 1) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) {
      if (!prevWasGap) {
        entries.push({ type: 'gap', key: `gap-${i}` });
        prevWasGap = true;
      }
      continue;
    }

    prevWasGap = false;
    const match = trimmed.match(TIME_DASH_RE) || trimmed.match(TIME_COLON_RE);
    if (match) {
      entries.push({
        type: 'item',
        key: `item-${i}`,
        time: match[1].trim(),
        description: match[2].trim(),
        raw: trimmed,
      });
    } else {
      entries.push({
        type: 'item',
        key: `item-${i}`,
        time: null,
        description: trimmed,
        raw: trimmed,
      });
    }
  }

  return entries;
}

export default function ClinicSchedule({
  schedule,
  compact = false,
  title = 'Clinic Schedule',
}) {
  const entries = useMemo(() => parseClinicSchedule(schedule), [schedule]);

  const itemIndices = useMemo(() => {
    const indices = [];
    entries.forEach((entry, idx) => {
      if (entry.type === 'item') indices.push(idx);
    });
    return indices;
  }, [entries]);

  if (itemIndices.length === 0) return null;

  const firstItemIdx = itemIndices[0];
  const lastItemIdx = itemIndices[itemIndices.length - 1];

  const timelineContent = (
    <div className="relative space-y-2">
      {entries.map((entry, idx) => {
        if (entry.type === 'gap') {
          return (
            <div
              key={entry.key}
              aria-hidden="true"
              className="flex items-center gap-3 py-1 pl-[11px]"
            >
              <div className="h-5 border-l-2 border-dashed border-slate-700/80" />
              <div className="flex-1 border-t border-dashed border-slate-800/90" />
            </div>
          );
        }

        const isFirst = idx === firstItemIdx;
        const isLast = idx === lastItemIdx && itemIndices.length > 1;
        const nextEntry = entries[idx + 1];
        const hasLineBelow = idx < lastItemIdx && nextEntry?.type !== 'gap';

        const dotClasses = isFirst
          ? 'bg-emerald-400 ring-emerald-400/25'
          : isLast
            ? 'bg-violet-400 ring-violet-400/25'
            : entry.time
              ? 'bg-cyan-400 ring-cyan-400/25'
              : 'bg-slate-400 ring-slate-400/20';

        const pillClasses = isFirst
          ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-200'
          : isLast
            ? 'border-violet-500/35 bg-violet-500/15 text-violet-200'
            : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-200';

        return (
          <div key={entry.key} className="relative flex items-stretch gap-3">
            {/* Timeline rail & dot */}
            <div className="relative flex flex-col items-center w-6 shrink-0 pt-2.5">
              <span className={`w-2.5 h-2.5 rounded-full ring-4 shrink-0 z-10 ${dotClasses}`} />
              {hasLineBelow && (
                <span
                  aria-hidden="true"
                  className="w-px flex-1 bg-gradient-to-b from-slate-700 to-slate-800 mt-1 -mb-2.5"
                />
              )}
            </div>

            {/* Row card */}
            <div className="flex-1 min-w-0 rounded-xl border border-slate-800/90 bg-slate-950/65 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3">
              {entry.time && (
                <span
                  className={`inline-flex items-center gap-1 self-start sm:self-center shrink-0 rounded-lg border px-2.5 py-0.5 text-xs font-bold tabular-nums ${pillClasses}`}
                >
                  <Clock className="w-3 h-3 opacity-80" />
                  {entry.time}
                </span>
              )}
              <span
                className={`text-sm leading-snug ${
                  entry.time
                    ? 'text-slate-100 font-medium'
                    : 'text-slate-300 italic'
                }`}
              >
                {entry.description}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );

  if (compact) {
    return timelineContent;
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6 shadow-xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
          <ListOrdered className="w-5 h-5 text-cyan-400" />
          {title}
        </h2>
        <span className="text-[11px] font-medium text-slate-400">
          {itemIndices.length} {itemIndices.length === 1 ? 'item' : 'items'}
        </span>
      </div>

      {timelineContent}
    </div>
  );
}
