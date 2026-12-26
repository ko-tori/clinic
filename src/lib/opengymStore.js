import { supabase } from './supabaseClient';
import { hasSessionHappened } from './clinicAlgorithms';
import {
  DEFAULT_CAPACITY,
  DEFAULT_PITY_TICKETS_DECAY,
  DEFAULT_PITY_TICKETS_GAIN,
  DEFAULT_RATING,
  calculateMatchRatingUpdate,
  fourWeeksFromNowISO,
  isSessionEffectivelyOpen,
  normalizePhone,
  runWeightedGroupLottery,
} from './opengymAlgorithms';

function mergePlayerWithProfile(basePlayer, profile) {
  const rankedPositions =
    Array.isArray(basePlayer.preferred_positions) && basePlayer.preferred_positions.length > 0
      ? basePlayer.preferred_positions
      : basePlayer.preferred_position
        ? [basePlayer.preferred_position]
        : [];
  return {
    id: basePlayer.phone,
    phone: basePlayer.phone,
    name: basePlayer.name,
    skill_level: basePlayer.skill_level || 'Beginner',
    preferred_position: rankedPositions[0] || basePlayer.preferred_position || null,
    preferred_positions: rankedPositions,
    heard_about_clinic: basePlayer.heard_about_clinic || null,
    self_reported_skill: basePlayer.self_reported_skill || null,
    late_withdrawal_warnings: profile?.late_withdrawal_warnings ?? 0,
    rating: profile?.rating != null ? Number(profile.rating) : DEFAULT_RATING,
    matches_played: profile?.matches_played ?? 0,
    extra_tickets: profile?.extra_tickets ?? 0,
    blacklisted_until: profile?.blacklisted_until ?? null,
    notes: profile?.notes ?? '',
    updated_at: profile?.updated_at || basePlayer.updated_at || null,
  };
}

export function createStore() {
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
      await supabase.rpc('log_opengym_audit_event', {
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

  // =========================================================================
  // LIVE SUPABASE MODE (integrated with public.players + opengym_player_profiles)
  // =========================================================================
  return {
    isDemo: false,

    async getPublicState(sessionId = null) {
      const { data, error } = await supabase.rpc(
        'get_public_opengym_state',
        sessionId ? { p_session_id: sessionId } : {}
      );
      if (error) throw error;
      return (
        data || {
          session: null,
          active_sessions: [],
          signup_count: 0,
          selected_players: [],
          waitlisted_players: [],
        }
      );
    },

    async listRegisteredPlayers() {
      const { data, error } = await supabase.rpc('list_registered_players');
      if (error) throw error;
      return Array.isArray(data) ? data : [];
    },

    async submitPublicSignup(sessionId, members) {
      const { data: sessData } = await supabase.auth.getSession();
      if (!sessData?.session) {
        return { ok: false, error: 'Please log in to sign up for Open Gym.' };
      }
      const { data, error } = await supabase.rpc('submit_opengym_signup', {
        p_session_id: sessionId,
        p_members: members,
      });
      if (error) throw error;
      return data;
    },

    async withdrawPublicSignup(sessionId, withdrawGroup = false) {
      const { data, error } = await supabase.rpc('withdraw_opengym_signup', {
        p_session_id: sessionId,
        p_withdraw_group: Boolean(withdrawGroup),
      });
      if (error) throw error;
      return data;
    },

    async getAdminSession() {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!data.session) return null;

      // RLS allows matching by either user_id (email login) or player_phone (SMS login)
      const { data: adminRow } = await supabase
        .from('opengym_admins')
        .select('user_id, email, name, player_phone')
        .limit(1)
        .maybeSingle();

      if (!adminRow) return null;
      return { ...data.session, admin: adminRow };
    },

    async getPlayerSession() {
      const { data, error } = await supabase.auth.getSession();
      if (error || !data?.session?.user) return null;
      let phone = normalizePhone(data.session.user.phone || '');
      if (phone.length < 10) {
        const [ogAdm, clinicAdm] = await Promise.all([
          supabase.from('opengym_admins').select('player_phone').limit(1).maybeSingle(),
          supabase.from('clinic_admins').select('player_phone').limit(1).maybeSingle(),
        ]);
        phone = normalizePhone(
          ogAdm.data?.player_phone || clinicAdm.data?.player_phone || ''
        );
      }
      if (phone.length < 10) return null;
      return { user: data.session.user, phone };
    },

    async sendSmsOtp(phone, channel = 'sms') {
      const digits = normalizePhone(phone);
      if (digits.length < 10) {
        throw new Error('Please enter a valid 10-digit phone number.');
      }
      const e164 = digits.length === 10 ? `+1${digits}` : `+${digits}`;
      const { error } = await supabase.auth.signInWithOtp({
        phone: e164,
        options: { channel: channel === 'whatsapp' ? 'whatsapp' : 'sms' },
      });
      if (error) throw error;
      return { ok: true, phone: e164, channel };
    },

    async signInAdminWithSms(phone, token) {
      const digits = normalizePhone(phone);
      const e164 = digits.length === 10 ? `+1${digits}` : `+${digits}`;
      const cleanToken = String(token || '').replace(/\s+/g, '');
      if (!cleanToken) throw new Error('Please enter the 6-digit SMS code.');
      const { data, error } = await supabase.auth.verifyOtp({
        phone: e164,
        token: cleanToken,
        type: 'sms',
      });
      if (error) throw error;

      const { data: adminRow, error: adminErr } = await supabase
        .from('opengym_admins')
        .select('user_id, email, name, player_phone')
        .limit(1)
        .maybeSingle();

      if (adminErr || !adminRow) {
        await supabase.auth.signOut();
        throw new Error(
          'This phone number is not linked to an Open Gym admin account.'
        );
      }
      return { ...data.session, admin: adminRow };
    },

    async signInAdmin(email, password) {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (error) throw error;

      const { data: adminRow, error: adminErr } = await supabase
        .from('opengym_admins')
        .select('user_id, email, name, player_phone')
        .limit(1)
        .maybeSingle();

      if (adminErr || !adminRow) {
        await supabase.auth.signOut();
        throw new Error(
          'This account is not authorized as an Open Gym admin. Add your user_id to public.opengym_admins in Supabase.'
        );
      }
      return { ...data.session, admin: adminRow };
    },

    async signOutAdmin() {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    },

    async loadAdminDashboard(selectedSessionId = null) {
      // Ensure any active session whose signup_closes_at has passed is auto-drawn first
      try {
        await supabase.rpc('get_public_opengym_state');
      } catch {
        // ignore and continue loading dashboard
      }

      const [sessRes, basePlayersRes, profilesRes, attendedRes, pushSubsRes] = await Promise.all([
        supabase
          .from('opengym_sessions')
          .select('*')
          .order('session_date', { ascending: false }),
        supabase
          .from('players')
          .select('phone, name, skill_level, preferred_position, preferred_positions, heard_about_clinic, self_reported_skill, late_withdrawal_warnings, updated_at')
          .order('name', { ascending: true }),
        supabase.from('opengym_player_profiles').select('*'),
        supabase
          .from('opengym_signups')
          .select('player_phone, session_id, team_number')
          .eq('status', 'selected')
          .is('withdrawn_at', null)
          .range(0, 9999),
        supabase
          .from('push_subscriptions')
          .select('player_phone, user_agent, updated_at'),
      ]);

      if (sessRes.error) throw sessRes.error;
      if (basePlayersRes.error) throw basePlayersRes.error;
      if (profilesRes.error) throw profilesRes.error;
      if (attendedRes.error) throw attendedRes.error;
      if (pushSubsRes.error) {
        console.warn('[opengymStore] Could not load push_subscriptions:', pushSubsRes.error.message);
      }

      const sessions = sessRes.data || [];
      const sessionsById = Object.fromEntries(sessions.map((s) => [s.id, s]));
      const attendanceCounts = {};
      const teamsBySessionId = {};
      for (const row of attendedRes.data || []) {
        const sess = sessionsById[row.session_id];
        if (hasSessionHappened(sess?.session_date, sess?.event_time)) {
          attendanceCounts[row.player_phone] = (attendanceCounts[row.player_phone] || 0) + 1;
        }
        if (row.team_number != null) {
          if (!teamsBySessionId[row.session_id]) teamsBySessionId[row.session_id] = {};
          teamsBySessionId[row.session_id][row.player_phone] = Number(row.team_number);
        }
      }

      const activeSession =
        (selectedSessionId && sessions.find((s) => s.id === selectedSessionId)) ||
        sessions.find((s) => s.is_active) ||
        sessions[0] ||
        null;

      // Chronologically newest-first team assignments from sessions prior to activeSession
      const pastTeamHistory = activeSession
        ? sessions
            .filter(
              (s) =>
                s.id !== activeSession.id &&
                teamsBySessionId[s.id] &&
                Object.keys(teamsBySessionId[s.id]).length > 0 &&
                (!activeSession.session_date ||
                  !s.session_date ||
                  s.session_date < activeSession.session_date ||
                  (s.session_date === activeSession.session_date &&
                    String(s.created_at || '') < String(activeSession.created_at || '')))
            )
            .map((s) => ({
              sessionId: s.id,
              sessionDate: s.session_date,
              title: s.title,
              teamsByPhone: teamsBySessionId[s.id],
            }))
        : [];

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

      const profilesByPhone = Object.fromEntries(
        (profilesRes.data || []).map((pr) => [pr.player_phone, pr])
      );
      const players = (basePlayersRes.data || []).map((bp) => {
        const pushDevices = pushDevicesByPhone[bp.phone] || [];
        return {
          ...mergePlayerWithProfile(bp, profilesByPhone[bp.phone]),
          attendance_count: attendanceCounts[bp.phone] || 0,
          push_subscription_count: pushDevices.length,
          push_devices: pushDevices,
        };
      });
      const playersByPhone = Object.fromEntries(players.map((p) => [p.phone, p]));

      let signups = [];
      let droppedSignups = [];
      let duplicateLogs = [];
      let matches = [];
      let liveGame = null;
      let scorers = [];

      if (activeSession) {
        const [sigRes, grpRes, dupRes, matchRes, liveRes, scorerRes] = await Promise.all([
          supabase
            .from('opengym_signups')
            .select('*')
            .eq('session_id', activeSession.id)
            .order('created_at', { ascending: true }),
          supabase
            .from('opengym_signup_groups')
            .select('id, is_guaranteed')
            .eq('session_id', activeSession.id),
          supabase
            .from('opengym_duplicate_logs')
            .select('*')
            .eq('session_id', activeSession.id)
            .order('created_at', { ascending: false }),
          supabase
            .from('opengym_matches')
            .select('*')
            .eq('session_id', activeSession.id)
            .order('played_at', { ascending: false }),
          supabase
            .from('opengym_live_games')
            .select('*')
            .eq('session_id', activeSession.id)
            .maybeSingle(),
          supabase
            .from('opengym_session_scorers')
            .select('session_id, player_phone, created_at')
            .eq('session_id', activeSession.id)
            .order('created_at', { ascending: true }),
        ]);

        if (sigRes.error) throw sigRes.error;
        if (grpRes.error) throw grpRes.error;
        if (dupRes.error) throw dupRes.error;
        if (matchRes.error) throw matchRes.error;
        if (liveRes.error) throw liveRes.error;
        if (scorerRes.error) throw scorerRes.error;

        const guaranteedByGroup = Object.fromEntries(
          (grpRes.data || []).map((g) => [g.id, Boolean(g.is_guaranteed)])
        );

        const enriched = (sigRes.data || []).map((s) => ({
          ...s,
          group_is_guaranteed: Boolean(guaranteedByGroup[s.group_id]),
          player: playersByPhone[s.player_phone],
        }));

        signups = enriched.filter((s) => !s.withdrawn_at);
        droppedSignups = enriched
          .filter((s) => Boolean(s.withdrawn_at) && s.status === 'selected')
          .sort((a, b) =>
            String(b.withdrawn_at || '').localeCompare(String(a.withdrawn_at || ''))
          );
        duplicateLogs = dupRes.data || [];
        matches = matchRes.data || [];
        liveGame = liveRes.data || null;
        scorers = scorerRes.data || [];
      }

      return {
        sessions,
        activeSession,
        players,
        signups,
        droppedSignups,
        duplicateLogs,
        matches,
        liveGame,
        scorers,
        pastTeamHistory,
      };
    },

    async toggleSessionOpen(sessionId, isOpen) {
      const { data: current } = await supabase
        .from('opengym_sessions')
        .select('title, session_date, signup_opens_at, signup_closes_at')
        .eq('id', sessionId)
        .single();
      const updates = { is_open: isOpen };
      if (isOpen) {
        const now = Date.now();
        if (current?.signup_opens_at && new Date(current.signup_opens_at).getTime() > now) {
          updates.signup_opens_at = null;
        }
        if (current?.signup_closes_at && new Date(current.signup_closes_at).getTime() <= now) {
          updates.signup_closes_at = null;
        }
      }
      const { error } = await supabase
        .from('opengym_sessions')
        .update(updates)
        .eq('id', sessionId);
      if (error) throw error;

      const label = current ? `${current.title} (${current.session_date})` : sessionId;
      await logAudit({
        category: 'session',
        action: isOpen ? 'session.open' : 'session.close',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: label,
        summary: `${isOpen ? 'Opened' : 'Closed'} sign-ups for "${label}"`,
        metadata: updates,
      });

      if (isOpen) {
        dispatchPushNotification({
          type: 'opengym_signup',
          sessionId,
          sessionTitle: current?.title || '',
          sessionDate: current?.session_date || '',
          eventKey: `opengym_signup:${sessionId}`,
        });
      }
    },

    async updateSessionWindow(sessionId, { signupOpensAt, signupClosesAt }) {
      const { data: sess } = await supabase
        .from('opengym_sessions')
        .select('title, session_date')
        .eq('id', sessionId)
        .maybeSingle();
      const { error } = await supabase
        .from('opengym_sessions')
        .update({
          signup_opens_at: signupOpensAt || null,
          signup_closes_at: signupClosesAt || null,
          is_open: true,
        })
        .eq('id', sessionId);
      if (error) throw error;

      const label = sess ? `${sess.title} (${sess.session_date})` : sessionId;
      await logAudit({
        category: 'session',
        action: 'session.update_window',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: label,
        summary: `Updated sign-up window for "${label}"`,
        metadata: { signup_opens_at: signupOpensAt || null, signup_closes_at: signupClosesAt || null },
      });

      const isNowOpen =
        (!signupOpensAt || new Date(signupOpensAt).getTime() <= Date.now()) &&
        (!signupClosesAt || new Date(signupClosesAt).getTime() > Date.now());
      if (isNowOpen) {
        dispatchPushNotification({
          type: 'opengym_signup',
          sessionId,
          sessionTitle: sess?.title || '',
          sessionDate: sess?.session_date || '',
          eventKey: `opengym_signup:${sessionId}`,
        });
      }
    },

    async createNewSession({
      title,
      sessionDate,
      eventTime = '7:00-10:15pm',
      location = 'CCUC Chinatown',
      capacity = DEFAULT_CAPACITY,
      isOpen = true,
      isActive = true,
      signupOpensAt = null,
      signupClosesAt = null,
    }) {
      const { data, error } = await supabase
        .from('opengym_sessions')
        .insert({
          title: title || 'Thursday Open Gym',
          session_date: sessionDate,
          event_time: eventTime || '7:00-10:15pm',
          location: location || 'CCUC Chinatown',
          is_open: isOpen,
          is_active: Boolean(isActive),
          capacity: Number(capacity) || DEFAULT_CAPACITY,
          signup_opens_at: signupOpensAt,
          signup_closes_at: signupClosesAt,
        })
        .select()
        .single();
      if (error) throw error;

      const label = `${data.title} (${data.session_date})`;
      await logAudit({
        category: 'session',
        action: 'session.create',
        targetType: 'session',
        targetId: data.id,
        targetLabel: label,
        summary: `Created Open Gym session "${label}" (capacity ${data.capacity}${data.is_active ? ', live' : ', not live'})`,
        metadata: {
          session_date: data.session_date,
          event_time: data.event_time,
          location: data.location,
          capacity: data.capacity,
          is_open: data.is_open,
          is_active: data.is_active,
        },
      });

      const opensNow =
        Boolean(data.is_open) &&
        (!data.signup_opens_at || new Date(data.signup_opens_at).getTime() <= Date.now()) &&
        (!data.signup_closes_at || new Date(data.signup_closes_at).getTime() > Date.now());
      if (Boolean(data.is_active) && opensNow) {
        dispatchPushNotification({
          type: 'opengym_signup',
          sessionId: data.id,
          sessionTitle: data.title,
          sessionDate: data.session_date,
          eventKey: `opengym_signup:${data.id}`,
        });
      }
      return data;
    },

    async toggleSessionActive(sessionId, isActive) {
      const nextActive = Boolean(isActive);
      const { data: sess } = await supabase
        .from('opengym_sessions')
        .select('title, session_date, is_open, signup_opens_at, signup_closes_at')
        .eq('id', sessionId)
        .maybeSingle();

      const { error } = await supabase
        .from('opengym_sessions')
        .update({ is_active: nextActive })
        .eq('id', sessionId);
      if (error) throw error;

      const label = sess ? `${sess.title} (${sess.session_date})` : sessionId;
      await logAudit({
        category: 'session',
        action: nextActive ? 'session.set_live' : 'session.unset_live',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: label,
        summary: nextActive
          ? `Set "${label}" live on the Open Gym sign-up page`
          : `Removed "${label}" from the Open Gym sign-up page`,
        metadata: { is_active: nextActive },
      });

      const isNowOpen =
        nextActive &&
        Boolean(sess?.is_open) &&
        (!sess?.signup_opens_at || new Date(sess.signup_opens_at).getTime() <= Date.now()) &&
        (!sess?.signup_closes_at || new Date(sess.signup_closes_at).getTime() > Date.now());
      if (isNowOpen) {
        dispatchPushNotification({
          type: 'opengym_signup',
          sessionId,
          sessionTitle: sess?.title || '',
          sessionDate: sess?.session_date || '',
          eventKey: `opengym_signup:${sessionId}`,
        });
      }
    },

    async setActiveSession(sessionId) {
      return this.toggleSessionActive(sessionId, true);
    },

    async deleteSession(sessionId) {
      const { data: target } = await supabase
        .from('opengym_sessions')
        .select('is_active, title, session_date')
        .eq('id', sessionId)
        .maybeSingle();

      const { error } = await supabase
        .from('opengym_sessions')
        .delete()
        .eq('id', sessionId);
      if (error) throw error;

      const label = target ? `${target.title} (${target.session_date})` : sessionId;
      await logAudit({
        category: 'session',
        action: 'session.delete',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: label,
        summary: `Deleted Open Gym session "${label}"`,
        metadata: target || {},
      });

      if (target?.is_active) {
        const { data: remainingLive } = await supabase
          .from('opengym_sessions')
          .select('id')
          .eq('is_active', true)
          .limit(1);
        if (!remainingLive?.length) {
          const { data: nextSessions } = await supabase
            .from('opengym_sessions')
            .select('id')
            .order('session_date', { ascending: false })
            .limit(1);
          if (nextSessions?.[0]?.id) {
            await supabase
              .from('opengym_sessions')
              .update({ is_active: true })
              .eq('id', nextSessions[0].id);
          }
        }
      }
    },

    async toggleGroupGuaranteed(groupId, isGuaranteed) {
      const { data: members } = await supabase
        .from('opengym_signups')
        .select('player_phone, players(name)')
        .eq('group_id', groupId)
        .is('withdrawn_at', null);

      const { error } = await supabase
        .from('opengym_signup_groups')
        .update({ is_guaranteed: Boolean(isGuaranteed) })
        .eq('id', groupId);
      if (error) throw error;

      const names = (members || []).map((m) => m.players?.name || m.player_phone);
      const label = names.join(', ') || groupId;
      await logAudit({
        category: 'lottery',
        action: 'lottery.toggle_guaranteed',
        targetType: 'group',
        targetId: groupId,
        targetLabel: label,
        summary: `${isGuaranteed ? 'Marked' : 'Removed'} guaranteed spot for ${label}`,
        metadata: { group_id: groupId, is_guaranteed: Boolean(isGuaranteed), players: names },
      });
    },

    async runLottery(sessionId, pityGain = DEFAULT_PITY_TICKETS_GAIN) {
      const { data: session, error: sessErr } = await supabase
        .from('opengym_sessions')
        .select('*')
        .eq('id', sessionId)
        .single();
      if (sessErr) throw sessErr;
      if (isSessionEffectivelyOpen(session)) {
        throw new Error('Close the sign-up form before running the lottery.');
      }

      const gain = Math.max(0, Number(pityGain) || 0);
      const [{ data: signups, error: sigErr }, { data: groups, error: grpErr }] =
        await Promise.all([
          supabase
            .from('opengym_signups')
            .select('*')
            .eq('session_id', sessionId)
            .is('withdrawn_at', null),
          supabase
            .from('opengym_signup_groups')
            .select('id, is_guaranteed')
            .eq('session_id', sessionId),
        ]);
      if (sigErr) throw sigErr;
      if (grpErr) throw grpErr;

      const guaranteedByGroup = Object.fromEntries(
        (groups || []).map((g) => [g.id, Boolean(g.is_guaranteed)])
      );

      const phones = [...new Set((signups || []).map((s) => s.player_phone))];
      const [baseRes, profRes] = await Promise.all([
        supabase.from('players').select('phone, name').in('phone', phones),
        supabase.from('opengym_player_profiles').select('*').in('player_phone', phones),
      ]);
      if (baseRes.error) throw baseRes.error;
      if (profRes.error) throw profRes.error;

      const profByPhone = Object.fromEntries(
        (profRes.data || []).map((pr) => [pr.player_phone, pr])
      );
      const playersByPhone = Object.fromEntries(
        (baseRes.data || []).map((bp) => [
          bp.phone,
          mergePlayerWithProfile(bp, profByPhone[bp.phone]),
        ])
      );

      const groupMap = new Map();
      for (const s of signups || []) {
        if (!groupMap.has(s.group_id)) {
          groupMap.set(s.group_id, {
            groupId: s.group_id,
            isGuaranteed: Boolean(guaranteedByGroup[s.group_id]),
            members: [],
          });
        }
        groupMap.get(s.group_id).members.push({
          signupId: s.id,
          playerId: s.player_phone,
          player: playersByPhone[s.player_phone],
        });
      }

      const result = runWeightedGroupLottery(Array.from(groupMap.values()), session.capacity);

      const updates = [];
      for (const item of result.selectedSignups) {
        const nextExtra = Math.max(
          0,
          (playersByPhone[item.playerId]?.extra_tickets || 0) - DEFAULT_PITY_TICKETS_DECAY
        );
        updates.push(
          supabase
            .from('opengym_signups')
            .update({ status: 'selected', waitlist_order: null, lottery_weight: item.weight })
            .eq('id', item.signupId),
          supabase
            .from('opengym_player_profiles')
            .upsert(
              {
                player_phone: item.playerId,
                extra_tickets: nextExtra,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'player_phone' }
            )
        );
      }

      for (const item of result.waitlistedSignups) {
        const nextExtra = (playersByPhone[item.playerId]?.extra_tickets || 0) + gain;
        updates.push(
          supabase
            .from('opengym_signups')
            .update({
              status: 'waitlisted',
              waitlist_order: item.waitlistOrder,
              lottery_weight: item.weight,
              team_number: null,
            })
            .eq('id', item.signupId),
          supabase
            .from('opengym_player_profiles')
            .upsert(
              {
                player_phone: item.playerId,
                extra_tickets: nextExtra,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'player_phone' }
            )
        );
      }

      for (const item of result.blacklistedSignups) {
        updates.push(
          supabase
            .from('opengym_signups')
            .update({
              status: 'blacklisted',
              waitlist_order: null,
              lottery_weight: 0,
              team_number: null,
            })
            .eq('id', item.signupId)
        );
      }

      await Promise.all(updates);

      const { error: finErr } = await supabase
        .from('opengym_sessions')
        .update({
          pity_tickets_gain: gain,
          lottery_drawn_at: new Date().toISOString(),
          public_visibility: 'hidden',
        })
        .eq('id', sessionId);
      if (finErr) throw finErr;

      const sessLabel = `${session.title} (${session.session_date})`;
      await logAudit({
        category: 'lottery',
        action: 'lottery.run',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: sessLabel,
        summary: `Ran lottery for "${sessLabel}" — ${result.selectedSignups.length} selected, ${result.waitlistedSignups.length} waitlisted (+${gain} pity tickets)`,
        metadata: {
          selected_count: result.selectedSignups.length,
          waitlisted_count: result.waitlistedSignups.length,
          blacklisted_count: result.blacklistedSignups.length,
          capacity: session.capacity,
          pity_tickets_gain: gain,
        },
      });

      return result;
    },

    async resetLottery(sessionId) {
      const { data: sess } = await supabase
        .from('opengym_sessions')
        .select('title, session_date')
        .eq('id', sessionId)
        .maybeSingle();

      await supabase
        .from('opengym_signups')
        .update({
          status: 'pending',
          waitlist_order: null,
          lottery_weight: null,
          team_number: null,
        })
        .eq('session_id', sessionId);

      const { error } = await supabase
        .from('opengym_sessions')
        .update({
          lottery_drawn_at: null,
          public_visibility: 'hidden',
          team_assignment_mode: 'manual',
        })
        .eq('id', sessionId);
      if (error) throw error;

      const label = sess ? `${sess.title} (${sess.session_date})` : sessionId;
      await logAudit({
        category: 'lottery',
        action: 'lottery.reset',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: label,
        summary: `Reset lottery for "${label}"`,
      });
    },

    async setPublicVisibility(sessionId, visibility) {
      if (!['hidden', 'roster', 'teams'].includes(visibility)) {
        throw new Error('Invalid visibility state.');
      }
      const { data: sess } = await supabase
        .from('opengym_sessions')
        .select('title, session_date, public_visibility')
        .eq('id', sessionId)
        .maybeSingle();

      const { error } = await supabase
        .from('opengym_sessions')
        .update({ public_visibility: visibility })
        .eq('id', sessionId);
      if (error) throw error;

      const label = sess ? `${sess.title} (${sess.session_date})` : sessionId;
      const prev = sess?.public_visibility || 'hidden';

      // When entering the scoring phase ('teams'), reset any previous live game
      if (prev !== 'teams' && visibility === 'teams') {
        await supabase
          .from('opengym_live_games')
          .delete()
          .eq('session_id', sessionId);
      }

      const category = visibility === 'teams' || prev === 'teams' ? 'team' : 'lottery';
      const actionMap = {
        hidden: 'lottery.hide_results',
        roster: prev === 'teams' ? 'team.hide_teams' : 'lottery.show_results',
        teams: 'team.show_teams',
      };
      const summaryMap = {
        hidden: `Hid lottery results and teams on sign-up page for "${label}"`,
        roster:
          prev === 'teams'
            ? `Hid teams (kept roster public) on sign-up page for "${label}"`
            : `Published lottery roster on sign-up page for "${label}"`,
        teams: `Published teams on sign-up page for "${label}"`,
      };
      await logAudit({
        category,
        action: actionMap[visibility],
        targetType: 'session',
        targetId: sessionId,
        targetLabel: label,
        summary: summaryMap[visibility],
        metadata: { from_visibility: prev, public_visibility: visibility },
      });

      if (prev === 'hidden' && (visibility === 'roster' || visibility === 'teams')) {
        dispatchPushNotification({
          type: 'opengym_lottery_results',
          sessionId,
          sessionTitle: sess?.title || '',
          sessionDate: sess?.session_date || '',
          eventKey: `opengym_lottery_results:${sessionId}`,
        });
      }
    },

    async promoteFromWaitlist(signupId, pityGain = DEFAULT_PITY_TICKETS_GAIN) {
      const { data: s, error: getErr } = await supabase
        .from('opengym_signups')
        .select('player_phone, session_id, players(name)')
        .eq('id', signupId)
        .single();
      if (getErr) throw getErr;

      const { data: sess } = await supabase
        .from('opengym_sessions')
        .select('pity_tickets_gain, title, session_date')
        .eq('id', s.session_id)
        .maybeSingle();

      const { error } = await supabase
        .from('opengym_signups')
        .update({ status: 'selected', waitlist_order: null })
        .eq('id', signupId);
      if (error) throw error;

      const { data: prof } = await supabase
        .from('opengym_player_profiles')
        .select('extra_tickets')
        .eq('player_phone', s.player_phone)
        .maybeSingle();

      const gain = sess?.pity_tickets_gain ?? pityGain;
      const beforeDraw = Math.max(0, (prof?.extra_tickets || 0) - gain);
      const nextExtra = Math.max(0, beforeDraw - DEFAULT_PITY_TICKETS_DECAY);
      await supabase
        .from('opengym_player_profiles')
        .upsert(
          {
            player_phone: s.player_phone,
            extra_tickets: nextExtra,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'player_phone' }
        );

      const playerName = s.players?.name || s.player_phone;
      await logAudit({
        category: 'signup',
        action: 'signup.promote',
        targetType: 'player',
        targetId: s.player_phone,
        targetLabel: playerName,
        summary: `Promoted ${playerName} from waitlist to selected${
          sess ? ` in "${sess.title}"` : ''
        }`,
        metadata: { signup_id: signupId, session_id: s.session_id, next_extra_tickets: nextExtra },
      });
    },

    async moveToWaitlist(signupId) {
      const { data: s, error: getErr } = await supabase
        .from('opengym_signups')
        .select('session_id, player_phone, players(name)')
        .eq('id', signupId)
        .single();
      if (getErr) throw getErr;

      const { data: wlRows } = await supabase
        .from('opengym_signups')
        .select('waitlist_order')
        .eq('session_id', s.session_id)
        .eq('status', 'waitlisted')
        .order('waitlist_order', { ascending: false })
        .limit(1);

      const nextOrder = (wlRows?.[0]?.waitlist_order || 0) + 1;

      const { error } = await supabase
        .from('opengym_signups')
        .update({
          status: 'waitlisted',
          waitlist_order: nextOrder,
          team_number: null,
        })
        .eq('id', signupId);
      if (error) throw error;

      const playerName = s.players?.name || s.player_phone;
      await logAudit({
        category: 'signup',
        action: 'signup.move_to_waitlist',
        targetType: 'player',
        targetId: s.player_phone,
        targetLabel: playerName,
        summary: `Moved ${playerName} to waitlist (#${nextOrder})`,
        metadata: { signup_id: signupId, session_id: s.session_id, waitlist_order: nextOrder },
      });
    },

    async removeSignup(signupId) {
      const { data: target } = await supabase
        .from('opengym_signups')
        .select('session_id, status, player_phone, players(name)')
        .eq('id', signupId)
        .maybeSingle();

      const { error } = await supabase.from('opengym_signups').delete().eq('id', signupId);
      if (error) throw error;

      const playerName = target?.players?.name || target?.player_phone || signupId;
      await logAudit({
        category: 'signup',
        action: 'signup.remove',
        targetType: 'signup',
        targetId: signupId,
        targetLabel: playerName,
        summary: `Removed ${playerName} (${target?.status || 'signup'}) from Open Gym`,
        metadata: { session_id: target?.session_id || null, player_phone: target?.player_phone || null },
      });

      if (target?.status === 'waitlisted' && target?.session_id) {
        const { data: remaining } = await supabase
          .from('opengym_signups')
          .select('id')
          .eq('session_id', target.session_id)
          .eq('status', 'waitlisted')
          .is('withdrawn_at', null)
          .order('waitlist_order', { ascending: true, nullsFirst: false })
          .order('created_at', { ascending: true });

        if (remaining?.length) {
          await Promise.all(
            remaining.map((row, idx) =>
              supabase
                .from('opengym_signups')
                .update({ waitlist_order: idx + 1 })
                .eq('id', row.id)
            )
          );
        }
      }
    },

    async dropSelectedPlayer(signupId, addWarning = true) {
      const { data: target } = await supabase
        .from('opengym_signups')
        .select('player_phone, session_id, players(name)')
        .eq('id', signupId)
        .maybeSingle();

      const { data, error } = await supabase.rpc('admin_drop_opengym_player', {
        p_signup_id: signupId,
        p_add_warning: Boolean(addWarning),
      });
      if (error) throw error;
      if (data && data.ok === false) {
        throw new Error(data.error || 'Could not drop player.');
      }

      const playerName = target?.players?.name || target?.player_phone || signupId;
      await logAudit({
        category: 'signup',
        action: 'signup.drop',
        targetType: 'player',
        targetId: target?.player_phone || signupId,
        targetLabel: playerName,
        summary: `Dropped ${playerName} (${addWarning ? 'with +1 warning' : 'without warning'})`,
        metadata: { signup_id: signupId, add_warning: Boolean(addWarning), result: data || null },
      });
      return data;
    },

    async undoDropPlayer(signupId) {
      const { data: target } = await supabase
        .from('opengym_signups')
        .select('player_phone, session_id, players(name)')
        .eq('id', signupId)
        .maybeSingle();

      const { data, error } = await supabase.rpc('admin_undo_drop_opengym_player', {
        p_signup_id: signupId,
      });
      if (error) throw error;
      if (data && data.ok === false) {
        throw new Error(data.error || 'Could not undo drop.');
      }

      const playerName = target?.players?.name || target?.player_phone || signupId;
      await logAudit({
        category: 'signup',
        action: 'signup.undo_drop',
        targetType: 'player',
        targetId: target?.player_phone || signupId,
        targetLabel: playerName,
        summary: `Undid drop for ${playerName}`,
        metadata: { signup_id: signupId },
      });
      return data;
    },

    async markSelectedPlayerLate(signupId) {
      const { data: target } = await supabase
        .from('opengym_signups')
        .select('player_phone, session_id, players(name)')
        .eq('id', signupId)
        .maybeSingle();

      const { data, error } = await supabase.rpc('admin_mark_opengym_player_late', {
        p_signup_id: signupId,
      });
      if (error) throw error;
      if (data && data.ok === false) {
        throw new Error(data.error || 'Could not mark player as late.');
      }

      const playerName = target?.players?.name || target?.player_phone || signupId;
      await logAudit({
        category: 'signup',
        action: 'signup.mark_late',
        targetType: 'player',
        targetId: target?.player_phone || signupId,
        targetLabel: playerName,
        summary: `Marked ${playerName} as late (+1 warning)`,
        metadata: { signup_id: signupId, result: data || null },
      });
      return data;
    },

    async undoMarkPlayerLate(signupId) {
      const { data: target } = await supabase
        .from('opengym_signups')
        .select('player_phone, session_id, players(name)')
        .eq('id', signupId)
        .maybeSingle();

      const { data, error } = await supabase.rpc('admin_undo_mark_opengym_player_late', {
        p_signup_id: signupId,
      });
      if (error) throw error;
      if (data && data.ok === false) {
        throw new Error(data.error || 'Could not undo late mark.');
      }

      const playerName = target?.players?.name || target?.player_phone || signupId;
      await logAudit({
        category: 'signup',
        action: 'signup.undo_late',
        targetType: 'player',
        targetId: target?.player_phone || signupId,
        targetLabel: playerName,
        summary: `Undid late mark for ${playerName}`,
        metadata: { signup_id: signupId },
      });
      return data;
    },

    async adminAddSignup(sessionId, { name, phone, status = 'pending', groupId = null }) {
      const cleanName = String(name || '').trim();
      const normPhone = normalizePhone(phone);
      if (cleanName.length < 2 || normPhone.length < 10) {
        throw new Error('Enter a valid name and 10-digit phone number.');
      }

      // Ensure player exists in public.players & opengym_player_profiles
      const { error: plErr } = await supabase
        .from('players')
        .upsert(
          { phone: normPhone, name: cleanName, updated_at: new Date().toISOString() },
          { onConflict: 'phone', ignoreDuplicates: true }
        );
      if (plErr) throw plErr;

      await supabase
        .from('opengym_player_profiles')
        .upsert({ player_phone: normPhone }, { onConflict: 'player_phone', ignoreDuplicates: true });

      const { data: existing } = await supabase
        .from('opengym_signups')
        .select('id, withdrawn_at')
        .eq('session_id', sessionId)
        .eq('player_phone', normPhone)
        .maybeSingle();

      if (existing && !existing.withdrawn_at) {
        throw new Error(`${cleanName} is already signed up for this session.`);
      }

      let targetGroupId = groupId;
      if (!targetGroupId) {
        const { data: grp, error: grpErr } = await supabase
          .from('opengym_signup_groups')
          .insert({ session_id: sessionId })
          .select('id')
          .single();
        if (grpErr) throw grpErr;
        targetGroupId = grp.id;
      }

      let waitlistOrder = null;
      if (status === 'waitlisted') {
        const { data: wlRows } = await supabase
          .from('opengym_signups')
          .select('waitlist_order')
          .eq('session_id', sessionId)
          .eq('status', 'waitlisted')
          .is('withdrawn_at', null)
          .order('waitlist_order', { ascending: false })
          .limit(1);
        waitlistOrder = (wlRows?.[0]?.waitlist_order || 0) + 1;
      }

      if (existing && existing.withdrawn_at) {
        const { error: updErr } = await supabase
          .from('opengym_signups')
          .update({
            group_id: targetGroupId,
            status,
            waitlist_order: waitlistOrder,
            withdrawn_at: null,
            team_number: null,
            created_at: new Date().toISOString(),
          })
          .eq('id', existing.id);
        if (updErr) throw updErr;
      } else {
        const { error: insErr } = await supabase.from('opengym_signups').insert({
          session_id: sessionId,
          group_id: targetGroupId,
          player_phone: normPhone,
          status,
          waitlist_order: waitlistOrder,
        });
        if (insErr) throw insErr;
      }

      await logAudit({
        category: 'signup',
        action: 'signup.add',
        targetType: 'player',
        targetId: normPhone,
        targetLabel: cleanName,
        summary: `Manually added ${cleanName} (${status}) to Open Gym`,
        metadata: { session_id: sessionId, phone: normPhone, status },
      });
    },

    async blacklistPlayer(playerPhone) {
      const until = fourWeeksFromNowISO();
      const { error } = await supabase
        .from('opengym_player_profiles')
        .upsert(
          {
            player_phone: playerPhone,
            blacklisted_until: until,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'player_phone' }
        );
      if (error) throw error;

      const { data: pl } = await supabase
        .from('players')
        .select('name')
        .eq('phone', playerPhone)
        .maybeSingle();

      await supabase.from('activity_logs').insert({
        scope: 'opengym',
        event_type: 'blacklist',
        player_phone: playerPhone,
        player_name: pl?.name || null,
        details: 'Manually blacklisted for 4 weeks by admin',
        metadata: { blacklisted_until: until, manual: true },
      });

      const playerName = pl?.name || playerPhone;
      await logAudit({
        category: 'player',
        action: 'player.blacklist',
        targetType: 'player',
        targetId: playerPhone,
        targetLabel: playerName,
        summary: `Blacklisted ${playerName} for 4 weeks (until ${until.slice(0, 10)})`,
        metadata: { player_phone: playerPhone, blacklisted_until: until },
      });
    },

    async unblacklistPlayer(playerPhone) {
      const { data: pl } = await supabase
        .from('players')
        .select('name')
        .eq('phone', playerPhone)
        .maybeSingle();

      const { error } = await supabase
        .from('opengym_player_profiles')
        .upsert(
          {
            player_phone: playerPhone,
            blacklisted_until: null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'player_phone' }
        );
      if (error) throw error;

      const playerName = pl?.name || playerPhone;
      await logAudit({
        category: 'player',
        action: 'player.unblacklist',
        targetType: 'player',
        targetId: playerPhone,
        targetLabel: playerName,
        summary: `Removed blacklist for ${playerName}`,
      });
    },

    async updatePlayerNotes(playerPhone, notes) {
      const { data: pl } = await supabase
        .from('players')
        .select('name')
        .eq('phone', playerPhone)
        .maybeSingle();

      const { error } = await supabase
        .from('opengym_player_profiles')
        .upsert(
          {
            player_phone: playerPhone,
            notes,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'player_phone' }
        );
      if (error) throw error;

      const playerName = pl?.name || playerPhone;
      await logAudit({
        category: 'player',
        action: 'player.update_notes',
        targetType: 'player',
        targetId: playerPhone,
        targetLabel: playerName,
        summary: `Updated notes for ${playerName}`,
        metadata: { notes },
      });
    },

    async updatePlayerRating(playerPhone, rating) {
      const [{ data: pl }, { data: before }] = await Promise.all([
        supabase.from('players').select('name').eq('phone', playerPhone).maybeSingle(),
        supabase.from('opengym_player_profiles').select('rating').eq('player_phone', playerPhone).maybeSingle(),
      ]);

      const nextRating = Number(rating) || DEFAULT_RATING;
      const { error } = await supabase
        .from('opengym_player_profiles')
        .upsert(
          {
            player_phone: playerPhone,
            rating: nextRating,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'player_phone' }
        );
      if (error) throw error;

      const playerName = pl?.name || playerPhone;
      await logAudit({
        category: 'player',
        action: 'player.update_rating',
        targetType: 'player',
        targetId: playerPhone,
        targetLabel: playerName,
        summary: `Updated ${playerName}'s rating: ${before?.rating ?? DEFAULT_RATING} → ${nextRating}`,
        metadata: { before_rating: before?.rating ?? DEFAULT_RATING, rating: nextRating },
      });
    },

    async updatePlayerExtraTickets(playerPhone, extraTickets) {
      const [{ data: pl }, { data: before }] = await Promise.all([
        supabase.from('players').select('name').eq('phone', playerPhone).maybeSingle(),
        supabase.from('opengym_player_profiles').select('extra_tickets').eq('player_phone', playerPhone).maybeSingle(),
      ]);

      const nextTickets = Math.max(0, Math.round(Number(extraTickets) || 0));
      const { error } = await supabase
        .from('opengym_player_profiles')
        .upsert(
          {
            player_phone: playerPhone,
            extra_tickets: nextTickets,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'player_phone' }
        );
      if (error) throw error;

      const playerName = pl?.name || playerPhone;
      await logAudit({
        category: 'player',
        action: 'player.update_tickets',
        targetType: 'player',
        targetId: playerPhone,
        targetLabel: playerName,
        summary: `Updated ${playerName}'s extra tickets: ${before?.extra_tickets ?? 0} → ${nextTickets}`,
        metadata: { before_extra_tickets: before?.extra_tickets ?? 0, extra_tickets: nextTickets },
      });
    },

    async updatePlayerWarnings(playerPhone, warnings) {
      const [{ data: pl }, { data: before }] = await Promise.all([
        supabase.from('players').select('name').eq('phone', playerPhone).maybeSingle(),
        supabase.from('opengym_player_profiles').select('late_withdrawal_warnings').eq('player_phone', playerPhone).maybeSingle(),
      ]);

      const nextWarnings = Math.max(0, Math.round(Number(warnings) || 0));
      const { error } = await supabase
        .from('opengym_player_profiles')
        .upsert(
          {
            player_phone: playerPhone,
            late_withdrawal_warnings: nextWarnings,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'player_phone' }
        );
      if (error) throw error;

      const playerName = pl?.name || playerPhone;
      await logAudit({
        category: 'player',
        action: 'player.update_warnings',
        targetType: 'player',
        targetId: playerPhone,
        targetLabel: playerName,
        summary: `Updated ${playerName}'s warnings: ${before?.late_withdrawal_warnings ?? 0} → ${nextWarnings}`,
        metadata: { before_warnings: before?.late_withdrawal_warnings ?? 0, warnings: nextWarnings },
      });
    },

    async deletePlayer(playerPhone) {
      const { data: pl } = await supabase
        .from('players')
        .select('name')
        .eq('phone', playerPhone)
        .maybeSingle();

      const { error } = await supabase
        .from('players')
        .delete()
        .eq('phone', playerPhone);
      if (error) throw error;

      const playerName = pl?.name || playerPhone;
      await logAudit({
        category: 'player',
        action: 'player.delete',
        targetType: 'player',
        targetId: playerPhone,
        targetLabel: playerName,
        summary: `Deleted player ${playerName} (${playerPhone})`,
      });
    },

    async updateTeamAssignments(assignments, { sessionId = null, mode = 'manual' } = {}) {
      const normalizedMode = mode === 'autobalanced' ? 'autobalanced' : 'manual';
      const entries = Object.entries(assignments);
      const ops = entries.map(([signupId, teamNumber]) =>
        supabase
          .from('opengym_signups')
          .update({ team_number: teamNumber ? Number(teamNumber) : null })
          .eq('id', signupId)
      );
      if (sessionId) {
        ops.push(
          supabase
            .from('opengym_sessions')
            .update({ team_assignment_mode: normalizedMode })
            .eq('id', sessionId)
        );
      }
      await Promise.all(ops);

      const allCleared = entries.length > 0 && entries.every(([, t]) => !t);
      const summary =
        entries.length === 1
          ? `Assigned player signup to ${entries[0][1] ? `Team ${entries[0][1]}` : 'Unassigned'}`
          : allCleared
            ? `Cleared team assignments for ${entries.length} players`
            : normalizedMode === 'autobalanced'
              ? `Autobalanced team assignments for ${entries.length} players`
              : `Updated team assignments for ${entries.length} players`;
      await logAudit({
        category: 'team',
        action: allCleared
          ? 'team.clear'
          : normalizedMode === 'autobalanced'
            ? 'team.autobalance'
            : 'team.assign',
        targetType: 'team',
        summary,
        metadata: {
          count: entries.length,
          team_assignment_mode: normalizedMode,
          session_id: sessionId,
          assignments,
        },
      });
    },

    async recordMatch({
      sessionId,
      teamA,
      teamB,
      scoreA,
      scoreB,
      teamAPlayers,
      teamBPlayers,
      teamAssignmentMode = 'manual',
    }) {
      const normalizedMode = teamAssignmentMode === 'autobalanced' ? 'autobalanced' : 'manual';
      const calc = calculateMatchRatingUpdate(
        teamAPlayers.map((p) => p.rating),
        teamBPlayers.map((p) => p.rating),
        scoreA,
        scoreB
      );

      const { data: match, error: matchErr } = await supabase
        .from('opengym_matches')
        .insert({
          session_id: sessionId,
          team_a: Number(teamA),
          team_b: Number(teamB),
          score_a: Number(scoreA),
          score_b: Number(scoreB),
          team_a_avg_rating: calc.avgA,
          team_b_avg_rating: calc.avgB,
          rating_delta_a: calc.deltaA,
          rating_delta_b: calc.deltaB,
          team_a_player_phones: teamAPlayers.map((p) => p.phone),
          team_b_player_phones: teamBPlayers.map((p) => p.phone),
          team_assignment_mode: normalizedMode,
        })
        .select()
        .single();
      if (matchErr) throw matchErr;

      const historyRows = [];
      const profileUpdates = [];

      const queueUpdates = (playersList, delta) => {
        for (const pl of playersList) {
          const before = Number(pl.rating);
          const after = Math.round((before + delta) * 100) / 100;
          historyRows.push({
            player_phone: pl.phone,
            match_id: match.id,
            rating_before: before,
            rating_after: after,
            delta,
          });
          profileUpdates.push(
            supabase.from('opengym_player_profiles').upsert(
              {
                player_phone: pl.phone,
                rating: after,
                matches_played: (pl.matches_played || 0) + 1,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'player_phone' }
            )
          );
        }
      };

      queueUpdates(teamAPlayers, calc.deltaA);
      queueUpdates(teamBPlayers, calc.deltaB);

      if (historyRows.length > 0) {
        const { error: histErr } = await supabase
          .from('opengym_rating_history')
          .insert(historyRows);
        if (histErr) throw histErr;
      }

      await Promise.all(profileUpdates);

      await logAudit({
        category: 'match',
        action: 'match.record',
        targetType: 'match',
        targetId: match.id,
        targetLabel: `Team ${teamA} vs Team ${teamB}`,
        summary: `Recorded match: Team ${teamA} (${scoreA}) – (${scoreB}) Team ${teamB} (Δ ${calc.deltaA >= 0 ? '+' : ''}${calc.deltaA} / ${calc.deltaB >= 0 ? '+' : ''}${calc.deltaB})`,
        metadata: {
          session_id: sessionId,
          team_a: Number(teamA),
          team_b: Number(teamB),
          score_a: Number(scoreA),
          score_b: Number(scoreB),
          rating_delta_a: calc.deltaA,
          rating_delta_b: calc.deltaB,
          team_assignment_mode: normalizedMode,
        },
      });
      return match;
    },

    async deleteMatch(matchId) {
      const { data: match, error: getErr } = await supabase
        .from('opengym_matches')
        .select('*')
        .eq('id', matchId)
        .single();
      if (getErr) throw getErr;

      const allPhones = [
        ...(match.team_a_player_phones || []),
        ...(match.team_b_player_phones || []),
      ];
      if (allPhones.length > 0) {
        const { data: profiles } = await supabase
          .from('opengym_player_profiles')
          .select('player_phone, rating, matches_played')
          .in('player_phone', allPhones);

        const byPhone = Object.fromEntries(
          (profiles || []).map((pr) => [pr.player_phone, pr])
        );
        const revertOps = [];

        const queueRevert = (phones, delta) => {
          for (const phone of phones || []) {
            const p = byPhone[phone];
            if (!p) continue;
            revertOps.push(
              supabase
                .from('opengym_player_profiles')
                .update({
                  rating: Math.round((Number(p.rating) - Number(delta)) * 100) / 100,
                  matches_played: Math.max(0, (p.matches_played || 0) - 1),
                  updated_at: new Date().toISOString(),
                })
                .eq('player_phone', phone)
            );
          }
        };

        queueRevert(match.team_a_player_phones, match.rating_delta_a);
        queueRevert(match.team_b_player_phones, match.rating_delta_b);
        await Promise.all(revertOps);
      }

      const { error: delErr } = await supabase
        .from('opengym_matches')
        .delete()
        .eq('id', matchId);
      if (delErr) throw delErr;

      await logAudit({
        category: 'match',
        action: 'match.delete',
        targetType: 'match',
        targetId: matchId,
        targetLabel: `Team ${match.team_a} vs Team ${match.team_b}`,
        summary: `Deleted match Team ${match.team_a} (${match.score_a}) – (${match.score_b}) Team ${match.team_b} and reverted ratings`,
        metadata: {
          session_id: match.session_id,
          team_a: match.team_a,
          team_b: match.team_b,
          score_a: match.score_a,
          score_b: match.score_b,
        },
      });
    },

    async removePlayerFromMatch(matchId, playerPhone) {
      const targetPhone = normalizePhone(playerPhone);
      const { data: match, error: getErr } = await supabase
        .from('opengym_matches')
        .select('*')
        .eq('id', matchId)
        .single();
      if (getErr) throw getErr;

      const origPhonesA = Array.isArray(match.team_a_player_phones)
        ? match.team_a_player_phones
        : [];
      const origPhonesB = Array.isArray(match.team_b_player_phones)
        ? match.team_b_player_phones
        : [];

      const onTeamA = origPhonesA.includes(targetPhone);
      const onTeamB = origPhonesB.includes(targetPhone);
      if (!onTeamA && !onTeamB) {
        throw new Error('Player is not recorded in this match.');
      }

      const nextPhonesA = onTeamA
        ? origPhonesA.filter((p) => p !== targetPhone)
        : [...origPhonesA];
      const nextPhonesB = onTeamB
        ? origPhonesB.filter((p) => p !== targetPhone)
        : [...origPhonesB];

      if (nextPhonesA.length === 0 || nextPhonesB.length === 0) {
        throw new Error(
          'Cannot remove the last player from a team. Delete the entire match instead.'
        );
      }

      const allPhones = [...new Set([...origPhonesA, ...origPhonesB])];
      const [{ data: profiles, error: profErr }, { data: histRows, error: histErr }, { data: playerRow }] =
        await Promise.all([
          supabase
            .from('opengym_player_profiles')
            .select('player_phone, rating, matches_played')
            .in('player_phone', allPhones),
          supabase
            .from('opengym_rating_history')
            .select('id, player_phone, rating_before, rating_after, delta')
            .eq('match_id', matchId),
          supabase
            .from('players')
            .select('name')
            .eq('phone', targetPhone)
            .maybeSingle(),
        ]);
      if (profErr) throw profErr;
      if (histErr) throw histErr;

      const profileByPhone = Object.fromEntries(
        (profiles || []).map((pr) => [pr.player_phone, pr])
      );
      const histByPhone = Object.fromEntries(
        (histRows || []).map((h) => [h.player_phone, h])
      );

      const getRatingBefore = (phone, oldDelta) => {
        const h = histByPhone[phone];
        if (h && h.rating_before != null) return Number(h.rating_before);
        const prof = profileByPhone[phone];
        if (prof && prof.rating != null) {
          return Math.round((Number(prof.rating) - Number(oldDelta)) * 100) / 100;
        }
        return DEFAULT_RATING;
      };

      const oldDeltaA = Number(match.rating_delta_a) || 0;
      const oldDeltaB = Number(match.rating_delta_b) || 0;

      const nextRatingsABefore = nextPhonesA.map((ph) => getRatingBefore(ph, oldDeltaA));
      const nextRatingsBBefore = nextPhonesB.map((ph) => getRatingBefore(ph, oldDeltaB));

      const calc = calculateMatchRatingUpdate(
        nextRatingsABefore,
        nextRatingsBBefore,
        Number(match.score_a),
        Number(match.score_b)
      );

      const nowISO = new Date().toISOString();
      const ops = [];

      // 1. Revert removed player's rating & matches_played and delete their rating history row
      const removedProf = profileByPhone[targetPhone];
      const removedHist = histByPhone[targetPhone];
      const removedDelta =
        removedHist?.delta != null
          ? Number(removedHist.delta)
          : onTeamA
            ? oldDeltaA
            : oldDeltaB;

      if (removedProf) {
        ops.push(
          supabase
            .from('opengym_player_profiles')
            .update({
              rating: Math.round((Number(removedProf.rating) - removedDelta) * 100) / 100,
              matches_played: Math.max(0, (removedProf.matches_played || 0) - 1),
              updated_at: nowISO,
            })
            .eq('player_phone', targetPhone)
        );
      }
      if (removedHist) {
        ops.push(
          supabase
            .from('opengym_rating_history')
            .delete()
            .eq('id', removedHist.id)
        );
      }

      // 2. Apply delta difference to remaining players and update their rating history rows
      const queueRemainingUpdates = (phones, oldDelta, newDelta) => {
        const diff = Math.round((newDelta - oldDelta) * 100) / 100;
        for (const ph of phones) {
          const prof = profileByPhone[ph];
          if (prof && diff !== 0) {
            ops.push(
              supabase
                .from('opengym_player_profiles')
                .update({
                  rating: Math.round((Number(prof.rating) + diff) * 100) / 100,
                  updated_at: nowISO,
                })
                .eq('player_phone', ph)
            );
          }
          const h = histByPhone[ph];
          if (h) {
            const before = Number(h.rating_before);
            ops.push(
              supabase
                .from('opengym_rating_history')
                .update({
                  delta: newDelta,
                  rating_after: Math.round((before + newDelta) * 100) / 100,
                })
                .eq('id', h.id)
            );
          }
        }
      };

      queueRemainingUpdates(nextPhonesA, oldDeltaA, calc.deltaA);
      queueRemainingUpdates(nextPhonesB, oldDeltaB, calc.deltaB);

      // 3. Update the match row itself
      ops.push(
        supabase
          .from('opengym_matches')
          .update({
            team_a_player_phones: nextPhonesA,
            team_b_player_phones: nextPhonesB,
            team_a_avg_rating: calc.avgA,
            team_b_avg_rating: calc.avgB,
            rating_delta_a: calc.deltaA,
            rating_delta_b: calc.deltaB,
          })
          .eq('id', matchId)
      );

      const results = await Promise.all(ops);
      const failed = results.find((r) => r?.error);
      if (failed?.error) throw failed.error;

      const playerName = playerRow?.name || targetPhone;
      const removedTeam = onTeamA ? match.team_a : match.team_b;
      await logAudit({
        category: 'match',
        action: 'match.remove_player',
        targetType: 'match',
        targetId: matchId,
        targetLabel: `Team ${match.team_a} vs Team ${match.team_b}`,
        summary: `Removed ${playerName} from Team ${removedTeam} in match Team ${match.team_a} (${match.score_a}) – (${match.score_b}) Team ${match.team_b} and recalculated ratings`,
        metadata: {
          session_id: match.session_id,
          player_phone: targetPhone,
          player_name: playerName,
          removed_team: removedTeam,
          old_delta_a: oldDeltaA,
          old_delta_b: oldDeltaB,
          new_delta_a: calc.deltaA,
          new_delta_b: calc.deltaB,
        },
      });

      return {
        playerName,
        removedTeam,
        deltaA: calc.deltaA,
        deltaB: calc.deltaB,
      };
    },

    async listSiteAdmins(scope = 'opengym') {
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

      if (scope === 'opengym' && (!data || data.ok !== false)) {
        await logAudit({
          category: 'admin',
          action: 'admin.update',
          targetType: 'admin',
          targetId: userId,
          targetLabel: name || userId,
          summary: `Updated Open Gym admin ${name || userId}${
            playerPhone ? ` (linked phone: ${playerPhone})` : ' (unlinked phone)'
          }`,
          metadata: { user_id: userId, name: name ?? null, player_phone: playerPhone ?? null },
        });
      }
      return data;
    },

    async listActivityLogs({ scope = 'opengym', days = 7 } = {}) {
      const sinceISO = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await supabase
        .from('activity_logs')
        .select('*')
        .in('scope', [scope, 'shared'])
        .gte('created_at', sinceISO)
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      return data || [];
    },

    async listAuditLogs({ days = 30 } = {}) {
      let query = supabase
        .from('opengym_audit_logs')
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

    async listAllMatchHistory() {
      const { data, error } = await supabase
        .from('opengym_matches')
        .select('*')
        .order('played_at', { ascending: false })
        .limit(1000);
      if (error) throw error;
      return data || [];
    },

    async setLiveGame(sessionId, { teamA, teamB, winningScore = 21 }) {
      const tA = Number(teamA);
      const tB = Number(teamB);
      const target = Math.max(1, Math.min(99, Math.round(Number(winningScore) || 21)));
      if (!sessionId || !tA || !tB || tA === tB) {
        throw new Error('Select two different teams to start a live game.');
      }
      const { data, error } = await supabase
        .from('opengym_live_games')
        .upsert(
          {
            session_id: sessionId,
            team_a: tA,
            team_b: tB,
            score_a: 0,
            score_b: 0,
            winning_score: target,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'session_id' }
        )
        .select()
        .single();
      if (error) throw error;

      await logAudit({
        category: 'live_game',
        action: 'live_game.set',
        targetType: 'session',
        targetId: sessionId,
        targetLabel: `Team ${tA} vs Team ${tB}`,
        summary: `Set live matchup: Team ${tA} vs Team ${tB} (0–0, first to ${target})`,
        metadata: { session_id: sessionId, team_a: tA, team_b: tB, winning_score: target },
      });
      return data;
    },

    async clearLiveGame(sessionId) {
      if (!sessionId) return;
      const { error } = await supabase
        .from('opengym_live_games')
        .delete()
        .eq('session_id', sessionId);
      if (error) throw error;

      await logAudit({
        category: 'live_game',
        action: 'live_game.clear',
        targetType: 'session',
        targetId: sessionId,
        summary: 'Ended live game display',
        metadata: { session_id: sessionId },
      });
    },

    async updateLiveScore(sessionId, scoreA, scoreB) {
      const { data, error } = await supabase.rpc('update_opengym_live_score', {
        p_session_id: sessionId,
        p_score_a: Math.max(0, Math.round(Number(scoreA) || 0)),
        p_score_b: Math.max(0, Math.round(Number(scoreB) || 0)),
      });
      if (error) throw error;
      if (data && data.ok === false) {
        throw new Error(data.error || 'Could not update live score.');
      }
      return data?.live_game || null;
    },

    subscribeToLiveGame(sessionId, onUpdate) {
      if (!supabase || !sessionId) return () => {};
      const channel = supabase
        .channel(`opengym-live-game-${sessionId}-${Math.random().toString(36).slice(2, 8)}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'opengym_live_games',
            filter: `session_id=eq.${sessionId}`,
          },
          (payload) => {
            if (payload.eventType === 'DELETE') {
              onUpdate(null);
            } else if (payload.new) {
              onUpdate(payload.new);
            }
          }
        )
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    },

    async listScorers(sessionId) {
      if (!sessionId) return [];
      const { data, error } = await supabase
        .from('opengym_session_scorers')
        .select('session_id, player_phone, created_at')
        .eq('session_id', sessionId)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return data || [];
    },

    async addScorer(sessionId, playerPhone) {
      if (!sessionId) throw new Error('No active Open Gym session.');
      const normPhone = normalizePhone(playerPhone);
      if (normPhone.length < 10) {
        throw new Error('Select a valid player to add as a scorer.');
      }
      const [{ data: sessData }, { data: pl }, { data: ogSess }] = await Promise.all([
        supabase.auth.getSession(),
        supabase.from('players').select('name').eq('phone', normPhone).maybeSingle(),
        supabase.from('opengym_sessions').select('title, session_date').eq('id', sessionId).maybeSingle(),
      ]);
      const addedBy = sessData?.session?.user?.id || null;
      const { error } = await supabase
        .from('opengym_session_scorers')
        .upsert(
          { session_id: sessionId, player_phone: normPhone, added_by: addedBy },
          { onConflict: 'session_id,player_phone', ignoreDuplicates: true }
        );
      if (error) throw error;

      const playerName = pl?.name || normPhone;
      const sessLabel = ogSess ? `${ogSess.title} (${ogSess.session_date})` : sessionId;
      await logAudit({
        category: 'scorer',
        action: 'scorer.add',
        targetType: 'player',
        targetId: normPhone,
        targetLabel: playerName,
        summary: `Added ${playerName} as scorer for "${sessLabel}"`,
        metadata: { session_id: sessionId, player_phone: normPhone },
      });
    },

    async removeScorer(sessionId, playerPhone) {
      if (!sessionId) throw new Error('No active Open Gym session.');
      const normPhone = normalizePhone(playerPhone);
      const [{ data: pl }, { data: ogSess }] = await Promise.all([
        supabase.from('players').select('name').eq('phone', normPhone).maybeSingle(),
        supabase.from('opengym_sessions').select('title, session_date').eq('id', sessionId).maybeSingle(),
      ]);
      const { error } = await supabase
        .from('opengym_session_scorers')
        .delete()
        .eq('session_id', sessionId)
        .eq('player_phone', normPhone);
      if (error) throw error;

      const playerName = pl?.name || normPhone;
      const sessLabel = ogSess ? `${ogSess.title} (${ogSess.session_date})` : sessionId;
      await logAudit({
        category: 'scorer',
        action: 'scorer.remove',
        targetType: 'player',
        targetId: normPhone,
        targetLabel: playerName,
        summary: `Removed ${playerName} as scorer for "${sessLabel}"`,
        metadata: { session_id: sessionId, player_phone: normPhone },
      });
    },

    async listAnnouncements() {
      const { data, error } = await supabase
        .from('feed_announcements')
        .select('*')
        .eq('category', 'opengym')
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
            .from('opengym_admins')
            .select('name, email')
            .eq('email', authEmail)
            .maybeSingle()
        : await supabase.from('opengym_admins').select('name, email').limit(1).maybeSingle();

      const { data, error } = await supabase
        .from('feed_announcements')
        .insert({
          category: 'opengym',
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
        summary: `Posted Open Gym announcement "${cleanTitle}" (${audience})`,
        metadata: { audience, session_id: sessionId || null, is_pinned: Boolean(isPinned) },
      });

      return data;
    },

    async updateAnnouncement(id, patch) {
      const { data, error } = await supabase
        .from('feed_announcements')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('category', 'opengym')
        .select()
        .single();
      if (error) throw error;

      await logAudit({
        category: 'announcement',
        action: 'announcement.update',
        targetType: 'announcement',
        targetId: id,
        targetLabel: data?.title || id,
        summary: `Updated Open Gym announcement "${data?.title || id}"`,
        metadata: { patch },
      });

      return data;
    },

    async deleteAnnouncement(id) {
      const { data: before } = await supabase
        .from('feed_announcements')
        .select('title')
        .eq('id', id)
        .eq('category', 'opengym')
        .maybeSingle();

      const { error } = await supabase
        .from('feed_announcements')
        .delete()
        .eq('id', id)
        .eq('category', 'opengym');
      if (error) throw error;

      await logAudit({
        category: 'announcement',
        action: 'announcement.delete',
        targetType: 'announcement',
        targetId: id,
        targetLabel: before?.title || id,
        summary: `Deleted Open Gym announcement "${before?.title || id}"`,
      });
    },
  };
}
