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

export function getHunterHireCost({ rank, totalHunters, config, discountPercent = 0 }) {
  const base = config.ranks[rank].baseCost;
  const extra = Math.max(0, totalHunters - 2);
  const raw = Math.round((base * (100 + extra * config.match.expansionTaxStepPercent)) / 100);
  if (discountPercent > 0) {
    return Math.max(1, Math.round((raw * (100 - discountPercent)) / 100));
  }
  return raw;
}

export function getConsumableCost({ baseCost, purchaseCount = 0, config, discountPercent = 0 }) {
  const step = config?.match?.consumableEscalationStepPercent ?? 30;
  const count = Math.max(0, Number(purchaseCount) || 0);
  const escalated = Math.round((baseCost * (100 + count * step)) / 100);
  if (discountPercent > 0) {
    return Math.max(1, Math.round((escalated * (100 - discountPercent)) / 100));
  }
  return escalated;
}

export function getActiveDistrictSynergies({ sectorsMap, teamId, config }) {
  const result = {
    activeZones: [],
    byZone: {},
    hireDiscountPercent: 0,
    minerIncomeBonusPercent: 0,
    opsTimeReductionSeconds: 0,
    consumableDiscountPercent: 0,
  };
  if (!sectorsMap || !teamId) return result;

  const bonuses = config?.districts?.bonuses || {};
  const minThreshold = config?.districts?.minSectorsForSynergy ?? 3;
  const totalByZone = {};
  const ownedByZone = {};

  for (const s of Object.values(sectorsMap)) {
    const zone = s.zone || 'CENTRO_METRO';
    totalByZone[zone] = (totalByZone[zone] || 0) + 1;
    const owner = s.ownerTeamId !== undefined ? s.ownerTeamId : s.ownerId;
    if (owner === teamId) {
      ownedByZone[zone] = (ownedByZone[zone] || 0) + 1;
    }
  }

  for (const [zone, meta] of Object.entries(bonuses)) {
    const total = totalByZone[zone] || 0;
    if (total === 0) continue;
    const required = Math.min(minThreshold, total);
    const owned = ownedByZone[zone] || 0;
    const active = owned >= required;
    const entry = {
      zone,
      label: meta.label,
      shortLabel: meta.shortLabel || meta.label,
      effect: meta.effect,
      owned,
      required,
      total,
      active,
    };
    result.byZone[zone] = entry;
    if (active) {
      result.activeZones.push(entry);
      if (meta.hireDiscountPercent) result.hireDiscountPercent += meta.hireDiscountPercent;
      if (meta.minerIncomeBonusPercent) result.minerIncomeBonusPercent += meta.minerIncomeBonusPercent;
      if (meta.opsTimeReductionSeconds) result.opsTimeReductionSeconds += meta.opsTimeReductionSeconds;
      if (meta.consumableDiscountPercent) result.consumableDiscountPercent += meta.consumableDiscountPercent;
    }
  }

  return result;
}

export function isSectorFrontierForTeam({ sectorsMap, sectorId, teamId }) {
  if (!sectorsMap || !sectorId || !teamId) return false;
  const sector = sectorsMap[sectorId];
  if (!sector || !Array.isArray(sector.neighbors)) return false;
  return sector.neighbors.some((nbId) => {
    const nb = sectorsMap[nbId];
    if (!nb) return false;
    const owner = nb.ownerTeamId !== undefined ? nb.ownerTeamId : nb.ownerId;
    return owner === teamId;
  });
}

export function getSquadPower(hunters, config) {
  return hunters.reduce((sum, h) => sum + (config.ranks[h.rank]?.power || 1), 0);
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
