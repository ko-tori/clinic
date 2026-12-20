import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  MessageSquareText,
  Clock,
  Phone,
  Award,
  Send,
  Calendar,
  Inbox,
  Star,
  Search,
  Trash2,
  Check,
  RotateCcw,
  EyeOff,
  User,
  Reply,
  X,
  Link2,
} from 'lucide-react';
import { formatDateTime, formatPhone } from '../../lib/clinicAlgorithms';
import { confirmDialog } from '../../lib/confirmDialog';
import { FEEDBACK_CATEGORIES } from './ClinicFeedback';
import AdminPlayerProfileModal from '../AdminPlayerProfileModal';
import PlayerSelector from '../PlayerSelector';

const CATEGORY_META = {
  general: {
    label: 'General',
    badge: 'bg-slate-500/15 border-slate-500/30 text-slate-200',
  },
  drills: {
    label: 'Drills & Coaching',
    badge: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300',
  },
  format: {
    label: 'Sign-Up & Format',
    badge: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300',
  },
  website: {
    label: 'Website / App',
    badge: 'bg-violet-500/15 border-violet-500/30 text-violet-300',
  },
  other: {
    label: 'Other',
    badge: 'bg-amber-500/15 border-amber-500/30 text-amber-300',
  },
};

export default function ClinicAdminPromotionsTab({
  store,
  requests = [],
  feedbackSubmissions = [],
  players = [],
  onRefresh,
  onToast,
}) {
  const [noteDrafts, setNoteDrafts] = useState({});
  const [busyState, setBusyState] = useState(null); // { id, action: 'respond' | 'approve' } | null
  const [feedbackBusyId, setFeedbackBusyId] = useState('');
  const [replyOpenIds, setReplyOpenIds] = useState({});
  const [replyDrafts, setReplyDrafts] = useState({});
  const [linkOpenIds, setLinkOpenIds] = useState({});
  const [linkDrafts, setLinkDrafts] = useState({});
  const [reviewedReplyOpenIds, setReviewedReplyOpenIds] = useState({});
  const [reviewedReplyDrafts, setReviewedReplyDrafts] = useState({});
  const [reviewedReplyBusyId, setReviewedReplyBusyId] = useState('');
  const [inspectingPlayer, setInspectingPlayer] = useState(null);
  const [feedbackStatusFilter, setFeedbackStatusFilter] = useState('unread'); // all | unread | reviewed
  const [feedbackCategoryFilter, setFeedbackCategoryFilter] = useState('all');
  const [feedbackSearch, setFeedbackSearch] = useState('');

  const playersByPhone = useMemo(
    () => Object.fromEntries((players || []).map((p) => [p.phone, p])),
    [players]
  );

  const openPlayerProfile = (phone, fallbackPlayer = null) => {
    const found = (phone && playersByPhone[phone]) || fallbackPlayer || null;
    if (found) setInspectingPlayer(found);
  };

  const { pending, reviewed } = useMemo(() => {
    return {
      pending: requests.filter((r) => r.status === 'pending'),
      reviewed: requests.filter((r) => r.status !== 'pending'),
    };
  }, [requests]);

  const feedbackSummary = useMemo(() => {
    const total = feedbackSubmissions.length;
    let unread = 0;
    let reviewedCount = 0;
    let ratingSum = 0;
    let ratingCount = 0;
    const byCategory = {};
    for (const cat of FEEDBACK_CATEGORIES) {
      byCategory[cat.id] = 0;
    }

    for (const item of feedbackSubmissions) {
      if (item.is_reviewed) reviewedCount += 1;
      else unread += 1;

      if (typeof item.rating === 'number' && item.rating >= 1 && item.rating <= 5) {
        ratingSum += item.rating;
        ratingCount += 1;
      }

      const catKey = CATEGORY_META[item.category] ? item.category : 'general';
      byCategory[catKey] = (byCategory[catKey] || 0) + 1;
    }

    return {
      total,
      unread,
      reviewedCount,
      ratingCount,
      avgRating: ratingCount > 0 ? (ratingSum / ratingCount).toFixed(1) : null,
      byCategory,
    };
  }, [feedbackSubmissions]);

  const filteredFeedback = useMemo(() => {
    const q = feedbackSearch.trim().toLowerCase();
    return feedbackSubmissions.filter((item) => {
      if (feedbackStatusFilter === 'unread' && item.is_reviewed) return false;
      if (feedbackStatusFilter === 'reviewed' && !item.is_reviewed) return false;
      if (feedbackCategoryFilter !== 'all' && item.category !== feedbackCategoryFilter) {
        return false;
      }
      if (q) {
        const haystack = [
          item.message,
          item.admin_reply,
          item.submitter_name,
          item.player?.name,
          item.player_phone,
          CATEGORY_META[item.category]?.label || item.category,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [feedbackSubmissions, feedbackStatusFilter, feedbackCategoryFilter, feedbackSearch]);

  const handleOpenReply = (item) => {
    setReplyOpenIds((prev) => ({ ...prev, [item.id]: true }));
    setReplyDrafts((prev) => ({
      ...prev,
      [item.id]: prev[item.id] !== undefined ? prev[item.id] : item.admin_reply || '',
    }));
  };

  const handleCancelReply = (itemId) => {
    setReplyOpenIds((prev) => {
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  };

  const handleSendFeedbackReply = async (item) => {
    const reply = (replyDrafts[item.id] || '').trim();
    if (!reply) {
      onToast('Please enter a reply before sending.', 'error');
      return;
    }
    setFeedbackBusyId(item.id);
    try {
      await store.replyToFeedbackSubmission(item.id, reply);
      setReplyOpenIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      setReplyDrafts((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      await onRefresh();
      onToast(
        item.admin_reply
          ? 'Reply updated and player notified.'
          : 'Reply sent to player profile.'
      );
    } catch (err) {
      onToast(err.message || 'Could not send reply.', 'error');
    } finally {
      setFeedbackBusyId('');
    }
  };

  const handleLinkFeedbackPlayer = async (item) => {
    const selectedPlayer = linkDrafts[item.id];
    if (!selectedPlayer?.phone) {
      onToast('Please select a player to link.', 'error');
      return;
    }
    setFeedbackBusyId(item.id);
    try {
      await store.linkFeedbackToPlayer(item.id, selectedPlayer.phone);
      setLinkOpenIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      setLinkDrafts((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      await onRefresh();
      onToast(`Linked feedback to ${selectedPlayer.name}. You can now reply.`);
    } catch (err) {
      onToast(err.message || 'Could not link player.', 'error');
    } finally {
      setFeedbackBusyId('');
    }
  };

  const handleToggleFeedbackReviewed = async (item) => {
    setFeedbackBusyId(item.id);
    try {
      await store.toggleFeedbackReviewed(item.id, !item.is_reviewed);
      await onRefresh();
      onToast(!item.is_reviewed ? 'Feedback marked as reviewed.' : 'Feedback marked as unread.');
    } catch (err) {
      onToast(err.message || 'Could not update feedback status.', 'error');
    } finally {
      setFeedbackBusyId('');
    }
  };

  const handleDeleteFeedback = async (item) => {
    const ok = await confirmDialog({
      title: 'Delete Feedback Submission?',
      message: 'This will permanently remove this feedback submission from the summary.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;

    setFeedbackBusyId(item.id);
    try {
      await store.deleteFeedbackSubmission(item.id);
      await onRefresh();
      onToast('Feedback submission deleted.');
    } catch (err) {
      onToast(err.message || 'Could not delete feedback.', 'error');
    } finally {
      setFeedbackBusyId('');
    }
  };

  const handleSendReviewedReply = async (req) => {
    const text = (reviewedReplyDrafts[req.id] || '').trim();
    if (!text) {
      onToast('Please enter a note before sending.', 'error');
      return;
    }
    setReviewedReplyBusyId(req.id);
    try {
      await store.addPlayerProfileNote(req.player_phone, text);
      setReviewedReplyOpenIds((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      setReviewedReplyDrafts((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      await onRefresh();
      onToast(`Sent profile note to ${req.player?.name || 'player'}.`);
    } catch (err) {
      onToast(err.message || 'Could not send note.', 'error');
    } finally {
      setReviewedReplyBusyId('');
    }
  };

  const handleReview = async (req, action) => {
    const note = (noteDrafts[req.id] || '').trim();
    if (action === 'respond' && !note) {
      onToast('Please enter a profile note before responding.', 'error');
      return;
    }

    if (action === 'approve') {
      const playerName = req.player?.name || 'this player';
      const ok = await confirmDialog({
        title: `Promote ${playerName} to Intermediate?`,
        message: note
          ? `This will promote ${playerName} to Intermediate and add your profile note to their profile.`
          : `This will promote ${playerName} to Intermediate and notify them of their promotion.`,
        confirmLabel: 'Promote to Intermediate',
      });
      if (!ok) return;
    }

    setBusyState({ id: req.id, action });
    try {
      const res = await store.reviewPromotionRequest(req.id, action, note);
      if (!res?.ok) {
        throw new Error(res?.error || 'Could not process request.');
      }
      setNoteDrafts((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      await onRefresh();
      onToast(
        action === 'approve'
          ? `Promoted ${req.player?.name || 'player'} to Intermediate!`
          : `Sent profile note to ${req.player?.name || 'player'}.`
      );
    } catch (err) {
      onToast(err.message || 'Action failed.', 'error');
    } finally {
      setBusyState(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Submitted Clinic Feedback Summary */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Inbox className="w-5 h-5 text-cyan-400" />
              Submitted Feedback Summary ({feedbackSummary.total})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              General clinic feedback submitted by players through the Clinic Extras feedback form.
            </p>
          </div>
        </div>

        {/* KPI Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Total
            </div>
            <div className="text-xl font-bold text-white mt-0.5">{feedbackSummary.total}</div>
          </div>
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300/90">
              Unread
            </div>
            <div className="text-xl font-bold text-amber-200 mt-0.5">{feedbackSummary.unread}</div>
          </div>
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300/90">
              Reviewed
            </div>
            <div className="text-xl font-bold text-emerald-200 mt-0.5">
              {feedbackSummary.reviewedCount}
            </div>
          </div>
          <div className="rounded-xl border border-violet-500/25 bg-violet-500/5 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-violet-300/90">
              Avg Rating
            </div>
            <div className="text-xl font-bold text-white mt-0.5 flex items-center gap-1.5">
              {feedbackSummary.avgRating ? (
                <>
                  <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                  <span>{feedbackSummary.avgRating}</span>
                  <span className="text-xs font-normal text-slate-400">
                    ({feedbackSummary.ratingCount})
                  </span>
                </>
              ) : (
                <span className="text-slate-500">—</span>
              )}
            </div>
          </div>
        </div>

        {/* Category Breakdown & Filters */}
        {feedbackSummary.total > 0 && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFeedbackCategoryFilter('all')}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                  feedbackCategoryFilter === 'all'
                    ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100'
                    : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:border-slate-600'
                }`}
              >
                All Topics ({feedbackSummary.total})
              </button>
              {FEEDBACK_CATEGORIES.map((cat) => {
                const count = feedbackSummary.byCategory[cat.id] || 0;
                const active = feedbackCategoryFilter === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() =>
                      setFeedbackCategoryFilter(active ? 'all' : cat.id)
                    }
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                      active
                        ? 'border-violet-400/60 bg-violet-500/20 text-violet-100'
                        : 'border-slate-800 bg-slate-950/50 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    {cat.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950/70 p-0.5 text-xs">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'unread', label: `Unread (${feedbackSummary.unread})` },
                  { id: 'reviewed', label: `Reviewed (${feedbackSummary.reviewedCount})` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFeedbackStatusFilter(opt.id)}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                      feedbackStatusFilter === opt.id
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={feedbackSearch}
                  onChange={(e) => setFeedbackSearch(e.target.value)}
                  placeholder="Search feedback or submitter..."
                  className="w-full rounded-xl border border-slate-800 bg-slate-950/70 pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* Submissions List */}
        {feedbackSummary.total === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-8 text-center text-sm text-slate-500">
            No clinic feedback submissions yet.
          </div>
        ) : filteredFeedback.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-6 text-center text-xs text-slate-400">
            No feedback matches your current filters.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredFeedback.map((item) => {
              const catMeta = CATEGORY_META[item.category] || CATEGORY_META.general;
              const isBusy = feedbackBusyId === item.id;
              const displayName = item.is_anonymous
                ? null
                : item.submitter_name || item.player?.name || null;

              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-4 space-y-2.5 transition ${
                    item.is_reviewed
                      ? 'border-slate-800/80 bg-slate-950/40'
                      : 'border-cyan-500/30 bg-slate-950/80'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${catMeta.badge}`}
                      >
                        {catMeta.label}
                      </span>

                      {typeof item.rating === 'number' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                          {item.rating}/5
                        </span>
                      )}

                      {displayName ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-white">
                          <User className="w-3.5 h-3.5 text-slate-400" />
                          {!item.is_anonymous && item.player_phone && (playersByPhone[item.player_phone] || item.player) ? (
                            <button
                              type="button"
                              onClick={() => openPlayerProfile(item.player_phone, item.player)}
                              title="View player profile"
                              className="text-left font-semibold text-white hover:text-cyan-300 hover:underline decoration-cyan-400/70 underline-offset-2 transition"
                            >
                              {displayName}
                            </button>
                          ) : (
                            <span>{displayName}</span>
                          )}
                          {item.player_phone && (
                            <span className="font-normal text-slate-400">
                              ({formatPhone(item.player_phone)})
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                          Anonymous
                        </span>
                      )}

                      <span className="text-slate-500">
                        · {formatDateTime(item.created_at)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!item.is_anonymous && item.player_phone ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            replyOpenIds[item.id]
                              ? handleCancelReply(item.id)
                              : handleOpenReply(item)
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40 transition"
                        >
                          <Reply className="w-3 h-3" />
                          {item.admin_reply ? 'Edit Reply' : 'Reply'}
                        </button>
                      ) : !item.is_anonymous && !item.player_phone ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            setLinkOpenIds((prev) => ({
                              ...prev,
                              [item.id]: !prev[item.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/15 px-2.5 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40 transition"
                        >
                          <Link2 className="w-3 h-3" />
                          Link Player
                        </button>
                      ) : null}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleFeedbackReviewed(item)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-40 ${
                          item.is_reviewed
                            ? 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                            : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                        }`}
                      >
                        {item.is_reviewed ? (
                          <>
                            <RotateCcw className="w-3 h-3" />
                            Mark Unread
                          </>
                        ) : (
                          <>
                            <Check className="w-3 h-3" />
                            Mark Reviewed
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDeleteFeedback(item)}
                        title="Delete submission"
                        aria-label="Delete submission"
                        className="inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:text-rose-300 hover:border-rose-500/40 disabled:opacity-40 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {item.message}
                  </p>

                  {item.admin_reply && !replyOpenIds[item.id] && (
                    <div className="rounded-xl border border-cyan-500/25 bg-cyan-950/25 px-3.5 py-2.5 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-cyan-300 inline-flex items-center gap-1">
                          <Reply className="w-3 h-3" />
                          Organizer Reply
                          {item.replied_by_name ? ` · ${item.replied_by_name}` : ''}
                        </span>
                        {item.replied_at && (
                          <span className="text-slate-400">
                            {formatDateTime(item.replied_at)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-slate-100 whitespace-pre-wrap leading-relaxed">
                        {item.admin_reply}
                      </p>
                    </div>
                  )}

                  {linkOpenIds[item.id] && !item.is_anonymous && !item.player_phone && (
                    <div className="rounded-xl border border-violet-500/30 bg-slate-900/90 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-violet-300 flex items-center gap-1.5">
                          <Link2 className="w-3.5 h-3.5" />
                          Link Feedback to Player Account
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Enables replies &amp; feed notification
                        </span>
                      </div>
                      <PlayerSelector
                        players={players}
                        value={linkDrafts[item.id] || null}
                        onChange={(p) =>
                          setLinkDrafts((prev) => ({
                            ...prev,
                            [item.id]: p,
                          }))
                        }
                        placeholder={
                          item.submitter_name
                            ? `Search for "${item.submitter_name}" or phone...`
                            : 'Search player by name or phone...'
                        }
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            setLinkOpenIds((prev) => {
                              const next = { ...prev };
                              delete next[item.id];
                              return next;
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 disabled:opacity-40 transition"
                        >
                          <X className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || !linkDrafts[item.id]?.phone}
                          onClick={() => handleLinkFeedbackPlayer(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-violet-400 disabled:opacity-40 transition"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          {isBusy ? 'Linking...' : 'Link Account'}
                        </button>
                      </div>
                    </div>
                  )}

                  {replyOpenIds[item.id] && (
                    <div className="rounded-xl border border-cyan-500/30 bg-slate-900/90 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                          {item.admin_reply ? 'Edit Reply' : 'Reply to Player'}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Shown on their Profile → Feedback tab
                        </span>
                      </div>
                      <textarea
                        rows={3}
                        maxLength={4000}
                        value={replyDrafts[item.id] ?? ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        placeholder="Write a reply to this player's feedback..."
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleCancelReply(item.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 disabled:opacity-40 transition"
                        >
                          <X className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || !(replyDrafts[item.id] || '').trim()}
                          onClick={() => handleSendFeedbackReply(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 transition"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {isBusy ? 'Sending...' : item.admin_reply ? 'Update Reply' : 'Send Reply'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <div>
                      {item.is_reviewed && item.reviewed_at && (
                        <>
                          Reviewed {formatDateTime(item.reviewed_at)}
                          {item.reviewed_by_name ? ` by ${item.reviewed_by_name}` : ''}
                        </>
                      )}
                    </div>
                    {item.is_anonymous ? (
                      <span className="text-slate-500 italic">
                        Anonymous submission — cannot reply
                      </span>
                    ) : !item.player_phone ? (
                      <span className="text-slate-500 italic">
                        Submitted while logged out — click &ldquo;Link Player&rdquo; to reply
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pending Requests */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <MessageSquareText className="w-5 h-5 text-violet-400" />
              Pending Feedback Requests ({pending.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Respond with a coach note that appears on the player&apos;s profile, or promote a
              Beginner player to Intermediate.
            </p>
          </div>
        </div>

        {pending.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-8 text-center text-sm text-slate-500">
            No pending feedback requests right now.
          </div>
        ) : (
          <div className="space-y-4">
            {pending.map((req) => {
              const player = req.player || {};
              const isBusy = busyState?.id === req.id;
              const isResponding = isBusy && busyState?.action === 'respond';
              const isPromoting = isBusy && busyState?.action === 'approve';
              const draft = noteDrafts[req.id] || '';
              const recentNotes = (player.profile_notes || []).slice(0, 3);

              return (
                <div
                  key={req.id}
                  className="rounded-2xl border border-violet-500/30 bg-slate-950/70 p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openPlayerProfile(req.player_phone, player)}
                          title="View player profile"
                          className="text-base font-bold text-white hover:text-cyan-300 hover:underline decoration-cyan-400/70 underline-offset-2 transition text-left"
                        >
                          {player.name || 'Unknown Player'}
                        </button>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                            player.skill_level === 'Intermediate'
                              ? 'bg-violet-500/15 border-violet-500/35 text-violet-200'
                              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                          }`}
                        >
                          {player.skill_level || 'Beginner'}
                        </span>
                        {player.preferred_position && (
                          <span className="rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                            {player.preferred_position}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-slate-500" />
                          {formatPhone(req.player_phone)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-500" />
                          {player.attendance_count || 0} clinic
                          {(player.attendance_count || 0) === 1 ? '' : 's'} attended
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-500" />
                          Requested {formatDateTime(req.created_at)}
                        </span>
                      </div>
                    </div>

                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/35 px-2.5 py-1 text-xs font-semibold text-amber-300">
                      <Clock className="w-3.5 h-3.5" />
                      Pending
                    </span>
                  </div>

                  {req.player_note && (
                    <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-3.5 py-2.5 text-xs text-slate-200">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-1">
                        Player Note
                      </span>
                      <p className="whitespace-pre-wrap leading-relaxed">{req.player_note}</p>
                    </div>
                  )}

                  {recentNotes.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <MessageSquareText className="w-3.5 h-3.5 text-cyan-400" />
                        Existing Coach Notes ({player.profile_notes.length})
                      </div>
                      <div className="space-y-1.5">
                        {recentNotes.map((n) => (
                          <div
                            key={n.id}
                            className="rounded-lg border border-slate-800/80 bg-slate-900/50 px-3 py-2 text-xs text-slate-300"
                          >
                            <p className="whitespace-pre-wrap">{n.note}</p>
                            <span className="text-[10px] text-slate-500 block mt-0.5">
                              {formatDateTime(n.created_at)}
                              {n.author_name ? ` · ${n.author_name}` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Admin Feedback & Actions */}
                  <div className="pt-2 border-t border-slate-800/80 space-y-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        Profile Note / Feedback{' '}
                        <span className="text-slate-500">
                          (required to respond, optional if accepting)
                        </span>
                      </label>
                      <textarea
                        rows={2}
                        value={draft}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="e.g. Great progress on passing! Work on consistent serve receive and we'll revisit next month."
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isBusy || !draft.trim()}
                        onClick={() => handleReview(req, 'respond')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40 disabled:cursor-not-allowed transition"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {isResponding ? 'Saving...' : 'Respond with Profile Note'}
                      </button>

                      {player.skill_level !== 'Intermediate' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReview(req, 'approve')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
                        >
                          <Award className="w-3.5 h-3.5" />
                          {isPromoting ? 'Promoting...' : 'Promote to Intermediate'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Reviewed Requests History */}
      {reviewed.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-300">
            Reviewed Requests ({reviewed.length})
          </h3>
          <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/50 overflow-hidden">
            {reviewed.map((req) => {
              const isReplyOpen = Boolean(reviewedReplyOpenIds[req.id]);
              const isReplyBusy = reviewedReplyBusyId === req.id;
              return (
                <div key={req.id} className="p-3.5 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openPlayerProfile(req.player_phone, req.player)}
                          title="View player profile"
                          className="font-semibold text-white hover:text-cyan-300 hover:underline decoration-cyan-400/70 underline-offset-2 transition text-left"
                        >
                          {req.player?.name || 'Unknown'}
                        </button>
                        <span className="text-slate-400">{formatPhone(req.player_phone)}</span>
                        {req.reviewed_at && (
                          <span className="text-slate-500">
                            · Reviewed {formatDateTime(req.reviewed_at)}
                            {req.reviewed_by_name ? ` by ${req.reviewed_by_name}` : ''}
                          </span>
                        )}
                      </div>
                      {req.admin_response && (
                        <p className="text-slate-300 whitespace-pre-wrap">
                          Note: {req.admin_response}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isReplyBusy}
                        onClick={() =>
                          setReviewedReplyOpenIds((prev) => ({
                            ...prev,
                            [req.id]: !prev[req.id],
                          }))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40 transition"
                      >
                        <Reply className="w-3 h-3" />
                        Reply
                      </button>

                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold shrink-0 ${
                          req.status === 'approved'
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
                        }`}
                      >
                        {req.status === 'approved' ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            Promoted
                          </>
                        ) : (
                          <>
                            <MessageSquareText className="w-3 h-3" />
                            Responded
                          </>
                        )}
                      </span>
                    </div>
                  </div>

                  {isReplyOpen && (
                    <div className="rounded-xl border border-cyan-500/30 bg-slate-900/90 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                          Send Follow-Up Profile Note
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Added to their Profile → Feedback tab
                        </span>
                      </div>
                      <textarea
                        rows={2}
                        maxLength={4000}
                        value={reviewedReplyDrafts[req.id] ?? ''}
                        onChange={(e) =>
                          setReviewedReplyDrafts((prev) => ({
                            ...prev,
                            [req.id]: e.target.value,
                          }))
                        }
                        placeholder="Write a follow-up coach note..."
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isReplyBusy}
                          onClick={() =>
                            setReviewedReplyOpenIds((prev) => {
                              const next = { ...prev };
                              delete next[req.id];
                              return next;
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 disabled:opacity-40 transition"
                        >
                          <X className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isReplyBusy || !(reviewedReplyDrafts[req.id] || '').trim()}
                          onClick={() => handleSendReviewedReply(req)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 transition"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {isReplyBusy ? 'Sending...' : 'Send Note'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {inspectingPlayer && (
        <AdminPlayerProfileModal
          player={inspectingPlayer}
          scope="clinic"
          onClose={() => setInspectingPlayer(null)}
        />
      )}
    </div>
  );
}
