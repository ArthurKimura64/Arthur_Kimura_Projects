import {
  clamp,
  getSquadPower,
  analyzeScansMap,
} from '../utils.js';
import {
  BOT_DIFFICULTY,
  TEAM_STATUS,
  HUNTER_STATUS,
  TASK_TYPE,
  ACTION_TYPES,
} from './constants.js';
import {
  getTeam,
  getTeamIdleHunters,
  getTeamStationedHunters,
  getTeamOwnedSectors,
  getTeamFirewallLevel,
  getTeamHireCost,
  getTeamConsumableCost,
  getTeamLockCost,
  getTeamDistrictSynergies,
  isSectorFrontier,
  getTeamProgressPercent,
  getSectorGarrison,
  getRatioModifier,
  isTeamInLockdown,
  isTeamEmpImmune,
} from './selectors.js';
import { getTwoAxisSiegePreview } from './minigameEngine.js';
import { isRequestExpired, isRequestReadyForTeam } from './requestSystem.js';

const FALLBACK_DIFFICULTY_PRESETS = {
  [BOT_DIFFICULTY.NORMAL]: {
    id: BOT_DIFFICULTY.NORMAL,
    decisionInterval: 1,
    maxActionsPerDecision: 5,
    graceMultiplier: 0.7,
    cooldownMultiplier: 0.65,
    promoteCooldownSeconds: 10,
    maxParallelCaptures: 2,
    maxParallelScans: 1,
    maxParallelPreps: 2,
    extraDesiredMiners: 1,
    extraMaxSectors: 1,
    idleHireSoftCap: 4,
    hireChance: 0.85,
    aggressionBonus: 12,
    hackerChanceBonus: 14,
    deterministicDecisions: false,
    pressureLeaderEconomy: true,
    useInfoGainScan: true,
    rushSingleSuspect: true,
    readNeutralRaces: true,
    smartPaybackEconomy: true,
    surgicalHackTiming: true,
    proactiveTreasureShield: true,
    smartGarrisonRotation: true,
    preSiegePromotionCombo: false,
    snipeKeystones: true,
    vaultFortressDiscipline: true,
  },
  [BOT_DIFFICULTY.HARD]: {
    id: BOT_DIFFICULTY.HARD,
    decisionInterval: 1,
    maxActionsPerDecision: 6,
    graceMultiplier: 0.35,
    cooldownMultiplier: 0.32,
    promoteCooldownSeconds: 3,
    maxParallelCaptures: 2,
    maxParallelScans: 2,
    maxParallelPreps: 2,
    extraDesiredMiners: 2,
    extraMaxSectors: 2,
    idleHireSoftCap: 5,
    hireChance: 0.96,
    aggressionBonus: 26,
    hackerChanceBonus: 30,
    deterministicDecisions: false,
    pressureLeaderEconomy: true,
    useInfoGainScan: true,
    rushSingleSuspect: true,
    readNeutralRaces: true,
    smartPaybackEconomy: true,
    surgicalHackTiming: true,
    proactiveTreasureShield: true,
    smartGarrisonRotation: true,
    preSiegePromotionCombo: true,
    snipeKeystones: true,
    vaultFortressDiscipline: true,
  },
  [BOT_DIFFICULTY.VETERAN]: {
    id: BOT_DIFFICULTY.VETERAN,
    decisionInterval: 1,
    maxActionsPerDecision: 8,
    graceMultiplier: 0.15,
    cooldownMultiplier: 0.15,
    promoteCooldownSeconds: 0,
    maxParallelCaptures: 3,
    maxParallelScans: 3,
    maxParallelPreps: 3,
    extraDesiredMiners: 3,
    extraMaxSectors: 3,
    idleHireSoftCap: 6,
    hireChance: 1.0,
    aggressionBonus: 42,
    hackerChanceBonus: 45,
    deterministicDecisions: true,
    pressureLeaderEconomy: true,
    useInfoGainScan: true,
    rushSingleSuspect: true,
    readNeutralRaces: true,
    smartPaybackEconomy: true,
    surgicalHackTiming: true,
    proactiveTreasureShield: true,
    smartGarrisonRotation: true,
    preSiegePromotionCombo: true,
    snipeKeystones: true,
    vaultFortressDiscipline: true,
  },
};

export function resolveBotDifficultyPreset({ state, config }) {
  const raw = String(state?.botDifficulty || config?.botDifficulty?.default || BOT_DIFFICULTY.NORMAL).toUpperCase();
  const id = BOT_DIFFICULTY[raw] || BOT_DIFFICULTY.NORMAL;
  return {
    ...FALLBACK_DIFFICULTY_PRESETS[id],
    ...(config?.botDifficulty?.presets?.[id] || {}),
    id,
  };
}

// Quantos setores ainda DESCONHECIDOS (não varridos e não descartados) uma varredura neste setor cobre
function computeScanInfoGain({ sector, state, team, clues }) {
  if (!sector) return 0;
  let gain = 0;
  const group = [sector.id, ...(sector.neighbors || [])];
  for (const sid of group) {
    if (!state.sectors[sid]) continue;
    if (!team.scannedSectors?.[sid] && !clues.ruledOutIds.has(sid)) {
      gain += 1;
    }
  }
  return gain;
}

// Bissecção matemática de suspeitos (100% Fog of War):
// Avalia o quão bem varrer `sector` particiona o conjunto atual de `clues.suspectIds` (menor pior-caso = melhor!)
function computeSuspectBisectionScore({ sector, clues }) {
  const n = clues?.suspectIds?.size || 0;
  if (!sector || n < 2) return 0;
  const isSuspect = clues.suspectIds.has(sector.id);
  let adjSuspects = 0;
  for (const nb of sector.neighbors || []) {
    if (nb !== sector.id && clues.suspectIds.has(nb)) adjSuspects += 1;
  }

  if (isSuspect) {
    // 3 saídas possíveis: CONFIRMED (fim!), RESIDUAL (adjSuspects) ou NEGATIVE (n - 1 - adjSuspects)
    const remainingIfNeg = Math.max(0, n - 1 - adjSuspects);
    const worstCase = Math.max(adjSuspects, remainingIfNeg);
    return 220 - worstCase * 24;
  }

  // Setor NÃO-suspeito já dominado que toca parte (não todos, não zero) dos suspeitos corta a lista no meio por $50!
  if (adjSuspects > 0 && adjSuspects < n) {
    const worstCase = Math.max(adjSuspects, n - adjSuspects);
    return 155 - worstCase * 22;
  }

  return 0;
}

// Planeja combo humano PROMOTE_HUNTER + START_SECTOR_SIEGE no mesmo turno (100% simétrico!)
function findPreSiegePromotionPlan({
  state,
  team,
  sector,
  curIdle,
  defPower,
  desiredMult = 1.5,
  minWinChance = 0.45,
  targetWinChance = 0.72,
  availableCredits = 0,
  config,
}) {
  if (!sector || !curIdle?.length) return null;
  const invCost = config.territory.rivalInvasionCost;
  if (availableCredits < invCost + 150) return null;

  const baseSquad = chooseBestSquad(curIdle, defPower, config, { desiredMultiplier: desiredMult });
  const baseWin = estimateBotSiegeWinChance({
    state,
    attacker: team,
    sector,
    attackerPower: getSquadPower(baseSquad, config),
    defenderPower: defPower,
    config,
  });
  if (baseWin >= targetWinChance) return null;

  let bestPlan = null;
  for (const h of curIdle) {
    const nextRank = config.ranks[h.rank]?.nextRank;
    if (!nextRank) continue;
    const promoteCost = config.ranks[nextRank]?.promoteCost;
    if (!promoteCost || availableCredits < promoteCost + invCost) continue;

    const simIdle = curIdle.map((u) => (u.id === h.id ? { ...u, rank: nextRank } : u));
    const simSquad = chooseBestSquad(simIdle, defPower, config, { desiredMultiplier: desiredMult });
    const simPower = getSquadPower(simSquad, config);
    const simWin = estimateBotSiegeWinChance({
      state,
      attacker: team,
      sector,
      attackerPower: simPower,
      defenderPower: defPower,
      config,
    });

    const crossedFloor = baseWin < minWinChance && simWin >= minWinChance;
    const bigGain = simWin >= minWinChance && simWin - baseWin >= 0.12;
    if (!crossedFloor && !bigGain) continue;

    const efficiency = (simWin - baseWin) * 1000 - promoteCost * 0.4;
    if (!bestPlan || efficiency > bestPlan.efficiency) {
      bestPlan = {
        hunterToPromote: h,
        promoteCost,
        boostedSquad: simSquad,
        boostedWinChance: simWin,
        efficiency,
      };
    }
  }

  return bestPlan;
}

// Calcula a duração real que um caçador leva para dominar um setor neutro (espelha territoryActions.js)
function estimateNeutralCaptureDuration({ state, team, sectorId, hunter, districtSynergies, config }) {
  const baseSec = config.ranks[hunter.rank]?.actionSeconds ?? 5;
  const rapidCut = team.upgrades.includes('rapid_ops') ? 2 : 0;
  const districtCut = districtSynergies?.opsTimeReductionSeconds || 0;
  const frontierCut = isSectorFrontier({ state, sectorId, teamId: team.teamId })
    ? (config.territory?.frontierCaptureTimeBonusSeconds ?? 1)
    : 0;
  return Math.max(1, baseSec - rapidCut - districtCut - frontierCut);
}

// Lê corridas neutras públicas em andamento (`activeTasks` de CAPTURE de rivais)
function getRivalCaptureRemaining({ state, sectorId, botTeamId }) {
  let minRem = Infinity;
  for (const t of state.activeTasks || []) {
    if (t.type === TASK_TYPE.CAPTURE && t.sectorId === sectorId && t.teamId !== botTeamId) {
      if (t.remaining < minRem) minRem = t.remaining;
    }
  }
  return Number.isFinite(minRem) ? minRem : null;
}

// Pontua valor cirúrgico de um par (Hacker, Alvo) usando apenas telemetria pública
function scoreSurgicalHackerPair({ state, offer, targetTeam, targetPct, retReq, contractPriority, config: _config }) {
  const op = offer.op;
  let score = targetPct * 0.8;
  if (retReq) score += Math.round(contractPriority * 0.9) + 35;

  if (op.type === 'SIPHON') {
    const expectedSteal = Math.min(targetTeam.credits, op.amount || 0);
    if (expectedSteal < 60 && !retReq) return -999;
    score += expectedSteal * 0.4;
    // Alvo acumulando perto de travar cofre ($240) ou extrair ($650)
    if (targetTeam.treasureFound && !targetTeam.treasureLocked && targetTeam.credits >= 180 && targetTeam.credits <= 320) {
      score += 55;
    }
    if (targetTeam.treasureLocked && targetTeam.credits >= 420) {
      score += 75;
    }
  } else if (op.type === 'RANSOM') {
    if (targetTeam.credits >= (op.buyout || 260)) score += 65;
    else if (targetTeam.treasureLocked) score += 70;
    else score += 25;
  } else if (op.type === 'SPOOF' || op.type === 'TOTAL') {
    if (targetTeam.completedPreps.length > 0) {
      score += 95 + targetTeam.completedPreps.length * 25;
    } else if (targetPct >= 15) {
      score += 35;
    } else if (!retReq) {
      return -999; // Não desperdiçar Pista Falsa quando rival não tem pistas/preparos!
    }
    if (op.type === 'TOTAL') {
      score += Math.min(targetTeam.credits, op.amount || 0) * 0.25;
    }
  } else if (op.type === 'FREEZE') {
    const hasPublicTask = (state.activeTasks || []).some(
      (t) => t.teamId === targetTeam.teamId && t.type === TASK_TYPE.CAPTURE
    );
    if (targetTeam.treasureLocked) score += 65;
    if (hasPublicTask) score += 40;
    if (targetPct < 10 && !hasPublicTask && !retReq) return -999;
  }

  // Penaliza levemente alvos com Firewall 2 quando há alvos mais vulneráveis
  const targetFw = getTeamFirewallLevel({ team: targetTeam });
  score -= targetFw * 10;
  // Recompensa eficiência de custo
  score -= offer.cost * 0.08;
  return score;
}

const DEFAULT_UPGRADE_ORDER = [
  'rapid_ops',
  'firewall_1',
  'collect_logistics',
  'fortification',
  'assault_doctrine',
  'infirmary',
  'firewall_2',
];

// Monta esquadrão sem teto ofensivo: contra fortalezas pesadas (N4-N8), busca vantagem/overkill real!
function chooseBestSquad(idleUnits, defenderPower, config, { desiredMultiplier = 1, maxIdleToUse = null } = {}) {
  if (!idleUnits.length) return [];
  const sorted = [...idleUnits].sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power);
  const usable =
    typeof maxIdleToUse === 'number' && maxIdleToUse > 0 && maxIdleToUse < sorted.length
      ? sorted.slice(sorted.length - maxIdleToUse)
      : sorted;

  const safeDef = Math.max(1, defenderPower);
  // Contra guarnições fortes (P6+), tenta montar esquadrão com vantagem/overkill para rebaixar a Trava
  const autoMult = safeDef >= 12 ? 1.5 : safeDef >= 6 ? 1.25 : 1;
  const targetPower = Math.ceil(safeDef * Math.max(desiredMultiplier, autoMult));

  let best = null;
  let bestScore = Infinity;
  const n = Math.min(usable.length, 10);

  for (let mask = 1; mask < (1 << n); mask += 1) {
    let power = 0;
    const picked = [];
    for (let i = 0; i < n; i += 1) {
      if (mask & (1 << i)) {
        power += config.ranks[usable[i].rank].power;
        picked.push(usable[i]);
      }
    }
    if (power >= targetPower) {
      const score = (power - targetPower) * 100 + picked.length;
      if (score < bestScore) {
        bestScore = score;
        best = picked;
      }
    }
  }
  return best || usable;
}

// Estima a chance real de vitória do bot espelhando 100% resolveBotSiegeByPower
// (razão de poder + Overkill/Supremacia + Trava efetiva N1-N8 + Assalto + Fronteira - Fortificação).
export function estimateBotSiegeWinChance({ state, attacker, sector, attackerPower, defenderPower, config }) {
  const safeDef = Math.max(1, defenderPower);
  const defender = sector?.ownerTeamId ? state.teams[sector.ownerTeamId] : null;
  const isFrontier = isSectorFrontier({ state, sectorId: sector?.id, teamId: attacker?.teamId });
  const mod = getRatioModifier({ attackerPower, defenderPower: safeDef, config });
  const preview = getTwoAxisSiegePreview({
    attackerPower,
    defenderPower: safeDef,
    hasAssaultDoctrine: Boolean(attacker?.upgrades?.includes('assault_doctrine')),
    defenderHasFortification: Boolean(defender?.upgrades?.includes('fortification')),
    isFrontier,
    config,
  });
  const assaultBonus = attacker?.upgrades?.includes('assault_doctrine')
    ? (config.pvp?.assaultBotWinBonus ?? 0.12)
    : 0;
  const fortPenalty = defender?.upgrades?.includes('fortification')
    ? (config.pvp?.fortificationBotDefensePenalty ?? 0.12)
    : 0;
  const frontierBonus = isFrontier ? (config.territory?.frontierBotWinBonus ?? 0.05) : 0;
  const lockPenalty = config.pvp?.botSiegeLockPenalty?.[String(preview.lockLevel)] ?? 0;

  return clamp(
    mod.botWinChance +
      assaultBonus +
      frontierBonus +
      (preview.supremacyBotWinBonus || 0) -
      fortPenalty -
      lockPenalty,
    0.05,
    0.97
  );
}

// Respeita o teto de escalada de consumíveis definido no perfil (exceto em emergências anti-extração)
function getCappedConsumableCost({ state, team, itemId, profile, config, emergency = false }) {
  const item = config?.consumables?.find((c) => c.id === itemId);
  if (!item) return null;
  const liveCost = getTeamConsumableCost({ state, team, itemId, config });
  if (liveCost <= 0) return null;
  if (!emergency) {
    const maxMult = profile?.consumableMaxMultiplier ?? 1.9;
    const maxAllowed = Math.round(item.cost * maxMult);
    if (liveCost > maxAllowed) return null;
  }
  return liveCost;
}

function findRecallCandidateInfo({
  state,
  team,
  config,
  allowMinerRecall = false,
  allowTreasureExtra = false,
  onlySurplus = false,
  knowsTreasure = false,
  districtSynergies = null,
  protectedSectorIds = null,
}) {
  const owned = getTeamOwnedSectors({ state, teamId: team.teamId });
  const synergies =
    districtSynergies ||
    getTeamDistrictSynergies({ state, teamId: team.teamId, config });
  const candidates = [];

  for (const s of owned) {
    const stationed = getTeamStationedHunters({ team, sectorId: s.id });
    if (stationed.length === 0) continue;

    if (knowsTreasure && s.id === state.treasureSectorId) {
      if (allowTreasureExtra && stationed.length >= 2) {
        const extra = [...stationed].sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power)[0];
        candidates.push({
          hunterId: extra.id,
          hunter: extra,
          sectorId: s.id,
          abandonsSector: false,
          hasMiner: Boolean(s.hasMiner),
          power: config.ranks[extra.rank].power,
          score: 85,
        });
      }
      continue;
    }

    if (stationed.length >= 2) {
      const unit = [...stationed].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
      candidates.push({
        hunterId: unit.id,
        hunter: unit,
        sectorId: s.id,
        abandonsSector: false,
        hasMiner: Boolean(s.hasMiner),
        power: config.ranks[unit.rank].power,
        score: 100 - s.tier * 10,
      });
    } else if (!onlySurplus && owned.length >= 2 && (!s.hasMiner || allowMinerRecall)) {
      const zInfo = synergies.byZone[s.zone];
      const breaksActiveSynergy = Boolean(zInfo && zInfo.active && zInfo.owned <= zInfo.required);
      const isContractHeld = Boolean(protectedSectorIds && protectedSectorIds.has(s.id));
      if ((breaksActiveSynergy || isContractHeld) && !allowMinerRecall) continue;

      const minerPenalty = s.hasMiner ? 45 : 0;
      const synergyPenalty = breaksActiveSynergy ? 65 : 0;
      const contractPenalty = isContractHeld ? 55 : 0;
      candidates.push({
        hunterId: stationed[0].id,
        hunter: stationed[0],
        sectorId: s.id,
        abandonsSector: true,
        hasMiner: Boolean(s.hasMiner),
        power: config.ranks[stationed[0].rank].power,
        score: 50 - s.tier * 12 - minerPenalty - synergyPenalty - contractPenalty,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] || null;
}

function findRecallCandidate(opts) {
  return findRecallCandidateInfo(opts)?.hunterId || null;
}

function computeSavingsReserve({ state, team, ownsTreasure, config }) {
  if (!ownsTreasure) return 0;
  if (team.treasureLocked) {
    if (team.completedPreps.length >= config.treasure.prepTasks.length) {
      return config.treasure.extractionCost;
    }
    const nextPrep = config.treasure.prepTasks.find((p) => !team.completedPreps.includes(p.id));
    return nextPrep ? nextPrep.cost : 0;
  }
  if (team.treasureFound) return getTeamLockCost({ state, team, config });
  return 0;
}

// Analisa todos os contratos vivos do mural compartilhado para guiar a caça ativa às recompensas
function analyzeBotContracts({ state, botTeamId, config }) {
  const contractSectorBonus = new Set();
  const minorTargetBySectorId = new Map();
  const richMinerBySectorId = new Map();
  const routeHotSectorIds = new Set();
  const protectedContractSectorIds = new Set();
  const retaliationByTargetId = new Map();
  let hasActiveDefenseStand = false;
  let eliteMinerReq = null;

  for (const r of state.requests || []) {
    if (isRequestExpired(r, state.elapsed)) continue;
    if (isRequestReadyForTeam(r, state, botTeamId, config)) continue;

    if (r.kind === 'MINOR_TARGET' && r.sectorId) {
      contractSectorBonus.add(r.sectorId);
      const prev = minorTargetBySectorId.get(r.sectorId);
      if (!prev || r.reward > prev.reward) minorTargetBySectorId.set(r.sectorId, r);
      if (state.sectors[r.sectorId]?.ownerTeamId === botTeamId) {
        protectedContractSectorIds.add(r.sectorId);
      }
    } else if (r.kind === 'RICH_MINER' && r.sectorId) {
      contractSectorBonus.add(r.sectorId);
      const prev = richMinerBySectorId.get(r.sectorId);
      if (!prev || r.reward > prev.reward) richMinerBySectorId.set(r.sectorId, r);
      if (state.sectors[r.sectorId]?.ownerTeamId === botTeamId) {
        protectedContractSectorIds.add(r.sectorId);
      }
    } else if (r.kind === 'ROUTE_CONTROL' && Array.isArray(r.sectorIds) && r.sectorIds.length === 2) {
      const [aId, bId] = r.sectorIds;
      contractSectorBonus.add(aId);
      contractSectorBonus.add(bId);
      const ownsA = state.sectors[aId]?.ownerTeamId === botTeamId;
      const ownsB = state.sectors[bId]?.ownerTeamId === botTeamId;
      if (ownsA && !ownsB) {
        routeHotSectorIds.add(bId);
        protectedContractSectorIds.add(aId);
      } else if (ownsB && !ownsA) {
        routeHotSectorIds.add(aId);
        protectedContractSectorIds.add(bId);
      }
    } else if (
      r.kind === 'RETALIATION' &&
      r.targetTeamId &&
      r.targetTeamId !== botTeamId &&
      !(r.completedByTeamIds || []).includes(botTeamId)
    ) {
      const prev = retaliationByTargetId.get(r.targetTeamId);
      if (!prev || r.reward > prev.reward) retaliationByTargetId.set(r.targetTeamId, r);
    } else if (r.kind === 'DEFENSE_STAND' && !(r.completedByTeamIds || []).includes(botTeamId)) {
      hasActiveDefenseStand = true;
    } else if (r.kind === 'ELITE_MINER') {
      if (!eliteMinerReq || r.reward > eliteMinerReq.reward) eliteMinerReq = r;
    }
  }

  return {
    contractSectorBonus,
    minorTargetBySectorId,
    richMinerBySectorId,
    routeHotSectorIds,
    protectedContractSectorIds,
    retaliationByTargetId,
    retaliationTargetIds: new Set(retaliationByTargetId.keys()),
    hasActiveDefenseStand,
    eliteMinerReq,
  };
}

// Função pura: lê o ServerState e devolve até 3 ações padrão (exatamente como um jogador humano!)
export function decideBotActions({ state, botTeamId, config, world }) {
  const team = getTeam({ state, teamId: botTeamId });
  if (!team || !team.isBot || team.status !== TEAM_STATUS.ACTIVE) return [];

  const profile =
    world.rivals.find((r) => r.id === team.botProfileId) ||
    world.rivals[0];
  const diff = resolveBotDifficultyPreset({ state, config });
  const maxActions = diff.maxActionsPerDecision || 3;
  const maxParallelCaptures = Math.max(1, diff.maxParallelCaptures ?? 1);
  const maxParallelScans = Math.max(1, diff.maxParallelScans ?? 1);
  const maxParallelPreps = Math.max(1, diff.maxParallelPreps ?? 1);
  const effectiveDesiredMiners = (profile.desiredMiners || 2) + (diff.extraDesiredMiners || 0);
  const effectiveMaxSectors = (profile.maxSectors || 5) + (diff.extraMaxSectors || 0);

  const actions = [];
  let tacticalActionsCount = 0;
  let projectedCredits = team.credits;
  const projectedInventory = { ...(team.inventory || {}) };
  const usedHunterIds = new Set();

  const owned = getTeamOwnedSectors({ state, teamId: botTeamId });
  const knowsTreasure = Boolean(team.treasureFound || state.treasureRevealedToAll);
  const treasureSector = knowsTreasure ? state.sectors[state.treasureSectorId] : null;
  const ownsTreasure = Boolean(treasureSector && treasureSector.ownerTeamId === botTeamId);
  const clues = analyzeScansMap(state.sectors, team.scannedSectors);
  const myDistricts = getTeamDistrictSynergies({ state, teamId: botTeamId, config });
  const rivalDistrictsByTeamId = {};
  for (const tid of state.teamOrder) {
    if (tid !== botTeamId) {
      rivalDistrictsByTeamId[tid] = getTeamDistrictSynergies({ state, teamId: tid, config });
    }
  }
  const preferredDistricts = Array.isArray(profile.preferredDistricts) ? profile.preferredDistricts : [];
  const minSiegeWinChance = profile.minSiegeWinChance ?? 0.4;
  const contractPriority = profile.contractPriority ?? 45;
  const frontierPriority = profile.frontierPriority ?? 20;

  const treasureReserve = computeSavingsReserve({ state, team, ownsTreasure, config });
  const initialMinersOwned = owned.filter((s) => s.hasMiner).length;
  const cheapestUnmined = owned
    .filter((s) => !s.hasMiner)
    .sort((a, b) => a.tier - b.tier)[0];
  const firstMinerReserve =
    initialMinersOwned === 0
      ? (cheapestUnmined ? config.sectorTiers[String(cheapestUnmined.tier)].minerCost : config.sectorTiers['2'].minerCost)
      : 0;
  const reserve = Math.max(treasureReserve, firstMinerReserve);

  const remainingSlots = () => maxActions - tacticalActionsCount;
  const availableIdle = () =>
    getTeamIdleHunters({ team }).filter((h) => !usedHunterIds.has(h.id));

  const queue = (type, payload, cost = 0, consumedIds = []) => {
    if (tacticalActionsCount >= maxActions) return false;
    if (projectedCredits < cost) return false;
    projectedCredits -= cost;
    tacticalActionsCount += 1;
    for (const id of consumedIds) usedHunterIds.add(id);
    if (type === ACTION_TYPES.BUY_CONSUMABLE && payload?.itemId) {
      projectedInventory[payload.itemId] = (projectedInventory[payload.itemId] || 0) + 1;
    } else if (type === ACTION_TYPES.USE_BREACH_CHARGE) {
      projectedInventory.breach_charge = Math.max(0, (projectedInventory.breach_charge || 0) - 1);
    } else if (type === ACTION_TYPES.APPLY_SHIELD) {
      projectedInventory.sector_shield = Math.max(0, (projectedInventory.sector_shield || 0) - 1);
    } else if (type === ACTION_TYPES.HEAL_HUNTER) {
      projectedInventory.medkit = Math.max(0, (projectedInventory.medkit || 0) - 1);
    }
    actions.push({ type, payload });
    return true;
  };

  // Dispara cerco usando esquadrão inteligente + combo opcional PROMOTE_HUNTER -> START_SECTOR_SIEGE
  const launchSmartSiege = ({
    sector,
    defPower,
    desiredMult = 1.5,
    requiredWin = minSiegeWinChance,
    budgetCredits = projectedCredits,
    allowPromoCombo = Boolean(diff.preSiegePromotionCombo),
  }) => {
    if (!sector || remainingSlots() <= 0) return false;
    const invCost = config.territory.rivalInvasionCost;
    if (projectedCredits < invCost || budgetCredits < invCost) return false;

    const curIdle = availableIdle();
    if (!curIdle.length) return false;

    if (allowPromoCombo && remainingSlots() >= 2) {
      const promoPlan = findPreSiegePromotionPlan({
        state,
        team,
        sector,
        curIdle,
        defPower,
        desiredMult,
        minWinChance: requiredWin,
        targetWinChance: Math.max(0.72, requiredWin + 0.18),
        availableCredits: Math.min(projectedCredits, budgetCredits),
        config,
      });
      if (promoPlan) {
        if (queue(ACTION_TYPES.PROMOTE_HUNTER, { hunterId: promoPlan.hunterToPromote.id }, promoPlan.promoteCost)) {
          return queue(
            ACTION_TYPES.START_SECTOR_SIEGE,
            { sectorId: sector.id, hunterIds: promoPlan.boostedSquad.map((h) => h.id) },
            invCost,
            promoPlan.boostedSquad.map((h) => h.id)
          );
        }
      }
    }

    const squad = chooseBestSquad(curIdle, defPower, config, { desiredMultiplier: desiredMult });
    if (!squad.length) return false;
    const atkPower = getSquadPower(squad, config);
    const winChance = estimateBotSiegeWinChance({
      state,
      attacker: team,
      sector,
      attackerPower: atkPower,
      defenderPower: defPower,
      config,
    });
    if (winChance < requiredWin) return false;

    return queue(
      ACTION_TYPES.START_SECTOR_SIEGE,
      { sectorId: sector.id, hunterIds: squad.map((h) => h.id) },
      invCost,
      squad.map((h) => h.id)
    );
  };

  // Análise completa dos 6 tipos de contratos/recompensas ativos na Rede Compartilhada
  const contracts = analyzeBotContracts({ state, botTeamId, config });
  const {
    contractSectorBonus,
    minorTargetBySectorId,
    richMinerBySectorId,
    routeHotSectorIds,
    protectedContractSectorIds,
    retaliationByTargetId,
    retaliationTargetIds,
    hasActiveDefenseStand,
    eliteMinerReq,
  } = contracts;
  const hasEliteMinerContract = Boolean(eliteMinerReq);

  const enemyThreatList = state.teamOrder
    .filter((tid) => tid !== botTeamId)
    .map((tid) => {
      const pct = getTeamProgressPercent({ state, teamId: tid, config });
      const enemyOwned = getTeamOwnedSectors({ state, teamId: tid });
      const enemyMinerIncome = enemyOwned.reduce(
        (sum, s) =>
          sum + (s.hasMiner && (s.minerDisabledSeconds || 0) <= 0 ? config.sectorTiers[String(s.tier)].minerIncome : 0),
        0
      );
      return { teamId: tid, pct, enemyMinerIncome, threatScore: pct * 2 + enemyMinerIncome * 3 };
    })
    .sort((a, b) => b.threatScore - a.threatScore);

  const maxEnemyProgress = enemyThreatList.length > 0 ? Math.max(...enemyThreatList.map((e) => e.pct)) : 0;
  const topThreatTeamId = enemyThreatList[0]?.teamId || null;

  // -------------------------------------------------------------------------
  // 0. ENTREGAR CONTRATOS PRONTOS DA REDE COMPARTILHADA (não consome slots táticos, como humanos!)
  // -------------------------------------------------------------------------
  for (const req of state.requests) {
    if (isRequestReadyForTeam(req, state, botTeamId, config)) {
      actions.push({ type: ACTION_TYPES.CLAIM_REQUEST, payload: { requestId: req.id } });
      projectedCredits += req.reward;
    }
  }

  // -------------------------------------------------------------------------
  // 1. REAÇÃO DEFENSIVA A CERCOS ATIVOS + ENFERMARIA
  // -------------------------------------------------------------------------
  const incomingSiegesBySector = new Map();
  for (const sg of state.activeSieges) {
    if (sg.defenderTeamId === botTeamId) {
      incomingSiegesBySector.set(sg.sectorId, (incomingSiegesBySector.get(sg.sectorId) || 0) + 1);
    }
  }

  const incomingSiege = state.activeSieges
    .filter((s) => s.defenderTeamId === botTeamId)
    .sort((a, b) => {
      const aMulti = (incomingSiegesBySector.get(a.sectorId) || 1) > 1 ? 45 : 0;
      const bMulti = (incomingSiegesBySector.get(b.sectorId) || 1) > 1 ? 45 : 0;
      const aPri = (knowsTreasure && a.sectorId === state.treasureSectorId ? 120 : (state.sectors[a.sectorId]?.tier || 1) * 10) + aMulti;
      const bPri = (knowsTreasure && b.sectorId === state.treasureSectorId ? 120 : (state.sectors[b.sectorId]?.tier || 1) * 10) + bMulti;
      return bPri - aPri;
    })[0];

  if (incomingSiege) {
    const sec = state.sectors[incomingSiege.sectorId];
    const zInfo = sec ? myDistricts.byZone[sec.zone] : null;
    const isDistrictKeystone = Boolean(zInfo && zInfo.active && zInfo.owned <= zInfo.required);
    const isMultiSieged = (incomingSiegesBySector.get(incomingSiege.sectorId) || 0) >= 2;
    const important =
      sec &&
      ((knowsTreasure && sec.id === state.treasureSectorId) ||
        isMultiSieged ||
        sec.hasMiner ||
        sec.tier >= 3 ||
        isDistrictKeystone ||
        hasActiveDefenseStand ||
        protectedContractSectorIds.has(sec.id));

    if (important) {
      const stationed = getTeamStationedHunters({ team, sectorId: sec.id });
      const idle = availableIdle();
      if (stationed.length < config.match.maxSectorGarrison && idle.length > 0) {
        const strong = [...idle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
        queue(ACTION_TYPES.REINFORCE_SECTOR, { sectorId: sec.id, hunterId: strong.id }, 0, [strong.id]);
      } else if (stationed.length > 0) {
        const promotableGuard = [...stationed]
          .filter((h) => config.ranks[h.rank]?.nextRank)
          .sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power)[0];
        if (promotableGuard) {
          const nextRank = config.ranks[promotableGuard.rank].nextRank;
          const pCost = config.ranks[nextRank].promoteCost;
          if (projectedCredits >= pCost) {
            queue(ACTION_TYPES.PROMOTE_HUNTER, { hunterId: promotableGuard.id }, pCost);
          }
        }
      }
    }
  }

  // Curar caçador forte ferido (usa Kit Médico existente ou compra + cura para A/S ou Rank B em disputa crítica)
  const topInjured = team.roster
    .filter((h) => h.status === HUNTER_STATUS.INJURED)
    .sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
  const criticalRace = ownsTreasure || knowsTreasure || maxEnemyProgress >= 50;
  if (topInjured) {
    if ((projectedInventory.medkit || 0) > 0) {
      queue(ACTION_TYPES.HEAL_HUNTER, { hunterId: topInjured.id });
    } else if (
      remainingSlots() >= 2 &&
      (topInjured.rank === 'A' || topInjured.rank === 'S' || (criticalRace && topInjured.rank === 'B')) &&
      topInjured.injuryTimer >= 6
    ) {
      const medCost = getCappedConsumableCost({ state, team, itemId: 'medkit', profile, config });
      if (medCost !== null && projectedCredits - reserve >= medCost) {
        if (queue(ACTION_TYPES.BUY_CONSUMABLE, { itemId: 'medkit' }, medCost)) {
          queue(ACTION_TYPES.HEAL_HUNTER, { hunterId: topInjured.id });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. ANTI-EXTRAÇÃO & DISRUPÇÃO PRÉ-EXTRAÇÃO (BRECHA + INVASÃO OU EMP!)
  // -------------------------------------------------------------------------
  const extractingEnemy = state.teamOrder
    .map((tid) => state.teams[tid])
    .find((t) => t.teamId !== botTeamId && t.status === TEAM_STATUS.EXTRACTING);

  const lockedThreatEnemy = !extractingEnemy
    ? state.teamOrder
        .map((tid) => state.teams[tid])
        .filter((t) => t.teamId !== botTeamId && (t.treasureLocked || getTeamProgressPercent({ state, teamId: t.teamId, config }) >= 65))
        .sort((a, b) => getTeamProgressPercent({ state, teamId: b.teamId, config }) - getTeamProgressPercent({ state, teamId: a.teamId, config }))[0]
    : null;

  // Pressão antecipada: se sabemos onde está o Tesouro e um rival já travou o cofre lá, tenta retomar com Brecha + Cerco antes da extração!
  if (lockedThreatEnemy && knowsTreasure && treasureSector?.ownerTeamId === lockedThreatEnemy.teamId) {
    const alreadySiegingLocked = state.activeSieges.some(
      (s) => s.attackerTeamId === botTeamId && s.sectorId === treasureSector.id
    );
    const siegeCd = team.botMemory?.siegeCooldown ?? team.botMemory?.attackCooldown ?? 0;
    const isUrgentLocked = (lockedThreatEnemy.completedPreps?.length || 0) >= 2;
    if (!alreadySiegingLocked && (siegeCd === 0 || isUrgentLocked) && projectedCredits >= config.territory.rivalInvasionCost) {
      const idle = availableIdle();
      const defPower = Math.max(1, getSectorGarrison({ state, sectorId: treasureSector.id, config }).power);
      const reqWin = Math.max(0.34, minSiegeWinChance - (isUrgentLocked ? 0.1 : 0.06));
      const baseSquad = idle.length > 0 ? chooseBestSquad(idle, defPower, config, { desiredMultiplier: 1.75 }) : [];
      const baseWin = baseSquad.length > 0
        ? estimateBotSiegeWinChance({ state, attacker: team, sector: treasureSector, attackerPower: getSquadPower(baseSquad, config), defenderPower: defPower, config })
        : 0;
      const canPromo =
        diff.preSiegePromotionCombo &&
        remainingSlots() >= 2 &&
        Boolean(
          findPreSiegePromotionPlan({
            state,
            team,
            sector: treasureSector,
            curIdle: idle,
            defPower,
            desiredMult: 1.75,
            minWinChance: reqWin,
            targetWinChance: 0.72,
            availableCredits: projectedCredits,
            config,
          })
        );

      if (idle.length > 0 && (baseWin >= reqWin || canPromo)) {
        let readyToSiege = treasureSector.shieldSeconds === 0;
        if (!readyToSiege && (projectedInventory.breach_charge || 0) > 0) {
          readyToSiege = queue(ACTION_TYPES.USE_BREACH_CHARGE, { sectorId: treasureSector.id });
        } else if (!readyToSiege && isUrgentLocked && remainingSlots() >= 3) {
          const bCost = getCappedConsumableCost({ state, team, itemId: 'breach_charge', profile, config, emergency: true });
          if (bCost !== null && projectedCredits >= bCost + config.territory.rivalInvasionCost) {
            if (queue(ACTION_TYPES.BUY_CONSUMABLE, { itemId: 'breach_charge' }, bCost)) {
              readyToSiege = queue(ACTION_TYPES.USE_BREACH_CHARGE, { sectorId: treasureSector.id });
            }
          }
        }
        if (readyToSiege) {
          launchSmartSiege({
            sector: treasureSector,
            defPower,
            desiredMult: 1.75,
            requiredWin: reqWin,
            budgetCredits: projectedCredits,
          });
        }
      }
    }
  }

  if (extractingEnemy && !isTeamEmpImmune({ state, team: extractingEnemy })) {
    const empOffer = state.hackerOffers.find(
      (h) => (h.isEmergencyEmp || h.op.requiresExtracting) && projectedCredits >= h.cost
    );
    const enemyAlreadyHacked = state.activeHacks.some((h) => h.targetTeamId === extractingEnemy.teamId);
    if (empOffer && !enemyAlreadyHacked && (extractingEnemy.isBot || !extractingEnemy.activeModal)) {
      if (queue(ACTION_TYPES.HIRE_HACKER_OFFER, { offerId: empOffer.id, targetTeamId: extractingEnemy.teamId }, empOffer.cost)) {
        return actions;
      }
    }
  }

  const extTreasureSector = extractingEnemy ? state.sectors[state.treasureSectorId] : null;
  let extShieldBrokenThisTurn = false;

  // Se o extrator blindou o Tesouro com Escudo, estoura com Brecha e já encadeia o cerco no mesmo turno!
  if (
    extractingEnemy &&
    extTreasureSector &&
    extTreasureSector.ownerTeamId === extractingEnemy.teamId &&
    extTreasureSector.shieldSeconds > 0
  ) {
    if ((projectedInventory.breach_charge || 0) > 0) {
      if (queue(ACTION_TYPES.USE_BREACH_CHARGE, { sectorId: extTreasureSector.id })) {
        extShieldBrokenThisTurn = true;
      }
    } else if (remainingSlots() >= 2) {
      const breachCost = getCappedConsumableCost({
        state,
        team,
        itemId: 'breach_charge',
        profile,
        config,
        emergency: true,
      });
      if (breachCost !== null && projectedCredits >= breachCost) {
        if (queue(ACTION_TYPES.BUY_CONSUMABLE, { itemId: 'breach_charge' }, breachCost)) {
          if (queue(ACTION_TYPES.USE_BREACH_CHARGE, { sectorId: extTreasureSector.id })) {
            extShieldBrokenThisTurn = true;
          }
        }
      }
    }
  }

  if (
    extractingEnemy &&
    extTreasureSector &&
    extTreasureSector.ownerTeamId === extractingEnemy.teamId &&
    (extTreasureSector.shieldSeconds === 0 || extShieldBrokenThisTurn)
  ) {
    const idle = availableIdle();
    const alreadySieging = state.activeSieges.some(
      (s) => s.attackerTeamId === botTeamId && s.sectorId === extTreasureSector.id
    );
    if (!alreadySieging && projectedCredits >= config.territory.rivalInvasionCost) {
      const garrison = getSectorGarrison({ state, sectorId: extTreasureSector.id, config });
      const defPower = Math.max(1, garrison.power);
      const squad = idle.length > 0 ? chooseBestSquad(idle, defPower, config, { desiredMultiplier: 2 }) : [];
      const atkPower = getSquadPower(squad, config);
      const winChance =
        squad.length > 0
          ? estimateBotSiegeWinChance({
              state,
              attacker: team,
              sector: extTreasureSector,
              attackerPower: atkPower,
              defenderPower: defPower,
              config,
            })
          : 0;

      if (squad.length > 0 && (winChance >= 0.22 || atkPower / defPower >= 0.5)) {
        queue(
          ACTION_TYPES.START_SECTOR_SIEGE,
          { sectorId: extTreasureSector.id, hunterIds: squad.map((h) => h.id) },
          config.territory.rivalInvasionCost,
          squad.map((h) => h.id)
        );
        return actions;
      }

      // Se ainda falta força para impedir a Extração, puxa primeiro guardas extras/setores sem minerador;
      // só abandona um minerador em emergência real (<= 22s) e se o reforço tornar o ataque viável!
      const nonMinerCand = findRecallCandidateInfo({
        state,
        team,
        config,
        allowMinerRecall: false,
        allowTreasureExtra: true,
        knowsTreasure: true,
        districtSynergies: myDistricts,
        protectedSectorIds: protectedContractSectorIds,
      });
      const emergencyCand =
        nonMinerCand ||
        ((extractingEnemy.extractingRemaining || 0) <= 22
          ? findRecallCandidateInfo({
              state,
              team,
              config,
              allowMinerRecall: true,
              allowTreasureExtra: true,
              knowsTreasure: true,
              districtSynergies: myDistricts,
              protectedSectorIds: protectedContractSectorIds,
            })
          : null);

      if (emergencyCand) {
        const hypSquad = [...idle, emergencyCand.hunter];
        const hypPower = getSquadPower(hypSquad, config);
        const hypWin = estimateBotSiegeWinChance({
          state,
          attacker: team,
          sector: extTreasureSector,
          attackerPower: hypPower,
          defenderPower: defPower,
          config,
        });
        if (!emergencyCand.abandonsSector || hypWin >= 0.22 || hypPower / defPower >= 0.5) {
          queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: emergencyCand.hunterId });
        }
      }
    }
    if (extShieldBrokenThisTurn) return actions;
  }

  // -------------------------------------------------------------------------
  // 3. BASE ECONÔMICA + CONTRATOS DE MINERADOR (RICH_MINER & ELITE_MINER)
  // -------------------------------------------------------------------------
  let currentMiners = owned.filter((s) => s.hasMiner).length;
  const hasActiveEliteMiner = owned.some(
    (s) => s.tier >= 3 && s.hasMiner && (s.minerDisabledSeconds || 0) <= 0
  );
  const unminedOwned = owned.filter((s) => !s.hasMiner);

  // Prioridade especial para contratos RICH_MINER ou ELITE_MINER em setor já dominado!
  const contractMinerCandidate = unminedOwned
    .filter(
      (s) =>
        richMinerBySectorId.has(s.id) ||
        (hasEliteMinerContract && !hasActiveEliteMiner && s.tier >= 3)
    )
    .sort((a, b) => {
      const aRew = (richMinerBySectorId.get(a.id)?.reward || 0) + (hasEliteMinerContract && a.tier >= 3 ? eliteMinerReq.reward : 0);
      const bRew = (richMinerBySectorId.get(b.id)?.reward || 0) + (hasEliteMinerContract && b.tier >= 3 ? eliteMinerReq.reward : 0);
      const aNet = aRew - config.sectorTiers[String(a.tier)].minerCost;
      const bNet = bRew - config.sectorTiers[String(b.tier)].minerCost;
      return bNet - aNet;
    })[0];

  const minedThisTurn = new Set();
  if (contractMinerCandidate) {
    const cost = config.sectorTiers[String(contractMinerCandidate.tier)].minerCost;
    const expectedReward =
      (richMinerBySectorId.get(contractMinerCandidate.id)?.reward || 0) +
      (hasEliteMinerContract && !hasActiveEliteMiner && contractMinerCandidate.tier >= 3 ? eliteMinerReq.reward : 0);
    const readyToExtractNow =
      team.treasureLocked &&
      ownsTreasure &&
      team.completedPreps.length >= config.treasure.prepTasks.length &&
      projectedCredits >= config.treasure.extractionCost;
    // Se a recompensa do contrato já paga >= 100% do minerador, vale investir mesmo guardando para o Cofre!
    const isSelfFunding = expectedReward >= cost && !readyToExtractNow;
    const budget = currentMiners < 2 || isSelfFunding ? projectedCredits : projectedCredits - treasureReserve;
    if (budget >= cost) {
      if (queue(ACTION_TYPES.INSTALL_MINER, { sectorId: contractMinerCandidate.id }, cost)) {
        currentMiners += 1;
        minedThisTurn.add(contractMinerCandidate.id);
      }
    }
  }

  // Instala até 2 mineradores por turno quando abaixo da meta econômica, priorizando maior retorno pagável (T2/T3/T4)!
  const maxMinersPerTick = currentMiners < effectiveDesiredMiners ? 2 : 1;
  let minersQueuedRegular = minedThisTurn.size;
  while (
    minersQueuedRegular < maxMinersPerTick &&
    currentMiners < effectiveDesiredMiners &&
    remainingSlots() > 0
  ) {
    const budget = currentMiners < 2 ? projectedCredits : projectedCredits - treasureReserve;
    const remainingUnmined = unminedOwned.filter(
      (s) => !minedThisTurn.has(s.id) && (currentMiners < 2 || s.tier >= 2)
    );
    if (remainingUnmined.length === 0) break;
    const sortedUnmined = [...remainingUnmined].sort((a, b) => {
      const aCost = config.sectorTiers[String(a.tier)].minerCost;
      const bCost = config.sectorTiers[String(b.tier)].minerCost;
      const aAff = budget >= aCost ? 1 : 0;
      const bAff = budget >= bCost ? 1 : 0;
      if (currentMiners === 0) {
        // No 1º minerador, prefere o maior Tier que já cabe no caixa (ex: T2 $160 em vez de T1 $90!)
        if (aAff !== bAff) return bAff - aAff;
        return b.tier - a.tier;
      }
      const aCit = a.zone === 'NORTE_CITADELA' && preferredDistricts.includes('NORTE_CITADELA') ? 1 : 0;
      const bCit = b.zone === 'NORTE_CITADELA' && preferredDistricts.includes('NORTE_CITADELA') ? 1 : 0;
      return (b.tier + bCit * 0.5) - (a.tier + aCit * 0.5);
    });
    const target = sortedUnmined[0];
    const cost = config.sectorTiers[String(target.tier)].minerCost;
    if (budget < cost) break;
    if (!queue(ACTION_TYPES.INSTALL_MINER, { sectorId: target.id }, cost)) break;
    currentMiners += 1;
    minersQueuedRegular += 1;
    minedThisTurn.add(target.id);
  }

  // -------------------------------------------------------------------------
  // 3B. FECHAR CONTRATOS MINOR_TARGET EM SETORES JÁ DOMINADOS (REFORÇO / PROMOÇÃO)
  // -------------------------------------------------------------------------
  const ownedMinorTargets = [...minorTargetBySectorId.values()]
    .filter((req) => state.sectors[req.sectorId]?.ownerTeamId === botTeamId)
    .sort((a, b) => b.reward - a.reward);

  for (const req of ownedMinorTargets) {
    if (remainingSlots() <= 0) break;
    const garrison = getSectorGarrison({ state, sectorId: req.sectorId, config });
    const missingPower = req.minPower - garrison.power;
    if (missingPower <= 0) continue;

    // 1) Reforço gratuito com caçador livre na Base que complete (ou ajude a completar) o poder pedido
    if (garrison.count < config.match.maxSectorGarrison) {
      const idle = availableIdle();
      if (idle.length > 0) {
        const sortedAsc = [...idle].sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power);
        const exactFit = sortedAsc.find((h) => config.ranks[h.rank].power >= missingPower);
        const chosen = exactFit || sortedAsc[sortedAsc.length - 1];
        if (queue(ACTION_TYPES.REINFORCE_SECTOR, { sectorId: req.sectorId, hunterId: chosen.id }, 0, [chosen.id])) {
          break;
        }
      }
    }

    // 2) Se a guarnição já está cheia (ou sem livres), promove 1 guarda se a promoção entregar a recompensa agora
    const stationed = getTeamStationedHunters({ team, sectorId: req.sectorId });
    const promotable = stationed
      .map((h) => {
        const nextRank = config.ranks[h.rank]?.nextRank;
        if (!nextRank) return null;
        const gain = config.ranks[nextRank].power - config.ranks[h.rank].power;
        const cost = config.ranks[nextRank].promoteCost;
        return { h, gain, cost };
      })
      .filter((item) => item && item.gain >= missingPower)
      .sort((a, b) => a.cost - b.cost)[0];

    if (promotable) {
      const budget = req.reward >= promotable.cost ? projectedCredits : projectedCredits - treasureReserve;
      if (budget >= promotable.cost && req.reward >= promotable.cost * 0.8) {
        if (queue(ACTION_TYPES.PROMOTE_HUNTER, { hunterId: promotable.h.id }, promotable.cost)) {
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. PROGRESSÃO NO TESOURO MAIOR COMPARTILHADO (COM RETOMADA INTELIGENTE)
  // -------------------------------------------------------------------------
  const myTasks = state.activeTasks.filter((t) => t.teamId === botTeamId);
  const runningPrepIds = new Set(myTasks.filter((t) => t.type === TASK_TYPE.PREP).map((t) => t.prepId));
  const runningScanSectorIds = new Set(myTasks.filter((t) => t.type === TASK_TYPE.SCAN).map((t) => t.sectorId));
  const runningCaptureSectorIds = new Set(myTasks.filter((t) => t.type === TASK_TYPE.CAPTURE).map((t) => t.sectorId));
  const myBusyOnPrep = runningPrepIds.size > 0;

  const attemptRetakeTreasure = () => {
    if (!treasureSector) return;
    const alreadySiegingTreasure = state.activeSieges.some(
      (s) => s.attackerTeamId === botTeamId && s.sectorId === treasureSector.id
    );
    if (alreadySiegingTreasure) return;

    const idle = availableIdle();
    const hasBusyReturning = team.roster.some((h) => h.status === HUNTER_STATUS.BUSY);

    // 1) Se o setor do Tesouro ficou neutro, captura sem destruir mineradores!
    if (!treasureSector.ownerTeamId) {
      const capRunning = myTasks.some((t) => t.type === TASK_TYPE.CAPTURE && t.sectorId === treasureSector.id);
      if (capRunning || projectedCredits < config.territory.neutralCaptureCost) return;
      if (idle.length > 0) {
        const best = [...idle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
        queue(
          ACTION_TYPES.CAPTURE_NEUTRAL,
          { sectorId: treasureSector.id, hunterId: best.id },
          config.territory.neutralCaptureCost,
          [best.id]
        );
      } else if (!hasBusyReturning) {
        const safeCand = findRecallCandidateInfo({
          state,
          team,
          config,
          allowMinerRecall: false,
          allowTreasureExtra: true,
          knowsTreasure,
          districtSynergies: myDistricts,
          protectedSectorIds: protectedContractSectorIds,
        });
        if (safeCand) queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: safeCand.hunterId });
      }
      return;
    }

    // 2) Checa cooldown de cerco, créditos e escudo ANTES de considerar qualquer recuo!
    const treasureSiegeCd = team.botMemory?.siegeCooldown ?? team.botMemory?.attackCooldown ?? 0;
    if (!team.treasureLocked && treasureSiegeCd > 0) return;
    if (projectedCredits < config.territory.rivalInvasionCost) return;

    const garrison = getSectorGarrison({ state, sectorId: treasureSector.id, config });
    const defPower = Math.max(1, garrison.power);
    const requiredWin = Math.max(0.32, minSiegeWinChance - 0.08);
    const canBeatNow = (squadList) => {
      if (!squadList.length) return false;
      const p = getSquadPower(squadList, config);
      const wc = estimateBotSiegeWinChance({
        state,
        attacker: team,
        sector: treasureSector,
        attackerPower: p,
        defenderPower: defPower,
        config,
      });
      return wc >= requiredWin || p / defPower >= profile.minAttackRatio;
    };

    // Só gasta Carga de Brecha se tiver esquadrão livre (ou combo de promoção) capaz de invadir na sequência!
    const currentSquad = idle.length > 0 ? chooseBestSquad(idle, defPower, config, { desiredMultiplier: 1.75 }) : [];
    const promoBackup =
      diff.preSiegePromotionCombo && remainingSlots() >= 2
        ? findPreSiegePromotionPlan({
            state,
            team,
            sector: treasureSector,
            curIdle: idle,
            defPower,
            desiredMult: 1.75,
            minWinChance: requiredWin,
            targetWinChance: 0.72,
            availableCredits: projectedCredits,
            config,
          })
        : null;
    const currentSquadReady = canBeatNow(currentSquad) || Boolean(promoBackup);

    if (treasureSector.shieldSeconds > 0) {
      if (!currentSquadReady) return;
      let shieldBroken = false;
      if ((projectedInventory.breach_charge || 0) > 0) {
        shieldBroken = queue(ACTION_TYPES.USE_BREACH_CHARGE, { sectorId: treasureSector.id });
      } else if (remainingSlots() >= 2) {
        const breachCost = getCappedConsumableCost({ state, team, itemId: 'breach_charge', profile, config });
        if (breachCost !== null && projectedCredits >= breachCost + config.territory.rivalInvasionCost) {
          if (queue(ACTION_TYPES.BUY_CONSUMABLE, { itemId: 'breach_charge' }, breachCost)) {
            shieldBroken = queue(ACTION_TYPES.USE_BREACH_CHARGE, { sectorId: treasureSector.id });
          }
        }
      }
      if (!shieldBroken) return;
    }

    if (currentSquadReady) {
      if (
        launchSmartSiege({
          sector: treasureSector,
          defPower,
          desiredMult: 1.75,
          requiredWin,
          budgetCredits: projectedCredits,
        })
      ) {
        return;
      }
    }

    // 3) Sem esquadrão forte o suficiente ainda: NUNCA abandona mineradores nem desmonta o mapa!
    // Puxa no máximo um guarda excedente (setor com 2+) ou setor sem minerador se isso fechar o ataque viável.
    if (!hasBusyReturning && idle.length < 3) {
      const safeCand = findRecallCandidateInfo({
        state,
        team,
        config,
        allowMinerRecall: false,
        allowTreasureExtra: true,
        onlySurplus: idle.length >= 2,
        knowsTreasure,
        districtSynergies: myDistricts,
        protectedSectorIds: protectedContractSectorIds,
      });
      if (safeCand && (!safeCand.abandonsSector || canBeatNow([...idle, safeCand.hunter]))) {
        queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: safeCand.hunterId });
      }
    }
  };

  // Disciplina humana de Fortaleza do Cofre: antes de extrair ou expandir, garante guarnição sólida no Tesouro!
  if (diff.vaultFortressDiscipline && ownsTreasure && (team.treasureFound || team.treasureLocked)) {
    const tGuard = getTeamStationedHunters({ team, sectorId: state.treasureSectorId });
    const needsPrepUnit =
      team.treasureLocked &&
      team.completedPreps.length < config.treasure.prepTasks.length &&
      runningPrepIds.size === 0;
    const minFreeToKeep = needsPrepUnit ? 1 : 0;

    // 1) Reforça o Cofre com os caçadores mais fortes disponíveis (até maxSectorGarrison = 3),
    // mantendo 1 caçador livre para disparar o próximo preparo se ainda não houver preparo em curso!
    let guardCount = tGuard.length;
    while (guardCount < config.match.maxSectorGarrison && remainingSlots() > 1) {
      const idleForVault = availableIdle();
      if (idleForVault.length <= minFreeToKeep) break;
      const strongest = [...idleForVault].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
      if (!queue(ACTION_TYPES.REINFORCE_SECTOR, { sectorId: state.treasureSectorId, hunterId: strongest.id }, 0, [strongest.id])) {
        break;
      }
      guardCount += 1;
    }

    // 2) Se o Cofre tem apenas 1 guarda e sem livres na Base (e preparo já em andamento ou concluído), recolhe 1 não-essencial
    if (guardCount < 2 && availableIdle().length === 0 && !needsPrepUnit && remainingSlots() > 0 && team.treasureLocked) {
      const recallForVault = findRecallCandidateInfo({
        state,
        team,
        config,
        allowMinerRecall: false,
        allowTreasureExtra: false,
        knowsTreasure: true,
        districtSynergies: myDistricts,
        protectedSectorIds: protectedContractSectorIds,
      });
      if (recallForVault) {
        queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: recallForVault.hunterId });
      }
    }
  }

  if (team.treasureLocked) {
    if (ownsTreasure) {
      // Escudo proativo no Tesouro durante preparos se um rival tiver caixa para invadir!
      const canProactiveShield =
        diff.proactiveTreasureShield &&
        (projectedInventory.sector_shield || 0) > 0 &&
        treasureSector.shieldSeconds === 0 &&
        (treasureSector.shieldCooldownSeconds || 0) === 0 &&
        !state.activeSieges.some((s) => s.sectorId === treasureSector.id);

      if (
        canProactiveShield &&
        (myBusyOnPrep || team.completedPreps.length >= 2) &&
        team.completedPreps.length < config.treasure.prepTasks.length
      ) {
        const rivalThreatensVault = state.teamOrder.some((tid) => {
          if (tid === botTeamId) return false;
          const enemy = state.teams[tid];
          return enemy && enemy.credits >= config.territory.rivalInvasionCost;
        });
        if (rivalThreatensVault) {
          queue(ACTION_TYPES.APPLY_SHIELD, { sectorId: treasureSector.id });
        }
      }

      if (team.completedPreps.length >= config.treasure.prepTasks.length) {
        // Disciplina de jogador experiente: não joga $650 fora numa Extração com Firewall 0 se nenhum rival está prestes a vencer!
        const fwNow = getTeamFirewallLevel({ team });
        const rivalUrgent = maxEnemyProgress >= 85;
        const empThreshold = Math.max(480, Math.round((config.hackers?.emergencyEmpCost ?? 760) * 0.8));
        const rivalHasEmpCash = state.teamOrder.some(
          (tid) => tid !== botTeamId && (state.teams[tid]?.credits || 0) >= empThreshold
        );
        const myRawMinerInc = owned.reduce(
          (sum, s) =>
            sum + (s.hasMiner && (s.minerDisabledSeconds || 0) <= 0 ? config.sectorTiers[String(s.tier)].minerIncome : 0),
          0
        );
        const needsVaultDefenseFirst =
          diff.vaultFortressDiscipline &&
          !rivalUrgent &&
          (fwNow === 0 ||
            !team.upgrades.includes('fortification') ||
            (fwNow === 1 && rivalHasEmpCash && myRawMinerInc >= 14));

        if (!needsVaultDefenseFirst && projectedCredits >= config.treasure.extractionCost) {
          // Fecha a extração como um player: reforça o Cofre + blinda com Escudo (se houver ou couber no caixa) + inicia Extração!
          const curVaultGuards = getTeamStationedHunters({ team, sectorId: state.treasureSectorId });
          const idleBeforeExt = availableIdle();
          if (
            curVaultGuards.length < config.match.maxSectorGarrison &&
            idleBeforeExt.length > 0 &&
            remainingSlots() >= 2
          ) {
            const bestGuard = [...idleBeforeExt].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
            queue(ACTION_TYPES.REINFORCE_SECTOR, { sectorId: state.treasureSectorId, hunterId: bestGuard.id }, 0, [bestGuard.id]);
          }

          const vaultCanTakeShield =
            treasureSector.shieldSeconds === 0 &&
            (treasureSector.shieldCooldownSeconds || 0) === 0 &&
            !state.activeSieges.some((s) => s.sectorId === treasureSector.id);

          if (vaultCanTakeShield && remainingSlots() >= 2) {
            if ((projectedInventory.sector_shield || 0) > 0) {
              queue(ACTION_TYPES.APPLY_SHIELD, { sectorId: treasureSector.id });
            } else if (remainingSlots() >= 3) {
              const shieldCost = getCappedConsumableCost({ state, team, itemId: 'sector_shield', profile, config, emergency: true });
              if (shieldCost !== null && projectedCredits >= config.treasure.extractionCost + shieldCost) {
                if (queue(ACTION_TYPES.BUY_CONSUMABLE, { itemId: 'sector_shield' }, shieldCost)) {
                  queue(ACTION_TYPES.APPLY_SHIELD, { sectorId: treasureSector.id });
                }
              }
            }
          }

          queue(ACTION_TYPES.START_EXTRACTION, {}, config.treasure.extractionCost);
          return actions;
        }
      } else {
        // Execução humana: em Difícil (até 2) e Veterano (até 3), dispara preparos do Cofre em paralelo!
        let activePrepCount = runningPrepIds.size;
        while (activePrepCount < maxParallelPreps && remainingSlots() > 0) {
          const nextPrep = config.treasure.prepTasks.find(
            (p) => !team.completedPreps.includes(p.id) && !runningPrepIds.has(p.id)
          );
          if (!nextPrep || projectedCredits < nextPrep.cost) break;

          const idle = availableIdle();
          if (idle.length > 0) {
            const best = [...idle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
            if (!queue(ACTION_TYPES.START_PREP, { prepId: nextPrep.id, hunterId: best.id }, nextPrep.cost, [best.id])) {
              break;
            }
            runningPrepIds.add(nextPrep.id);
            activePrepCount += 1;
          } else {
            if (activePrepCount === 0) {
              const hasUnitReturning = team.roster.some(
                (h) => h.status === HUNTER_STATUS.BUSY || h.status === HUNTER_STATUS.INJURED
              );
              const recallId = findRecallCandidate({
                state,
                team,
                config,
                allowMinerRecall: !hasUnitReturning && owned.length >= 2,
                allowTreasureExtra: true,
                knowsTreasure,
                districtSynergies: myDistricts,
              });
              if (recallId) queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: recallId });
            }
            break;
          }
        }
      }
    } else if (treasureSector) {
      attemptRetakeTreasure();
    }
  } else if (team.treasureFound && treasureSector) {
    if (ownsTreasure) {
      const lockCost = getTeamLockCost({ state, team, config });
      if (projectedCredits >= lockCost) {
        queue(ACTION_TYPES.LOCK_TREASURE, {}, lockCost);
      }
    } else {
      attemptRetakeTreasure();
    }
  } else {
    // Caça ativa de suspeitos (1 único suspeito = certeza matemática; 2 suspeitos = rush agressivo!)
    const targetSuspectSectors =
      diff.rushSingleSuspect && !team.treasureFound && clues.suspectIds.size >= 1 && clues.suspectIds.size <= 2
        ? [...clues.suspectIds]
            .map((id) => state.sectors[id])
            .filter((s) => s && s.ownerTeamId !== botTeamId)
            .sort((a, b) => Number(!a.ownerTeamId ? 1 : 0) < Number(!b.ownerTeamId ? 1 : 0) ? 1 : b.neighbors.length - a.neighbors.length)
        : [];
    const certainSuspectSector = targetSuspectSectors[0] || null;
    const isMathematicalCertainty = clues.suspectIds.size === 1;

    if (certainSuspectSector && certainSuspectSector.ownerTeamId !== botTeamId) {
      const idle = availableIdle();
      if (!certainSuspectSector.ownerTeamId) {
        const capRunning = myTasks.some(
          (t) => t.type === TASK_TYPE.CAPTURE && t.sectorId === certainSuspectSector.id
        );
        if (!capRunning && projectedCredits >= config.territory.neutralCaptureCost) {
          if (idle.length > 0) {
            const fastest = [...idle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
            const rivalRem = diff.readNeutralRaces
              ? getRivalCaptureRemaining({ state, sectorId: certainSuspectSector.id, botTeamId })
              : null;
            const myDur = estimateNeutralCaptureDuration({
              state,
              team,
              sectorId: certainSuspectSector.id,
              hunter: fastest,
              districtSynergies: myDistricts,
              config,
            });
            // Se o rival já vai terminar antes do nosso caçador mais rápido, evita desperdiçar $30 na corrida perdida!
            if (rivalRem === null || myDur < rivalRem) {
              queue(
                ACTION_TYPES.CAPTURE_NEUTRAL,
                { sectorId: certainSuspectSector.id, hunterId: fastest.id },
                config.territory.neutralCaptureCost,
                [fastest.id]
              );
            }
          } else {
            const recallId = findRecallCandidate({
              state,
              team,
              config,
              allowMinerRecall: false,
              allowTreasureExtra: true,
              knowsTreasure: false,
              districtSynergies: myDistricts,
              protectedSectorIds: protectedContractSectorIds,
            });
            if (recallId) queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: recallId });
          }
        }
      } else if (
        certainSuspectSector.shieldSeconds === 0 &&
        projectedCredits >= config.territory.rivalInvasionCost &&
        !state.activeSieges.some(
          (s) => s.attackerTeamId === botTeamId && s.sectorId === certainSuspectSector.id
        )
      ) {
        if (idle.length > 0) {
          const garrison = getSectorGarrison({ state, sectorId: certainSuspectSector.id, config });
          launchSmartSiege({
            sector: certainSuspectSector,
            defPower: Math.max(1, garrison.power),
            desiredMult: isMathematicalCertainty ? 1.75 : 1.5,
            requiredWin: Math.max(0.32, minSiegeWinChance - (isMathematicalCertainty ? 0.1 : 0.04)),
            budgetCredits: projectedCredits,
          });
        }
      }
    }

    // Execução humana: varreduras de pista em paralelo com Bissecção de Suspeitos + Ganho de Informação
    let activeScanCount = runningScanSectorIds.size;
    while (
      activeScanCount < maxParallelScans &&
      remainingSlots() > 0 &&
      projectedCredits >= config.territory.scanCost
    ) {
      const hasSuspects = clues.suspectIds.size >= 2;
      const scannable = owned
        .filter((s) => {
          if (team.scannedSectors[s.id] || runningScanSectorIds.has(s.id)) return false;
          if (!clues.ruledOutIds.has(s.id)) return true;
          // Mesmo um setor já descartado pode bissectar suspeitos vizinhos por $50!
          return hasSuspects && computeSuspectBisectionScore({ sector: s, clues }) > 0;
        })
        .sort((a, b) => {
          const aBisect = hasSuspects ? computeSuspectBisectionScore({ sector: a, clues }) : 0;
          const bBisect = hasSuspects ? computeSuspectBisectionScore({ sector: b, clues }) : 0;
          if (aBisect !== bBisect) return bBisect - aBisect;

          const aSus = clues.suspectIds.has(a.id) ? 100 : 0;
          const bSus = clues.suspectIds.has(b.id) ? 100 : 0;
          if (diff.useInfoGainScan) {
            const aGain = computeScanInfoGain({ sector: a, state, team, clues });
            const bGain = computeScanInfoGain({ sector: b, state, team, clues });
            return (bSus + bGain * 4) - (aSus + aGain * 4);
          }
          return (bSus + b.neighbors.length) - (aSus + a.neighbors.length);
        });

      if (scannable.length === 0) break;
      const targetScan = scannable[0];
      const isSuspectScan =
        clues.suspectIds.has(targetScan.id) ||
        (hasSuspects && computeSuspectBisectionScore({ sector: targetScan, clues }) > 0);
      const canAffordScanNow =
        activeScanCount === 0
          ? isSuspectScan || currentMiners >= 1 || projectedCredits >= firstMinerReserve + config.territory.scanCost
          : isSuspectScan || projectedCredits - config.territory.scanCost >= Math.max(reserve, 60);

      if (!canAffordScanNow) break;
      if (!queue(ACTION_TYPES.SCAN_SECTOR, { sectorId: targetScan.id }, config.territory.scanCost)) break;
      runningScanSectorIds.add(targetScan.id);
      activeScanCount += 1;
    }
  }

  // -------------------------------------------------------------------------
  // 5. ARSENAL (LISTA DE PRIORIDADES POR PERFIL + TETO DE ESCALADA DE CONSUMÍVEIS)
  // -------------------------------------------------------------------------
  const spendable = projectedCredits - reserve;
  const fwLevel = getTeamFirewallLevel({ team });

  // Disparo disciplinado de Carga de Brecha: reserva a última carga se algum rival estiver perto de extrair!
  const breachStock = projectedInventory.breach_charge || 0;
  const holdBreachForEndgame = breachStock <= 1 && maxEnemyProgress >= 70;
  if (breachStock > 0 && !holdBreachForEndgame) {
    const breachCandidates = Object.values(state.sectors)
      .filter((s) => {
        if (!s.ownerTeamId || s.ownerTeamId === botTeamId) return false;
        const isShieldedTreasure = knowsTreasure && s.id === state.treasureSectorId && s.shieldSeconds > 0;
        const isRetaliationTarget = retaliationTargetIds.has(s.ownerTeamId);
        const isRetaliationShield = isRetaliationTarget && s.shieldSeconds > 0;
        const activeMiner = s.hasMiner && (s.minerDisabledSeconds || 0) <= 0;
        const isRetaliationMiner = isRetaliationTarget && activeMiner;
        const isLeaderEliteMiner =
          diff.pressureLeaderEconomy &&
          activeMiner &&
          s.ownerTeamId === topThreatTeamId &&
          s.tier >= 3;
        const isEliteMinerSabotage =
          activeMiner &&
          (s.tier >= 4 || (s.tier >= 3 && breachStock >= 2));
        return (
          isShieldedTreasure ||
          isRetaliationShield ||
          isRetaliationMiner ||
          isLeaderEliteMiner ||
          isEliteMinerSabotage
        );
      })
      .sort((a, b) => {
        const scoreBreach = (s) => {
          let sc = s.tier * 10;
          if (knowsTreasure && s.id === state.treasureSectorId && s.shieldSeconds > 0) sc += 200;
          if (retaliationTargetIds.has(s.ownerTeamId)) sc += 60;
          if (s.shieldSeconds > 0) sc += 45;
          return sc;
        };
        return scoreBreach(b) - scoreBreach(a);
      });

    if (breachCandidates.length > 0) {
      queue(ACTION_TYPES.USE_BREACH_CHARGE, { sectorId: breachCandidates[0].id });
    }
  }

  // Lista ordenada de compras do Arsenal (com prioridade defensiva quando segurando o Cofre!)
  const baseUpgradeOrder =
    Array.isArray(profile.upgradeOrder) && profile.upgradeOrder.length > 0
      ? profile.upgradeOrder
      : DEFAULT_UPGRADE_ORDER;
  const upgradeOrder =
    diff.vaultFortressDiscipline && ownsTreasure && team.treasureLocked
      ? ['fortification', 'firewall_1', 'firewall_2', ...baseUpgradeOrder.filter((u) => u !== 'fortification' && u !== 'firewall_1' && u !== 'firewall_2')]
      : baseUpgradeOrder;

  const purchasePlan = [];

  // Quando segura o Cofre travado, garante Escudo de Setor + Purge ANTES de upgrades menores!
  if (diff.vaultFortressDiscipline && ownsTreasure && (projectedInventory.sector_shield || 0) === 0) {
    const shieldCost = getCappedConsumableCost({ state, team, itemId: 'sector_shield', profile, config });
    if (shieldCost !== null) {
      purchasePlan.push({
        type: ACTION_TYPES.BUY_CONSUMABLE,
        payload: { itemId: 'sector_shield' },
        cost: shieldCost,
        minSpendable: shieldCost + 25,
      });
    }
  }
  if (diff.vaultFortressDiscipline && ownsTreasure && team.treasureLocked && (projectedInventory.auto_purge || 0) === 0) {
    const purgeCost = getCappedConsumableCost({ state, team, itemId: 'auto_purge', profile, config });
    if (purgeCost !== null) {
      purchasePlan.push({
        type: ACTION_TYPES.BUY_CONSUMABLE,
        payload: { itemId: 'auto_purge' },
        cost: purgeCost,
        minSpendable: purgeCost + 35,
      });
    }
  }

  for (const upId of upgradeOrder) {
    if (team.upgrades.includes(upId)) continue;
    const up = config.upgrades.find((u) => u.id === upId);
    if (!up) continue;
    if (up.requires && !team.upgrades.includes(up.requires)) continue;

    let wanted = false;
    let buffer = 40;
    if (upId === 'rapid_ops') {
      wanted = currentMiners >= 1;
      buffer = 40;
    } else if (upId === 'firewall_1') {
      wanted = currentMiners >= 1;
      buffer = 50;
    } else if (upId === 'collect_logistics') {
      if (diff.smartPaybackEconomy) {
        const rawMinerIncome = owned.reduce(
          (sum, s) =>
            sum + (s.hasMiner && (s.minerDisabledSeconds || 0) <= 0 ? config.sectorTiers[String(s.tier)].minerIncome : 0),
          0
        );
        // Só investe $340 em Logística quando +35% gera >= +$4/s (payback rápido!)
        wanted = rawMinerIncome >= 12;
      } else {
        wanted = currentMiners >= 2;
      }
      buffer = 55;
    } else if (upId === 'fortification') {
      wanted = ownsTreasure || owned.length >= 3;
      buffer = 50;
    } else if (upId === 'assault_doctrine') {
      wanted = currentMiners >= 1 && (profile.aggressionChance >= 45 || (knowsTreasure && !ownsTreasure));
      buffer = 55;
    } else if (upId === 'infirmary') {
      wanted = currentMiners >= 2 && (team.roster.some((h) => h.status === HUNTER_STATUS.INJURED) || spendable >= 300);
      buffer = 40;
    } else if (upId === 'firewall_2') {
      wanted = fwLevel === 1 && (team.treasureLocked || maxEnemyProgress >= 50 || spendable >= 560);
      buffer = 40;
    }

    if (wanted) {
      purchasePlan.push({
        type: ACTION_TYPES.BUY_UPGRADE,
        payload: { upgradeId: up.id },
        cost: up.cost,
        minSpendable: up.cost + buffer,
      });
    }
  }

  // Consumíveis táticos entram na fila com teto de escalada por perfil
  if (!diff.vaultFortressDiscipline && ownsTreasure && (projectedInventory.sector_shield || 0) === 0) {
    const shieldCost = getCappedConsumableCost({ state, team, itemId: 'sector_shield', profile, config });
    if (shieldCost !== null) {
      purchasePlan.push({
        type: ACTION_TYPES.BUY_CONSUMABLE,
        payload: { itemId: 'sector_shield' },
        cost: shieldCost,
        minSpendable: shieldCost + 40,
      });
    }
  }

  if (!diff.vaultFortressDiscipline && team.treasureLocked && (projectedInventory.auto_purge || 0) === 0) {
    const purgeCost = getCappedConsumableCost({ state, team, itemId: 'auto_purge', profile, config });
    if (purgeCost !== null) {
      purchasePlan.push({
        type: ACTION_TYPES.BUY_CONSUMABLE,
        payload: { itemId: 'auto_purge' },
        cost: purgeCost,
        minSpendable: purgeCost + 55,
      });
    }
  }

  if ((projectedInventory.breach_charge || 0) === 0 && currentMiners >= 2) {
    const hasHighValueBreachTarget = Object.values(state.sectors).some(
      (s) =>
        s.ownerTeamId &&
        s.ownerTeamId !== botTeamId &&
        (s.shieldSeconds > 0 || (s.hasMiner && (s.minerDisabledSeconds || 0) <= 0 && s.tier >= 4))
    );
    if (hasHighValueBreachTarget) {
      const breachCost = getCappedConsumableCost({ state, team, itemId: 'breach_charge', profile, config });
      if (breachCost !== null) {
        purchasePlan.push({
          type: ACTION_TYPES.BUY_CONSUMABLE,
          payload: { itemId: 'breach_charge' },
          cost: breachCost,
          minSpendable: breachCost + 70,
        });
      }
    }
  }

  // Quando segurando o Cofre com 3/3 preparos (e nenhum rival em emergência), libera o caixa de Extração para fechar Firewall/Fortificação/Escudo!
  const vaultDefenseBypass =
    diff.vaultFortressDiscipline &&
    ownsTreasure &&
    team.treasureLocked &&
    team.completedPreps.length >= config.treasure.prepTasks.length &&
    maxEnemyProgress < 85;
  const VAULT_DEFENSE_UPGRADES = new Set(['firewall_1', 'fortification', 'firewall_2']);
  const VAULT_DEFENSE_ITEMS = new Set(['sector_shield', 'auto_purge']);

  const chosenPurchase = purchasePlan.find((item) => {
    const isVaultDef =
      (item.type === ACTION_TYPES.BUY_UPGRADE && VAULT_DEFENSE_UPGRADES.has(item.payload?.upgradeId)) ||
      (item.type === ACTION_TYPES.BUY_CONSUMABLE && VAULT_DEFENSE_ITEMS.has(item.payload?.itemId));
    const effectiveSpendable = vaultDefenseBypass && isVaultDef ? projectedCredits : spendable;
    return effectiveSpendable >= (vaultDefenseBypass && isVaultDef ? item.cost : item.minSpendable);
  });
  if (chosenPurchase) {
    queue(chosenPurchase.type, chosenPurchase.payload, chosenPurchase.cost);
  }

  // -------------------------------------------------------------------------
  // 6. PROMOÇÃO POR EFICIÊNCIA, RECRUTAMENTO & RECICLAGEM DE ELENCO
  // -------------------------------------------------------------------------
  const promotedIdsThisTurn = new Set();
  const runPromotionStep = () => {
    if ((team.botMemory?.promoteCooldown ?? 1) !== 0) return false;
    const maxPromos = (diff.promoteCooldownSeconds ?? 24) === 0 ? 2 : 1;
    let didAny = false;

    for (let p = 0; p < maxPromos && remainingSlots() > 0; p += 1) {
      const promotable = team.roster
        .filter(
          (h) =>
            !promotedIdsThisTurn.has(h.id) &&
            (h.status === HUNTER_STATUS.IDLE || h.status === HUNTER_STATUS.STATIONED) &&
            config.ranks[h.rank].nextRank
        )
        .sort((a, b) => {
          const aPrio = knowsTreasure && a.sectorId === state.treasureSectorId ? 100 : a.status === HUNTER_STATUS.IDLE ? 50 : 10;
          const bPrio = knowsTreasure && b.sectorId === state.treasureSectorId ? 100 : b.status === HUNTER_STATUS.IDLE ? 50 : 10;
          return (bPrio - aPrio) || (config.ranks[a.rank].power - config.ranks[b.rank].power);
        })[0];

      if (!promotable) break;
      const nextRank = config.ranks[promotable.rank].nextRank;
      const pCost = config.ranks[nextRank].promoteCost;
      const buffer = diff.smartPaybackEconomy ? 35 : 60;
      if (projectedCredits - reserve < pCost + buffer) break;
      if (!queue(ACTION_TYPES.PROMOTE_HUNTER, { hunterId: promotable.id }, pCost)) break;
      promotedIdsThisTurn.add(promotable.id);
      didAny = true;
    }
    return didAny;
  };

  // Em Difícil/Veterano, se já há corpo de elenco (>= 4), prioriza Promoção ($150/poder sem taxa de expansão) antes de contratações caras!
  let promotedThisTurn = false;
  if (diff.smartPaybackEconomy && team.roster.length >= 4) {
    promotedThisTurn = runPromotionStep();
  }

  const idleNow = availableIdle();
  const maxIdleCap = config.match.maxIdleHunters;
  // Evita contratar 8-10 caçadores inflados por taxa de expansão: só ignora reserva de emergência com elenco curto (< 5)!
  const needsUnit =
    idleNow.length === 0 &&
    currentMiners >= 1 &&
    team.roster.length < 5 &&
    (team.treasureFound || team.roster.length < 3);
  const hireReserve = needsUnit ? 0 : reserve;
  const hireChance = diff.hireChance ?? 0.55;
  const rosterSoftCap = diff.smartPaybackEconomy ? 7 : 9;

  const affordableOffers = state.hunterOffers
    .map((offer) => {
      const cost = getTeamHireCost({ state, team, rank: offer.rank, config });
      const power = config.ranks[offer.rank].power;
      return { offer, cost, costPerPower: cost / Math.max(1, power) };
    })
    .filter(({ cost }) => projectedCredits - hireReserve >= cost + 25)
    .sort((a, b) => {
      if (diff.smartPaybackEconomy && team.roster.length >= 4) {
        return a.costPerPower - b.costPerPower;
      }
      return config.ranks[b.offer.rank].power - config.ranks[a.offer.rank].power;
    });

  // Reciclagem no EndGame: se a Base lotou com Rank C e há Rank A/S na Rede, dispensa 1 Rank C livre
  if (idleNow.length >= maxIdleCap) {
    const idleRankC = idleNow.filter((h) => h.rank === 'C');
    const hasEliteOffer = affordableOffers.some(({ offer }) => offer.rank === 'A' || offer.rank === 'S');
    if (idleRankC.length > 0 && team.roster.length > 2 && (hasEliteOffer || idleRankC.length >= 3)) {
      queue(ACTION_TYPES.DISMISS_HUNTER, { hunterId: idleRankC[0].id }, 0, [idleRankC[0].id]);
    }
  } else if (affordableOffers.length > 0) {
    const bestOffer = affordableOffers[0];
    const isEliteOffer = bestOffer.offer.rank === 'A' || bestOffer.offer.rank === 'S';
    const softCap = Math.min(diff.idleHireSoftCap ?? 3, maxIdleCap);
    const underSoftCap = idleNow.length < softCap;
    // Em smartPaybackEconomy, evita pagar taxa de expansão abusiva (> $170/poder) quando já tem elenco e pode promover
    const hasPromotable = team.roster.some(
      (h) => (h.status === HUNTER_STATUS.IDLE || h.status === HUNTER_STATUS.STATIONED) && config.ranks[h.rank].nextRank
    );
    const overpayingWithExpansionTax =
      diff.smartPaybackEconomy &&
      !needsUnit &&
      team.roster.length >= 5 &&
      hasPromotable &&
      bestOffer.costPerPower > 170;

    if (!overpayingWithExpansionTax && team.roster.length < rosterSoftCap && (underSoftCap || isEliteOffer)) {
      if (diff.deterministicDecisions || needsUnit || isEliteOffer || Math.random() < hireChance) {
        queue(ACTION_TYPES.HIRE_HUNTER_OFFER, { offerId: bestOffer.offer.id }, bestOffer.cost);
      }
    }
  }

  if (!promotedThisTurn) {
    runPromotionStep();
  }

  // -------------------------------------------------------------------------
  // 7. FORTIFICAÇÃO DO TESOURO, ANTI-DEADLOCK & EXPANSÃO ORIENTADA A DISTRITOS
  // -------------------------------------------------------------------------
  const availAfter = availableIdle();
  const keepOneForPrep = team.treasureLocked && team.completedPreps.length < config.treasure.prepTasks.length;

  // Fortificar o Tesouro com 2ª guarnição (troca atômica RECALL + REINFORCE no mesmo turno!)
  if (ownsTreasure && availAfter.length > (keepOneForPrep ? 1 : 0)) {
    const tGuard = getTeamStationedHunters({ team, sectorId: state.treasureSectorId });
    const strongestIdle = [...availAfter].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
    if (tGuard.length < config.match.maxSectorGarrison) {
      queue(
        ACTION_TYPES.REINFORCE_SECTOR,
        { sectorId: state.treasureSectorId, hunterId: strongestIdle.id },
        0,
        [strongestIdle.id]
      );
    } else if (tGuard.length === config.match.maxSectorGarrison && remainingSlots() >= 2) {
      const weakestGuard = [...tGuard].sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power)[0];
      if (config.ranks[strongestIdle.rank].power >= config.ranks[weakestGuard.rank].power * 2) {
        if (queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: weakestGuard.id })) {
          queue(
            ACTION_TYPES.REINFORCE_SECTOR,
            { sectorId: state.treasureSectorId, hunterId: strongestIdle.id },
            0,
            [strongestIdle.id]
          );
        }
      }
    }
  }

  // VETERANO: rotação inteligente de guarnição (reforça N4 / chave de distrito e enxuga N1 ocioso)
  if (diff.smartGarrisonRotation) {
    const availForRot = availableIdle();
    const eliteIdle = [...availForRot]
      .filter((h) => config.ranks[h.rank].power >= 2)
      .sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];

    // Só reforça passivamente setores N4/chave fora de cerco quando sobra ao menos 1 caçador para expandir/atacar
    if (eliteIdle && availForRot.length > (keepOneForPrep ? 2 : 1)) {
      const vulnerableHighValue = owned
        .filter((s) => {
          if (knowsTreasure && s.id === state.treasureSectorId) return false;
          const zInfo = myDistricts.byZone[s.zone];
          const isKeystone = Boolean(zInfo && zInfo.active && zInfo.owned <= zInfo.required);
          if (s.tier < 4 && !isKeystone) return false;
          const g = getSectorGarrison({ state, sectorId: s.id, config });
          return g.count < config.match.maxSectorGarrison && g.power <= 2;
        })
        .sort((a, b) => b.tier - a.tier)[0];

      if (vulnerableHighValue) {
        queue(
          ACTION_TYPES.REINFORCE_SECTOR,
          { sectorId: vulnerableHighValue.id, hunterId: eliteIdle.id },
          0,
          [eliteIdle.id]
        );
      }
    } else if (availForRot.length === 0 && owned.length >= 4 && myTasks.length === 0) {
      // Enxugamento no late game: libera 1 Rank C de setor N1 sem minerador/sinergia/contrato já varrido
      const expendable = owned.find((s) => {
        if (s.tier > 1 || s.hasMiner) return false;
        if (knowsTreasure && s.id === state.treasureSectorId) return false;
        if (protectedContractSectorIds.has(s.id)) return false;
        const zInfo = myDistricts.byZone[s.zone];
        if (zInfo && zInfo.active && zInfo.owned <= zInfo.required) return false;
        if (!team.treasureFound && !team.scannedSectors[s.id] && !clues.ruledOutIds.has(s.id)) return false;
        const stationed = getTeamStationedHunters({ team, sectorId: s.id });
        return stationed.length === 1 && stationed[0].rank === 'C';
      });
      if (expendable) {
        const unit = getTeamStationedHunters({ team, sectorId: expendable.id })[0];
        if (unit) queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: unit.id });
      }
    }
  }

  // Anti-deadlock de busca: se não achou Tesouro e não tem nada pra varrer nem livres, recolhe 1
  const hasUnscannedOwn = owned.some((s) => !team.scannedSectors[s.id] && !clues.ruledOutIds.has(s.id));
  if (!team.treasureFound && !hasUnscannedOwn && availAfter.length === 0 && myTasks.length === 0) {
    const recallId = findRecallCandidate({
      state,
      team,
      config,
      allowMinerRecall: projectedCredits < 120,
      allowTreasureExtra: true,
      knowsTreasure,
      districtSynergies: myDistricts,
      protectedSectorIds: protectedContractSectorIds,
    });
    if (recallId) queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: recallId });
  }

  const idleForExpand = availableIdle();
  const hasUnownedSuspect =
    !team.treasureFound &&
    [...clues.suspectIds].some((id) => state.sectors[id] && state.sectors[id].ownerTeamId !== botTeamId);

  const isPreferredDistrictCloser = (s) => {
    const zInfo = myDistricts.byZone[s.zone];
    return Boolean(
      zInfo &&
        !zInfo.active &&
        preferredDistricts.includes(s.zone) &&
        zInfo.owned + 1 >= zInfo.required
    );
  };

  const isHighValueContractTarget = (s) => {
    if (routeHotSectorIds.has(s.id)) return true;
    if (!s.ownerTeamId && minorTargetBySectorId.has(s.id)) return true;
    if (!s.ownerTeamId && richMinerBySectorId.has(s.id)) {
      const req = richMinerBySectorId.get(s.id);
      const totalCost = config.territory.neutralCaptureCost + config.sectorTiers[String(s.tier)].minerCost;
      return projectedCredits >= totalCost && req.reward >= config.sectorTiers[String(s.tier)].minerCost;
    }
    return false;
  };

  const isLeaderEconomyTarget = (s) =>
    Boolean(
      diff.pressureLeaderEconomy &&
        s.ownerTeamId &&
        s.ownerTeamId !== botTeamId &&
        s.ownerTeamId === topThreatTeamId &&
        s.hasMiner &&
        (s.minerDisabledSeconds || 0) <= 0 &&
        s.tier >= 3
    );

  // Quebra de sinergia de distrito rival (100% telemetria pública do mapa!)
  const isRivalDistrictKeystone = (s) => {
    if (!diff.snipeKeystones || !s.ownerTeamId || s.ownerTeamId === botTeamId) return false;
    const rSyn = rivalDistrictsByTeamId[s.ownerTeamId]?.byZone?.[s.zone];
    return Boolean(rSyn && rSyn.active && rSyn.owned <= rSyn.required);
  };

  // Alvo econômico frágil: minerador Nív. 3/4 rival mal defendido (P<=2) = saque + corte de $8-$12/s!
  const isSoftEliteMiner = (s) => {
    if (!s.ownerTeamId || s.ownerTeamId === botTeamId) return false;
    if (!s.hasMiner || (s.minerDisabledSeconds || 0) > 0 || s.tier < 3) return false;
    const g = getSectorGarrison({ state, sectorId: s.id, config });
    return g.power <= 2;
  };

  const canClosePreferredDistrict =
    owned.length <= effectiveMaxSectors &&
    Object.values(state.sectors).some(
      (s) => s.ownerTeamId !== botTeamId && s.shieldSeconds === 0 && isPreferredDistrictCloser(s)
    );

  const canGrabContractTarget =
    owned.length <= effectiveMaxSectors &&
    Object.values(state.sectors).some(
      (s) => s.ownerTeamId !== botTeamId && s.shieldSeconds === 0 && isHighValueContractTarget(s)
    );

  const canPressureLeader =
    diff.pressureLeaderEconomy &&
    Object.values(state.sectors).some(
      (s) =>
        s.shieldSeconds === 0 &&
        (isLeaderEconomyTarget(s) || isRivalDistrictKeystone(s) || isSoftEliteMiner(s))
    );

  const canExpandNow =
    owned.length < effectiveMaxSectors ||
    hasUnownedSuspect ||
    canClosePreferredDistrict ||
    canGrabContractTarget ||
    canPressureLeader;

  if (idleForExpand.length > (keepOneForPrep ? 1 : 0) && canExpandNow) {
    const siegeCd = team.botMemory?.siegeCooldown ?? team.botMemory?.attackCooldown ?? 0;
    const expandedThisTurn = new Set();

    // Execução humana: em Difícil (até 2) e Veterano (até 3), dispara múltiplas capturas neutras simultâneas (ex: abertura 2× em 00:00!)
    for (let step = 0; step < maxParallelCaptures && remainingSlots() > 0; step += 1) {
      const curIdle = availableIdle();
      if (curIdle.length <= (keepOneForPrep ? 1 : 0)) break;

      const projectedOwnedCount = owned.length + runningCaptureSectorIds.size + expandedThisTurn.size;
      const maxIdlePower = Math.max(0, ...curIdle.map((h) => config.ranks[h.rank].power));

      const getRaceAnalysis = (s) => {
        if (!diff.readNeutralRaces || s.ownerTeamId) {
          return { isLostRace: false, canSnipe: false, snipeHunter: null };
        }
        const rivalRem = getRivalCaptureRemaining({ state, sectorId: s.id, botTeamId });
        if (rivalRem === null) return { isLostRace: false, canSnipe: false, snipeHunter: null };

        const sortedAsc = [...curIdle].sort(
          (a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power
        );
        const snipeHunter = sortedAsc.find(
          (h) =>
            estimateNeutralCaptureDuration({
              state,
              team,
              sectorId: s.id,
              hunter: h,
              districtSynergies: myDistricts,
              config,
            }) < rivalRem
        );
        if (!snipeHunter) return { isLostRace: true, canSnipe: false, snipeHunter: null };
        return { isLostRace: false, canSnipe: true, snipeHunter };
      };

      const scoreSector = (s) => {
        if (s.ownerTeamId === botTeamId) return -9999;
        let score = s.tier * 13;
        if (currentMiners === 0 && !team.treasureFound) {
          // Abertura humana: disputa hubs Nív. 2/3 de alto retorno e alto ganho de varredura desde o tick 0!
          score = s.tier === 2 ? 66 : s.tier === 3 ? 62 : s.tier === 4 ? 48 : 42;
        }
        if (!team.treasureFound) {
          if (clues.suspectIds.has(s.id)) score += profile.treasurePriority + 55;
          else if (!team.scannedSectors[s.id] && !clues.ruledOutIds.has(s.id)) {
            const infoGain = diff.useInfoGainScan
              ? computeScanInfoGain({ sector: s, state, team, clues }) * 11
              : s.neighbors.length * 5;
            score += 28 + infoGain;
          }
        } else if (s.id === state.treasureSectorId) {
          score += 320;
        }

        if (contractSectorBonus.has(s.id)) score += contractPriority;
        if (routeHotSectorIds.has(s.id)) score += Math.round(contractPriority * 0.9) + 35;
        const minorReq = minorTargetBySectorId.get(s.id);
        if (minorReq && maxIdlePower >= minorReq.minPower) score += 25;
        const richReq = richMinerBySectorId.get(s.id);
        if (richReq && richReq.reward >= config.sectorTiers[String(s.tier)].minerCost) score += 20;
        if (hasEliteMinerContract && !hasActiveEliteMiner && s.tier >= 3) score += 32;
        if (s.ownerTeamId && retaliationTargetIds.has(s.ownerTeamId)) score += Math.round(contractPriority * 0.75);
        if (isLeaderEconomyTarget(s)) score += s.tier >= 4 ? 45 : 30;
        if (isRivalDistrictKeystone(s)) score += 42;
        if (isSoftEliteMiner(s)) score += s.tier >= 4 ? 50 : 38;

        if (isSectorFrontier({ state, sectorId: s.id, teamId: botTeamId })) score += frontierPriority;

        const zInfo = myDistricts.byZone[s.zone];
        if (zInfo && !zInfo.active) {
          const isPref = preferredDistricts.includes(s.zone);
          if (zInfo.owned + 1 >= zInfo.required) score += isPref ? 38 : 24;
          else if (isPref && zInfo.owned > 0) score += 14;
        }

        if (!s.ownerTeamId) {
          score += 26;
          const race = getRaceAnalysis(s);
          if (race.isLostRace) score -= 450;
          else if (
            race.canSnipe &&
            (s.tier >= 3 ||
              clues.suspectIds.has(s.id) ||
              contractSectorBonus.has(s.id) ||
              isPreferredDistrictCloser(s))
          ) {
            score += 48;
          } else if (race.canSnipe) {
            score += 18;
          }
        }
        if (s.shieldSeconds > 0) score -= 500;
        return score;
      };

      const candidates = Object.values(state.sectors)
        .filter(
          (s) =>
            s.ownerTeamId !== botTeamId &&
            s.shieldSeconds === 0 &&
            !expandedThisTurn.has(s.id) &&
            !runningCaptureSectorIds.has(s.id)
        )
        .filter((s) => !getRaceAnalysis(s).isLostRace)
        .filter(
          (s) =>
            projectedOwnedCount < effectiveMaxSectors ||
            clues.suspectIds.has(s.id) ||
            isLeaderEconomyTarget(s) ||
            isRivalDistrictKeystone(s) ||
            isSoftEliteMiner(s) ||
            (projectedOwnedCount === effectiveMaxSectors &&
              (isPreferredDistrictCloser(s) || isHighValueContractTarget(s)))
        )
        .sort((a, b) => scoreSector(b) - scoreSector(a));

      const best = candidates[0];
      if (!best) break;

      if (!best.ownerTeamId) {
        if (projectedCredits - (team.treasureLocked ? treasureReserve : 0) < config.territory.neutralCaptureCost) {
          break;
        }
        const race = getRaceAnalysis(best);
        const minorReq = minorTargetBySectorId.get(best.id);
        const sortedAsc = [...curIdle].sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power);
        let unit;
        if (race.canSnipe && race.snipeHunter) {
          unit = race.snipeHunter;
        } else if (minorReq) {
          unit = sortedAsc.find((h) => config.ranks[h.rank].power >= minorReq.minPower) || sortedAsc[sortedAsc.length - 1];
        } else if (best.tier >= 3 || clues.suspectIds.has(best.id)) {
          unit = sortedAsc[sortedAsc.length - 1];
        } else {
          unit = sortedAsc[0];
        }
        if (!queue(ACTION_TYPES.CAPTURE_NEUTRAL, { sectorId: best.id, hunterId: unit.id }, config.territory.neutralCaptureCost, [unit.id])) {
          break;
        }
        expandedThisTurn.add(best.id);
      } else {
        const isHighValueAttack =
          retaliationTargetIds.has(best.ownerTeamId) ||
          routeHotSectorIds.has(best.id) ||
          isLeaderEconomyTarget(best) ||
          isRivalDistrictKeystone(best) ||
          isSoftEliteMiner(best) ||
          clues.suspectIds.has(best.id);

        const shouldPressAttack =
          diff.deterministicDecisions ||
          Math.random() * 100 <
            Math.min(
              98,
              profile.aggressionChance +
                (diff.aggressionBonus || 0) +
                (isHighValueAttack ? 28 : 0)
            );

        if (shouldPressAttack && siegeCd === 0 && projectedCredits >= config.territory.rivalInvasionCost) {
          const garrison = getSectorGarrison({ state, sectorId: best.id, config });
          // Modelo B: se outro rival já está sitiando este setor, considera o poder dele no confronto!
          const competingSieges = state.activeSieges.filter(
            (sg) => sg.sectorId === best.id && sg.attackerTeamId !== botTeamId
          );
          const maxCompetingPower = competingSieges.reduce((m, sg) => Math.max(m, sg.attackerPower || 0), 0);
          const effectiveTargetDef = Math.max(1, garrison.power, maxCompetingPower);
          const isStrategicTarget =
            best.tier >= 3 ||
            isRivalDistrictKeystone(best) ||
            clues.suspectIds.has(best.id) ||
            (knowsTreasure && best.id === state.treasureSectorId);
          // Busca vantagem real (1.5x-2.0x) como um player habilidoso, evitando suicídios 50/50!
          const desiredMult = competingSieges.length > 0 ? 1.5 : isStrategicTarget ? 1.75 : 1.5;
          const reqWin = Math.max(minSiegeWinChance, isStrategicTarget ? 0.52 : 0.58);
          const siegeBudget = isStrategicTarget ? projectedCredits : Math.max(0, projectedCredits - treasureReserve);

          const launched = launchSmartSiege({
            sector: best,
            defPower: effectiveTargetDef,
            desiredMult,
            requiredWin: reqWin,
            budgetCredits: siegeBudget,
          });

          // Se faltou força contra um alvo estratégico de alto valor, recolhe 1 guarda EXCEDENTE (sem abandonar setor!) para atacar forte no próximo segundo
          if (!launched && isStrategicTarget && curIdle.length < 4 && remainingSlots() > 0) {
            const surplusCand = findRecallCandidateInfo({
              state,
              team,
              config,
              allowMinerRecall: false,
              allowTreasureExtra: false,
              onlySurplus: true,
              knowsTreasure,
              districtSynergies: myDistricts,
              protectedSectorIds: protectedContractSectorIds,
            });
            if (surplusCand) {
              queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: surplusCand.hunterId });
            }
          }
        }
        // No máximo 1 invasão territorial por turno para não esvaziar toda a reserva de uma vez
        break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 8. HACKERS OPORTUNISTAS + CAÇA ATIVA DE CONTRATOS RETALIATION
  // -------------------------------------------------------------------------
  if (
    tacticalActionsCount < maxActions &&
    (team.botMemory?.hackCooldown ?? team.botMemory?.attackCooldown ?? 0) === 0 &&
    state.hackerOffers.length > 0
  ) {
    const validTargets = state.teamOrder
      .filter((tid) => tid !== botTeamId)
      .map((tid) => {
        const pct = getTeamProgressPercent({ state, teamId: tid, config });
        const retReq = retaliationByTargetId.get(tid) || null;
        const retBonus = retReq ? Math.round(contractPriority * 0.9) + 30 : 0;
        return {
          team: state.teams[tid],
          pct,
          retReq,
          priorityScore: pct + retBonus,
          isRetaliation: Boolean(retReq),
        };
      })
      .filter(({ team: t }) => {
        if (isTeamInLockdown({ state, team: t })) return false;
        if (state.activeHacks.some((h) => h.targetTeamId === t.teamId)) return false;
        if (!t.isBot && t.activeModal) return false;
        return true;
      })
      .sort((a, b) => b.priorityScore - a.priorityScore);

    const bestTarget = validTargets[0];
    const normalOffers = state.hackerOffers
      .filter((o) => !o.isEmergencyEmp && !o.op.requiresExtracting)
      .sort((a, b) => a.cost - b.cost);

    if (bestTarget && normalOffers.length > 0) {
      // Se há recompensa de RETALIATION e um Hacker cujo custo é <= recompensa, dispara imediatamente pelo lucro garantido!
      const profitableBountyOffer = bestTarget.retReq
        ? normalOffers.find(
            (o) => o.cost <= bestTarget.retReq.reward && projectedCredits >= o.cost
          )
        : null;

      if (profitableBountyOffer) {
        queue(
          ACTION_TYPES.HIRE_HACKER_OFFER,
          { offerId: profitableBountyOffer.id, targetTeamId: bestTarget.team.teamId },
          profitableBountyOffer.cost
        );
      } else if (diff.surgicalHackTiming || lockedThreatEnemy) {
        // Disrupção cirúrgica e anti-snowball: quando um rival travou o cofre (>=65%), ignora hesitação e corta o ritmo!
        const minHackReserve = lockedThreatEnemy ? 0 : reserve;
        const affordableHacks = normalOffers.filter((o) => projectedCredits - minHackReserve >= o.cost + (lockedThreatEnemy ? 0 : 25));
        let bestPair = null;
        for (const offer of affordableHacks) {
          for (const entry of validTargets) {
            let sc = scoreSurgicalHackerPair({
              state,
              offer,
              targetTeam: entry.team,
              targetPct: entry.pct,
              retReq: entry.retReq,
              contractPriority,
              config,
            });
            if (lockedThreatEnemy && entry.team.teamId === lockedThreatEnemy.teamId) {
              sc += 85;
            }
            if (sc >= (lockedThreatEnemy ? 20 : 35) && (!bestPair || sc > bestPair.score)) {
              bestPair = { offer, targetTeamId: entry.team.teamId, score: sc };
            }
          }
        }
        if (
          bestPair &&
          (diff.deterministicDecisions ||
            Boolean(lockedThreatEnemy) ||
            Math.random() * 100 < Math.min(96, (profile.hackerBudgetChance ?? 45) + (diff.hackerChanceBonus || 0)))
        ) {
          queue(
            ACTION_TYPES.HIRE_HACKER_OFFER,
            { offerId: bestPair.offer.id, targetTeamId: bestPair.targetTeamId },
            bestPair.offer.cost
          );
        }
      } else if (
        Math.random() * 100 < Math.min(92, (profile.hackerBudgetChance ?? 45) + (diff.hackerChanceBonus || 0)) &&
        (bestTarget.isRetaliation || bestTarget.pct >= 15 || Math.random() < 0.3)
      ) {
        const usableOffer = normalOffers.find((o) => projectedCredits - reserve >= o.cost + 40);
        if (usableOffer) {
          queue(
            ACTION_TYPES.HIRE_HACKER_OFFER,
            { offerId: usableOffer.id, targetTeamId: bestTarget.team.teamId },
            usableOffer.cost
          );
        }
      }
    }
  }

  return actions;
}
