import { supabase } from './supabaseClient';
import {
  DEFAULT_BEGINNER_CAP,
  DEFAULT_EVENT_TIME,
  DEFAULT_INTERMEDIATE_CAP,
  DEFAULT_LOCATION,
  DEFAULT_PITY_TICKETS_GAIN,
  FIRST_SESSION_DATE,
  hasSessionHappened,
  isClinicAttendanceStatus,
  normalizePhone,
  runWeightedIntermediateLottery,
  runWeightedJointClinicLottery,
} from './clinicAlgorithms';

function toE164Phone(rawPhone) {
  const trimmed = String(rawPhone || '').trim();
  const digits = normalizePhone(trimmed);
  if (digits.length === 10) return `+1${digits}`;
  if (trimmed.startsWith('+') && digits.length >= 10) return `+${digits}`;
  return digits ? `+${digits}` : '';
}

export function createStore() {
  return createSupabaseStore();
}

// ============================================================================
// LIVE SUPABASE STORE
// ============================================================================
function createSupabaseStore() {
  async function logAudit({
    category,
    action,
    summary,
    targetType = null,
    targetId = null,
    targetLabel = null,
    metadata = {},
  }) {
    try {
      await supabase.rpc('log_clinic_audit_event', {
        p_category: category,
        p_action: action,
        p_summary: summary,
        p_target_type: targetType,
        p_target_id: targetId != null ? String(targetId) : null,
        p_target_label: targetLabel,
        p_metadata: metadata || {},
      });
    } catch {
      // Never block primary admin actions if audit logging fails
    }
  }

  async function dispatchPushNotification(payload) {
    try {
      const { data, error } = await supabase.functions.invoke('send-push-notification', {
        body: payload,
      });
      if (error) {
        console.warn('[push] send-push-notification error:', error, payload);
      } else if (data && data.ok === false && !data.skipped) {
        console.warn('[push] send-push-notification rejected:', data, payload);
      }
    } catch (err) {
      console.warn('[push] send-push-notification failed:', err, payload);
    }
  }

  return {
    isDemo: false,

    async getAdminSession() {
      const { data, error } = await supabase.auth.getSession();
      if (error || !data?.session) return null;

      // RLS allows matching by either user_id (email login) or player_phone (SMS login)
      const { data: adminRow, error: adminErr } = await supabase
        .from('clinic_admins')
        .select('user_id, email, name, player_phone')
        .limit(1)
        .maybeSingle();

      if (!adminErr && adminRow) {
        return { ...data.session, admin: adminRow, isHostOnly: false };
      }

      // Otherwise check if this authenticated player hosts at least one clinic week
      const { data: hostedRows, error: hostErr } = await supabase
        .from('clinic_sessions')
        .select('id')
        .limit(1);

      if (!hostErr && Array.isArray(hostedRows) && hostedRows.length > 0) {
        return { ...data.session, admin: null, isHostOnly: true };
      }

      return null;
    },

    async signInAdmin(email, password) {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (error) throw error;

      const { data: adminRow, error: adminErr } = await supabase
        .from('clinic_admins')
        .select('user_id, email, name, player_phone')
        .limit(1)
        .maybeSingle();

      if (adminErr || !adminRow) {
        await supabase.auth.signOut();
        throw new Error(
          'This account is not authorized as a Clinic Admin. Add your user ID to public.clinic_admins.'
        );
      }

      return { ...data.session, admin: adminRow };
    },

    async signInAdminWithSms(phone, token) {
      const e164 = toE164Phone(phone);
      const cleanToken = String(token || '').replace(/\s+/g, '');
      if (!cleanToken) throw new Error('Please enter the 6-digit SMS code.');
      const { data, error } = await supabase.auth.verifyOtp({
        phone: e164,
        token: cleanToken,
        type: 'sms',
      });
      if (error) throw error;

      const { data: adminRow, error: adminErr } = await supabase
        .from('clinic_admins')
        .select('user_id, email, name, player_phone')
        .limit(1)
        .maybeSingle();

      if (adminErr || !adminRow) {
        await supabase.auth.signOut();
        throw new Error(
          'This phone number is not linked to a Clinic Admin account.'
        );
      }

      return { ...data.session, admin: adminRow };
    },

    async signOutAdmin() {
      await supabase.auth.signOut();
    },

    async getPlayerSession() {
      const { data, error } = await supabase.auth.getSession();
      if (error || !data?.session?.user) return null;
      let phone = normalizePhone(data.session.user.phone || '');
      if (phone.length < 10) {
        // Resolve linked player_phone for admins signed in via Email/Password
        const [clinicAdm, ogAdm] = await Promise.all([
          supabase.from('clinic_admins').select('player_phone').limit(1).maybeSingle(),
          supabase.from('opengym_admins').select('player_phone').limit(1).maybeSingle(),
        ]);
        phone = normalizePhone(
          clinicAdm.data?.player_phone || ogAdm.data?.player_phone || ''
        );
      }
      if (phone.length < 10) return null;
      return {
        user: data.session.user,
        phone,
      };
    },

    async sendSmsOtp(phone, channel = 'sms') {
      const e164 = toE164Phone(phone);
      if (normalizePhone(phone).length < 10) {
        throw new Error('Please enter a valid 10-digit phone number.');
      }
      const { error } = await supabase.auth.signInWithOtp({
        phone: e164,
        options: {
          channel: channel === 'whatsapp' ? 'whatsapp' : 'sms',
        },
      });
      if (error) throw error;
      return { ok: true, phone: e164, channel };
    },

    async verifySmsOtp(phone, token) {
      const e164 = toE164Phone(phone);
      const cleanToken = String(token || '').replace(/\s+/g, '');
      if (!cleanToken) throw new Error('Please enter the 6-digit SMS code.');
      const { data, error } = await supabase.auth.verifyOtp({
        phone: e164,
        token: cleanToken,
        type: 'sms',
      });
      if (error) throw error;
      return {
        user: data.user,
        phone: normalizePhone(data.user?.phone || e164),
      };
    },

    async signOutPlayer() {
      await supabase.auth.signOut();
    },

    async getMyPlayerProfile() {
      const { data, error } = await supabase.rpc('get_my_player_profile');
      if (error) throw error;
      return data;
    },

    async getMyOpenGymMatches() {
      const { data, error } = await supabase.rpc('get_my_opengym_matches');
      if (error) throw error;
      return data;
    },

    async updateMyPlayerName(name) {
      const { data, error } = await supabase.rpc('update_my_player_name', {
        p_name: name,
      });
      if (error) throw error;
      return data;
    },

    async updateMyPreferredPosition(position) {
      const { data, error } = await supabase.rpc('update_my_preferred_position', {
        p_position: position || '',
      });
      if (error) throw error;
      return data;
    },

    async updateMyPreferredPositions(positions) {
      const { data, error } = await supabase.rpc('update_my_preferred_positions', {
        p_positions: Array.isArray(positions) ? positions : [],
      });
      if (error) throw error;
      return data;
    },

    async updateMyOnboardingInfo({ name = null, heardAbout = '', selfSkill = '', markComplete = true } = {}) {
      const { data, error } = await supabase.rpc('update_my_onboarding_info', {
        p_name: name,
        p_heard_about: String(heardAbout || '').trim() || null,
        p_self_skill: String(selfSkill || '').trim() || null,
        p_mark_complete: Boolean(markComplete),
      });
      if (error) throw error;
      return data;
    },

    async updateMyNotificationPreferences(prefs) {
      const { data, error } = await supabase.rpc('update_my_notification_preferences', {
        p_prefs: prefs,
      });
      if (error) throw error;
      return data;
    },

    async acknowledgeMyPromotion() {
      const { data, error } = await supabase.rpc('acknowledge_my_promotion');
      if (error) throw error;
      return data;
    },

    async saveMyPushSubscription({ endpoint, p256dh, auth, userAgent }) {
      const { data, error } = await supabase.rpc('save_my_push_subscription', {
        p_endpoint: endpoint,
        p_p256dh: p256dh,
        p_auth: auth,
        p_user_agent: userAgent || null,
      });
      if (error) throw error;
      return data;
    },

    async deleteMyPushSubscription(endpoint) {
      const { data, error } = await supabase.rpc('delete_my_push_subscription', {
        p_endpoint: endpoint,
      });
      if (error) throw error;
      return data;
    },

    async requestIntermediatePromotion(note = '') {
      const { data, error } = await supabase.rpc('request_intermediate_promotion', {
        p_note: note || '',
      });
      if (error) throw error;
      return data;
    },

    async submitClinicFeedback({
      message,
      category = 'general',
      rating = null,
      submitterName = '',
      isAnonymous = false,
    }) {
      const { data, error } = await supabase.rpc('submit_clinic_feedback', {
        p_message: message || '',
        p_category: category || 'general',
        p_rating: rating != null ? Number(rating) : null,
        p_submitter_name: submitterName || null,
        p_is_anonymous: Boolean(isAnonymous),
      });
      if (error) throw error;
      return data;
    },

    async toggleFeedbackReviewed(feedbackId, isReviewed) {
      let reviewerName = null;
      if (isReviewed) {
        try {
          const sess = await this.getAdminSession();
          reviewerName = sess?.admin?.name || sess?.admin?.email || null;
        } catch {
          // ignore
        }
      }
      const { error } = await supabase
        .from('clinic_feedback')
        .update({
          is_reviewed: Boolean(isReviewed),
          reviewed_at: isReviewed ? new Date().toISOString() : null,
          reviewed_by_name: isReviewed ? reviewerName : null,
        })
        .eq('id', feedbackId);
      if (error) throw error;
      return { ok: true };
    },

    async replyToFeedbackSubmission(feedbackId, replyText) {
      const trimmed = String(replyText || '').trim();
      if (!trimmed) {
        throw new Error('Please enter a reply before sending.');
      }
      if (trimmed.length > 4000) {
        throw new Error('Reply must be 4,000 characters or fewer.');
      }

      const { data: row, error: fetchErr } = await supabase
        .from('clinic_feedback')
        .select('id, player_phone, submitter_name, is_anonymous, is_reviewed, reviewed_at, reviewed_by_name')
        .eq('id', feedbackId)
        .single();
      if (fetchErr) throw fetchErr;
      if (!row?.player_phone || row.is_anonymous) {
        throw new Error('Cannot reply to an anonymous feedback submission.');
      }

      let adminName = null;
      try {
        const sess = await this.getAdminSession();
        adminName = sess?.admin?.name || sess?.admin?.email || null;
      } catch {
        // ignore
      }

      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from('clinic_feedback')
        .update({
          admin_reply: trimmed,
          replied_at: nowIso,
          replied_by_name: adminName,
          is_reviewed: true,
          reviewed_at: row.is_reviewed && row.reviewed_at ? row.reviewed_at : nowIso,
          reviewed_by_name:
            row.is_reviewed && row.reviewed_by_name ? row.reviewed_by_name : adminName,
        })
        .eq('id', feedbackId);
      if (error) throw error;

      dispatchPushNotification({
        type: 'feedback_results',
        playerPhone: row.player_phone,
        action: 'reply',
        eventKey: `clinic-feedback-reply:${feedbackId}:${Date.now()}`,
      });

      await logAudit({
        category: 'feedback',
        action: 'feedback.reply',
        targetType: 'clinic_feedback',
        targetId: feedbackId,
        targetLabel: row.submitter_name || formatPhone(row.player_phone),
        summary: `Replied to clinic feedback from ${row.submitter_name || formatPhone(row.player_phone)}`,
        metadata: {
          player_phone: row.player_phone,
          reply_length: trimmed.length,
        },
      });

      return { ok: true };
    },

    async linkFeedbackToPlayer(feedbackId, playerPhone) {
      const cleanPhone = normalizePhone(playerPhone);
      if (!cleanPhone) throw new Error('Please select a player to link.');

      const [{ data: playerRow }, { data: fbRow }] = await Promise.all([
        supabase.from('players').select('name').eq('phone', cleanPhone).maybeSingle(),
        supabase.from('clinic_feedback').select('submitter_name, category').eq('id', feedbackId).maybeSingle(),
      ]);

      const { error } = await supabase
        .from('clinic_feedback')
        .update({
          player_phone: cleanPhone,
          is_anonymous: false,
          submitter_name: fbRow?.submitter_name || playerRow?.name || null,
        })
        .eq('id', feedbackId);
      if (error) throw error;

      const label = playerRow?.name || formatPhone(cleanPhone);
      await logAudit({
        category: 'feedback',
        action: 'feedback.link_player',
        targetType: 'clinic_feedback',
        targetId: feedbackId,
        targetLabel: label,
        summary: `Linked feedback submission to ${label}`,
        metadata: { feedback_id: feedbackId, player_phone: cleanPhone },
      });

      return { ok: true };
    },

    async deleteFeedbackSubmission(feedbackId) {
      const { error } = await supabase
        .from('clinic_feedback')
        .delete()
        .eq('id', feedbackId);
      if (error) throw error;
      return { ok: true };
    },

    async reviewPromotionRequest(requestId, action, note = '') {
      const { data: reqRow } = await supabase
        .from('clinic_promotion_requests')
        .select('player_phone, players(name)')
        .eq('id', requestId)
        .maybeSingle();

      const { data, error } = await supabase.rpc('review_promotion_request', {
        p_request_id: requestId,
        p_action: action,
        p_note: note || '',
      });
      if (error) throw error;

      if (!data || data.ok !== false) {
        const playerName = reqRow?.players?.name || reqRow?.player_phone || requestId;
        await logAudit({
          category: 'promotion',
          action: action === 'approve' ? 'promotion.approve' : 'promotion.respond',
          targetType: 'promotion_request',
          targetId: requestId,
          targetLabel: playerName,
          summary:
            action === 'approve'
              ? `Approved Intermediate promotion for ${playerName}${note ? ` — "${note}"` : ''}`
              : `Responded to promotion request for ${playerName}${note ? ` — "${note}"` : ''}`,
          metadata: {
            player_phone: reqRow?.player_phone || null,
            action,
            note: note || '',
          },
        });

        if (reqRow?.player_phone) {
          dispatchPushNotification({
            type: 'feedback_results',
            playerPhone: reqRow.player_phone,
            action,
            eventKey: `feedback:${requestId}:${action}`,
          });
        }
      }
      return data;
    },

    async deleteMyPlayerAccount() {
      const { data, error } = await supabase.rpc('delete_my_player_account');
      if (error) throw error;
      return data;
    },

    async getPublicState() {
      const { data, error } = await supabase.rpc('get_public_clinic_state');
      if (error) throw error;
      return data;
    },

    async submitPublicSignup(
      sessionId,
      name,
      phone,
      asSpectator = false,
      { heardAbout = '', selfSkill = '' } = {}
    ) {
      const { data, error } = await supabase.rpc('submit_clinic_signup', {
        p_session_id: sessionId,
        p_name: name,
        p_phone: phone,
        p_as_spectator: Boolean(asSpectator),
        p_heard_about: String(heardAbout || '').trim() || null,
        p_self_skill: String(selfSkill || '').trim() || null,
      });
      if (error) throw error;
      return data;
    },

    async listRegisteredPlayers() {
      const { data, error } = await supabase.rpc('list_registered_players');
      if (error) throw error;
      return Array.isArray(data) ? data : [];
    },

    async submitMainGroupSignup(sessionId, members) {
      const { data, error } = await supabase.rpc('submit_clinic_group_signup', {
        p_session_id: sessionId,
        p_members: members,
      });
      if (error) throw error;
      return data;
    },

    async listIntermediatePlayers() {
      const { data, error } = await supabase.rpc('list_intermediate_players');
      if (error) throw error;
      return Array.isArray(data) ? data : [];
    },

    async submitIntermediateGroupSignup(sessionId, members) {
      const { data, error } = await supabase.rpc(
        'submit_clinic_intermediate_group_signup',
        {
          p_session_id: sessionId,
          p_members: members,
        }
      );
      if (error) throw error;
      return data;
    },

    async withdrawPublicSignup(sessionId, phone, withdrawGroup = false) {
      const { data, error } = await supabase.rpc('withdraw_clinic_group_signup', {
        p_session_id: sessionId,
        p_withdraw_group: Boolean(withdrawGroup),
      });
      if (error) throw error;
      return data;
    },

    async loadAdminDashboard(selectedSessionId = null, { isHostOnly = false } = {}) {
      // Ensure any active session whose signup_closes_at has passed is auto-drawn first
      try {
        await supabase.rpc('get_public_clinic_state');
      } catch {
        // ignore and continue loading dashboard
      }

      const [
        sessionsRes,
        playersRes,
        profilesRes,
        allSignupsRes,
        profileNotesRes,
        promoReqRes,
        feedbackRes,
        pushSubsRes,
        ogRatingsRes,
      ] = await Promise.all([
          supabase
            .from('clinic_sessions')
            .select('*')
            .order('session_date', { ascending: false })
            .order('created_at', { ascending: false }),
          supabase
            .from('players')
            .select('phone, name, skill_level, skill_tier, preferred_position, preferred_positions, heard_about_clinic, self_reported_skill, late_withdrawal_warnings, updated_at')
            .order('name', { ascending: true }),
          supabase
            .from('clinic_player_profiles')
            .select('player_phone, extra_tickets, consecutive_losses, late_withdrawal_warnings, blacklisted_until, notes, updated_at'),
          supabase
            .from('clinic_signups')
            .select('id, session_id, player_phone, group_id, is_guaranteed, status, lottery_pool, waitlist_order, lottery_weight, previous_extra_tickets, heard_about_clinic, self_reported_skill, withdrawn_at, created_at')
            .order('created_at', { ascending: true })
            .range(0, 9999),
          isHostOnly
            ? Promise.resolve({ data: [], error: null })
            : supabase
                .from('player_profile_notes')
                .select('id, player_phone, author_name, author_email, note, created_at, updated_at')
                .order('created_at', { ascending: false }),
          isHostOnly
            ? Promise.resolve({ data: [], error: null })
            : supabase
                .from('clinic_promotion_requests')
                .select('*')
                .order('created_at', { ascending: false }),
          isHostOnly
            ? Promise.resolve({ data: [], error: null })
            : supabase
                .from('clinic_feedback')
                .select('*')
                .order('created_at', { ascending: false }),
          isHostOnly
            ? Promise.resolve({ data: [], error: null })
            : supabase
                .from('push_subscriptions')
                .select('player_phone, user_agent, updated_at'),
          supabase
            .rpc('get_clinic_scrim_ratings')
            .then((r) => r, () => ({ data: [], error: null })),
        ]);

      if (sessionsRes.error) throw sessionsRes.error;
      if (playersRes.error) throw playersRes.error;
      if (profilesRes.error) throw profilesRes.error;
      if (allSignupsRes.error) throw allSignupsRes.error;
      if (profileNotesRes.error) throw profileNotesRes.error;
      if (promoReqRes.error) throw promoReqRes.error;
      if (feedbackRes.error) {
        console.warn('[clinicStore] Could not load clinic_feedback:', feedbackRes.error.message);
      }
      if (pushSubsRes.error) {
        console.warn('[clinicStore] Could not load push_subscriptions:', pushSubsRes.error.message);
      }

      const rawSessions = sessionsRes.data || [];
      const playerNameByPhone = Object.fromEntries(
        (playersRes.data || []).map((p) => [p.phone, p.name])
      );
      const sessions = rawSessions.map((s) => ({
        ...s,
        host_name: s.host_phone ? playerNameByPhone[s.host_phone] || null : null,
      }));
      const activeSession =
        (selectedSessionId && sessions.find((s) => s.id === selectedSessionId)) ||
        sessions.find((s) => s.is_active) ||
        sessions[0] ||
        null;

      const profilesByPhone = Object.fromEntries(
        (profilesRes.data || []).map((p) => [p.player_phone, p])
      );

      const notesByPhone = {};
      for (const n of profileNotesRes.data || []) {
        if (!notesByPhone[n.player_phone]) notesByPhone[n.player_phone] = [];
        notesByPhone[n.player_phone].push(n);
      }

      const allSignups = allSignupsRes.data || [];
      const sessionsById = Object.fromEntries(sessions.map((s) => [s.id, s]));
      const attendanceByPhone = {};
      const attendedPairs = new Set();
      const historyPairs = new Set();
      const historyByPhone = {};

      for (const s of allSignups) {
        if (s.withdrawn_at) continue;
        const sess = sessionsById[s.session_id];
        const happened = hasSessionHappened(sess?.session_date, sess?.event_time);
        const pairKey = `${s.session_id}:${s.player_phone}`;
        const isHost = Boolean(sess?.host_phone && sess.host_phone === s.player_phone);

        if ((isClinicAttendanceStatus(s.status) || isHost) && happened && !attendedPairs.has(pairKey)) {
          attendedPairs.add(pairKey);
          attendanceByPhone[s.player_phone] = (attendanceByPhone[s.player_phone] || 0) + 1;
        }

        historyPairs.add(pairKey);
        if (!historyByPhone[s.player_phone]) historyByPhone[s.player_phone] = [];
        historyByPhone[s.player_phone].push({
          id: s.id,
          session_id: s.session_id,
          title: sess?.title || 'Clinic',
          level: sess?.level || 'Beginner',
          session_date: sess?.session_date || null,
          event_time: sess?.event_time || null,
          location: sess?.location || null,
          status: s.status,
          is_host: isHost,
          waitlist_order: s.waitlist_order,
          created_at: s.created_at,
        });
      }

      // Include ended hosted sessions for hosts who aren't also in clinic_signups
      for (const sess of sessions) {
        if (!sess.host_phone) continue;
        const pairKey = `${sess.id}:${sess.host_phone}`;
        const happened = hasSessionHappened(sess.session_date, sess.event_time);
        if (!happened) continue;
        if (!attendedPairs.has(pairKey)) {
          attendedPairs.add(pairKey);
          attendanceByPhone[sess.host_phone] = (attendanceByPhone[sess.host_phone] || 0) + 1;
        }
        if (!historyPairs.has(pairKey)) {
          historyPairs.add(pairKey);
          if (!historyByPhone[sess.host_phone]) historyByPhone[sess.host_phone] = [];
          historyByPhone[sess.host_phone].push({
            id: `host-${sess.id}`,
            session_id: sess.id,
            title: sess.title || 'Clinic',
            level: sess.level || 'Beginner',
            session_date: sess.session_date || null,
            event_time: sess.event_time || null,
            location: sess.location || null,
            status: 'host',
            is_host: true,
            waitlist_order: null,
            created_at: sess.created_at,
          });
        }
      }

      for (const list of Object.values(historyByPhone)) {
        list.sort(
          (a, b) =>
            String(b.session_date || '').localeCompare(String(a.session_date || '')) ||
            String(b.created_at || '').localeCompare(String(a.created_at || ''))
        );
      }

      const pushDevicesByPhone = {};
      for (const sub of pushSubsRes.data || []) {
        if (!pushDevicesByPhone[sub.player_phone]) pushDevicesByPhone[sub.player_phone] = [];
        const ua = sub.user_agent || '';
        const label = /iPhone/i.test(ua)
          ? 'iPhone'
          : /iPad/i.test(ua)
            ? 'iPad'
            : /Android/i.test(ua)
              ? 'Android'
              : /Macintosh/i.test(ua)
                ? 'Mac'
                : /Windows/i.test(ua)
                  ? 'Windows'
                  : 'Device';
        pushDevicesByPhone[sub.player_phone].push(label);
      }

      const ogRatingsByPhone = Object.fromEntries(
        (Array.isArray(ogRatingsRes?.data) ? ogRatingsRes.data : []).map((row) => [
          row.player_phone,
          row,
        ])
      );

      const players = (playersRes.data || []).map((p) => {
        const prof = profilesByPhone[p.phone] || {};
        const ogRow = ogRatingsByPhone[p.phone];
        const pushDevices = pushDevicesByPhone[p.phone] || [];
        return {
          phone: p.phone,
          name: p.name,
          skill_level: p.skill_level || 'Beginner',
          skill_tier: p.skill_tier || null,
          preferred_position: p.preferred_position || null,
          preferred_positions:
            Array.isArray(p.preferred_positions) && p.preferred_positions.length > 0
              ? p.preferred_positions
              : p.preferred_position
                ? [p.preferred_position]
                : [],
          heard_about_clinic: p.heard_about_clinic || null,
          self_reported_skill: p.self_reported_skill || null,
          late_withdrawal_warnings: p.late_withdrawal_warnings ?? 0,
          updated_at: p.updated_at,
          extra_tickets: prof.extra_tickets ?? 0,
          consecutive_losses: prof.consecutive_losses ?? 0,
          clinic_warnings: prof.late_withdrawal_warnings ?? 0,
          clinic_blacklisted_until: prof.blacklisted_until || null,
          notes: prof.notes ?? '',
          opengym_rating: ogRow?.rating != null ? Number(ogRow.rating) : null,
          opengym_matches_played: Number(ogRow?.matches_played) || 0,
          attendance_count: attendanceByPhone[p.phone] || 0,
          clinic_history: historyByPhone[p.phone] || [],
          profile_notes: notesByPhone[p.phone] || [],
          push_subscription_count: pushDevices.length,
          push_devices: pushDevices,
        };
      });

      const playersByPhone = Object.fromEntries(players.map((p) => [p.phone, p]));

      const signups = activeSession
        ? allSignups
            .filter((s) => s.session_id === activeSession.id && !s.withdrawn_at)
            .map((s) => ({
              ...s,
              player: playersByPhone[s.player_phone] || {
                phone: s.player_phone,
                name: 'Unknown',
                skill_level: 'Beginner',
                extra_tickets: 0,
              },
            }))
        : [];

      const promotionRequests = (promoReqRes.data || []).map((r) => ({
        ...r,
        player: playersByPhone[r.player_phone] || {
          phone: r.player_phone,
          name: 'Unknown',
          skill_level: 'Beginner',
          preferred_position: null,
          attendance_count: 0,
          profile_notes: [],
        },
      }));

      const feedbackSubmissions = (feedbackRes.data || []).map((f) => ({
        ...f,
        player: f.player_phone ? playersByPhone[f.player_phone] || null : null,
      }));

      return {
        sessions,
        activeSession,
        players,
        signups,
        allSignups,
        promotionRequests,
        feedbackSubmissions,
      };
    },

    async createNewSession({
      title,
      level,
      sessionDate,
      eventTime,
      location,
      isLottery,
      slotCap,
      intermediateSlotCap,
      pityTicketsGain,
      isOpen,
      signupOpensAt,
      signupClosesAt,
      hostPhone,
    }) {
      // Default host to whoever created the session (admin's linked player_phone)
      let resolvedHostPhone = hostPhone !== undefined ? hostPhone : undefined;
      if (resolvedHostPhone === undefined) {
        const { data: adminRow } = await supabase
          .from('clinic_admins')
          .select('player_phone')
          .limit(1)
          .maybeSingle();
        resolvedHostPhone = adminRow?.player_phone || null;
      }

      // Deactivate previous active sessions
      const { error: deactErr } = await supabase
        .from('clinic_sessions')
        .update({ is_active: false })
        .eq('is_active', true);
      if (deactErr) throw deactErr;

      const resolvedLevel = level || 'Beginner';
      const resolvedIsLottery =
        isLottery !== undefined ? Boolean(isLottery) : resolvedLevel === 'Beginner';
      const resolvedSlotCap = Number(slotCap ?? DEFAULT_BEGINNER_CAP);

      const { data, error } = await supabase
        .from('clinic_sessions')
        .insert({
          title: title || `${resolvedLevel} Clinic`,
          level: resolvedLevel,
          session_date: sessionDate || FIRST_SESSION_DATE,
          event_time: eventTime || DEFAULT_EVENT_TIME,
          location: location || DEFAULT_LOCATION,
          is_open: Boolean(isOpen),
          is_active: true,
          is_lottery: resolvedIsLottery,
          slot_cap: resolvedSlotCap,
          intermediate_slot_cap: Number(intermediateSlotCap ?? DEFAULT_INTERMEDIATE_CAP),
          pity_tickets_gain: Number(pityTicketsGain ?? DEFAULT_PITY_TICKETS_GAIN),
          signup_opens_at: signupOpensAt || null,
          signup_closes_at: signupClosesAt || null,
          host_phone: resolvedHostPhone || null,
        })
        .select()
        .single();
      if (error) throw error;

      await logAudit({
        category: 'session',
        action: 'session.create',
        targetType: 'session',
        targetId: data.id,
        targetLabel: `${data.title} (${data.session_date})`,
        summary: `Created ${data.level} session "${data.title}" for ${data.session_date}${data.is_lottery ? ` (lottery, cap ${data.slot_cap})` : ''}`,
        metadata: {
          level: data.level,
          session_date: data.session_date,
          event_time: data.event_time,
          location: data.location,
          is_open: data.is_open,
          is_lottery: data.is_lottery,
          slot_cap: data.slot_cap,
          intermediate_slot_cap: data.intermediate_slot_cap,
          pity_tickets_gain: data.pity_tickets_gain,
          host_phone: data.host_phone,
        },
      });

      const opensNow =
        Boolean(data.is_open) &&
        (!data.signup_opens_at || new Date(data.signup_opens_at).getTime() <= Date.now()) &&
        (!data.signup_closes_at || new Date(data.signup_closes_at).getTime() > Date.now());
      if (Boolean(data.is_active) && opensNow) {
        const notifType =
          data.level === 'Intermediate'
            ? 'intermediate_clinic_signup'
            : 'beginner_clinic_signup';
        dispatchPushNotification({
          type: notifType,
          sessionId: data.id,
          sessionTitle: data.title,
          sessionDate: data.session_date,
          eventKey: `${notifType}:${data.id}`,
        });
      }
      return data;
    },

    async setActiveSession(sessionId) {
      const { data: targetSess } = await supabase
        .from('clinic_sessions')
        .select('id, title, session_date, level, is_open, signup_opens_at, signup_closes_at')
        .eq('id', sessionId)
        .maybeSingle();

      const { error: deactErr } = await supabase
        .from('clinic_sessions')
        .update({ is_active: false })
        .eq('is_active', true);
      if (deactErr) throw deactErr;

      const { error } = await supabase
        .from('clinic_sessions')
        .update({ is_active: true })
        .eq('id', sessionId);
      if (error) throw error;

      const label = targetSess
        ? `${targetSess.title} (${targetSess.session_date})`
        : sessionId;
      await logAudit({
        category: 'session',
        action: 'session.set_active',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: label,
        summary: `Set "${label}" as the active clinic week`,
      });

      const isNowOpen =
        Boolean(targetSess?.is_open) &&
        (!targetSess?.signup_opens_at || new Date(targetSess.signup_opens_at).getTime() <= Date.now()) &&
        (!targetSess?.signup_closes_at || new Date(targetSess.signup_closes_at).getTime() > Date.now());
      if (isNowOpen) {
        const notifType =
          targetSess?.level === 'Intermediate'
            ? 'intermediate_clinic_signup'
            : 'beginner_clinic_signup';
        dispatchPushNotification({
          type: notifType,
          sessionId,
          sessionTitle: targetSess?.title || '',
          sessionDate: targetSess?.session_date || '',
          eventKey: `${notifType}:${sessionId}`,
        });
      }
    },

    async updateSession(sessionId, patch) {
      const { data: before } = await supabase
        .from('clinic_sessions')
        .select('title, session_date, event_time, location, level, is_active, is_open, is_lottery, slot_cap, extras_active, intermediate_slot_cap, pity_tickets_gain, signup_opens_at, signup_closes_at, host_phone, schedule')
        .eq('id', sessionId)
        .maybeSingle();

      const { error } = await supabase
        .from('clinic_sessions')
        .update(patch)
        .eq('id', sessionId);
      if (error) throw error;

      const label = before
        ? `${patch.title || before.title} (${patch.session_date || before.session_date})`
        : sessionId;
      const changedKeys = Object.keys(patch || {});
      let summary = `Updated session "${label}" (${changedKeys.join(', ')})`;
      if (changedKeys.length === 1 && changedKeys[0] === 'is_open') {
        summary = `${patch.is_open ? 'Opened' : 'Closed'} sign-ups for "${label}"`;
      } else if (changedKeys.length === 1 && changedKeys[0] === 'extras_active') {
        summary = `${patch.extras_active ? 'Activated' : 'Deactivated'} clinic extras for "${label}"`;
      } else if (changedKeys.length === 1 && changedKeys[0] === 'host_phone') {
        summary = patch.host_phone
          ? `Assigned host (${patch.host_phone}) to "${label}"`
          : `Removed host from "${label}"`;
      } else if (changedKeys.length === 1 && changedKeys[0] === 'schedule') {
        summary = patch.schedule
          ? `Updated clinic schedule for "${label}"`
          : `Cleared clinic schedule for "${label}"`;
      }

      await logAudit({
        category: 'session',
        action: 'session.update',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: label,
        summary,
        metadata: { before: before || null, patch },
      });

      const wasOpen =
        Boolean(before?.is_open) &&
        (!before?.signup_opens_at || new Date(before.signup_opens_at).getTime() <= Date.now()) &&
        (!before?.signup_closes_at || new Date(before.signup_closes_at).getTime() > Date.now());
      const nextIsOpen = patch.is_open !== undefined ? Boolean(patch.is_open) : Boolean(before?.is_open);
      const nextOpensAt = patch.signup_opens_at !== undefined ? patch.signup_opens_at : before?.signup_opens_at;
      const nextClosesAt = patch.signup_closes_at !== undefined ? patch.signup_closes_at : before?.signup_closes_at;
      const isNowOpen =
        nextIsOpen &&
        (!nextOpensAt || new Date(nextOpensAt).getTime() <= Date.now()) &&
        (!nextClosesAt || new Date(nextClosesAt).getTime() > Date.now());

      const nextIsActive =
        patch.is_active !== undefined ? Boolean(patch.is_active) : Boolean(before?.is_active);
      if (nextIsActive && !wasOpen && isNowOpen) {
        const nextLevel = patch.level || before?.level || 'Beginner';
        const notifType =
          nextLevel === 'Intermediate'
            ? 'intermediate_clinic_signup'
            : 'beginner_clinic_signup';
        dispatchPushNotification({
          type: notifType,
          sessionId,
          sessionTitle: patch.title || before?.title || '',
          sessionDate: patch.session_date || before?.session_date || '',
          eventKey: `${notifType}:${sessionId}`,
        });
      }
    },

    async deleteSession(sessionId) {
      const { data: targetSess } = await supabase
        .from('clinic_sessions')
        .select('title, session_date, level')
        .eq('id', sessionId)
        .maybeSingle();

      const { error } = await supabase
        .from('clinic_sessions')
        .delete()
        .eq('id', sessionId);
      if (error) throw error;

      const label = targetSess
        ? `${targetSess.title} (${targetSess.session_date})`
        : sessionId;
      await logAudit({
        category: 'session',
        action: 'session.delete',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: label,
        summary: `Deleted session "${label}"`,
        metadata: targetSess || {},
      });
    },

    async addManualSignup(
      sessionId,
      { name, phone, skillLevel, status, lotteryPool = 'main', waitlistOrder = null }
    ) {
      const cleanPhone = normalizePhone(phone);
      const cleanName = String(name || '').trim();
      if (!cleanName || cleanPhone.length < 10) {
        throw new Error('Valid name and 10-digit phone number required.');
      }

      const resolvedStatus = status || 'confirmed';
      const resolvedPool = lotteryPool === 'intermediate' ? 'intermediate' : 'main';
      const resolvedWaitlistOrder = resolvedStatus === 'waitlisted' ? waitlistOrder : null;

      const { error: playerErr } = await supabase
        .from('players')
        .upsert(
          {
            phone: cleanPhone,
            name: cleanName,
            skill_level: skillLevel || 'Beginner',
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'phone', ignoreDuplicates: true }
        );
      if (playerErr) throw playerErr;

      await supabase
        .from('clinic_player_profiles')
        .upsert({ player_phone: cleanPhone }, { onConflict: 'player_phone', ignoreDuplicates: true });

      const { error: signupErr } = await supabase
        .from('clinic_signups')
        .upsert(
          {
            session_id: sessionId,
            player_phone: cleanPhone,
            status: resolvedStatus,
            lottery_pool: resolvedPool,
            waitlist_order: resolvedWaitlistOrder,
            withdrawn_at: null,
          },
          { onConflict: 'session_id,player_phone' }
        );
      if (signupErr) throw signupErr;

      const { data: sess } = await supabase
        .from('clinic_sessions')
        .select('title, session_date')
        .eq('id', sessionId)
        .maybeSingle();
      const sessLabel = sess ? `${sess.title} (${sess.session_date})` : sessionId;

      await logAudit({
        category: 'signup',
        action: 'signup.add',
        targetType: 'player',
        targetId: cleanPhone,
        targetLabel: cleanName,
        summary: `Manually added ${cleanName} (${resolvedStatus}${
          resolvedStatus === 'lottery_pending' ||
          resolvedStatus === 'selected' ||
          resolvedStatus === 'waitlisted'
            ? `, ${resolvedPool}`
            : ''
        }) to "${sessLabel}"`,
        metadata: {
          session_id: sessionId,
          session_title: sess?.title || null,
          player_phone: cleanPhone,
          skill_level: skillLevel || 'Beginner',
          status: resolvedStatus,
          lottery_pool: resolvedPool,
          waitlist_order: resolvedWaitlistOrder,
        },
      });
    },

    async updateSignupStatus(signupId, status, waitlistOrder = null, lotteryPool = undefined) {
      const { data: before } = await supabase
        .from('clinic_signups')
        .select('id, session_id, player_phone, status, lottery_pool, waitlist_order, players(name), clinic_sessions(title, session_date)')
        .eq('id', signupId)
        .maybeSingle();

      const updateFields = { status, waitlist_order: waitlistOrder };
      if (lotteryPool !== undefined) {
        updateFields.lottery_pool = lotteryPool === 'intermediate' ? 'intermediate' : 'main';
      }

      const { error } = await supabase
        .from('clinic_signups')
        .update(updateFields)
        .eq('id', signupId);
      if (error) throw error;

      const playerName = before?.players?.name || before?.player_phone || signupId;
      const sessLabel = before?.clinic_sessions
        ? `${before.clinic_sessions.title} (${before.clinic_sessions.session_date})`
        : before?.session_id || '';
      const toPool = updateFields.lottery_pool || before?.lottery_pool || 'main';
      await logAudit({
        category: 'signup',
        action: 'signup.update_status',
        targetType: 'signup',
        targetId: signupId,
        targetLabel: playerName,
        summary: `Changed ${playerName}'s status from ${before?.status || 'unknown'} to ${status}${
          updateFields.lottery_pool && updateFields.lottery_pool !== before?.lottery_pool
            ? ` (${toPool})`
            : ''
        }${sessLabel ? ` in "${sessLabel}"` : ''}`,
        metadata: {
          session_id: before?.session_id || null,
          player_phone: before?.player_phone || null,
          from_status: before?.status || null,
          to_status: status,
          from_lottery_pool: before?.lottery_pool || null,
          to_lottery_pool: toPool,
          waitlist_order: waitlistOrder,
        },
      });
    },

    async removeSignup(signupId) {
      const { data: before } = await supabase
        .from('clinic_signups')
        .select('id, session_id, player_phone, status, players(name), clinic_sessions(title, session_date)')
        .eq('id', signupId)
        .maybeSingle();

      const { error } = await supabase
        .from('clinic_signups')
        .delete()
        .eq('id', signupId);
      if (error) throw error;

      const playerName = before?.players?.name || before?.player_phone || signupId;
      const sessLabel = before?.clinic_sessions
        ? `${before.clinic_sessions.title} (${before.clinic_sessions.session_date})`
        : before?.session_id || '';
      await logAudit({
        category: 'signup',
        action: 'signup.remove',
        targetType: 'signup',
        targetId: signupId,
        targetLabel: playerName,
        summary: `Removed ${playerName} (${before?.status || 'signup'})${
          sessLabel ? ` from "${sessLabel}"` : ''
        }`,
        metadata: {
          session_id: before?.session_id || null,
          player_phone: before?.player_phone || null,
          previous_status: before?.status || null,
        },
      });
    },

    async toggleLotteryGuaranteed(sessionId, { signupId, groupId, isGuaranteed }) {
      const lookup = supabase
        .from('clinic_signups')
        .select('id, player_phone, players(name), clinic_sessions(title, session_date)')
        .eq('session_id', sessionId);
      const { data: rows } = groupId
        ? await lookup.eq('group_id', groupId)
        : await lookup.eq('id', signupId);

      const query = supabase
        .from('clinic_signups')
        .update({ is_guaranteed: Boolean(isGuaranteed) })
        .eq('session_id', sessionId);
      const { error } = groupId
        ? await query.eq('group_id', groupId)
        : await query.eq('id', signupId);
      if (error) throw error;

      const names = (rows || []).map((r) => r.players?.name || r.player_phone);
      const targetLabel = names.join(', ') || signupId || groupId;
      const sess = rows?.[0]?.clinic_sessions;
      const sessLabel = sess ? `${sess.title} (${sess.session_date})` : sessionId;
      await logAudit({
        category: 'lottery',
        action: 'lottery.toggle_guaranteed',
        targetType: groupId ? 'group' : 'signup',
        targetId: groupId || signupId,
        targetLabel,
        summary: `${isGuaranteed ? 'Marked' : 'Removed'} guaranteed lottery spot for ${targetLabel} in "${sessLabel}"`,
        metadata: {
          session_id: sessionId,
          group_id: groupId || null,
          signup_id: signupId || null,
          is_guaranteed: Boolean(isGuaranteed),
          players: names,
        },
      });
    },

    async runClinicLottery(sessionId, { pool = 'main', cap, mainCap, intermediateCap, pityGain } = {}) {
      const { data: session, error: sessErr } = await supabase
        .from('clinic_sessions')
        .select('*')
        .eq('id', sessionId)
        .single();
      if (sessErr) throw sessErr;

      const isJoint = session.level === 'Beginner' && Boolean(session.is_lottery);
      const gain = Math.max(
        0,
        Number(pityGain ?? session.pity_tickets_gain ?? DEFAULT_PITY_TICKETS_GAIN)
      );

      if (isJoint) {
        const { data: signups, error: sigErr } = await supabase
          .from('clinic_signups')
          .select('id, player_phone, group_id, is_guaranteed, status, lottery_pool')
          .eq('session_id', sessionId)
          .in('lottery_pool', ['main', 'intermediate'])
          .is('withdrawn_at', null);
        if (sigErr) throw sigErr;

        const alreadyMain = (signups || []).filter(
          (s) => s.status === 'selected' && s.lottery_pool !== 'intermediate'
        ).length;
        const alreadyInt = (signups || []).filter(
          (s) => s.status === 'selected' && s.lottery_pool === 'intermediate'
        ).length;
        const effectiveMainCap = Number(mainCap ?? cap ?? session.slot_cap ?? DEFAULT_BEGINNER_CAP);
        const effectiveIntCap = Number(
          intermediateCap ?? session.intermediate_slot_cap ?? DEFAULT_INTERMEDIATE_CAP
        );
        const availableMain = Math.max(0, effectiveMainCap - alreadyMain);
        const availableInt = Math.max(0, effectiveIntCap - alreadyInt);

        const pending = (signups || []).filter((s) => s.status === 'lottery_pending');
        const phones = pending.map((s) => s.player_phone);

        let profilesByPhone = {};
        if (phones.length > 0) {
          const { data: profiles, error: profErr } = await supabase
            .from('clinic_player_profiles')
            .select('player_phone, extra_tickets, consecutive_losses')
            .in('player_phone', phones);
          if (profErr) throw profErr;
          profilesByPhone = Object.fromEntries((profiles || []).map((p) => [p.player_phone, p]));
        }

        const { selected, waitlisted } = runWeightedJointClinicLottery(
          pending.map((s) => ({
            signupId: s.id,
            playerPhone: s.player_phone,
            lotteryPool: s.lottery_pool === 'intermediate' ? 'intermediate' : 'main',
            extraTickets: profilesByPhone[s.player_phone]?.extra_tickets || 0,
            groupId: s.group_id || null,
            isGuaranteed: Boolean(s.is_guaranteed),
          })),
          { mainCap: availableMain, intermediateCap: availableInt }
        );

        const now = new Date().toISOString();

        await Promise.all([
          ...selected.map((item) =>
            supabase
              .from('clinic_signups')
              .update({
                status: 'selected',
                waitlist_order: null,
                lottery_weight: item.weight,
                previous_extra_tickets: item.previousExtraTickets,
              })
              .eq('id', item.signupId)
          ),
          ...waitlisted.map((item) =>
            supabase
              .from('clinic_signups')
              .update({
                status: 'waitlisted',
                waitlist_order: item.waitlistOrder,
                lottery_weight: item.weight,
                previous_extra_tickets: item.previousExtraTickets,
              })
              .eq('id', item.signupId)
          ),
          ...selected.map((item) =>
            supabase
              .from('clinic_player_profiles')
              .upsert(
                {
                  player_phone: item.playerPhone,
                  extra_tickets: 0,
                  consecutive_losses: 0,
                  updated_at: now,
                },
                { onConflict: 'player_phone' }
              )
          ),
          ...waitlisted.map((item) => {
            const prev = profilesByPhone[item.playerPhone] || {};
            return supabase
              .from('clinic_player_profiles')
              .upsert(
                {
                  player_phone: item.playerPhone,
                  extra_tickets: (prev.extra_tickets || 0) + gain,
                  consecutive_losses: (prev.consecutive_losses || 0) + 1,
                  updated_at: now,
                },
                { onConflict: 'player_phone' }
              );
          }),
        ]);

        const { error: updErr } = await supabase
          .from('clinic_sessions')
          .update({
            lottery_drawn_at: now,
            lottery_results_visible: false,
            is_open: false,
            pity_tickets_gain: gain,
            slot_cap: effectiveMainCap,
            intermediate_slot_cap: effectiveIntCap,
          })
          .eq('id', sessionId);
        if (updErr) throw updErr;

        const mainSelectedCount = selected.filter((i) => i.lotteryPool !== 'intermediate').length;
        const intSelectedCount = selected.filter((i) => i.lotteryPool === 'intermediate').length;
        const mainWaitlistedCount = waitlisted.filter((i) => i.lotteryPool !== 'intermediate').length;
        const intWaitlistedCount = waitlisted.filter((i) => i.lotteryPool === 'intermediate').length;

        const sessLabel = `${session.title} (${session.session_date})`;
        await logAudit({
          category: 'lottery',
          action: 'lottery.run',
          targetType: 'session',
          targetId: sessionId,
          targetLabel: sessLabel,
          summary: `Ran joint Beginner clinic lottery for "${sessLabel}" — ${mainSelectedCount} Beg / ${intSelectedCount} Int selected, ${mainWaitlistedCount} Beg / ${intWaitlistedCount} Int waitlisted (caps ${effectiveMainCap}/${effectiveIntCap}, +${gain} pity tickets)`,
          metadata: {
            pool: 'joint',
            selected_count: selected.length,
            waitlisted_count: waitlisted.length,
            main_selected_count: mainSelectedCount,
            main_waitlisted_count: mainWaitlistedCount,
            intermediate_selected_count: intSelectedCount,
            intermediate_waitlisted_count: intWaitlistedCount,
            main_cap: effectiveMainCap,
            intermediate_cap: effectiveIntCap,
            pity_tickets_gain: gain,
          },
        });

        return {
          selectedCount: selected.length,
          waitlistedCount: waitlisted.length,
          mainSelectedCount,
          mainWaitlistedCount,
          intermediateSelectedCount: intSelectedCount,
          intermediateWaitlistedCount: intWaitlistedCount,
          isJoint: true,
        };
      }

      const targetPool = pool === 'intermediate' ? 'intermediate' : 'main';
      const { data: signups, error: sigErr } = await supabase
        .from('clinic_signups')
        .select('id, player_phone, group_id, is_guaranteed, status, lottery_pool')
        .eq('session_id', sessionId)
        .eq('lottery_pool', targetPool)
        .is('withdrawn_at', null);
      if (sigErr) throw sigErr;

      const alreadySelectedCount = (signups || []).filter((s) => s.status === 'selected').length;
      const defaultCap =
        targetPool === 'main'
          ? session.slot_cap ?? DEFAULT_BEGINNER_CAP
          : session.intermediate_slot_cap ?? DEFAULT_INTERMEDIATE_CAP;
      const effectiveCap = Number(cap ?? defaultCap);
      const availableSlots = Math.max(0, effectiveCap - alreadySelectedCount);

      const pending = (signups || []).filter((s) => s.status === 'lottery_pending');
      const phones = pending.map((s) => s.player_phone);

      let profilesByPhone = {};
      if (phones.length > 0) {
        const { data: profiles, error: profErr } = await supabase
          .from('clinic_player_profiles')
          .select('player_phone, extra_tickets, consecutive_losses')
          .in('player_phone', phones);
        if (profErr) throw profErr;
        profilesByPhone = Object.fromEntries((profiles || []).map((p) => [p.player_phone, p]));
      }

      const { selected, waitlisted } = runWeightedIntermediateLottery(
        pending.map((s) => ({
          signupId: s.id,
          playerPhone: s.player_phone,
          extraTickets: profilesByPhone[s.player_phone]?.extra_tickets || 0,
          groupId: s.group_id || null,
          isGuaranteed: Boolean(s.is_guaranteed),
        })),
        availableSlots
      );

      const now = new Date().toISOString();

      await Promise.all([
        ...selected.map((item) =>
          supabase
            .from('clinic_signups')
            .update({
              status: 'selected',
              waitlist_order: null,
              lottery_weight: item.weight,
              previous_extra_tickets: item.previousExtraTickets,
            })
            .eq('id', item.signupId)
        ),
        ...waitlisted.map((item) =>
          supabase
            .from('clinic_signups')
            .update({
              status: 'waitlisted',
              waitlist_order: item.waitlistOrder,
              lottery_weight: item.weight,
              previous_extra_tickets: item.previousExtraTickets,
            })
            .eq('id', item.signupId)
        ),
        ...selected.map((item) =>
          supabase
            .from('clinic_player_profiles')
            .upsert(
              {
                player_phone: item.playerPhone,
                extra_tickets: 0,
                consecutive_losses: 0,
                updated_at: now,
              },
              { onConflict: 'player_phone' }
            )
        ),
        ...waitlisted.map((item) => {
          const prev = profilesByPhone[item.playerPhone] || {};
          return supabase
            .from('clinic_player_profiles')
            .upsert(
              {
                player_phone: item.playerPhone,
                extra_tickets: (prev.extra_tickets || 0) + gain,
                consecutive_losses: (prev.consecutive_losses || 0) + 1,
                updated_at: now,
              },
              { onConflict: 'player_phone' }
            );
        }),
      ]);

      const sessionPatch = {
        lottery_drawn_at: now,
        lottery_results_visible: false,
        is_open: false,
        pity_tickets_gain: gain,
      };
      if (targetPool === 'main') sessionPatch.slot_cap = effectiveCap;
      else sessionPatch.intermediate_slot_cap = effectiveCap;

      const { error: updErr } = await supabase
        .from('clinic_sessions')
        .update(sessionPatch)
        .eq('id', sessionId);
      if (updErr) throw updErr;

      const sessLabel = `${session.title} (${session.session_date})`;
      const poolLabel = targetPool === 'main' ? 'Main / Beginner' : 'Intermediate';
      await logAudit({
        category: 'lottery',
        action: 'lottery.run',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: sessLabel,
        summary: `Ran ${poolLabel} lottery for "${sessLabel}" — ${selected.length} selected, ${waitlisted.length} waitlisted (cap ${effectiveCap}, +${gain} pity tickets)`,
        metadata: {
          pool: targetPool,
          selected_count: selected.length,
          waitlisted_count: waitlisted.length,
          cap: effectiveCap,
          pity_tickets_gain: gain,
        },
      });

      return { selectedCount: selected.length, waitlistedCount: waitlisted.length };
    },

    async runIntermediateLottery(sessionId, cap, pityGain) {
      return this.runClinicLottery(sessionId, { pool: 'intermediate', cap, pityGain });
    },

    async resetClinicLottery(sessionId, pool = 'main') {
      const { data: sess } = await supabase
        .from('clinic_sessions')
        .select('title, session_date, level, is_lottery')
        .eq('id', sessionId)
        .maybeSingle();

      const resetAll =
        pool === 'all' || (sess?.level === 'Beginner' && Boolean(sess?.is_lottery));
      const targetPool = resetAll
        ? 'all'
        : pool === 'intermediate'
          ? 'intermediate'
          : 'main';

      let sigQuery = supabase
        .from('clinic_signups')
        .select('id, player_phone, status, previous_extra_tickets, lottery_pool')
        .eq('session_id', sessionId)
        .in('status', ['selected', 'waitlisted']);
      if (!resetAll) {
        sigQuery = sigQuery.eq('lottery_pool', targetPool);
      }
      const { data: signups, error: sigErr } = await sigQuery;
      if (sigErr) throw sigErr;

      const now = new Date().toISOString();

      await Promise.all([
        ...(signups || []).map((s) =>
          supabase
            .from('clinic_signups')
            .update({
              status: 'lottery_pending',
              waitlist_order: null,
              lottery_weight: null,
              previous_extra_tickets: null,
            })
            .eq('id', s.id)
        ),
        ...(signups || [])
          .filter((s) => s.previous_extra_tickets !== null && s.previous_extra_tickets !== undefined)
          .map((s) =>
            supabase
              .from('clinic_player_profiles')
              .update({
                extra_tickets: s.previous_extra_tickets,
                updated_at: now,
              })
              .eq('player_phone', s.player_phone)
          ),
      ]);

      // Clear lottery_drawn_at only if no other pool still has drawn rows
      const { count: remainingDrawn } = await supabase
        .from('clinic_signups')
        .select('id', { count: 'exact', head: true })
        .eq('session_id', sessionId)
        .in('status', ['selected', 'waitlisted']);

      if ((remainingDrawn || 0) === 0) {
        const { error: updErr } = await supabase
          .from('clinic_sessions')
          .update({
            lottery_drawn_at: null,
            lottery_results_visible: false,
            waitlist_auto_filled_at: null,
          })
          .eq('id', sessionId);
        if (updErr) throw updErr;
      }

      const sessLabel = sess ? `${sess.title} (${sess.session_date})` : sessionId;
      const poolLabel = resetAll
        ? 'Beginner & Intermediate'
        : targetPool === 'main'
          ? 'Main / Beginner'
          : 'Intermediate';
      await logAudit({
        category: 'lottery',
        action: 'lottery.reset',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: sessLabel,
        summary: `Reset ${poolLabel} lottery for "${sessLabel}" (${(signups || []).length} sign-ups restored to pending)`,
        metadata: { pool: targetPool, restored_count: (signups || []).length },
      });
    },

    async resetIntermediateLottery(sessionId) {
      return this.resetClinicLottery(sessionId, 'intermediate');
    },

    async fillClinicWaitlist(sessionId) {
      const { data, error } = await supabase.rpc('auto_fill_clinic_waitlist', {
        p_session_id: sessionId,
        p_force: true,
      });
      if (error) throw error;
      if (!data?.ok) {
        throw new Error(data?.error || 'Could not fill waitlist.');
      }
      await logAudit({
        category: 'lottery',
        action: 'lottery.fill_waitlist',
        targetType: 'session',
        targetId: sessionId,
        summary: `Filled open clinic spots from waitlist (${data.promoted_count || 0} promoted)`,
        metadata: { promoted_count: data.promoted_count || 0, promoted: data.promoted || [] },
      });
      return data;
    },

    async updatePlayerClinicSanctions(phone, { warnings, blacklistedUntil }) {
      const cleanPhone = normalizePhone(phone);
      const patch = {
        player_phone: cleanPhone,
        updated_at: new Date().toISOString(),
      };
      if (warnings !== undefined) {
        patch.late_withdrawal_warnings = Math.max(0, Math.round(Number(warnings) || 0));
      }
      if (blacklistedUntil !== undefined) {
        patch.blacklisted_until = blacklistedUntil || null;
      }

      const { error } = await supabase
        .from('clinic_player_profiles')
        .upsert(patch, { onConflict: 'player_phone' });
      if (error) throw error;

      const { data: pl } = await supabase
        .from('players')
        .select('name')
        .eq('phone', cleanPhone)
        .maybeSingle();

      await logAudit({
        category: 'player',
        action: 'player.update_sanctions',
        targetType: 'player',
        targetId: cleanPhone,
        targetLabel: pl?.name || cleanPhone,
        summary: `Updated clinic warnings/ban for ${pl?.name || cleanPhone}`,
        metadata: { warnings: patch.late_withdrawal_warnings, blacklisted_until: patch.blacklisted_until },
      });
    },

    async setLotteryResultsVisible(sessionId, visible) {
      const nextVisible = Boolean(visible);
      const { data: sess } = await supabase
        .from('clinic_sessions')
        .select('title, session_date, is_active')
        .eq('id', sessionId)
        .maybeSingle();

      const { error } = await supabase
        .from('clinic_sessions')
        .update({ lottery_results_visible: nextVisible })
        .eq('id', sessionId);
      if (error) throw error;

      const sessLabel = sess ? `${sess.title} (${sess.session_date})` : sessionId;
      await logAudit({
        category: 'lottery',
        action: nextVisible ? 'lottery.show_results' : 'lottery.hide_results',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: sessLabel,
        summary: `${nextVisible ? 'Published' : 'Hid'} Intermediate lottery results on sign-up page for "${sessLabel}"`,
        metadata: { lottery_results_visible: nextVisible },
      });

      if (nextVisible && Boolean(sess?.is_active)) {
        dispatchPushNotification({
          type: 'beginner_clinic_lottery_results',
          sessionId,
          sessionTitle: sess?.title || '',
          sessionDate: sess?.session_date || '',
          eventKey: `beginner_clinic_lottery_results:${sessionId}`,
        });
      }
    },

    async createOrUpdatePlayer({ name, phone, skillLevel }) {
      const cleanPhone = normalizePhone(phone);
      const cleanName = String(name || '').trim();
      if (cleanName.length < 2 || cleanPhone.length < 10) {
        throw new Error('Please enter a valid name and 10-digit phone number.');
      }

      const { data, error } = await supabase
        .from('players')
        .upsert(
          {
            phone: cleanPhone,
            name: cleanName,
            skill_level: skillLevel || 'Beginner',
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'phone' }
        )
        .select()
        .single();
      if (error) throw error;

      await supabase
        .from('clinic_player_profiles')
        .upsert({ player_phone: cleanPhone }, { onConflict: 'player_phone', ignoreDuplicates: true });

      await logAudit({
        category: 'player',
        action: 'player.upsert',
        targetType: 'player',
        targetId: cleanPhone,
        targetLabel: cleanName,
        summary: `Created/updated player ${cleanName} (${skillLevel || 'Beginner'})`,
        metadata: { phone: cleanPhone, name: cleanName, skill_level: skillLevel || 'Beginner' },
      });

      return data;
    },

    async updatePlayer(phone, { name, skillLevel, skillTier }) {
      const { data: before } = await supabase
        .from('players')
        .select('name, skill_level, skill_tier')
        .eq('phone', phone)
        .maybeSingle();

      const patch = { updated_at: new Date().toISOString() };
      if (name !== undefined) patch.name = String(name).trim();
      if (skillLevel !== undefined) patch.skill_level = skillLevel;
      if (skillTier !== undefined) patch.skill_tier = skillTier || null;

      const { error } = await supabase
        .from('players')
        .update(patch)
        .eq('phone', phone);
      if (error) throw error;

      const displayName = patch.name || before?.name || phone;
      const parts = [];
      if (name !== undefined && patch.name !== before?.name) {
        parts.push(`name "${before?.name || ''}" → "${patch.name}"`);
      }
      if (skillLevel !== undefined && skillLevel !== before?.skill_level) {
        parts.push(`level ${before?.skill_level || 'Beginner'} → ${skillLevel}`);
      }
      if (skillTier !== undefined && (skillTier || null) !== (before?.skill_tier || null)) {
        parts.push(`hidden tier ${before?.skill_tier || 'none'} → ${skillTier || 'none'}`);
      }
      await logAudit({
        category: 'player',
        action: 'player.update',
        targetType: 'player',
        targetId: phone,
        targetLabel: displayName,
        summary: `Updated player ${displayName}${parts.length ? `: ${parts.join(', ')}` : ''}`,
        metadata: { before: before || null, changes: { name: patch.name, skill_level: skillLevel, skill_tier: patch.skill_tier } },
      });

      if (before?.skill_level !== 'Intermediate' && skillLevel === 'Intermediate') {
        dispatchPushNotification({
          type: 'feedback_results',
          playerPhone: phone,
          action: 'promote',
          eventKey: `promotion:${phone}:${patch.updated_at}`,
        });
      }
    },

    async updatePlayerProfile(phone, { extraTickets, notes }) {
      const [{ data: playerRow }, { data: before }] = await Promise.all([
        supabase.from('players').select('name').eq('phone', phone).maybeSingle(),
        supabase
          .from('clinic_player_profiles')
          .select('extra_tickets, notes')
          .eq('player_phone', phone)
          .maybeSingle(),
      ]);

      const patch = {
        player_phone: phone,
        updated_at: new Date().toISOString(),
      };
      if (extraTickets !== undefined) {
        patch.extra_tickets = Math.max(0, Math.round(Number(extraTickets) || 0));
      }
      if (notes !== undefined) patch.notes = notes;

      const { error } = await supabase
        .from('clinic_player_profiles')
        .upsert(patch, { onConflict: 'player_phone' });
      if (error) throw error;

      const displayName = playerRow?.name || phone;
      const parts = [];
      if (extraTickets !== undefined) {
        parts.push(`extra tickets ${before?.extra_tickets ?? 0} → ${patch.extra_tickets}`);
      }
      if (notes !== undefined) {
        parts.push('updated profile notes');
      }
      await logAudit({
        category: 'player',
        action: 'player.update_profile',
        targetType: 'player',
        targetId: phone,
        targetLabel: displayName,
        summary: `Updated ${displayName}'s clinic profile: ${parts.join(', ') || 'profile saved'}`,
        metadata: {
          before: before || null,
          ...(extraTickets !== undefined ? { extra_tickets: patch.extra_tickets } : {}),
          ...(notes !== undefined ? { notes } : {}),
        },
      });
    },

    async deletePlayer(phone) {
      const { data: before } = await supabase
        .from('players')
        .select('name, skill_level')
        .eq('phone', phone)
        .maybeSingle();

      const { error } = await supabase
        .from('players')
        .delete()
        .eq('phone', phone);
      if (error) throw error;

      const displayName = before?.name || phone;
      await logAudit({
        category: 'player',
        action: 'player.delete',
        targetType: 'player',
        targetId: phone,
        targetLabel: displayName,
        summary: `Deleted player ${displayName} (${phone})`,
        metadata: { phone, ...(before || {}) },
      });
    },

    async getAdminPlayerProfile(phone) {
      const cleanPhone = normalizePhone(phone);
      if (!cleanPhone) return null;

      const [playerRes, profileRes, signupsRes, notesRes, hostedRes] = await Promise.all([
        supabase
          .from('players')
          .select('phone, name, skill_level, skill_tier, preferred_position, preferred_positions, heard_about_clinic, self_reported_skill, late_withdrawal_warnings, updated_at')
          .eq('phone', cleanPhone)
          .maybeSingle(),
        supabase
          .from('clinic_player_profiles')
          .select('player_phone, extra_tickets, consecutive_losses, notes, updated_at')
          .eq('player_phone', cleanPhone)
          .maybeSingle(),
        supabase
          .from('clinic_signups')
          .select('id, session_id, status, waitlist_order, withdrawn_at, created_at, clinic_sessions(id, title, level, session_date, event_time, location, host_phone)')
          .eq('player_phone', cleanPhone)
          .is('withdrawn_at', null)
          .order('created_at', { ascending: false }),
        supabase
          .from('player_profile_notes')
          .select('id, player_phone, author_name, author_email, note, created_at, updated_at')
          .eq('player_phone', cleanPhone)
          .order('created_at', { ascending: false }),
        supabase
          .from('clinic_sessions')
          .select('id, title, level, session_date, event_time, location, host_phone')
          .eq('host_phone', cleanPhone),
      ]);

      if (playerRes.error) throw playerRes.error;
      const p = playerRes.data;
      if (!p) return null;

      const prof = profileRes.data || {};
      const seenSessionIds = new Set();
      let attendanceCount = 0;
      const clinicHistory = [];

      for (const s of signupsRes.data || []) {
        const sess = s.clinic_sessions;
        const happened = hasSessionHappened(sess?.session_date, sess?.event_time);
        const isHost = Boolean(sess?.host_phone && sess.host_phone === cleanPhone);
        if (sess?.id) seenSessionIds.add(sess.id);
        if ((isClinicAttendanceStatus(s.status) || isHost) && happened) {
          attendanceCount += 1;
        }
        clinicHistory.push({
          id: s.id,
          session_id: s.session_id,
          title: sess?.title || 'Clinic',
          level: sess?.level || 'Beginner',
          session_date: sess?.session_date || null,
          event_time: sess?.event_time || null,
          location: sess?.location || null,
          status: s.status,
          is_host: isHost,
          waitlist_order: s.waitlist_order,
        });
      }

      for (const sess of hostedRes.data || []) {
        if (seenSessionIds.has(sess.id)) continue;
        if (hasSessionHappened(sess.session_date, sess.event_time)) {
          attendanceCount += 1;
        }
        clinicHistory.push({
          id: `host-${sess.id}`,
          session_id: sess.id,
          title: sess.title || 'Clinic',
          level: sess.level || 'Beginner',
          session_date: sess.session_date || null,
          event_time: sess.event_time || null,
          location: sess.location || null,
          status: 'host',
          is_host: true,
          waitlist_order: null,
        });
      }

      clinicHistory.sort((a, b) =>
        String(b.session_date || '').localeCompare(String(a.session_date || ''))
      );

      return {
        ...p,
        extra_tickets: prof.extra_tickets ?? 0,
        consecutive_losses: prof.consecutive_losses ?? 0,
        notes: prof.notes || '',
        attendance_count: attendanceCount,
        profile_notes: notesRes.data || [],
        clinic_history: clinicHistory,
      };
    },

    async addPlayerProfileNote(phone, note) {
      const text = String(note || '').trim();
      if (!text) throw new Error('Please enter a note.');
      const [{ data: adminRow }, { data: playerRow }] = await Promise.all([
        supabase.from('clinic_admins').select('name, email').limit(1).maybeSingle(),
        supabase.from('players').select('name').eq('phone', phone).maybeSingle(),
      ]);
      const { data: insertedNote, error } = await supabase
        .from('player_profile_notes')
        .insert({
          player_phone: phone,
          author_name: adminRow?.name || null,
          author_email: adminRow?.email || null,
          note: text,
        })
        .select('id')
        .single();
      if (error) throw error;

      const displayName = playerRow?.name || phone;
      await logAudit({
        category: 'player',
        action: 'player.add_note',
        targetType: 'player',
        targetId: phone,
        targetLabel: displayName,
        summary: `Added coach note on ${displayName}: "${text.length > 120 ? `${text.slice(0, 120)}…` : text}"`,
        metadata: { phone, note: text },
      });

      dispatchPushNotification({
        type: 'feedback_results',
        playerPhone: phone,
        action: 'note',
        eventKey: `profile_note:${insertedNote?.id || Date.now()}`,
      });
    },

    async deletePlayerProfileNote(noteId) {
      const { data: before } = await supabase
        .from('player_profile_notes')
        .select('player_phone, note, players(name)')
        .eq('id', noteId)
        .maybeSingle();

      const { error } = await supabase
        .from('player_profile_notes')
        .delete()
        .eq('id', noteId);
      if (error) throw error;

      const displayName = before?.players?.name || before?.player_phone || noteId;
      await logAudit({
        category: 'player',
        action: 'player.delete_note',
        targetType: 'note',
        targetId: noteId,
        targetLabel: displayName,
        summary: `Deleted coach note on ${displayName}`,
        metadata: {
          player_phone: before?.player_phone || null,
          deleted_note: before?.note || null,
        },
      });
    },

    async listSiteAdmins(scope = 'clinic') {
      const { data, error } = await supabase.rpc('list_site_admins', {
        p_scope: scope,
      });
      if (error) throw error;
      return Array.isArray(data) ? data : [];
    },

    async updateSiteAdmin(scope, userId, { name, playerPhone }) {
      const { data, error } = await supabase.rpc('update_site_admin', {
        p_scope: scope,
        p_user_id: userId,
        p_name: name ?? null,
        p_player_phone: playerPhone ?? null,
      });
      if (error) throw error;

      if (scope === 'clinic' && (!data || data.ok !== false)) {
        await logAudit({
          category: 'admin',
          action: 'admin.update',
          targetType: 'admin',
          targetId: userId,
          targetLabel: name || userId,
          summary: `Updated clinic admin ${name || userId}${
            playerPhone ? ` (linked phone: ${playerPhone})` : ' (unlinked phone)'
          }`,
          metadata: { user_id: userId, name: name ?? null, player_phone: playerPhone ?? null },
        });
      }
      return data;
    },

    async listAuditLogs({ days = 30 } = {}) {
      let query = supabase
        .from('clinic_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500);
      if (days && Number(days) > 0) {
        const sinceISO = new Date(Date.now() - Number(days) * 24 * 60 * 60 * 1000).toISOString();
        query = query.gte('created_at', sinceISO);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },

    async listPushNotificationHistory({ days = 30 } = {}) {
      let query = supabase
        .from('notification_dispatch_log')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500);
      if (days && Number(days) > 0) {
        const sinceISO = new Date(Date.now() - Number(days) * 24 * 60 * 60 * 1000).toISOString();
        query = query.gte('created_at', sinceISO);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },

    async listActivityLogs({ scope = 'clinic', days = 7 } = {}) {
      const sinceISO = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      const [logsRes, promoRes] = await Promise.all([
        supabase
          .from('activity_logs')
          .select('*')
          .in('scope', [scope, 'shared'])
          .gte('created_at', sinceISO)
          .order('created_at', { ascending: false })
          .limit(500),
        scope === 'clinic'
          ? supabase
              .from('clinic_promotion_requests')
              .select('id, player_phone, status, player_note, admin_response, reviewed_by_name, reviewed_at, created_at, players(name)')
              .gte('created_at', sinceISO)
              .order('created_at', { ascending: false })
              .limit(200)
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (logsRes.error) throw logsRes.error;
      if (promoRes.error) throw promoRes.error;

      const promoEvents = [];
      for (const r of promoRes.data || []) {
        const playerName = r.players?.name || null;
        promoEvents.push({
          id: `promo-req-${r.id}`,
          scope: 'clinic',
          event_type: 'promotion',
          player_phone: r.player_phone,
          player_name: playerName,
          details:
            'Submitted Intermediate feedback' +
            (r.player_note ? ` — "${r.player_note}"` : ''),
          created_at: r.created_at,
        });
        if (r.reviewed_at && r.status !== 'pending') {
          promoEvents.push({
            id: `promo-rev-${r.id}`,
            scope: 'clinic',
            event_type: 'promotion',
            player_phone: r.player_phone,
            player_name: playerName,
            details:
              r.status === 'approved'
                ? `Feedback approved — promoted to Intermediate${
                    r.reviewed_by_name ? ` by ${r.reviewed_by_name}` : ''
                  }${r.admin_response ? ` — "${r.admin_response}"` : ''}`
                : `Feedback responded${r.reviewed_by_name ? ` by ${r.reviewed_by_name}` : ''}${
                    r.admin_response ? `: "${r.admin_response}"` : ''
                  }`,
            created_at: r.reviewed_at,
          });
        }
      }

      return [...(logsRes.data || []), ...promoEvents].sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );
    },

    async getMyFeed() {
      const { data, error } = await supabase.rpc('get_my_feed');
      if (error) throw error;
      return data || { ok: true, signed_in: false, items: [], unread_count: 0 };
    },

    async getMyFeedUnreadCount() {
      const { data, error } = await supabase.rpc('get_my_feed_unread_count');
      if (error) throw error;
      return Number(data || 0);
    },

    async markFeedRead(itemKeys = null) {
      const { data, error } = await supabase.rpc('mark_feed_read', {
        p_item_keys: Array.isArray(itemKeys) && itemKeys.length > 0 ? itemKeys : null,
      });
      if (error) throw error;
      return data;
    },

    async listAnnouncements() {
      const { data, error } = await supabase
        .from('feed_announcements')
        .select('*')
        .eq('category', 'clinic')
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    },

    async createAnnouncement({
      title,
      body,
      audience = 'all',
      sessionId = null,
      sessionLabel = null,
      isPinned = false,
    }) {
      const cleanTitle = String(title || '').trim();
      const cleanBody = String(body || '').trim();
      if (!cleanTitle) throw new Error('Please enter an announcement title.');
      if (!cleanBody) throw new Error('Please enter an announcement message.');

      const { data: userData } = await supabase.auth.getUser();
      const authEmail = userData?.user?.email || null;
      const { data: adminRow } = authEmail
        ? await supabase
            .from('clinic_admins')
            .select('name, email')
            .eq('email', authEmail)
            .maybeSingle()
        : await supabase.from('clinic_admins').select('name, email').limit(1).maybeSingle();

      const { data, error } = await supabase
        .from('feed_announcements')
        .insert({
          category: 'clinic',
          title: cleanTitle,
          body: cleanBody,
          audience,
          session_id: sessionId || null,
          session_label: sessionLabel || null,
          is_pinned: Boolean(isPinned),
          author_name: adminRow?.name || null,
          author_email: adminRow?.email || authEmail || null,
        })
        .select()
        .single();
      if (error) throw error;

      await logAudit({
        category: 'announcement',
        action: 'announcement.create',
        targetType: 'announcement',
        targetId: data.id,
        targetLabel: cleanTitle,
        summary: `Posted Clinic announcement "${cleanTitle}" (${audience})`,
        metadata: { audience, session_id: sessionId || null, is_pinned: Boolean(isPinned) },
      });

      return data;
    },

    async updateAnnouncement(id, patch) {
      const { data, error } = await supabase
        .from('feed_announcements')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('category', 'clinic')
        .select()
        .single();
      if (error) throw error;

      await logAudit({
        category: 'announcement',
        action: 'announcement.update',
        targetType: 'announcement',
        targetId: id,
        targetLabel: data?.title || id,
        summary: `Updated Clinic announcement "${data?.title || id}"`,
        metadata: { patch },
      });

      return data;
    },

    async deleteAnnouncement(id) {
      const { data: before } = await supabase
        .from('feed_announcements')
        .select('title')
        .eq('id', id)
        .eq('category', 'clinic')
        .maybeSingle();

      const { error } = await supabase
        .from('feed_announcements')
        .delete()
        .eq('id', id)
        .eq('category', 'clinic');
      if (error) throw error;

      await logAudit({
        category: 'announcement',
        action: 'announcement.delete',
        targetType: 'announcement',
        targetId: id,
        targetLabel: before?.title || id,
        summary: `Deleted Clinic announcement "${before?.title || id}"`,
      });
    },

    async getMyRotationQuizStats(anonSessionId = null) {
      const { data, error } = await supabase.rpc('get_my_rotation_quiz_stats', {
        p_anon_session_id: anonSessionId || null,
      });
      if (error) throw error;
      return {
        correct: Number(data?.correct || 0),
        total: Number(data?.total || 0),
        streak: Number(data?.streak || 0),
        bestStreak: Number(data?.best_streak || 0),
      };
    },

    async recordRotationQuizAttempt({
      quizStyle,
      rotationNum,
      phaseId,
      isCorrect,
      targetRoleId = null,
      targetZone = null,
      distance = null,
      correctCount = null,
      totalCount = null,
      overlapFaultCount = 0,
      usedHint = false,
      anonSessionId = null,
    }) {
      const { data, error } = await supabase.rpc('record_rotation_quiz_attempt', {
        p_quiz_style: quizStyle,
        p_rotation_num: rotationNum,
        p_phase_id: phaseId,
        p_is_correct: Boolean(isCorrect),
        p_target_role_id: targetRoleId,
        p_target_zone: targetZone,
        p_distance: distance,
        p_correct_count: correctCount,
        p_total_count: totalCount,
        p_overlap_fault_count: Number(overlapFaultCount || 0),
        p_used_hint: Boolean(usedHint),
        p_anon_session_id: anonSessionId || null,
      });
      if (error) throw error;
      return {
        correct: Number(data?.correct || 0),
        total: Number(data?.total || 0),
        streak: Number(data?.streak || 0),
        bestStreak: Number(data?.best_streak || 0),
      };
    },
  };
}
