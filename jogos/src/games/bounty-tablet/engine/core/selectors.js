import {
  clamp,
  formatClock,
  getHunterHireCost,
  getConsumableCost,
  getActiveDistrictSynergies,
  isSectorFrontierForTeam,
  getSquadPower,
} from '../utils.js';
import {
  MATCH_STATUS,
  TEAM_STATUS,
  HUNTER_STATUS,
  SCAN_STATUS,
  LOG_SCOPE,
} from './constants.js';

export function createLogEntry({
  elapsed,
  nextLogId,
  message,
  severity = 'info',
  scope = LOG_SCOPE.GLOBAL,
  visibleToTeamIds = null,
}) {
  return {
    id: `log_${nextLogId}`,
    ts: formatClock(elapsed),
    message,
    severity,
    scope,
    visibleToTeamIds: scope === LOG_SCOPE.TEAM ? [...(visibleToTeamIds || [])] : null,
  };
}

export function appendScopedLog({
  state,
  message,
  severity = 'info',
  scope = LOG_SCOPE.GLOBAL,
  visibleToTeamIds = null,
}) {
  const entry = createLogEntry({
    elapsed: state.elapsed,
    nextLogId: state.nextLogId,
    message,
    severity,
    scope,
    visibleToTeamIds,
  });
  return {
    logs: [entry, ...state.logs].slice(0, 90),
    nextLogId: state.nextLogId + 1,
  };
}

export function createEmptyTeamStats() {
  return {
    sectorsCaptured: 0,
    sectorsConquered: 0,
    siegesLost: 0,
    hacksLanded: 0,
    hacksBlocked: 0,
    autoPurgesUsed: 0,
    contractsClaimed: 0,
    minigamesWon: 0,
    minigamesLost: 0,
  };
}

export function incrementTeamStats(team, deltas) {
  const base = { ...createEmptyTeamStats(), ...(team?.stats || {}) };
  for (const [key, amount] of Object.entries(deltas || {})) {
    if (typeof amount === 'number' && Number.isFinite(amount)) {
      base[key] = (base[key] || 0) + amount;
    }
  }
  return base;
}

export function updateTeam(state, teamId, updater) {
  const current = state.teams[teamId];
  if (!current) return state;
  return {
    ...state,
    teams: {
      ...state.teams,
      [teamId]: updater(current),
    },
  };
}

export function injureTeamHunters({ roster, hunterIds, config, hasInfirmary = false }) {
  const set = new Set(hunterIds);
  return roster.map((h) => {
    if (!set.has(h.id)) return h;
    const base = config.ranks[h.rank]?.injurySeconds ?? 15;
    const sec = hasInfirmary ? Math.ceil(base / 2) : base;
    return {
      ...h,
      status: HUNTER_STATUS.INJURED,
      sectorId: null,
      taskId: null,
      siegeId: null,
      injuryTimer: sec,
    };
  });
}

export function revealTreasureGlobally({ state, message }) {
  const nextTeams = {};
  for (const [id, team] of Object.entries(state.teams)) {
    nextTeams[id] = {
      ...team,
      treasureFound: true,
      scannedSectors: {
        ...team.scannedSectors,
        [state.treasureSectorId]: SCAN_STATUS.CONFIRMED,
      },
    };
  }

  return {
    ...state,
    treasureRevealedToAll: true,
    teams: nextTeams,
    ...appendScopedLog({
      state,
      message,
      severity: 'danger',
      scope: LOG_SCOPE.GLOBAL,
    }),
  };
}

export function getTeam({ state, teamId }) {
  return state.teams[teamId] || null;
}

export function getTeamIdleHunters({ team }) {
  return team.roster.filter((h) => h.status === HUNTER_STATUS.IDLE);
}

export function getTeamStationedHunters({ team, sectorId }) {
  return team.roster.filter((h) => h.status === HUNTER_STATUS.STATIONED && h.sectorId === sectorId);
}

export function getTeamOwnedSectors({ state, teamId }) {
  return Object.values(state.sectors).filter((s) => s.ownerTeamId === teamId);
}

export function getTeamFirewallLevel({ team }) {
  if (team.upgrades.includes('firewall_2')) return 2;
  if (team.upgrades.includes('firewall_1')) return 1;
  return 0;
}

export function isTeamInLockdown({ state, team }) {
  return state.elapsed < (team.lockdownUntil || 0);
}

export function isTeamEmpImmune({ state, team }) {
  return state.elapsed < (team?.empImmuneUntil || 0);
}

export function getTeamLockdownDuration({ team, config }) {
  const fw = getTeamFirewallLevel({ team });
  return (
    config.pvp?.lockdownByFirewallLevel?.[String(fw)] ??
    (config.pvp?.postHackLockdownSeconds ?? 10) + fw * 4
  );
}

export function getTeamDistrictSynergies({ state, teamId, config }) {
  return getActiveDistrictSynergies({ sectorsMap: state?.sectors, teamId, config });
}

export function isSectorFrontier({ state, sectorId, teamId }) {
  return isSectorFrontierForTeam({ sectorsMap: state?.sectors, sectorId, teamId });
}

export function getTeamIncomeBreakdown({ state, teamId, config }) {
  const team = state.teams[teamId];
  if (!team) return { baseIncome: 0, minerIncome: 0, totalIncome: 0 };

  const baseIncome = config.match.baseIncomePerSecond || 0;
  const logisticsPct = team.upgrades.includes('collect_logistics')
    ? (config.pvp?.collectLogisticsBonusPercent ?? 35)
    : 0;
  const districtPct = getTeamDistrictSynergies({ state, teamId, config }).minerIncomeBonusPercent || 0;
  const mult = 1 + (logisticsPct + districtPct) / 100;
  const rawMiner = Object.values(state.sectors).reduce(
    (sum, s) =>
      sum +
      (s.ownerTeamId === teamId && s.hasMiner && (s.minerDisabledSeconds || 0) <= 0
        ? config.sectorTiers[String(s.tier)].minerIncome
        : 0),
    0
  );
  const minerIncome = Math.round(rawMiner * mult);

  return {
    baseIncome,
    minerIncome,
    totalIncome: baseIncome + minerIncome,
  };
}

export function getTeamProgressPercent({ state, teamId, config }) {
  if (state.status === MATCH_STATUS.FINISHED && state.winnerTeamId === teamId) return 100;
  const team = state.teams[teamId];
  if (!team) return 0;

  let pct = 0;
  if (team.treasureLocked) pct += config.treasure.lockProgress;
  else if (team.treasureFound) pct += config.treasure.foundProgress;
  else pct += Math.min(10, Object.keys(team.scannedSectors || {}).length * 3);

  pct += team.completedPreps.length * config.treasure.prepProgressEach;
  if (team.status === TEAM_STATUS.EXTRACTING) return 95;
  return clamp(pct, 0, 90);
}

export function getSectorGarrison({ state, sectorId, config }) {
  const sector = state.sectors[sectorId];
  if (!sector || !sector.ownerTeamId) {
    return { ownerTeamId: null, units: [], power: 0, topRank: '-', count: 0 };
  }
  const owner = state.teams[sector.ownerTeamId];
  if (!owner) {
    return { ownerTeamId: null, units: [], power: 0, topRank: '-', count: 0 };
  }
  const units = getTeamStationedHunters({ team: owner, sectorId });
  const power = getSquadPower(units, config);
  const topRank = units.length
    ? [...units].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0].rank
    : '-';

  return {
    ownerTeamId: sector.ownerTeamId,
    units,
    power,
    topRank,
    count: units.length,
  };
}

export function getTeamHireCost({ state = null, team, rank, config }) {
  const discountPercent = state
    ? getTeamDistrictSynergies({ state, teamId: team.teamId, config }).hireDiscountPercent
    : 0;
  return getHunterHireCost({
    rank,
    totalHunters: team.roster.length,
    config,
    discountPercent,
  });
}

export function getTeamConsumableCost({ state = null, team, itemId, config }) {
  const item = config?.consumables?.find((c) => c.id === itemId);
  if (!item) return 0;
  const purchaseCount = team?.consumablePurchases?.[itemId] || 0;
  const discountPercent = state
    ? getTeamDistrictSynergies({ state, teamId: team.teamId, config }).consumableDiscountPercent
    : 0;
  return getConsumableCost({
    baseCost: item.cost,
    purchaseCount,
    config,
    discountPercent,
  });
}

export function getTeamLockCost({ state = null, team, config }) {
  const base = config?.treasure?.lockCost ?? 240;
  const isPioneer = Boolean(state?.pioneerTeamId && team?.teamId && state.pioneerTeamId === team.teamId);
  const discount = isPioneer ? (config?.treasure?.pioneerLockDiscount ?? 60) : 0;
  return Math.max(0, base - discount);
}

export function getMaxPossibleDefensePower(config) {
  const maxGarrison = config?.match?.maxSectorGarrison ?? 3;
  const maxRankPower = config?.ranks?.S?.power ?? 8;
  return maxGarrison * maxRankPower;
}

// Escala simétrica do mercado para salas com 5 ou 6 equipes (mantém 2-4 equipes 100% idênticas)
export function getScaledMarketRules({ teamCount = 4, config }) {
  const m = config?.market || {};
  const extra = Math.max(0, (Number(teamCount) || 4) - 4);
  return {
    maxLiveHunters: (m.maxLiveHunters ?? 3) + extra,
    hunterSpawnSeconds: Math.max(9, (m.hunterSpawnSeconds ?? 16) - extra * 2),
    maxLiveHackers: (m.maxLiveHackers ?? 2) + (extra > 0 ? 1 : 0),
    hackerSpawnSeconds: Math.max(15, (m.hackerSpawnSeconds ?? 24) - extra * 3),
    maxLiveRequests: (m.maxLiveRequests ?? 8) + extra,
    requestSpawnSeconds: Math.max(8, (m.requestSpawnSeconds ?? 12) - extra),
    initialHunters: (m.initialHunters ?? 2) + extra,
    initialHackers: (m.initialHackers ?? 1) + (extra > 0 ? 1 : 0),
    initialRequests: (m.initialRequests ?? 5) + extra,
  };
}

export function getRatioModifier({ attackerPower, defenderPower, config }) {
  const ratio = attackerPower / Math.max(1, defenderPower);
  const list = config.twoAxisDifficulty?.ratioTimeModifiers || [];
  for (const mod of list) {
    if (ratio >= mod.minRatio) return mod;
  }
  return {
    minRatio: 0,
    label: 'Extremo',
    timeDelta: -2,
    wrongPenalty: 2,
    lockDowngrade: 0,
    forgivenMistakes: 0,
    botWinChance: 0.08,
  };
}

// Bônus de Supremacia para ataques com pontos ACIMA do teto máximo possível da defesa (ex.: > P24 com 3xS)
export function getSupremacyBreakdown({ attackerPower, defenderPower, config }) {
  const maxDefensePower = getMaxPossibleDefensePower(config);
  const safeDefender = Math.max(1, defenderPower);
  const powerDiff = attackerPower - safeDefender;
  const excessAboveMaxDefense = powerDiff > 0 ? Math.max(0, attackerPower - maxDefensePower) : 0;
  const supCfg = config?.twoAxisDifficulty?.supremacy || {};
  const powerStep = Math.max(1, supCfg.powerStep ?? 8);
  const steps = excessAboveMaxDefense > 0 ? Math.ceil(excessAboveMaxDefense / powerStep) : 0;

  if (steps <= 0) {
    return {
      maxDefensePower,
      powerDiff,
      excessAboveMaxDefense: 0,
      steps: 0,
      timeBonus: 0,
      lockDowngrade: 0,
      botWinBonus: 0,
      forgivenMistakes: 0,
    };
  }

  const timeBonus = Math.min(supCfg.maxTimeBonus ?? 3, steps * (supCfg.timeBonusPerStep ?? 1));
  const lockDowngrade = Math.min(
    supCfg.maxLockDowngrade ?? 2,
    steps * (supCfg.lockDowngradePerStep ?? 1)
  );
  const botWinBonus = Math.min(
    supCfg.maxBotWinBonus ?? 0.12,
    steps * (supCfg.botWinBonusPerStep ?? 0.04)
  );
  const forgivenMistakes = supCfg.forgivenMistakes ?? 1;

  return {
    maxDefensePower,
    powerDiff,
    excessAboveMaxDefense,
    steps,
    timeBonus,
    lockDowngrade,
    botWinBonus,
    forgivenMistakes,
  };
}
