import configData from '../../games/bounty-tablet/data/gameConfig.json' with { type: 'json' };
import worldData from '../../games/bounty-tablet/data/worldData.json' with { type: 'json' };
import {
  MATCH_MODE,
  MATCH_STATUS,
  createServerState,
  dispatchAction,
  advanceTicks,
  projectClientView,
} from '../../games/bounty-tablet/engine/core/index.js';
import {
  getRoomLobbyTopic,
  sendRealtimeBroadcastBatch,
  broadcastViewsToHumans,
} from '../supabase/realtimeBroadcast.js';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_VERSION_RETRIES = 3;

// Limite máximo de salas mantidas em cache (previne crescimento infinito com salas abandonadas)
const MAX_CACHED_ROOMS = 200;

// Store em globalThis garante compartilhamento de caches e mutex entre Route Handlers
// distintos (/api/bounty/action, /tick, /state) no Next.js 16 / Turbopack!
const GLOBAL_MATCH_STORE_KEY = '__mercOsMatchServerStore';
const matchStore =
  globalThis[GLOBAL_MATCH_STORE_KEY] ||
  (globalThis[GLOBAL_MATCH_STORE_KEY] = {
    runningRoomCache: new Map(),
    matchStateCache: new Map(),
    roomLocks: new Map(),
  });

// Cache em memória de metadados para salas já em RUNNING (evita 2 queries Postgres por clique/tick!)
const RUNNING_ROOM_CACHE_TTL_MS = 60_000;
const runningRoomCache = matchStore.runningRoomCache;

// Cache write-through de `bt_matches` (corta os 2 round-trips Postgres para 1 único UPDATE atômico!).
// 100% seguro até em serverless distribuído: o UPDATE no Postgres exige `eq('version', cachedVersion)`.
// Se outra instância gravou antes, Postgres retorna 0 linhas, o cache é invalidado e o retry lê do banco!
const MATCH_STATE_CACHE_TTL_MS = 60_000;
const matchStateCache = matchStore.matchStateCache;

// Mutex leve por sala em memória: serializa /action e /tick no mesmo processo Node sem conflitos de versão!
const roomLocks = matchStore.roomLocks;

function pruneBoundedCache(cacheMap, getExpiresAt, nowMs = Date.now(), maxEntries = MAX_CACHED_ROOMS) {
  if (cacheMap.size < maxEntries) return;
  for (const [key, entry] of cacheMap.entries()) {
    if (nowMs >= getExpiresAt(entry)) {
      cacheMap.delete(key);
    }
  }
  while (cacheMap.size >= maxEntries) {
    const oldestKey = cacheMap.keys().next().value;
    if (!oldestKey) break;
    cacheMap.delete(oldestKey);
  }
}

export function seedMatchCache({ roomId, serverState, version, lastTickAt, nowMs = Date.now() }) {
  if (!roomId || !serverState) return;
  pruneBoundedCache(matchStateCache, (e) => e.cachedAt + MATCH_STATE_CACHE_TTL_MS, nowMs);
  matchStateCache.delete(roomId);
  matchStateCache.set(roomId, {
    row: {
      room_id: roomId,
      server_state: serverState,
      version: version ?? serverState.version ?? 1,
      last_tick_at: lastTickAt || new Date(nowMs).toISOString(),
    },
    cachedAt: nowMs,
  });
}

export function invalidateRoomCache(roomId) {
  if (!roomId) return;
  runningRoomCache.delete(roomId);
  matchStateCache.delete(roomId);
}

export function getServerCacheStats() {
  return {
    runningRooms: runningRoomCache.size,
    matchStates: matchStateCache.size,
    maxCachedRooms: MAX_CACHED_ROOMS,
  };
}

export function clearServerCachesForTest() {
  runningRoomCache.clear();
  matchStateCache.clear();
}

export async function withRoomLock(roomId, taskFn) {
  const prev = roomLocks.get(roomId) || Promise.resolve();
  let release;
  const nextGate = new Promise((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => nextGate);
  roomLocks.set(roomId, chained);

  await prev;
  try {
    return await taskFn();
  } finally {
    release();
    if (roomLocks.get(roomId) === chained) {
      roomLocks.delete(roomId);
    }
  }
}

export function getMatchAssets() {
  return { config: configData, world: worldData };
}

export function generateRoomCode(length = 6) {
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return code;
}

export function sanitizeRoomForClient({ room, players, viewerUserId }) {
  const safePlayers = (players || []).map((p) => ({
    id: p.id,
    teamId: p.team_id,
    userId: p.user_id,
    codename: p.codename,
    color: p.color,
    isBot: Boolean(p.is_bot),
    botProfileId: p.bot_profile_id || null,
    isReady: Boolean(p.is_ready),
    isHost: Boolean(p.user_id && p.user_id === room.host_user_id),
  }));

  const meRow = (players || []).find((p) => !p.is_bot && p.user_id === viewerUserId) || null;

  return {
    room: {
      id: room.id,
      code: room.code,
      hostUserId: room.host_user_id,
      status: room.status,
      maxPlayers: room.max_players,
      fillBots: Boolean(room.fill_bots),
      tickIntervalMs: room.tick_interval_ms,
      createdAt: room.created_at,
    },
    players: safePlayers,
    myPlayer: meRow
      ? {
          teamId: meRow.team_id,
          userId: meRow.user_id,
          codename: meRow.codename,
          color: meRow.color,
          isReady: Boolean(meRow.is_ready),
          isHost: meRow.user_id === room.host_user_id,
          channelKey: meRow.channel_key,
        }
      : null,
  };
}

export async function broadcastLobbyState({ room, players, broadcastFn = sendRealtimeBroadcastBatch }) {
  const safePlayers = (players || []).map((p) => ({
    id: p.id,
    teamId: p.team_id,
    userId: p.user_id,
    codename: p.codename,
    color: p.color,
    isBot: Boolean(p.is_bot),
    botProfileId: p.bot_profile_id || null,
    isReady: Boolean(p.is_ready),
    isHost: Boolean(p.user_id && p.user_id === room.host_user_id),
  }));

  return broadcastFn([
    {
      topic: getRoomLobbyTopic({ roomId: room.id }),
      event: 'lobby_update',
      payload: {
        room: {
          id: room.id,
          code: room.code,
          hostUserId: room.host_user_id,
          status: room.status,
          maxPlayers: room.max_players,
          fillBots: Boolean(room.fill_bots),
          tickIntervalMs: room.tick_interval_ms,
        },
        players: safePlayers,
      },
    },
  ]);
}

// Carrega sala + jogadores em paralelo (Promise.all) e usa cache curto apenas quando a sala já está RUNNING!
export async function loadRoomAndMember({ admin, roomId, userId, allowCache = false }) {
  if (allowCache) {
    const cached = runningRoomCache.get(roomId);
    if (cached && Date.now() < cached.expiresAt) {
      const myCached = cached.players.find((p) => !p.is_bot && p.user_id === userId);
      if (myCached) {
        return { ok: true, room: cached.room, players: cached.players, myPlayer: myCached };
      }
    }
  }

  const [roomRes, playersRes] = await Promise.all([
    admin.from('bt_rooms').select('*').eq('id', roomId).maybeSingle(),
    admin.from('bt_room_players').select('*').eq('room_id', roomId).order('team_id', { ascending: true }),
  ]);

  if (roomRes.error || !roomRes.data) {
    return { ok: false, status: 404, error: { code: 'ROOM_NOT_FOUND', message: 'Sala não encontrada.' } };
  }

  if (playersRes.error) {
    return { ok: false, status: 500, error: { code: 'DB_ERROR', message: 'Erro ao carregar jogadores da sala.' } };
  }

  const room = roomRes.data;
  const players = playersRes.data || [];

  if (room.status === 'RUNNING') {
    const now = Date.now();
    pruneBoundedCache(runningRoomCache, (e) => e.expiresAt, now);
    runningRoomCache.delete(roomId);
    runningRoomCache.set(roomId, {
      room,
      players,
      expiresAt: now + RUNNING_ROOM_CACHE_TTL_MS,
    });
  } else {
    runningRoomCache.delete(roomId);
  }

  const myPlayer = players.find((p) => !p.is_bot && p.user_id === userId);
  if (!myPlayer) {
    return { ok: false, status: 403, error: { code: 'NOT_A_MEMBER', message: 'Você não pertence a esta sala.' } };
  }

  return { ok: true, room, players, myPlayer };
}

export function buildMatchParticipants({ humanPlayers, maxPlayers, fillBots, world = worldData, config = configData }) {
  const participants = humanPlayers.map((p) => ({
    teamId: p.team_id,
    userId: p.user_id,
    isBot: false,
    botProfileId: null,
    codename: p.codename,
    color: p.color,
    initialCredits: config.match.initialCredits,
  }));

  const botRowsToInsert = [];

  if (fillBots && participants.length < maxPlayers) {
    const usedTeamIds = new Set(participants.map((p) => p.teamId));
    let botIdx = 0;

    for (let slot = 1; slot <= maxPlayers && participants.length < maxPlayers; slot += 1) {
      const candidateTeamId = `team_${slot}`;
      if (usedTeamIds.has(candidateTeamId)) continue;
      const profile = world.rivals[botIdx % world.rivals.length];
      botIdx += 1;

      participants.push({
        teamId: candidateTeamId,
        userId: null,
        isBot: true,
        botProfileId: profile.id,
        codename: profile.codename,
        color: profile.color,
        initialCredits: profile.initialCredits ?? config.match.initialCredits,
        graceSeconds: profile.graceSeconds,
      });

      botRowsToInsert.push({
        team_id: candidateTeamId,
        user_id: null,
        codename: profile.codename,
        color: profile.color,
        is_bot: true,
        bot_profile_id: profile.id,
        is_ready: true,
      });
    }
  }

  return { participants, botRowsToInsert };
}

export function createAuthoritativeInitialState({ roomId, participants, config = configData, world = worldData }) {
  return createServerState({
    matchId: roomId,
    mode: MATCH_MODE.MULTIPLAYER,
    participants,
    config,
    world,
  });
}

// Carrega bt_matches, roda catchUpTicks (tempo real decorrido), aplica mutação opcional
// serializada por sala + trava otimista em `version`, e dispara broadcast filtrado por jogador!
export async function syncAndMutateMatch({
  admin,
  room,
  players,
  actorTeamId,
  action = null,
  actions = null,
  nowMs = null,
  config = configData,
  world = worldData,
  broadcastFn = broadcastViewsToHumans,
  awaitBroadcast = true,
  excludeActorFromBroadcast = false,
}) {
  const lockStart = Date.now();
  const actionList = Array.isArray(actions)
    ? actions.filter(Boolean)
    : action
    ? [action]
    : [];

  return withRoomLock(room.id, async () => {
    const lockWaitMs = Date.now() - lockStart;
    const tickMs = Math.max(500, room.tick_interval_ms || config.match.tickMs || 1000);
    let dbMs = 0;

    for (let attempt = 0; attempt < MAX_VERSION_RETRIES; attempt += 1) {
      // Avalia o relógio DENTRO do lock para nunca usar timestamp vencido de fila!
      const effectiveNowMs = typeof nowMs === 'number' ? nowMs : Date.now();
      let matchRow = null;
      let usedCache = false;

      if (attempt === 0) {
        const cached = matchStateCache.get(room.id);
        if (cached && effectiveNowMs - cached.cachedAt < MATCH_STATE_CACHE_TTL_MS) {
          matchRow = cached.row;
          usedCache = true;
        }
      }

      if (!matchRow) {
        const tSel = Date.now();
        const { data: loadedRow, error: loadErr } = await admin
          .from('bt_matches')
          .select('room_id, server_state, version, last_tick_at')
          .eq('room_id', room.id)
          .maybeSingle();
        dbMs += Date.now() - tSel;

        if (loadErr || !loadedRow) {
          matchStateCache.delete(room.id);
          return {
            ok: false,
            status: 404,
            error: { code: 'MATCH_NOT_FOUND', message: 'Partida ainda não foi iniciada.' },
          };
        }
        matchRow = loadedRow;
        seedMatchCache({
          roomId: room.id,
          serverState: loadedRow.server_state,
          version: loadedRow.version,
          lastTickAt: loadedRow.last_tick_at,
          nowMs: effectiveNowMs,
        });
      }

      const baseState = matchRow.server_state;
      const lastTickMs = new Date(matchRow.last_tick_at).getTime();
      // Tolerância de 50ms evita rejeitar um pulso que chegou a 960ms (que causaria pausa de 2s!)
      const TICK_TOLERANCE_MS = 50;
      const elapsedSinceLastTick = Number.isFinite(lastTickMs) ? effectiveNowMs - lastTickMs : 0;
      const pendingTicks =
        baseState.status === MATCH_STATUS.RUNNING && Number.isFinite(lastTickMs)
          ? Math.max(0, Math.floor((elapsedSinceLastTick + TICK_TOLERANCE_MS) / tickMs))
          : 0;

      const cappedTicks = Math.min(pendingTicks, 30);
      let nextState =
        cappedTicks > 0
          ? advanceTicks({ state: baseState, ticks: cappedTicks, config, world, maxCatchUp: 30 })
          : baseState;

      let nextTickAtMs = Number.isFinite(lastTickMs) ? lastTickMs : effectiveNowMs;
      if (cappedTicks > 0) {
        const anchored = lastTickMs + cappedTicks * tickMs;
        // Mantém a cadência ancorada em múltiplos exatos de tickMs, sem ficar preso no passado após pausas longas
        nextTickAtMs = effectiveNowMs - anchored > tickMs ? effectiveNowMs : anchored;
      }
      const nextTickAt = cappedTicks > 0 ? new Date(nextTickAtMs).toISOString() : matchRow.last_tick_at;
      const nextTickInMs =
        nextState.status === MATCH_STATUS.RUNNING
          ? Math.max(80, Math.round(nextTickAtMs + tickMs - effectiveNowMs))
          : tickMs;

      const actionResults = [];
      let anyActionOk = actionList.length === 0;
      let firstError = null;
      for (const act of actionList) {
        const dispatched = dispatchAction({
          state: nextState,
          actorTeamId,
          action: act,
          config,
          world,
        });
        actionResults.push({ ok: dispatched.ok, error: dispatched.error });
        if (dispatched.ok) {
          nextState = dispatched.state;
          anyActionOk = true;
        } else if (!firstError) {
          firstError = dispatched.error;
        }
      }

      const overallOk = actionList.length <= 1 ? (actionResults[0]?.ok ?? true) : anyActionOk;
      const overallError = overallOk ? null : firstError;
      const stateChanged = nextState.version !== matchRow.version;

      // Nada mudou (ex: pulso duplicado ou ação rejeitada)
      if (!stateChanged) {
        // Se uma ação falhou contra cache, confirma 1x no banco antes de rejeitar (seguro em serverless multi-instância)
        if (usedCache && actionList.length > 0 && !overallOk) {
          matchStateCache.delete(room.id);
          continue;
        }
        return {
          ok: overallOk,
          status: overallOk ? 200 : 400,
          error: overallError,
          results: actionResults,
          ticked: false,
          nextTickInMs,
          timings: { lockWaitMs, dbMs, cacheHit: usedCache },
          state: nextState,
          view: projectClientView({ state: nextState, viewerTeamId: actorTeamId, config }),
        };
      }

      // Gravação com Trava Otimista (`eq('version', matchRow.version)`)
      const nowIso = new Date(effectiveNowMs).toISOString();
      const tUpd = Date.now();
      const { data: updated, error: updateErr } = await admin
        .from('bt_matches')
        .update({
          server_state: nextState,
          version: nextState.version,
          last_tick_at: nextTickAt,
          updated_at: nowIso,
        })
        .eq('room_id', room.id)
        .eq('version', matchRow.version)
        .select('version')
        .maybeSingle();
      dbMs += Date.now() - tUpd;

      if (updateErr) {
        matchStateCache.delete(room.id);
        return {
          ok: false,
          status: 500,
          error: { code: 'DB_WRITE_ERROR', message: 'Falha ao salvar estado da partida.' },
        };
      }

      // Conflito otimista: limpa cache e refaz leitura fresca no próximo attempt!
      if (!updated) {
        matchStateCache.delete(room.id);
        continue;
      }

      // Gravação aceita: atualiza cache write-through para o próximo clique/tick levar apenas 1 query!
      seedMatchCache({
        roomId: room.id,
        serverState: nextState,
        version: nextState.version,
        lastTickAt: nextTickAt,
        nowMs: effectiveNowMs,
      });

      if (nextState.status === MATCH_STATUS.FINISHED && room.status !== 'FINISHED') {
        invalidateRoomCache(room.id);
        await admin
          .from('bt_rooms')
          .update({ status: 'FINISHED', updated_at: nowIso })
          .eq('id', room.id);
      }

      // Broadcast individual (Fog of War) para os outros jogadores humanos (sem travar a resposta HTTP quando awaitBroadcast=false!)
      const humanPlayers = players.filter((p) => !p.is_bot && p.channel_key);
      const targetHumans = excludeActorFromBroadcast
        ? humanPlayers.filter((p) => p.team_id !== actorTeamId)
        : humanPlayers;

      if (targetHumans.length > 0) {
        const broadcastPromise = broadcastFn({
          roomId: room.id,
          humanPlayers: targetHumans,
          projectForTeam: (tid) => projectClientView({ state: nextState, viewerTeamId: tid, config }),
        });

        if (awaitBroadcast) {
          await broadcastPromise;
        } else {
          broadcastPromise.catch((err) => {
            console.warn('[matchServer] broadcast background error:', err?.message || err);
          });
        }
      }

      return {
        ok: overallOk,
        status: overallOk ? 200 : 400,
        error: overallError,
        results: actionResults,
        ticked: cappedTicks > 0,
        nextTickInMs,
        timings: { lockWaitMs, dbMs, cacheHit: usedCache },
        state: nextState,
        view: projectClientView({ state: nextState, viewerTeamId: actorTeamId, config }),
      };
    }

    return {
      ok: false,
      status: 409,
      error: { code: 'VERSION_CONFLICT', message: 'Conflito momentâneo de sincronização. Tente novamente.' },
    };
  });
}
