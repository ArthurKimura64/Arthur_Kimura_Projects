import {
  MATCH_STATUS,
  TEAM_STATUS,
  HUNTER_STATUS,
  SCAN_STATUS,
  TASK_TYPE,
  LOG_SCOPE,
  ACTION_TYPES,
} from './constants.js';
import {
  appendScopedLog,
  updateTeam,
  incrementTeamStats,
  getTeamIncomeBreakdown,
  getScaledMarketRules,
  isTeamEmpImmune,
} from './selectors.js';
import {
  createHunterOffer,
  createHackerOffer,
} from './serverState.js';
import {
  isRequestPossible,
  generateValidRequest,
} from './requestSystem.js';
import {
  resolveBotSiegeByPower,
  resolveSiegeOutcome,
} from './territoryActions.js';
import {
  resolveBotHackDefense,
  resolveHackOutcome,
} from './hackActions.js';
import { dispatchAction } from './actionDispatcher.js';
import { decideBotActions, resolveBotDifficultyPreset } from './botBrain.js';

function completeTask({ state, task, config }) {
  const team = state.teams[task.teamId];
  if (!team) return state;

  if (task.type === TASK_TYPE.CAPTURE) {
    const sector = state.sectors[task.sectorId];
    if (!sector || sector.ownerTeamId !== null) {
      // Outro time dominou primeiro: devolve caçador + reembolsa custo de captura
      let next = updateTeam(state, task.teamId, (t) => ({
        ...t,
        credits: t.credits + config.territory.neutralCaptureCost,
        roster: t.roster.map((h) =>
          h.id === task.hunterId ? { ...h, status: HUNTER_STATUS.IDLE, taskId: null } : h
        ),
      }));
      return {
        ...next,
        ...appendScopedLog({
          state: next,
          message: `Captura em ${sector?.name || task.sectorId} cancelada — outra equipe chegou antes (+$${config.territory.neutralCaptureCost}).`,
          severity: 'warning',
          scope: LOG_SCOPE.TEAM,
          visibleToTeamIds: [task.teamId],
        }),
      };
    }

    let next = updateTeam(state, task.teamId, (t) => ({
      ...t,
      stats: incrementTeamStats(t, { sectorsCaptured: 1 }),
      roster: t.roster.map((h) =>
        h.id === task.hunterId ? { ...h, status: HUNTER_STATUS.STATIONED, sectorId: sector.id, taskId: null } : h
      ),
    }));

    // Cancela imediatamente qualquer outra captura neutra concorrente no mesmo setor!
    const losingTasks = next.activeTasks.filter(
      (t) => t.id !== task.id && t.type === TASK_TYPE.CAPTURE && t.sectorId === sector.id
    );
    const remainingTasks = next.activeTasks.filter(
      (t) => !(t.type === TASK_TYPE.CAPTURE && t.sectorId === sector.id)
    );

    for (const lost of losingTasks) {
      next = updateTeam(next, lost.teamId, (t) => ({
        ...t,
        credits: t.credits + config.territory.neutralCaptureCost,
        roster: t.roster.map((h) =>
          h.id === lost.hunterId ? { ...h, status: HUNTER_STATUS.IDLE, taskId: null } : h
        ),
      }));
      next = {
        ...next,
        ...appendScopedLog({
          state: next,
          message: `Corrida perdida em ${sector.name}: ${team.codename} chegou antes (+$${config.territory.neutralCaptureCost}).`,
          severity: 'warning',
          scope: LOG_SCOPE.TEAM,
          visibleToTeamIds: [lost.teamId],
        }),
      };
    }

    return {
      ...next,
      activeTasks: remainingTasks,
      sectors: {
        ...next.sectors,
        [sector.id]: { ...sector, ownerTeamId: task.teamId, hasMiner: false, minerDisabledSeconds: 0, shieldSeconds: 0, shieldCooldownSeconds: 0 },
      },
      ...appendScopedLog({
        state: next,
        message: `${team.codename} dominou ${sector.name}.`,
        severity: 'info',
        scope: LOG_SCOPE.GLOBAL,
      }),
    };
  }

  if (task.type === TASK_TYPE.SCAN) {
    const sector = state.sectors[task.sectorId];
    if (!sector) return state;

    let result = SCAN_STATUS.NEGATIVE;
    if (sector.id === state.treasureSectorId) result = SCAN_STATUS.CONFIRMED;
    else if (sector.neighbors.includes(state.treasureSectorId)) result = SCAN_STATUS.RESIDUAL;

    const label =
      result === SCAN_STATUS.CONFIRMED
        ? `TESOURO LOCALIZADO em ${sector.name}!`
        : result === SCAN_STATUS.RESIDUAL
        ? `Sinal Próximo em ${sector.name}! Tesouro em um setor vizinho.`
        : `Setor ${sector.name} vazio (vizinhos diretos descartados).`;

    const earnedPioneer =
      result === SCAN_STATUS.CONFIRMED &&
      !state.pioneerTeamId &&
      !state.treasureRevealedToAll;
    const pioneerBonus = earnedPioneer ? (config.treasure?.pioneerDiscoveryBonus ?? 120) : 0;
    const pioneerLockDiscount = config.treasure?.pioneerLockDiscount ?? 60;

    let next = updateTeam(state, task.teamId, (t) => ({
      ...t,
      credits: t.credits + pioneerBonus,
      treasureFound: t.treasureFound || result === SCAN_STATUS.CONFIRMED,
      scannedSectors: { ...t.scannedSectors, [sector.id]: result },
    }));

    if (earnedPioneer) {
      next = { ...next, pioneerTeamId: task.teamId };
    }

    const logMsg = earnedPioneer
      ? `PIONEIRO! ${label} (+$${pioneerBonus} de descoberta e -$${pioneerLockDiscount} ao travar o cofre)`
      : `Pista: ${label}`;

    return {
      ...next,
      ...appendScopedLog({
        state: next,
        message: logMsg,
        severity: result === SCAN_STATUS.CONFIRMED ? 'success' : result === SCAN_STATUS.RESIDUAL ? 'warning' : 'info',
        scope: LOG_SCOPE.TEAM,
        visibleToTeamIds: [task.teamId],
      }),
    };
  }

  if (task.type === TASK_TYPE.PREP) {
    const tSector = state.sectors[state.treasureSectorId];
    if (!tSector || tSector.ownerTeamId !== task.teamId) {
      const prepSpec = config.treasure.prepTasks.find((p) => p.id === task.prepId);
      const refund = prepSpec ? Math.round(prepSpec.cost * 0.5) : 0;
      let next = updateTeam(state, task.teamId, (t) => ({
        ...t,
        credits: t.credits + refund,
        roster: t.roster.map((h) =>
          h.id === task.hunterId ? { ...h, status: HUNTER_STATUS.IDLE, taskId: null } : h
        ),
      }));
      return {
        ...next,
        ...appendScopedLog({
          state: next,
          message: `Preparo "${task.label}" cancelado — setor do Tesouro perdido${refund > 0 ? ` (+$${refund} reembolso)` : ''}.`,
          severity: 'warning',
          scope: LOG_SCOPE.TEAM,
          visibleToTeamIds: [task.teamId],
        }),
      };
    }

    let next = updateTeam(state, task.teamId, (t) => ({
      ...t,
      roster: t.roster.map((h) =>
        h.id === task.hunterId ? { ...h, status: HUNTER_STATUS.IDLE, taskId: null } : h
      ),
      completedPreps: t.completedPreps.includes(task.prepId)
        ? t.completedPreps
        : [...t.completedPreps, task.prepId],
    }));

    const prepCount = next.teams[task.teamId].completedPreps.length;
    return {
      ...next,
      ...appendScopedLog({
        state: next,
        message: `${team.codename} concluiu preparo no cofre (${prepCount}/${config.treasure.prepTasks.length})!`,
        severity: 'warning',
        scope: LOG_SCOPE.GLOBAL,
      }),
    };
  }

  return state;
}

// Avança exatamente 1 segundo de simulação simétrica no servidor
export function processServerTick({ state, config, world, extraHandlers = null }) {
  if (!state || state.status !== MATCH_STATUS.RUNNING) return state;

  const elapsed = state.elapsed + 1;

  // 1. Escudos de setor, recarga pós-escudo e mineradores sabotados por Carga de Brecha
  const shieldCdDuration = config.territory.shieldCooldownSeconds ?? 40;
  const sectors = {};
  for (const [id, s] of Object.entries(state.sectors)) {
    let nextShield = s.shieldSeconds;
    let nextCd = s.shieldCooldownSeconds || 0;
    let nextMinerDis = s.minerDisabledSeconds || 0;
    let changed = false;

    if (nextShield > 1) {
      nextShield -= 1;
      changed = true;
    } else if (nextShield === 1) {
      nextShield = 0;
      nextCd = shieldCdDuration;
      changed = true;
    } else if (nextCd > 0) {
      nextCd -= 1;
      changed = true;
    }

    if (nextMinerDis > 0) {
      nextMinerDis -= 1;
      changed = true;
    }

    sectors[id] = changed
      ? { ...s, shieldSeconds: nextShield, shieldCooldownSeconds: nextCd, minerDisabledSeconds: nextMinerDis }
      : s;
  }

  // 2. Renda simétrica ($2/s + mineradores), feridos, recuperação e extração de TODAS as equipes
  const teams = {};
  let winnerTeamId = null;
  let pendingLogs = [];

  for (const tid of state.teamOrder) {
    const t = state.teams[tid];
    const income = getTeamIncomeBreakdown({ state, teamId: tid, config }).totalIncome;

    const nextRoster = t.roster.map((h) => {
      if (h.status !== HUNTER_STATUS.INJURED) return h;
      return h.injuryTimer <= 1
        ? { ...h, status: HUNTER_STATUS.IDLE, injuryTimer: 0 }
        : { ...h, injuryTimer: h.injuryTimer - 1 };
    });

    let nextStatus = t.status;
    let nextRecover = t.recoverRemaining;
    let nextExtract = t.extractingRemaining;

    if (nextStatus === TEAM_STATUS.RECOVERING) {
      nextRecover = Math.max(0, nextRecover - 1);
      if (nextRecover === 0) nextStatus = TEAM_STATUS.ACTIVE;
    } else if (nextStatus === TEAM_STATUS.EXTRACTING) {
      if (sectors[state.treasureSectorId]?.ownerTeamId !== tid) {
        nextStatus = TEAM_STATUS.ACTIVE;
        nextExtract = 0;
        pendingLogs.push({
          message: `${t.codename} perdeu o setor do Tesouro! Extração cancelada!`,
          severity: 'danger',
          scope: LOG_SCOPE.GLOBAL,
        });
      } else if (nextExtract <= 1) {
        nextExtract = 0;
        if (!winnerTeamId) winnerTeamId = tid;
      } else {
        nextExtract -= 1;
      }
    }

    const nextBotMemory = t.botMemory
      ? {
          ...t.botMemory,
          siegeCooldown: Math.max(0, (t.botMemory.siegeCooldown ?? t.botMemory.attackCooldown ?? 0) - 1),
          hackCooldown: Math.max(0, (t.botMemory.hackCooldown ?? t.botMemory.attackCooldown ?? 0) - 1),
          promoteCooldown: Math.max(0, (t.botMemory.promoteCooldown ?? 0) - 1),
        }
      : null;

    teams[tid] = {
      ...t,
      credits: t.credits + income,
      roster: nextRoster,
      status: nextStatus,
      recoverRemaining: nextRecover,
      extractingRemaining: nextExtract,
      botMemory: nextBotMemory,
    };
  }

  let next = {
    ...state,
    elapsed,
    version: (state.version || 0) + 1,
    sectors,
    teams,
  };

  for (const lg of pendingLogs) {
    next = { ...next, ...appendScopedLog({ state: next, ...lg }) };
  }

  if (winnerTeamId) {
    const winner = next.teams[winnerTeamId];
    return {
      ...next,
      status: MATCH_STATUS.FINISHED,
      winnerTeamId,
      ...appendScopedLog({
        state: next,
        message: `VITÓRIA DE ${winner.codename.toUpperCase()}! O Tesouro Maior foi extraído!`,
        severity: 'success',
        scope: LOG_SCOPE.GLOBAL,
      }),
    };
  }

  // 3. Tarefas ativas (CAPTURES, SCANS, PREPS) — simétricas para humanos e bots!
  const stillRunning = [];
  const finished = [];
  for (const task of next.activeTasks) {
    const ownerTeam = next.teams[task.teamId];
    // Equipe congelada por sabotagem pausa o andamento da tarefa
    if (ownerTeam?.status === TEAM_STATUS.RECOVERING) {
      stillRunning.push(task);
    } else if (task.remaining <= 1) {
      finished.push(task);
    } else {
      stillRunning.push({ ...task, remaining: task.remaining - 1 });
    }
  }
  next = { ...next, activeTasks: stillRunning };
  for (const task of finished) {
    // Revalida se a tarefa não foi cancelada por outra que acabou no mesmo tick
    next = completeTask({ state: next, task, config });
  }

  // 4. Cercos territoriais ativos (`activeSieges`) — mantém modal humano sincronizado
  const remainingSieges = [];
  const expiredBotSieges = [];
  const expiredHumanSieges = [];

  for (const siege of next.activeSieges) {
    if (siege.remaining <= 1) {
      if (siege.isHumanAttacker) expiredHumanSieges.push(siege);
      else expiredBotSieges.push(siege);
    } else {
      const nextRem = siege.remaining - 1;
      remainingSieges.push({ ...siege, remaining: nextRem });
      if (siege.isHumanAttacker) {
        next = updateTeam(next, siege.attackerTeamId, (t) =>
          t.activeModal?.siegeId === siege.id
            ? { ...t, activeModal: { ...t.activeModal, remainingSeconds: nextRem } }
            : t
        );
      }
    }
  }

  next = { ...next, activeSieges: [...remainingSieges, ...expiredBotSieges, ...expiredHumanSieges] };

  for (const siege of expiredBotSieges) {
    next = resolveBotSiegeByPower({ state: next, siegeId: siege.id, config });
  }
  for (const siege of expiredHumanSieges) {
    next = resolveSiegeOutcome({ state: next, siegeId: siege.id, attackerWon: false, config });
  }

  // 4B. Ataques de Hackers ativos (`activeHacks`) — simétricos para humanos e bots!
  const remainingHacks = [];
  const expiredBotHacks = [];
  const expiredHumanHacks = [];

  for (const hack of next.activeHacks) {
    if (hack.remaining <= 1) {
      if (hack.isHumanTarget) expiredHumanHacks.push(hack);
      else expiredBotHacks.push(hack);
    } else {
      const nextRem = hack.remaining - 1;
      remainingHacks.push({ ...hack, remaining: nextRem });
      if (hack.isHumanTarget) {
        next = updateTeam(next, hack.targetTeamId, (t) =>
          t.activeModal?.hackId === hack.id
            ? { ...t, activeModal: { ...t.activeModal, remainingSeconds: nextRem } }
            : t
        );
      }
    }
  }

  next = { ...next, activeHacks: [...remainingHacks, ...expiredBotHacks, ...expiredHumanHacks] };

  for (const hack of expiredBotHacks) {
    next = resolveBotHackDefense({ state: next, hackId: hack.id, config });
  }
  for (const hack of expiredHumanHacks) {
    next = resolveHackOutcome({ state: next, hackId: hack.id, hackSucceeded: true, config });
  }

  // 5. Rotação da Rede Compartilhada (escala simétrica para 5-6 equipes)
  const marketRules = getScaledMarketRules({ teamCount: next.teamOrder.length, config });
  let hunterOffers = next.hunterOffers.map((o) => ({ ...o, expiresIn: o.expiresIn - 1 })).filter((o) => o.expiresIn > 0);
  let hackerOffers = next.hackerOffers.map((o) => ({ ...o, expiresIn: o.expiresIn - 1 })).filter((o) => o.expiresIn > 0);
  let { nextOfferId, nextReqId, hunterOfferTick, hackerOfferTick, reqTick } = next;

  hunterOfferTick += 1;
  if (hunterOfferTick >= marketRules.hunterSpawnSeconds) {
    hunterOfferTick = 0;
    if (hunterOffers.length < marketRules.maxLiveHunters) {
      hunterOffers.push(createHunterOffer({ config, world, offerId: nextOfferId }));
      nextOfferId += 1;
    }
  }

  hackerOfferTick += 1;
  if (hackerOfferTick >= marketRules.hackerSpawnSeconds) {
    hackerOfferTick = 0;
    if (hackerOffers.length < marketRules.maxLiveHackers) {
      hackerOffers.push(createHackerOffer({ config, world, offerId: nextOfferId }));
      nextOfferId += 1;
    }
  }

  // Só gera 1 EMP de Emergência (Rank A) se houver extrator vulnerável (sem imunidade a EMP nem EMP em voo!)
  const hasVulnerableExtractor = next.teamOrder.some((tid) => {
    const tm = next.teams[tid];
    if (tm.status !== TEAM_STATUS.EXTRACTING) return false;
    if (isTeamEmpImmune({ state: next, team: tm })) return false;
    const empInFlight = next.activeHacks.some(
      (h) => h.targetTeamId === tid && (h.hackerOffer.isEmergencyEmp || h.hackerOffer.op?.type === 'EMP')
    );
    return !empInFlight;
  });

  if (hasVulnerableExtractor && !hackerOffers.some((h) => h.isEmergencyEmp)) {
    hackerOffers = [
      createHackerOffer({
        config,
        world,
        offerId: nextOfferId,
        forcedRank: config.hackers?.emergencyEmpRank || 'A',
        isEmergencyEmp: true,
      }),
      ...hackerOffers,
    ];
    nextOfferId += 1;
  } else if (!hasVulnerableExtractor) {
    // Limpa oferta EMP-RESGATE ociosa quando não há mais nenhum alvo vulnerável extraindo
    hackerOffers = hackerOffers.filter((h) => !h.isEmergencyEmp);
  }

  let requests = next.requests
    .map((r) => ({ ...r, expiresIn: Math.max(0, r.expiresAt - elapsed) }))
    .filter((r) => r.expiresIn > 0 && isRequestPossible(r, next, config));

  reqTick += 1;
  if (reqTick >= marketRules.requestSpawnSeconds) {
    reqTick = 0;
    if (requests.length < marketRules.maxLiveRequests) {
      const fresh = generateValidRequest({ state: { ...next, requests }, world, config, idNum: nextReqId });
      if (fresh) {
        requests.push(fresh);
        nextReqId += 1;
      }
    }
  }

  next = {
    ...next,
    hunterOffers,
    hackerOffers,
    requests,
    nextOfferId,
    nextReqId,
    hunterOfferTick,
    hackerOfferTick,
    reqTick,
  };

  // 6. Decisões dos Bots com rotação justa de ordem (elimina viés de team_2 em ofertas disputadas!)
  const rotOffset = next.teamOrder.length > 0 ? next.elapsed % next.teamOrder.length : 0;
  const rotatedTeamOrder = [
    ...next.teamOrder.slice(rotOffset),
    ...next.teamOrder.slice(0, rotOffset),
  ];
  const diffPreset = resolveBotDifficultyPreset({ state: next, config });
  const cooldownMult = diffPreset.cooldownMultiplier ?? 1;

  for (const tid of rotatedTeamOrder) {
    const bot = next.teams[tid];
    if (!bot?.isBot || bot.status !== TEAM_STATUS.ACTIVE) continue;

    const profile = world.rivals.find((r) => r.id === bot.botProfileId) || world.rivals[0];
    const nextDecTick = (bot.botMemory?.decisionTick ?? 0) + 1;
    const interval = Math.max(1, diffPreset.decisionInterval ?? profile.decisionInterval ?? 2);

    if (nextDecTick < interval) {
      next = updateTeam(next, tid, (t) => ({
        ...t,
        botMemory: { ...t.botMemory, decisionTick: nextDecTick },
      }));
      continue;
    }

    next = updateTeam(next, tid, (t) => ({
      ...t,
      botMemory: { ...t.botMemory, decisionTick: 0 },
    }));

    const plannedActions = decideBotActions({ state: next, botTeamId: tid, config, world });
    for (const act of plannedActions) {
      const res = dispatchAction({
        state: next,
        actorTeamId: tid,
        action: act,
        config,
        world,
        extraHandlers,
      });
      if (res.ok) {
        next = res.state;
        if (act.type === ACTION_TYPES.START_SECTOR_SIEGE) {
          const baseSiegeCd = profile.siegeCooldown ?? profile.attackCooldown ?? 30;
          const siegeCd = Math.max(2, Math.round(baseSiegeCd * cooldownMult));
          next = updateTeam(next, tid, (t) => ({
            ...t,
            botMemory: {
              ...t.botMemory,
              siegeCooldown: siegeCd,
            },
          }));
        } else if (act.type === ACTION_TYPES.HIRE_HACKER_OFFER) {
          const baseHackCd = profile.hackCooldown ?? profile.attackCooldown ?? 30;
          const hackCd = Math.max(2, Math.round(baseHackCd * cooldownMult));
          next = updateTeam(next, tid, (t) => ({
            ...t,
            botMemory: {
              ...t.botMemory,
              hackCooldown: hackCd,
            },
          }));
        } else if (act.type === ACTION_TYPES.PROMOTE_HUNTER) {
          const promoteCd = diffPreset.promoteCooldownSeconds ?? config.market.botPromoteCooldownSeconds;
          next = updateTeam(next, tid, (t) => ({
            ...t,
            botMemory: { ...t.botMemory, promoteCooldown: promoteCd },
          }));
        }
      }
    }
  }

  return next;
}

// Utilitário de Lazy-Tick para servidor multiplayer (avança N segundos pendentes de uma vez, com teto seguro)
export function advanceTicks({ state, ticks, config, world, extraHandlers = null, maxCatchUp = 30 }) {
  const count = Math.max(0, Math.min(maxCatchUp, Math.floor(ticks)));
  let current = state;
  for (let i = 0; i < count; i += 1) {
    if (current.status !== MATCH_STATUS.RUNNING) break;
    current = processServerTick({ state: current, config, world, extraHandlers });
  }
  return current;
}
