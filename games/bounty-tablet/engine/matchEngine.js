import {
  clamp,
  pick,
  randInt,
  pickWeightedRank,
  formatClock,
  getHunterHireCost,
  getSquadPower,
  getSectorStationedHunters,
  getSectorOwnerPower,
  getCombatProfileByRatio,
  buildActiveSectors,
} from './utils';
import {
  createCodeMatchRound,
  createHexRound,
  createPopup,
  createSliderZone,
  createCipherMathRound,
  createTerritoryAttackModal,
  createHackerDefenseModal,
} from './minigames';
import {
  RIVAL_STATE,
  createInitialRivals,
  injureRosterUnits,
  tickRival,
  applyHackerOpToRival,
  getRivalProgressPercent,
} from './rivals';

export const STATUS = {
  RUNNING: 'RUNNING',
  EXTRACTING: 'EXTRACTING',
  WON: 'WON',
  LOST_RIVAL: 'LOST_RIVAL',
};

function addLog(logs, sec, message, severity = 'info') {
  return [
    { id: `${sec}-${logs.length}-${Math.random().toString(36).slice(2, 5)}`, ts: formatClock(sec), message, severity },
    ...logs,
  ].slice(0, 60);
}

export function getFirewallLevel(state) {
  return state.upgrades.includes('firewall_2') ? 2 : state.upgrades.includes('firewall_1') ? 1 : 0;
}

export function getIdleHunters(state) {
  return state.hunters.filter((h) => h.status === 'IDLE');
}

export function getPlayerMinerIncome(state, config) {
  const mult = state.upgrades.includes('collect_logistics') ? 1.4 : 1;
  const base = Object.values(state.sectors).reduce(
    (sum, s) => sum + (s.ownerId === 'player' && s.hasMiner ? config.sectorTiers[String(s.tier)].minerIncome : 0),
    0
  );
  return Math.round(base * mult);
}

export function getPlayerIncomeBreakdown(state, config) {
  const baseIncome = config.match.baseIncomePerSecond || 0;
  const minerIncome = getPlayerMinerIncome(state, config);
  return { baseIncome, minerIncome, totalIncome: baseIncome + minerIncome };
}

export function getProgressPercent(state, config) {
  if (state.status === STATUS.WON) return 100;
  let pct = 0;
  if (state.treasureLocked) pct += config.treasure.lockProgress;
  else if (state.treasureFound) pct += config.treasure.foundProgress;
  pct += state.completedPreps.length * config.treasure.prepProgressEach;
  return clamp(pct, 0, 90);
}

export function getObjective(state, config) {
  const extRival = state.rivals.find((r) => r.state === RIVAL_STATE.EXTRACTING);
  const tSector = state.sectors[state.treasureSectorId];
  if (state.status === STATUS.WON) return { tag: 'VITÓRIA', text: `Tesouro Maior extraído em ${tSector?.name}! Sua guilda venceu.`, tab: 'map' };
  if (state.status === STATUS.LOST_RIVAL) return { tag: 'DERROTA', text: `${state.winnerRival} extraiu o Tesouro Maior em ${tSector?.name} antes de você.`, tab: 'map' };
  if (extRival) {
    return {
      tag: `EMERGÊNCIA • ${extRival.codename.toUpperCase()} (${extRival.timer}s)`,
      text: `Invada ${tSector?.name} no Mapa OU contrate o Hacker EMP para parar ${extRival.codename}!`,
      tab: 'map',
    };
  }
  if (state.status === STATUS.EXTRACTING) return { tag: `EXTRAÇÃO (${state.extractionRemaining}s)`, text: `Defenda ${tSector?.name} e bloqueie Hackers até zerar!`, tab: 'map' };
  if (!state.treasureFound) return { tag: '1. LOCALIZAR TESOURO', text: 'Domine setores, instale mineradores e varra pistas (o Tesouro é o mesmo para todos).', tab: 'map' };
  if (!state.treasureLocked) return { tag: '2. TRAVAR COFRE', text: `Controle ${tSector?.name} e pague $${config.treasure.lockCost} para travar o cofre.`, tab: 'map' };
  if (state.completedPreps.length < config.treasure.prepTasks.length) {
    return { tag: `3. PREPARAR (${state.completedPreps.length}/3)`, text: `Controle ${tSector?.name} e use caçadores livres nos 3 preparos.`, tab: 'map' };
  }
  return { tag: '4. EXTRAIR TESOURO', text: `Controle ${tSector?.name} e pague $${config.treasure.extractionCost} (30s).`, tab: 'map' };
}

// ============================================================================
// SISTEMA DE PEDIDOS (VALIDAÇÃO ESTRITA DE EXPIRAÇÃO E POSSIBILIDADE)
// ============================================================================

export function isRequestExpired(req, elapsed) {
  if (!req) return true;
  if (typeof req.expiresAt === 'number' && elapsed >= req.expiresAt) return true;
  return (req.expiresIn ?? 0) <= 0;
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
    const rival = state.rivals.find((r) => r.id === req.rivalId);
    if (!rival) return false;
    if (req.completedByAction) return true;
    const rivalOwnsSector = Object.values(state.sectors).some((s) => s.ownerId === rival.id);
    const hasUsableHacker = state.hackerOffers.some((h) => !h.op.requiresExtracting);
    const hackerCanSpawnInTime = req.expiresIn > config.market.hackerSpawnSeconds;
    return rivalOwnsSector || hasUsableHacker || hackerCanSpawnInTime;
  }

  return false;
}

export function isRequestReady(req, state, config) {
  if (!req || isRequestExpired(req, state.elapsed)) return false;

  if (req.kind === 'MINOR_TARGET') {
    const s = state.sectors[req.sectorId];
    return (
      s?.ownerId === 'player' &&
      getSectorOwnerPower({ ownerId: 'player', sectorId: s.id, playerHunters: state.hunters, rivals: state.rivals, config }).power >= req.minPower
    );
  }
  if (req.kind === 'RICH_MINER') {
    const s = state.sectors[req.sectorId];
    return s?.ownerId === 'player' && s.hasMiner;
  }
  if (req.kind === 'ROUTE_CONTROL') {
    return req.sectorIds.every((id) => state.sectors[id]?.ownerId === 'player');
  }
  if (req.kind === 'RETALIATION') {
    return Boolean(req.completedByAction);
  }
  return false;
}

function requestSignature(req) {
  if (req.kind === 'ROUTE_CONTROL') return `ROUTE:${[...req.sectorIds].sort().join('--')}`;
  if (req.kind === 'RETALIATION') return `RET:${req.rivalId}`;
  return `${req.kind}:${req.sectorId}`;
}

function generateValidRequest({ stateLike, world, config, idNum }) {
  const { sectors, rivals, hunters, credits, hackerOffers, elapsed, requests } = stateLike;
  const sectorList = Object.values(sectors);
  const existingSigs = new Set((requests || []).map(requestSignature));
  const [minL, maxL] = config.market.requestLifeRange;
  const totalIncome = getPlayerIncomeBreakdown(stateLike, config).totalIncome;

  // Calcula poder alcançável de forma realista pelo jogador (top 2 caçadores + 1 promoção se couber no caixa)
  const top2Powers = [...hunters]
    .map((h) => config.ranks[h.rank].power)
    .sort((a, b) => b - a)
    .slice(0, config.match.maxSectorGarrison);
  const currentTop2 = top2Powers.reduce((sum, p) => sum + p, 0);
  const achievablePower = currentTop2 >= 4 || credits + totalIncome * 45 >= 350 ? Math.max(4, currentTop2) : Math.max(2, currentTop2);

  for (let attempt = 0; attempt < 24; attempt += 1) {
    const life = randInt(minL, maxL);
    const client = pick(world.clientHandles);
    const roll = Math.random();
    let candidate = null;

    if (roll < 0.34) {
      const target = pick(sectorList);
      const rawMin = target.tier >= 3 ? 4 : target.tier === 2 ? 2 : 1;
      const minPower = Math.min(rawMin, achievablePower);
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
        expiresAt: elapsed + life,
      };
    } else if (roll < 0.62) {
      const rich = sectorList.filter((s) => s.tier >= 2 && !(s.ownerId === 'player' && s.hasMiner));
      const pool = rich.length ? rich : sectorList.filter((s) => !(s.ownerId === 'player' && s.hasMiner));
      if (pool.length) {
        const target = pick(pool);
        const tierCost = config.sectorTiers[String(target.tier)].minerCost + config.territory.neutralCaptureCost;
        // Só gera se for financeiramente viável durante o tempo da tarefa
        if (credits + totalIncome * (life * 0.65) >= tierCost) {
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
            expiresAt: elapsed + life,
          };
        }
      }
    } else if (roll < 0.84) {
      // Precisa ter pelo menos 2 caçadores (ou dinheiro para recrutar) para segurar 2 setores
      if (hunters.length >= 2) {
        const a = pick(sectorList);
        if (a.neighbors.length > 0) {
          const b = sectors[pick(a.neighbors)];
          if (b && !(a.ownerId === 'player' && b.ownerId === 'player')) {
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
              expiresAt: elapsed + life,
            };
          }
        }
      }
    } else {
      // RETALIATION: só se houver rival com setor OU hacker utilizável na rede!
      const rivalsWithSectors = rivals.filter((r) => sectorList.some((s) => s.ownerId === r.id));
      const hasUsableHacker = (hackerOffers || []).some((h) => !h.op.requiresExtracting);
      const targetPool = rivalsWithSectors.length ? rivalsWithSectors : hasUsableHacker ? rivals : [];
      if (targetPool.length) {
        const targetRival = [...targetPool].sort(
          (a, b) => getRivalProgressPercent(b, config) - getRivalProgressPercent(a, config)
        )[0];
        candidate = {
          id: `req_${idNum}`,
          kind: 'RETALIATION',
          client,
          title: `Sabotar ${targetRival.codename}`,
          desc: `Contrate um Hacker contra ${targetRival.codename} ou tome 1 setor dele.`,
          rivalId: targetRival.id,
          completedByAction: false,
          reward: 240,
          expiresIn: life,
          totalLife: life,
          expiresAt: elapsed + life,
        };
      }
    }

    if (!candidate) continue;
    if (existingSigs.has(requestSignature(candidate))) continue;
    if (isRequestReady(candidate, stateLike, config)) continue;
    if (!isRequestPossible(candidate, stateLike, config)) continue;
    return candidate;
  }

  return null;
}

function generateHunterOffer({ config, world, idNum, forcedRank = null }) {
  const rank = forcedRank || pickWeightedRank(config.market.rankWeights);
  const info = config.ranks[rank];
  const [minL, maxL] = config.market.hunterLifeRange;
  const life = randInt(minL, maxL);
  const baseName = pick(world.hunterNames);
  return {
    id: `hof_${idNum}`,
    name: `${baseName}-${idNum}`,
    rank,
    power: info.power,
    actionSeconds: info.actionSeconds,
    baseCost: info.baseCost,
    expiresIn: life,
    totalLife: life,
  };
}

function generateHackerOffer({ config, world, idNum, forcedRank = null, isEmergencyEmp = false }) {
  const rank = forcedRank || pickWeightedRank(config.market.rankWeights);
  const spec = config.hackers.ranks.find((r) => r.rank === rank);
  const op = isEmergencyEmp
    ? spec.ops.find((o) => o.type === 'EMP')
    : pick(spec.ops.filter((o) => !o.requiresExtracting));
  const [minL, maxL] = config.market.hackerLifeRange;
  const life = isEmergencyEmp ? 34 : randInt(minL, maxL);

  return {
    id: `kof_${idNum}`,
    codename: isEmergencyEmp ? 'EMP-RESGATE' : `${pick(world.hackerNames)}-${idNum}`,
    rank,
    power: spec.power,
    cost: isEmergencyEmp ? config.hackers.emergencyEmpCost : spec.cost,
    op,
    isEmergencyEmp,
    expiresIn: life,
    totalLife: life,
  };
}

export function createInitialState({ config, world, rivalCount }) {
  const rc = rivalCount || config.match.defaultRivalCount;
  const sectors = buildActiveSectors({ allSectors: world.sectors, rivalCount: rc });
  const sectorIds = Object.keys(sectors);
  const treasureSectorId = pick(sectorIds);
  const rivals = createInitialRivals({ rivalProfiles: world.rivals, rivalCount: rc, world });

  const initialHunters = [
    { id: 'h_1', name: world.hunterNames[0], rank: 'C', status: 'IDLE', sectorId: null, taskId: null, injuryTimer: 0 },
    { id: 'h_2', name: world.hunterNames[1], rank: 'C', status: 'IDLE', sectorId: null, taskId: null, injuryTimer: 0 },
  ];

  const hunterOffers = [
    generateHunterOffer({ config, world, idNum: 1, forcedRank: 'C' }),
    generateHunterOffer({ config, world, idNum: 2, forcedRank: Math.random() < 0.7 ? 'B' : 'A' }),
  ];

  const hackerOffers = [
    generateHackerOffer({ config, world, idNum: 1, forcedRank: Math.random() < 0.65 ? 'C' : 'B' }),
  ];

  const baseState = {
    status: STATUS.RUNNING,
    rivalCount: rc,
    winnerRival: null,
    elapsed: 0,
    extractionRemaining: 0,

    credits: config.match.initialCredits,
    hunters: initialHunters,
    nextHunterId: 3,

    sectors,
    treasureSectorId,
    treasureRevealedToAll: false,
    treasureFound: false,
    treasureLocked: false,
    completedPreps: [],

    activeTasks: [],
    nextTaskId: 1,

    requests: [],
    hunterOffers,
    hackerOffers,
    nextReqId: 1,
    nextOfferId: 3,
    reqTick: 0,
    hunterOfferTick: 0,
    hackerOfferTick: 0,
    marketAlert: null,
    marketAlertTimer: 0,

    rivals,
    spywareCooldown: 0,

    upgrades: [],
    inventory: { medkit: 0, sector_shield: 0, auto_purge: 0 },

    activeModal: null,
    logs: [
      {
        id: 'init',
        ts: '00:00',
        message: `Caçada iniciada (${sectorIds.length} setores, ${rc} rival(is)). Todos disputam o MESMO Tesouro Maior no mapa!`,
        severity: 'info',
      },
    ],
  };

  // Gera pedidos iniciais já validados (sem duplicatas e 100% possíveis)
  for (let i = 0; i < config.market.initialRequests; i += 1) {
    const req = generateValidRequest({ stateLike: baseState, world, config, idNum: baseState.nextReqId });
    if (req) {
      baseState.requests.push(req);
      baseState.nextReqId += 1;
    }
  }

  return baseState;
}

function revealTreasureGlobally(state, message) {
  const tSec = state.sectors[state.treasureSectorId];
  return {
    ...state,
    treasureRevealedToAll: true,
    treasureFound: true,
    sectors: tSec
      ? { ...state.sectors, [state.treasureSectorId]: { ...tSec, scanStatus: 'CONFIRMED' } }
      : state.sectors,
    rivals: state.rivals.map((r) => ({
      ...r,
      treasureFound: true,
      scannedSectors: { ...r.scannedSectors, [state.treasureSectorId]: 'CONFIRMED' },
    })),
    marketAlert: message,
    marketAlertTimer: 7,
  };
}

function resolveModalFailure(state, config) {
  const m = state.activeModal;
  if (!m) return state;

  if (m.kind === 'TERRITORY_ATTACK') {
    const hasInf = state.upgrades.includes('infirmary');
    return {
      ...state,
      hunters: injureRosterUnits(state.hunters, m.hunterIds, config, hasInf),
      activeModal: null,
      logs: addLog(state.logs, state.elapsed, `Invasão em ${m.sectorName} falhou! Sua equipe voltou ferida.`, 'danger'),
    };
  }

  // HACKER_DEFENSE
  const steal = Math.min(state.credits, m.stealCredits);
  const interruptExtraction = state.status === STATUS.EXTRACTING && (m.hackerRank === 'S' || m.hackerRank === 'A');

  return {
    ...state,
    credits: state.credits - steal,
    status: interruptExtraction ? STATUS.RUNNING : state.status,
    extractionRemaining: interruptExtraction ? 0 : state.extractionRemaining,
    rivals: state.rivals.map((r) => (r.id === m.rivalId ? { ...r, credits: r.credits + steal } : r)),
    activeModal: null,
    logs: addLog(
      state.logs,
      state.elapsed,
      interruptExtraction
        ? `HACKER RANK ${m.hackerRank} (${m.rivalName}) CORTOU SUA EXTRAÇÃO e roubou $${steal}!`
        : `Hacker Rank ${m.hackerRank} (${m.rivalName}) roubou $${steal} para o caixa dele!`,
      'danger'
    ),
  };
}

function resolveModalSuccess(state, config) {
  const m = state.activeModal;
  if (!m) return state;

  if (m.kind === 'TERRITORY_ATTACK') {
    const s = state.sectors[m.sectorId];
    const salvage = config.territory.salvagePerEnemyPower * m.enemyPower;
    const garrisonIds = new Set(m.hunterIds.slice(0, config.match.maxSectorGarrison));
    const overflowIds = new Set(m.hunterIds.slice(config.match.maxSectorGarrison));

    const nextHunters = state.hunters.map((h) => {
      if (garrisonIds.has(h.id)) return { ...h, status: 'STATIONED', sectorId: m.sectorId, taskId: null };
      if (overflowIds.has(h.id)) return { ...h, status: 'IDLE', sectorId: null, taskId: null };
      return h;
    });

    const nextRivals = state.rivals.map((r) => {
      if (r.id !== m.rivalId) return r;
      const interrupted = m.sectorId === state.treasureSectorId && r.state === RIVAL_STATE.EXTRACTING;
      return {
        ...r,
        roster: injureRosterUnits(r.roster, m.enemyHunterIds, config, false),
        state: interrupted ? RIVAL_STATE.PREPARING : r.state,
        timer: interrupted ? 0 : r.timer,
      };
    });

    const nextRequests = state.requests.map((req) =>
      req.kind === 'RETALIATION' && req.rivalId === m.rivalId && !isRequestExpired(req, state.elapsed)
        ? { ...req, completedByAction: true }
        : req
    );

    const stoppedExtraction =
      m.sectorId === state.treasureSectorId &&
      state.rivals.some((r) => r.id === m.rivalId && r.state === RIVAL_STATE.EXTRACTING);

    return {
      ...state,
      credits: state.credits + salvage,
      hunters: nextHunters,
      rivals: nextRivals,
      requests: nextRequests,
      sectors: { ...state.sectors, [m.sectorId]: { ...s, ownerId: 'player', hasMiner: false, shieldSeconds: 0 } },
      activeModal: null,
      logs: addLog(
        state.logs,
        state.elapsed,
        stoppedExtraction
          ? `EXTRAÇÃO DE ${m.rivalName} INTERROMPIDA! Você tomou ${m.sectorName} (+$${salvage})!`
          : `CONQUISTA! ${m.sectorName} tomado de ${m.rivalName} (+$${salvage} de saque).`,
        'success'
      ),
    };
  }

  return {
    ...state,
    activeModal: null,
    logs: addLog(state.logs, state.elapsed, `Hacker Rank ${m.hackerRank} (${m.rivalName}) neutralizado!`, 'success'),
  };
}

function finishTask(state, task) {
  if (task.type === 'CAPTURE') {
    const s = state.sectors[task.sectorId];
    if (!s || s.ownerId !== null) {
      return {
        ...state,
        hunters: state.hunters.map((h) => (h.id === task.hunterId ? { ...h, status: 'IDLE', taskId: null } : h)),
        logs: addLog(state.logs, state.elapsed, `Captura em ${s?.name} cancelada — um rival chegou antes.`, 'warning'),
      };
    }
    return {
      ...state,
      hunters: state.hunters.map((h) =>
        h.id === task.hunterId ? { ...h, status: 'STATIONED', sectorId: s.id, taskId: null } : h
      ),
      sectors: { ...state.sectors, [s.id]: { ...s, ownerId: 'player' } },
      logs: addLog(state.logs, state.elapsed, `${s.name} dominado! Guarnição posicionada.`, 'success'),
    };
  }

  if (task.type === 'SCAN') {
    const s = state.sectors[task.sectorId];
    let result = 'NEGATIVE';
    if (s.id === state.treasureSectorId) result = 'CONFIRMED';
    else if (s.neighbors.includes(state.treasureSectorId)) result = 'RESIDUAL';
    const label =
      result === 'CONFIRMED'
        ? `TESOURO LOCALIZADO em ${s.name}!`
        : result === 'RESIDUAL'
        ? `Sinal Próximo em ${s.name}! Tesouro em um setor vizinho.`
        : `Setor ${s.name} vazio (vizinhos diretos descartados).`;
    return {
      ...state,
      treasureFound: state.treasureFound || result === 'CONFIRMED',
      marketAlert: label,
      marketAlertTimer: 6,
      sectors: { ...state.sectors, [s.id]: { ...s, scanStatus: result } },
      logs: addLog(state.logs, state.elapsed, `Pista: ${label}`, result === 'CONFIRMED' ? 'success' : result === 'RESIDUAL' ? 'warning' : 'info'),
    };
  }

  if (task.type === 'PREP') {
    return {
      ...state,
      hunters: state.hunters.map((h) => (h.id === task.hunterId ? { ...h, status: 'IDLE', taskId: null } : h)),
      completedPreps: state.completedPreps.includes(task.prepId) ? state.completedPreps : [...state.completedPreps, task.prepId],
      logs: addLog(state.logs, state.elapsed, `Preparo concluído: ${task.label} (+20%).`, 'success'),
    };
  }

  return state;
}

export function matchReducer(state, action) {
  const { type, payload = {}, config, world } = action;

  switch (type) {
    case 'RESET':
      return createInitialState({ config, world, rivalCount: payload.rivalCount ?? state?.rivalCount });

    case 'TICK': {
      if (state.status === STATUS.WON || state.status === STATUS.LOST_RIVAL) return state;
      const elapsed = state.elapsed + 1;
      const income = getPlayerIncomeBreakdown(state, config).totalIncome;

      const sectors = {};
      for (const [id, s] of Object.entries(state.sectors)) {
        sectors[id] = s.shieldSeconds > 0 ? { ...s, shieldSeconds: s.shieldSeconds - 1 } : s;
      }

      const hunters = state.hunters.map((h) => {
        if (h.status !== 'INJURED') return h;
        return h.injuryTimer <= 1 ? { ...h, status: 'IDLE', injuryTimer: 0 } : { ...h, injuryTimer: h.injuryTimer - 1 };
      });

      let next = {
        ...state,
        elapsed,
        credits: state.credits + income,
        sectors,
        hunters,
        spywareCooldown: Math.max(0, state.spywareCooldown - 1),
        marketAlertTimer: Math.max(0, state.marketAlertTimer - 1),
        marketAlert: state.marketAlertTimer <= 1 ? null : state.marketAlert,
      };

      // Extração do jogador
      if (next.status === STATUS.EXTRACTING) {
        if (next.sectors[next.treasureSectorId]?.ownerId !== 'player') {
          next = {
            ...next,
            status: STATUS.RUNNING,
            extractionRemaining: 0,
            logs: addLog(next.logs, elapsed, 'Você perdeu o setor do Tesouro! Extração interrompida.', 'danger'),
          };
        } else if (next.extractionRemaining <= 1) {
          return {
            ...next,
            extractionRemaining: 0,
            activeModal: null,
            status: STATUS.WON,
            logs: addLog(next.logs, elapsed, 'EXTRAÇÃO CONCLUÍDA! O Tesouro Maior é seu!', 'success'),
          };
        } else {
          next.extractionRemaining -= 1;
        }
      }

      // Modal ativo
      if (next.activeModal) {
        if (next.activeModal.remainingSeconds <= 1) next = resolveModalFailure(next, config);
        else next = { ...next, activeModal: { ...next.activeModal, remainingSeconds: next.activeModal.remainingSeconds - 1 } };
      }

      // Tarefas ativas do jogador
      const running = [];
      const done = [];
      for (const t of next.activeTasks) {
        if (t.remaining <= 1) done.push(t);
        else running.push({ ...t, remaining: t.remaining - 1 });
      }
      next = { ...next, activeTasks: running };
      for (const t of done) next = finishTask(next, t);

      // Rotação da Rede Compartilhada (Caçadores e Hackers)
      let hunterOffers = next.hunterOffers.map((o) => ({ ...o, expiresIn: o.expiresIn - 1 })).filter((o) => o.expiresIn > 0);
      let hackerOffers = next.hackerOffers.map((o) => ({ ...o, expiresIn: o.expiresIn - 1 })).filter((o) => o.expiresIn > 0);
      let { nextReqId, nextOfferId, reqTick, hunterOfferTick, hackerOfferTick } = next;

      hunterOfferTick += 1;
      if (hunterOfferTick >= config.market.hunterSpawnSeconds) {
        hunterOfferTick = 0;
        if (hunterOffers.length < config.market.maxLiveHunters) {
          const fresh = generateHunterOffer({ config, world, idNum: nextOfferId });
          hunterOffers.push(fresh);
          nextOfferId += 1;
          if (fresh.rank === 'A' || fresh.rank === 'S') {
            next.marketAlert = `Novo Caçador Rank ${fresh.rank} (${fresh.name}) disponível na Rede!`;
            next.marketAlertTimer = 5;
            next.logs = addLog(next.logs, elapsed, next.marketAlert, 'warning');
          }
        }
      }

      hackerOfferTick += 1;
      if (hackerOfferTick >= config.market.hackerSpawnSeconds) {
        hackerOfferTick = 0;
        if (hackerOffers.length < config.market.maxLiveHackers) {
          const fresh = generateHackerOffer({ config, world, idNum: nextOfferId });
          hackerOffers.push(fresh);
          nextOfferId += 1;
          if (fresh.rank === 'A' || fresh.rank === 'S') {
            next.marketAlert = `Novo Hacker Rank ${fresh.rank} (${fresh.codename}) online na Rede!`;
            next.marketAlertTimer = 5;
            next.logs = addLog(next.logs, elapsed, next.marketAlert, 'warning');
          }
        }
      }

      next = { ...next, hunterOffers, hackerOffers, nextOfferId, hunterOfferTick, hackerOfferTick };

      // Turno dos Rivais (mesmo Tesouro Maior + mesma Rede compartilhada!)
      const playerPct = getProgressPercent(next, config);
      let updatedSectors = next.sectors;
      let updatedHunterOffers = next.hunterOffers;
      let updatedHackerOffers = next.hackerOffers;
      let rivalsList = [...next.rivals];
      let modalBusy = Boolean(next.activeModal);
      let incomingHackerStrike = null;
      const incomingSectorInvasions = [];
      let winner = null;
      let anyExtractingNow = false;
      let revealTreasureFlag = false;
      let revealMsg = null;

      for (let i = 0; i < rivalsList.length; i += 1) {
        const rival = rivalsList[i];
        const profile = world.rivals.find((p) => p.id === rival.id);
        const step = tickRival({
          rival,
          allRivals: rivalsList,
          profile,
          sectors: updatedSectors,
          treasureSectorId: next.treasureSectorId,
          treasureRevealedToAll: next.treasureRevealedToAll || revealTreasureFlag,
          playerHunters: next.hunters,
          playerProgressPercent: playerPct,
          playerIsExtracting: next.status === STATUS.EXTRACTING,
          hunterOffers: updatedHunterOffers,
          hackerOffers: updatedHackerOffers,
          config,
          canTriggerModal: !modalBusy,
        });

        rivalsList[i] = step.rival;
        updatedSectors = step.sectors;
        updatedHunterOffers = step.hunterOffers;
        updatedHackerOffers = step.hackerOffers;
        if (step.rival.state === RIVAL_STATE.EXTRACTING) anyExtractingNow = true;
        if (step.revealedTreasureNow) {
          revealTreasureFlag = true;
          revealMsg = `${step.rival.codename} revelou o Cofre do Tesouro em ${updatedSectors[next.treasureSectorId]?.name}!`;
        }

        // Aplica patches de confrontos Bot vs Bot (combate e Hackers)
        for (const [patchedId, patchObj] of Object.entries(step.otherRivalPatches)) {
          const idx = rivalsList.findIndex((r) => r.id === patchedId);
          if (idx >= 0) rivalsList[idx] = { ...rivalsList[idx], ...patchObj };
        }

        for (const ev of step.events) {
          next.logs = addLog(next.logs, elapsed, ev.message, ev.severity);
          if (ev.marketAlert) {
            next.marketAlert = ev.marketAlert;
            next.marketAlertTimer = 6;
          }
        }
        if (step.won && !winner) winner = step.rival.codename;
        if (step.strike) {
          if (step.strike.kind === 'SECTOR_INVASION') {
            incomingSectorInvasions.push(step.strike);
          } else if (step.strike.kind === 'HACKER' && !modalBusy) {
            incomingHackerStrike = step.strike;
            modalBusy = true;
          }
        }
      }

      if (anyExtractingNow && !updatedHackerOffers.some((h) => h.isEmergencyEmp)) {
        const emp = generateHackerOffer({ config, world, idNum: next.nextOfferId, forcedRank: 'S', isEmergencyEmp: true });
        updatedHackerOffers = [emp, ...updatedHackerOffers];
        next.nextOfferId += 1;
      }

      next = {
        ...next,
        rivals: rivalsList,
        sectors: updatedSectors,
        hunterOffers: updatedHunterOffers,
        hackerOffers: updatedHackerOffers,
      };

      if (revealTreasureFlag && !next.treasureRevealedToAll) {
        next = revealTreasureGlobally(next, revealMsg);
      }

      if (winner) {
        return { ...next, status: STATUS.LOST_RIVAL, winnerRival: winner, activeModal: null };
      }

      // Atualiza Pedidos DEPOIS dos bots (recalcula expiresIn por expiresAt absoluto e remove expirados/impossíveis!)
      let requests = next.requests
        .map((r) => ({ ...r, expiresIn: Math.max(0, r.expiresAt - elapsed) }))
        .filter((r) => r.expiresIn > 0 && isRequestPossible(r, next, config));

      reqTick += 1;
      if (reqTick >= config.market.requestSpawnSeconds) {
        reqTick = 0;
        if (requests.length < config.market.maxLiveRequests) {
          const created = generateValidRequest({
            stateLike: { ...next, requests },
            world,
            config,
            idNum: nextReqId,
          });
          if (created) {
            requests.push(created);
            nextReqId += 1;
          }
        }
      }
      next = { ...next, requests, nextReqId, reqTick };

      // 1. Resolver invasões de setores do jogador AUTOMATICAMENTE por poder (SEM minigame!)
      for (const inv of incomingSectorInvasions) {
        const sec = next.sectors[inv.sectorId];
        if (!sec || sec.ownerId !== 'player') continue;

        if (sec.shieldSeconds > 0) {
          const msg = `ESCUDO bloqueou ${inv.attackerRival.codename} em ${sec.name}!`;
          next.logs = addLog(next.logs, elapsed, msg, 'success');
          next.marketAlert = msg;
          next.marketAlertTimer = 5;
          continue;
        }

        const defenders = getSectorStationedHunters(next.hunters, sec.id);
        const defPower = Math.max(1, getSquadPower(defenders, config));
        const combat = getCombatProfileByRatio({ yourPower: inv.attackPower, enemyPower: defPower });
        const hasTactical = next.upgrades.includes('tactical_training');
        const rivalWinChance = clamp(combat.botWinChance - (hasTactical ? 0.1 : 0), 0.05, 0.95);
        const attackerIds = inv.attackerHunterIds || [];

        if (Math.random() < rivalWinChance) {
          // Rival venceu a invasão automática
          const hasInf = next.upgrades.includes('infirmary');
          const steal = Math.min(next.credits, config.territory.defenseFailStealPerEnemyPower * inv.attackPower);
          const garrisonIds = new Set(attackerIds.slice(0, config.match.maxSectorGarrison));
          next = {
            ...next,
            credits: next.credits - steal,
            hunters: injureRosterUnits(next.hunters, defenders.map((d) => d.id), config, hasInf),
            rivals: next.rivals.map((r) =>
              r.id === inv.attackerRival.id
                ? {
                    ...r,
                    credits: r.credits + steal,
                    roster: r.roster.map((u) => (garrisonIds.has(u.id) ? { ...u, status: 'STATIONED', sectorId: sec.id } : u)),
                  }
                : r
            ),
            sectors: {
              ...next.sectors,
              [sec.id]: { ...sec, ownerId: inv.attackerRival.id, hasMiner: false, shieldSeconds: 0 },
            },
          };
          const msg = `SETOR PERDIDO! ${inv.attackerRival.codename} (P${inv.attackPower}) tomou ${sec.name} (P${defPower}) e roubou $${steal}!`;
          next.logs = addLog(next.logs, elapsed, msg, 'danger');
          next.marketAlert = msg;
          next.marketAlertTimer = 6;
        } else {
          // Sua guarnição defendeu automaticamente!
          next = {
            ...next,
            rivals: next.rivals.map((r) =>
              r.id === inv.attackerRival.id
                ? { ...r, roster: injureRosterUnits(r.roster, attackerIds, config, false) }
                : r
            ),
          };
          const msg = `DEFESA AUTOMÁTICA! Guarnição (P${defPower}) repeliu ${inv.attackerRival.codename} (P${inv.attackPower}) em ${sec.name}!`;
          next.logs = addLog(next.logs, elapsed, msg, 'success');
          next.marketAlert = msg;
          next.marketAlertTimer = 5;
        }
      }

      // 2. Resolver ataque de HACKER contra o jogador (abre minigame aleatório)
      if (incomingHackerStrike && !next.activeModal) {
        const fw = getFirewallLevel(next);
        const blockChance = fw === 2 ? 0.4 : fw === 1 ? 0.2 : 0;
        const listing = incomingHackerStrike.hackerListing;
        if (Math.random() < blockChance) {
          next.logs = addLog(next.logs, elapsed, `FIREWALL NÍV.${fw} bloqueou ${listing.codename} [${listing.rank}] (${incomingHackerStrike.attackerRival.codename})!`, 'success');
        } else {
          const spec = config.hackers.ranks.find((h) => h.rank === listing.rank);
          next.activeModal = createHackerDefenseModal({
            attackerRival: incomingHackerStrike.attackerRival,
            hackerListing: listing,
            hackerSpec: spec,
            firewallLevel: fw,
          });
          next.logs = addLog(next.logs, elapsed, `ATAQUE HACKER! ${incomingHackerStrike.attackerRival.codename} enviou ${listing.codename} [${listing.rank}]!`, 'danger');
        }
      }

      return next;
    }

    // --- EQUIPE & MERCADO COMPARTILHADO ---

    case 'HIRE_HUNTER_OFFER': {
      const offer = state.hunterOffers.find((o) => o.id === payload.offerId && o.expiresIn > 0);
      if (!offer) return state;
      if (getIdleHunters(state).length >= config.match.maxIdleHunters) return state;
      const cost = getHunterHireCost({ rank: offer.rank, totalHunters: state.hunters.length, config });
      if (state.credits < cost) return state;

      const newHunter = {
        id: `h_${state.nextHunterId}`,
        name: offer.name,
        rank: offer.rank,
        status: 'IDLE',
        sectorId: null,
        taskId: null,
        injuryTimer: 0,
      };
      return {
        ...state,
        credits: state.credits - cost,
        hunters: [...state.hunters, newHunter],
        hunterOffers: state.hunterOffers.filter((o) => o.id !== offer.id),
        nextHunterId: state.nextHunterId + 1,
        marketAlert: `Você recrutou ${newHunter.name} [Rank ${offer.rank}]!`,
        marketAlertTimer: 3,
        logs: addLog(state.logs, state.elapsed, `Recrutado da Rede: ${newHunter.name} [Rank ${offer.rank}, Poder ${offer.power}] por $${cost}.`, 'success'),
      };
    }

    case 'HIRE_HACKER_OFFER': {
      const offer = state.hackerOffers.find((o) => o.id === payload.offerId && o.expiresIn > 0);
      const rival = state.rivals.find((r) => r.id === payload.rivalId);
      if (!offer || !rival) return state;
      if (offer.op.requiresExtracting && rival.state !== RIVAL_STATE.EXTRACTING) return state;
      if (state.credits < offer.cost) return state;

      const res = applyHackerOpToRival({ rival, op: offer.op });
      const nextRequests = state.requests.map((req) =>
        req.kind === 'RETALIATION' && req.rivalId === rival.id && !isRequestExpired(req, state.elapsed)
          ? { ...req, completedByAction: true }
          : req
      );

      return {
        ...state,
        credits: state.credits - offer.cost + res.stolen,
        rivals: state.rivals.map((r) => (r.id === rival.id ? res.rival : r)),
        hackerOffers: state.hackerOffers.filter((o) => o.id !== offer.id),
        requests: nextRequests,
        marketAlert: `${offer.codename} [${offer.rank}] executou ${offer.op.label} em ${rival.codename}!`,
        marketAlertTimer: 4,
        logs: addLog(state.logs, state.elapsed, `[Hacker ${offer.codename} • ${offer.rank}] ${res.message} (-$${offer.cost})`, 'success'),
      };
    }

    case 'PROMOTE_HUNTER': {
      const h = state.hunters.find((x) => x.id === payload.hunterId);
      if (!h || h.status === 'INJURED' || h.status === 'BUSY') return state;
      const nextRank = config.ranks[h.rank].nextRank;
      if (!nextRank) return state;
      const cost = config.ranks[nextRank].promoteCost;
      if (state.credits < cost) return state;

      return {
        ...state,
        credits: state.credits - cost,
        hunters: state.hunters.map((x) => (x.id === h.id ? { ...x, rank: nextRank } : x)),
        logs: addLog(state.logs, state.elapsed, `${h.name} promovido para Rank ${nextRank} (-$${cost})!`, 'success'),
      };
    }

    case 'DISMISS_HUNTER': {
      const h = state.hunters.find((x) => x.id === payload.hunterId);
      if (!h || h.status !== 'IDLE' || state.hunters.length <= 1) return state;
      const refund = Math.round((config.ranks[h.rank].baseCost * config.match.dismissRefundPercent) / 100);
      return {
        ...state,
        credits: state.credits + refund,
        hunters: state.hunters.filter((x) => x.id !== h.id),
        logs: addLog(state.logs, state.elapsed, `${h.name} dispensado (+$${refund}).`, 'info'),
      };
    }

    case 'HEAL_HUNTER': {
      if ((state.inventory.medkit || 0) <= 0) return state;
      const h = state.hunters.find((x) => x.id === payload.hunterId && x.status === 'INJURED');
      if (!h) return state;
      return {
        ...state,
        inventory: { ...state.inventory, medkit: state.inventory.medkit - 1 },
        hunters: state.hunters.map((x) => (x.id === h.id ? { ...x, status: 'IDLE', injuryTimer: 0 } : x)),
        logs: addLog(state.logs, state.elapsed, `Kit Médico usado em ${h.name}!`, 'success'),
      };
    }

    // --- MAPA E TERRITÓRIO ---

    case 'CAPTURE_NEUTRAL': {
      const { sectorId, hunterId } = payload;
      const s = state.sectors[sectorId];
      const h = state.hunters.find((x) => x.id === hunterId && x.status === 'IDLE');
      if (!s || s.ownerId !== null || !h) return state;
      if (state.activeTasks.some((t) => t.type === 'CAPTURE' && t.sectorId === sectorId)) return state;
      if (state.credits < config.territory.neutralCaptureCost) return state;

      const sec = config.ranks[h.rank].actionSeconds;
      const taskId = `t_${state.nextTaskId}`;
      return {
        ...state,
        credits: state.credits - config.territory.neutralCaptureCost,
        hunters: state.hunters.map((x) => (x.id === h.id ? { ...x, status: 'BUSY', taskId } : x)),
        activeTasks: [...state.activeTasks, { id: taskId, type: 'CAPTURE', label: `Dominar ${s.name}`, sectorId, hunterId: h.id, remaining: sec }],
        nextTaskId: state.nextTaskId + 1,
        logs: addLog(state.logs, state.elapsed, `${h.name} [${h.rank}] enviado para dominar ${s.name} (${sec}s).`),
      };
    }

    case 'REINFORCE_SECTOR': {
      const { sectorId, hunterId } = payload;
      const s = state.sectors[sectorId];
      const h = state.hunters.find((x) => x.id === hunterId && x.status === 'IDLE');
      const stationed = getSectorStationedHunters(state.hunters, sectorId);
      if (!s || s.ownerId !== 'player' || !h || stationed.length >= config.match.maxSectorGarrison) return state;

      return {
        ...state,
        hunters: state.hunters.map((x) => (x.id === h.id ? { ...x, status: 'STATIONED', sectorId } : x)),
        logs: addLog(state.logs, state.elapsed, `${h.name} [${h.rank}] reforçou ${s.name}!`, 'success'),
      };
    }

    case 'RECALL_HUNTER': {
      const h = state.hunters.find((x) => x.id === payload.hunterId && x.status === 'STATIONED');
      if (!h) return state;
      const sId = h.sectorId;
      const left = getSectorStationedHunters(state.hunters, sId).filter((x) => x.id !== h.id);
      const abandoned = left.length === 0;

      return {
        ...state,
        hunters: state.hunters.map((x) => (x.id === h.id ? { ...x, status: 'IDLE', sectorId: null } : x)),
        sectors: abandoned
          ? { ...state.sectors, [sId]: { ...state.sectors[sId], ownerId: null, hasMiner: false, shieldSeconds: 0 } }
          : state.sectors,
        logs: addLog(
          state.logs,
          state.elapsed,
          abandoned ? `${h.name} recuou. ${state.sectors[sId].name} ficou neutro.` : `${h.name} retornou à Base.`,
          abandoned ? 'warning' : 'info'
        ),
      };
    }

    case 'ATTACK_RIVAL_SECTOR': {
      if (state.activeModal) return state;
      const { sectorId, hunterIds } = payload;
      const s = state.sectors[sectorId];
      if (!s || !s.ownerId || s.ownerId === 'player' || !hunterIds?.length) return state;
      if (state.credits < config.territory.rivalInvasionCost) return state;

      const squad = state.hunters.filter((h) => hunterIds.includes(h.id) && h.status === 'IDLE');
      if (squad.length === 0) return state;

      const rival = state.rivals.find((r) => r.id === s.ownerId);
      const defenders = rival ? getSectorStationedHunters(rival.roster, s.id) : [];
      const enemyPower = Math.max(1, getSquadPower(defenders, config));
      const yourPower = getSquadPower(squad, config);
      const bonusSec = state.upgrades.includes('tactical_training') ? 2 : 0;

      return {
        ...state,
        credits: state.credits - config.territory.rivalInvasionCost,
        activeModal: createTerritoryAttackModal({
          sector: s,
          hunterIds: squad.map((h) => h.id),
          enemyHunterIds: defenders.map((d) => d.id),
          yourPower,
          enemyPower,
          rivalId: s.ownerId,
          rivalName: rival ? rival.codename : 'Rival',
          bonusSeconds: bonusSec,
        }),
      };
    }

    case 'INSTALL_MINER': {
      const s = state.sectors[payload.sectorId];
      if (!s || s.ownerId !== 'player' || s.hasMiner) return state;
      const tier = config.sectorTiers[String(s.tier)];
      if (state.credits < tier.minerCost) return state;
      return {
        ...state,
        credits: state.credits - tier.minerCost,
        sectors: { ...state.sectors, [s.id]: { ...s, hasMiner: true } },
        logs: addLog(state.logs, state.elapsed, `Minerador (+$${tier.minerIncome}/s) instalado em ${s.name}!`, 'success'),
      };
    }

    case 'APPLY_SHIELD': {
      const s = state.sectors[payload.sectorId];
      if (!s || s.ownerId !== 'player' || (state.inventory.sector_shield || 0) <= 0) return state;
      return {
        ...state,
        inventory: { ...state.inventory, sector_shield: state.inventory.sector_shield - 1 },
        sectors: { ...state.sectors, [s.id]: { ...s, shieldSeconds: config.territory.shieldDurationSeconds } },
        logs: addLog(state.logs, state.elapsed, `Escudo 60s ativado em ${s.name}!`, 'success'),
      };
    }

    // --- TESOURO MAIOR ---

    case 'SCAN_SECTOR': {
      const s = state.sectors[payload.sectorId];
      if (!s || state.treasureFound || s.ownerId !== 'player' || s.scanStatus !== 'UNKNOWN') return state;
      if (state.activeTasks.some((t) => t.type === 'SCAN' && t.sectorId === s.id)) return state;
      if (state.credits < config.territory.scanCost) return state;
      const stationed = getSectorStationedHunters(state.hunters, s.id);
      if (stationed.length === 0) return state;

      const fastest = Math.min(...stationed.map((h) => config.ranks[h.rank].actionSeconds));
      const sec = Math.max(1, fastest - (state.upgrades.includes('fast_scan') ? 2 : 0));
      const taskId = `t_${state.nextTaskId}`;
      return {
        ...state,
        credits: state.credits - config.territory.scanCost,
        activeTasks: [...state.activeTasks, { id: taskId, type: 'SCAN', label: `Varrer ${s.name}`, sectorId: s.id, remaining: sec }],
        nextTaskId: state.nextTaskId + 1,
        logs: addLog(state.logs, state.elapsed, `Varrendo ${s.name} (-$${config.territory.scanCost}, ${sec}s).`),
      };
    }

    case 'LOCK_TREASURE': {
      if (!state.treasureFound || state.treasureLocked) return state;
      const tSec = state.sectors[state.treasureSectorId];
      if (tSec?.ownerId !== 'player' || state.credits < config.treasure.lockCost) return state;
      const lockedState = {
        ...state,
        credits: state.credits - config.treasure.lockCost,
        treasureLocked: true,
        logs: addLog(state.logs, state.elapsed, `Cofre travado em ${tSec.name} (-$${config.treasure.lockCost})! Rivais detectaram o sinal!`, 'success'),
      };
      return revealTreasureGlobally(lockedState, `Sinal do Cofre em ${tSec.name} detectado por todas as equipes!`);
    }

    case 'START_PREP': {
      const { prepId, hunterId } = payload;
      if (!state.treasureLocked || state.completedPreps.includes(prepId)) return state;
      if (state.sectors[state.treasureSectorId]?.ownerId !== 'player') return state;
      if (state.activeTasks.some((t) => t.type === 'PREP' && t.prepId === prepId)) return state;
      const prep = config.treasure.prepTasks.find((p) => p.id === prepId);
      const h = state.hunters.find((x) => x.id === hunterId && x.status === 'IDLE');
      if (!prep || !h || state.credits < prep.cost) return state;
      const cut = h.rank === 'S' ? 5 : h.rank === 'A' ? 4 : h.rank === 'B' ? 2 : 0;
      const sec = Math.max(3, prep.baseSeconds - cut);
      const taskId = `t_${state.nextTaskId}`;
      return {
        ...state,
        credits: state.credits - prep.cost,
        hunters: state.hunters.map((x) => (x.id === h.id ? { ...x, status: 'BUSY', taskId } : x)),
        activeTasks: [...state.activeTasks, { id: taskId, type: 'PREP', prepId, label: prep.name, hunterId: h.id, remaining: sec }],
        nextTaskId: state.nextTaskId + 1,
        logs: addLog(state.logs, state.elapsed, `${h.name} iniciou "${prep.name}" (-$${prep.cost}, ${sec}s).`),
      };
    }

    case 'START_EXTRACTION': {
      if (state.status !== STATUS.RUNNING || !state.treasureLocked) return state;
      if (state.completedPreps.length < config.treasure.prepTasks.length) return state;
      if (state.sectors[state.treasureSectorId]?.ownerId !== 'player' || state.credits < config.treasure.extractionCost) return state;
      return {
        ...state,
        credits: state.credits - config.treasure.extractionCost,
        status: STATUS.EXTRACTING,
        extractionRemaining: config.match.extractionSeconds,
        logs: addLog(state.logs, state.elapsed, `EXTRAÇÃO INICIADA (-$${config.treasure.extractionCost})! Segure ${state.sectors[state.treasureSectorId]?.name} por 30s!`, 'warning'),
      };
    }

    // --- PEDIDOS, SPYWARE, EQUIPAMENTOS ---

    case 'CLAIM_REQUEST': {
      // Remove qualquer pedido já expirado no mesmo ato + valida expiração absoluta e condição atual!
      const liveRequests = state.requests.filter((r) => !isRequestExpired(r, state.elapsed));
      const req = liveRequests.find((r) => r.id === payload.requestId);
      if (!req || !isRequestReady(req, state, config)) {
        return { ...state, requests: liveRequests };
      }
      return {
        ...state,
        credits: state.credits + req.reward,
        requests: liveRequests.filter((r) => r.id !== req.id),
        logs: addLog(state.logs, state.elapsed, `Pedido entregue: "${req.title}" (+$${req.reward})!`, 'success'),
      };
    }

    case 'HIRE_SPYWARE': {
      const rival = state.rivals.find((r) => r.id === payload.rivalId);
      if (!rival || state.spywareCooldown > 0 || state.credits < config.hackers.spywareCost) return state;
      return {
        ...state,
        credits: state.credits - config.hackers.spywareCost,
        spywareCooldown: config.hackers.spywareCooldown,
        rivals: state.rivals.map((r) => (r.id === rival.id ? { ...r, spywareSeconds: config.hackers.spywareSeconds } : r)),
        logs: addLog(state.logs, state.elapsed, `Spyware instalado em ${rival.codename} (${config.hackers.spywareSeconds}s).`, 'success'),
      };
    }

    case 'BUY_CONSUMABLE': {
      const item = config.consumables.find((c) => c.id === payload.id);
      if (!item || state.credits < item.cost) return state;
      const cur = state.inventory[item.id] || 0;
      if (cur >= item.maxStack) return state;
      return {
        ...state,
        credits: state.credits - item.cost,
        inventory: { ...state.inventory, [item.id]: cur + 1 },
        logs: addLog(state.logs, state.elapsed, `Equipamento: ${item.name} (${cur + 1}/${item.maxStack}).`, 'success'),
      };
    }

    case 'BUY_UPGRADE': {
      const up = config.upgrades.find((u) => u.id === payload.id);
      if (!up || state.upgrades.includes(up.id) || state.credits < up.cost) return state;
      if (up.requires && !state.upgrades.includes(up.requires)) return state;
      return {
        ...state,
        credits: state.credits - up.cost,
        upgrades: [...state.upgrades, up.id],
        logs: addLog(state.logs, state.elapsed, `Upgrade: ${up.name} (-$${up.cost}).`, 'success'),
      };
    }

    // --- MINIGAME MODAL ---

    case 'USE_AUTO_PURGE': {
      if (state.activeModal?.kind !== 'HACKER_DEFENSE' || (state.inventory.auto_purge || 0) <= 0) return state;
      return {
        ...state,
        inventory: { ...state.inventory, auto_purge: state.inventory.auto_purge - 1 },
        activeModal: null,
        logs: addLog(state.logs, state.elapsed, `AUTO-PURGE neutralizou ${state.activeModal.rivalName}!`, 'success'),
      };
    }

    case 'MODAL_ANSWER': {
      const m = state.activeModal;
      if (!m) return state;
      const { value } = payload;
      const pen = m.wrongPenalty || 1;

      if (m.mode === 'POPUPS') {
        if (value === '__FAKE__') {
          if (m.popups.length >= m.maxPopups) {
            const leftSec = m.remainingSeconds - pen;
            if (leftSec <= 0) return resolveModalFailure(state, config);
            return {
              ...state,
              activeModal: { ...m, remainingSeconds: leftSec, lastError: `ARMADILHA! Botão falso (-${pen}s). Clique no [X]!` },
            };
          }
          return {
            ...state,
            activeModal: {
              ...m,
              popups: [...m.popups, createPopup(m.popups.length + 1)],
              lastError: 'ARMADILHA! Botão falso abriu +1 janela. Use o [X] no canto!',
            },
          };
        }
        const left = m.popups.filter((p) => p.id !== value);
        return left.length === 0
          ? resolveModalSuccess(state, config)
          : { ...state, activeModal: { ...m, popups: left, lastError: null } };
      }

      let wrong = false;
      let wrongMsg = `Erro! -${pen}s`;
      let done = false;
      let nextModal = m;

      if (m.mode === 'SEQUENCE') {
        if (value !== m.nextExpected) wrong = true;
        else if (m.nextExpected >= m.nodes.length) done = true;
        else nextModal = { ...m, nextExpected: m.nextExpected + 1, lastError: null };
      } else if (m.mode === 'CHAIN') {
        if (value !== m.sequence[m.currentIndex]) wrong = true;
        else if (m.currentIndex + 1 >= m.sequence.length) done = true;
        else nextModal = { ...m, currentIndex: m.currentIndex + 1, lastError: null };
      } else if (m.mode === 'HEX') {
        if (!m.options.find((o) => o.id === value)?.isIntruder) wrong = true;
        else if ((m.round || 1) >= (m.totalRounds || 1)) done = true;
        else nextModal = { ...m, round: (m.round || 1) + 1, ...createHexRound(m.optionCount || 4, m.hardHex !== false), lastError: null };
      } else if (m.mode === 'CODEMATCH') {
        if (value !== m.targetCode) wrong = true;
        else if (m.round >= m.totalRounds) done = true;
        else nextModal = { ...m, round: m.round + 1, ...createCodeMatchRound(m.gridSize || 9, m.similarity ?? 0.5), lastError: null };
      } else if (m.mode === 'SLIDER_SYNC') {
        const pos = Number(value);
        const inside = pos >= m.zoneStart && pos <= m.zoneStart + m.zoneWidth;
        if (!inside) {
          wrong = true;
          wrongMsg = `Fora da zona de frequência! -${pen}s`;
        } else if (m.locksDone + 1 >= m.locksTarget) {
          done = true;
        } else {
          nextModal = {
            ...m,
            locksDone: m.locksDone + 1,
            zoneStart: createSliderZone(m.zoneWidth, m.zoneStart),
            lastError: null,
          };
        }
      } else if (m.mode === 'WIRE_CUT') {
        const w = m.wires.find((x) => x.id === value);
        if (!w || w.cut) return state;
        if (!w.shouldCut) {
          wrong = true;
          wrongMsg = `Cabo errado (${w.slot})! -${pen}s`;
        } else {
          const updatedWires = m.wires.map((x) => (x.id === value ? { ...x, cut: true } : x));
          const allTargetsCut = updatedWires.every((x) => !x.shouldCut || x.cut);
          if (allTargetsCut) done = true;
          else nextModal = { ...m, wires: updatedWires, lastError: null };
        }
      } else if (m.mode === 'CIPHER_MATH') {
        const chip = m.chips.find((c) => c.id === value);
        if (!chip) return state;
        const already = m.selectedIds.includes(value);
        const nextSel = already ? m.selectedIds.filter((id) => id !== value) : [...m.selectedIds, value];
        const sum = m.chips.filter((c) => nextSel.includes(c.id)).reduce((acc, c) => acc + c.value, 0);

        if (sum === m.targetSum) {
          if ((m.round || 1) >= (m.totalRounds || 1)) done = true;
          else nextModal = { ...m, round: (m.round || 1) + 1, ...createCipherMathRound(m.chipCount, m.solutionSize), lastError: null };
        } else if (sum > m.targetSum) {
          wrong = true;
          wrongMsg = `Soma ${sum} passou de ${m.targetSum}! -${pen}s`;
          nextModal = { ...m, selectedIds: [] };
        } else {
          nextModal = { ...m, selectedIds: nextSel, lastError: null };
        }
      } else if (m.mode === 'PATTERN_GRID') {
        if (value === '__PEEK__') {
          const leftSec = m.remainingSeconds - 1;
          if (leftSec <= 0) return resolveModalFailure(state, config);
          return {
            ...state,
            activeModal: { ...m, remainingSeconds: leftSec, peekNonce: (m.peekNonce || 1) + 1, lastError: 'Reexibindo chave (-1s)...' },
          };
        }
        const cell = Number(value);
        if (m.matchedCells.includes(cell)) return state;
        if (!m.pattern.includes(cell)) {
          wrong = true;
          wrongMsg = `Célula incorreta! -${pen}s`;
        } else {
          const nextMatched = [...m.matchedCells, cell];
          if (nextMatched.length >= m.pattern.length) done = true;
          else nextModal = { ...m, matchedCells: nextMatched, lastError: null };
        }
      }

      if (wrong) {
        const left = nextModal.remainingSeconds - pen;
        if (left <= 0) return resolveModalFailure(state, config);
        return { ...state, activeModal: { ...nextModal, remainingSeconds: left, lastError: wrongMsg } };
      }

      return done ? resolveModalSuccess(state, config) : { ...state, activeModal: nextModal };
    }

    default:
      return state;
  }
}
