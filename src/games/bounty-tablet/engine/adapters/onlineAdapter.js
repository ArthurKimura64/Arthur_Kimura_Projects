import { MATCH_MODE, MATCH_STATUS, ACTION_TYPES } from '../core/constants.js';
import { evaluateModalAnswer, computeSliderPosition, SLIDER_START_POS } from '../core/minigameEngine.js';
import {
  OPTIMISTIC_HUNTER_PREFIX,
  applyPendingOptimisticActions,
  remapTempHunterIdsInPayload,
  payloadHasUnresolvedTempHunterId,
} from './optimisticView.js';
import {
  getPrivateViewTopic,
  getRoomPresenceTopic,
} from '../../../../lib/supabase/realtimeTopics.js';

// Eleição determinística de pulsador (tick leader) via Supabase Presence:
// Entre todos os jogadores online na sala, o menor `teamId` (ex: team_1) envia o pulso de tick.
export function electTickLeader(presenceState) {
  const onlineTeamIds = [];
  for (const entries of Object.values(presenceState || {})) {
    for (const item of entries || []) {
      if (item?.teamId) onlineTeamIds.push(item.teamId);
    }
  }
  if (onlineTeamIds.length === 0) return null;
  onlineTeamIds.sort();
  return onlineTeamIds[0];
}

// Aplica atualização apenas se for mais nova (evita flicker de pacotes fora de ordem)
export function shouldAcceptViewUpdate(currentView, incomingView) {
  if (!incomingView) return false;
  if (!currentView) return true;
  if (incomingView.matchId !== currentView.matchId) return true;
  return (incomingView.version || 0) >= (currentView.version || 0);
}

// Calcula o delay exato até o próximo pulso compensando o RTT medido (cadência firme de 1.000s!)
export function computeCalibratedTickDelay({ nextTickInMs, rttMs = 0, tickIntervalMs = 1000 }) {
  const target = typeof nextTickInMs === 'number' && Number.isFinite(nextTickInMs)
    ? nextTickInMs
    : tickIntervalMs;
  const compensated = Math.round(target - Math.max(0, rttMs) * 0.85);
  return Math.max(120, Math.min(tickIntervalMs, compensated));
}

// Remove qualquer canal residual com o mesmo tópico antes de recriar (previne
// "cannot add `presence` callbacks ... after `subscribe()`" no React Strict Mode!)
async function removeExistingChannelByTopic(client, topic) {
  if (!client || typeof client.getChannels !== 'function') return;
  const fullTopic = topic.startsWith('realtime:') ? topic : `realtime:${topic}`;
  const matches = client
    .getChannels()
    .filter((c) => c && (c.topic === fullTopic || c.topic === topic || c.name === topic));

  for (const ch of matches) {
    try {
      await client.removeChannel(ch);
    } catch {
      // Ignora erro transitório de desconexão
    }
  }
}

function requiresServerRoundGeneration(modal, value) {
  if (!modal) return false;
  if (modal.mode === 'HEX') {
    const hit = modal.options?.find((o) => o.id === value)?.isIntruder;
    return Boolean(hit && (modal.round || 1) < (modal.totalRounds || 1));
  }
  if (modal.mode === 'CODEMATCH') {
    return Boolean(value === modal.targetCode && (modal.round || 1) < (modal.totalRounds || 1));
  }
  if (modal.mode === 'SLIDER_SYNC') {
    const pos =
      value && typeof value === 'object'
        ? computeSliderPosition({
            elapsedMs: value.elapsedMs,
            speed: modal.speed,
            startPos: modal.sliderStartPos ?? SLIDER_START_POS,
          })
        : Number(value);
    const inside = pos >= modal.zoneStart - 1.5 && pos <= modal.zoneStart + modal.zoneWidth + 1.5;
    return Boolean(inside && modal.locksDone + 1 < modal.locksTarget);
  }
  if (modal.mode === 'CIPHER_MATH') {
    const already = modal.selectedIds?.includes(value);
    const nextSel = already
      ? modal.selectedIds.filter((id) => id !== value)
      : [...(modal.selectedIds || []), value];
    const sum = (modal.chips || [])
      .filter((c) => nextSel.includes(c.id))
      .reduce((acc, c) => acc + c.value, 0);
    return Boolean(sum === modal.targetSum && (modal.round || 1) < (modal.totalRounds || 1));
  }
  return false;
}

// Adaptador Online (Supabase Realtime + Next.js Route Handlers em /api/bounty/*)
// Previsão otimista em 0ms + loop de tick autocalibrado por RTT + watchdog contra aba em segundo plano!
export function createOnlineAdapter({
  roomId,
  teamId,
  channelKey,
  userId,
  config = null,
  initialView = null,
  tickIntervalMs = 1000,
  supabaseClient,
  getToken,
  fetchImpl = globalThis.fetch?.bind(globalThis),
  apiBase = '/api/bounty',
}) {
  let currentView = initialView || null;
  let lastError = null;
  let connectionState = 'CONNECTING';
  let isTickLeader = false;
  let viewChannel = null;
  let presenceChannel = null;

  // Controle de cadência autocalibrada (substitui o antigo setInterval que pulava ticks!)
  let tickTimeoutId = null;
  let watchdogTimerId = null;
  let tickInFlight = false;
  let smoothedRttMs = 160;
  let lastElapsedValue = initialView?.elapsed ?? -1;
  let lastElapsedAdvanceAt = initialView ? Date.now() : 0;

  let queuedRequests = [];
  let drainingQueue = false;
  let actionsInFlight = 0;
  let connectPromise = null;
  let destroyed = false;

  // Fila de operações otimistas ainda em trânsito + remapeamento de IDs provisórios de recrutamento
  let nextOpId = 1;
  let pendingOps = [];
  const tempHunterIdMap = new Map();
  const failedTempHunterIds = new Set();

  // Estado otimista do minigame ativo (0ms no clique + validação em lote no servidor)
  let optimisticModal = null;

  const listeners = new Set();

  function buildEffectiveView() {
    if (!currentView) return null;

    let view = config && pendingOps.length > 0
      ? applyPendingOptimisticActions({ baseView: currentView, pendingOps, config })
      : currentView;

    if (
      optimisticModal &&
      view.me?.activeModal &&
      view.me.activeModal.id === optimisticModal.modalId
    ) {
      view = {
        ...view,
        me: {
          ...view.me,
          activeModal: optimisticModal.closedOptimistically
            ? null
            : { ...optimisticModal.modal },
        },
      };
    }

    return view;
  }

  function getSnapshot() {
    return {
      mode: MATCH_MODE.MULTIPLAYER,
      paused: false,
      lastError,
      connectionState,
      isTickLeader,
      pendingActions: pendingOps.length,
      view: buildEffectiveView(),
    };
  }

  function emit() {
    const snap = getSnapshot();
    for (const fn of listeners) fn(snap);
  }

  function recordRtt(rttMs) {
    if (typeof rttMs !== 'number' || !Number.isFinite(rttMs)) return;
    const clamped = Math.max(20, Math.min(900, rttMs));
    smoothedRttMs = Math.round(smoothedRttMs * 0.65 + clamped * 0.35);
  }

  function applyIncomingView(nextView, { clearOptimisticForModalId = null } = {}) {
    if (!shouldAcceptViewUpdate(currentView, nextView)) return false;

    const incomingElapsed = typeof nextView?.elapsed === 'number' ? nextView.elapsed : lastElapsedValue;
    if (incomingElapsed > lastElapsedValue) {
      lastElapsedValue = incomingElapsed;
      lastElapsedAdvanceAt = Date.now();
    }

    currentView = nextView;
    lastError = null;

    const serverModal = nextView?.me?.activeModal || null;
    if (optimisticModal) {
      if (!serverModal || serverModal.id !== optimisticModal.modalId) {
        optimisticModal = null;
      } else if (clearOptimisticForModalId === optimisticModal.modalId && optimisticModal.pendingValues.length === 0) {
        optimisticModal = null;
      } else if (!optimisticModal.closedOptimistically && optimisticModal.modal) {
        optimisticModal = {
          ...optimisticModal,
          modal: {
            ...optimisticModal.modal,
            remainingSeconds: Math.min(optimisticModal.modal.remainingSeconds, serverModal.remainingSeconds),
          },
        };
      }
    }

    emit();
    return true;
  }

  async function authedFetch(path, { method = 'GET', body = null } = {}) {
    const token = await getToken?.();
    if (!token) {
      return {
        ok: false,
        rttMs: 0,
        error: { code: 'UNAUTHENTICATED', message: 'Faça login em "/jogos/login" para jogar online.' },
      };
    }

    const startedAt = Date.now();
    try {
      const res = await fetchImpl(`${apiBase}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: body ? JSON.stringify(body) : undefined,
      });

      const rttMs = Date.now() - startedAt;
      recordRtt(rttMs);

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        return {
          ok: false,
          rttMs,
          error: data.error || { code: `HTTP_${res.status}`, message: data.message || 'Erro de comunicação com o servidor.' },
        };
      }
      return { ok: true, rttMs, data };
    } catch (err) {
      return {
        ok: false,
        rttMs: Date.now() - startedAt,
        error: { code: 'NETWORK_ERROR', message: err?.message || 'Falha de rede ao contactar servidor.' },
      };
    }
  }

  function stopTickPulse() {
    if (tickTimeoutId !== null) {
      clearTimeout(tickTimeoutId);
      tickTimeoutId = null;
    }
  }

  function scheduleNextTick(delayMs) {
    stopTickPulse();
    if (destroyed || !isTickLeader) return;
    if (currentView?.status === MATCH_STATUS.FINISHED) return;

    const safeDelay = Math.max(100, Math.min(tickIntervalMs, Math.round(delayMs)));
    tickTimeoutId = setTimeout(runTickPulse, safeDelay);
  }

  async function runTickPulse() {
    tickTimeoutId = null;
    if (destroyed || !isTickLeader) return;
    if (currentView?.status === MATCH_STATUS.FINISHED) return;

    // Evita apenas duplicidade de tick; ações em voo já são serializadas pelo lock compartilhado do servidor!
    if (tickInFlight) {
      scheduleNextTick(120);
      return;
    }
    if (actionsInFlight > 0 && Date.now() - lastElapsedAdvanceAt < tickIntervalMs * 1.4) {
      scheduleNextTick(90);
      return;
    }

    tickInFlight = true;
    const res = await authedFetch('/tick', {
      method: 'POST',
      body: { roomId },
    });
    tickInFlight = false;

    if (destroyed || !isTickLeader) return;

    if (res.ok && res.data?.view) {
      applyIncomingView(res.data.view);
    }

    if (currentView?.status === MATCH_STATUS.FINISHED) return;

    const nextDelay = computeCalibratedTickDelay({
      nextTickInMs: res.ok ? res.data?.nextTickInMs : tickIntervalMs,
      rttMs: smoothedRttMs,
      tickIntervalMs,
    });
    scheduleNextTick(nextDelay);
  }

  function startTickPulse(initialDelayMs = null) {
    if (!isTickLeader || destroyed) return;
    const delay = initialDelayMs !== null
      ? initialDelayMs
      : Math.max(150, tickIntervalMs - Math.min(smoothedRttMs, tickIntervalMs - 200));
    scheduleNextTick(delay);
  }

  function stopWatchdog() {
    if (watchdogTimerId !== null) {
      clearInterval(watchdogTimerId);
      watchdogTimerId = null;
    }
  }

  // Watchdog de segurança: se o líder estiver com a aba minimizada (throttled pelo navegador)
  // ou algum pacote Realtime cair, a aba visível ativa dispara 1 pulso de resgate após 2.2s!
  function startWatchdog() {
    stopWatchdog();
    const staleThreshold = Math.max(2200, tickIntervalMs * 2.2);
    watchdogTimerId = setInterval(async () => {
      if (destroyed || tickInFlight || actionsInFlight > 0) return;
      if (!currentView || currentView.status !== MATCH_STATUS.RUNNING) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (Date.now() - lastElapsedAdvanceAt < staleThreshold) return;

      tickInFlight = true;
      const res = await authedFetch('/tick', {
        method: 'POST',
        body: { roomId },
      });
      tickInFlight = false;

      if (!destroyed && res.ok && res.data?.view) {
        applyIncomingView(res.data.view);
        if (isTickLeader) {
          scheduleNextTick(
            computeCalibratedTickDelay({
              nextTickInMs: res.data?.nextTickInMs,
              rttMs: smoothedRttMs,
              tickIntervalMs,
            })
          );
        }
      }
    }, Math.max(1000, tickIntervalMs));
  }

  async function syncStateFromServer() {
    if (destroyed) return;
    const res = await authedFetch(`/state?roomId=${encodeURIComponent(roomId)}`, { method: 'GET' });
    if (destroyed) return;
    if (res.ok && res.data?.view) {
      applyIncomingView(res.data.view);
      if (isTickLeader && typeof res.data?.nextTickInMs === 'number') {
        scheduleNextTick(
          computeCalibratedTickDelay({
            nextTickInMs: res.data.nextTickInMs,
            rttMs: smoothedRttMs,
            tickIntervalMs,
          })
        );
      }
    } else if (!res.ok) {
      lastError = res.error;
      emit();
    }
  }

  function cleanupChannels() {
    stopTickPulse();
    stopWatchdog();
    isTickLeader = false;
    if (supabaseClient) {
      if (viewChannel) {
        try { supabaseClient.removeChannel(viewChannel); } catch { /* ignore */ }
      }
      if (presenceChannel) {
        try { supabaseClient.removeChannel(presenceChannel); } catch { /* ignore */ }
      }
    }
    viewChannel = null;
    presenceChannel = null;
  }

  // Single-flight: chamadas repetidas (ex: React 19 Strict Mode) reutilizam a mesma conexão!
  function connect() {
    if (destroyed) return Promise.resolve();
    if (connectPromise) return connectPromise;

    connectPromise = (async () => {
      connectionState = 'CONNECTING';
      emit();

      if (!currentView) {
        await syncStateFromServer();
        if (destroyed) return;
      }

      if (!supabaseClient) {
        connectionState = 'DISCONNECTED';
        lastError = { code: 'NO_SUPABASE', message: 'Cliente Supabase indisponível.' };
        emit();
        return;
      }

      const viewTopic = getPrivateViewTopic({ roomId, channelKey });
      const presenceTopic = getRoomPresenceTopic({ roomId });

      await removeExistingChannelByTopic(supabaseClient, viewTopic);
      await removeExistingChannelByTopic(supabaseClient, presenceTopic);
      if (destroyed) return;

      startWatchdog();

      // 2. Canal privado de projeção (Fog of War exclusivo desta equipe)
      let hadInitialSubscribe = false;
      const vChannel = supabaseClient
        .channel(viewTopic, { config: { broadcast: { self: false } } })
        .on('broadcast', { event: 'view_update' }, (msg) => {
          if (destroyed) return;
          const incoming = msg?.payload?.view;
          if (incoming) applyIncomingView(incoming);
        });
      viewChannel = vChannel;
      vChannel.subscribe((status) => {
        if (destroyed) return;
        if (status === 'SUBSCRIBED') {
          connectionState = 'CONNECTED';
          if (hadInitialSubscribe) {
            syncStateFromServer();
          }
          hadInitialSubscribe = true;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          connectionState = 'RECONNECTING';
        } else if (status === 'CLOSED') {
          connectionState = 'DISCONNECTED';
        }
        emit();
      });

      // 3. Presence da sala para eleição automática do pulsador de tick
      const pChannel = supabaseClient
        .channel(presenceTopic, { config: { presence: { key: teamId } } })
        .on('presence', { event: 'sync' }, () => {
          if (destroyed) return;
          const leader = electTickLeader(pChannel.presenceState());
          const nextLeader = leader === teamId;
          if (nextLeader !== isTickLeader) {
            isTickLeader = nextLeader;
            if (isTickLeader) startTickPulse();
            else stopTickPulse();
            emit();
          }
        });
      presenceChannel = pChannel;
      pChannel.subscribe(async (status) => {
        if (destroyed || status !== 'SUBSCRIBED') return;
        try {
          await pChannel.track({ teamId, userId, onlineAt: Date.now() });
        } catch {
          // Ignora falha transitória durante desconexão
        }
      });
    })();

    return connectPromise;
  }

  function canCoalesceQueuedItem(item) {
    if (!item) return false;
    // HIRE_HUNTER_OFFER e MODAL_ANSWER mantêm envio isolado p/ remapeamento de opt_h_* e controle de modal
    if (item.hireMeta || item.modalBatchId) return false;
    if (item.type === ACTION_TYPES.START_SECTOR_SIEGE) return false;
    return true;
  }

  async function executeBatchChunk(chunk) {
    const isBatchCall = chunk.length > 1;
    const body = isBatchCall
      ? {
          roomId,
          actions: chunk.map((it) => ({ type: it.type, payload: it.resolvedPayload })),
        }
      : {
          roomId,
          type: chunk[0].type,
          payload: chunk[0].resolvedPayload,
        };

    const res = await authedFetch('/action', {
      method: 'POST',
      body,
    });

    if (destroyed) {
      for (const it of chunk) {
        it.resolve({ ok: false, error: { code: 'DESTROYED', message: 'Conexão encerrada.' } });
      }
      return;
    }

    const doneOpIds = new Set(chunk.map((it) => it.optimisticOpId).filter((id) => id !== null));
    if (doneOpIds.size > 0) {
      pendingOps = pendingOps.filter((op) => !doneOpIds.has(op.id));
    }

    if (res.ok) {
      const first = chunk[0];
      // Remapeia ID provisório (`opt_h_*`) -> ID real do servidor para ações enfileiradas em seguida!
      if (!isBatchCall && first.hireMeta && res.data?.view?.me?.roster) {
        const addedUnits = res.data.view.me.roster.filter(
          (h) => !first.hireMeta.existingIds.has(h.id)
        );
        const matched =
          addedUnits.find((h) => first.hireMeta.offerName && h.name === first.hireMeta.offerName) ||
          addedUnits[0];
        if (matched?.id) {
          tempHunterIdMap.set(first.hireMeta.tempHunterId, matched.id);
          pendingOps = pendingOps.map((op) => ({
            ...op,
            payload: remapTempHunterIdsInPayload(op.payload, tempHunterIdMap),
          }));
        }
      }

      const modalBatchId = !isBatchCall ? first.modalBatchId : null;
      if (res.data?.view) {
        const accepted = applyIncomingView(res.data.view, { clearOptimisticForModalId: modalBatchId });
        if (!accepted) emit();
      } else {
        lastError = null;
        emit();
      }

      if (isTickLeader && typeof res.data?.nextTickInMs === 'number') {
        scheduleNextTick(
          computeCalibratedTickDelay({
            nextTickInMs: res.data.nextTickInMs,
            rttMs: smoothedRttMs,
            tickIntervalMs,
          })
        );
      }

      const itemResults = Array.isArray(res.data?.results) ? res.data.results : null;
      chunk.forEach((it, idx) => {
        const itemRes = itemResults?.[idx];
        if (itemRes) {
          it.resolve({ ok: Boolean(itemRes.ok), error: itemRes.error || null });
        } else {
          it.resolve({ ok: true, error: null });
        }
      });
      return;
    }

    for (const it of chunk) {
      if (it.hireMeta?.tempHunterId) {
        failedTempHunterIds.add(it.hireMeta.tempHunterId);
        pendingOps = pendingOps.filter((op) => {
          const p = op.payload;
          if (!p) return true;
          if (p.hunterId === it.hireMeta.tempHunterId) return false;
          if (Array.isArray(p.hunterIds) && p.hunterIds.includes(it.hireMeta.tempHunterId)) return false;
          return true;
        });
      }
      if (it.modalBatchId && optimisticModal?.modalId === it.modalBatchId) {
        optimisticModal = null;
      }
    }

    lastError = res.error;
    emit();
    for (const it of chunk) {
      it.resolve({ ok: false, error: res.error });
    }
  }

  async function drainActionQueue() {
    if (drainingQueue) return;
    drainingQueue = true;

    try {
      while (queuedRequests.length > 0 && !destroyed) {
        const chunk = [];
        while (queuedRequests.length > 0 && chunk.length < 6) {
          const nextItem = queuedRequests[0];
          const resolvedPayload = remapTempHunterIdsInPayload(nextItem.payload, tempHunterIdMap);

          // Se a ação ainda referencia um ID provisório (ex: contratação anterior falhou), aborta localmente
          if (payloadHasUnresolvedTempHunterId(resolvedPayload)) {
            queuedRequests.shift();
            if (nextItem.optimisticOpId !== null) {
              pendingOps = pendingOps.filter((op) => op.id !== nextItem.optimisticOpId);
            }
            const depErr = {
              code: 'OPTIMISTIC_DEPENDENCY_FAILED',
              message: 'Recrutamento anterior não foi confirmado pelo servidor.',
            };
            lastError = depErr;
            emit();
            nextItem.resolve({ ok: false, error: depErr });
            continue;
          }

          if (chunk.length > 0 && (!canCoalesceQueuedItem(chunk[0]) || !canCoalesceQueuedItem(nextItem))) {
            break;
          }

          queuedRequests.shift();
          chunk.push({ ...nextItem, resolvedPayload });

          if (!canCoalesceQueuedItem(nextItem)) break;
        }

        if (chunk.length === 0) continue;

        actionsInFlight += 1;
        try {
          await executeBatchChunk(chunk);
        } finally {
          actionsInFlight = Math.max(0, actionsInFlight - 1);
        }
      }
    } finally {
      drainingQueue = false;
      if (queuedRequests.length > 0 && !destroyed) {
        drainActionQueue();
      }
    }
  }

  function enqueueServerAction(
    type,
    payload = {},
    { modalBatchId = null, optimisticOpId = null, hireMeta = null } = {}
  ) {
    return new Promise((resolve) => {
      if (destroyed) {
        resolve({ ok: false, error: { code: 'DESTROYED', message: 'Conexão encerrada.' } });
        return;
      }
      queuedRequests.push({
        type,
        payload,
        modalBatchId,
        optimisticOpId,
        hireMeta,
        resolve,
      });
      drainActionQueue();
    });
  }

  function sendAction(type, payload = {}) {
    if (destroyed) return Promise.resolve({ ok: false, error: { code: 'DESTROYED', message: 'Conexão encerrada.' } });

    // 1. Minigames otimistas em 0ms + lote autoritativo no servidor
    if (type === ACTION_TYPES.MODAL_ANSWER && !Array.isArray(payload?.values)) {
      const serverModal = currentView?.me?.activeModal;
      if (serverModal && (!payload?.modalId || payload.modalId === serverModal.id)) {
        const baseModal =
          optimisticModal?.modalId === serverModal.id ? optimisticModal.modal : serverModal;
        const pendingValues =
          optimisticModal?.modalId === serverModal.id ? [...optimisticModal.pendingValues] : [];

        const needsServerRandom = requiresServerRoundGeneration(baseModal, payload?.value);

        if (needsServerRandom) {
          const batchValues = [...pendingValues, payload?.value];
          optimisticModal = { modalId: serverModal.id, modal: baseModal, pendingValues: [] };
          return enqueueServerAction(
            ACTION_TYPES.MODAL_ANSWER,
            { modalId: serverModal.id, values: batchValues },
            { modalBatchId: serverModal.id }
          );
        }

        const evalRes = evaluateModalAnswer({ modal: baseModal, value: payload?.value });
        if (evalRes.outcome === 'IGNORED') {
          return Promise.resolve({ ok: true, error: null });
        }

        const nextPending = [...pendingValues, payload?.value];

        if (evalRes.outcome === 'CONTINUE') {
          const penalizedTime = evalRes.modal.remainingSeconds < baseModal.remainingSeconds;
          if (penalizedTime) {
            // Sincroniza imediatamente penalidades de tempo (-1s/-2s ou REVER) para manter o cerco/hack alinhado!
            optimisticModal = {
              modalId: serverModal.id,
              modal: evalRes.modal,
              pendingValues: [],
            };
            emit();
            return enqueueServerAction(
              ACTION_TYPES.MODAL_ANSWER,
              { modalId: serverModal.id, values: nextPending },
              { modalBatchId: serverModal.id }
            );
          }

          optimisticModal = {
            modalId: serverModal.id,
            modal: evalRes.modal,
            pendingValues: nextPending,
          };
          emit();
          return Promise.resolve({ ok: true, error: null });
        }

        optimisticModal = {
          modalId: serverModal.id,
          modal: evalRes.modal,
          closedOptimistically: true,
          pendingValues: [],
        };
        emit();
        return enqueueServerAction(
          ACTION_TYPES.MODAL_ANSWER,
          { modalId: serverModal.id, values: nextPending },
          { modalBatchId: serverModal.id }
        );
      }
    }

    if (type === ACTION_TYPES.USE_AUTO_PURGE) {
      optimisticModal = null;
    }

    // 2. Previsão otimista em 0ms para todas as outras ações do jogo!
    const normalizedPayload = remapTempHunterIdsInPayload(payload, tempHunterIdMap);
    let hireMeta = null;

    if (type === ACTION_TYPES.HIRE_HUNTER_OFFER && normalizedPayload?.offerId && currentView?.me) {
      const tempHunterId = `${OPTIMISTIC_HUNTER_PREFIX}${normalizedPayload.offerId}`;
      tempHunterIdMap.delete(tempHunterId);
      failedTempHunterIds.delete(tempHunterId);
      const offer = (currentView.hunterOffers || []).find((o) => o.id === normalizedPayload.offerId);
      hireMeta = {
        tempHunterId,
        offerName: offer?.name || null,
        existingIds: new Set((currentView.me.roster || []).map((h) => h.id)),
      };
    }

    let optimisticOpId = null;
    if (config && currentView) {
      optimisticOpId = nextOpId;
      nextOpId += 1;
      pendingOps = [...pendingOps, { id: optimisticOpId, type, payload: normalizedPayload }];
      emit();
    }

    return enqueueServerAction(type, normalizedPayload, { optimisticOpId, hireMeta });
  }

  function togglePause() {}
  function reset() {
    syncStateFromServer();
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function destroy() {
    destroyed = true;
    optimisticModal = null;
    pendingOps = [];
    for (const it of queuedRequests) {
      it.resolve({ ok: false, error: { code: 'DESTROYED', message: 'Conexão encerrada.' } });
    }
    queuedRequests = [];
    tempHunterIdMap.clear();
    failedTempHunterIds.clear();
    connectPromise = null;
    cleanupChannels();
    listeners.clear();
  }

  return {
    connect,
    syncStateFromServer,
    sendAction,
    togglePause,
    reset,
    subscribe,
    getSnapshot,
    destroy,
  };
}
