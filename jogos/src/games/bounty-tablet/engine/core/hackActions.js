import { clamp, randInt } from '../utils.js';
import {
  TEAM_STATUS,
  HACK_STATUS,
  LOG_SCOPE,
  ACTION_TYPES,
} from './constants.js';
import {
  appendScopedLog,
  updateTeam,
  incrementTeamStats,
  getTeam,
  getTeamFirewallLevel,
  getTeamLockdownDuration,
  isTeamInLockdown,
  isTeamEmpImmune,
} from './selectors.js';
import { markRetaliationCompleted, markDefenseCompleted } from './requestSystem.js';
import {
  createTwoAxisHackerModal,
  evaluateModalAnswer,
} from './minigameEngine.js';
import { resolveSiegeOutcome } from './territoryActions.js';

function okResult(nextState, events = []) {
  return {
    ok: true,
    error: null,
    state: { ...nextState, version: (nextState.version || 0) + 1 },
    events,
  };
}

function failResult(state, code, message) {
  return {
    ok: false,
    error: { code, message },
    state,
    events: [],
  };
}

function applyHackPayloadToTarget({ targetTeam, op, firewallLevel = 0, config = null }) {
  const reduction = firewallLevel >= 2 ? (config?.pvp?.firewallLevel2DamageReduction ?? 0.35) : 0;
  const scaleAmount = (val) => Math.max(1, Math.round(val * (1 - reduction)));
  const scaleSeconds = (val) => Math.max(3, Math.round(val * (1 - reduction)));
  const next = { ...targetTeam };
  let stolen = 0;
  let effectText = '';

  const sabotageOnePrepOrClues = () => {
    if (next.completedPreps.length > 0) {
      next.completedPreps = next.completedPreps.slice(0, -1);
      return 'sabotou 1 preparo (-20%)';
    }
    const keys = Object.keys(next.scannedSectors || {});
    if (!next.treasureLocked && keys.length > 0) {
      const copy = { ...next.scannedSectors };
      for (const k of keys.slice(0, 2)) delete copy[k];
      next.scannedSectors = copy;
      if (!Object.values(copy).includes('CONFIRMED')) next.treasureFound = false;
      return 'apagou pistas da rede';
    }
    return 'atrasou operações';
  };

  if (op.type === 'SIPHON') {
    stolen = Math.min(next.credits, scaleAmount(op.amount));
    next.credits -= stolen;
    effectText = `drenou $${stolen}`;
  } else if (op.type === 'FREEZE') {
    const freezeSec = scaleSeconds(op.seconds);
    next.status = TEAM_STATUS.RECOVERING;
    next.recoverRemaining = Math.max(next.recoverRemaining || 0, freezeSec);
    effectText = `congelou sistemas por ${freezeSec}s`;
  } else if (op.type === 'SPOOF') {
    const sub = sabotageOnePrepOrClues();
    const freezeSec = scaleSeconds(op.seconds || 8);
    next.status = TEAM_STATUS.RECOVERING;
    next.recoverRemaining = Math.max(next.recoverRemaining || 0, freezeSec);
    effectText = `${sub} e congelou ${freezeSec}s`;
  } else if (op.type === 'RANSOM') {
    const buyoutCost = scaleAmount(op.buyout);
    if (next.credits >= buyoutCost) {
      const fastSec = scaleSeconds(op.fastSeconds);
      next.credits -= buyoutCost;
      next.status = TEAM_STATUS.RECOVERING;
      next.recoverRemaining = Math.max(next.recoverRemaining || 0, fastSec);
      effectText = `forçou resgate de $${buyoutCost} (${fastSec}s)`;
    } else {
      const slowSec = scaleSeconds(op.seconds);
      next.status = TEAM_STATUS.RECOVERING;
      next.recoverRemaining = Math.max(next.recoverRemaining || 0, slowSec);
      effectText = `congelou sistemas sem caixa por ${slowSec}s`;
    }
  } else if (op.type === 'EMP') {
    const empSec = scaleSeconds(op.seconds || 6);
    const wasExtracting = targetTeam.status === TEAM_STATUS.EXTRACTING;
    const refundPct = config?.pvp?.empCancelRefundPercent ?? 50;
    const extRefund = wasExtracting && config
      ? Math.round((config.treasure.extractionCost * refundPct) / 100)
      : 0;
    next.credits += extRefund;
    next.status = TEAM_STATUS.RECOVERING;
    next.extractingRemaining = 0;
    next.recoverRemaining = Math.max(next.recoverRemaining || 0, empSec);
    effectText = `cancelou Extração e congelou ${empSec}s (preparos preservados${extRefund > 0 ? `, reembolso $${extRefund}` : ''})`;
  } else if (op.type === 'TOTAL') {
    const sub = sabotageOnePrepOrClues();
    const totalSec = scaleSeconds(op.seconds || 10);
    stolen = Math.min(next.credits, scaleAmount(op.amount));
    next.credits -= stolen;
    next.status = TEAM_STATUS.RECOVERING;
    next.recoverRemaining = Math.max(next.recoverRemaining || 0, totalSec);
    if (targetTeam.status === TEAM_STATUS.EXTRACTING) {
      const extRefund = config
        ? Math.round((config.treasure.extractionCost * (config.pvp?.extractionCancelRefundPercent ?? 30)) / 100)
        : 0;
      next.credits += extRefund;
      next.extractingRemaining = 0;
    }
    effectText = `${sub} e roubou $${stolen}`;
  }

  return { targetTeam: next, stolen, effectText };
}

// ============================================================================
// RESOLUÇÃO SIMÉTRICA DE HACKS (PvP e PvBot — sempre aplica Lockdown de 10s!)
// ============================================================================

export function resolveHackOutcome({ state, hackId, hackSucceeded, blockedBy = 'DEFESA', config }) {
  const hack = state.activeHacks.find((h) => h.id === hackId);
  if (!hack) return state;

  const attacker = state.teams[hack.attackerTeamId];
  const target = state.teams[hack.targetTeamId];
  const remainingHacks = state.activeHacks.filter((h) => h.id !== hackId);

  if (!attacker || !target) {
    return { ...state, activeHacks: remainingHacks };
  }

  const targetFw = getTeamFirewallLevel({ team: target });
  const lockdownSeconds = getTeamLockdownDuration({ team: target, config });
  const nextLockdownUntil = state.elapsed + lockdownSeconds;
  const isEmpHack = Boolean(hack.hackerOffer.isEmergencyEmp || hack.hackerOffer.op?.type === 'EMP');
  const empImmuneSeconds = config.hackers?.empImmuneSeconds ?? 30;
  const nextEmpImmuneUntil = isEmpHack
    ? Math.max(target.empImmuneUntil || 0, state.elapsed + empImmuneSeconds)
    : (target.empImmuneUntil || 0);

  if (!hackSucceeded) {
    const defModalId = target.activeModal?.hackId === hack.id ? target.activeModal.id : null;
    const isPurged = blockedBy === 'AUTO-PURGE';
    const isMinigameWin = blockedBy === 'MINIGAME' && hack.isHumanTarget;
    let next = updateTeam(state, target.teamId, (t) => ({
      ...t,
      lockdownUntil: nextLockdownUntil,
      empImmuneUntil: nextEmpImmuneUntil,
      stats: incrementTeamStats(t, {
        hacksBlocked: 1,
        autoPurgesUsed: isPurged ? 1 : 0,
        minigamesWon: isMinigameWin ? 1 : 0,
      }),
      lastModalResult: defModalId
        ? {
            modalId: defModalId,
            kind: 'HACKER_DEFENSE',
            outcome: isPurged ? 'PURGED' : 'SOLVED',
            hackerRank: hack.hackerOffer.rank,
            ts: state.elapsed,
          }
        : t.lastModalResult,
      activeModal: t.activeModal?.hackId === hack.id ? null : t.activeModal,
    }));

    const updatedDefRequests = markDefenseCompleted({
      requests: next.requests,
      defenderTeamId: target.teamId,
      elapsed: next.elapsed,
    });

    next = {
      ...next,
      activeHacks: remainingHacks,
      requests: updatedDefRequests,
      ...appendScopedLog({
        state: next,
        message: `${target.codename} bloqueou ${hack.hackerOffer.codename} [${hack.hackerOffer.rank}] de ${attacker.codename} (${blockedBy}) • Lockdown ${lockdownSeconds}s${isEmpHack ? ` • Imune a EMP ${empImmuneSeconds}s` : ''}.`,
        severity: 'success',
        scope: LOG_SCOPE.GLOBAL,
      }),
    };

    return next;
  }

  // Ataque bem-sucedido! Aplica efeito da operação + Lockdown anti-stunlock (+ imunidade anti-spam de EMP)
  const { targetTeam: updatedTarget, stolen, effectText } = applyHackPayloadToTarget({
    targetTeam: target,
    op: hack.hackerOffer.op,
    firewallLevel: targetFw,
    config,
  });

  const defFailModalId = updatedTarget.activeModal?.hackId === hack.id ? updatedTarget.activeModal.id : null;
  let next = updateTeam(state, target.teamId, () => ({
    ...updatedTarget,
    lockdownUntil: nextLockdownUntil,
    empImmuneUntil: nextEmpImmuneUntil,
    stats: incrementTeamStats(updatedTarget, {
      minigamesLost: hack.isHumanTarget ? 1 : 0,
    }),
    lastModalResult: defFailModalId
      ? {
          modalId: defFailModalId,
          kind: 'HACKER_DEFENSE',
          outcome: 'FAILED',
          hackerRank: hack.hackerOffer.rank,
          ts: state.elapsed,
        }
      : updatedTarget.lastModalResult,
    activeModal: updatedTarget.activeModal?.hackId === hack.id ? null : updatedTarget.activeModal,
  }));

  next = updateTeam(next, attacker.teamId, (t) => ({
    ...t,
    credits: t.credits + stolen,
    stats: incrementTeamStats(t, { hacksLanded: 1 }),
  }));

  const updatedRequests = markRetaliationCompleted({
    requests: next.requests,
    actorTeamId: attacker.teamId,
    victimTeamId: target.teamId,
    elapsed: next.elapsed,
  });

  next = {
    ...next,
    activeHacks: remainingHacks,
    requests: updatedRequests,
    ...appendScopedLog({
      state: next,
      message: `[Hacker ${hack.hackerOffer.rank}] ${attacker.codename} atingiu ${target.codename}: ${effectText}!`,
      severity: 'danger',
      scope: LOG_SCOPE.GLOBAL,
    }),
  };

  return next;
}

// Defesa ativa de Bot quando seu timer de 5-7s termina (nunca acerto 100% grátis!)
export function resolveBotHackDefense({ state, hackId, config }) {
  const hack = state.activeHacks.find((h) => h.id === hackId);
  if (!hack) return state;

  const target = state.teams[hack.targetTeamId];
  if (!target) {
    return { ...state, activeHacks: state.activeHacks.filter((h) => h.id !== hackId) };
  }

  // Bot respeita exatamente a regra do Purge Seletivo (apenas Rank C/B/A — nunca bloqueia Rank S / EMP!)
  const allowedRanks = config.pvp?.autoPurgeAllowedRanks || ['C', 'B', 'A'];
  const isEmp = Boolean(hack.hackerOffer.isEmergencyEmp || hack.hackerOffer.op?.type === 'EMP');
  const hasDefenseStandBounty = (state.requests || []).some(
    (r) =>
      r.kind === 'DEFENSE_STAND' &&
      r.expiresIn > 0 &&
      !(r.completedByTeamIds || []).includes(target.teamId)
  );
  const savingForExtraction =
    target.treasureLocked &&
    (target.completedPreps.length >= config.treasure.prepTasks.length || target.credits >= 240);
  const shouldUsePurge =
    hack.hackerOffer.rank === 'A' ||
    (hack.hackerOffer.rank === 'B' &&
      hack.hackerOffer.op?.type === 'SPOOF' &&
      (target.completedPreps.length > 0 || target.treasureFound)) ||
    (hack.hackerOffer.rank === 'B' &&
      hack.hackerOffer.op?.type === 'SIPHON' &&
      savingForExtraction) ||
    (hack.hackerOffer.rank === 'B' && hasDefenseStandBounty);
  if (!isEmp && shouldUsePurge && allowedRanks.includes(hack.hackerOffer.rank) && (target.inventory.auto_purge || 0) > 0) {
    const afterPurge = updateTeam(state, target.teamId, (t) => ({
      ...t,
      inventory: { ...t.inventory, auto_purge: t.inventory.auto_purge - 1 },
    }));
    return resolveHackOutcome({ state: afterPurge, hackId, hackSucceeded: false, blockedBy: 'AUTO-PURGE', config });
  }

  const fw = getTeamFirewallLevel({ team: target });
  const baseDef = config.pvp?.botFirewallDefenseBonus?.[String(fw)] ?? 0.15 + fw * 0.25;
  const rankPenalty = hack.hackerOffer.rank === 'S' ? 0.2 : hack.hackerOffer.rank === 'A' ? 0.12 : hack.hackerOffer.rank === 'B' ? 0.05 : 0;
  const botBlockChance = clamp(baseDef - rankPenalty, 0.08, 0.72);
  const botBlocked = Math.random() < botBlockChance;

  return resolveHackOutcome({
    state,
    hackId,
    hackSucceeded: !botBlocked,
    blockedBy: 'CONTRA-HACK',
    config,
  });
}

// ============================================================================
// HANDLERS DA ETAPA 1C (HIRE_HACKER_OFFER, MODAL_ANSWER, USE_AUTO_PURGE)
// ============================================================================

function handleHireHackerOffer({ state, actorTeamId, payload, config }) {
  const attacker = getTeam({ state, teamId: actorTeamId });
  const offer = state.hackerOffers.find((o) => o.id === payload?.offerId && o.expiresIn > 0);
  if (!offer) return failResult(state, 'OFFER_UNAVAILABLE', 'Este Hacker já expirou ou foi contratado.');

  const targetTeamId = payload?.targetTeamId;
  const target = getTeam({ state, teamId: targetTeamId });
  if (!target || targetTeamId === actorTeamId) {
    return failResult(state, 'INVALID_TARGET', 'Alvo de Hacker inválido.');
  }

  if (offer.op.requiresExtracting && target.status !== TEAM_STATUS.EXTRACTING) {
    return failResult(state, 'TARGET_NOT_EXTRACTING', 'Corte EMP só pode ser usado contra quem está Extraindo.');
  }

  if (attacker.credits < offer.cost) {
    return failResult(state, 'INSUFFICIENT_CREDITS', `Faltam créditos ($${offer.cost}).`);
  }

  // Imunidade Pós-Hack (10-18s) anti-stunlock — o 1º EMP fura Lockdown comum, mas respeita Imunidade a EMP (30s)!
  const isEmpOffer = Boolean(offer.op.requiresExtracting || offer.isEmergencyEmp || offer.op.type === 'EMP');
  if (isEmpOffer && isTeamEmpImmune({ state, team: target })) {
    const left = target.empImmuneUntil - state.elapsed;
    return failResult(state, 'TARGET_EMP_IMMUNE', `${target.codename} já bloqueou EMP e está imune (${left}s).`);
  }
  if (!isEmpOffer && isTeamInLockdown({ state, team: target })) {
    const left = target.lockdownUntil - state.elapsed;
    return failResult(state, 'TARGET_IN_LOCKDOWN', `${target.codename} está em Lockdown pós-hack (${left}s).`);
  }

  // Não empilhar 2 hacks simultâneos no mesmo alvo nem abrir 2 modais em um jogador humano
  const alreadyHacked = state.activeHacks.some((h) => h.targetTeamId === targetTeamId);
  if (alreadyHacked || (!target.isBot && target.activeModal)) {
    return failResult(state, 'TARGET_BUSY', `${target.codename} já está em meio a uma operação ativa.`);
  }

  // Consome créditos e oferta da rede compartilhada
  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits - offer.cost,
  }));
  next = {
    ...next,
    hackerOffers: next.hackerOffers.filter((o) => o.id !== offer.id),
  };

  // Firewall determinístico (ZERO RNG em PvP): todo Hacker dispara defesa ativa,
  // e o Firewall concede +2s/+4s, +350/+700ms na Matriz, Lockdown 14s/18s e -35% de dano no Nív. 2.
  const targetFw = getTeamFirewallLevel({ team: target });

  const hackId = `hack_${next.nextHackId}`;
  const isHumanTarget = !target.isBot;
  let duration;

  if (isHumanTarget) {
    const modal = createTwoAxisHackerModal({
      modalId: `modal_${hackId}`,
      hackId,
      attackerCodename: attacker.codename,
      hackerOffer: offer,
      firewallLevel: targetFw,
      excludeMode: target.lastMinigameMode || null,
      config,
      forcedMode: payload?.forcedMode || null,
    });
    duration = modal.remainingSeconds;
    next = updateTeam(next, targetTeamId, (t) => ({
      ...t,
      activeModal: modal,
      lastMinigameMode: modal.mode,
    }));
  } else {
    const base = config.pvp?.botHackBaseSeconds ?? 5;
    const variance = config.pvp?.botHackVarianceSeconds ?? 2;
    duration = base + randInt(0, variance);
  }

  const hackEntry = {
    id: hackId,
    attackerTeamId: actorTeamId,
    targetTeamId,
    isHumanTarget,
    hackerOffer: offer,
    remaining: duration,
    totalSeconds: duration,
    status: HACK_STATUS.IN_PROGRESS,
  };

  next = {
    ...next,
    activeHacks: [...next.activeHacks, hackEntry],
    nextHackId: next.nextHackId + 1,
    ...appendScopedLog({
      state: next,
      message: `${attacker.codename} disparou ${offer.codename} [${offer.rank}] (${offer.op.label}) contra ${target.codename}!`,
      severity: 'warning',
      scope: LOG_SCOPE.GLOBAL,
    }),
  };

  return okResult(next, [{ type: 'HACK_STARTED', hack: hackEntry }]);
}

function handleModalAnswer({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const modal = team.activeModal;
  if (!modal) return failResult(state, 'NO_ACTIVE_MODAL', 'Nenhum minigame ativo para esta equipe.');

  if (payload?.modalId && payload.modalId !== modal.id) {
    return failResult(state, 'STALE_MODAL', 'Este minigame já foi encerrado.');
  }

  // Aceita tanto clique único (`value`) quanto lote otimista (`values: [...]`) validado passo a passo no servidor!
  const values =
    Array.isArray(payload?.values) && payload.values.length > 0
      ? payload.values.slice(0, 32)
      : [payload?.value];

  let curModal = modal;
  let finalOutcome = 'IGNORED';
  const nowMs = Date.now();

  for (const val of values) {
    const evalRes = evaluateModalAnswer({
      modal: curModal,
      value: val,
      nowMs,
      strictSliderTiming: true,
    });
    if (evalRes.outcome === 'IGNORED') continue;
    curModal = evalRes.modal;
    finalOutcome = evalRes.outcome;
    if (finalOutcome === 'SOLVED' || finalOutcome === 'FAILED') break;
  }

  if (finalOutcome === 'IGNORED') {
    return okResult(state, []);
  }

  if (finalOutcome === 'CONTINUE') {
    let next = updateTeam(state, actorTeamId, (t) => ({
      ...t,
      activeModal: curModal,
    }));
    // Mantém relógio do cerco/hack sincronizado se houve penalidade de tempo!
    if (modal.kind === 'TERRITORY_ATTACK' && modal.siegeId) {
      next = {
        ...next,
        activeSieges: next.activeSieges.map((s) =>
          s.id === modal.siegeId ? { ...s, remaining: curModal.remainingSeconds } : s
        ),
      };
    } else if (modal.kind === 'HACKER_DEFENSE' && modal.hackId) {
      next = {
        ...next,
        activeHacks: next.activeHacks.map((h) =>
          h.id === modal.hackId ? { ...h, remaining: curModal.remainingSeconds } : h
        ),
      };
    }
    return okResult(next, [{ type: 'MODAL_UPDATED', teamId: actorTeamId, modalId: modal.id }]);
  }

  const solved = finalOutcome === 'SOLVED';

  if (modal.kind === 'TERRITORY_ATTACK') {
    const resolved = resolveSiegeOutcome({
      state,
      siegeId: modal.siegeId,
      attackerWon: solved,
      config,
    });
    return okResult(resolved, [{ type: 'SIEGE_RESOLVED', siegeId: modal.siegeId, attackerWon: solved }]);
  }

  if (modal.kind === 'HACKER_DEFENSE') {
    const resolved = resolveHackOutcome({
      state,
      hackId: modal.hackId,
      hackSucceeded: !solved,
      blockedBy: 'MINIGAME',
      config,
    });
    return okResult(resolved, [{ type: 'HACK_RESOLVED', hackId: modal.hackId, hackSucceeded: !solved }]);
  }

  return okResult(updateTeam(state, actorTeamId, (t) => ({ ...t, activeModal: null })), []);
}

function handleUseAutoPurge({ state, actorTeamId, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const modal = team.activeModal;
  if (!modal || modal.kind !== 'HACKER_DEFENSE') {
    return failResult(state, 'NO_HACKER_MODAL', 'Purge Seletivo só pode ser usado durante uma invasão de Hacker.');
  }
  const allowedRanks = config.pvp?.autoPurgeAllowedRanks || ['C', 'B', 'A'];
  if (modal.isEmp || !allowedRanks.includes(modal.hackerRank)) {
    return failResult(state, 'CANNOT_PURGE_RANK_S', 'Purge Seletivo não bloqueia Hackers Rank S nem EMP!');
  }
  if ((team.inventory.auto_purge || 0) <= 0) {
    return failResult(state, 'NO_AUTO_PURGE', 'Sem Purge Seletivo no estoque.');
  }

  const afterConsume = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    inventory: { ...t.inventory, auto_purge: t.inventory.auto_purge - 1 },
  }));

  const resolved = resolveHackOutcome({
    state: afterConsume,
    hackId: modal.hackId,
    hackSucceeded: false,
    blockedBy: 'AUTO-PURGE',
    config,
  });

  return okResult(resolved, [{ type: 'AUTO_PURGE_USED', teamId: actorTeamId, hackId: modal.hackId }]);
}

export const HACK_AND_MODAL_HANDLERS = {
  [ACTION_TYPES.HIRE_HACKER_OFFER]: handleHireHackerOffer,
  [ACTION_TYPES.MODAL_ANSWER]: handleModalAnswer,
  [ACTION_TYPES.USE_AUTO_PURGE]: handleUseAutoPurge,
};
