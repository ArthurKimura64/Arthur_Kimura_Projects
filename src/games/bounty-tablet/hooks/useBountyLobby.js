'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { getSupabaseBrowserClient, getAccessToken } from '../../../lib/supabase/client.js';
import { getRoomLobbyTopic } from '../../../lib/supabase/realtimeTopics.js';

// Hook do Lobby Online: cria/entra em salas, sincroniza Sala de Espera via Supabase Realtime
// e detecta automaticamente partidas em andamento para reconexão após F5.
export function useBountyLobby({ user, configured }) {
  const userId = user?.id || null;
  const [openRooms, setOpenRooms] = useState([]);
  const [activeSession, setActiveSession] = useState(null);
  const [session, setSession] = useState(null); // { room, players, myPlayer }
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const sessionRef = useRef(null);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const authedCall = useCallback(async (path, { method = 'GET', body = null } = {}) => {
    const token = await getAccessToken();
    if (!token) {
      return { ok: false, error: { code: 'UNAUTHENTICATED', message: 'Faça login em "/jogos/login" para jogar online.' } };
    }

    try {
      const res = await fetch(`/api/bounty${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: body ? JSON.stringify(body) : undefined,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        return {
          ok: false,
          error: data.error || { code: `HTTP_${res.status}`, message: data.message || 'Erro ao comunicar com o servidor.' },
        };
      }
      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        error: { code: 'NETWORK_ERROR', message: err?.message || 'Falha de rede.' },
      };
    }
  }, []);

  const refreshRooms = useCallback(async () => {
    if (!configured || !userId) {
      setOpenRooms([]);
      setActiveSession(null);
      return;
    }

    setLoading(true);
    const res = await authedCall('/rooms', { method: 'GET' });
    setLoading(false);

    if (res.ok) {
      setOpenRooms(res.data.rooms || []);
      setActiveSession(res.data.activeSession || null);
      setError(null);
    } else {
      setError(res.error?.message || 'Não foi possível listar salas.');
    }
  }, [configured, userId, authedCall]);

  const canLoadRooms = Boolean(configured && userId);

  useEffect(() => {
    if (!canLoadRooms) return undefined;
    const id = setTimeout(() => {
      refreshRooms();
    }, 0);
    return () => clearTimeout(id);
  }, [canLoadRooms, refreshRooms]);

  // Sincronização em tempo real enquanto estiver na Sala de Espera (LOBBY)
  const lobbyRoomId = session?.room?.status === 'LOBBY' ? session.room.id : null;

  useEffect(() => {
    if (!lobbyRoomId || !configured || !userId) return undefined;

    const client = getSupabaseBrowserClient();
    let cancelled = false;
    let lobbyChannel = null;

    const attachLobbyChannel = async () => {
      if (!client) return;
      const topic = getRoomLobbyTopic({ roomId: lobbyRoomId });
      const fullTopic = `realtime:${topic}`;

      if (typeof client.getChannels === 'function') {
        const stale = client
          .getChannels()
          .filter((c) => c && (c.topic === fullTopic || c.topic === topic));
        for (const oldCh of stale) {
          try { await client.removeChannel(oldCh); } catch { /* ignore */ }
        }
      }
      if (cancelled) return;

      const ch = client
        .channel(topic, { config: { broadcast: { self: false } } })
        .on('broadcast', { event: 'lobby_update' }, (msg) => {
          if (cancelled) return;
          const payload = msg?.payload;
          if (!payload?.room) return;
          setSession((prev) => {
            if (!prev || prev.room.id !== payload.room.id) return prev;
            const meInList = (payload.players || []).find((p) => !p.isBot && p.userId === userId);
            return {
              ...prev,
              room: { ...prev.room, ...payload.room },
              players: payload.players || prev.players,
              myPlayer: prev.myPlayer
                ? {
                    ...prev.myPlayer,
                    isReady: meInList ? Boolean(meInList.isReady) : prev.myPlayer.isReady,
                    isHost: payload.room.hostUserId === userId,
                  }
                : null,
            };
          });
        });
      lobbyChannel = ch;
      ch.subscribe();
    };

    attachLobbyChannel();

    // Fallback seguro a cada 5s caso algum broadcast se perca no handshake
    const pollId = setInterval(async () => {
      if (cancelled) return;
      const res = await authedCall(`/state?roomId=${encodeURIComponent(lobbyRoomId)}`, { method: 'GET' });
      if (cancelled) return;
      if (!res.ok) {
        if (res.error?.code === 'ROOM_NOT_FOUND' || res.error?.code === 'NOT_A_MEMBER') {
          setSession(null);
          refreshRooms();
        }
        return;
      }
      if (res.data?.room) {
        setSession({
          room: res.data.room,
          players: res.data.players || [],
          myPlayer: res.data.myPlayer || sessionRef.current?.myPlayer || null,
        });
      }
    }, 5000);

    return () => {
      cancelled = true;
      clearInterval(pollId);
      if (client && lobbyChannel) {
        try { client.removeChannel(lobbyChannel); } catch { /* ignore */ }
      }
    };
  }, [lobbyRoomId, configured, userId, authedCall, refreshRooms]);

  const createRoom = useCallback(async ({ maxPlayers = 4, fillBots = true, botDifficulty = 'NORMAL' } = {}) => {
    setBusy(true);
    setError(null);
    const res = await authedCall('/rooms', {
      method: 'POST',
      body: { maxPlayers, fillBots, botDifficulty },
    });
    setBusy(false);

    if (!res.ok) {
      setError(res.error?.message || 'Erro ao criar sala.');
      return { ok: false, error: res.error };
    }

    const nextSession = {
      room: res.data.room,
      players: res.data.players || [],
      myPlayer: res.data.myPlayer,
    };
    setSession(nextSession);
    setActiveSession(nextSession);
    return { ok: true, session: nextSession };
  }, [authedCall]);

  const joinRoom = useCallback(async (code) => {
    setBusy(true);
    setError(null);
    const res = await authedCall('/rooms/join', {
      method: 'POST',
      body: { code },
    });
    setBusy(false);

    if (!res.ok) {
      setError(res.error?.message || 'Não foi possível entrar na sala.');
      return { ok: false, error: res.error };
    }

    const nextSession = {
      room: res.data.room,
      players: res.data.players || [],
      myPlayer: res.data.myPlayer,
    };
    setSession(nextSession);
    setActiveSession(nextSession);
    return { ok: true, session: nextSession };
  }, [authedCall]);

  const toggleReady = useCallback(async () => {
    const cur = sessionRef.current;
    if (!cur?.room || !cur?.myPlayer) return;
    setBusy(true);
    setError(null);
    const res = await authedCall('/rooms/ready', {
      method: 'POST',
      body: { roomId: cur.room.id, isReady: !cur.myPlayer.isReady },
    });
    setBusy(false);

    if (!res.ok) {
      setError(res.error?.message || 'Erro ao atualizar status.');
      return;
    }

    setSession({
      room: res.data.room,
      players: res.data.players || [],
      myPlayer: res.data.myPlayer,
    });
  }, [authedCall]);

  const updateRoomSettings = useCallback(async ({ maxPlayers, fillBots, botDifficulty }) => {
    const cur = sessionRef.current;
    if (!cur?.room) return;
    setBusy(true);
    setError(null);
    const body = { roomId: cur.room.id, maxPlayers, fillBots };
    if (botDifficulty) body.botDifficulty = botDifficulty;
    const res = await authedCall('/rooms/ready', {
      method: 'POST',
      body,
    });
    setBusy(false);

    if (!res.ok) {
      setError(res.error?.message || 'Erro ao alterar configurações.');
      return;
    }

    setSession({
      room: res.data.room,
      players: res.data.players || [],
      myPlayer: res.data.myPlayer,
    });
  }, [authedCall]);

  const leaveRoom = useCallback(async (roomIdOverride = null) => {
    const targetRoomId = roomIdOverride || sessionRef.current?.room?.id || null;
    if (!targetRoomId) {
      setSession(null);
      return { ok: true, error: null };
    }
    setBusy(true);
    setError(null);
    const res = await authedCall('/rooms/ready', {
      method: 'POST',
      body: { roomId: targetRoomId, leave: true },
    });
    setBusy(false);

    if (!res.ok) {
      setError(
        res.error?.message ||
          'Não foi possível sair da sala/partida ativa no servidor.'
      );
      return { ok: false, error: res.error };
    }

    if (sessionRef.current?.room?.id === targetRoomId) {
      setSession(null);
    }
    setActiveSession((prev) => (prev?.room?.id === targetRoomId ? null : prev));
    await refreshRooms();
    return { ok: true, error: null };
  }, [authedCall, refreshRooms]);

  const abandonActiveSession = useCallback(async () => {
    const activeId = activeSession?.room?.id;
    if (!activeId) return { ok: true, error: null };
    return leaveRoom(activeId);
  }, [activeSession?.room?.id, leaveRoom]);

  const startMatch = useCallback(async () => {
    const cur = sessionRef.current;
    if (!cur?.room) return { ok: false };
    setBusy(true);
    setError(null);
    const res = await authedCall('/rooms/start', {
      method: 'POST',
      body: { roomId: cur.room.id },
    });
    setBusy(false);

    if (!res.ok) {
      setError(res.error?.message || 'Não foi possível iniciar a partida.');
      return { ok: false, error: res.error };
    }

    const runningSession = {
      room: res.data.room,
      players: res.data.players || [],
      myPlayer: res.data.myPlayer,
      initialView: res.data.view || null,
    };
    setSession(runningSession);
    setActiveSession(runningSession);
    return { ok: true, session: runningSession };
  }, [authedCall]);

  const resumeActiveSession = useCallback(() => {
    if (!activeSession) return;
    setError(null);
    setSession(activeSession);
  }, [activeSession]);

  const clearSession = useCallback(() => {
    setSession(null);
    setError(null);
  }, []);

  return {
    openRooms: canLoadRooms ? openRooms : [],
    activeSession: canLoadRooms ? activeSession : null,
    session: canLoadRooms ? session : null,
    loading: canLoadRooms ? loading : false,
    busy,
    error,
    refreshRooms,
    createRoom,
    joinRoom,
    toggleReady,
    updateRoomSettings,
    leaveRoom,
    abandonActiveSession,
    startMatch,
    resumeActiveSession,
    clearSession,
  };
}
