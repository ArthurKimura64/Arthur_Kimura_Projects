import { MATCH_MODE, BOT_DIFFICULTY, MATCH_STATUS } from '../core/constants.js';
import { createSoloParticipants, createServerState, normalizeBotDifficulty } from '../core/serverState.js';
import { dispatchAction } from '../core/actionDispatcher.js';
import { processServerTick } from '../core/tickEngine.js';
import { projectClientView } from '../core/clientProjection.js';

// Adaptador local para o modo Solo (PvBot).
// Expõe exatamente a mesma interface que o onlineAdapter (Supabase) usará na Etapa 3!
export function createLocalAdapter({
  config,
  world,
  humanUserId = null,
  humanCodename = 'Guilda',
  humanColor = '#62c370',
  initialBotDifficulty = BOT_DIFFICULTY.NORMAL,
}) {
  let currentUserId = humanUserId ?? null;
  let currentCodename = humanCodename || 'Guilda';
  let currentColor = humanColor || '#62c370';
  let currentBotDifficulty = normalizeBotDifficulty(initialBotDifficulty, config);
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

  function reset({ rivalCount = config.match.defaultRivalCount, botDifficulty = currentBotDifficulty } = {}) {
    paused = false;
    lastError = null;
    currentBotDifficulty = normalizeBotDifficulty(botDifficulty, config);
    const participants = createSoloParticipants({
      humanUserId: currentUserId,
      humanCodename: currentCodename,
      humanColor: currentColor,
      rivalCount,
      world,
      config,
    });
    viewerTeamId = participants[0].teamId;
    serverState = createServerState({
      matchId: `solo_${Date.now()}`,
      mode: MATCH_MODE.SOLO,
      botDifficulty: currentBotDifficulty,
      participants,
      config,
      world,
    });
    startTimer();
    emit();
  }

  function setBotDifficulty(nextDifficulty) {
    const safeDiff = normalizeBotDifficulty(nextDifficulty, config);
    currentBotDifficulty = safeDiff;
    if (serverState && serverState.botDifficulty !== safeDiff) {
      serverState = {
        ...serverState,
        version: (serverState.version || 0) + 1,
        botDifficulty: safeDiff,
      };
      emit();
    }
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

  function updateHumanProfile({ userId = currentUserId, codename = currentCodename, color = currentColor } = {}) {
    const nextUserId = userId ?? null;
    const nextCodename = codename || 'Guilda';
    const nextColor = color || '#62c370';

    if (
      nextUserId === currentUserId &&
      nextCodename === currentCodename &&
      nextColor === currentColor
    ) {
      return;
    }

    currentUserId = nextUserId;
    currentCodename = nextCodename;
    currentColor = nextColor;

    if (serverState && serverState.teams[viewerTeamId]) {
      const curTeam = serverState.teams[viewerTeamId];
      serverState = {
        ...serverState,
        version: (serverState.version || 0) + 1,
        teams: {
          ...serverState.teams,
          [viewerTeamId]: {
            ...curTeam,
            userId: currentUserId,
            codename: currentCodename,
            color: currentColor,
          },
        },
      };
      emit();
    }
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
    updateHumanProfile,
    setBotDifficulty,
    togglePause,
    subscribe,
    getSnapshot,
    destroy,
  };
}
