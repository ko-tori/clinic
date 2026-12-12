import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  MessageSquarePlus,
  Send,
  Star,
  AlertTriangle,
  EyeOff,
  User,
} from 'lucide-react';

export const FEEDBACK_CATEGORIES = [
  { id: 'general', label: 'General' },
  { id: 'drills', label: 'Drills & Coaching' },
  { id: 'format', label: 'Sign-Up & Format' },
  { id: 'website', label: 'Website / App' },
  { id: 'other', label: 'Other' },
];

export default function ClinicFeedback({
  store,
  playerSession,
  onNavigate,
  routeHref,
}) {
  const [category, setCategory] = useState('general');
  const [rating, setRating] = useState(null);
  const [hoverRating, setHoverRating] = useState(null);
  const [message, setMessage] = useState('');
  const [submitterName, setSubmitterName] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [profileName, setProfileName] = useState('');

  useEffect(() => {
    let active = true;
    if (!playerSession || !store?.getMyPlayerProfile) {
      setProfileName('');
      return;
    }
    store
      .getMyPlayerProfile()
      .then((res) => {
        if (!active) return;
        const name = (res?.player?.name || '').trim();
        setProfileName(name);
        setSubmitterName((prev) => prev || name);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, [playerSession, store]);

  const handleLinkClick = (target) => (e) => {
    if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onNavigate(target);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const trimmed = message.trim();
    if (!trimmed) {
      setError('Please enter your feedback before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await store.submitClinicFeedback({
        message: trimmed,
        category,
        rating,
        submitterName: isAnonymous ? '' : submitterName.trim(),
        isAnonymous,
      });
      if (!res?.ok) {
        throw new Error(res?.error || 'Could not submit feedback. Please try again.');
      }
      setSubmitted(true);
      setMessage('');
      setRating(null);
      setCategory('general');
    } catch (err) {
      setError(err.message || 'Could not submit feedback. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeStars = hoverRating ?? rating ?? 0;

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Header Card */}
      <div className="rounded-2xl border border-violet-500/30 bg-slate-900/80 p-6 shadow-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 rounded-full bg-violet-500/15 border border-violet-500/30 px-3 py-1 text-xs font-semibold text-violet-300">
            <MessageSquarePlus className="w-3.5 h-3.5" />
            Clinic Extras
          </div>

          <a
            href={routeHref ? routeHref('clinic') : '../'}
            onClick={handleLinkClick('clinic')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Clinic Sign-Up
          </a>
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold text-white">
          Clinic Feedback
        </h1>
        <p className="text-sm text-slate-300 leading-relaxed">
          Any feedback is appreciated! Let us know what you&apos;ve been enjoying, ideas for drills
          or scrimmages, website suggestions, or anything we can improve for CCUC Clinic.
        </p>
      </div>

      {submitted ? (
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/30 p-8 text-center space-y-4 shadow-xl">
          <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold text-white">Thank you for your feedback!</h2>
            <p className="text-sm text-slate-300 max-w-md mx-auto">
              Your response has been shared with the clinic organizers. Any feedback is appreciated
              and helps make clinic better for everyone.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => setSubmitted(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/15 px-4 py-2.5 text-xs font-semibold text-violet-200 hover:bg-violet-500/25 transition"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              Submit More Feedback
            </button>
            <a
              href={routeHref ? routeHref('clinic') : '../'}
              onClick={handleLinkClick('clinic')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Return to Clinic Sign-Up
            </a>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl space-y-5"
        >
          {/* Category */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
              Topic
            </label>
            <div className="flex flex-wrap gap-2">
              {FEEDBACK_CATEGORIES.map((cat) => {
                const active = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'border-violet-400/60 bg-violet-500/20 text-violet-100'
                        : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:border-slate-600 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Rating */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Overall Rating <span className="text-slate-500 normal-case font-normal">(optional)</span>
              </label>
              {rating != null && (
                <button
                  type="button"
                  onClick={() => setRating(null)}
                  className="text-[11px] text-slate-400 hover:text-slate-200 transition"
                >
                  Clear
                </button>
              )}
            </div>
            <div
              className="inline-flex items-center gap-1"
              onMouseLeave={() => setHoverRating(null)}
            >
              {[1, 2, 3, 4, 5].map((value) => {
                const filled = value <= activeStars;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setRating(rating === value ? null : value)}
                    onMouseEnter={() => setHoverRating(value)}
                    aria-label={`Rate ${value} out of 5`}
                    className="p-1 rounded-lg hover:bg-slate-800/80 transition"
                  >
                    <Star
                      className={`w-6 h-6 transition ${
                        filled
                          ? 'text-amber-400 fill-amber-400'
                          : 'text-slate-600 hover:text-amber-300'
                      }`}
                    />
                  </button>
                );
              })}
              {rating != null && (
                <span className="ml-2 text-xs font-semibold text-amber-300">
                  {rating} / 5
                </span>
              )}
            </div>
          </div>

          {/* Feedback Message */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="clinic-feedback-message"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-400"
              >
                Your Feedback <span className="text-rose-400">*</span>
              </label>
              <span className="text-[11px] text-slate-500">
                {message.length} / 4000
              </span>
            </div>
            <textarea
              id="clinic-feedback-message"
              rows={5}
              maxLength={4000}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Share thoughts on drills, pacing, organization, the sign-up site, or anything else — any feedback is appreciated!"
              className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none leading-relaxed"
            />
          </div>

          {/* Optional Name / Anonymous Toggle */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                {isAnonymous ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                    Submitting Anonymously
                  </>
                ) : (
                  <>
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    Your Name <span className="text-slate-500 font-normal">(optional)</span>
                  </>
                )}
              </span>

              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isAnonymous}
                  onChange={(e) => setIsAnonymous(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-900 text-violet-500 focus:ring-violet-500"
                />
                Submit anonymously
              </label>
            </div>

            {!isAnonymous && (
              <input
                type="text"
                maxLength={120}
                value={submitterName}
                onChange={(e) => setSubmitterName(e.target.value)}
                placeholder={
                  profileName
                    ? profileName
                    : 'Leave blank to submit anonymously'
                }
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
              />
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || !message.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-400 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-lg shadow-violet-500/20"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Submitting...' : 'Submit Feedback'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
