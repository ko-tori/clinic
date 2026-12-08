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
  return {
    id: basePlayer.phone,
    phone: basePlayer.phone,
    name: basePlayer.name,
    preferred_position: basePlayer.preferred_position || null,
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
  // =========================================================================
  // LIVE SUPABASE MODE (integrated with public.players + opengym_player_profiles)
  // =========================================================================
  return {
    isDemo: false,

    async getPublicState() {
      const { data, error } = await supabase.rpc('get_public_opengym_state');
      if (error) throw error;
      return data || { session: null, signup_count: 0, selected_players: [], waitlisted_players: [] };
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

    async loadAdminDashboard() {
      // Ensure any active session whose signup_closes_at has passed is auto-drawn first
      try {
        await supabase.rpc('get_public_opengym_state');
      } catch {
        // ignore and continue loading dashboard
      }

      const [sessRes, basePlayersRes, profilesRes, attendedRes] = await Promise.all([
        supabase
          .from('opengym_sessions')
          .select('*')
          .order('session_date', { ascending: false }),
        supabase
          .from('players')
          .select('phone, name, preferred_position, late_withdrawal_warnings, updated_at')
          .order('name', { ascending: true }),
        supabase.from('opengym_player_profiles').select('*'),
        supabase
          .from('opengym_signups')
          .select('player_phone, session_id')
          .eq('status', 'selected')
          .is('withdrawn_at', null)
          .range(0, 9999),
      ]);

      if (sessRes.error) throw sessRes.error;
      if (basePlayersRes.error) throw basePlayersRes.error;
      if (profilesRes.error) throw profilesRes.error;
      if (attendedRes.error) throw attendedRes.error;

      const sessions = sessRes.data || [];
      const sessionsById = Object.fromEntries(sessions.map((s) => [s.id, s]));
      const attendanceCounts = {};
      for (const row of attendedRes.data || []) {
        const sess = sessionsById[row.session_id];
        if (hasSessionHappened(sess?.session_date, sess?.event_time)) {
          attendanceCounts[row.player_phone] = (attendanceCounts[row.player_phone] || 0) + 1;
        }
      }

      const activeSession = sessions.find((s) => s.is_active) || sessions[0] || null;

      const profilesByPhone = Object.fromEntries(
        (profilesRes.data || []).map((pr) => [pr.player_phone, pr])
      );
      const players = (basePlayersRes.data || []).map((bp) => ({
        ...mergePlayerWithProfile(bp, profilesByPhone[bp.phone]),
        attendance_count: attendanceCounts[bp.phone] || 0,
      }));
      const playersByPhone = Object.fromEntries(players.map((p) => [p.phone, p]));

      let signups = [];
      let droppedSignups = [];
      let duplicateLogs = [];
      let matches = [];
      let liveGame = null;

      if (activeSession) {
        const [sigRes, grpRes, dupRes, matchRes, liveRes] = await Promise.all([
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
        ]);

        if (sigRes.error) throw sigRes.error;
        if (grpRes.error) throw grpRes.error;
        if (dupRes.error) throw dupRes.error;
        if (matchRes.error) throw matchRes.error;
        if (liveRes.error) throw liveRes.error;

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
      };
    },

    async toggleSessionOpen(sessionId, isOpen) {
      const updates = { is_open: isOpen };
      if (isOpen) {
        const { data: current } = await supabase
          .from('opengym_sessions')
          .select('signup_opens_at, signup_closes_at')
          .eq('id', sessionId)
          .single();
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
    },

    async updateSessionWindow(sessionId, { signupOpensAt, signupClosesAt }) {
      const { error } = await supabase
        .from('opengym_sessions')
        .update({
          signup_opens_at: signupOpensAt || null,
          signup_closes_at: signupClosesAt || null,
          is_open: true,
        })
        .eq('id', sessionId);
      if (error) throw error;
    },

    async createNewSession({
      title,
      sessionDate,
      eventTime = '7:00-10:15pm',
      location = 'CCUC Chinatown',
      capacity = DEFAULT_CAPACITY,
      isOpen = true,
      signupOpensAt = null,
      signupClosesAt = null,
    }) {
      await supabase
        .from('opengym_sessions')
        .update({ is_active: false, is_open: false })
        .eq('is_active', true);

      const { data, error } = await supabase
        .from('opengym_sessions')
        .insert({
          title: title || 'Thursday Open Gym',
          session_date: sessionDate,
          event_time: eventTime || '7:00-10:15pm',
          location: location || 'CCUC Chinatown',
          is_open: isOpen,
          is_active: true,
          capacity: Number(capacity) || DEFAULT_CAPACITY,
          signup_opens_at: signupOpensAt,
          signup_closes_at: signupClosesAt,
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async setActiveSession(sessionId) {
      await supabase.from('opengym_sessions').update({ is_active: false }).neq('id', sessionId);
      const { error } = await supabase
        .from('opengym_sessions')
        .update({ is_active: true })
        .eq('id', sessionId);
      if (error) throw error;
    },

    async deleteSession(sessionId) {
      const { data: target } = await supabase
        .from('opengym_sessions')
        .select('is_active')
        .eq('id', sessionId)
        .maybeSingle();

      const { error } = await supabase
        .from('opengym_sessions')
        .delete()
        .eq('id', sessionId);
      if (error) throw error;

      if (target?.is_active) {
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
    },

    async toggleGroupGuaranteed(groupId, isGuaranteed) {
      const { error } = await supabase
        .from('opengym_signup_groups')
        .update({ is_guaranteed: Boolean(isGuaranteed) })
        .eq('id', groupId);
      if (error) throw error;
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
        })
        .eq('id', sessionId);
      if (finErr) throw finErr;

      return result;
    },

    async resetLottery(sessionId) {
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
        .update({ lottery_drawn_at: null })
        .eq('id', sessionId);
      if (error) throw error;
    },

    async promoteFromWaitlist(signupId, pityGain = DEFAULT_PITY_TICKETS_GAIN) {
      const { data: s, error: getErr } = await supabase
        .from('opengym_signups')
        .select('player_phone, session_id')
        .eq('id', signupId)
        .single();
      if (getErr) throw getErr;

      const { data: sess } = await supabase
        .from('opengym_sessions')
        .select('pity_tickets_gain')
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
    },

    async moveToWaitlist(signupId) {
      const { data: s, error: getErr } = await supabase
        .from('opengym_signups')
        .select('session_id')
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
    },

    async removeSignup(signupId) {
      const { data: target } = await supabase
        .from('opengym_signups')
        .select('session_id, status')
        .eq('id', signupId)
        .maybeSingle();

      const { error } = await supabase.from('opengym_signups').delete().eq('id', signupId);
      if (error) throw error;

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
      const { data, error } = await supabase.rpc('admin_drop_opengym_player', {
        p_signup_id: signupId,
        p_add_warning: Boolean(addWarning),
      });
      if (error) throw error;
      if (data && data.ok === false) {
        throw new Error(data.error || 'Could not drop player.');
      }
      return data;
    },

    async undoDropPlayer(signupId) {
      const { data, error } = await supabase.rpc('admin_undo_drop_opengym_player', {
        p_signup_id: signupId,
      });
      if (error) throw error;
      if (data && data.ok === false) {
        throw new Error(data.error || 'Could not undo drop.');
      }
      return data;
    },

    async markSelectedPlayerLate(signupId) {
      const { data, error } = await supabase.rpc('admin_mark_opengym_player_late', {
        p_signup_id: signupId,
      });
      if (error) throw error;
      if (data && data.ok === false) {
        throw new Error(data.error || 'Could not mark player as late.');
      }
      return data;
    },

    async undoMarkPlayerLate(signupId) {
      const { data, error } = await supabase.rpc('admin_undo_mark_opengym_player_late', {
        p_signup_id: signupId,
      });
      if (error) throw error;
      if (data && data.ok === false) {
        throw new Error(data.error || 'Could not undo late mark.');
      }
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
    },

    async unblacklistPlayer(playerPhone) {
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
    },

    async updatePlayerNotes(playerPhone, notes) {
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
    },

    async updatePlayerRating(playerPhone, rating) {
      const { error } = await supabase
        .from('opengym_player_profiles')
        .upsert(
          {
            player_phone: playerPhone,
            rating: Number(rating) || DEFAULT_RATING,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'player_phone' }
        );
      if (error) throw error;
    },

    async updatePlayerExtraTickets(playerPhone, extraTickets) {
      const { error } = await supabase
        .from('opengym_player_profiles')
        .upsert(
          {
            player_phone: playerPhone,
            extra_tickets: Math.max(0, Math.round(Number(extraTickets) || 0)),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'player_phone' }
        );
      if (error) throw error;
    },

    async updatePlayerWarnings(playerPhone, warnings) {
      const { error } = await supabase
        .from('opengym_player_profiles')
        .upsert(
          {
            player_phone: playerPhone,
            late_withdrawal_warnings: Math.max(0, Math.round(Number(warnings) || 0)),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'player_phone' }
        );
      if (error) throw error;
    },

    async deletePlayer(playerPhone) {
      const { error } = await supabase
        .from('players')
        .delete()
        .eq('phone', playerPhone);
      if (error) throw error;
    },

    async updateTeamAssignments(assignments) {
      const ops = Object.entries(assignments).map(([signupId, teamNumber]) =>
        supabase
          .from('opengym_signups')
          .update({ team_number: teamNumber ? Number(teamNumber) : null })
          .eq('id', signupId)
      );
      await Promise.all(ops);
    },

    async recordMatch({ sessionId, teamA, teamB, scoreA, scoreB, teamAPlayers, teamBPlayers }) {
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
      return data;
    },

    async clearLiveGame(sessionId) {
      if (!sessionId) return;
      const { error } = await supabase
        .from('opengym_live_games')
        .delete()
        .eq('session_id', sessionId);
      if (error) throw error;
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

    async listScorers() {
      const { data, error } = await supabase
        .from('opengym_scorers')
        .select('player_phone, created_at')
        .order('created_at', { ascending: true });
      if (error) throw error;
      return data || [];
    },

    async addScorer(playerPhone) {
      const normPhone = normalizePhone(playerPhone);
      if (normPhone.length < 10) {
        throw new Error('Select a valid player to add as a scorer.');
      }
      const { data: sessData } = await supabase.auth.getSession();
      const addedBy = sessData?.session?.user?.id || null;
      const { error } = await supabase
        .from('opengym_scorers')
        .upsert(
          { player_phone: normPhone, added_by: addedBy },
          { onConflict: 'player_phone', ignoreDuplicates: true }
        );
      if (error) throw error;
    },

    async removeScorer(playerPhone) {
      const normPhone = normalizePhone(playerPhone);
      const { error } = await supabase
        .from('opengym_scorers')
        .delete()
        .eq('player_phone', normPhone);
      if (error) throw error;
    },
  };
}
