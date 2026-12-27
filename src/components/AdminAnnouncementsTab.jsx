import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Megaphone,
  Send,
  Pin,
  PinOff,
  Trash2,
  RefreshCw,
  Users,
  Calendar,
  AlertTriangle,
} from 'lucide-react';
import { formatDateTime, formatShortSessionDate } from '../lib/clinicAlgorithms';
import { confirmDialog } from '../lib/confirmDialog';
import MarkdownText from './MarkdownText';

const CLINIC_AUDIENCES = [
  { id: 'all', label: 'All App Users', desc: 'Visible to everyone (including new users)' },
  { id: 'beginner', label: 'Beginner Players', desc: 'Visible to all Beginner-level players' },
  { id: 'intermediate', label: 'Intermediate Players', desc: 'Visible to all Intermediate-level players' },
  { id: 'current_session', label: 'Signed Up for Session', desc: 'All players signed up (confirmed, lottery, waitlist, spectator, host)' },
  { id: 'current_session_confirmed', label: 'Confirmed / Selected Only', desc: 'Confirmed, selected, helper, or host for the chosen session' },
];

const OPENGYM_AUDIENCES = [
  { id: 'all', label: 'All App Users', desc: 'Visible to everyone (including new users)' },
  { id: 'current_session', label: 'Signed Up for Session', desc: 'All players signed up for the chosen Open Gym session' },
  { id: 'current_session_confirmed', label: 'Confirmed / Selected Only', desc: 'Confirmed or selected players for the chosen Open Gym session' },
];

const AUDIENCE_BADGE = {
  all: { label: 'All App Users', cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200' },
  beginner: { label: 'Beginners', cls: 'bg-sky-500/15 border-sky-500/30 text-sky-200' },
  intermediate: { label: 'Intermediates', cls: 'bg-violet-500/15 border-violet-500/30 text-violet-200' },
  current_session: { label: 'Session Sign-Ups', cls: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-200' },
  current_session_confirmed: { label: 'Confirmed Roster', cls: 'bg-amber-500/15 border-amber-500/30 text-amber-200' },
};

export default function AdminAnnouncementsTab({
  store,
  scope = 'clinic', // 'clinic' | 'opengym'
  sessions = [],
  onToast,
}) {
  const isClinic = scope === 'clinic';
  const audienceOptions = isClinic ? CLINIC_AUDIENCES : OPENGYM_AUDIENCES;

  const activeSession = useMemo(
    () => sessions.find((s) => s.is_active) || sessions[0] || null,
    [sessions]
  );

  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState('all');
  const [sessionId, setSessionId] = useState(activeSession?.id || '');
  const [isPinned, setIsPinned] = useState(false);
  const [previewBody, setPreviewBody] = useState(false);

  useEffect(() => {
    if (!sessionId && activeSession?.id) {
      setSessionId(activeSession.id);
    }
  }, [activeSession?.id, sessionId]);

  const loadAnnouncements = useCallback(async () => {
    setLoading(true);
    try {
      const list = await store.listAnnouncements();
      setAnnouncements(list || []);
    } catch (err) {
      onToast?.(err.message || 'Could not load announcements.', 'error');
    } finally {
      setLoading(false);
    }
  }, [store, onToast]);

  useEffect(() => {
    loadAnnouncements();
  }, [loadAnnouncements]);

  const needsSession =
    audience === 'current_session' || audience === 'current_session_confirmed';

  const selectedTargetSession = needsSession
    ? sessions.find((s) => s.id === sessionId) || null
    : null;
  const isTargetSessionOffline = Boolean(
    selectedTargetSession && !selectedTargetSession.is_active
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      onToast?.('Please enter both a title and a message.', 'error');
      return;
    }
    if (needsSession && !sessionId) {
      onToast?.('Please select a session for this audience.', 'error');
      return;
    }

    const chosenSess = needsSession
      ? sessions.find((s) => s.id === sessionId) || null
      : null;
    if (chosenSess && !chosenSess.is_active) {
      const ok = await confirmDialog({
        title: 'Post to Non-Live Session?',
        message: `"${chosenSess.title}" (${formatShortSessionDate(chosenSess.session_date)}) is not currently live. Players who signed up for it will still see this announcement in their feed.`,
        confirmLabel: 'Post Announcement',
        tone: 'amber',
      });
      if (!ok) return;
    }
    const sessionLabel = chosenSess
      ? `${chosenSess.title} · ${formatShortSessionDate(chosenSess.session_date)}`
      : null;

    setBusy(true);
    try {
      await store.createAnnouncement({
        title: title.trim(),
        body: body.trim(),
        audience,
        sessionId: chosenSess?.id || null,
        sessionLabel,
        isPinned,
      });
      setTitle('');
      setBody('');
      setIsPinned(false);
      await loadAnnouncements();
      onToast?.(
        `${isClinic ? 'Clinic' : 'Open Gym'} announcement posted to user feeds!`
      );
    } catch (err) {
      onToast?.(err.message || 'Could not post announcement.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePin = async (ann) => {
    setBusy(true);
    try {
      await store.updateAnnouncement(ann.id, { is_pinned: !ann.is_pinned });
      await loadAnnouncements();
      onToast?.(ann.is_pinned ? 'Announcement unpinned.' : 'Announcement pinned to top.');
    } catch (err) {
      onToast?.(err.message || 'Could not update announcement.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (ann) => {
    const ok = await confirmDialog({
      title: 'Delete Announcement?',
      message: `Remove "${ann.title}" from all user feeds?`,
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;

    setBusy(true);
    try {
      await store.deleteAnnouncement(ann.id);
      await loadAnnouncements();
      onToast?.('Announcement deleted.');
    } catch (err) {
      onToast?.(err.message || 'Could not delete announcement.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const selectedAudienceObj = audienceOptions.find((a) => a.id === audience);

  return (
    <div className="space-y-6">
      {/* Broadcast Composer */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Megaphone
                className={`w-5 h-5 ${isClinic ? 'text-emerald-400' : 'text-amber-400'}`}
              />
              Post {isClinic ? 'Clinic' : 'Open Gym'} Announcement
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Broadcast updates to user feeds. New users will automatically see all applicable past announcements.
            </p>
          </div>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
              isClinic
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
            }`}
          >
            {isClinic ? 'Clinic Feed' : 'Open Gym Feed'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Title <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                isClinic
                  ? 'e.g. Saturday Clinic Gym Entrance Update'
                  : 'e.g. Thursday Open Gym Court Setup'
              }
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Audience
            </label>
            <select
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
            >
              {audienceOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            {selectedAudienceObj && (
              <p className="text-[11px] text-slate-400 mt-1">
                {selectedAudienceObj.desc}
              </p>
            )}
          </div>

          {needsSession && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Target Session
              </label>
              <select
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
              >
                {sessions.length === 0 ? (
                  <option value="">No sessions available</option>
                ) : (
                  sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {formatShortSessionDate(s.session_date)} — {s.title}
                      {s.is_active ? ' ★ Active' : ''}
                    </option>
                  ))
                )}
              </select>
              {isTargetSessionOffline && (
                <div className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200 leading-snug">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                  <span>
                    Warning: This session is not currently live. Players who signed up for it will still see this announcement in their feed.
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="block text-xs font-medium text-slate-300">
                Message <span className="text-rose-400">*</span>
              </label>
              <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPreviewBody(false)}
                  className={`rounded-md px-2.5 py-0.5 font-medium transition ${
                    !previewBody
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Write
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewBody(true)}
                  className={`rounded-md px-2.5 py-0.5 font-medium transition ${
                    previewBody
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Preview
                </button>
              </div>
            </div>
            {previewBody ? (
              <div className="min-h-[104px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5">
                {body.trim() ? (
                  <MarkdownText
                    text={body}
                    className="text-xs sm:text-sm text-slate-200 leading-relaxed"
                  />
                ) : (
                  <p className="text-xs text-slate-500 italic">Nothing to preview yet.</p>
                )}
              </div>
            ) : (
              <textarea
                rows={4}
                required
                maxLength={4000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write your announcement..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none leading-relaxed"
              />
            )}
            <p className="text-[11px] text-slate-500 mt-1">
              Supports Markdown (**bold**, *italic*, - lists, ### headings, [links](url))
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isPinned}
              onChange={(e) => setIsPinned(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-amber-500"
            />
            <Pin className="w-3.5 h-3.5 text-amber-400" />
            Pin to top of feed
          </label>

          <button
            type="submit"
            disabled={busy || !title.trim() || !body.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 transition"
          >
            <Send className="w-3.5 h-3.5" />
            {busy ? 'Posting...' : 'Post Announcement'}
          </button>
        </div>
      </form>

      {/* Existing Announcements */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-white">
            Published {isClinic ? 'Clinic' : 'Open Gym'} Announcements ({announcements.length})
          </h3>
          <button
            type="button"
            onClick={loadAnnouncements}
            disabled={loading}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 disabled:opacity-50 transition"
            title="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {loading && announcements.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            Loading announcements...
          </div>
        ) : announcements.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-8 text-center text-sm text-slate-500">
            No {isClinic ? 'Clinic' : 'Open Gym'} announcements posted yet.
          </div>
        ) : (
          <div className="space-y-3">
            {announcements.map((ann) => {
              const badge = AUDIENCE_BADGE[ann.audience] || AUDIENCE_BADGE.all;
              return (
                <div
                  key={ann.id}
                  className={`rounded-xl border p-4 space-y-2 ${
                    ann.is_pinned
                      ? 'border-amber-500/35 bg-amber-950/15'
                      : 'border-slate-800 bg-slate-950/60'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ann.is_pinned && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                            <Pin className="w-2.5 h-2.5" />
                            Pinned
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                        >
                          <Users className="w-2.5 h-2.5" />
                          {badge.label}
                        </span>
                        {ann.session_label && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                            <Calendar className="w-2.5 h-2.5" />
                            {ann.session_label}
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-bold text-white">{ann.title}</h4>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleTogglePin(ann)}
                        title={ann.is_pinned ? 'Unpin' : 'Pin to top'}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:bg-slate-800 hover:text-amber-200 disabled:opacity-40 transition"
                      >
                        {ann.is_pinned ? (
                          <>
                            <PinOff className="w-3 h-3" />
                            Unpin
                          </>
                        ) : (
                          <>
                            <Pin className="w-3 h-3" />
                            Pin
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDelete(ann)}
                        title="Delete announcement"
                        className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:text-rose-300 hover:border-rose-500/40 disabled:opacity-40 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <MarkdownText
                    text={ann.body}
                    className="text-xs sm:text-sm text-slate-200 leading-relaxed"
                  />

                  <div className="text-[11px] text-slate-500">
                    Posted {formatDateTime(ann.created_at)}
                    {ann.author_name ? ` by ${ann.author_name}` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
