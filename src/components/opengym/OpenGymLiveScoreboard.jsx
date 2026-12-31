import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ArrowLeftRight, X, Trophy, ChevronDown, CheckCircle2, RotateCcw } from 'lucide-react';
import { getLiveGameWinner } from '../../lib/opengymAlgorithms';
import { confirmDialog } from '../../lib/confirmDialog';

const SIDE_THEMES = [
  {
    bg: 'bg-cyan-950/70 active:bg-cyan-900/75',
    border: 'border-cyan-500/30',
    badge: 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200',
    score: 'text-cyan-100',
    ring: 'ring-cyan-400/70',
  },
  {
    bg: 'bg-emerald-950/70 active:bg-emerald-900/75',
    border: 'border-emerald-500/30',
    badge: 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200',
    score: 'text-emerald-100',
    ring: 'ring-emerald-400/70',
  },
  {
    bg: 'bg-amber-950/70 active:bg-amber-900/75',
    border: 'border-amber-500/30',
    badge: 'border-amber-400/50 bg-amber-500/20 text-amber-200',
    score: 'text-amber-100',
    ring: 'ring-amber-400/70',
  },
  {
    bg: 'bg-violet-950/70 active:bg-violet-900/75',
    border: 'border-violet-500/30',
    badge: 'border-violet-400/50 bg-violet-500/20 text-violet-200',
    score: 'text-violet-100',
    ring: 'ring-violet-400/70',
  },
  {
    bg: 'bg-rose-950/70 active:bg-rose-900/75',
    border: 'border-rose-500/30',
    badge: 'border-rose-400/50 bg-rose-500/20 text-rose-200',
    score: 'text-rose-100',
    ring: 'ring-rose-400/70',
  },
  {
    bg: 'bg-blue-950/70 active:bg-blue-900/75',
    border: 'border-blue-500/30',
    badge: 'border-blue-400/50 bg-blue-500/20 text-blue-200',
    score: 'text-blue-100',
    ring: 'ring-blue-400/70',
  },
];

function getTeamTheme(teamNumber) {
  const idx = Math.max(0, (Number(teamNumber) || 1) - 1) % SIDE_THEMES.length;
  return SIDE_THEMES[idx];
}

function isPortraitMobileViewport() {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth && window.innerWidth < 1024;
}

export default function OpenGymLiveScoreboard({
  liveGame,
  onUpdateScore,
  onRecordMatch,
  onReset = null,
  showLiveDot = true,
  onClose,
}) {
  const [swapped, setSwapped] = useState(false);
  const [forceLandscapeRotate, setForceLandscapeRotate] = useState(isPortraitMobileViewport);
  const [scores, setScores] = useState(() => ({
    a: Number(liveGame?.score_a) || 0,
    b: Number(liveGame?.score_b) || 0,
  }));
  const [flashSide, setFlashSide] = useState(null); // { key: 'a' | 'b', delta: 1 | -1, ts: number }
  const [syncError, setSyncError] = useState('');
  const [recording, setRecording] = useState(false);

  // Keep refs for sequential, race-free score syncing
  const scoresRef = useRef(scores);
  const inFlightRef = useRef(false);
  const pendingFlushRef = useRef(false);
  const pointerStartRef = useRef({});
  const enteredFullscreenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const handleClose = useCallback(() => {
    try {
      window.screen?.orientation?.unlock?.();
    } catch {
      // ignore
    }
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) {
      const exitFs =
        document.exitFullscreen ||
        document.webkitExitFullscreen ||
        document.msExitFullscreen;
      if (exitFs) {
        Promise.resolve(exitFs.call(document)).catch(() => {});
      }
    }
    onCloseRef.current();
  }, []);

  // Track orientation/viewport for landscape fallback on mobile devices that don't support orientation.lock
  useEffect(() => {
    const updateOrientation = () => {
      setForceLandscapeRotate(isPortraitMobileViewport());
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, []);

  // Attempt landscape orientation lock + sync fullscreen exit with closing scoreboard
  useEffect(() => {
    const onFullscreenChange = () => {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (fsEl) {
        enteredFullscreenRef.current = true;
        Promise.resolve(window.screen?.orientation?.lock?.('landscape')).catch(() => {});
      } else if (enteredFullscreenRef.current) {
        enteredFullscreenRef.current = false;
        try {
          window.screen?.orientation?.unlock?.();
        } catch {
          // ignore
        }
        onCloseRef.current();
      }
    };

    if (document.fullscreenElement || document.webkitFullscreenElement) {
      enteredFullscreenRef.current = true;
      Promise.resolve(window.screen?.orientation?.lock?.('landscape')).catch(() => {});
    }

    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      try {
        window.screen?.orientation?.unlock?.();
      } catch {
        // ignore
      }
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        const exitFs =
          document.exitFullscreen ||
          document.webkitExitFullscreen ||
          document.msExitFullscreen;
        if (exitFs) {
          Promise.resolve(exitFs.call(document)).catch(() => {});
        }
      }
    };
  }, []);

  // Sync incoming Realtime updates when no local write is in flight
  useEffect(() => {
    if (!liveGame) return;
    if (inFlightRef.current || pendingFlushRef.current) return;
    const next = {
      a: Number(liveGame.score_a) || 0,
      b: Number(liveGame.score_b) || 0,
    };
    scoresRef.current = next;
    setScores(next);
  }, [liveGame?.session_id, liveGame?.team_a, liveGame?.team_b, liveGame?.score_a, liveGame?.score_b]);

  // Lock background scrolling and handle Escape key while open
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handleClose]);

  const flushScores = useCallback(async () => {
    if (!onUpdateScore) return;
    if (inFlightRef.current) {
      pendingFlushRef.current = true;
      return;
    }
    inFlightRef.current = true;
    setSyncError('');
    try {
      do {
        pendingFlushRef.current = false;
        const { a, b } = scoresRef.current;
        await onUpdateScore(a, b);
      } while (pendingFlushRef.current);
    } catch (err) {
      setSyncError(err?.message || 'Failed to save score.');
    } finally {
      inFlightRef.current = false;
    }
  }, [onUpdateScore]);

  const adjustScore = useCallback(
    (sideKey, delta) => {
      const current = scoresRef.current;
      const nextVal = Math.max(0, Math.min(999, (current[sideKey] || 0) + delta));
      if (nextVal === current[sideKey]) return;

      const next = { ...current, [sideKey]: nextVal };
      scoresRef.current = next;
      setScores(next);
      setFlashSide({ key: sideKey, delta, ts: Date.now() });
      flushScores();
    },
    [flushScores]
  );

  // Clear brief flash animation
  useEffect(() => {
    if (!flashSide) return;
    const timer = setTimeout(() => setFlashSide(null), 220);
    return () => clearTimeout(timer);
  }, [flashSide]);

  const handleRecordClick = useCallback(async () => {
    if (!onRecordMatch || !liveGame || recording) return;
    const { a, b } = scoresRef.current;
    if (a === b) {
      setSyncError('Cannot record a tied match.');
      return;
    }
    if (
      !(await confirmDialog({
        title: 'Record Match?',
        message: `Record match Team ${liveGame.team_a} (${a}) – (${b}) Team ${liveGame.team_b} and update player ratings?`,
        confirmLabel: 'Record Match',
        tone: 'emerald',
        landscapeOnMobile: true,
      }))
    ) {
      return;
    }
    setRecording(true);
    setSyncError('');
    try {
      await onUpdateScore(a, b);
      const result = await onRecordMatch(a, b);
      if (result?.cancelled) return;
      handleClose();
    } catch (err) {
      setSyncError(err?.message || 'Failed to record match.');
    } finally {
      setRecording(false);
    }
  }, [onRecordMatch, liveGame, recording, onUpdateScore, handleClose]);

  const handleResetClick = useCallback(() => {
    if (!onReset) return;
    const next = { a: 0, b: 0 };
    scoresRef.current = next;
    setScores(next);
    setSyncError('');
    onReset();
  }, [onReset]);

  if (!liveGame) return null;

  const winningScore = Number(liveGame.winning_score) || 21;
  const winnerTeam = getLiveGameWinner({
    ...liveGame,
    score_a: scores.a,
    score_b: scores.b,
  });

  const labelA = liveGame.team_a_label || `Team ${liveGame.team_a}`;
  const labelB = liveGame.team_b_label || `Team ${liveGame.team_b}`;
  const themeA = liveGame.theme_a ?? liveGame.team_a;
  const themeB = liveGame.theme_b ?? liveGame.team_b;
  const winnerLabel =
    winnerTeam === Number(liveGame.team_a)
      ? labelA
      : winnerTeam === Number(liveGame.team_b)
        ? labelB
        : null;

  const leftSide = swapped
    ? { key: 'b', team: liveGame.team_b, themeNum: themeB, label: labelB, score: scores.b }
    : { key: 'a', team: liveGame.team_a, themeNum: themeA, label: labelA, score: scores.a };
  const rightSide = swapped
    ? { key: 'a', team: liveGame.team_a, themeNum: themeA, label: labelA, score: scores.a }
    : { key: 'b', team: liveGame.team_b, themeNum: themeB, label: labelB, score: scores.b };

  const handlePointerDown = (sideKey) => (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    pointerStartRef.current[sideKey] = {
      x: e.clientX,
      y: e.clientY,
      pointerId: e.pointerId,
    };
  };

  const handlePointerUp = (sideKey) => (e) => {
    const start = pointerStartRef.current[sideKey];
    delete pointerStartRef.current[sideKey];
    if (!start || start.pointerId !== e.pointerId) return;

    const rawDx = e.clientX - start.x;
    const rawDy = e.clientY - start.y;

    // Account for 90deg clockwise rotation when mobile portrait fallback is active
    const dx = forceLandscapeRotate ? rawDy : rawDx;
    const dy = forceLandscapeRotate ? -rawDx : rawDy;

    // Swipe down -> decrement by 1
    if (dy >= 40 && dy > Math.abs(dx)) {
      adjustScore(sideKey, -1);
      return;
    }

    // Tap -> increment by 1
    if (Math.hypot(dx, dy) < 25) {
      adjustScore(sideKey, 1);
    }
  };

  const handlePointerCancel = (sideKey) => () => {
    delete pointerStartRef.current[sideKey];
  };

  const containerStyle = forceLandscapeRotate
    ? {
        position: 'fixed',
        top: '50%',
        left: '50%',
        width: '100dvh',
        height: '100dvw',
        transform: 'translate(-50%, -50%) rotate(90deg)',
        transformOrigin: 'center center',
        paddingTop: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-right, 0px)',
        paddingLeft: 'env(safe-area-inset-bottom, 0px)',
      }
    : undefined;

  return (
    <div
      style={containerStyle}
      className={`${
        forceLandscapeRotate
          ? 'z-50'
          : 'fixed inset-0 z-50 h-[100dvh] w-screen pt-safe pb-safe px-safe'
      } bg-slate-950 text-white select-none overscroll-none overflow-hidden flex flex-col`}
      role="dialog"
      aria-modal="true"
      aria-label="Live Scoreboard"
    >
      {/* Top Control Bar */}
      <div className="relative z-10 flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 border-b border-slate-800/90 bg-slate-950/95 shrink-0">
        <button
          type="button"
          onClick={() => setSwapped((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold text-slate-100 hover:bg-slate-800 transition"
        >
          <ArrowLeftRight className="w-4 h-4 text-cyan-400" />
          <span>Swap Sides</span>
        </button>

        <div className="flex flex-col items-center text-center min-w-0">
          {winnerLabel ? (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 border border-amber-400/50 px-3.5 py-1 text-xs sm:text-sm font-bold text-amber-200 shadow-lg shadow-amber-500/15">
              <Trophy className="w-4 h-4 text-amber-300 shrink-0" />
              <span>{winnerLabel} Wins!</span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-300">
              {showLiveDot && (
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              )}
              <span>First to {winningScore} · Win by 2</span>
            </div>
          )}
          {syncError && (
            <span className="text-[11px] text-rose-300 mt-0.5 truncate max-w-[220px]">
              {syncError}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {onRecordMatch && (
            <button
              type="button"
              disabled={recording || scores.a === scores.b}
              onClick={handleRecordClick}
              title={
                scores.a === scores.b
                  ? 'Scores cannot be tied to record a match'
                  : `Record ${labelA} (${scores.a}) – (${scores.b}) ${labelB}`
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs sm:text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-md shadow-emerald-500/20"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{recording ? 'Recording...' : 'Record Match'}</span>
            </button>
          )}

          {onReset && (
            <button
              type="button"
              onClick={handleResetClick}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold text-slate-100 hover:bg-amber-500/20 hover:border-amber-500/40 hover:text-amber-200 transition"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleClose}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold text-slate-100 hover:bg-rose-500/20 hover:border-rose-500/40 hover:text-rose-200 transition"
          >
            <X className="w-4 h-4" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Two Interactive Score Halves */}
      <div className="flex-1 grid grid-cols-2 divide-x divide-slate-800/90 min-h-0">
        {[leftSide, rightSide].map((side) => {
          const theme = getTeamTheme(side.themeNum);
          const isWinner = winnerTeam === Number(side.team);
          const isFlashing = flashSide?.key === side.key;
          const flashDelta = isFlashing ? flashSide.delta : 0;

          return (
            <div
              key={side.key}
              role="button"
              tabIndex={0}
              aria-label={`${side.label}, score ${side.score}. Tap to add 1, swipe down to subtract 1.`}
              onPointerDown={handlePointerDown(side.key)}
              onPointerUp={handlePointerUp(side.key)}
              onPointerCancel={handlePointerCancel(side.key)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  adjustScore(side.key, 1);
                } else if (e.key === 'ArrowDown' || e.key === 'Backspace') {
                  e.preventDefault();
                  adjustScore(side.key, -1);
                }
              }}
              className={`relative flex flex-col items-center justify-between p-4 sm:p-8 cursor-pointer touch-none transition-colors ${theme.bg} ${
                isWinner ? `ring-inset ring-4 ${theme.ring}` : ''
              }`}
            >
              {/* Team Header */}
              <div className="flex flex-col items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm sm:text-lg font-bold tracking-wide ${theme.badge}`}
                >
                  {isWinner && <Trophy className="w-4 h-4 text-amber-300" />}
                  {side.label}
                </span>
                {isWinner && (
                  <span className="text-xs font-bold uppercase tracking-widest text-amber-300">
                    Winner
                  </span>
                )}
              </div>

              {/* Giant Score Number */}
              <div className="relative flex items-center justify-center my-auto">
                <span
                  className={`font-black tabular-nums leading-none tracking-tight transition-transform duration-150 text-[clamp(5.5rem,32vmin,16rem)] ${
                    theme.score
                  } ${
                    flashDelta > 0
                      ? 'scale-105'
                      : flashDelta < 0
                        ? 'scale-95 opacity-80'
                        : 'scale-100'
                  }`}
                >
                  {side.score}
                </span>
              </div>

              {/* Gesture Hint */}
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-medium text-slate-400/90">
                <span>Tap +1</span>
                <span>·</span>
                <span className="inline-flex items-center gap-0.5">
                  Swipe <ChevronDown className="w-3.5 h-3.5" /> -1
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
