export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

export function pickWeightedRank(rankWeights) {
  const total = rankWeights.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.random() * total;
  for (const item of rankWeights) {
    roll -= item.weight;
    if (roll <= 0) return item.rank;
  }
  return rankWeights[0].rank;
}

export function formatClock(sec) {
  const s = Math.max(0, sec);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function getHunterHireCost({ rank, totalHunters, config }) {
  const base = config.ranks[rank].baseCost;
  const extra = Math.max(0, totalHunters - 2);
  return Math.round((base * (100 + extra * config.match.expansionTaxStepPercent)) / 100);
}

export function getSquadPower(hunters, config) {
  return hunters.reduce((sum, h) => sum + (config.ranks[h.rank]?.power || 1), 0);
}

export function getSectorStationedHunters(hunters, sectorId) {
  return hunters.filter((h) => h.status === 'STATIONED' && h.sectorId === sectorId);
}

export function getHighestRankLabel(hunters, config) {
  if (!hunters.length) return '-';
  return [...hunters].sort((a, b) => (config.ranks[b.rank]?.power || 0) - (config.ranks[a.rank]?.power || 0))[0].rank;
}

export function getSectorOwnerPower({ ownerId, sectorId, playerHunters, rivals, config }) {
  if (!ownerId) return { power: 0, rankLabel: '-', count: 0 };
  const roster = ownerId === 'player' ? playerHunters : rivals.find((r) => r.id === ownerId)?.roster || [];
  const stationed = getSectorStationedHunters(roster, sectorId);
  return {
    power: getSquadPower(stationed, config),
    rankLabel: getHighestRankLabel(stationed, config),
    count: stationed.length,
  };
}

export function getCombatProfileByRatio({ yourPower, enemyPower, bonusSeconds = 0 }) {
  const ratio = yourPower / Math.max(1, enemyPower);
  if (ratio >= 4)    return { label: 'Dominante',    difficulty: 1, extraSeconds: 1 + bonusSeconds, timeRange: `${8 + bonusSeconds}-${9 + bonusSeconds}s`,  botWinChance: 0.92 };
  if (ratio >= 2)    return { label: 'Favorável',    difficulty: 2, extraSeconds: 1 + bonusSeconds, timeRange: `${9 + bonusSeconds}-${10 + bonusSeconds}s`, botWinChance: 0.75 };
  if (ratio >= 1.25) return { label: 'Vantagem',     difficulty: 2, extraSeconds: bonusSeconds,     timeRange: `${8 + bonusSeconds}-${9 + bonusSeconds}s`,  botWinChance: 0.60 };
  if (ratio >= 0.8)  return { label: 'Equilibrado',  difficulty: 3, extraSeconds: bonusSeconds,     timeRange: `${8 + bonusSeconds}-${9 + bonusSeconds}s`,  botWinChance: 0.45 };
  if (ratio >= 0.5)  return { label: 'Desfavorável', difficulty: 4, extraSeconds: bonusSeconds,     timeRange: `${8 + bonusSeconds}-${11 + bonusSeconds}s`, botWinChance: 0.22 };
  return                    { label: 'Extremo',      difficulty: 5, extraSeconds: bonusSeconds,     timeRange: `${9 + bonusSeconds}-${12 + bonusSeconds}s`, botWinChance: 0.08 };
}

export function autoSelectHunters({ sector, idleHunters, enemyPower, config, myTeamId = 'player' }) {
  if (!sector || !idleHunters.length) return [];

  // Ordena do mais fraco ao mais forte para não desperdiçar Rank A/S à toa
  const sorted = [...idleHunters].sort(
    (a, b) => (config.ranks[a.rank]?.power || 1) - (config.ranks[b.rank]?.power || 1)
  );

  const owner = sector.ownerTeamId !== undefined ? sector.ownerTeamId : sector.ownerId;
  // Setor neutro ou próprio: seleciona 1 caçador (menor poder disponível)
  if (!owner || owner === myTeamId) {
    return [sorted[0].id];
  }

  // Setor rival: escolhe o menor subconjunto que iguala ou supera enemyPower com menor desperdício
  const target = Math.max(1, enemyPower);
  const n = sorted.length;
  let bestWinning = null;
  let bestWinScore = Infinity;

  for (let mask = 1; mask < (1 << n); mask += 1) {
    let power = 0;
    const ids = [];
    for (let i = 0; i < n; i += 1) {
      if (mask & (1 << i)) {
        power += config.ranks[sorted[i].rank]?.power || 1;
        ids.push(sorted[i].id);
      }
    }
    if (power >= target) {
      const excess = power - target;
      const score = excess * 100 + ids.length;
      if (score < bestWinScore) {
        bestWinScore = score;
        bestWinning = ids;
      }
    }
  }

  // Se nem todos juntos atingem enemyPower, seleciona toda a reserva livre para dar a melhor chance
  return bestWinning || sorted.map((h) => h.id);
}

export function analyzeScansMap(sectorsMap, scanStatusBySector) {
  const list = Object.values(sectorsMap);
  const getStatus = (s) => (scanStatusBySector ? scanStatusBySector[s.id] || 'UNKNOWN' : s.scanStatus || 'UNKNOWN');

  const confirmed = list.find((s) => getStatus(s) === 'CONFIRMED') || null;
  const residual = list.filter((s) => getStatus(s) === 'RESIDUAL');
  const negative = list.filter((s) => getStatus(s) === 'NEGATIVE');

  // NEGATIVE garante que o tesouro não está no setor nem em nenhum vizinho direto
  const ruledOutIds = new Set();
  for (const s of negative) {
    ruledOutIds.add(s.id);
    for (const nb of s.neighbors) ruledOutIds.add(nb);
  }

  // RESIDUAL garante que o tesouro está em um vizinho comum a TODOS os setores amarelos
  const suspectIds = new Set();
  if (!confirmed && residual.length > 0) {
    for (const s of list) {
      if (getStatus(s) === 'UNKNOWN' && !ruledOutIds.has(s.id)) {
        const adjToAll = residual.every((r) => r.neighbors.includes(s.id));
        if (adjToAll) suspectIds.add(s.id);
      }
    }
  }

  return {
    scannedCount: confirmed ? negative.length + residual.length + 1 : negative.length + residual.length,
    confirmed,
    residual,
    negative,
    ruledOutIds,
    suspectIds,
  };
}

export function analyzeTreasureClues(sectorsMap) {
  return analyzeScansMap(sectorsMap, null);
}

export function buildActiveSectors({ allSectors, rivalCount }) {
  const activeList = allSectors.filter((s) => s.minRivals <= rivalCount);
  const activeIds = new Set(activeList.map((s) => s.id));
  const map = {};

  for (const s of activeList) {
    map[s.id] = {
      id: s.id,
      name: s.name,
      tier: s.tier,
      x: s.x,
      y: s.y,
      zone: s.zone || 'CENTRO_METRO',
      neighbors: s.neighbors.filter((n) => activeIds.has(n)),
      scanStatus: 'UNKNOWN', // UNKNOWN | NEGATIVE | RESIDUAL | CONFIRMED
      ownerId: null,         // null | 'player' | rival.id
      hasMiner: false,
      shieldSeconds: 0,
    };
  }
  return map;
}

export function buildUniqueEdges(sectorsMap) {
  const seen = new Set();
  const edges = [];
  for (const s of Object.values(sectorsMap)) {
    for (const nb of s.neighbors) {
      const key = [s.id, nb].sort().join('--');
      if (!seen.has(key)) {
        seen.add(key);
        edges.push({ key, fromId: s.id, toId: nb });
      }
    }
  }
  return edges;
}
