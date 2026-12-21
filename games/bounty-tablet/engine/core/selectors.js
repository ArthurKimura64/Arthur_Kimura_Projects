import {
  clamp,
  formatClock,
  getHunterHireCost,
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

export function getTeamLockdownDuration({ team, config }) {
  const fw = getTeamFirewallLevel({ team });
  return (
    config.pvp?.lockdownByFirewallLevel?.[String(fw)] ??
    (config.pvp?.postHackLockdownSeconds ?? 10) + fw * 4
  );
}

export function getTeamIncomeBreakdown({ state, teamId, config }) {
  const team = state.teams[teamId];
  if (!team) return { baseIncome: 0, minerIncome: 0, totalIncome: 0 };

  const baseIncome = config.match.baseIncomePerSecond || 0;
  const bonusPct = config.pvp?.collectLogisticsBonusPercent ?? 35;
  const mult = team.upgrades.includes('collect_logistics') ? 1 + bonusPct / 100 : 1;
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

export function getTeamHireCost({ team, rank, config }) {
  return getHunterHireCost({ rank, totalHunters: team.roster.length, config });
}

export function getRatioModifier({ attackerPower, defenderPower, config }) {
  const ratio = attackerPower / Math.max(1, defenderPower);
  const list = config.twoAxisDifficulty?.ratioTimeModifiers || [];
  for (const mod of list) {
    if (ratio >= mod.minRatio) return mod;
  }
  return { minRatio: 0, label: 'Extremo', timeDelta: -2, wrongPenalty: 2, botWinChance: 0.08 };
}
