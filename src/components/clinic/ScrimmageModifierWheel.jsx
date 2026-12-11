import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  Disc3,
  Eye,
  Flame,
  History,
  Lock,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { formatSessionDate } from '../../lib/clinicAlgorithms';

const STORAGE_KEY = 'ccuc_clinic_modifier_wheel_v1';

const DEFAULT_MODIFIERS = [
  {
    id: 'three-contact',
    title: '3-Contact Only',
    description: 'Points only count when your team uses all 3 contacts (pass → set → attack/down ball).',
    level: 'All',
    color: '#10b981',
    enabled: true,
  },
  {
    id: 'back-row-bonus',
    title: 'Back-Row Bonus (+2)',
    description: 'Clean back-row attacks (pipe or D) that win the rally are worth 2 points.',
    level: 'Intermediate',
    color: '#06b6d4',
    enabled: true,
  },
  {
    id: 'no-tipping',
    title: 'No Tipping',
    description: 'Swings or controlled roll shots only—open-hand tips award the point to the opponent.',
    level: 'Intermediate',
    color: '#8b5cf6',
    enabled: true,
  },
  {
    id: 'call-every-ball',
    title: 'Call Every Ball',
    description: 'Every player must call out loud before contacting the ball. Silent contact = opponent point.',
    level: 'All',
    color: '#f59e0b',
    enabled: true,
  },
  {
    id: 'free-ball-bonus',
    title: 'Free Ball Bonus',
    description: 'After winning a rally, coach immediately tosses a bonus free ball—convert cleanly for +1.',
    level: 'All',
    color: '#ec4899',
    enabled: true,
  },
  {
    id: 'zone-snipers',
    title: 'Zone 1 & 5 Snipers',
    description: 'Serves targeted cleanly into deep Zone 1 or Zone 5 that force an out-of-system pass earn +1.',
    level: 'All',
    color: '#3b82f6',
    enabled: true,
  },
  {
    id: 'cover-or-bust',
    title: 'Cover Reward (+2)',
    description: 'Covering a blocked attack and winning the rally is worth 2 points.',
    level: 'Intermediate',
    color: '#14b8a6',
    enabled: true,
  },
  {
    id: 'bump-set-only',
    title: 'Bump-Set Only',
    description: 'All second contacts must be forearm passes/bump sets (great for out-of-system control).',
    level: 'Beginner',
    color: '#f97316',
    enabled: true,
  },
  {
    id: 'upgrade-only',
    title: 'Upgrade Only',
    description: 'No downgrading plays: a perfect pass must turn into a hittable set and controlled attack.',
    level: 'All',
    color: '#a855f7',
    enabled: true,
  },
  {
    id: 'middle-madness',
    title: 'Middle Madness (+2)',
    description: 'Kills from the middle (1-ball, 31, or slide) are worth 2 points.',
    level: 'Intermediate',
    color: '#eab308',
    enabled: true,
  },
];

const CUSTOM_COLORS = ['#22d3ee', '#34d399', '#fbbf24', '#f472b6', '#a78bfa', '#fb7185'];

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeWedge(cx, cy, r, startAngle, endAngle) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y} Z`;
}

function loadSavedState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.modifiers)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export default function ScrimmageModifierWheel({
  isClinicRunning = false,
  isAdmin = false,
  clinicSession = null,
  onNavigate,
  routeHref,
}) {
  const canEdit = Boolean(isClinicRunning && isAdmin);
  const saved = useMemo(() => loadSavedState(), []);

  const [modifiers, setModifiers] = useState(() => saved?.modifiers || DEFAULT_MODIFIERS);
  const [levelFilter, setLevelFilter] = useState(() => saved?.levelFilter || 'All');
  const [activeModifier, setActiveModifier] = useState(() => saved?.activeModifier || null);
  const [history, setHistory] = useState(() => saved?.history || []);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);

  // Admin custom modifier form
  const [customTitle, setCustomTitle] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customLevel, setCustomLevel] = useState('All');

  const channelRef = useRef(null);
  const spinTimerRef = useRef(null);
  const latestStateRef = useRef({ modifiers, levelFilter, activeModifier, history });

  useEffect(() => {
    latestStateRef.current = { modifiers, levelFilter, activeModifier, history };
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ modifiers, levelFilter, activeModifier, history })
      );
    } catch {
      // ignore storage errors
    }
  }, [modifiers, levelFilter, activeModifier, history]);

  // Live Supabase broadcast channel so viewers see admin spins in realtime
  useEffect(() => {
    const channel = supabase.channel('ccuc-clinic-modifier-wheel', {
      config: { broadcast: { self: false } },
    });

    channel
      .on('broadcast', { event: 'wheel_spin' }, ({ payload }) => {
        if (!payload) return;
        if (Array.isArray(payload.modifiers)) setModifiers(payload.modifiers);
        if (payload.levelFilter) setLevelFilter(payload.levelFilter);
        if (typeof payload.targetRotation === 'number') {
          setIsSpinning(true);
          setRotationDeg(payload.targetRotation);
          if (spinTimerRef.current) clearTimeout(spinTimerRef.current);
          spinTimerRef.current = setTimeout(() => {
            setIsSpinning(false);
            if (payload.winner) {
              setActiveModifier(payload.winner);
              setHistory((prev) => [
                { ...payload.winner, spunAt: payload.spunAt || new Date().toISOString() },
                ...prev.slice(0, 9),
              ]);
            }
          }, 4100);
        }
      })
      .on('broadcast', { event: 'wheel_state' }, ({ payload }) => {
        if (!payload) return;
        if (Array.isArray(payload.modifiers)) setModifiers(payload.modifiers);
        if (payload.levelFilter) setLevelFilter(payload.levelFilter);
        if ('activeModifier' in payload) setActiveModifier(payload.activeModifier);
        if (Array.isArray(payload.history)) setHistory(payload.history);
      })
      .on('broadcast', { event: 'request_state' }, () => {
        if (!canEdit) return;
        channel.send({
          type: 'broadcast',
          event: 'wheel_state',
          payload: latestStateRef.current,
        });
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' && !canEdit) {
          channel.send({ type: 'broadcast', event: 'request_state', payload: {} });
        }
      });

    channelRef.current = channel;
    return () => {
      if (spinTimerRef.current) clearTimeout(spinTimerRef.current);
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [canEdit]);

  const broadcastState = (nextState) => {
    if (!canEdit || !channelRef.current) return;
    channelRef.current.send({
      type: 'broadcast',
      event: 'wheel_state',
      payload: nextState,
    });
  };

  const activeSlices = useMemo(() => {
    return modifiers.filter((m) => {
      if (!m.enabled) return false;
      if (levelFilter === 'All') return true;
      return m.level === 'All' || m.level === levelFilter;
    });
  }, [modifiers, levelFilter]);

  const handleSpin = () => {
    if (!canEdit || isSpinning || activeSlices.length < 2) return;

    const winnerIdx = Math.floor(Math.random() * activeSlices.length);
    const winner = activeSlices[winnerIdx];
    const sliceAngle = 360 / activeSlices.length;
    // Center of the chosen slice in wheel coordinates (0 deg = top)
    const sliceCenterDeg = winnerIdx * sliceAngle + sliceAngle / 2;
    // Rotate wheel clockwise so sliceCenterDeg lands under top pointer (0 deg)
    const normalizedCurrent = ((rotationDeg % 360) + 360) % 360;
    const neededMod = (360 - sliceCenterDeg - normalizedCurrent + 360) % 360;
    const extraSpins = (5 + Math.floor(Math.random() * 3)) * 360;
    const jitter = (Math.random() - 0.5) * Math.min(sliceAngle * 0.45, 10);
    const targetRotation = rotationDeg + extraSpins + neededMod + jitter;
    const spunAt = new Date().toISOString();

    setIsSpinning(true);
    setRotationDeg(targetRotation);

    if (channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'wheel_spin',
        payload: {
          modifiers,
          levelFilter,
          targetRotation,
          winner,
          spunAt,
        },
      });
    }

    if (spinTimerRef.current) clearTimeout(spinTimerRef.current);
    spinTimerRef.current = setTimeout(() => {
      setIsSpinning(false);
      setActiveModifier(winner);
      setHistory((prev) => [{ ...winner, spunAt }, ...prev.slice(0, 9)]);
    }, 4100);
  };

  const handleToggleModifier = (id) => {
    if (!canEdit || isSpinning) return;
    const nextModifiers = modifiers.map((m) => (m.id === id ? { ...m, enabled: !m.enabled } : m));
    setModifiers(nextModifiers);
    broadcastState({ ...latestStateRef.current, modifiers: nextModifiers });
  };

  const handleAddCustom = (e) => {
    e.preventDefault();
    if (!canEdit || !customTitle.trim()) return;
    const next = {
      id: `custom_${Date.now()}`,
      title: customTitle.trim(),
      description: customDesc.trim() || 'Custom clinic scrimmage modifier.',
      level: customLevel,
      color: CUSTOM_COLORS[modifiers.length % CUSTOM_COLORS.length],
      enabled: true,
      isCustom: true,
    };
    const nextModifiers = [...modifiers, next];
    setModifiers(nextModifiers);
    setCustomTitle('');
    setCustomDesc('');
    broadcastState({ ...latestStateRef.current, modifiers: nextModifiers });
  };

  const handleDeleteCustom = (id) => {
    if (!canEdit || isSpinning) return;
    const nextModifiers = modifiers.filter((m) => m.id !== id);
    setModifiers(nextModifiers);
    broadcastState({ ...latestStateRef.current, modifiers: nextModifiers });
  };

  const handleClearActive = () => {
    if (!canEdit || isSpinning) return;
    setActiveModifier(null);
    broadcastState({ ...latestStateRef.current, activeModifier: null });
  };

  const handleResetDefaults = () => {
    if (!canEdit || isSpinning) return;
    setModifiers(DEFAULT_MODIFIERS);
    setLevelFilter('All');
    setActiveModifier(null);
    setHistory([]);
    broadcastState({
      modifiers: DEFAULT_MODIFIERS,
      levelFilter: 'All',
      activeModifier: null,
      history: [],
    });
  };

  const handleNavClinic = (e) => {
    if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate('clinic');
  };

  const sliceAngle = activeSlices.length > 0 ? 360 / activeSlices.length : 360;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-300">
              <Disc3 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-white leading-tight">
                Scrimmage Modifier Wheel
              </h1>
              <p className="text-xs sm:text-sm text-slate-400">
                Spin for live scrimmage rule twists during clinic sets.
              </p>
            </div>
          </div>

          <a
            href={routeHref ? routeHref('clinic') : '../'}
            onClick={handleNavClinic}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Clinic
          </a>
        </div>

        {/* Access / Read-Only Banner */}
        {!isClinicRunning ? (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-amber-200">Read-Only Mode — Clinic is not currently running.</span>{' '}
              The wheel is view-only outside of live clinic hours
              {clinicSession
                ? ` (${formatSessionDate(clinicSession.session_date)}${clinicSession.event_time ? ` · ${clinicSession.event_time}` : ''}).`
                : '.'}
            </div>
          </div>
        ) : !isAdmin ? (
          <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-3 text-xs sm:text-sm text-cyan-100 flex items-start gap-2.5">
            <Eye className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-cyan-200">Viewer Mode (Read-Only).</span>{' '}
              Only clinic admins can spin the wheel or edit modifiers. Watch this page for live spins from your coach!
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs sm:text-sm text-emerald-100 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 font-semibold text-emerald-200">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Admin Controls Active — Spins broadcast live to all viewers
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              Live
            </span>
          </div>
        )}
      </div>

      {/* Active Modifier Spotlight */}
      {activeModifier && (
        <div className="rounded-2xl border border-amber-400/40 bg-gradient-to-r from-amber-500/15 via-slate-900 to-emerald-500/15 p-5 shadow-xl flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
              <Flame className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Active Scrimmage Modifier
              </div>
              <h2 className="text-lg sm:text-xl font-extrabold text-white mt-0.5">
                {activeModifier.title}
              </h2>
              <p className="text-xs sm:text-sm text-slate-200 mt-1">{activeModifier.description}</p>
            </div>
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={handleClearActive}
              disabled={isSpinning}
              className="rounded-xl border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white hover:border-slate-500 transition cursor-pointer"
            >
              Clear Active
            </button>
          )}
        </div>
      )}

      {/* Main Grid: Wheel + Controls/List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: SVG Wheel */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col items-center space-y-5">
          {/* Level Filter */}
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
            {['All', 'Beginner', 'Intermediate'].map((lvl) => (
              <button
                key={lvl}
                type="button"
                disabled={!canEdit || isSpinning}
                onClick={() => {
                  setLevelFilter(lvl);
                  broadcastState({ ...latestStateRef.current, levelFilter: lvl });
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  levelFilter === lvl
                    ? 'bg-amber-500/20 border border-amber-400/40 text-amber-200'
                    : 'text-slate-400 hover:text-white'
                } ${!canEdit ? 'cursor-default opacity-80' : 'cursor-pointer'}`}
              >
                {lvl}
              </button>
            ))}
          </div>

          {/* Wheel Container */}
          <div className="relative w-full max-w-[360px] aspect-square flex items-center justify-center">
            {/* Top Pointer Triangle */}
            <div className="absolute -top-2 left-1/2 -translate-x-1/2 z-20 drop-shadow-lg">
              <svg width="28" height="28" viewBox="0 0 28 28">
                <polygon points="14,26 3,4 25,4" fill="#fbbf24" stroke="#0f172a" strokeWidth="2.5" />
              </svg>
            </div>

            {activeSlices.length === 0 ? (
              <div className="w-full h-full rounded-full border-2 border-dashed border-slate-700 flex items-center justify-center text-xs text-slate-400 p-8 text-center">
                No modifiers enabled for this filter.
              </div>
            ) : (
              <svg
                viewBox="0 0 320 320"
                className="w-full h-full drop-shadow-2xl select-none"
                style={{
                  transform: `rotate(${rotationDeg}deg)`,
                  transition: isSpinning
                    ? 'transform 4s cubic-bezier(0.15, 0.85, 0.15, 1)'
                    : 'none',
                }}
                role="img"
                aria-label="Scrimmage Modifier Wheel"
              >
                <circle cx="160" cy="160" r="154" fill="#0f172a" stroke="#334155" strokeWidth="4" />
                {activeSlices.map((slice, idx) => {
                  const start = idx * sliceAngle;
                  const end = start + sliceAngle;
                  const mid = start + sliceAngle / 2;
                  const labelRadius = activeSlices.length > 8 ? 104 : 98;
                  const pos = polarToCartesian(160, 160, labelRadius, mid);
                  const shortTitle =
                    slice.title.length > 16 ? `${slice.title.slice(0, 15)}…` : slice.title;

                  return (
                    <g key={slice.id}>
                      <path
                        d={describeWedge(160, 160, 150, start, end)}
                        fill={slice.color}
                        fillOpacity="0.88"
                        stroke="#0f172a"
                        strokeWidth="2"
                      />
                      <text
                        x={pos.x}
                        y={pos.y}
                        fill="#020617"
                        fontSize={activeSlices.length > 8 ? '9.5' : '10.5'}
                        fontWeight="800"
                        textAnchor="middle"
                        dominantBaseline="middle"
                        transform={`rotate(${mid - 90}, ${pos.x}, ${pos.y})`}
                      >
                        {shortTitle}
                      </text>
                    </g>
                  );
                })}
                {/* Center Hub */}
                <circle cx="160" cy="160" r="24" fill="#0f172a" stroke="#f8fafc" strokeWidth="3" />
                <text
                  x="160"
                  y="164"
                  textAnchor="middle"
                  fill="#fbbf24"
                  fontSize="12"
                  fontWeight="900"
                >
                  CCUC
                </text>
              </svg>
            )}
          </div>

          {/* Spin Button */}
          {canEdit ? (
            <button
              type="button"
              disabled={isSpinning || activeSlices.length < 2}
              onClick={handleSpin}
              className="w-full max-w-xs inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 font-extrabold py-3 px-6 text-sm shadow-lg shadow-amber-500/20 transition cursor-pointer"
            >
              <Sparkles className={`w-4 h-4 ${isSpinning ? 'animate-spin' : ''}`} />
              {isSpinning ? 'Spinning...' : 'Spin Modifier Wheel'}
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-4 py-2.5 text-xs text-slate-400">
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              {!isClinicRunning
                ? 'Spinning locked until clinic is running'
                : 'Only clinic admins can spin the wheel'}
            </div>
          )}
        </div>

        {/* Right: Modifiers Pool & History */}
        <div className="lg:col-span-6 space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white">
                Modifier Pool ({activeSlices.length} active)
              </h2>
              {canEdit && (
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-white transition cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset Defaults
                </button>
              )}
            </div>

            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {modifiers.map((m) => {
                const isSelected = activeModifier?.id === m.id;
                return (
                  <div
                    key={m.id}
                    className={`rounded-xl border px-3.5 py-2.5 flex items-start justify-between gap-3 transition ${
                      isSelected
                        ? 'border-amber-400/50 bg-amber-500/10'
                        : m.enabled
                          ? 'border-slate-800 bg-slate-950/80'
                          : 'border-slate-800/60 bg-slate-950/30 opacity-50'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0 mt-1"
                        style={{ backgroundColor: m.color }}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-white">{m.title}</span>
                          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                            {m.level}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed mt-0.5">
                          {m.description}
                        </p>
                      </div>
                    </div>

                    {canEdit && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleModifier(m.id)}
                          disabled={isSpinning}
                          className={`rounded-lg px-2 py-1 text-[11px] font-semibold border transition cursor-pointer ${
                            m.enabled
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-slate-700 bg-slate-800 text-slate-400'
                          }`}
                        >
                          {m.enabled ? 'On' : 'Off'}
                        </button>
                        {m.isCustom && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustom(m.id)}
                            disabled={isSpinning}
                            className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                            title="Delete custom modifier"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Admin Add Custom Modifier */}
            {canEdit && (
              <form onSubmit={handleAddCustom} className="pt-3 border-t border-slate-800 space-y-2">
                <div className="text-xs font-semibold text-slate-300">Add Custom Modifier</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    maxLength={40}
                    placeholder="Title (e.g. Left-Hand Only)"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    className="sm:col-span-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                  <select
                    value={customLevel}
                    onChange={(e) => setCustomLevel(e.target.value)}
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                  >
                    <option value="All">All Levels</option>
                    <option value="Beginner">Beginner</option>
                    <option value="Intermediate">Intermediate</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={140}
                    placeholder="Short rule description..."
                    value={customDesc}
                    onChange={(e) => setCustomDesc(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold px-3.5 py-2 text-xs transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Recent Spins */}
          {history.length > 0 && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                <History className="w-3.5 h-3.5" />
                Recent Spins
              </div>
              <div className="flex flex-wrap gap-1.5">
                {history.map((item, idx) => (
                  <span
                    key={`${item.id}_${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-300"
                  >
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    {item.title}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
