import React, { useState, useEffect, useRef } from 'react';
import { AlertTriangle, CheckCircle2, HelpCircle } from 'lucide-react';
import { registerConfirmListener } from '../lib/confirmDialog';

const TONE_STYLES = {
  primary: {
    cardBorder: 'border-cyan-500/40',
    iconWrap: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300',
    button: 'bg-cyan-500 text-slate-950 hover:bg-cyan-400',
    Icon: HelpCircle,
  },
  emerald: {
    cardBorder: 'border-emerald-500/40',
    iconWrap: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
    button: 'bg-emerald-500 text-slate-950 hover:bg-emerald-400',
    Icon: CheckCircle2,
  },
  amber: {
    cardBorder: 'border-amber-500/40',
    iconWrap: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
    button: 'bg-amber-500 text-slate-950 hover:bg-amber-400',
    Icon: AlertTriangle,
  },
  danger: {
    cardBorder: 'border-rose-500/45',
    iconWrap: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
    button: 'bg-rose-600 text-white hover:bg-rose-500',
    Icon: AlertTriangle,
  },
};

function isPortraitMobileViewport() {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth && window.innerWidth < 1024;
}

export default function ConfirmDialogHost() {
  const [queue, setQueue] = useState([]);
  const [isPortraitMobile, setIsPortraitMobile] = useState(isPortraitMobileViewport);
  const confirmBtnRef = useRef(null);

  useEffect(() => {
    const update = () => setIsPortraitMobile(isPortraitMobileViewport());
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  useEffect(() => {
    return registerConfirmListener((req) => {
      setQueue((prev) => [...prev, req]);
    });
  }, []);

  const current = queue[0] || null;

  const finish = (accepted) => {
    if (!current) return;
    current.resolve(accepted);
    setQueue((prev) => prev.slice(1));
  };

  useEffect(() => {
    if (!current) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    const t = setTimeout(() => confirmBtnRef.current?.focus(), 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  if (!current) return null;

  const style = TONE_STYLES[current.tone] || TONE_STYLES.primary;
  const Icon = style.Icon;
  const rotateLandscape = Boolean(current.landscapeOnMobile && isPortraitMobile);
  const overlayStyle = rotateLandscape
    ? {
        position: 'fixed',
        top: '50%',
        left: '50%',
        width: '100dvh',
        height: '100dvw',
        transform: 'translate(-50%, -50%) rotate(90deg)',
        transformOrigin: 'center center',
      }
    : undefined;

  return (
    <div
      style={overlayStyle}
      className={`${
        rotateLandscape ? 'z-[70]' : 'fixed inset-0 z-[70]'
      } flex items-end sm:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3 sm:p-4 pt-safe pb-safe`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={() => finish(false)}
    >
      <div
        className={`w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain rounded-2xl border bg-slate-900 p-5 sm:p-6 shadow-2xl space-y-4 ${style.cardBorder}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${style.iconWrap}`}
          >
            <Icon className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3
              id="confirm-dialog-title"
              className="text-base font-bold text-white leading-snug"
            >
              {current.title}
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 mt-1.5 whitespace-pre-line leading-relaxed break-words">
              {current.message}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => finish(false)}
            className="rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-200 hover:bg-slate-700 transition"
          >
            {current.cancelLabel}
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            onClick={() => finish(true)}
            className={`rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold transition ${style.button}`}
          >
            {current.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
