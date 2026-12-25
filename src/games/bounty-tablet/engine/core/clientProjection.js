import {
  BOT_DIFFICULTY,
  MATCH_STATUS,
  TEAM_STATUS,
  HUNTER_STATUS,
  SCAN_STATUS,
  TASK_TYPE,
  LOG_SCOPE,
} from './constants.js';
import {
  createEmptyTeamStats,
  getTeam,
  getTeamIdleHunters,
  getTeamOwnedSectors,
  getTeamFirewallLevel,
  getTeamIncomeBreakdown,
  getTeamProgressPercent,
  getTeamDistrictSynergies,
  getTeamLockCost,
  getSectorGarrison,
  getScaledMarketRules,
} from './selectors.js';
import {
  isRequestExpired,
  isRequestReadyForTeam,
} from './requestSystem.js';

function buildTeamObjective({ state, viewer, config }) {
  const knownTreasure =
    viewer.treasureFound || state.treasureRevealedToAll || state.status === MATCH_STATUS.FINISHED;
  const tSector = knownTreasure ? state.sectors[state.treasureSectorId] : null;

  if (state.status === MATCH_STATUS.FINISHED) {
    const winner = state.teams[state.winnerTeamId];
    if (state.winnerTeamId === viewer.teamId) {
      return {
        tag: 'VITÓRIA',
        text: `Tesouro Maior extraído em ${tSector?.name || 'cofre'}! Sua guilda venceu.`,
        tab: 'map',
      };
    }
    return {
      tag: 'DERROTA',
      text: `${winner?.codename || 'Rival'} extraiu o Tesouro Maior antes da sua equipe.`,
      tab: 'map',
    };
  }

  const extractingEnemy = state.teamOrder
    .map((tid) => state.teams[tid])
    .find((t) => t.teamId !== viewer.teamId && t.status === TEAM_STATUS.EXTRACTING);

  if (extractingEnemy) {
    return {
      tag: `EMERGÊNCIA • ${extractingEnemy.codename.toUpperCase()} (${extractingEnemy.extractingRemaining}s)`,
      text: `Invada ${tSector?.name || 'o setor do Tesouro'} no Mapa OU dispare o Hacker EMP!`,
      tab: 'map',
    };
  }

  if (viewer.status === TEAM_STATUS.EXTRACTING) {
    return {
      tag: `EXTRAÇÃO (${viewer.extractingRemaining}s)`,
      text: `Mantenha ${tSector?.name || 'o Tesouro'} sob controle e bloqueie Hackers até zerar!`,
      tab: 'map',
    };
  }

  if (!viewer.treasureFound) {
    return {
      tag: '1. LOCALIZAR TESOURO',
      text: 'Domine setores, instale mineradores e varra pistas (o Tesouro é o mesmo para todos).',
      tab: 'map',
    };
  }

  if (!viewer.treasureLocked) {
    const lockCost = getTeamLockCost({ state, team: viewer, config });
    return {
      tag: '2. TRAVAR COFRE',
      text: `Controle ${tSector?.name || 'o setor vermelho'} e pague $${lockCost} para travar o cofre.`,
      tab: 'map',
    };
  }

  if (viewer.completedPreps.length < config.treasure.prepTasks.length) {
    return {
      tag: `3. PREPARAR (${viewer.completedPreps.length}/${config.treasure.prepTasks.length})`,
      text: `Controle ${tSector?.name || 'o setor do Tesouro'} e use caçadores livres nos preparos.`,
      tab: 'map',
    };
  }

  return {
    tag: '4. EXTRAIR TESOURO',
    text: `Controle ${tSector?.name || 'o setor do Tesouro'} e pague $${config.treasure.extractionCost} (${config.match.extractionSeconds}s).`,
    tab: 'map',
  };
}

function projectOpponent({ state, opponent, config }) {
  const owned = getTeamOwnedSectors({ state, teamId: opponent.teamId });
  const minerCount = owned.filter((s) => s.hasMiner).length;
  const exactPercent = getTeamProgressPercent({ state, teamId: opponent.teamId, config });

  let statusLabel = 'Buscando Tesouro';
  if (opponent.status === TEAM_STATUS.RECOVERING) statusLabel = `Sabotado (${opponent.recoverRemaining}s)`;
  else if (opponent.status === TEAM_STATUS.EXTRACTING) statusLabel = `EXTRAINDO (${opponent.extractingRemaining}s)!`;
  else if (opponent.treasureLocked) statusLabel = `Cofre (${opponent.completedPreps.length}/${config.treasure.prepTasks.length} prep)`;
  else if (opponent.treasureFound) statusLabel = 'Localizou Tesouro!';

  const injuredCount = opponent.roster.filter((h) => h.status === HUNTER_STATUS.INJURED).length;
  const lockdownRemaining = Math.max(0, (opponent.lockdownUntil || 0) - state.elapsed);
  const empImmuneRemaining = Math.max(0, (opponent.empImmuneUntil || 0) - state.elapsed);
  const income = getTeamIncomeBreakdown({ state, teamId: opponent.teamId, config });
  const isHackBusy =
    state.activeHacks.some((h) => h.targetTeamId === opponent.teamId) ||
    (!opponent.isBot && Boolean(opponent.activeModal));

  // Telemetria pública natural — mantendo em segredo o Tesouro, pistas privadas e detalhes internos!
  return {
    teamId: opponent.teamId,
    codename: opponent.codename,
    color: opponent.color,
    isBot: opponent.isBot,
    status: opponent.status,
    recoverRemaining: opponent.recoverRemaining,
    extractingRemaining: opponent.extractingRemaining,
    lockdownRemaining,
    empImmuneRemaining,
    isHackBusy,
    ownedCount: owned.length,
    minerCount,
    displayPercent: exactPercent,
    progressLabel: `${exactPercent}%`,
    statusLabel,
    credits: opponent.credits,
    creditsLabel: `$${opponent.credits}`,
    totalIncome: income.totalIncome,
    rosterTotal: opponent.roster.length,
    injuredCount,
    firewallLevel: getTeamFirewallLevel({ team: opponent }),
    hasFortification: opponent.upgrades.includes('fortification'),
    hasAssaultDoctrine: opponent.upgrades.includes('assault_doctrine'),
  };
}

// Projeção segura para o navegador (Fog of War real contra DevTools).
// Usada tanto pelo localAdapter (Solo) quanto pelas Route Handlers do Next.js (Multiplayer).
export function projectClientView({ state, viewerTeamId, config }) {
  const viewer = getTeam({ state, teamId: viewerTeamId });
  if (!viewer) return null;

  const knownTreasure =
    viewer.treasureFound || state.treasureRevealedToAll || state.status === MATCH_STATUS.FINISHED;

  // 1. Setores com pistas PRIVADAS do viewer + capturas/cercos públicos visíveis
  const sectors = {};
  for (const [sectorId, s] of Object.entries(state.sectors)) {
    const garrison = getSectorGarrison({ state, sectorId, config });
    const publicCaptures = state.activeTasks
      .filter((t) => t.type === TASK_TYPE.CAPTURE && t.sectorId === sectorId)
      .map((t) => ({
        taskId: t.id,
        teamId: t.teamId,
        codename: state.teams[t.teamId]?.codename || 'Equipe',
        color: state.teams[t.teamId]?.color || '#eab042',
        remaining: t.remaining,
        totalSeconds: t.totalSeconds,
      }));

    const sectorSieges = state.activeSieges
      .filter((sg) => sg.sectorId === sectorId)
      .map((sg) => ({
        id: sg.id,
        attackerTeamId: sg.attackerTeamId,
        attackerCodename: state.teams[sg.attackerTeamId]?.codename || 'Rival',
        attackerColor: state.teams[sg.attackerTeamId]?.color || '#de5246',
        defenderTeamId: sg.defenderTeamId,
        attackerPower: sg.attackerPower,
        defenderPower: sg.defenderPower,
        ownerChangedDuringSiege: Boolean(sg.ownerChangedDuringSiege),
        reclashCount: sg.reclashCount || 0,
        remaining: sg.remaining,
        totalSeconds: sg.totalSeconds,
      }));

    sectors[sectorId] = {
      id: s.id,
      name: s.name,
      tier: s.tier,
      x: s.x,
      y: s.y,
      zone: s.zone || 'CENTRO_METRO',
      neighbors: [...s.neighbors],
      ownerTeamId: s.ownerTeamId,
      hasMiner: s.hasMiner,
      minerDisabledSeconds: s.minerDisabledSeconds || 0,
      shieldSeconds: s.shieldSeconds,
      shieldCooldownSeconds: s.shieldCooldownSeconds || 0,
      garrisonPower: garrison.power,
      garrisonTopRank: garrison.topRank,
      garrisonCount: garrison.count,
      // Pista EXCLUSIVA desta equipe (nunca vaza pistas dos rivais!)
      scanStatus: viewer.scannedSectors?.[sectorId] || SCAN_STATUS.UNKNOWN,
      publicCaptures,
      activeSieges: sectorSieges,
    };
  }

  // 2. Estado completo da própria equipe
  const income = getTeamIncomeBreakdown({ state, teamId: viewerTeamId, config });
  const idleHunters = getTeamIdleHunters({ team: viewer });
  const lockdownRemaining = Math.max(0, (viewer.lockdownUntil || 0) - state.elapsed);
  const empImmuneRemaining = Math.max(0, (viewer.empImmuneUntil || 0) - state.elapsed);

  const me = {
    teamId: viewer.teamId,
    userId: viewer.userId,
    isBot: viewer.isBot,
    codename: viewer.codename,
    color: viewer.color,
    status: viewer.status,
    recoverRemaining: viewer.recoverRemaining,
    extractingRemaining: viewer.extractingRemaining,
    credits: viewer.credits,
    ...income,
    roster: viewer.roster.map((h) => ({ ...h })),
    idleCount: idleHunters.length,
    injuredCount: viewer.roster.filter((h) => h.status === HUNTER_STATUS.INJURED).length,
    treasureFound: viewer.treasureFound,
    treasureLocked: viewer.treasureLocked,
    completedPreps: [...viewer.completedPreps],
    progressPercent: getTeamProgressPercent({ state, teamId: viewerTeamId, config }),
    upgrades: [...viewer.upgrades],
    firewallLevel: getTeamFirewallLevel({ team: viewer }),
    inventory: { ...viewer.inventory },
    consumablePurchases: { ...(viewer.consumablePurchases || {}) },
    isPioneer: Boolean(state.pioneerTeamId && state.pioneerTeamId === viewerTeamId),
    lockCost: getTeamLockCost({ state, team: viewer, config }),
    districtSynergies: getTeamDistrictSynergies({ state, teamId: viewerTeamId, config }),
    lockdownRemaining,
    empImmuneRemaining,
    activeModal: viewer.activeModal ? { ...viewer.activeModal } : null,
    lastModalResult: viewer.lastModalResult ? { ...viewer.lastModalResult } : null,
    stats: { ...createEmptyTeamStats(), ...(viewer.stats || {}) },
  };

  // 3. Oponentes com telemetria pública natural (mantendo pistas privadas e Tesouro em Fog of War)
  const opponents = state.teamOrder
    .filter((tid) => tid !== viewerTeamId)
    .map((tid) => projectOpponent({ state, opponent: state.teams[tid], config }));

  // 4. Tarefas próprias + hacks relevantes ao viewer (nunca vaza hacks privados entre 2 terceiros)
  const myTasks = state.activeTasks
    .filter((t) => t.teamId === viewerTeamId)
    .map((t) => ({
      id: t.id,
      type: t.type,
      label: t.label,
      sectorId: t.sectorId || null,
      prepId: t.prepId || null,
      remaining: t.remaining,
      totalSeconds: t.totalSeconds,
    }));

  const myHacks = state.activeHacks
    .filter((h) => h.attackerTeamId === viewerTeamId || h.targetTeamId === viewerTeamId)
    .map((h) => ({
      id: h.id,
      direction: h.attackerTeamId === viewerTeamId ? 'OUTGOING' : 'INCOMING',
      attackerTeamId: h.attackerTeamId,
      attackerCodename: state.teams[h.attackerTeamId]?.codename || 'Rival',
      targetTeamId: h.targetTeamId,
      targetCodename: state.teams[h.targetTeamId]?.codename || 'Rival',
      hackerCodename: h.hackerOffer.codename,
      hackerRank: h.hackerOffer.rank,
      opLabel: h.hackerOffer.op.label,
      remaining: h.remaining,
      totalSeconds: h.totalSeconds,
    }));

  // 5. Mural de contratos filtrado sem expor completedByTeamIds de terceiros
  const requests = state.requests
    .filter((r) => !isRequestExpired(r, state.elapsed))
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      client: r.client,
      title: r.title,
      desc: r.desc,
      sectorId: r.sectorId || null,
      sectorIds: r.sectorIds ? [...r.sectorIds] : null,
      targetTeamId: r.targetTeamId || null,
      minPower: r.minPower || null,
      reward: r.reward,
      expiresIn: r.expiresIn,
      totalLife: r.totalLife,
      isReady: isRequestReadyForTeam(r, state, viewerTeamId, config),
    }));

  // 6. Logs filtrados por escopo (GLOBAL ou destinados ao viewer)
  const logs = state.logs
    .filter(
      (entry) =>
        entry.scope !== LOG_SCOPE.TEAM ||
        (Array.isArray(entry.visibleToTeamIds) && entry.visibleToTeamIds.includes(viewerTeamId))
    )
    .map((entry) => ({
      id: entry.id,
      ts: entry.ts,
      message: entry.message,
      severity: entry.severity,
    }));

  // Placar final projetado apenas ao encerrar a partida (zero vazamento durante Fog of War!)
  const scoreboard =
    state.status === MATCH_STATUS.FINISHED
      ? state.teamOrder
          .map((tid) => {
            const t = state.teams[tid];
            const owned = getTeamOwnedSectors({ state, teamId: tid });
            const minerCount = owned.filter((s) => s.hasMiner).length;
            const isWinner = state.winnerTeamId === tid;
            return {
              teamId: tid,
              codename: t.codename,
              color: t.color,
              isBot: Boolean(t.isBot),
              isWinner,
              progressPercent: isWinner ? 100 : getTeamProgressPercent({ state, teamId: tid, config }),
              ownedCount: owned.length,
              minerCount,
              credits: t.credits,
              stats: { ...createEmptyTeamStats(), ...(t.stats || {}) },
            };
          })
          .sort(
            (a, b) =>
              (Number(b.isWinner) - Number(a.isWinner)) ||
              (b.progressPercent - a.progressPercent) ||
              (b.ownedCount - a.ownedCount) ||
              (b.credits - a.credits)
          )
      : null;

  const marketRules = getScaledMarketRules({ teamCount: state.teamOrder.length, config });

  return {
    matchId: state.matchId,
    mode: state.mode,
    botDifficulty: state.botDifficulty || BOT_DIFFICULTY.NORMAL,
    version: state.version,
    status: state.status,
    winnerTeamId: state.winnerTeamId,
    winnerCodename: state.winnerTeamId ? state.teams[state.winnerTeamId]?.codename || null : null,
    elapsed: state.elapsed,
    teamCount: state.teamOrder.length,
    knownTreasureSectorId: knownTreasure ? state.treasureSectorId : null,
    treasureRevealedToAll: state.treasureRevealedToAll,
    objective: buildTeamObjective({ state, viewer, config }),
    me,
    opponents,
    sectors,
    myTasks,
    activeSieges: state.activeSieges.map((sg) => ({
      id: sg.id,
      sectorId: sg.sectorId,
      sectorName: state.sectors[sg.sectorId]?.name || sg.sectorId,
      attackerTeamId: sg.attackerTeamId,
      attackerCodename: state.teams[sg.attackerTeamId]?.codename || 'Rival',
      defenderTeamId: sg.defenderTeamId,
      defenderCodename: state.teams[sg.defenderTeamId]?.codename || 'Rival',
      attackerPower: sg.attackerPower,
      defenderPower: sg.defenderPower,
      ownerChangedDuringSiege: Boolean(sg.ownerChangedDuringSiege),
      reclashCount: sg.reclashCount || 0,
      remaining: sg.remaining,
      totalSeconds: sg.totalSeconds,
    })),
    myHacks,
    requests,
    hunterOffers: state.hunterOffers.map((o) => ({ ...o })),
    hackerOffers: state.hackerOffers.map((o) => ({ ...o, op: { ...o.op } })),
    nextHunterIn: Math.max(0, marketRules.hunterSpawnSeconds - state.hunterOfferTick),
    nextHackerIn: Math.max(0, marketRules.hackerSpawnSeconds - state.hackerOfferTick),
    scoreboard,
    logs,
  };
}
