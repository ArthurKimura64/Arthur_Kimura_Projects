import {
  clamp,
  pick,
  randInt,
  pickWeightedRank,
  buildActiveSectors,
} from '../utils.js';
import {
  MATCH_MODE,
  BOT_DIFFICULTY,
  MATCH_STATUS,
  TEAM_STATUS,
  HUNTER_STATUS,
  LOG_SCOPE,
} from './constants.js';
import { createEmptyTeamStats } from './selectors.js';
import { populateInitialRequests } from './requestSystem.js';

export * from './selectors.js';

const DEFAULT_HUMAN_COLOR = '#62c370';

export function createTeam({
  teamId,
  userId = null,
  isBot = false,
  botProfileId = null,
  codename,
  color = DEFAULT_HUMAN_COLOR,
  initialCredits,
  starterNames = ['Kael', 'Nyx'],
  graceSeconds = 24,
  decisionOffset = 0,
}) {
  const tag = isBot ? `${codename.slice(0, 2).toUpperCase()}-` : '';

  return {
    teamId,
    userId,
    isBot,
    botProfileId,
    codename,
    color,
    status: TEAM_STATUS.ACTIVE,
    recoverRemaining: 0,
    extractingRemaining: 0,

    credits: initialCredits,
    roster: [
      {
        id: `${teamId}_h1`,
        name: `${tag}${starterNames[0]}`,
        rank: 'C',
        status: HUNTER_STATUS.IDLE,
        sectorId: null,
        taskId: null,
        siegeId: null,
        injuryTimer: 0,
      },
      {
        id: `${teamId}_h2`,
        name: `${tag}${starterNames[1]}`,
        rank: 'C',
        status: HUNTER_STATUS.IDLE,
        sectorId: null,
        taskId: null,
        siegeId: null,
        injuryTimer: 0,
      },
    ],
    nextUnitNum: 3,

    scannedSectors: {},
    treasureFound: false,
    treasureLocked: false,
    completedPreps: [],

    upgrades: [],
    inventory: {
      medkit: 0,
      sector_shield: 0,
      breach_charge: 0,
      auto_purge: 0,
    },
    consumablePurchases: {
      medkit: 0,
      sector_shield: 0,
      breach_charge: 0,
      auto_purge: 0,
    },
    lockdownUntil: 0,

    activeModal: null,
    lastModalResult: null,
    lastMinigameMode: null,
    stats: createEmptyTeamStats(),

    botMemory: isBot
      ? {
          decisionTick: decisionOffset,
          siegeCooldown: graceSeconds,
          hackCooldown: graceSeconds,
          promoteCooldown: 16 + decisionOffset * 4,
        }
      : null,
  };
}

export function createSoloParticipants({
  humanUserId = null,
  humanCodename = 'Guilda',
  humanColor = DEFAULT_HUMAN_COLOR,
  rivalCount = 3,
  world,
  config,
}) {
  const safeRivalCount = clamp(rivalCount, 1, world.rivals.length);
  const participants = [
    {
      teamId: 'team_1',
      userId: humanUserId,
      isBot: false,
      botProfileId: null,
      codename: humanCodename,
      color: humanColor,
      initialCredits: config.match.initialCredits,
    },
  ];

  world.rivals.slice(0, safeRivalCount).forEach((profile, index) => {
    participants.push({
      teamId: `team_${index + 2}`,
      userId: null,
      isBot: true,
      botProfileId: profile.id,
      codename: profile.codename,
      color: profile.color,
      initialCredits: profile.initialCredits ?? config.match.initialCredits,
      graceSeconds: profile.graceSeconds,
    });
  });

  return participants;
}

export function createHunterOffer({ config, world, offerId, forcedRank = null }) {
  const rank = forcedRank || pickWeightedRank(config.market.rankWeights);
  const info = config.ranks[rank];
  const [minL, maxL] = config.market.hunterLifeRange;
  const life = randInt(minL, maxL);
  return {
    id: `hof_${offerId}`,
    name: `${pick(world.hunterNames)}-${offerId}`,
    rank,
    power: info.power,
    actionSeconds: info.actionSeconds,
    baseCost: info.baseCost,
    expiresIn: life,
    totalLife: life,
  };
}

export function createHackerOffer({ config, world, offerId, forcedRank = null, isEmergencyEmp = false }) {
  const rank = forcedRank || pickWeightedRank(config.market.rankWeights);
  const spec = config.hackers.ranks.find((r) => r.rank === rank);
  const op = isEmergencyEmp
    ? spec.ops.find((o) => o.type === 'EMP')
    : pick(spec.ops.filter((o) => !o.requiresExtracting));
  const [minL, maxL] = config.market.hackerLifeRange;
  const life = isEmergencyEmp ? 34 : randInt(minL, maxL);

  return {
    id: `kof_${offerId}`,
    codename: isEmergencyEmp ? 'EMP-RESGATE' : `${pick(world.hackerNames)}-${offerId}`,
    rank,
    power: spec.power,
    cost: isEmergencyEmp ? config.hackers.emergencyEmpCost : spec.cost,
    op,
    isEmergencyEmp,
    expiresIn: life,
    totalLife: life,
  };
}

export function normalizeBotDifficulty(raw, config = null) {
  const upper = String(raw || '').toUpperCase();
  if (upper === BOT_DIFFICULTY.VETERAN || upper === BOT_DIFFICULTY.HARD || upper === BOT_DIFFICULTY.NORMAL) {
    return upper;
  }
  const fallback = String(config?.botDifficulty?.default || BOT_DIFFICULTY.NORMAL).toUpperCase();
  return BOT_DIFFICULTY[fallback] || BOT_DIFFICULTY.NORMAL;
}

export function createServerState({
  matchId = 'local_match',
  mode = MATCH_MODE.SOLO,
  botDifficulty = null,
  participants,
  config,
  world,
}) {
  if (!Array.isArray(participants) || participants.length < config.match.minTeams) {
    throw new Error(`Partida exige no mínimo ${config.match.minTeams} equipes.`);
  }

  const boundedParticipants = participants.slice(0, config.match.maxTeams);
  const rivalCountForMap = clamp(boundedParticipants.length - 1, 1, 3);
  const rawSectors = buildActiveSectors({ allSectors: world.sectors, rivalCount: rivalCountForMap });

  const sectors = {};
  for (const [sectorId, s] of Object.entries(rawSectors)) {
    sectors[sectorId] = {
      id: s.id,
      name: s.name,
      tier: s.tier,
      x: s.x,
      y: s.y,
      zone: s.zone || 'CENTRO_METRO',
      neighbors: [...s.neighbors],
      ownerTeamId: null,
      hasMiner: false,
      minerDisabledSeconds: 0,
      shieldSeconds: 0,
      shieldCooldownSeconds: 0,
    };
  }

  const sectorIds = Object.keys(sectors);
  const treasureSectorId = pick(sectorIds);

  const safeBotDifficulty = normalizeBotDifficulty(botDifficulty, config);
  const diffPreset = config?.botDifficulty?.presets?.[safeBotDifficulty] || null;
  const graceMult = diffPreset?.graceMultiplier ?? 1;

  const teams = {};
  const teamOrder = [];

  boundedParticipants.forEach((p, idx) => {
    const n1 = world.hunterNames[(idx * 2) % world.hunterNames.length];
    const n2 = world.hunterNames[(idx * 2 + 1) % world.hunterNames.length];
    const effectiveGrace = p.isBot
      ? Math.max(8, Math.round((p.graceSeconds ?? 24) * graceMult))
      : (p.graceSeconds ?? 24);
    teams[p.teamId] = createTeam({
      teamId: p.teamId,
      userId: p.userId ?? null,
      isBot: Boolean(p.isBot),
      botProfileId: p.botProfileId ?? null,
      codename: p.codename,
      color: p.color || DEFAULT_HUMAN_COLOR,
      initialCredits: p.initialCredits ?? config.match.initialCredits,
      starterNames: [n1, n2],
      graceSeconds: effectiveGrace,
      decisionOffset: idx,
    });
    teamOrder.push(p.teamId);
  });

  const hunterOffers = [
    createHunterOffer({ config, world, offerId: 1, forcedRank: 'C' }),
    createHunterOffer({ config, world, offerId: 2, forcedRank: Math.random() < 0.7 ? 'B' : 'A' }),
  ];

  const hackerOffers = [
    createHackerOffer({ config, world, offerId: 1, forcedRank: Math.random() < 0.65 ? 'C' : 'B' }),
  ];

  const initialState = {
    matchId,
    mode,
    botDifficulty: safeBotDifficulty,
    version: 1,
    status: MATCH_STATUS.RUNNING,
    winnerTeamId: null,
    elapsed: 0,

    teamOrder,
    teams,

    sectors,
    treasureSectorId,
    treasureRevealedToAll: false,
    pioneerTeamId: null,

    activeTasks: [],
    activeSieges: [],
    activeHacks: [],

    requests: [],
    hunterOffers,
    hackerOffers,
    nextTaskId: 1,
    nextSiegeId: 1,
    nextHackId: 1,
    nextReqId: 1,
    nextOfferId: 3,
    nextLogId: 2,
    reqTick: 0,
    hunterOfferTick: 0,
    hackerOfferTick: 0,

    logs: [
      {
        id: 'log_1',
        ts: '00:00',
        message: `Operação iniciada (${sectorIds.length} setores, ${teamOrder.length} equipes). Todos disputam o mesmo Tesouro Maior.`,
        severity: 'info',
        scope: LOG_SCOPE.GLOBAL,
        visibleToTeamIds: null,
      },
    ],
  };

  return populateInitialRequests({ state: initialState, world, config });
}
