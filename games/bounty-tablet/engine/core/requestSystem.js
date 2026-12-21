import { pick, randInt } from '../utils.js';
import {
  getSectorGarrison,
  getTeamProgressPercent,
  getTeamIncomeBreakdown,
} from './selectors.js';

export function isRequestExpired(req, elapsed) {
  if (!req) return true;
  if (typeof req.expiresAt === 'number' && elapsed >= req.expiresAt) return true;
  return (req.expiresIn ?? 0) <= 0;
}

export function requestSignature(req) {
  if (req.kind === 'ROUTE_CONTROL') return `ROUTE:${[...req.sectorIds].sort().join('--')}`;
  if (req.kind === 'RETALIATION') return `RET:${req.targetTeamId}`;
  return `${req.kind}:${req.sectorId}`;
}

export function isRequestPossible(req, state, config) {
  if (!req || isRequestExpired(req, state.elapsed)) return false;

  if (req.kind === 'MINOR_TARGET') {
    const s = state.sectors[req.sectorId];
    if (!s) return false;
    const maxPossiblePower = config.match.maxSectorGarrison * config.ranks.S.power;
    return req.minPower >= 1 && req.minPower <= maxPossiblePower;
  }

  if (req.kind === 'RICH_MINER') {
    return Boolean(state.sectors[req.sectorId]);
  }

  if (req.kind === 'ROUTE_CONTROL') {
    if (!Array.isArray(req.sectorIds) || req.sectorIds.length !== 2) return false;
    const [aId, bId] = req.sectorIds;
    const a = state.sectors[aId];
    const b = state.sectors[bId];
    return Boolean(a && b && a.neighbors.includes(bId));
  }

  if (req.kind === 'RETALIATION') {
    const target = state.teams[req.targetTeamId];
    if (!target) return false;
    if ((req.completedByTeamIds || []).length > 0) return true;
    const ownsSector = Object.values(state.sectors).some((s) => s.ownerTeamId === req.targetTeamId);
    const hasUsableHacker = (state.hackerOffers || []).some((h) => !h.op.requiresExtracting);
    const hackerCanSpawnInTime = req.expiresIn > config.market.hackerSpawnSeconds;
    return ownsSector || hasUsableHacker || hackerCanSpawnInTime;
  }

  return false;
}

export function isRequestReadyForTeam(req, state, teamId, config) {
  if (!req || !teamId || isRequestExpired(req, state.elapsed)) return false;

  if (req.kind === 'MINOR_TARGET') {
    const g = getSectorGarrison({ state, sectorId: req.sectorId, config });
    return g.ownerTeamId === teamId && g.power >= req.minPower;
  }

  if (req.kind === 'RICH_MINER') {
    const s = state.sectors[req.sectorId];
    return s?.ownerTeamId === teamId && s.hasMiner;
  }

  if (req.kind === 'ROUTE_CONTROL') {
    return req.sectorIds.every((id) => state.sectors[id]?.ownerTeamId === teamId);
  }

  if (req.kind === 'RETALIATION') {
    if (req.targetTeamId === teamId) return false;
    return (req.completedByTeamIds || []).includes(teamId);
  }

  return false;
}

export function markRetaliationCompleted({ requests, actorTeamId, victimTeamId, elapsed }) {
  if (!actorTeamId || !victimTeamId || actorTeamId === victimTeamId) return requests;
  return requests.map((req) => {
    if (req.kind !== 'RETALIATION' || req.targetTeamId !== victimTeamId) return req;
    if (isRequestExpired(req, elapsed)) return req;
    const existing = req.completedByTeamIds || [];
    if (existing.includes(actorTeamId)) return req;
    return { ...req, completedByTeamIds: [...existing, actorTeamId] };
  });
}

export function generateValidRequest({ state, world, config, idNum }) {
  const sectorList = Object.values(state.sectors);
  const teamIds = state.teamOrder;
  const existingSigs = new Set((state.requests || []).map(requestSignature));
  const [minL, maxL] = config.market.requestLifeRange;

  // Referência de poder e caixa alcançáveis pela média das equipes na sala
  const maxTeamTop2 = Math.max(
    2,
    ...teamIds.map((tid) => {
      const t = state.teams[tid];
      return [...t.roster]
        .map((h) => config.ranks[h.rank].power)
        .sort((a, b) => b - a)
        .slice(0, config.match.maxSectorGarrison)
        .reduce((a, b) => a + b, 0);
    })
  );

  const avgCredits =
    teamIds.reduce((sum, tid) => sum + state.teams[tid].credits, 0) / Math.max(1, teamIds.length);
  const avgIncome =
    teamIds.reduce((sum, tid) => sum + getTeamIncomeBreakdown({ state, teamId: tid, config }).totalIncome, 0) /
    Math.max(1, teamIds.length);

  const anyTeamAlreadyReady = (candidate) =>
    teamIds.some((tid) => isRequestReadyForTeam(candidate, state, tid, config));

  for (let attempt = 0; attempt < 26; attempt += 1) {
    const life = randInt(minL, maxL);
    const client = pick(world.clientHandles);
    const roll = Math.random();
    let candidate = null;

    if (roll < 0.34) {
      const target = pick(sectorList);
      const rawMin = target.tier >= 3 ? 4 : target.tier === 2 ? 2 : 1;
      const minPower = Math.min(rawMin, Math.max(2, maxTeamTop2));
      candidate = {
        id: `req_${idNum}`,
        kind: 'MINOR_TARGET',
        client,
        title: `Alvo Menor • ${target.name}`,
        desc: `Domine ${target.name} com Poder ${minPower}+ na guarnição.`,
        sectorId: target.id,
        minPower,
        reward: 110 + target.tier * 45 + minPower * 20,
        expiresIn: life,
        totalLife: life,
        expiresAt: state.elapsed + life,
      };
    } else if (roll < 0.62) {
      const rich = sectorList.filter((s) => s.tier >= 2 && !s.hasMiner);
      const pool = rich.length ? rich : sectorList.filter((s) => !s.hasMiner);
      if (pool.length) {
        const target = pick(pool);
        const estCost = config.sectorTiers[String(target.tier)].minerCost + config.territory.neutralCaptureCost;
        if (avgCredits + avgIncome * (life * 0.5) >= estCost) {
          candidate = {
            id: `req_${idNum}`,
            kind: 'RICH_MINER',
            client,
            title: `Extração • ${target.name}`,
            desc: `Controle ${target.name} com um Minerador ativo lá.`,
            sectorId: target.id,
            reward: 140 + target.tier * 55,
            expiresIn: life,
            totalLife: life,
            expiresAt: state.elapsed + life,
          };
        }
      }
    } else if (roll < 0.84) {
      const a = pick(sectorList);
      if (a.neighbors.length > 0) {
        const b = state.sectors[pick(a.neighbors)];
        if (b) {
          candidate = {
            id: `req_${idNum}`,
            kind: 'ROUTE_CONTROL',
            client,
            title: `Rota ${a.name} ↔ ${b.name}`,
            desc: `Mantenha os dois setores dominados ao mesmo tempo.`,
            sectorIds: [a.id, b.id],
            reward: 210 + (a.tier + b.tier) * 20,
            expiresIn: life,
            totalLife: life,
            expiresAt: state.elapsed + life,
          };
        }
      }
    } else {
      const teamsWithSectors = teamIds.filter((tid) => sectorList.some((s) => s.ownerTeamId === tid));
      const hasUsableHacker = (state.hackerOffers || []).some((h) => !h.op.requiresExtracting);
      const targetPool = teamsWithSectors.length ? teamsWithSectors : hasUsableHacker ? teamIds : [];
      if (targetPool.length) {
        const leaderId = [...targetPool].sort(
          (a, b) => getTeamProgressPercent({ state, teamId: b, config }) - getTeamProgressPercent({ state, teamId: a, config })
        )[0];
        const leader = state.teams[leaderId];
        candidate = {
          id: `req_${idNum}`,
          kind: 'RETALIATION',
          client,
          title: `Sabotar ${leader.codename}`,
          desc: `Envie um Hacker contra ${leader.codename} ou tome 1 setor dele.`,
          targetTeamId: leaderId,
          completedByTeamIds: [],
          reward: 240,
          expiresIn: life,
          totalLife: life,
          expiresAt: state.elapsed + life,
        };
      }
    }

    if (!candidate) continue;
    if (existingSigs.has(requestSignature(candidate))) continue;
    if (anyTeamAlreadyReady(candidate)) continue;
    if (!isRequestPossible(candidate, state, config)) continue;
    return candidate;
  }

  return null;
}

export function populateInitialRequests({ state, world, config }) {
  let next = state;
  const targetCount = config.market.initialRequests || 5;
  for (let i = 0; i < targetCount; i += 1) {
    const req = generateValidRequest({ state: next, world, config, idNum: next.nextReqId });
    if (!req) break;
    next = {
      ...next,
      requests: [...next.requests, req],
      nextReqId: next.nextReqId + 1,
    };
  }
  return next;
}
