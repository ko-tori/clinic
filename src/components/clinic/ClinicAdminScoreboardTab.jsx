import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  Trophy,
  Maximize2,
  RotateCcw,
  ArrowLeftRight,
  Plus,
  Minus,
} from 'lucide-react';
import { getLiveGameWinner } from '../../lib/opengymAlgorithms';
import OpenGymLiveScoreboard from '../opengym/OpenGymLiveScoreboard';

const STORAGE_KEY = 'ccuc_clinic_scoreboard_v1';

const COLOR_THEMES = [
  {
    id: 1,
    name: 'Cyan',
    swatch: 'bg-cyan-400',
    panel: 'border-cyan-500/35 bg-cyan-950/40',
    badge: 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200',
    score: 'text-cyan-100',
    ring: 'ring-cyan-400/70',
  },
  {
    id: 2,
    name: 'Emerald',
    swatch: 'bg-emerald-400',
    panel: 'border-emerald-500/35 bg-emerald-950/40',
    badge: 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200',
    score: 'text-emerald-100',
    ring: 'ring-emerald-400/70',
  },
  {
    id: 3,
    name: 'Amber',
    swatch: 'bg-amber-400',
    panel: 'border-amber-500/35 bg-amber-950/40',
    badge: 'border-amber-400/50 bg-amber-500/20 text-amber-200',
    score: 'text-amber-100',
    ring: 'ring-amber-400/70',
  },
  {
    id: 4,
    name: 'Violet',
    swatch: 'bg-violet-400',
    panel: 'border-violet-500/35 bg-violet-950/40',
    badge: 'border-violet-400/50 bg-violet-500/20 text-violet-200',
    score: 'text-violet-100',
    ring: 'ring-violet-400/70',
  },
  {
    id: 5,
    name: 'Rose',
    swatch: 'bg-rose-400',
    panel: 'border-rose-500/35 bg-rose-950/40',
    badge: 'border-rose-400/50 bg-rose-500/20 text-rose-200',
    score: 'text-rose-100',
    ring: 'ring-rose-400/70',
  },
  {
    id: 6,
    name: 'Blue',
    swatch: 'bg-blue-400',
    panel: 'border-blue-500/35 bg-blue-950/40',
    badge: 'border-blue-400/50 bg-blue-500/20 text-blue-200',
    score: 'text-blue-100',
    ring: 'ring-blue-400/70',
  },
];

const DEFAULT_STATE = {
  teamALabel: 'Team 1',
  teamBLabel: 'Team 2',
  themeA: 1,
  themeB: 2,
  scoreA: 0,
  scoreB: 0,
  winningScoreMode: '25',
  customWinningScore: '15',
  swapped: false,
};

function loadInitialState() {
  if (typeof window === 'undefined') return DEFAULT_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_STATE,
      ...parsed,
      scoreA: Math.max(0, Math.min(999, Math.round(Number(parsed.scoreA) || 0))),
      scoreB: Math.max(0, Math.min(999, Math.round(Number(parsed.scoreB) || 0))),
      themeA: COLOR_THEMES.some((t) => t.id === Number(parsed.themeA)) ? Number(parsed.themeA) : 1,
      themeB: COLOR_THEMES.some((t) => t.id === Number(parsed.themeB)) ? Number(parsed.themeB) : 2,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function getTheme(id) {
  return COLOR_THEMES.find((t) => t.id === Number(id)) || COLOR_THEMES[0];
}

export default function ClinicAdminScoreboardTab({ onNavigate, routeHref } = {}) {
  const [board, setBoard] = useState(loadInitialState);
  const [scoreboardOpen, setScoreboardOpen] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(board));
    } catch {
      // ignore storage quota errors
    }
  }, [board]);

  const effectiveWinningScore =
    board.winningScoreMode === 'custom'
      ? Math.max(1, Math.min(99, Math.round(Number(board.customWinningScore) || 25)))
      : Number(board.winningScoreMode) || 25;

  const labelA = board.teamALabel.trim() || 'Team 1';
  const labelB = board.teamBLabel.trim() || 'Team 2';

  const liveGame = {
    session_id: 'clinic-local',
    team_a: 1,
    team_b: 2,
    team_a_label: labelA,
    team_b_label: labelB,
    theme_a: board.themeA,
    theme_b: board.themeB,
    score_a: board.scoreA,
    score_b: board.scoreB,
    winning_score: effectiveWinningScore,
  };

  const winnerTeam = getLiveGameWinner(liveGame);
  const winnerLabel = winnerTeam === 1 ? labelA : winnerTeam === 2 ? labelB : null;

  const handleUpdateScore = useCallback((nextA, nextB) => {
    setBoard((prev) => ({
      ...prev,
      scoreA: Math.max(0, Math.min(999, Math.round(Number(nextA) || 0))),
      scoreB: Math.max(0, Math.min(999, Math.round(Number(nextB) || 0))),
    }));
  }, []);

  const adjustSide = (key, delta) => {
    setBoard((prev) => ({
      ...prev,
      [key]: Math.max(0, Math.min(999, (Number(prev[key]) || 0) + delta)),
    }));
  };

  const handleReset = useCallback(() => {
    setBoard((prev) => ({ ...prev, scoreA: 0, scoreB: 0 }));
  }, []);

  const requestFullscreenAndOpenScoreboard = useCallback(() => {
    const docEl = document.documentElement;
    const reqFs =
      docEl.requestFullscreen ||
      docEl.webkitRequestFullscreen ||
      docEl.msRequestFullscreen;
    if (reqFs) {
      Promise.resolve(reqFs.call(docEl))
        .then(() => window.screen?.orientation?.lock?.('landscape'))
        .catch(() => {});
    } else {
      Promise.resolve(window.screen?.orientation?.lock?.('landscape')).catch(() => {});
    }
    setScoreboardOpen(true);
  }, []);

  const leftSide = board.swapped
    ? {
        key: 'scoreB',
        teamNum: 2,
        label: labelB,
        nameField: 'teamBLabel',
        nameValue: board.teamBLabel,
        themeField: 'themeB',
        themeId: board.themeB,
        score: board.scoreB,
      }
    : {
        key: 'scoreA',
        teamNum: 1,
        label: labelA,
        nameField: 'teamALabel',
        nameValue: board.teamALabel,
        themeField: 'themeA',
        themeId: board.themeA,
        score: board.scoreA,
      };

  const rightSide = board.swapped
    ? {
        key: 'scoreA',
        teamNum: 1,
        label: labelA,
        nameField: 'teamALabel',
        nameValue: board.teamALabel,
        themeField: 'themeA',
        themeId: board.themeA,
        score: board.scoreA,
      }
    : {
        key: 'scoreB',
        teamNum: 2,
        label: labelB,
        nameField: 'teamBLabel',
        nameValue: board.teamBLabel,
        themeField: 'themeB',
        themeId: board.themeB,
        score: board.scoreB,
      };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Header & Controls */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Trophy className="w-5 h-5 text-cyan-400" />
              Scoreboard
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Local standalone scoreboard for clinic scrimmages. Scores stay on this device only and are not broadcast or recorded.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={routeHref ? routeHref('clinic') : '../'}
              onClick={(e) => {
                if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                onNavigate('clinic');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Clinic
            </a>
            <button
              type="button"
              onClick={() => setBoard((prev) => ({ ...prev, swapped: !prev.swapped }))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-cyan-400" />
              Swap Sides
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Score
            </button>
            <button
              type="button"
              onClick={requestFullscreenAndOpenScoreboard}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition shadow-md shadow-cyan-500/20 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Open Fullscreen Scoreboard
            </button>
          </div>
        </div>

        {/* Target Score Picker */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-800/80 text-xs">
          <span className="text-slate-400 font-medium mr-1">Play to (win by 2):</span>
          {['15', '21', '25'].map((val) => (
            <button
              key={val}
              type="button"
              onClick={() => setBoard((prev) => ({ ...prev, winningScoreMode: val }))}
              className={`rounded-lg border px-3 py-1 font-semibold transition cursor-pointer ${
                board.winningScoreMode === val
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100'
                  : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {val}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setBoard((prev) => ({ ...prev, winningScoreMode: 'custom' }))}
            className={`rounded-lg border px-3 py-1 font-semibold transition cursor-pointer ${
              board.winningScoreMode === 'custom'
                ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100'
                : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
            }`}
          >
            Custom
          </button>
          {board.winningScoreMode === 'custom' && (
            <input
              type="number"
              min="1"
              max="99"
              value={board.customWinningScore}
              onChange={(e) =>
                setBoard((prev) => ({ ...prev, customWinningScore: e.target.value }))
              }
              className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white text-center focus:border-cyan-500 focus:outline-none"
            />
          )}

          {winnerLabel && (
            <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/20 px-3 py-1 text-xs font-bold text-amber-200">
              <Trophy className="w-3.5 h-3.5 text-amber-300" />
              {winnerLabel} Wins!
            </span>
          )}
        </div>
      </div>

      {/* Inline Scoreboard Panels */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {[leftSide, rightSide].map((side) => {
          const theme = getTheme(side.themeId);
          const isWinner = winnerTeam === side.teamNum;
          return (
            <div
              key={side.key}
              className={`rounded-2xl border p-5 flex flex-col gap-4 transition ${theme.panel} ${
                isWinner ? `ring-2 ${theme.ring}` : ''
              }`}
            >
              {/* Team Name & Color Picker */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    maxLength={24}
                    value={side.nameValue}
                    onChange={(e) =>
                      setBoard((prev) => ({ ...prev, [side.nameField]: e.target.value }))
                    }
                    placeholder={`Team ${side.teamNum}`}
                    className="w-full rounded-lg border border-slate-700/80 bg-slate-950/70 px-3 py-1.5 text-sm font-semibold text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                  {isWinner && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-200 shrink-0">
                      <Trophy className="w-3 h-3 text-amber-300" />
                      Winner
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-400 mr-1">Color:</span>
                  {COLOR_THEMES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      title={c.name}
                      aria-label={`${side.label} color ${c.name}`}
                      onClick={() =>
                        setBoard((prev) => ({ ...prev, [side.themeField]: c.id }))
                      }
                      className={`h-5 w-5 rounded-full ${c.swatch} transition cursor-pointer ${
                        side.themeId === c.id
                          ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-950 scale-110'
                          : 'opacity-55 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* Score Display */}
              <div className="flex items-center justify-center py-4">
                <span
                  className={`font-black tabular-nums leading-none tracking-tight text-7xl sm:text-8xl ${theme.score}`}
                >
                  {side.score}
                </span>
              </div>

              {/* Quick +/- Controls */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={side.score <= 0}
                  onClick={() => adjustSide(side.key, -1)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/70 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  <Minus className="w-4 h-4" />1
                </button>
                <button
                  type="button"
                  onClick={() => adjustSide(side.key, 1)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/15 border border-white/20 py-2.5 text-sm font-semibold text-white hover:bg-white/25 transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />1
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Fullscreen Tap/Swipe Scoreboard Overlay (local only, no match recording) */}
      {scoreboardOpen && (
        <OpenGymLiveScoreboard
          liveGame={liveGame}
          onUpdateScore={handleUpdateScore}
          onReset={handleReset}
          showLiveDot={false}
          onClose={() => setScoreboardOpen(false)}
        />
      )}
    </div>
  );
}
