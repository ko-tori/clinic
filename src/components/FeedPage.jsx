import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Megaphone,
  Bell,
  MessageSquareText,
  Reply,
  Award,
  CheckCheck,
  RefreshCw,
  Pin,
  LogIn,
  Calendar,
  Users,
  Sparkles,
  CheckCircle2,
  Inbox,
} from 'lucide-react';
import { formatDateTime } from '../lib/clinicAlgorithms';
import MarkdownText from './MarkdownText';

const AUDIENCE_LABELS = {
  all: 'All Users',
  beginner: 'Beginners',
  intermediate: 'Intermediates',
  current_session: 'Session Sign-Ups',
  current_session_confirmed: 'Confirmed Roster',
  personal: 'Personal',
};

function isPersonalFeedbackType(itemType) {
  return (
    itemType === 'coach_note' ||
    itemType === 'feedback_reply' ||
    itemType === 'promotion_update'
  );
}

function isClinicSignupItem(it) {
  return it.item_type === 'notification' && it.category === 'clinic';
}

function isOpenGymSignupItem(it) {
  return it.item_type === 'notification' && it.category === 'opengym';
}

function isClinicAnnouncementItem(it) {
  return it.item_type === 'announcement' && it.category === 'clinic';
}

function isOpenGymAnnouncementItem(it) {
  return it.item_type === 'announcement' && it.category === 'opengym';
}

export default function FeedPage({
  store,
  playerSession,
  onNavigate,
  routeHref,
  onUnreadCountChange,
}) {
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [markingAll, setMarkingAll] = useState(false);
  const [filter, setFilter] = useState('all'); // 'all' | 'clinic_announcements' | 'opengym_announcements' | 'clinic_signups' | 'opengym_signups' | 'personal'
  const [unreadOnly, setUnreadOnly] = useState(false);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await store.getMyFeed();
      const nextItems = Array.isArray(res?.items) ? res.items : [];
      const nextUnread = Number(res?.unread_count || 0);
      setItems(nextItems);
      setUnreadCount(nextUnread);
      if (onUnreadCountChange) onUnreadCountChange(nextUnread);
    } catch (err) {
      setError(err.message || 'Could not load feed.');
    } finally {
      setLoading(false);
    }
  }, [store, onUnreadCountChange]);

  useEffect(() => {
    loadFeed();
  }, [loadFeed, playerSession]);

  const handleMarkAllRead = async () => {
    if (!playerSession || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      await store.markFeedRead(null);
      setItems((prev) => prev.map((it) => ({ ...it, is_unread: false })));
      setUnreadCount(0);
      if (onUnreadCountChange) onUnreadCountChange(0);
    } catch (err) {
      setError(err.message || 'Could not mark feed as read.');
    } finally {
      setMarkingAll(false);
    }
  };

  const handleMarkItemRead = async (item) => {
    if (!playerSession || !item.is_unread) return;
    setItems((prev) =>
      prev.map((it) =>
        it.item_key === item.item_key ? { ...it, is_unread: false } : it
      )
    );
    const nextUnread = Math.max(0, unreadCount - 1);
    setUnreadCount(nextUnread);
    if (onUnreadCountChange) onUnreadCountChange(nextUnread);
    try {
      await store.markFeedRead([item.item_key]);
    } catch {
      // keep optimistic state
    }
  };

  const counts = useMemo(() => {
    let clinicAnnouncements = 0;
    let opengymAnnouncements = 0;
    let clinicSignups = 0;
    let opengymSignups = 0;
    let personal = 0;
    for (const it of items) {
      if (isClinicAnnouncementItem(it)) clinicAnnouncements += 1;
      if (isOpenGymAnnouncementItem(it)) opengymAnnouncements += 1;
      if (isClinicSignupItem(it)) clinicSignups += 1;
      if (isOpenGymSignupItem(it)) opengymSignups += 1;
      if (isPersonalFeedbackType(it.item_type)) personal += 1;
    }
    return {
      all: items.length,
      clinicAnnouncements,
      opengymAnnouncements,
      clinicSignups,
      opengymSignups,
      personal,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      if (unreadOnly && !it.is_unread) return false;
      if (filter === 'clinic_announcements' && !isClinicAnnouncementItem(it)) return false;
      if (filter === 'opengym_announcements' && !isOpenGymAnnouncementItem(it)) return false;
      if (filter === 'clinic_signups' && !isClinicSignupItem(it)) return false;
      if (filter === 'opengym_signups' && !isOpenGymSignupItem(it)) return false;
      if (filter === 'personal' && !isPersonalFeedbackType(it.item_type)) return false;
      return true;
    });
  }, [items, filter, unreadOnly]);

  const handleNavLink = (target, query = '') => (e) => {
    if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onNavigate(target, query);
  };

  const renderItemMeta = (item) => {
    const isOpenGym = item.category === 'opengym';

    if (item.item_type === 'announcement') {
      return {
        icon: Megaphone,
        iconBox: isOpenGym
          ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
          : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
        categoryLabel: isOpenGym ? 'Open Gym Announcement' : 'Clinic Announcement',
        categoryClass: isOpenGym
          ? 'bg-amber-500/15 border-amber-500/30 text-amber-200'
          : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200',
      };
    }

    if (item.item_type === 'coach_note') {
      return {
        icon: MessageSquareText,
        iconBox: 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300',
        categoryLabel: 'Coach Feedback',
        categoryClass: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-200',
      };
    }

    if (item.item_type === 'feedback_reply') {
      return {
        icon: Reply,
        iconBox: 'bg-violet-500/15 border-violet-500/35 text-violet-300',
        categoryLabel: 'Feedback Reply',
        categoryClass: 'bg-violet-500/15 border-violet-500/30 text-violet-200',
      };
    }

    if (item.item_type === 'promotion_update') {
      const approved = item.meta?.status === 'approved';
      return {
        icon: approved ? Award : CheckCircle2,
        iconBox: approved
          ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
          : 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300',
        categoryLabel: approved ? 'Promotion' : 'Feedback Request',
        categoryClass: approved
          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
          : 'bg-cyan-500/15 border-cyan-500/30 text-cyan-200',
      };
    }

    return {
      icon: Bell,
      iconBox: isOpenGym
        ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
        : 'bg-sky-500/15 border-sky-500/30 text-sky-300',
      categoryLabel: isOpenGym ? 'Open Gym Notification' : 'Clinic Notification',
      categoryClass: isOpenGym
        ? 'bg-amber-500/10 border-amber-500/25 text-amber-200'
        : 'bg-sky-500/10 border-sky-500/25 text-sky-200',
    };
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* Header Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
                <Bell className="w-5 h-5 text-cyan-400" />
                {playerSession ? 'My Feed' : 'Announcements Feed'}
              </h1>
              {playerSession && unreadCount > 0 && (
                <span className="inline-flex items-center rounded-full bg-rose-500/20 border border-rose-500/40 px-2.5 py-0.5 text-xs font-bold text-rose-200 tabular-nums">
                  {unreadCount} unread
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              {playerSession
                ? 'Clinic & Open Gym announcements, personal coach feedback, replies, and notifications.'
                : 'General announcements from CCUC Clinic & Open Gym organizers.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {playerSession && unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 transition"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                {markingAll ? 'Marking...' : 'Mark all read'}
              </button>
            )}
            <button
              type="button"
              onClick={loadFeed}
              disabled={loading}
              title="Refresh feed"
              className="rounded-xl border border-slate-700 bg-slate-800/80 p-2 text-slate-300 hover:bg-slate-700 disabled:opacity-50 transition"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Sign-in prompt for guests */}
        {!playerSession && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-emerald-100/90">
              Log in to see personal coach feedback, organizer replies, notifications, and announcements targeted to your skill level or sessions.
            </p>
            <a
              href={routeHref ? routeHref('login') : '../login/'}
              onClick={handleNavLink('login')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              Log In
            </a>
          </div>
        )}

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `All (${counts.all})` },
              { id: 'clinic_announcements', label: `Clinic Announcements (${counts.clinicAnnouncements})` },
              { id: 'opengym_announcements', label: `Open Gym Announcements (${counts.opengymAnnouncements})` },
              ...(playerSession
                ? [
                    { id: 'clinic_signups', label: `Clinic Sign-Ups (${counts.clinicSignups})` },
                    { id: 'opengym_signups', label: `Open Gym Sign-Ups (${counts.opengymSignups})` },
                    { id: 'personal', label: `Personal (${counts.personal})` },
                  ]
                : []),
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  filter === tab.id
                    ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100'
                    : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {playerSession && unreadCount > 0 && (
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={unreadOnly}
                onChange={(e) => setUnreadOnly(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-cyan-500"
              />
              Unread only
            </label>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Feed Items */}
      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-sm text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin mr-2" />
          Loading feed...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-10 text-center space-y-2">
          <Inbox className="w-8 h-8 text-slate-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-300">
            {unreadOnly ? 'All caught up!' : 'Nothing in your feed yet.'}
          </p>
          <p className="text-xs text-slate-500">
            {unreadOnly
              ? 'You have no unread items matching this filter.'
              : 'Announcements, coach feedback, and notifications will appear here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => {
            const meta = renderItemMeta(item);
            const Icon = meta.icon;
            const audienceLabel =
              item.item_type === 'announcement'
                ? AUDIENCE_LABELS[item.audience] || item.audience
                : null;

            return (
              <article
                key={item.item_key}
                onClick={() => handleMarkItemRead(item)}
                className={`rounded-2xl border p-4 sm:p-5 space-y-2.5 transition ${
                  item.is_unread
                    ? 'border-cyan-500/45 bg-slate-900/95 shadow-lg shadow-cyan-950/30 cursor-pointer hover:border-cyan-400/60'
                    : 'border-slate-800 bg-slate-900/70'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${meta.iconBox}`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${meta.categoryClass}`}
                      >
                        {meta.categoryLabel}
                      </span>

                      {item.is_pinned && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                          <Pin className="w-2.5 h-2.5" />
                          Pinned
                        </span>
                      )}

                      {audienceLabel && item.audience !== 'all' && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-950/70 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                          <Users className="w-2.5 h-2.5 text-slate-400" />
                          {audienceLabel}
                        </span>
                      )}

                      {item.session_label && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-800 bg-slate-950/60 px-2 py-0.5 text-[10px] font-medium text-slate-400">
                          <Calendar className="w-2.5 h-2.5" />
                          {item.session_label}
                        </span>
                      )}

                      {item.is_unread && (
                        <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-cyan-500/20 border border-cyan-400/40 px-2 py-0.5 text-[10px] font-bold text-cyan-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                          New
                        </span>
                      )}
                    </div>

                    <h2 className="text-sm sm:text-base font-bold text-white leading-snug">
                      {item.title}
                    </h2>

                    {item.body &&
                      (item.item_type === 'announcement' ? (
                        <MarkdownText
                          text={item.body}
                          className="text-xs sm:text-sm text-slate-200 leading-relaxed"
                        />
                      ) : (
                        <p className="text-xs sm:text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                          {item.body}
                        </p>
                      ))}

                    {/* Original feedback quote for organizer replies */}
                    {item.item_type === 'feedback_reply' && item.meta?.original_message && (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-400">
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 block mb-0.5">
                          Your feedback
                        </span>
                        <p className="line-clamp-3 whitespace-pre-wrap">
                          {item.meta.original_message}
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                      <span>
                        {item.author_name ? `${item.author_name} · ` : ''}
                        {formatDateTime(item.created_at)}
                      </span>

                      {(item.item_type === 'coach_note' ||
                        item.item_type === 'feedback_reply' ||
                        item.item_type === 'promotion_update') && (
                        <a
                          href={routeHref ? routeHref('profile', '?tab=feedback') : '../profile/?tab=feedback'}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMarkItemRead(item);
                            handleNavLink('profile', '?tab=feedback')(e);
                          }}
                          className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300 font-semibold transition"
                        >
                          <Sparkles className="w-3 h-3" />
                          View in Profile
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
