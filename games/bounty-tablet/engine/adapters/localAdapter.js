import { MATCH_MODE, MATCH_STATUS } from '../core/constants.js';
import { createSoloParticipants, createServerState } from '../core/serverState.js';
import { dispatchAction } from '../core/actionDispatcher.js';
import { processServerTick } from '../core/tickEngine.js';
import { projectClientView } from '../core/clientProjection.js';

// Adaptador local para o modo Solo (PvBot).
// Expõe exatamente a mesma interface que o onlineAdapter (Supabase) usará na Etapa 3!
export function createLocalAdapter({ config, world, humanUserId = null, humanCodename = 'Guilda', humanColor = '#62c370' }) {
  let serverState = null;
  let viewerTeamId = 'team_1';
  let paused = false;
  let timerId = null;
  let lastError = null;
  const listeners = new Set();

  function emit() {
    const snapshot = getSnapshot();
    for (const fn of listeners) fn(snapshot);
  }

  function getSnapshot() {
    return {
      mode: MATCH_MODE.SOLO,
      paused,
      lastError,
      view: serverState ? projectClientView({ state: serverState, viewerTeamId, config }) : null,
    };
  }

  function stopTimer() {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function startTimer() {
    stopTimer();
    timerId = setInterval(() => {
      if (paused || !serverState || serverState.status !== MATCH_STATUS.RUNNING) return;
      serverState = processServerTick({ state: serverState, config, world });
      emit();
    }, config.match.tickMs);
  }

  function reset({ rivalCount = config.match.defaultRivalCount } = {}) {
    paused = false;
    lastError = null;
    const participants = createSoloParticipants({
      humanUserId,
      humanCodename,
      humanColor,
      rivalCount,
      world,
      config,
    });
    viewerTeamId = participants[0].teamId;
    serverState = createServerState({
      matchId: `solo_${Date.now()}`,
      mode: MATCH_MODE.SOLO,
      participants,
      config,
      world,
    });
    startTimer();
    emit();
  }

  function sendAction(type, payload = {}) {
    if (!serverState) return { ok: false, error: { code: 'NOT_READY', message: 'Partida não iniciada.' } };
    const res = dispatchAction({
      state: serverState,
      actorTeamId: viewerTeamId,
      action: { type, payload },
      config,
      world,
    });
    if (res.ok) {
      serverState = res.state;
      lastError = null;
    } else {
      lastError = res.error;
    }
    emit();
    return { ok: res.ok, error: res.error };
  }

  function togglePause() {
    paused = !paused;
    emit();
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function destroy() {
    stopTimer();
    listeners.clear();
  }

  return {
    reset,
    sendAction,
    togglePause,
    subscribe,
    getSnapshot,
    destroy,
  };
}
