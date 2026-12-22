import { clamp, randInt, getSquadPower } from '../utils.js';
import {
  TEAM_STATUS,
  HUNTER_STATUS,
  SCAN_STATUS,
  TASK_TYPE,
  SIEGE_STATUS,
  LOG_SCOPE,
  ACTION_TYPES,
} from './constants.js';
import {
  appendScopedLog,
  updateTeam,
  incrementTeamStats,
  injureTeamHunters,
  revealTreasureGlobally,
  getTeam,
  getTeamStationedHunters,
  getTeamDistrictSynergies,
  getTeamLockCost,
  isSectorFrontier,
  getSectorGarrison,
  getRatioModifier,
} from './selectors.js';
import {
  isRequestExpired,
  isRequestReadyForTeam,
  markRetaliationCompleted,
  markDefenseCompleted,
} from './requestSystem.js';
import { createTwoAxisSiegeModal, getTwoAxisSiegePreview } from './minigameEngine.js';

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

// ============================================================================
// RESOLUÇÃO E CANCELAMENTO DE CERCOS (reutilizados por tickEngine e Etapa 1C)
// ============================================================================

export function cancelSiege({ state, siegeId, reason, refundPercent = 50, config }) {
  const siege = state.activeSieges.find((s) => s.id === siegeId);
  if (!siege) return state;

  const refund = Math.round((config.territory.rivalInvasionCost * refundPercent) / 100);
  const attackerIds = new Set(siege.attackerHunterIds);
  const sectorName = state.sectors[siege.sectorId]?.name || siege.sectorId;
  const attacker = state.teams[siege.attackerTeamId];

  let next = updateTeam(state, siege.attackerTeamId, (t) => ({
    ...t,
    credits: t.credits + refund,
    activeModal: t.activeModal?.siegeId === siege.id ? null : t.activeModal,
    roster: t.roster.map((h) =>
      attackerIds.has(h.id) && h.status === HUNTER_STATUS.BUSY && h.siegeId === siege.id
        ? { ...h, status: HUNTER_STATUS.IDLE, siegeId: null }
        : h
    ),
  }));

  next = {
    ...next,
    activeSieges: next.activeSieges.filter((s) => s.id !== siege.id),
    ...appendScopedLog({
      state: next,
      message: `Cerco de ${attacker?.codename || 'Equipe'} em ${sectorName} cancelado (${reason})${refund > 0 ? ` • +$${refund} reembolso` : ''}.`,
      severity: 'warning',
      scope: LOG_SCOPE.GLOBAL,
    }),
  };

  return next;
}

export function resolveSiegeOutcome({ state, siegeId, attackerWon, config }) {
  const siege = state.activeSieges.find((s) => s.id === siegeId);
  if (!siege) return state;

  const sector = state.sectors[siege.sectorId];
  const attacker = state.teams[siege.attackerTeamId];
  if (!sector || !attacker) {
    return { ...state, activeSieges: state.activeSieges.filter((s) => s.id !== siegeId) };
  }

  // Se o atacante já virou dono do setor por outro motivo, só devolve caçadores à Base
  if (sector.ownerTeamId === siege.attackerTeamId) {
    return cancelSiege({ state, siegeId, reason: 'setor já controlado', refundPercent: 0, config });
  }

  const pickStrongestGarrisonSplit = (teamObj, unitIds) => {
    const byId = new Map((teamObj?.roster || []).map((h) => [h.id, h]));
    const ordered = [...unitIds].sort((a, b) => {
      const pa = config.ranks[byId.get(a)?.rank]?.power || 1;
      const pb = config.ranks[byId.get(b)?.rank]?.power || 1;
      return pb - pa;
    });
    return {
      garrisonIds: new Set(ordered.slice(0, config.match.maxSectorGarrison)),
      overflowIds: new Set(ordered.slice(config.match.maxSectorGarrison)),
    };
  };

  // Propaga a troca de dono ao vivo para quaisquer outros cercos simultâneos neste setor (Modelo B!)
  const syncCompetingSiegesOnOwnerChange = (curState, newOwnerTeamId, conqueredSectorId) => {
    const newOwner = curState.teams[newOwnerTeamId];
    const newGarrison = getSectorGarrison({ state: curState, sectorId: conqueredSectorId, config });
    const newPower = Math.max(1, newGarrison.power);
    let synced = curState;

    const updatedSieges = synced.activeSieges.map((other) => {
      if (other.sectorId !== conqueredSectorId) return other;
      return {
        ...other,
        defenderTeamId: newOwnerTeamId,
        defenderPower: newPower,
        ownerChangedDuringSiege: true,
      };
    });
    synced = { ...synced, activeSieges: updatedSieges };

    for (const other of updatedSieges) {
      if (other.sectorId !== conqueredSectorId) continue;
      const otherTeam = synced.teams[other.attackerTeamId];
      if (otherTeam?.activeModal?.siegeId === other.id) {
        synced = updateTeam(synced, other.attackerTeamId, (t) => ({
          ...t,
          activeModal: {
            ...t.activeModal,
            ownerChangedDuringSiege: true,
            liveDefenderCodename: newOwner?.codename || 'Rival',
            liveDefenderPower: newPower,
          },
        }));
      }
    }
    return synced;
  };

  // Se o setor ficou neutro durante o cerco, o atacante ocupa automaticamente (sem perda)
  if (!sector.ownerTeamId) {
    const { garrisonIds, overflowIds } = pickStrongestGarrisonSplit(attacker, siege.attackerHunterIds);
    let next = updateTeam(state, siege.attackerTeamId, (t) => ({
      ...t,
      stats: incrementTeamStats(t, { sectorsCaptured: 1 }),
      activeModal: t.activeModal?.siegeId === siege.id ? null : t.activeModal,
      roster: t.roster.map((h) => {
        if (garrisonIds.has(h.id)) return { ...h, status: HUNTER_STATUS.STATIONED, sectorId: sector.id, siegeId: null };
        if (overflowIds.has(h.id)) return { ...h, status: HUNTER_STATUS.IDLE, sectorId: null, siegeId: null };
        return h;
      }),
    }));
    next = {
      ...next,
      activeSieges: next.activeSieges.filter((s) => s.id !== siege.id),
      sectors: {
        ...next.sectors,
        [sector.id]: { ...sector, ownerTeamId: siege.attackerTeamId, hasMiner: false, minerDisabledSeconds: 0, shieldSeconds: 0, shieldCooldownSeconds: 0 },
      },
      ...appendScopedLog({
        state: next,
        message: `${attacker.codename} ocupou ${sector.name} após retirada inimiga.`,
        severity: 'info',
        scope: LOG_SCOPE.GLOBAL,
      }),
    };
    return syncCompetingSiegesOnOwnerChange(next, siege.attackerTeamId, sector.id);
  }

  const liveDefenderId = sector.ownerTeamId;
  const defender = state.teams[liveDefenderId];
  const liveGarrison = getSectorGarrison({ state, sectorId: sector.id, config });
  const liveDefenderPower = Math.max(1, liveGarrison.power);
  const attackerIds = siege.attackerHunterIds;

  if (attackerWon) {
    // MODELO B (Multi-Cerco com Confronto / Desempate):
    // Se o dono do setor mudou durante o cerco humano e a nova guarnição tem Trava efetiva MAIS ALTA
    // do que a Trava vencida pelo atacante, abre 1 rodada de Desempate calibrada contra o novo dono!
    const maxReclash = config.pvp?.maxReclashPerSiege ?? 1;
    if (
      siege.isHumanAttacker &&
      siege.ownerChangedDuringSiege &&
      (siege.reclashCount || 0) < maxReclash
    ) {
      const livePreview = getTwoAxisSiegePreview({
        attackerPower: siege.attackerPower,
        defenderPower: liveDefenderPower,
        hasAssaultDoctrine: attacker.upgrades.includes('assault_doctrine'),
        defenderHasFortification: Boolean(defender?.upgrades.includes('fortification')),
        isFrontier: Boolean(siege.isFrontier),
        extraGraceSeconds: config.pvp?.reclashGraceSeconds ?? 2,
        config,
      });
      const completedLockLevel =
        siege.resolvedLockLevel ?? attacker.activeModal?.lockLevel ?? 1;

      if (livePreview.lockLevel > completedLockLevel) {
        const reclashNum = (siege.reclashCount || 0) + 1;
        const reclashModal = createTwoAxisSiegeModal({
          modalId: `modal_${siege.id}_reclash_${reclashNum}`,
          siegeId: siege.id,
          sector,
          attackerPower: siege.attackerPower,
          defenderPower: liveDefenderPower,
          defenderCodename: defender?.codename || 'Rival',
          hasAssaultDoctrine: attacker.upgrades.includes('assault_doctrine'),
          defenderHasFortification: Boolean(defender?.upgrades.includes('fortification')),
          isFrontier: Boolean(siege.isFrontier),
          isReclash: true,
          extraGraceSeconds: config.pvp?.reclashGraceSeconds ?? 2,
          excludeMode: attacker.lastMinigameMode || attacker.activeModal?.mode || null,
          config,
        });

        let reclashState = updateTeam(state, siege.attackerTeamId, (t) => ({
          ...t,
          activeModal: reclashModal,
          lastMinigameMode: reclashModal.mode,
        }));
        reclashState = {
          ...reclashState,
          activeSieges: reclashState.activeSieges.map((s) =>
            s.id === siege.id
              ? {
                  ...s,
                  defenderTeamId: liveDefenderId,
                  defenderPower: liveDefenderPower,
                  resolvedLockLevel: reclashModal.lockLevel,
                  ownerChangedDuringSiege: false,
                  reclashCount: reclashNum,
                  remaining: reclashModal.remainingSeconds,
                  totalSeconds: reclashModal.remainingSeconds,
                }
              : s
          ),
          ...appendScopedLog({
            state: reclashState,
            message: `DESEMPATE EM ${sector.name.toUpperCase()}! ${attacker.codename} (P${siege.attackerPower}) confronta a nova guarnição de ${defender?.codename || 'Rival'} (P${liveDefenderPower})!`,
            severity: 'warning',
            scope: LOG_SCOPE.GLOBAL,
          }),
        };
        return reclashState;
      }
    }

    const { garrisonIds, overflowIds } = pickStrongestGarrisonSplit(attacker, attackerIds);
    const salvageMult = attacker.upgrades.includes('assault_doctrine')
      ? 1 + (config.pvp?.assaultSalvageBonusPercent ?? 30) / 100
      : 1;
    const salvage = Math.round(config.territory.salvagePerEnemyPower * liveDefenderPower * salvageMult);
    const rawSteal = config.territory.defenseFailStealPerEnemyPower * liveDefenderPower;
    const stealCap = config.territory.defenseFailStealCap ?? Infinity;
    const steal = defender
      ? Math.min(defender.credits, Math.min(rawSteal, stealCap))
      : 0;

    const atkModalId = attacker.activeModal?.siegeId === siege.id ? attacker.activeModal.id : null;
    let next = updateTeam(state, siege.attackerTeamId, (t) => ({
      ...t,
      credits: t.credits + salvage + steal,
      stats: incrementTeamStats(t, {
        sectorsConquered: 1,
        minigamesWon: siege.isHumanAttacker ? 1 : 0,
      }),
      lastModalResult: atkModalId
        ? {
            modalId: atkModalId,
            kind: 'TERRITORY_ATTACK',
            outcome: 'SOLVED',
            sectorName: sector.name,
            ts: state.elapsed,
          }
        : t.lastModalResult,
      activeModal: t.activeModal?.siegeId === siege.id ? null : t.activeModal,
      roster: t.roster.map((h) => {
        if (garrisonIds.has(h.id)) return { ...h, status: HUNTER_STATUS.STATIONED, sectorId: sector.id, siegeId: null };
        if (overflowIds.has(h.id)) return { ...h, status: HUNTER_STATUS.IDLE, sectorId: null, siegeId: null };
        return h;
      }),
    }));

    const interruptedExtraction =
      defender && sector.id === state.treasureSectorId && defender.status === TEAM_STATUS.EXTRACTING;
    const extRefund = interruptedExtraction
      ? Math.round((config.treasure.extractionCost * (config.pvp?.extractionCancelRefundPercent ?? 30)) / 100)
      : 0;

    if (defender) {
      const defHasInf = defender.upgrades.includes('infirmary');
      next = updateTeam(next, liveDefenderId, (t) => ({
        ...t,
        credits: Math.max(0, t.credits - steal) + extRefund,
        status: interruptedExtraction ? TEAM_STATUS.ACTIVE : t.status,
        extractingRemaining: interruptedExtraction ? 0 : t.extractingRemaining,
        roster: injureTeamHunters({
          roster: t.roster,
          hunterIds: liveGarrison.units.map((u) => u.id),
          config,
          hasInfirmary: defHasInf,
        }),
      }));
    }

    const updatedRequests = markRetaliationCompleted({
      requests: next.requests,
      actorTeamId: siege.attackerTeamId,
      victimTeamId: liveDefenderId,
      elapsed: next.elapsed,
    });

    next = {
      ...next,
      activeSieges: next.activeSieges.filter((s) => s.id !== siege.id),
      requests: updatedRequests,
      sectors: {
        ...next.sectors,
        [sector.id]: { ...sector, ownerTeamId: siege.attackerTeamId, hasMiner: false, minerDisabledSeconds: 0, shieldSeconds: 0, shieldCooldownSeconds: 0 },
      },
      ...appendScopedLog({
        state: next,
        message: interruptedExtraction
          ? `EXTRAÇÃO DE ${defender.codename} INTERROMPIDA! ${attacker.codename} tomou ${sector.name}!`
          : `${attacker.codename} (P${siege.attackerPower}) tomou ${sector.name} de ${defender?.codename || 'Rival'} (P${liveDefenderPower})!`,
        severity: interruptedExtraction ? 'danger' : 'warning',
        scope: LOG_SCOPE.GLOBAL,
      }),
    };

    return syncCompetingSiegesOnOwnerChange(next, siege.attackerTeamId, sector.id);
  }

  // Derrota do atacante: defensores mantêm o setor e atacantes voltam feridos
  const atkHasInf = attacker.upgrades.includes('infirmary');
  const atkFailModalId = attacker.activeModal?.siegeId === siege.id ? attacker.activeModal.id : null;
  let next = updateTeam(state, siege.attackerTeamId, (t) => ({
    ...t,
    stats: incrementTeamStats(t, {
      siegesLost: 1,
      minigamesLost: siege.isHumanAttacker ? 1 : 0,
    }),
    lastModalResult: atkFailModalId
      ? {
          modalId: atkFailModalId,
          kind: 'TERRITORY_ATTACK',
          outcome: 'FAILED',
          sectorName: sector.name,
          ts: state.elapsed,
        }
      : t.lastModalResult,
    activeModal: t.activeModal?.siegeId === siege.id ? null : t.activeModal,
    roster: injureTeamHunters({
      roster: t.roster,
      hunterIds: attackerIds,
      config,
      hasInfirmary: atkHasInf,
    }),
  }));

  const updatedDefRequests = markDefenseCompleted({
    requests: next.requests,
    defenderTeamId: liveDefenderId,
    elapsed: next.elapsed,
  });

  next = {
    ...next,
    activeSieges: next.activeSieges.filter((s) => s.id !== siege.id),
    requests: updatedDefRequests,
    ...appendScopedLog({
      state: next,
      message: `Guarnição de ${defender?.codename || 'Defensor'} (P${liveDefenderPower}) repeliu ${attacker.codename} (P${siege.attackerPower}) em ${sector.name}!`,
      severity: 'success',
      scope: LOG_SCOPE.GLOBAL,
    }),
  };

  return next;
}

export function resolveBotSiegeByPower({ state, siegeId, config }) {
  const siege = state.activeSieges.find((s) => s.id === siegeId);
  if (!siege) return state;

  const sector = state.sectors[siege.sectorId];
  if (!sector || !sector.ownerTeamId || sector.ownerTeamId === siege.attackerTeamId) {
    return resolveSiegeOutcome({ state, siegeId, attackerWon: true, config });
  }

  const liveGarrison = getSectorGarrison({ state, sectorId: sector.id, config });
  const liveDefPower = Math.max(1, liveGarrison.power);
  const defender = state.teams[sector.ownerTeamId];
  const attacker = state.teams[siege.attackerTeamId];
  const isFrontier =
    Boolean(siege.isFrontier) ||
    isSectorFrontier({ state, sectorId: sector.id, teamId: siege.attackerTeamId });
  const mod = getRatioModifier({
    attackerPower: siege.attackerPower,
    defenderPower: liveDefPower,
    config,
  });
  const preview = getTwoAxisSiegePreview({
    attackerPower: siege.attackerPower,
    defenderPower: liveDefPower,
    hasAssaultDoctrine: Boolean(attacker?.upgrades.includes('assault_doctrine')),
    defenderHasFortification: Boolean(defender?.upgrades.includes('fortification')),
    isFrontier,
    config,
  });
  const assaultBonus = attacker?.upgrades.includes('assault_doctrine')
    ? (config.pvp?.assaultBotWinBonus ?? 0.12)
    : 0;
  const fortPenalty = defender?.upgrades.includes('fortification')
    ? (config.pvp?.fortificationBotDefensePenalty ?? 0.12)
    : 0;
  const frontierBonus = isFrontier ? (config.territory?.frontierBotWinBonus ?? 0.05) : 0;
  // Usa o nível EFETIVO da Trava (já com rebaixamento de Overkill/Supremacia) + bônus de Supremacia!
  const lockPenalty = config.pvp?.botSiegeLockPenalty?.[String(preview.lockLevel)] ?? 0;
  const winChance = clamp(
    mod.botWinChance +
      assaultBonus +
      frontierBonus +
      (preview.supremacyBotWinBonus || 0) -
      fortPenalty -
      lockPenalty,
    0.05,
    0.97
  );
  const attackerWon = Math.random() < winChance;

  return resolveSiegeOutcome({ state, siegeId, attackerWon, config });
}

// ============================================================================
// HANDLERS SIMÉTRICOS DA ETAPA 1B
// ============================================================================

function handleCaptureNeutral({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const sector = state.sectors[payload?.sectorId];
  if (!sector) return failResult(state, 'SECTOR_NOT_FOUND', 'Setor inválido.');
  if (sector.ownerTeamId !== null) return failResult(state, 'SECTOR_NOT_NEUTRAL', 'Este setor já está ocupado.');

  const alreadyCapturing = state.activeTasks.some(
    (t) => t.teamId === actorTeamId && t.type === TASK_TYPE.CAPTURE && t.sectorId === sector.id
  );
  if (alreadyCapturing) return failResult(state, 'ALREADY_CAPTURING', 'Sua equipe já está ocupando este setor.');

  const hunter = team.roster.find((h) => h.id === payload?.hunterId && h.status === HUNTER_STATUS.IDLE);
  if (!hunter) return failResult(state, 'HUNTER_NOT_IDLE', 'Selecione um caçador livre na Base.');

  const cost = config.territory.neutralCaptureCost;
  if (team.credits < cost) return failResult(state, 'INSUFFICIENT_CREDITS', `Faltam créditos ($${cost}).`);

  const districtOpsCut = getTeamDistrictSynergies({ state, teamId: actorTeamId, config }).opsTimeReductionSeconds || 0;
  const frontierCut = isSectorFrontier({ state, sectorId: sector.id, teamId: actorTeamId })
    ? (config.territory?.frontierCaptureTimeBonusSeconds ?? 1)
    : 0;
  const duration = Math.max(
    1,
    config.ranks[hunter.rank].actionSeconds -
      (team.upgrades.includes('rapid_ops') ? 2 : 0) -
      districtOpsCut -
      frontierCut
  );
  const taskId = `task_${state.nextTaskId}`;

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits - cost,
    roster: t.roster.map((h) =>
      h.id === hunter.id ? { ...h, status: HUNTER_STATUS.BUSY, taskId } : h
    ),
  }));

  next = {
    ...next,
    activeTasks: [
      ...next.activeTasks,
      {
        id: taskId,
        teamId: actorTeamId,
        type: TASK_TYPE.CAPTURE,
        label: `Dominar ${sector.name}`,
        sectorId: sector.id,
        hunterId: hunter.id,
        remaining: duration,
        totalSeconds: duration,
      },
    ],
    nextTaskId: next.nextTaskId + 1,
    ...appendScopedLog({
      state: next,
      message: `${team.codename} enviou ${hunter.name} [${hunter.rank}] para ocupar ${sector.name} (${duration}s).`,
      severity: 'info',
      scope: LOG_SCOPE.TEAM,
      visibleToTeamIds: [actorTeamId],
    }),
  };

  return okResult(next, [{ type: 'CAPTURE_STARTED', teamId: actorTeamId, sectorId: sector.id, taskId }]);
}

function handleReinforceSector({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const sector = state.sectors[payload?.sectorId];
  if (!sector || sector.ownerTeamId !== actorTeamId) {
    return failResult(state, 'NOT_OWNER', 'Você precisa controlar o setor para reforçá-lo.');
  }

  const stationed = getTeamStationedHunters({ team, sectorId: sector.id });
  if (stationed.length >= config.match.maxSectorGarrison) {
    return failResult(state, 'GARRISON_FULL', `Guarnição cheia (${config.match.maxSectorGarrison}/${config.match.maxSectorGarrison}).`);
  }

  const hunter = team.roster.find((h) => h.id === payload?.hunterId && h.status === HUNTER_STATUS.IDLE);
  if (!hunter) return failResult(state, 'HUNTER_NOT_IDLE', 'Caçador não está livre na Base.');

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    roster: t.roster.map((h) =>
      h.id === hunter.id ? { ...h, status: HUNTER_STATUS.STATIONED, sectorId: sector.id } : h
    ),
  }));

  // Atualiza defenderPower ao vivo em qualquer cerco ativo neste setor!
  const updatedPower = getSectorGarrison({ state: next, sectorId: sector.id, config }).power;
  next = {
    ...next,
    activeSieges: next.activeSieges.map((s) =>
      s.sectorId === sector.id ? { ...s, defenderPower: updatedPower } : s
    ),
    ...appendScopedLog({
      state: next,
      message: `${hunter.name} [${hunter.rank}] reforçou ${sector.name} (Poder ${updatedPower}).`,
      severity: 'success',
      scope: LOG_SCOPE.TEAM,
      visibleToTeamIds: [actorTeamId],
    }),
  };

  return okResult(next, [{ type: 'SECTOR_REINFORCED', teamId: actorTeamId, sectorId: sector.id, power: updatedPower }]);
}

function handleRecallHunter({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const hunter = team.roster.find((h) => h.id === payload?.hunterId && h.status === HUNTER_STATUS.STATIONED);
  if (!hunter) return failResult(state, 'HUNTER_NOT_STATIONED', 'Caçador não está estacionado em nenhum setor.');

  const sectorId = hunter.sectorId;
  const remaining = getTeamStationedHunters({ team, sectorId }).filter((h) => h.id !== hunter.id);
  const abandoned = remaining.length === 0;

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    roster: t.roster.map((h) =>
      h.id === hunter.id ? { ...h, status: HUNTER_STATUS.IDLE, sectorId: null } : h
    ),
  }));

  if (abandoned && next.sectors[sectorId]) {
    next = {
      ...next,
      sectors: {
        ...next.sectors,
        [sectorId]: { ...next.sectors[sectorId], ownerTeamId: null, hasMiner: false, minerDisabledSeconds: 0, shieldSeconds: 0, shieldCooldownSeconds: 0 },
      },
    };
  }

  const updatedPower = getSectorGarrison({ state: next, sectorId, config }).power;
  next = {
    ...next,
    activeSieges: next.activeSieges.map((s) =>
      s.sectorId === sectorId ? { ...s, defenderPower: updatedPower } : s
    ),
    ...appendScopedLog({
      state: next,
      message: abandoned
        ? `${hunter.name} recuou. ${next.sectors[sectorId]?.name} ficou sem guarnição.`
        : `${hunter.name} retornou à Base.`,
      severity: abandoned ? 'warning' : 'info',
      scope: LOG_SCOPE.TEAM,
      visibleToTeamIds: [actorTeamId],
    }),
  };

  return okResult(next, [{ type: 'HUNTER_RECALLED', teamId: actorTeamId, sectorId, abandoned }]);
}

function handleStartSectorSiege({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const sector = state.sectors[payload?.sectorId];
  if (!sector) return failResult(state, 'SECTOR_NOT_FOUND', 'Setor inválido.');
  if (!sector.ownerTeamId) return failResult(state, 'SECTOR_NEUTRAL', 'Use CAPTURE_NEUTRAL em setores neutros.');
  if (sector.ownerTeamId === actorTeamId) return failResult(state, 'OWN_SECTOR', 'Você já controla este setor.');
  if (sector.shieldSeconds > 0) return failResult(state, 'SECTOR_SHIELDED', `Setor protegido por Escudo (${sector.shieldSeconds}s).`);

  if (!team.isBot && team.activeModal) {
    return failResult(state, 'MODAL_BUSY', 'Conclua o minigame atual antes de iniciar outra invasão.');
  }

  const alreadySieging = state.activeSieges.some(
    (s) => s.attackerTeamId === actorTeamId && s.sectorId === sector.id
  );
  if (alreadySieging) return failResult(state, 'ALREADY_SIEGING', 'Sua equipe já está sitiando este setor.');

  const cost = config.territory.rivalInvasionCost;
  if (team.credits < cost) return failResult(state, 'INSUFFICIENT_CREDITS', `Faltam créditos ($${cost}).`);

  const requestedIds = Array.isArray(payload?.hunterIds) ? payload.hunterIds : [];
  const squad = team.roster.filter((h) => requestedIds.includes(h.id) && h.status === HUNTER_STATUS.IDLE);
  if (squad.length === 0) return failResult(state, 'NO_IDLE_SQUAD', 'Selecione ao menos 1 caçador livre para invadir.');

  const garrison = getSectorGarrison({ state, sectorId: sector.id, config });
  const attackerPower = getSquadPower(squad, config);
  const defenderPower = Math.max(1, garrison.power);
  const defender = state.teams[sector.ownerTeamId];

  const siegeId = `siege_${state.nextSiegeId}`;
  const isHumanAttacker = !team.isBot;
  const isFrontier = isSectorFrontier({ state, sectorId: sector.id, teamId: actorTeamId });
  const botBase = config.pvp?.botSiegeBaseSeconds ?? 7;
  const botVar = config.pvp?.botSiegeVarianceSeconds ?? 3;
  let attackModal = null;
  let duration;

  if (isHumanAttacker) {
    attackModal = createTwoAxisSiegeModal({
      modalId: `modal_${siegeId}`,
      siegeId,
      sector,
      attackerPower,
      defenderPower,
      defenderCodename: defender?.codename || 'Rival',
      hasAssaultDoctrine: team.upgrades.includes('assault_doctrine'),
      defenderHasFortification: Boolean(defender?.upgrades.includes('fortification')),
      isFrontier,
      excludeMode: team.lastMinigameMode || null,
      config,
      forcedMode: payload?.forcedMode || null,
    });
    duration = attackModal.remainingSeconds;
  } else {
    duration = botBase + randInt(0, botVar);
  }

  const squadIdSet = new Set(squad.map((h) => h.id));

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits - cost,
    activeModal: isHumanAttacker ? attackModal : t.activeModal,
    lastMinigameMode: isHumanAttacker && attackModal ? attackModal.mode : t.lastMinigameMode,
    roster: t.roster.map((h) =>
      squadIdSet.has(h.id) ? { ...h, status: HUNTER_STATUS.BUSY, siegeId } : h
    ),
  }));

  const siege = {
    id: siegeId,
    sectorId: sector.id,
    attackerTeamId: actorTeamId,
    defenderTeamId: sector.ownerTeamId,
    attackerHunterIds: squad.map((h) => h.id),
    attackerPower,
    defenderPower,
    resolvedLockLevel: isHumanAttacker && attackModal ? attackModal.lockLevel : null,
    ownerChangedDuringSiege: false,
    reclashCount: 0,
    isHumanAttacker,
    isFrontier,
    remaining: duration,
    totalSeconds: duration,
    status: SIEGE_STATUS.ACTIVE,
  };

  next = {
    ...next,
    activeSieges: [...next.activeSieges, siege],
    nextSiegeId: next.nextSiegeId + 1,
    ...appendScopedLog({
      state: next,
      message: `CERCO EM ${sector.name.toUpperCase()}! ${team.codename} (P${attackerPower}) está invadindo ${defender?.codename || 'Rival'} (P${defenderPower})!`,
      severity: 'danger',
      scope: LOG_SCOPE.GLOBAL,
    }),
  };

  return okResult(next, [{ type: 'SIEGE_STARTED', siege }]);
}

function handleInstallMiner({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const sector = state.sectors[payload?.sectorId];
  if (!sector || sector.ownerTeamId !== actorTeamId) {
    return failResult(state, 'NOT_OWNER', 'Domine o setor antes de instalar um minerador.');
  }
  if (sector.hasMiner) return failResult(state, 'MINER_EXISTS', 'Este setor já possui minerador.');

  const tier = config.sectorTiers[String(sector.tier)];
  if (team.credits < tier.minerCost) {
    return failResult(state, 'INSUFFICIENT_CREDITS', `Faltam créditos ($${tier.minerCost}).`);
  }

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits - tier.minerCost,
  }));

  next = {
    ...next,
    sectors: {
      ...next.sectors,
      [sector.id]: { ...sector, hasMiner: true },
    },
    ...appendScopedLog({
      state: next,
      message: `${team.codename} instalou minerador (N${sector.tier} +$${tier.minerIncome}/s) em ${sector.name}.`,
      severity: 'info',
      scope: LOG_SCOPE.GLOBAL,
    }),
  };

  return okResult(next, [{ type: 'MINER_INSTALLED', teamId: actorTeamId, sectorId: sector.id }]);
}

function handleApplyShield({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const sector = state.sectors[payload?.sectorId];
  if (!sector || sector.ownerTeamId !== actorTeamId) {
    return failResult(state, 'NOT_OWNER', 'Você precisa controlar o setor para ativar Escudo.');
  }
  if ((team.inventory.sector_shield || 0) <= 0) {
    return failResult(state, 'NO_SHIELD', 'Sem Escudos de Setor no estoque.');
  }
  if (sector.shieldSeconds > 0) {
    return failResult(state, 'ALREADY_SHIELDED', `Escudo já ativo neste setor (${sector.shieldSeconds}s).`);
  }
  if ((sector.shieldCooldownSeconds || 0) > 0) {
    return failResult(state, 'SHIELD_COOLDOWN', `Recarga de Escudo em ${sector.name} (${sector.shieldCooldownSeconds}s).`);
  }

  const siegesHere = state.activeSieges.filter((s) => s.sectorId === sector.id);
  if (siegesHere.length > 0 && config.pvp?.sectorShieldBlocksActiveSiege === false) {
    return failResult(state, 'SIEGE_ACTIVE', 'Escudo só pode ser ativado antes do cerco começar.');
  }

  const duration = config.territory.shieldDurationSeconds;
  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    inventory: { ...t.inventory, sector_shield: t.inventory.sector_shield - 1 },
  }));

  next = {
    ...next,
    sectors: {
      ...next.sectors,
      [sector.id]: { ...sector, shieldSeconds: duration },
    },
    ...appendScopedLog({
      state: next,
      message: `ESCUDO (${duration}s) ativado por ${team.codename} em ${sector.name}!`,
      severity: 'success',
      scope: LOG_SCOPE.GLOBAL,
    }),
  };

  if (config.pvp?.sectorShieldBlocksActiveSiege !== false && siegesHere.length > 0) {
    const refundPct = config.pvp?.siegeCancelRefundPercent ?? 50;
    for (const siege of siegesHere) {
      next = cancelSiege({
        state: next,
        siegeId: siege.id,
        reason: 'Escudo ativado pelo defensor',
        refundPercent: refundPct,
        config,
      });
    }
  }

  return okResult(next, [{ type: 'SHIELD_APPLIED', teamId: actorTeamId, sectorId: sector.id }]);
}

function handleScanSector({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const sector = state.sectors[payload?.sectorId];
  if (!sector || sector.ownerTeamId !== actorTeamId) {
    return failResult(state, 'NOT_OWNER', 'Domine o setor antes de varrer pistas.');
  }
  if (team.treasureFound) return failResult(state, 'TREASURE_ALREADY_FOUND', 'Sua equipe já sabe onde está o Tesouro.');
  if (team.scannedSectors[sector.id]) return failResult(state, 'ALREADY_SCANNED', 'Este setor já foi varrido pela sua equipe.');

  const alreadyScanning = state.activeTasks.some(
    (t) => t.teamId === actorTeamId && t.type === TASK_TYPE.SCAN && t.sectorId === sector.id
  );
  if (alreadyScanning) return failResult(state, 'ALREADY_SCANNING', 'Varredura já em andamento neste setor.');

  const cost = config.territory.scanCost;
  if (team.credits < cost) return failResult(state, 'INSUFFICIENT_CREDITS', `Faltam créditos ($${cost}).`);

  const stationed = getTeamStationedHunters({ team, sectorId: sector.id });
  if (stationed.length === 0) return failResult(state, 'NO_GARRISON', 'Setor sem guarnição para varrer.');

  const fastest = Math.min(...stationed.map((h) => config.ranks[h.rank].actionSeconds));
  const districtOpsCut = getTeamDistrictSynergies({ state, teamId: actorTeamId, config }).opsTimeReductionSeconds || 0;
  const duration = Math.max(1, fastest - (team.upgrades.includes('rapid_ops') ? 2 : 0) - districtOpsCut);
  const taskId = `task_${state.nextTaskId}`;

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits - cost,
  }));

  next = {
    ...next,
    activeTasks: [
      ...next.activeTasks,
      {
        id: taskId,
        teamId: actorTeamId,
        type: TASK_TYPE.SCAN,
        label: `Varrer ${sector.name}`,
        sectorId: sector.id,
        remaining: duration,
        totalSeconds: duration,
      },
    ],
    nextTaskId: next.nextTaskId + 1,
    ...appendScopedLog({
      state: next,
      message: `Varrendo pistas do Tesouro em ${sector.name} (${duration}s).`,
      severity: 'info',
      scope: LOG_SCOPE.TEAM,
      visibleToTeamIds: [actorTeamId],
    }),
  };

  return okResult(next, [{ type: 'SCAN_STARTED', teamId: actorTeamId, sectorId: sector.id }]);
}

function handleLockTreasure({ state, actorTeamId, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  if (!team.treasureFound) return failResult(state, 'TREASURE_NOT_FOUND', 'Encontre o setor do Tesouro primeiro.');
  if (team.treasureLocked) return failResult(state, 'ALREADY_LOCKED', 'Cofre já travado pela sua equipe.');

  const tSector = state.sectors[state.treasureSectorId];
  if (tSector?.ownerTeamId !== actorTeamId) {
    return failResult(state, 'MUST_OWN_TREASURE', `Controle ${tSector?.name || 'o setor do Tesouro'} para travar o cofre.`);
  }

  const cost = getTeamLockCost({ state, team, config });
  if (team.credits < cost) return failResult(state, 'INSUFFICIENT_CREDITS', `Faltam créditos ($${cost}).`);

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits - cost,
    treasureLocked: true,
  }));

  next = revealTreasureGlobally({
    state: next,
    message: `ALERTA GLOBAL: ${team.codename} travou o Cofre do Tesouro em ${tSector.name}! Local revelado a todas as equipes!`,
  });

  return okResult(next, [{ type: 'TREASURE_LOCKED', teamId: actorTeamId, sectorId: tSector.id }]);
}

function handleStartPrep({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  if (!team.treasureLocked) return failResult(state, 'TREASURE_NOT_LOCKED', 'Trave o Cofre antes dos preparos.');
  if (state.sectors[state.treasureSectorId]?.ownerTeamId !== actorTeamId) {
    return failResult(state, 'MUST_OWN_TREASURE', 'Você precisa controlar o setor do Tesouro para preparar.');
  }

  const prep = config.treasure.prepTasks.find((p) => p.id === payload?.prepId);
  if (!prep) return failResult(state, 'INVALID_PREP', 'Preparo inválido.');
  if (team.completedPreps.includes(prep.id)) return failResult(state, 'PREP_ALREADY_DONE', 'Preparo já concluído.');

  const alreadyRunning = state.activeTasks.some(
    (t) => t.teamId === actorTeamId && t.type === TASK_TYPE.PREP && t.prepId === prep.id
  );
  if (alreadyRunning) return failResult(state, 'PREP_IN_PROGRESS', 'Preparo já em andamento.');

  const hunter = team.roster.find((h) => h.id === payload?.hunterId && h.status === HUNTER_STATUS.IDLE);
  if (!hunter) return failResult(state, 'HUNTER_NOT_IDLE', 'É necessário 1 caçador livre na Base.');
  if (team.credits < prep.cost) return failResult(state, 'INSUFFICIENT_CREDITS', `Faltam créditos ($${prep.cost}).`);

  const cut = hunter.rank === 'S' ? 5 : hunter.rank === 'A' ? 4 : hunter.rank === 'B' ? 2 : 0;
  const duration = Math.max(2, prep.baseSeconds - cut - (team.upgrades.includes('rapid_ops') ? 2 : 0));
  const taskId = `task_${state.nextTaskId}`;

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits - prep.cost,
    roster: t.roster.map((h) =>
      h.id === hunter.id ? { ...h, status: HUNTER_STATUS.BUSY, taskId } : h
    ),
  }));

  next = {
    ...next,
    activeTasks: [
      ...next.activeTasks,
      {
        id: taskId,
        teamId: actorTeamId,
        type: TASK_TYPE.PREP,
        prepId: prep.id,
        label: prep.name,
        hunterId: hunter.id,
        remaining: duration,
        totalSeconds: duration,
      },
    ],
    nextTaskId: next.nextTaskId + 1,
    ...appendScopedLog({
      state: next,
      message: `${hunter.name} iniciou "${prep.name}" (${duration}s).`,
      severity: 'info',
      scope: LOG_SCOPE.TEAM,
      visibleToTeamIds: [actorTeamId],
    }),
  };

  return okResult(next, [{ type: 'PREP_STARTED', teamId: actorTeamId, prepId: prep.id }]);
}

function handleStartExtraction({ state, actorTeamId, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  if (!team.treasureLocked) return failResult(state, 'TREASURE_NOT_LOCKED', 'Trave o Cofre primeiro.');
  if (team.completedPreps.length < config.treasure.prepTasks.length) {
    return failResult(state, 'PREPS_INCOMPLETE', 'Conclua os 3 preparos antes da extração.');
  }
  if (team.status === TEAM_STATUS.EXTRACTING) {
    return failResult(state, 'ALREADY_EXTRACTING', 'Extração já está em andamento.');
  }

  const tSector = state.sectors[state.treasureSectorId];
  if (tSector?.ownerTeamId !== actorTeamId) {
    return failResult(state, 'MUST_OWN_TREASURE', 'Controle o setor do Tesouro para extrair.');
  }

  const cost = config.treasure.extractionCost;
  if (team.credits < cost) return failResult(state, 'INSUFFICIENT_CREDITS', `Faltam créditos ($${cost}).`);

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits - cost,
    status: TEAM_STATUS.EXTRACTING,
    extractingRemaining: config.match.extractionSeconds,
  }));

  next = revealTreasureGlobally({
    state: next,
    message: `EMERGÊNCIA: ${team.codename} iniciou a EXTRAÇÃO (${config.match.extractionSeconds}s) em ${tSector.name}! Invada o setor ou dispare EMP!`,
  });

  return okResult(next, [{ type: 'EXTRACTION_STARTED', teamId: actorTeamId, sectorId: tSector.id }]);
}

function handleClaimRequest({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const liveRequests = state.requests.filter((r) => !isRequestExpired(r, state.elapsed));
  const req = liveRequests.find((r) => r.id === payload?.requestId);

  if (!req) {
    return failResult({ ...state, requests: liveRequests }, 'REQUEST_EXPIRED', 'Este contrato expirou ou já foi entregue por outra equipe.');
  }
  if (!isRequestReadyForTeam(req, state, actorTeamId, config)) {
    return failResult({ ...state, requests: liveRequests }, 'REQUEST_NOT_READY', 'Os requisitos deste contrato ainda não foram cumpridos.');
  }

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits + req.reward,
    stats: incrementTeamStats(t, { contractsClaimed: 1 }),
  }));

  next = {
    ...next,
    requests: liveRequests.filter((r) => r.id !== req.id),
    ...appendScopedLog({
      state: next,
      message: `Contrato entregue por ${team.codename}: "${req.title}" (+$${req.reward})!`,
      severity: 'success',
      scope: LOG_SCOPE.GLOBAL,
    }),
  };

  return okResult(next, [{ type: 'REQUEST_CLAIMED', teamId: actorTeamId, requestId: req.id, reward: req.reward }]);
}


function handleUseBreachCharge({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const sector = state.sectors[payload?.sectorId];
  if (!sector) return failResult(state, 'SECTOR_NOT_FOUND', 'Setor inválido.');
  if (!sector.ownerTeamId || sector.ownerTeamId === actorTeamId) {
    return failResult(state, 'INVALID_TARGET', 'Carga de Brecha só pode ser usada em setores rivais.');
  }
  if ((team.inventory.breach_charge || 0) <= 0) {
    return failResult(state, 'NO_BREACH_CHARGE', 'Sem Cargas de Brecha no estoque.');
  }

  const hasShield = sector.shieldSeconds > 0;
  const hasActiveMiner = sector.hasMiner && (sector.minerDisabledSeconds || 0) <= 0;
  if (!hasShield && !hasActiveMiner) {
    return failResult(state, 'NO_BREACH_TARGET', 'Este setor não possui Escudo nem Minerador ativo para sabotar.');
  }

  const victimTeamId = sector.ownerTeamId;
  const victim = state.teams[victimTeamId];
  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    inventory: { ...t.inventory, breach_charge: t.inventory.breach_charge - 1 },
  }));

  let updatedSector;
  let effectType;
  let logMessage;

  if (hasShield) {
    const shieldCd = config.territory.shieldCooldownSeconds ?? 40;
    updatedSector = { ...sector, shieldSeconds: 0, shieldCooldownSeconds: shieldCd };
    effectType = 'SHIELD_BROKEN';
    logMessage = `CARGA DE BRECHA! ${team.codename} estourou o Escudo de ${victim?.codename || 'Rival'} em ${sector.name} (recarga ${shieldCd}s)!`;
  } else {
    const disableSec = config.territory.breachMinerDisableSeconds ?? 30;
    updatedSector = { ...sector, minerDisabledSeconds: disableSec };
    effectType = 'MINER_DISABLED';
    logMessage = `CARGA DE BRECHA! ${team.codename} desligou o minerador de ${victim?.codename || 'Rival'} em ${sector.name} por ${disableSec}s!`;
  }

  const updatedRequests = markRetaliationCompleted({
    requests: next.requests,
    actorTeamId,
    victimTeamId,
    elapsed: next.elapsed,
  });

  next = {
    ...next,
    requests: updatedRequests,
    sectors: {
      ...next.sectors,
      [sector.id]: updatedSector,
    },
    ...appendScopedLog({
      state: next,
      message: logMessage,
      severity: 'warning',
      scope: LOG_SCOPE.GLOBAL,
    }),
  };

  return okResult(next, [{ type: 'BREACH_USED', teamId: actorTeamId, sectorId: sector.id, effectType }]);
}

export const TERRITORY_HANDLERS = {
  [ACTION_TYPES.CAPTURE_NEUTRAL]: handleCaptureNeutral,
  [ACTION_TYPES.REINFORCE_SECTOR]: handleReinforceSector,
  [ACTION_TYPES.RECALL_HUNTER]: handleRecallHunter,
  [ACTION_TYPES.START_SECTOR_SIEGE]: handleStartSectorSiege,
  [ACTION_TYPES.INSTALL_MINER]: handleInstallMiner,
  [ACTION_TYPES.APPLY_SHIELD]: handleApplyShield,
  [ACTION_TYPES.USE_BREACH_CHARGE]: handleUseBreachCharge,
  [ACTION_TYPES.SCAN_SECTOR]: handleScanSector,
  [ACTION_TYPES.LOCK_TREASURE]: handleLockTreasure,
  [ACTION_TYPES.START_PREP]: handleStartPrep,
  [ACTION_TYPES.START_EXTRACTION]: handleStartExtraction,
  [ACTION_TYPES.CLAIM_REQUEST]: handleClaimRequest,
};
