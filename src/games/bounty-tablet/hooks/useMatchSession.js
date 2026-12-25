'use client';

import { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import config from '../data/gameConfig.json';
import world from '../data/worldData.json';
import { buildUniqueEdges } from '../engine/utils.js';
import { createLocalAdapter } from '../engine/adapters/localAdapter.js';

// Hook unificado (Solo offline via localAdapter OU Online via onlineAdapter):
// A UI inteira do MERC-OS consome apenas este hook, sem saber se a partida é local ou Supabase.
export function useMatchSession({
  externalAdapter = null,
  humanUserId = null,
  humanCodename = 'Guilda',
  humanColor = '#62c370',
  initialRivalCount = null,
  initialBotDifficulty = 'NORMAL',
} = {}) {
  const adapterRef = useRef(null);
  const profileRef = useRef({ humanUserId, humanCodename, humanColor, initialBotDifficulty });
  useEffect(() => {
    profileRef.current = { humanUserId, humanCodename, humanColor, initialBotDifficulty };
  }, [humanUserId, humanCodename, humanColor, initialBotDifficulty]);

  const [snapshot, setSnapshot] = useState({
    mode: 'SOLO',
    paused: false,
    lastError: null,
    connectionState: 'CONNECTED',
    isTickLeader: false,
    pendingActions: 0,
    view: null,
  });

  useEffect(() => {
    const initialProfile = profileRef.current;
    const adapter =
      externalAdapter ||
      createLocalAdapter({
        config,
        world,
        humanUserId: initialProfile.humanUserId,
        humanCodename: initialProfile.humanCodename,
        humanColor: initialProfile.humanColor,
        initialBotDifficulty: initialProfile.initialBotDifficulty,
      });

    adapterRef.current = adapter;
    const unsubscribe = adapter.subscribe((nextSnap) => setSnapshot(nextSnap));

    if (!externalAdapter) {
      adapter.reset({
        rivalCount: initialRivalCount || config.match.defaultRivalCount,
        botDifficulty: initialProfile.initialBotDifficulty,
      });
    } else {
      setSnapshot(adapter.getSnapshot());
      adapter.connect?.();
    }

    return () => {
      unsubscribe();
      if (!externalAdapter) adapter.destroy();
    };
  }, [externalAdapter, initialRivalCount]);

  // Atualiza codinome/cor do operador ao vivo no Solo sem reiniciar a partida quando o auth termina de carregar
  useEffect(() => {
    if (externalAdapter) return;
    adapterRef.current?.updateHumanProfile?.({
      userId: humanUserId,
      codename: humanCodename,
      color: humanColor,
    });
  }, [externalAdapter, humanUserId, humanCodename, humanColor]);

  const sendAction = useCallback((type, payload = {}) => {
    return adapterRef.current?.sendAction(type, payload);
  }, []);

  const reset = useCallback((opts = {}) => {
    adapterRef.current?.reset?.(opts);
  }, []);

  const togglePause = useCallback(() => {
    adapterRef.current?.togglePause?.();
  }, []);

  const setBotDifficulty = useCallback((nextDiff) => {
    adapterRef.current?.setBotDifficulty?.(nextDiff);
  }, []);

  const view = snapshot.view;
  const sectors = view?.sectors;
  const edges = useMemo(
    () => (sectors ? buildUniqueEdges(sectors) : []),
    [sectors]
  );

  return {
    ready: Boolean(view),
    mode: snapshot.mode,
    paused: snapshot.paused,
    lastError: snapshot.lastError,
    connectionState: snapshot.connectionState || 'CONNECTED',
    isTickLeader: Boolean(snapshot.isTickLeader),
    pendingActions: Number(snapshot.pendingActions || 0),
    view,
    edges,
    config,
    actions: {
      sendAction,
      reset,
      togglePause,
      setBotDifficulty,
    },
  };
}
