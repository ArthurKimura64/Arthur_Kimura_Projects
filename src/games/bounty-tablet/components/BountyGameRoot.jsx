'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useGameAuth } from '../../../hooks/useGameAuth.js';
import { getSupabaseBrowserClient, getAccessToken } from '../../../lib/supabase/client.js';
import { useBountyLobby } from '../hooks/useBountyLobby.js';
import config from '../data/gameConfig.json';
import { createOnlineAdapter } from '../engine/adapters/onlineAdapter.js';
import LobbyScreen from './LobbyScreen';
import TabletShell from './TabletShell';

// Orquestrador principal de `/jogos/bounty-tablet`:
// Alterna entre Boot/Lobby (Singleplayer + Multiplayer), Modo Solo/Tutorial e Partida Online.
export default function BountyGameRoot() {
  const auth = useGameAuth();
  const lobby = useBountyLobby({ user: auth.user, configured: auth.configured });

  const [screen, setScreen] = useState('LOBBY'); // 'LOBBY' | 'SOLO' | 'ONLINE'
  const [soloRivals, setSoloRivals] = useState(3);
  const [soloDifficulty, setSoloDifficulty] = useState('NORMAL');
  const [tutorialMode, setTutorialMode] = useState(false);
  const [onlineAdapter, setOnlineAdapter] = useState(null);
  const [activeOnlineRoomId, setActiveOnlineRoomId] = useState(null);
  const adapterRef = useRef(null);
  const lastOnlineRoomSettingsRef = useRef({ maxPlayers: 4, fillBots: true, botDifficulty: 'NORMAL' });

  const disposeAdapter = useCallback(() => {
    if (adapterRef.current) {
      adapterRef.current.destroy?.();
      adapterRef.current = null;
    }
    setOnlineAdapter(null);
  }, []);

  const launchOnlineSession = useCallback((runningSession) => {
    const room = runningSession?.room;
    const me = runningSession?.myPlayer;
    if (!room || !me?.channelKey) return;

    lastOnlineRoomSettingsRef.current = {
      maxPlayers: room.maxPlayers || 4,
      fillBots: typeof room.fillBots === 'boolean' ? room.fillBots : true,
      botDifficulty: room.botDifficulty || 'NORMAL',
    };

    const client = getSupabaseBrowserClient();
    const adapter = createOnlineAdapter({
      roomId: room.id,
      teamId: me.teamId,
      channelKey: me.channelKey,
      userId: me.userId,
      config,
      initialView: runningSession?.initialView || null,
      tickIntervalMs: room.tickIntervalMs || 1000,
      supabaseClient: client,
      getToken: getAccessToken,
    });

    if (adapterRef.current) adapterRef.current.destroy?.();
    adapterRef.current = adapter;
    setTutorialMode(false);
    setOnlineAdapter(adapter);
    setActiveOnlineRoomId(room.id);
    setScreen('ONLINE');
  }, []);

  useEffect(() => {
    const sess = lobby.session;
    if (
      sess?.room?.status === 'RUNNING' &&
      sess?.myPlayer?.channelKey &&
      (screen !== 'ONLINE' || activeOnlineRoomId !== sess.room.id)
    ) {
      // Agenda em microtask para evitar setState síncrono direto no corpo do effect
      const id = setTimeout(() => launchOnlineSession(sess), 0);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [lobby.session, screen, activeOnlineRoomId, launchOnlineSession]);

  useEffect(() => {
    return () => {
      if (adapterRef.current) {
        adapterRef.current.destroy?.();
        adapterRef.current = null;
      }
    };
  }, []);

  const handleStartSolo = (rivalCount, botDifficulty = 'NORMAL') => {
    disposeAdapter();
    setTutorialMode(false);
    setSoloRivals(rivalCount);
    setSoloDifficulty(botDifficulty || 'NORMAL');
    setScreen('SOLO');
  };

  const handleStartTutorial = () => {
    disposeAdapter();
    setTutorialMode(true);
    setSoloRivals(1); // 1R = mapa compacto de 12 setores ideal para aprender!
    setSoloDifficulty('NORMAL');
    setScreen('SOLO');
  };

  const handleExitToLobby = () => {
    disposeAdapter();
    setTutorialMode(false);
    setActiveOnlineRoomId(null);
    lobby.clearSession();
    lobby.refreshRooms();
    setScreen('LOBBY');
  };

  const handleRematchOnline = async () => {
    disposeAdapter();
    setTutorialMode(false);
    setActiveOnlineRoomId(null);
    lobby.clearSession();
    setScreen('LOBBY');
    await lobby.createRoom(lastOnlineRoomSettingsRef.current);
  };

  if (screen === 'SOLO') {
    return (
      <TabletShell
        externalAdapter={null}
        humanUserId={auth.user?.id || null}
        humanCodename={auth.profile?.nickname || 'Guilda'}
        humanColor={auth.profile?.avatar_color || '#62c370'}
        initialRivalCount={soloRivals}
        initialBotDifficulty={soloDifficulty}
        tutorialMode={tutorialMode}
        onExitMatch={handleExitToLobby}
      />
    );
  }

  if (screen === 'ONLINE' && onlineAdapter) {
    return (
      <TabletShell
        externalAdapter={onlineAdapter}
        humanUserId={auth.user?.id || null}
        humanCodename={auth.profile?.nickname || 'Guilda'}
        humanColor={auth.profile?.avatar_color || '#62c370'}
        tutorialMode={false}
        onExitMatch={handleExitToLobby}
        onRematchOnline={handleRematchOnline}
      />
    );
  }

  return (
    <LobbyScreen
      auth={auth}
      lobby={lobby}
      onStartSolo={handleStartSolo}
      onStartTutorial={handleStartTutorial}
      onEnterRunningSession={launchOnlineSession}
    />
  );
}
