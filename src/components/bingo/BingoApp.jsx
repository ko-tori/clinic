import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Trophy, ShieldCheck, Info, X, CheckCircle2,
  RefreshCw, Download, Sparkles, Lock,
  Award, User, Plus, Search, Flame, AlertCircle,
  Activity, RotateCcw, Clock, Users, Filter, ArrowLeft,
  ChevronRight, ChevronLeft, ListChecks, Trash2
} from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { formatSessionDate } from '../../lib/clinicAlgorithms';
import { confirmDialog } from '../../lib/confirmDialog';
import CcucLogo from '../CcucLogo';

const WINNING_LINES = [
  [0, 1, 2, 3, 4], [5, 6, 7, 8, 9], [10, 11, 12, 13, 14], [15, 16, 17, 18, 19], [20, 21, 22, 23, 24],
  [0, 5, 10, 15, 20], [1, 6, 11, 16, 21], [2, 7, 12, 17, 22], [3, 8, 13, 18, 23], [4, 9, 14, 19, 24],
  [0, 6, 12, 18, 24], [4, 8, 12, 16, 20]
];

const SKILL_RULES = {
  Intermediate: {
    headline: 'Intermediate Marking Rules',
    instruction:
      'Intermediate players must keep the ball in play. Intermediate players will be subbed out if they make mistakes. Do not mark a square if you made a mistake.'
  }
};

const normalizePhone = (phone) => {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) {
    return digits.slice(1);
  }
  return digits;
};

function formatRelativeTime(dateStr) {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  const now = new Date();
  const diffSec = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatFullTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit'
  });
}

function evaluateCard(squares) {
  if (!squares || squares.length !== 25) return { bingoCount: 0, isCoverall: false, winningIndices: new Set() };
  const winningIndices = new Set();
  let bingoCount = 0;

  for (const line of WINNING_LINES) {
    if (line.every((idx) => squares[idx]?.marked)) {
      bingoCount++;
      line.forEach((idx) => winningIndices.add(idx));
    }
  }
  const isCoverall = squares.every((sq) => sq?.marked);
  return { bingoCount, isCoverall, winningIndices };
}

function generateBoard(actionsPool, skillLevel) {
  const filtered = actionsPool.filter((a) => a.level === skillLevel);
  if (filtered.length < 24) return null;

  const shuffled = [...filtered].sort(() => Math.random() - 0.5);
  const chosen = shuffled.slice(0, 24);
  const board = [];
  let actionIdx = 0;

  for (let i = 0; i < 25; i++) {
    if (i === 12) {
      board.push({
        id: 'FREE',
        title: 'FREE SPACE',
        category: 'Court Bonus',
        description: 'Center court bonus square! Automatically marked for every player.',
        marked: true,
        isFree: true
      });
    } else {
      const act = chosen[actionIdx++];
      board.push({
        id: act.id,
        title: act.title,
        category: act.category,
        description: act.description,
        marked: false,
        isFree: false
      });
    }
  }
  return board;
}

export default function App({
  isClinicRunning = false,
  clinicSession = null,
  onNavigate,
  routeHref,
} = {}) {
  const isReadOnly = !isClinicRunning;
  const [view, setView] = useState('player'); // 'player' | 'admin'
  const [adminTab, setAdminTab] = useState('roster'); // 'roster' | 'feed' | 'actions'
  const [rosterPage, setRosterPage] = useState(1);
  const [feedPage, setFeedPage] = useState(1);
  const [actionsSearch, setActionsSearch] = useState('');
  const [actionsLevelFilter, setActionsLevelFilter] = useState('all'); // 'all' | 'Beginner' | 'Intermediate'
  const [deletingActionId, setDeletingActionId] = useState(null);
  const PAGE_SIZE = 20;
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminAuthError, setAdminAuthError] = useState('');
  const [adminAuthLoading, setAdminAuthLoading] = useState(false);

  const [players, setPlayers] = useState([]);
  const [activePlayerRecord, setActivePlayerRecord] = useState(null);
  const [actions, setActions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState('');

  // Player Login State
  const [loginName, setLoginName] = useState('');
  const [loginPhone, setLoginPhone] = useState('');
  const [loginError, setLoginError] = useState('');
  const [activePlayerPhone, setActivePlayerPhone] = useState(() => localStorage.getItem('vb_active_phone') || '');

  // Modal & Admin Form State
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [inspectedPlayer, setInspectedPlayer] = useState(null);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newLevel, setNewLevel] = useState('Beginner');
  const [bulkInput, setBulkInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [savingLevelFor, setSavingLevelFor] = useState(null);

  // Custom Action State
  const [actLevel, setActLevel] = useState('Beginner');
  const [actCategory, setActCategory] = useState('Serving & Receive');
  const [actTitle, setActTitle] = useState('');
  const [actDesc, setActDesc] = useState('');

  // Action Feed State
  const [liveEvents, setLiveEvents] = useState([]);
  const [feedSearch, setFeedSearch] = useState('');
  const [feedActionFilter, setFeedActionFilter] = useState('all'); // 'all' | 'marked' | 'unmarked'
  const [feedLevelFilter, setFeedLevelFilter] = useState('all'); // 'all' | 'Beginner' | 'Intermediate'
  const [, setTimeTick] = useState(0);

  const channelRef = useRef(null);

  // Auto-refresh relative timestamps every 30 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeTick((t) => t + 1);
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // Check existing Supabase Auth session (both admin + authenticated player) on mount
  const [authSession, setAuthSession] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function checkAuth() {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      const sess = data?.session || null;
      setAuthSession(sess);
      if (sess?.user) {
        const [
          { data: bingoAdminRow },
          { data: clinicAdminRow },
          { data: hostedRows },
          { data: bingoRow },
        ] = await Promise.all([
          supabase.from('bingo_admins').select('user_id').limit(1).maybeSingle(),
          supabase.from('clinic_admins').select('user_id').limit(1).maybeSingle(),
          supabase.from('clinic_sessions').select('id').limit(1),
          supabase.rpc('bingo_player_login', { p_phone: '' }),
        ]);
        if (!mounted) return;
        const isHost = Array.isArray(hostedRows) && hostedRows.length > 0;
        if (bingoAdminRow || clinicAdminRow || isHost) {
          setAdminUnlocked(true);
        }
        if (bingoRow) {
          setActivePlayerRecord(bingoRow);
          setActivePlayerPhone(bingoRow.phone);
        }
      } else {
        setActivePlayerRecord(null);
        setActivePlayerPhone('');
      }
      setAuthChecked(true);
    }
    checkAuth();
    return () => {
      mounted = false;
    };
  }, []);

  // Initial Load & Realtime Subscriptions (re-runs when admin signs in)
  useEffect(() => {
    let isMounted = true;

    const flattenBingoRow = (row) => ({
      phone: row.player_phone,
      name: row.player?.name || row.name || '',
      skill_level: row.skill_level || 'Beginner',
      active_card: row.active_card ?? null,
      bingos: row.bingos ?? 0,
      coveralls: row.coveralls ?? 0,
      total_points: row.total_points ?? 0,
      updated_at: row.updated_at
    });

    async function fetchInitialData() {
      setLoading(true);
      const requests = [supabase.from('actions').select('*')];
      if (adminUnlocked) {
        requests.push(
          supabase
            .from('bingo_players')
            .select('player_phone, active_card, bingos, coveralls, total_points, updated_at')
            .order('total_points', { ascending: false }),
          supabase.from('players').select('phone, name, skill_level')
        );
      }

      const [actionsRes, bingoRes, basePlayersRes] = await Promise.all(requests);

      if (!isMounted) return;

      if (adminUnlocked) {
        if (bingoRes?.error) {
          setDbError(`Supabase error (bingo_players): ${bingoRes.error.message}`);
        } else if (basePlayersRes?.error) {
          setDbError(`Supabase error (players): ${basePlayersRes.error.message}`);
        } else {
          const playersByPhone = Object.fromEntries(
            (basePlayersRes?.data || []).map((p) => [p.phone, p])
          );
          setPlayers(
            (bingoRes?.data || []).map((row) =>
              flattenBingoRow({
                ...row,
                name: playersByPhone[row.player_phone]?.name || '',
                skill_level: playersByPhone[row.player_phone]?.skill_level || 'Beginner'
              })
            )
          );
        }
      }

      if (actionsRes.error) {
        setDbError(`Supabase error (actions): ${actionsRes.error.message}`);
      } else {
        setActions(
          (actionsRes.data || []).map((row) => ({
            id: row.id,
            level: row.skill_level,
            category: row.category,
            title: row.title,
            description: row.description
          }))
        );
      }
      setLoading(false);
    }

    fetchInitialData();

    const channel = supabase
      .channel('volleyball-bingo-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bingo_players' },
        async (payload) => {
          if (payload.eventType === 'DELETE') {
            setPlayers((prev) => prev.filter((p) => p.phone !== payload.old.player_phone));
            return;
          }
          const row = payload.new;
          if (payload.eventType === 'INSERT') {
            const { data: basePlayer } = await supabase
              .from('players')
              .select('phone, name, skill_level')
              .eq('phone', row.player_phone)
              .maybeSingle();
            if (!isMounted) return;
            const merged = flattenBingoRow({
              ...row,
              player: basePlayer,
              skill_level: basePlayer?.skill_level || 'Beginner'
            });
            setPlayers((prev) => [...prev.filter((p) => p.phone !== merged.phone), merged]);
          } else if (payload.eventType === 'UPDATE') {
            setPlayers((prev) =>
              prev.map((p) =>
                p.phone === row.player_phone
                  ? {
                      ...p,
                      active_card: row.active_card,
                      bingos: row.bingos,
                      coveralls: row.coveralls,
                      total_points: row.total_points,
                      updated_at: row.updated_at
                    }
                  : p
              )
            );
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'players' },
        (payload) => {
          if (payload.eventType === 'UPDATE') {
            setPlayers((prev) =>
              prev.map((p) =>
                p.phone === payload.new.phone
                  ? {
                      ...p,
                      name: payload.new.name,
                      skill_level: payload.new.skill_level || p.skill_level
                    }
                  : p
              )
            );
          } else if (payload.eventType === 'DELETE') {
            setPlayers((prev) => prev.filter((p) => p.phone !== payload.old.phone));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'actions' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const row = payload.new;
            setActions((prev) => [
              ...prev.filter((a) => a.id !== row.id),
              {
                id: row.id,
                level: row.skill_level,
                category: row.category,
                title: row.title,
                description: row.description
              }
            ]);
          } else if (payload.eventType === 'UPDATE') {
            const row = payload.new;
            setActions((prev) =>
              prev.map((a) =>
                a.id === row.id
                  ? {
                    id: row.id,
                    level: row.skill_level,
                    category: row.category,
                    title: row.title,
                    description: row.description
                  }
                  : a
              )
            );
          } else if (payload.eventType === 'DELETE') {
            setActions((prev) => prev.filter((a) => a.id !== payload.old.id));
          }
        }
      )
      .on(
        'broadcast',
        { event: 'player_action' },
        ({ payload }) => {
          if (payload && payload.id) {
            setLiveEvents((prev) => {
              if (prev.some((e) => e.id === payload.id)) return prev;
              return [payload, ...prev];
            });
          }
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      isMounted = false;
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [adminUnlocked]);

  const currentPlayer = useMemo(
    () => players.find((p) => p.phone === activePlayerPhone) || activePlayerRecord || null,
    [players, activePlayerPhone, activePlayerRecord]
  );

  const activeSkillRule = useMemo(() => {
    if (!currentPlayer) return null;
    return SKILL_RULES[currentPlayer.skill_level] || SKILL_RULES.Beginner;
  }, [currentPlayer]);

  // Player Login Handler (uses SECURITY DEFINER RPC so RLS stays enforced on bingo_players)
  const handlePlayerLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    const norm = normalizePhone(loginPhone);
    if (!norm) {
      setLoginError('Please enter a valid phone number.');
      return;
    }
    const { data: found, error } = await supabase.rpc('bingo_player_login', { p_phone: norm });
    if (error) {
      setLoginError(error.message || 'Unable to verify phone number.');
      return;
    }
    if (!found) {
      setLoginError('Phone number not found in the preregistered roster. Ask your organizer to register you.');
      return;
    }
    if (loginName.trim() && found.name.toLowerCase() !== loginName.trim().toLowerCase()) {
      setLoginError(`That phone number is registered under "${found.name}". Please check your name or phone.`);
      return;
    }
    setActivePlayerRecord(found);
    setActivePlayerPhone(found.phone);
    localStorage.setItem('vb_active_phone', found.phone);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setAuthSession(null);
    setAdminUnlocked(false);
    setActivePlayerPhone('');
    setActivePlayerRecord(null);
    localStorage.removeItem('vb_active_phone');
    setLoginName('');
    setLoginPhone('');
  };

  // Admin Supabase Auth Login / Logout
  const handleAdminSignIn = async (e) => {
    e.preventDefault();
    setAdminAuthError('');
    setAdminAuthLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: adminEmail.trim(),
        password: adminPassword
      });
      if (error) throw error;

      const [{ data: bingoAdminRow }, { data: clinicAdminRow }, { data: hostedRows }] =
        await Promise.all([
          supabase.from('bingo_admins').select('user_id').limit(1).maybeSingle(),
          supabase.from('clinic_admins').select('user_id').limit(1).maybeSingle(),
          supabase.from('clinic_sessions').select('id').limit(1),
        ]);

      const isHost = Array.isArray(hostedRows) && hostedRows.length > 0;
      if (!bingoAdminRow && !clinicAdminRow && !isHost) {
        await supabase.auth.signOut();
        throw new Error(
          'This account is not authorized as a Bingo/Clinic admin or host.'
        );
      }
      setAdminUnlocked(true);
      setAdminPassword('');
    } catch (err) {
      setAdminAuthError(err.message || 'Invalid credentials.');
    } finally {
      setAdminAuthLoading(false);
    }
  };

  const handleAdminSignOut = async () => {
    await supabase.auth.signOut();
    setAdminUnlocked(false);
    setPlayers([]);
  };

  // Deal initial card OR claim completed Bingo/Coverall for a new card
  const handleDealOrClaimCard = async () => {
    if (isReadOnly || !currentPlayer) return;

    const hasCard = Array.isArray(currentPlayer.active_card) && currentPlayer.active_card.length === 25;
    const { bingoCount, isCoverall } = hasCard
      ? evaluateCard(currentPlayer.active_card)
      : { bingoCount: 0, isCoverall: false };

    if (hasCard && bingoCount === 0 && !isCoverall) {
      return;
    }

    const newBoard = generateBoard(actions, currentPlayer.skill_level);
    if (!newBoard) {
      setDbError(
        `Not enough "${currentPlayer.skill_level}" actions in Supabase (need at least 24). Please seed the actions table.`
      );
      return;
    }

    // Preserve existing action logs across card regeneration
    if (Array.isArray(currentPlayer.active_card?.[12]?.actionLog)) {
      newBoard[12].actionLog = currentPlayer.active_card[12].actionLog;
    }

    const earnedBingos = hasCard ? (bingoCount > 0 ? 1 : 0) : 0;
    const earnedCoveralls = hasCard ? (isCoverall ? 1 : 0) : 0;
    const pointsAdded = isCoverall ? 1000 : bingoCount > 0 ? 100 : 0;

    const updatedFields = {
      active_card: newBoard,
      bingos: (currentPlayer.bingos || 0) + earnedBingos,
      coveralls: (currentPlayer.coveralls || 0) + earnedCoveralls,
      total_points: (currentPlayer.total_points || 0) + pointsAdded,
      updated_at: new Date().toISOString()
    };

    setActivePlayerRecord((prev) =>
      prev && prev.phone === currentPlayer.phone ? { ...prev, ...updatedFields } : prev
    );
    setPlayers((prev) =>
      prev.map((p) => (p.phone === currentPlayer.phone ? { ...p, ...updatedFields } : p))
    );

    const { error } = await supabase.rpc('bingo_player_update_card', {
      p_phone: currentPlayer.phone,
      p_active_card: newBoard,
      p_bingos: updatedFields.bingos,
      p_coveralls: updatedFields.coveralls,
      p_total_points: updatedFields.total_points
    });

    if (error) setDbError(error.message);
  };

  // Toggle Square on Player's Card (triggered ONLY from inside details popup)
  const handleToggleSquare = async (index) => {
    if (isReadOnly || !currentPlayer || !currentPlayer.active_card) return;
    if (index === 12) return; // Free space cannot be toggled

    const targetSquare = currentPlayer.active_card[index];
    if (!targetSquare) return;

    const newMarkedState = !targetSquare.marked;
    const actionEvent = {
      id: `act_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      playerName: currentPlayer.name,
      playerPhone: currentPlayer.phone,
      skillLevel: currentPlayer.skill_level,
      squareIndex: index,
      squareId: targetSquare.id,
      squareTitle: targetSquare.title,
      category: targetSquare.category,
      action: newMarkedState ? 'marked' : 'unmarked',
      timestamp: new Date().toISOString()
    };

    const existingLogs = Array.isArray(currentPlayer.active_card[12]?.actionLog)
      ? currentPlayer.active_card[12].actionLog
      : [];
    const updatedLogs = [actionEvent, ...existingLogs];

    const updatedCard = currentPlayer.active_card.map((sq, idx) => {
      if (idx === index) {
        const sqHistory = Array.isArray(sq.history) ? sq.history : [];
        return {
          ...sq,
          marked: newMarkedState,
          history: [actionEvent, ...sqHistory]
        };
      }
      if (idx === 12) {
        return {
          ...sq,
          actionLog: updatedLogs
        };
      }
      return sq;
    });

    setLiveEvents((prev) => [actionEvent, ...prev]);

    setActivePlayerRecord((prev) =>
      prev && prev.phone === currentPlayer.phone ? { ...prev, active_card: updatedCard } : prev
    );
    setPlayers((prev) =>
      prev.map((p) => (p.phone === currentPlayer.phone ? { ...p, active_card: updatedCard } : p))
    );

    if (channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'player_action',
        payload: actionEvent
      });
    }

    const { error } = await supabase.rpc('bingo_player_update_card', {
      p_phone: currentPlayer.phone,
      p_active_card: updatedCard
    });

    if (error) setDbError(error.message);
  };

  // Admin: Register Single Player
  const handleRegisterPlayer = async (e) => {
    e.preventDefault();
    const norm = normalizePhone(newPhone);
    if (!newName.trim() || !norm) return;

    const now = new Date().toISOString();
    const { error: baseErr } = await supabase
      .from('players')
      .upsert(
        { phone: norm, name: newName.trim(), skill_level: newLevel, updated_at: now },
        { onConflict: 'phone' }
      );
    if (baseErr) {
      setDbError(baseErr.message);
      return;
    }

    const bingoPayload = {
      player_phone: norm,
      active_card: null,
      bingos: 0,
      coveralls: 0,
      total_points: 0,
      updated_at: now
    };

    const { error } = await supabase
      .from('bingo_players')
      .upsert(bingoPayload, { onConflict: 'player_phone' });
    if (error) {
      setDbError(error.message);
    } else {
      setNewName('');
      setNewPhone('');
    }
  };

  // Admin: Update Existing Player Skill Level
  const handleUpdatePlayerLevel = async (phone, updatedLevel) => {
    setSavingLevelFor(phone);
    setPlayers((prev) =>
      prev.map((p) => (p.phone === phone ? { ...p, skill_level: updatedLevel } : p))
    );

    const { error } = await supabase
      .from('players')
      .update({ skill_level: updatedLevel, updated_at: new Date().toISOString() })
      .eq('phone', phone);

    if (error) {
      setDbError(error.message);
    }
    setSavingLevelFor(null);
  };

  // Admin: Bulk Paste Roster (Name, Phone, SkillLevel)
  const handleBulkImport = async () => {
    const lines = bulkInput
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const now = new Date().toISOString();
    const baseRows = [];
    const bingoRows = [];
    for (const line of lines) {
      const parts = line.split(',').map((s) => s.trim());
      if (parts.length >= 2) {
        const norm = normalizePhone(parts[1]);
        const lvl = parts[2]?.toLowerCase().startsWith('int') ? 'Intermediate' : 'Beginner';
        if (parts[0] && norm) {
          baseRows.push({
            phone: norm,
            name: parts[0],
            skill_level: lvl,
            updated_at: now
          });
          bingoRows.push({
            player_phone: norm,
            active_card: null,
            bingos: 0,
            coveralls: 0,
            total_points: 0,
            updated_at: now
          });
        }
      }
    }

    if (baseRows.length > 0) {
      const { error: baseErr } = await supabase
        .from('players')
        .upsert(baseRows, { onConflict: 'phone' });
      if (baseErr) {
        setDbError(baseErr.message);
        return;
      }
      const { error } = await supabase
        .from('bingo_players')
        .upsert(bingoRows, { onConflict: 'player_phone' });
      if (error) setDbError(error.message);
      else setBulkInput('');
    }
  };

  // Admin: Add Custom Action
  const handleAddCustomAction = async (e) => {
    e.preventDefault();
    if (!actTitle.trim() || !actDesc.trim()) return;
    const newAct = {
      id: `custom_${Date.now()}`,
      skill_level: actLevel,
      category: actCategory,
      title: actTitle.trim(),
      description: actDesc.trim()
    };
    const { error } = await supabase.from('actions').insert(newAct);
    if (error) setDbError(error.message);
    else {
      setActTitle('');
      setActDesc('');
    }
  };

  // Admin: Delete Bingo Action
  const handleDeleteAction = async (act) => {
    const ok = await confirmDialog({
      title: 'Delete Bingo Action?',
      message: `Remove "${act.title}" (${act.level}) from the Bingo actions pool?`,
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;
    setDeletingActionId(act.id);
    const { error } = await supabase.from('actions').delete().eq('id', act.id);
    if (error) {
      setDbError(error.message);
    } else {
      setActions((prev) => prev.filter((a) => a.id !== act.id));
    }
    setDeletingActionId(null);
  };

  // Admin: Export CSV
  const handleExportCSV = () => {
    const headers = ['Name', 'Phone', 'Skill Level', 'Bingos', 'Coveralls', 'Total Points', 'Squares Marked'];
    const rows = players.map((p) => {
      const markedCount = Array.isArray(p.active_card)
        ? p.active_card.filter((s) => s.marked).length
        : 0;
      return [
        `"${p.name}"`,
        p.phone,
        p.skill_level,
        p.bingos || 0,
        p.coveralls || 0,
        p.total_points || 0,
        `${markedCount}/25`
      ].join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `volleyball-bingo-scores-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  // Aggregated Action Feed (All Marked & Unmarked Actions Across Clinic)
  const actionFeed = useMemo(() => {
    const events = [];
    const seenIds = new Set();

    // 1. Incorporate live broadcast events
    for (const ev of liveEvents) {
      if (ev && ev.id && !seenIds.has(ev.id)) {
        seenIds.add(ev.id);
        events.push(ev);
      }
    }

    // 2. Scan all player active cards for logged actions
    for (const p of players) {
      if (!Array.isArray(p.active_card) || p.active_card.length !== 25) continue;

      // Card-level action log on Free Space (index 12)
      const cardLogs = p.active_card[12]?.actionLog;
      if (Array.isArray(cardLogs)) {
        for (const ev of cardLogs) {
          if (ev && ev.id && !seenIds.has(ev.id)) {
            seenIds.add(ev.id);
            events.push(ev);
          }
        }
      }

      // Individual square history arrays
      p.active_card.forEach((sq) => {
        if (Array.isArray(sq.history)) {
          for (const ev of sq.history) {
            if (ev && ev.id && !seenIds.has(ev.id)) {
              seenIds.add(ev.id);
              events.push(ev);
            }
          }
        }
      });

      // Baseline synthesis for squares marked before action logging feature
      p.active_card.forEach((sq, idx) => {
        if (sq.marked && !sq.isFree) {
          const syntheticId = `baseline_${p.phone}_${sq.id || idx}`;
          const alreadyLogged = events.some(
            (e) => e.playerPhone === p.phone && (e.squareTitle === sq.title || e.squareId === sq.id)
          );
          if (!alreadyLogged && !seenIds.has(syntheticId)) {
            seenIds.add(syntheticId);
            events.push({
              id: syntheticId,
              playerName: p.name,
              playerPhone: p.phone,
              skillLevel: p.skill_level,
              squareIndex: idx,
              squareId: sq.id,
              squareTitle: sq.title,
              category: sq.category,
              action: 'marked',
              timestamp: p.updated_at || new Date().toISOString(),
              isBaseline: true
            });
          }
        }
      });
    }

    // Sort reverse-chronologically (newest first)
    return events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [players, liveEvents]);

  // Feed Statistics
  const feedStats = useMemo(() => {
    let markedCount = 0;
    let unmarkedCount = 0;
    const uniquePlayers = new Set();
    for (const item of actionFeed) {
      if (item.action === 'marked') markedCount++;
      else if (item.action === 'unmarked') unmarkedCount++;
      if (item.playerPhone) uniquePlayers.add(item.playerPhone);
    }
    return {
      total: actionFeed.length,
      marked: markedCount,
      unmarked: unmarkedCount,
      uniquePlayersCount: uniquePlayers.size
    };
  }, [actionFeed]);

  // Filtered Feed Items
  const filteredFeed = useMemo(() => {
    const q = feedSearch.trim().toLowerCase();
    return actionFeed.filter((item) => {
      if (feedActionFilter !== 'all' && item.action !== feedActionFilter) return false;
      if (feedLevelFilter !== 'all' && item.skillLevel !== feedLevelFilter) return false;
      if (q) {
        const matchName = item.playerName?.toLowerCase().includes(q);
        const matchPhone = item.playerPhone?.includes(q);
        const matchTitle = item.squareTitle?.toLowerCase().includes(q);
        const matchCat = item.category?.toLowerCase().includes(q);
        if (!matchName && !matchPhone && !matchTitle && !matchCat) return false;
      }
      return true;
    });
  }, [actionFeed, feedSearch, feedActionFilter, feedLevelFilter]);

  // Export Action Feed to CSV
  const handleExportFeedCSV = () => {
    const headers = ['Timestamp', 'Player Name', 'Phone', 'Skill Level', 'Action', 'Square Title', 'Category'];
    const rows = filteredFeed.map((item) =>
      [
        `"${item.timestamp}"`,
        `"${item.playerName}"`,
        `"${item.playerPhone}"`,
        `"${item.skillLevel}"`,
        `"${item.action.toUpperCase()}"`,
        `"${(item.squareTitle || '').replace(/"/g, '""')}"`,
        `"${(item.category || '').replace(/"/g, '""')}"`
      ].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `volleyball-bingo-actions-feed-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const cardStatus = useMemo(() => {
    if (!currentPlayer?.active_card) return { bingoCount: 0, isCoverall: false, winningIndices: new Set() };
    return evaluateCard(currentPlayer.active_card);
  }, [currentPlayer]);

  const canRequestNewCard =
    currentPlayer &&
    (!currentPlayer.active_card || cardStatus.bingoCount > 0 || cardStatus.isCoverall);

  const sortedLeaderboard = useMemo(() => {
    const qLower = searchQuery.toLowerCase();
    const qDigits = normalizePhone(searchQuery);
    return [...players]
      .filter(
        (p) =>
          p.name.toLowerCase().includes(qLower) ||
          (qDigits && p.phone.includes(qDigits))
      )
      .sort((a, b) => (b.total_points || 0) - (a.total_points || 0));
  }, [players, searchQuery]);

  // Reset pagination when filters change
  useEffect(() => {
    setRosterPage(1);
  }, [searchQuery]);

  useEffect(() => {
    setFeedPage(1);
  }, [feedSearch, feedActionFilter, feedLevelFilter]);

  const rosterTotalPages = Math.max(1, Math.ceil(sortedLeaderboard.length / PAGE_SIZE));
  const safeRosterPage = Math.min(rosterPage, rosterTotalPages);
  const paginatedRoster = useMemo(() => {
    const start = (safeRosterPage - 1) * PAGE_SIZE;
    return sortedLeaderboard.slice(start, start + PAGE_SIZE);
  }, [sortedLeaderboard, safeRosterPage]);

  const feedTotalPages = Math.max(1, Math.ceil(filteredFeed.length / PAGE_SIZE));
  const safeFeedPage = Math.min(feedPage, feedTotalPages);
  const paginatedFeed = useMemo(() => {
    const start = (safeFeedPage - 1) * PAGE_SIZE;
    return filteredFeed.slice(start, start + PAGE_SIZE);
  }, [filteredFeed, safeFeedPage]);

  const filteredActions = useMemo(() => {
    const q = actionsSearch.trim().toLowerCase();
    return actions.filter((a) => {
      if (actionsLevelFilter !== 'all' && a.level !== actionsLevelFilter) return false;
      if (q) {
        const hay = `${a.title || ''} ${a.description || ''} ${a.category || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [actions, actionsSearch, actionsLevelFilter]);

  const [headerHidden, setHeaderHidden] = useState(false);

  useEffect(() => {
    let lastY = window.scrollY || 0;
    const onScroll = () => {
      const y = window.scrollY || 0;
      if (y <= 16) {
        setHeaderHidden(false);
        lastY = y;
        return;
      }
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (maxScroll > 0 && y >= maxScroll - 8) {
        lastY = y;
        return;
      }
      const delta = y - lastY;
      if (Math.abs(delta) < 8) return;
      if (delta > 0 && y > 64) {
        setHeaderHidden(true);
      } else if (delta < 0) {
        setHeaderHidden(false);
      }
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100 font-sans pb-safe flex flex-col">
      <div
        aria-hidden="true"
        className="sm:hidden fixed top-0 inset-x-0 z-40 pt-safe bg-slate-950/90 backdrop-blur pointer-events-none"
      />
      {/* Top Breadcrumb Navigation */}
      <header
        className={`border-b border-slate-800 bg-slate-950/90 backdrop-blur sticky top-0 z-30 pt-safe px-safe transition-transform duration-200 ease-out will-change-transform ${
          headerHidden ? '-translate-y-full sm:translate-y-0' : 'translate-y-0'
        }`}
      >
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 min-w-0 text-sm">
            <a
              href={routeHref ? routeHref('clinic') : '../'}
              onClick={(e) => {
                if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                onNavigate('clinic');
              }}
              className="inline-flex items-center gap-2 text-slate-300 hover:text-white transition shrink-0"
            >
              <CcucLogo className="w-7 h-7" />
              <span className="font-semibold">Clinic</span>
            </a>
            <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
            {view === 'admin' ? (
              <>
                <button
                  type="button"
                  onClick={() => setView('player')}
                  className="font-semibold text-slate-300 hover:text-white transition cursor-pointer shrink-0"
                >
                  Bingo
                </button>
                <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
                <span className="font-bold text-white truncate">Coach Dashboard</span>
              </>
            ) : (
              <span className="font-bold text-white truncate">Bingo</span>
            )}
          </nav>

          {adminUnlocked && (
            <div className="flex items-center gap-2 shrink-0">
              {view === 'player' ? (
                <button
                  type="button"
                  onClick={() => setView('admin')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Coach Dashboard</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setView('player')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Bingo</span>
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {view === 'player' && isReadOnly && (
        <div className="max-w-6xl w-full mx-auto px-4 pt-4">
          <div className="bg-amber-500/10 border border-amber-500/35 text-amber-100 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              <strong className="text-amber-200">Read-Only Mode — Clinic is not currently running.</strong>{' '}
              You can view your card and inspect squares, while marking squares and claiming new cards unlock during live clinic hours
              {clinicSession
                ? ` (${formatSessionDate(clinicSession.session_date)}${clinicSession.event_time ? ` · ${clinicSession.event_time}` : ''}).`
                : '.'}
            </span>
          </div>
        </div>
      )}

      {dbError && (
        <div className="max-w-6xl mx-auto px-4 pt-4">
          <div className="bg-rose-950/80 border border-rose-700 text-rose-200 px-4 py-3 rounded-xl text-sm flex items-center justify-between">
            <span>{dbError}</span>
            <button onClick={() => setDbError('')} className="text-rose-300 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* PLAYER ARENA VIEW */}
      {view === 'player' && (
        <main className="max-w-4xl mx-auto px-4 py-6">
          {loading || !authChecked ? (
            <div className="text-center py-20 text-slate-400">Connecting to live court roster...</div>
          ) : !authSession ? (
            <div className="max-w-md mx-auto mt-8 bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl text-center space-y-5">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center mx-auto">
                <Trophy className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-xl font-bold">Log In to Play Clinic Bingo</h2>
                <p className="text-sm text-slate-400 mt-1">
                  Sign in with your phone number (SMS or WhatsApp) to load your skill-matched bingo card.
                </p>
              </div>
              <a
                href="../login/?next=../bingo/"
                className="w-full inline-flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2.5 px-5 rounded-xl transition shadow-lg shadow-emerald-500/20"
              >
                <Phone className="w-4 h-4" />
                Log In with Phone
              </a>
            </div>
          ) : !currentPlayer ? (
            <div className="max-w-md mx-auto mt-8 bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/15 text-amber-300 flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold">Not on Bingo Roster Yet</h2>
                <p className="text-sm text-slate-400 mt-1">
                  Your account is signed in, but your phone number isn&apos;t registered in Clinic Bingo yet. Ask your organizer to add you!
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Player Status Bar */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold">{currentPlayer.name}</h2>
                    <span
                      className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${currentPlayer.skill_level === 'Intermediate'
                        ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                        : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        }`}
                    >
                      {currentPlayer.skill_level}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Score: <strong className="text-cyan-300">{currentPlayer.total_points || 0} pts</strong> •{' '}
                    Bingos: <strong className="text-white">{currentPlayer.bingos || 0}</strong> •{' '}
                    Coveralls: <strong className="text-white">{currentPlayer.coveralls || 0}</strong>
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  {isReadOnly ? (
                    <div className="bg-amber-500/10 border border-amber-500/35 text-amber-200 text-xs px-3.5 py-2 rounded-xl flex items-center gap-1.5 select-none">
                      <Lock className="w-3.5 h-3.5 text-amber-400" />
                      <span>Read-Only (Clinic Not Running)</span>
                    </div>
                  ) : canRequestNewCard ? (
                    <button
                      onClick={handleDealOrClaimCard}
                      className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm px-4 py-2 rounded-xl flex items-center gap-2 shadow-lg shadow-emerald-500/20 transition cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" />
                      {!currentPlayer.active_card
                        ? 'Request Initial 5×5 Card'
                        : cardStatus.isCoverall
                          ? 'Claim Coverall (+1000 pts) & New Card'
                          : 'Claim Bingo (+100 pts) & New Card'}
                    </button>
                  ) : (
                    <div
                      title="You can only request a new card after completing a Bingo (5-in-a-row) or Coverall."
                      className="bg-slate-800/80 border border-slate-700 text-slate-400 text-xs px-3.5 py-2 rounded-xl flex items-center gap-1.5 select-none"
                    >
                      <Lock className="w-3.5 h-3.5 text-cyan-300" />
                      <span>Card Locked Until Bingo / Coverall</span>
                    </div>
                  )}

                  <button
                    onClick={handleLogout}
                    className="text-xs text-slate-400 hover:text-white px-3 py-2 rounded-xl border border-slate-800 hover:border-slate-700 cursor-pointer"
                  >
                    Switch Player
                  </button>
                </div>
              </div>

              {/* Skill-Specific Marking Instructions Banner */}
              {activeSkillRule && (
                <div
                  className={`rounded-2xl p-3.5 sm:p-4 border flex items-start gap-3 ${currentPlayer.skill_level === 'Intermediate'
                    ? 'bg-indigo-950/40 border-indigo-500/40 text-indigo-100'
                    : 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100'
                    }`}
                >
                  <AlertCircle
                    className={`w-5 h-5 shrink-0 mt-0.5 ${currentPlayer.skill_level === 'Intermediate' ? 'text-indigo-400' : 'text-emerald-400'
                      }`}
                  />
                  <div className="text-xs sm:text-sm leading-relaxed">
                    <span className="font-bold block">{activeSkillRule.headline}</span>
                    <span className="text-slate-200">{activeSkillRule.instruction}</span>
                  </div>
                </div>
              )}

              {/* Win Banner */}
              {currentPlayer.active_card && (cardStatus.bingoCount > 0 || cardStatus.isCoverall) && (
                <div className="bg-gradient-to-r from-emerald-500/20 via-cyan-500/20 to-emerald-500/20 border border-emerald-400/40 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Flame className="w-6 h-6 text-cyan-300 shrink-0" />
                    <div>
                      <h3 className="font-bold text-emerald-300">
                        {cardStatus.isCoverall
                          ? 'COVERALL COMPLETE! All 25 Squares Marked!'
                          : `BINGO! (${cardStatus.bingoCount} line${cardStatus.bingoCount > 1 ? 's' : ''} completed)`}
                      </h3>
                      <p className="text-xs text-slate-300">
                        {cardStatus.isCoverall
                          ? 'Claim your +1000 Coverall bonus now to deal a fresh board!'
                          : 'Claim your +100 Bingo points for a fresh card now, or keep playing this card to go for a Coverall (+1000 pts).'}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* 5x5 Bingo Grid */}
              {!currentPlayer.active_card ? (
                <div className="bg-slate-900 border border-dashed border-slate-700 rounded-2xl p-12 text-center">
                  <Trophy className="w-10 h-10 text-cyan-300 mx-auto mb-3" />
                  <h3 className="text-lg font-bold">Ready to Take the Court?</h3>
                  <p className="text-sm text-slate-400 max-w-md mx-auto mt-1 mb-5">
                    Click below to generate your personalized 5×5{' '}
                    <span className="text-white font-semibold">{currentPlayer.skill_level}</span> bingo card
                    with a center Free Space.
                  </p>
                  <button
                    onClick={handleDealOrClaimCard}
                    disabled={isReadOnly}
                    className="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold px-6 py-3 rounded-xl inline-flex items-center gap-2 shadow-lg shadow-emerald-500/20 cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    {isReadOnly ? 'Card Dealing Locked (Clinic Not Running)' : 'Deal My 5×5 Card'}
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-slate-400 text-right pr-1">
                    {isReadOnly
                      ? 'Click any square to view details (read-only)'
                      : 'Click any square to view details & mark/unmark'}
                  </p>
                  <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5">
                    {currentPlayer.active_card.map((sq, idx) => {
                      const isWinning = cardStatus.winningIndices.has(idx);
                      return (
                        <div
                          key={idx}
                          onClick={() => setSelectedSquare({ ...sq, index: idx, playerPhone: currentPlayer.phone })}
                          className={`relative aspect-square rounded-xl sm:rounded-2xl p-1.5 sm:p-3 flex flex-col justify-between border transition cursor-pointer select-none hover:ring-2 hover:ring-cyan-400/40 hover:scale-[1.01] active:scale-[0.98] ${sq.isFree
                            ? 'bg-cyan-500/15 border-cyan-400/50 text-cyan-200 shadow-sm'
                            : sq.marked
                              ? isWinning
                                ? 'bg-emerald-500/30 border-emerald-400 text-white shadow-lg shadow-emerald-500/15'
                                : 'bg-indigo-600/30 border-indigo-400 text-white'
                              : 'bg-slate-900 border-slate-800 hover:border-slate-600 text-slate-200'
                            }`}
                        >
                          <div className="flex items-start justify-between gap-1">
                            <span className="text-[9px] sm:text-[10px] uppercase tracking-wider text-slate-400 truncate font-semibold">
                              {sq.isFree ? 'BONUS' : sq.category.split(' ')[0]}
                            </span>
                            <span className="p-0.5 sm:p-1 rounded-lg bg-slate-950/40 text-slate-400 shrink-0">
                              <Info className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />
                            </span>
                          </div>

                          <div className="text-[11px] sm:text-xs md:text-sm font-bold leading-snug text-center line-clamp-3 my-auto">
                            {sq.title}
                          </div>

                          <div className="flex items-center justify-center h-4">
                            {sq.marked ? (
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 sm:px-2 py-0.5 rounded-full ${sq.isFree
                                  ? 'bg-cyan-500/25 text-cyan-200'
                                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  }`}
                              >
                                <CheckCircle2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                                <span className="hidden sm:inline">{sq.isFree ? 'FREE' : 'MARKED'}</span>
                              </span>
                            ) : (
                              <span className="text-[9px] sm:text-[10px] text-slate-500">
                                Details
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      )}

      {/* COACH / ORGANIZER DASHBOARD VIEW */}
      {view === 'admin' && (
        <main className="max-w-6xl mx-auto px-4 py-6">
          {!adminUnlocked ? (
            <div className="max-w-sm mx-auto mt-10 bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center">
              <ShieldCheck className="w-10 h-10 text-cyan-300 mx-auto mb-2" />
              <h2 className="text-lg font-bold">Coach / Organizer Access</h2>
              <p className="text-xs text-slate-400 mt-1 mb-4">
                Sign in with your Supabase Bingo admin credentials
              </p>
              <form onSubmit={handleAdminSignIn} className="space-y-3 text-left">
                <input
                  type="email"
                  required
                  placeholder="Admin Email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-cyan-500"
                />
                <input
                  type="password"
                  required
                  placeholder="Password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-cyan-500"
                />
                {adminAuthError && (
                  <p className="text-xs text-rose-400 text-center">{adminAuthError}</p>
                )}
                <button
                  type="submit"
                  disabled={adminAuthLoading}
                  className="w-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold py-2.5 rounded-xl text-sm cursor-pointer"
                >
                  {adminAuthLoading ? 'Signing In...' : 'Sign In to Dashboard'}
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Admin Navigation Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-900 p-1.5 rounded-2xl border border-slate-800">
                  <button
                    onClick={() => setAdminTab('roster')}
                    className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition cursor-pointer ${adminTab === 'roster'
                      ? 'bg-emerald-500 text-slate-950 shadow-md font-bold'
                      : 'text-slate-400 hover:text-white'
                      }`}
                  >
                    <Users className="w-4 h-4" />
                    <span>Roster &amp; Scoreboard</span>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-mono ${adminTab === 'roster'
                        ? 'bg-slate-950/20 text-slate-950 font-bold'
                        : 'bg-slate-800 text-slate-300'
                        }`}
                    >
                      {players.length}
                    </span>
                  </button>

                  <button
                    onClick={() => setAdminTab('feed')}
                    className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition cursor-pointer ${adminTab === 'feed'
                      ? 'bg-emerald-500 text-slate-950 shadow-md font-bold'
                      : 'text-slate-400 hover:text-white'
                      }`}
                  >
                    <Activity className="w-4 h-4" />
                    <span>Action Feed</span>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-mono font-bold ${adminTab === 'feed'
                        ? 'bg-slate-950/20 text-slate-950'
                        : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        }`}
                    >
                      {actionFeed.length}
                    </span>
                  </button>

                  <button
                    onClick={() => setAdminTab('actions')}
                    className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition cursor-pointer ${adminTab === 'actions'
                      ? 'bg-emerald-500 text-slate-950 shadow-md font-bold'
                      : 'text-slate-400 hover:text-white'
                      }`}
                  >
                    <ListChecks className="w-4 h-4" />
                    <span>Manage Actions</span>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-mono ${adminTab === 'actions'
                        ? 'bg-slate-950/20 text-slate-950 font-bold'
                        : 'bg-slate-800 text-slate-300'
                        }`}
                    >
                      {actions.length}
                    </span>
                  </button>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-400">
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span>Live Realtime Sync</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAdminSignOut}
                    className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:border-rose-500/50 hover:text-rose-300 text-slate-300 font-medium transition cursor-pointer"
                  >
                    Sign Out
                  </button>
                </div>
              </div>

              {/* TAB 1: ROSTER & SCOREBOARD */}
              {adminTab === 'roster' && (
                <div className="space-y-6">
                  {/* Live Scoreboard & Progress Tracker */}
                  <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                      <div className="flex items-center gap-2">
                        <Award className="w-5 h-5 text-emerald-400" />
                        <h3 className="font-bold text-base">Live Player Leaderboard &amp; Card Progress</h3>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
                          <input
                            type="text"
                            placeholder="Filter player..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="bg-slate-950 border border-slate-700 rounded-xl pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-cyan-500"
                          />
                        </div>
                        <button
                          onClick={handleExportCSV}
                          className="bg-slate-800 hover:bg-slate-700 text-xs font-semibold px-3 py-1.5 rounded-xl flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Export CSV
                        </button>
                      </div>
                    </div>

                    {/* Mobile Stacked Cards */}
                    <div className="sm:hidden space-y-2.5">
                      {paginatedRoster.length === 0 ? (
                        <div className="py-8 text-center text-slate-500 text-xs">
                          No players match your filter.
                        </div>
                      ) : (
                        paginatedRoster.map((p) => {
                          const markedCount = Array.isArray(p.active_card)
                            ? p.active_card.filter((s) => s.marked).length
                            : 0;
                          return (
                            <div
                              key={p.phone}
                              className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-semibold text-white truncate">{p.name}</div>
                                  <div className="text-xs text-slate-400 font-mono">{p.phone}</div>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="text-sm font-bold text-emerald-300">
                                    {p.total_points || 0} pts
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    {p.active_card ? `${markedCount}/25 marked` : 'Not dealt'}
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                                <div className="flex items-center gap-2 text-xs text-slate-400">
                                  <span>
                                    Bingos: <strong className="text-slate-200">{p.bingos || 0}</strong>
                                  </span>
                                  <span>•</span>
                                  <span>
                                    Coveralls:{' '}
                                    <strong className="text-slate-200">{p.coveralls || 0}</strong>
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <select
                                    aria-label={`Skill level for ${p.name}`}
                                    disabled={savingLevelFor === p.phone}
                                    value={p.skill_level}
                                    onChange={(e) => handleUpdatePlayerLevel(p.phone, e.target.value)}
                                    className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg border cursor-pointer focus:outline-none ${p.skill_level === 'Intermediate'
                                      ? 'bg-violet-950/80 text-violet-300 border-violet-500/40'
                                      : 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                                      }`}
                                  >
                                    <option value="Beginner" className="bg-slate-900 text-emerald-300">
                                      Beginner
                                    </option>
                                    <option value="Intermediate" className="bg-slate-900 text-violet-300">
                                      Intermediate
                                    </option>
                                  </select>
                                  {p.active_card && (
                                    <button
                                      type="button"
                                      onClick={() => setInspectedPlayer(p)}
                                      className="text-xs font-semibold bg-slate-800 hover:bg-slate-700 px-3 py-1.5 rounded-lg cursor-pointer"
                                    >
                                      Card
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden sm:block overflow-x-auto">
                      <table className="w-full text-left text-sm border-collapse">
                        <thead>
                          <tr className="border-b border-slate-800 text-xs uppercase text-slate-400">
                            <th className="py-2.5 px-3">Player</th>
                            <th className="py-2.5 px-3">Phone</th>
                            <th className="py-2.5 px-3">Skill Level (Edit)</th>
                            <th className="py-2.5 px-3">Active Card</th>
                            <th className="py-2.5 px-3 text-center">Bingos</th>
                            <th className="py-2.5 px-3 text-center">Coveralls</th>
                            <th className="py-2.5 px-3 text-right">Total Points</th>
                            <th className="py-2.5 px-3 text-right">Inspect</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {paginatedRoster.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="py-8 text-center text-slate-500 text-xs">
                                No players match your filter.
                              </td>
                            </tr>
                          ) : (
                            paginatedRoster.map((p) => {
                              const markedCount = Array.isArray(p.active_card)
                                ? p.active_card.filter((s) => s.marked).length
                                : 0;
                              return (
                                <tr key={p.phone} className="hover:bg-slate-800/40">
                                  <td className="py-2.5 px-3 font-semibold">{p.name}</td>
                                  <td className="py-2.5 px-3 text-xs text-slate-400 font-mono">{p.phone}</td>
                                  <td className="py-2.5 px-3">
                                    <select
                                      aria-label={`Skill level for ${p.name}`}
                                      disabled={savingLevelFor === p.phone}
                                      value={p.skill_level}
                                      onChange={(e) => handleUpdatePlayerLevel(p.phone, e.target.value)}
                                      className={`text-xs font-semibold px-2.5 py-1 rounded-lg border cursor-pointer focus:outline-none ${p.skill_level === 'Intermediate'
                                        ? 'bg-violet-950/80 text-violet-300 border-violet-500/40'
                                        : 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                                        }`}
                                    >
                                      <option value="Beginner" className="bg-slate-900 text-emerald-300">
                                        Beginner
                                      </option>
                                      <option value="Intermediate" className="bg-slate-900 text-violet-300">
                                        Intermediate
                                      </option>
                                    </select>
                                  </td>
                                  <td className="py-2.5 px-3 text-xs text-slate-300">
                                    {p.active_card ? `${markedCount}/25 marked` : 'Not dealt yet'}
                                  </td>
                                  <td className="py-2.5 px-3 text-center font-semibold">{p.bingos || 0}</td>
                                  <td className="py-2.5 px-3 text-center font-semibold">{p.coveralls || 0}</td>
                                  <td className="py-2.5 px-3 text-right font-bold text-emerald-300">
                                    {p.total_points || 0}
                                  </td>
                                  <td className="py-2.5 px-3 text-right">
                                    {p.active_card && (
                                      <button
                                        onClick={() => setInspectedPlayer(p)}
                                        className="text-xs bg-slate-800 hover:bg-slate-700 px-2.5 py-1 rounded-lg cursor-pointer"
                                      >
                                        View Card
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Roster Pagination */}
                    {sortedLeaderboard.length > PAGE_SIZE && (
                      <div className="mt-4 pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                        <span>
                          Showing {(safeRosterPage - 1) * PAGE_SIZE + 1}–
                          {Math.min(safeRosterPage * PAGE_SIZE, sortedLeaderboard.length)} of{' '}
                          {sortedLeaderboard.length} players
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={safeRosterPage <= 1}
                            onClick={() => setRosterPage((p) => Math.max(1, p - 1))}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                            Prev
                          </button>
                          <span className="px-2 font-mono text-slate-300">
                            {safeRosterPage} / {rosterTotalPages}
                          </span>
                          <button
                            type="button"
                            disabled={safeRosterPage >= rosterTotalPages}
                            onClick={() => setRosterPage((p) => Math.min(rosterTotalPages, p + 1))}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            Next
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: ACTION FEED (MARKED & UNMARKED LOGS) */}
              {adminTab === 'feed' && (
                <div className="space-y-6">
                  {/* Action Feed KPI Bar */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                      <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
                        <span>Total Actions</span>
                        <Activity className="w-4 h-4 text-cyan-300" />
                      </div>
                      <div className="text-2xl font-black text-white">{feedStats.total}</div>
                      <p className="text-[11px] text-slate-500 mt-1">Logged mark & unmark events</p>
                    </div>

                    <div className="bg-slate-900 border border-emerald-950/50 rounded-2xl p-4">
                      <div className="flex items-center justify-between text-emerald-400 text-xs mb-1">
                        <span>Squares Marked</span>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      </div>
                      <div className="text-2xl font-black text-emerald-400">{feedStats.marked}</div>
                      <p className="text-[11px] text-slate-500 mt-1">Skills completed on court</p>
                    </div>

                    <div className="bg-slate-900 border border-amber-950/50 rounded-2xl p-4">
                      <div className="flex items-center justify-between text-amber-400 text-xs mb-1">
                        <span>Squares Unmarked</span>
                        <RotateCcw className="w-4 h-4 text-amber-400" />
                      </div>
                      <div className="text-2xl font-black text-amber-400">{feedStats.unmarked}</div>
                      <p className="text-[11px] text-slate-500 mt-1">Reverted / corrected marks</p>
                    </div>

                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                      <div className="flex items-center justify-between text-indigo-400 text-xs mb-1">
                        <span>Active Players</span>
                        <Users className="w-4 h-4 text-indigo-400" />
                      </div>
                      <div className="text-2xl font-black text-indigo-300">{feedStats.uniquePlayersCount}</div>
                      <p className="text-[11px] text-slate-500 mt-1">Participating players with activity</p>
                    </div>
                  </div>

                  {/* Filter & Search Bar */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Filter className="w-4 h-4 text-cyan-300" />
                        <h4 className="font-bold text-sm text-white">Filter Court Activity Feed</h4>
                      </div>

                      <button
                        onClick={handleExportFeedCSV}
                        disabled={filteredFeed.length === 0}
                        className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold px-3 py-1.5 rounded-xl flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Export Feed CSV ({filteredFeed.length})
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
                      {/* Search */}
                      <div className="sm:col-span-6 relative">
                        <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-2.5" />
                        <input
                          type="text"
                          placeholder="Search player, phone, or square title..."
                          value={feedSearch}
                          onChange={(e) => setFeedSearch(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-10 pr-4 py-2 text-xs focus:outline-none focus:border-cyan-500"
                        />
                        {feedSearch && (
                          <button
                            onClick={() => setFeedSearch('')}
                            className="absolute right-3 top-2.5 text-slate-500 hover:text-white"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Action Type Filter Buttons */}
                      <div className="sm:col-span-3 flex rounded-xl bg-slate-950 p-1 border border-slate-800 text-xs">
                        <button
                          onClick={() => setFeedActionFilter('all')}
                          className={`flex-1 py-1 rounded-lg font-medium transition cursor-pointer ${feedActionFilter === 'all'
                            ? 'bg-slate-800 text-white font-bold'
                            : 'text-slate-400 hover:text-slate-200'
                            }`}
                        >
                          All ({feedStats.total})
                        </button>
                        <button
                          onClick={() => setFeedActionFilter('marked')}
                          className={`flex-1 py-1 rounded-lg font-medium transition cursor-pointer ${feedActionFilter === 'marked'
                            ? 'bg-emerald-500/25 text-emerald-300 font-bold border border-emerald-500/30'
                            : 'text-slate-400 hover:text-emerald-300'
                            }`}
                        >
                          Marked ({feedStats.marked})
                        </button>
                        <button
                          onClick={() => setFeedActionFilter('unmarked')}
                          className={`flex-1 py-1 rounded-lg font-medium transition cursor-pointer ${feedActionFilter === 'unmarked'
                            ? 'bg-amber-500/25 text-amber-300 font-bold border border-amber-500/30'
                            : 'text-slate-400 hover:text-amber-300'
                            }`}
                        >
                          Unmarked ({feedStats.unmarked})
                        </button>
                      </div>

                      {/* Skill Level Filter */}
                      <div className="sm:col-span-3">
                        <select
                          value={feedLevelFilter}
                          onChange={(e) => setFeedLevelFilter(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-cyan-500"
                        >
                          <option value="all">All Skill Levels</option>
                          <option value="Beginner">Beginner Only</option>
                          <option value="Intermediate">Intermediate Only</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Feed Stream */}
                  <div className="space-y-2.5">
                    {paginatedFeed.length === 0 ? (
                      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-12 text-center">
                        <Activity className="w-10 h-10 text-slate-600 mx-auto mb-3" />
                        <h4 className="text-base font-bold text-slate-300">No actions to show</h4>
                        <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                          {actionFeed.length === 0
                            ? 'No actions have been marked or unmarked yet. When players interact with their cards, actions will appear here in real time.'
                            : 'No actions match your current search or filter criteria.'}
                        </p>
                        {(feedSearch || feedActionFilter !== 'all' || feedLevelFilter !== 'all') && (
                          <button
                            onClick={() => {
                              setFeedSearch('');
                              setFeedActionFilter('all');
                              setFeedLevelFilter('all');
                            }}
                            className="mt-4 text-xs text-cyan-300 hover:underline cursor-pointer"
                          >
                            Reset filters
                          </button>
                        )}
                      </div>
                    ) : (
                      paginatedFeed.map((item) => {
                        const isMarked = item.action === 'marked';
                        const playerForCard = players.find((p) => p.phone === item.playerPhone);
                        return (
                          <div
                            key={item.id}
                            className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-2xl p-4 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm"
                          >
                            <div className="flex items-start sm:items-center gap-3">
                              {/* Status Badge */}
                              <div
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isMarked
                                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                  : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                                  }`}
                              >
                                {isMarked ? (
                                  <CheckCircle2 className="w-5 h-5" />
                                ) : (
                                  <RotateCcw className="w-5 h-5" />
                                )}
                              </div>

                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span
                                    className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md ${isMarked
                                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                      }`}
                                  >
                                    {isMarked ? '+ Marked' : '- Unmarked'}
                                  </span>

                                  <h5 className="font-bold text-sm text-white">
                                    {item.squareTitle}
                                  </h5>

                                  {item.category && (
                                    <span className="text-[10px] bg-slate-800 border border-slate-700 text-cyan-300 px-2 py-0.5 rounded-md font-medium">
                                      {item.category}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-2 mt-1 text-xs text-slate-400 flex-wrap">
                                  <span className="font-semibold text-slate-200">{item.playerName}</span>
                                  <span className="text-slate-600">•</span>
                                  <span
                                    className={`text-[10px] px-1.5 py-0.2 rounded font-semibold ${item.skillLevel === 'Intermediate'
                                      ? 'text-indigo-300 bg-indigo-950/60'
                                      : 'text-emerald-300 bg-emerald-950/60'
                                      }`}
                                  >
                                    {item.skillLevel}
                                  </span>
                                  <span className="text-slate-600">•</span>
                                  <span className="font-mono text-[11px] text-slate-400">{item.playerPhone}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-800">
                              <div
                                title={formatFullTime(item.timestamp)}
                                className="flex items-center gap-1.5 text-xs text-slate-400"
                              >
                                <Clock className="w-3.5 h-3.5 text-slate-500" />
                                <span>{formatRelativeTime(item.timestamp)}</span>
                              </div>

                              {playerForCard?.active_card && (
                                <button
                                  onClick={() => setInspectedPlayer(playerForCard)}
                                  className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white px-2.5 py-1 rounded-lg transition cursor-pointer"
                                >
                                  View Card
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Action Feed Pagination */}
                  {filteredFeed.length > PAGE_SIZE && (
                    <div className="rounded-2xl border border-slate-800 bg-slate-900/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                      <span>
                        Showing {(safeFeedPage - 1) * PAGE_SIZE + 1}–
                        {Math.min(safeFeedPage * PAGE_SIZE, filteredFeed.length)} of{' '}
                        {filteredFeed.length} events
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safeFeedPage <= 1}
                          onClick={() => setFeedPage((p) => Math.max(1, p - 1))}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          Prev
                        </button>
                        <span className="px-2 font-mono text-slate-300">
                          {safeFeedPage} / {feedTotalPages}
                        </span>
                        <button
                          type="button"
                          disabled={safeFeedPage >= feedTotalPages}
                          onClick={() => setFeedPage((p) => Math.min(feedTotalPages, p + 1))}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          Next
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: MANAGE BINGO ACTIONS */}
              {adminTab === 'actions' && (
                <div className="space-y-6">
                  {/* Add Custom Bingo Action */}
                  <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Plus className="w-5 h-5 text-emerald-400" />
                        <h3 className="font-bold">Add Custom Bingo Action</h3>
                      </div>
                      <span className="text-xs text-slate-400">
                        DB Pool: {actions.filter((a) => a.level === 'Beginner').length} Beg /{' '}
                        {actions.filter((a) => a.level === 'Intermediate').length} Int
                      </span>
                    </div>

                    <form onSubmit={handleAddCustomAction} className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <select
                          value={actLevel}
                          onChange={(e) => setActLevel(e.target.value)}
                          className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-cyan-500"
                        >
                          <option value="Beginner">Beginner Pool</option>
                          <option value="Intermediate">Intermediate Pool</option>
                        </select>
                        <input
                          type="text"
                          placeholder="Category (e.g. Serving)"
                          value={actCategory}
                          onChange={(e) => setActCategory(e.target.value)}
                          className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-cyan-500"
                        />
                      </div>
                      <input
                        type="text"
                        required
                        placeholder="Short Square Title (e.g. Jump Topspin Ace)"
                        value={actTitle}
                        onChange={(e) => setActTitle(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-cyan-500"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Full Modal Description..."
                        value={actDesc}
                        onChange={(e) => setActDesc(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-cyan-500"
                      />
                      <button
                        type="submit"
                        className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs px-4 py-2 rounded-xl cursor-pointer transition"
                      >
                        Save Action to Database
                      </button>
                    </form>
                  </div>

                  {/* Existing Bingo Actions Pool */}
                  <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <ListChecks className="w-5 h-5 text-cyan-400" />
                        <h3 className="font-bold text-base">
                          Bingo Actions Pool ({filteredActions.length})
                        </h3>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
                          <input
                            type="text"
                            placeholder="Search actions..."
                            value={actionsSearch}
                            onChange={(e) => setActionsSearch(e.target.value)}
                            className="bg-slate-950 border border-slate-700 rounded-xl pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-cyan-500"
                          />
                        </div>
                        <select
                          value={actionsLevelFilter}
                          onChange={(e) => setActionsLevelFilter(e.target.value)}
                          className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs focus:outline-none focus:border-cyan-500"
                        >
                          <option value="all">All Levels</option>
                          <option value="Beginner">Beginner</option>
                          <option value="Intermediate">Intermediate</option>
                        </select>
                      </div>
                    </div>

                    {filteredActions.length === 0 ? (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-8 text-center text-xs text-slate-500">
                        No bingo actions match your filter.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/50 overflow-hidden">
                        {filteredActions.map((act) => (
                          <div
                            key={act.id}
                            className="p-3.5 flex items-start justify-between gap-3 hover:bg-slate-900/60 transition"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-sm text-white">
                                  {act.title}
                                </span>
                                <span
                                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                    act.level === 'Intermediate'
                                      ? 'bg-violet-500/15 border-violet-500/30 text-violet-300'
                                      : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                  }`}
                                >
                                  {act.level}
                                </span>
                                {act.category && (
                                  <span className="text-[10px] bg-slate-800 border border-slate-700 text-cyan-200 px-2 py-0.5 rounded-full font-medium">
                                    {act.category}
                                  </span>
                                )}
                              </div>
                              {act.description && (
                                <p className="text-xs text-slate-400 leading-relaxed">
                                  {act.description}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={deletingActionId === act.id}
                              onClick={() => handleDeleteAction(act)}
                              title="Delete action"
                              aria-label={`Delete ${act.title}`}
                              className="inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:text-rose-300 hover:border-rose-500/40 disabled:opacity-40 transition shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      )}

      {/* Square Details & Mark / Unmark Action Modal */}
      {selectedSquare && (
        <div
          onClick={() => setSelectedSquare(null)}
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-end sm:items-center justify-center p-3 sm:p-4 pt-safe pb-safe"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-5 sm:p-6 shadow-2xl space-y-4"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold uppercase tracking-wider text-cyan-200 bg-cyan-500/10 px-2.5 py-0.5 rounded-lg border border-cyan-500/25">
                    {selectedSquare.category}
                  </span>
                  {selectedSquare.isFree ? (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-200 border border-emerald-500/30">
                      Center Free Space
                    </span>
                  ) : selectedSquare.marked ? (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      Marked Complete
                    </span>
                  ) : (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-slate-800 text-slate-400 border border-slate-700">
                      Not Marked Yet
                    </span>
                  )}
                </div>
                <h3 className="text-lg sm:text-xl font-bold text-white pt-1">
                  {selectedSquare.title}
                </h3>
              </div>
              <button
                onClick={() => setSelectedSquare(null)}
                className="p-1.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700 transition cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Description */}
            <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                Skill Description
              </h4>
              <p className="text-sm text-slate-200 leading-relaxed">
                {selectedSquare.description}
              </p>
            </div>

            {/* Skill-Level Verification Reminder inside Modal */}
            {!selectedSquare.isFree && activeSkillRule && (
              <div
                className={`p-3 rounded-xl border text-xs leading-relaxed flex items-start gap-2.5 ${currentPlayer?.skill_level === 'Intermediate'
                  ? 'bg-indigo-950/50 border-indigo-500/30 text-indigo-200'
                  : 'bg-emerald-950/50 border-emerald-500/30 text-emerald-200'
                  }`}
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-cyan-300" />
                <div>
                  <strong className="block mb-0.5">{activeSkillRule.headline}:</strong>
                  <span>{activeSkillRule.instruction}</span>
                </div>
              </div>
            )}

            {/* Action Buttons: Only show mark / unmark options here */}
            {selectedSquare.readOnly ? (
              <div className="bg-slate-800/50 border border-slate-700/60 rounded-xl p-3 text-center">
                <p className="text-xs text-slate-400">
                  Viewing {selectedSquare.playerName ? `${selectedSquare.playerName}'s` : "player's"} card in Coach Inspect Mode.
                </p>
                <button
                  onClick={() => setSelectedSquare(null)}
                  className="mt-3 w-full bg-slate-800 hover:bg-slate-700 text-white font-semibold py-2.5 rounded-xl text-sm transition cursor-pointer"
                >
                  Close
                </button>
              </div>
            ) : selectedSquare.isFree ? (
              <div className="space-y-3 pt-2">
                <div className="bg-cyan-500/10 border border-cyan-500/25 text-cyan-200 p-3 rounded-xl text-xs text-center">
                  Free Space is automatically unlocked and cannot be unmarked.
                </div>
                <button
                  onClick={() => setSelectedSquare(null)}
                  className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2.5 rounded-xl text-sm transition cursor-pointer"
                >
                  Close
                </button>
              </div>
            ) : isReadOnly ? (
              <div className="space-y-3 pt-2">
                <div className="bg-amber-500/10 border border-amber-500/30 text-amber-200 p-3 rounded-xl text-xs text-center flex items-center justify-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Read-only mode: marking squares unlocks when clinic is running.</span>
                </div>
                <button
                  onClick={() => setSelectedSquare(null)}
                  className="w-full bg-slate-800 hover:bg-slate-700 text-white font-semibold py-2.5 rounded-xl text-sm transition cursor-pointer"
                >
                  Close
                </button>
              </div>
            ) : (
              <div className="space-y-2 pt-2">
                {selectedSquare.marked ? (
                  <button
                    onClick={() => {
                      handleToggleSquare(selectedSquare.index);
                      setSelectedSquare((prev) => (prev ? { ...prev, marked: false } : null));
                    }}
                    className="w-full bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition text-sm shadow-lg shadow-amber-950/30 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Unmark Square</span>
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      handleToggleSquare(selectedSquare.index);
                      setSelectedSquare((prev) => (prev ? { ...prev, marked: true } : null));
                    }}
                    className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition text-sm shadow-lg shadow-emerald-500/20 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Mark as Completed</span>
                  </button>
                )}

                <button
                  onClick={() => setSelectedSquare(null)}
                  className="w-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-medium py-2 rounded-xl text-xs transition cursor-pointer"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Admin Live Card Inspection Modal */}
      {inspectedPlayer && (
        <div
          onClick={() => setInspectedPlayer(null)}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-3 sm:p-4 pt-safe pb-safe"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-xl w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-4 sm:p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-base">{inspectedPlayer.name}&apos;s Live Card</h3>
                <p className="text-xs text-slate-400">
                  {inspectedPlayer.skill_level} • {inspectedPlayer.total_points || 0} pts
                </p>
              </div>
              <button
                onClick={() => setInspectedPlayer(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {inspectedPlayer.active_card?.map((sq, i) => (
                <div
                  key={i}
                  onClick={() => setSelectedSquare({ ...sq, index: i, readOnly: true, playerName: inspectedPlayer.name })}
                  className={`p-2 rounded-lg border text-[10px] text-center flex flex-col items-center justify-center aspect-square cursor-pointer transition hover:scale-105 select-none ${sq.marked
                    ? 'bg-emerald-500/25 border-emerald-500 text-white font-semibold'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                    }`}
                >
                  <span className="line-clamp-2">{sq.title}</span>
                  {sq.marked && <CheckCircle2 className="w-3 h-3 text-emerald-400 mt-1 shrink-0" />}
                </div>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 text-center mt-3">
              Click any square above to view its skill details
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
