import { supabase } from './supabaseClient';
import {
  DEFAULT_EVENT_TIME,
  DEFAULT_INTERMEDIATE_CAP,
  DEFAULT_LOCATION,
  DEFAULT_PITY_TICKETS_GAIN,
  FIRST_SESSION_DATE,
  hasSessionHappened,
  isClinicAttendanceStatus,
  normalizePhone,
  runWeightedIntermediateLottery,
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

    async requestIntermediatePromotion(note = '') {
      const { data, error } = await supabase.rpc('request_intermediate_promotion', {
        p_note: note || '',
      });
      if (error) throw error;
      return data;
    },

    async reviewPromotionRequest(requestId, action, note = '') {
      const { data, error } = await supabase.rpc('review_promotion_request', {
        p_request_id: requestId,
        p_action: action,
        p_note: note || '',
      });
      if (error) throw error;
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

    async submitPublicSignup(sessionId, name, phone, asSpectator = false) {
      const { data, error } = await supabase.rpc('submit_clinic_signup', {
        p_session_id: sessionId,
        p_name: name,
        p_phone: phone,
        p_as_spectator: Boolean(asSpectator),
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
      ] = await Promise.all([
          supabase
            .from('clinic_sessions')
            .select('*')
            .order('session_date', { ascending: false })
            .order('created_at', { ascending: false }),
          supabase
            .from('players')
            .select('phone, name, skill_level, preferred_position, late_withdrawal_warnings, updated_at')
            .order('name', { ascending: true }),
          supabase
            .from('clinic_player_profiles')
            .select('player_phone, extra_tickets, consecutive_losses, notes, updated_at'),
          supabase
            .from('clinic_signups')
            .select('id, session_id, player_phone, group_id, is_guaranteed, status, waitlist_order, lottery_weight, previous_extra_tickets, withdrawn_at, created_at')
            .order('created_at', { ascending: true }),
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
        ]);

      if (sessionsRes.error) throw sessionsRes.error;
      if (playersRes.error) throw playersRes.error;
      if (profilesRes.error) throw profilesRes.error;
      if (allSignupsRes.error) throw allSignupsRes.error;
      if (profileNotesRes.error) throw profileNotesRes.error;
      if (promoReqRes.error) throw promoReqRes.error;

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

      const players = (playersRes.data || []).map((p) => {
        const prof = profilesByPhone[p.phone] || {};
        return {
          phone: p.phone,
          name: p.name,
          skill_level: p.skill_level || 'Beginner',
          preferred_position: p.preferred_position || null,
          late_withdrawal_warnings: p.late_withdrawal_warnings ?? 0,
          updated_at: p.updated_at,
          extra_tickets: prof.extra_tickets ?? 0,
          consecutive_losses: prof.consecutive_losses ?? 0,
          notes: prof.notes ?? '',
          attendance_count: attendanceByPhone[p.phone] || 0,
          clinic_history: historyByPhone[p.phone] || [],
          profile_notes: notesByPhone[p.phone] || [],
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

      return { sessions, activeSession, players, signups, promotionRequests };
    },

    async createNewSession({
      title,
      level,
      sessionDate,
      eventTime,
      location,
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

      const { data, error } = await supabase
        .from('clinic_sessions')
        .insert({
          title: title || `${level} Clinic`,
          level: level || 'Beginner',
          session_date: sessionDate || FIRST_SESSION_DATE,
          event_time: eventTime || DEFAULT_EVENT_TIME,
          location: location || DEFAULT_LOCATION,
          is_open: Boolean(isOpen),
          is_active: true,
          intermediate_slot_cap: Number(intermediateSlotCap ?? DEFAULT_INTERMEDIATE_CAP),
          pity_tickets_gain: Number(pityTicketsGain ?? DEFAULT_PITY_TICKETS_GAIN),
          signup_opens_at: signupOpensAt || null,
          signup_closes_at: signupClosesAt || null,
          host_phone: resolvedHostPhone || null,
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async setActiveSession(sessionId) {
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
    },

    async updateSession(sessionId, patch) {
      const { error } = await supabase
        .from('clinic_sessions')
        .update(patch)
        .eq('id', sessionId);
      if (error) throw error;
    },

    async deleteSession(sessionId) {
      const { error } = await supabase
        .from('clinic_sessions')
        .delete()
        .eq('id', sessionId);
      if (error) throw error;
    },

    async addManualSignup(sessionId, { name, phone, skillLevel, status }) {
      const cleanPhone = normalizePhone(phone);
      const cleanName = String(name || '').trim();
      if (!cleanName || cleanPhone.length < 10) {
        throw new Error('Valid name and 10-digit phone number required.');
      }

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
            status: status || 'confirmed',
            withdrawn_at: null,
          },
          { onConflict: 'session_id,player_phone' }
        );
      if (signupErr) throw signupErr;
    },

    async updateSignupStatus(signupId, status, waitlistOrder = null) {
      const { error } = await supabase
        .from('clinic_signups')
        .update({ status, waitlist_order: waitlistOrder })
        .eq('id', signupId);
      if (error) throw error;
    },

    async removeSignup(signupId) {
      const { error } = await supabase
        .from('clinic_signups')
        .delete()
        .eq('id', signupId);
      if (error) throw error;
    },

    async toggleLotteryGuaranteed(sessionId, { signupId, groupId, isGuaranteed }) {
      const query = supabase
        .from('clinic_signups')
        .update({ is_guaranteed: Boolean(isGuaranteed) })
        .eq('session_id', sessionId);
      const { error } = groupId
        ? await query.eq('group_id', groupId)
        : await query.eq('id', signupId);
      if (error) throw error;
    },

    async runIntermediateLottery(sessionId, cap, pityGain) {
      const [{ data: session, error: sessErr }, { data: signups, error: sigErr }] =
        await Promise.all([
          supabase.from('clinic_sessions').select('*').eq('id', sessionId).single(),
          supabase
            .from('clinic_signups')
            .select('id, player_phone, group_id, is_guaranteed, status')
            .eq('session_id', sessionId)
            .is('withdrawn_at', null),
        ]);
      if (sessErr) throw sessErr;
      if (sigErr) throw sigErr;

      const alreadySelectedCount = (signups || []).filter((s) => s.status === 'selected').length;
      const effectiveCap = Number(cap ?? session.intermediate_slot_cap ?? DEFAULT_INTERMEDIATE_CAP);
      const availableSlots = Math.max(0, effectiveCap - alreadySelectedCount);
      const gain = Math.max(0, Number(pityGain ?? session.pity_tickets_gain ?? DEFAULT_PITY_TICKETS_GAIN));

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

      const { error: updErr } = await supabase
        .from('clinic_sessions')
        .update({
          lottery_drawn_at: now,
          is_open: false,
          intermediate_slot_cap: effectiveCap,
          pity_tickets_gain: gain,
        })
        .eq('id', sessionId);
      if (updErr) throw updErr;

      return { selectedCount: selected.length, waitlistedCount: waitlisted.length };
    },

    async resetIntermediateLottery(sessionId) {
      const { data: signups, error: sigErr } = await supabase
        .from('clinic_signups')
        .select('id, player_phone, status, previous_extra_tickets')
        .eq('session_id', sessionId)
        .in('status', ['selected', 'waitlisted']);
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

      const { error: updErr } = await supabase
        .from('clinic_sessions')
        .update({ lottery_drawn_at: null })
        .eq('id', sessionId);
      if (updErr) throw updErr;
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

      return data;
    },

    async updatePlayer(phone, { name, skillLevel }) {
      const patch = { updated_at: new Date().toISOString() };
      if (name !== undefined) patch.name = String(name).trim();
      if (skillLevel !== undefined) patch.skill_level = skillLevel;

      const { error } = await supabase
        .from('players')
        .update(patch)
        .eq('phone', phone);
      if (error) throw error;
    },

    async updatePlayerProfile(phone, { extraTickets, notes }) {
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
    },

    async deletePlayer(phone) {
      const { error } = await supabase
        .from('players')
        .delete()
        .eq('phone', phone);
      if (error) throw error;
    },

    async addPlayerProfileNote(phone, note) {
      const text = String(note || '').trim();
      if (!text) throw new Error('Please enter a note.');
      const { data: adminRow } = await supabase
        .from('clinic_admins')
        .select('name, email')
        .limit(1)
        .maybeSingle();
      const { error } = await supabase.from('player_profile_notes').insert({
        player_phone: phone,
        author_name: adminRow?.name || null,
        author_email: adminRow?.email || null,
        note: text,
      });
      if (error) throw error;
    },

    async deletePlayerProfileNote(noteId) {
      const { error } = await supabase
        .from('player_profile_notes')
        .delete()
        .eq('id', noteId);
      if (error) throw error;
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
      return data;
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
            'Requested promotion to Intermediate' +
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
                ? `Promoted to Intermediate${r.reviewed_by_name ? ` by ${r.reviewed_by_name}` : ''}${
                    r.admin_response ? ` — "${r.admin_response}"` : ''
                  }`
                : `Promotion request responded${r.reviewed_by_name ? ` by ${r.reviewed_by_name}` : ''}${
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
  };
}
