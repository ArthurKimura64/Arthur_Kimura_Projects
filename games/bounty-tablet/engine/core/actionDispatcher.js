import {
  MATCH_STATUS,
  TEAM_STATUS,
  HUNTER_STATUS,
  LOG_SCOPE,
  ACTION_TYPES,
} from './constants.js';
import {
  appendScopedLog,
  updateTeam,
  getTeam,
  getTeamIdleHunters,
  getTeamHireCost,
  getTeamConsumableCost,
  getSectorGarrison,
} from './selectors.js';
import { TERRITORY_HANDLERS } from './territoryActions.js';
import { HACK_AND_MODAL_HANDLERS } from './hackActions.js';

function okResult(nextState, events = []) {
  return {
    ok: true,
    error: null,
    state: { ...nextState, version: (nextState.version || 0) + 1 },
    events,
  };
}

function failResult(state, code, message) {
  return {
    ok: false,
    error: { code, message },
    state,
    events: [],
  };
}

// ============================================================================
// HANDLERS DA ETAPA 1A (Equipe, Roster e Equipamentos — 100% Simétricos)
// ============================================================================

function handleHireHunterOffer({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const offer = state.hunterOffers.find((o) => o.id === payload?.offerId && o.expiresIn > 0);
  if (!offer) return failResult(state, 'OFFER_UNAVAILABLE', 'Esta oferta de caçador já expirou ou foi contratada.');

  if (getTeamIdleHunters({ team }).length >= config.match.maxIdleHunters) {
    return failResult(state, 'BASE_FULL', `Limite de ${config.match.maxIdleHunters} caçadores livres na Base atingido.`);
  }

  const cost = getTeamHireCost({ state, team, rank: offer.rank, config });
  if (team.credits < cost) {
    return failResult(state, 'INSUFFICIENT_CREDITS', `Créditos insuficientes ($${cost} necessários).`);
  }

  const newHunter = {
    id: `${actorTeamId}_h${team.nextUnitNum}`,
    name: offer.name,
    rank: offer.rank,
    status: HUNTER_STATUS.IDLE,
    sectorId: null,
    taskId: null,
    siegeId: null,
    injuryTimer: 0,
  };

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits - cost,
    roster: [...t.roster, newHunter],
    nextUnitNum: t.nextUnitNum + 1,
  }));

  next = {
    ...next,
    hunterOffers: next.hunterOffers.filter((o) => o.id !== offer.id),
    ...appendScopedLog({
      state: next,
      message: `${team.codename} recrutou ${offer.name} [Rank ${offer.rank}] da Rede!`,
      severity: 'warning',
      scope: LOG_SCOPE.GLOBAL,
    }),
  };

  return okResult(next, [{ type: 'HUNTER_HIRED', teamId: actorTeamId, hunterId: newHunter.id, rank: offer.rank }]);
}

function handlePromoteHunter({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const hunter = team.roster.find((h) => h.id === payload?.hunterId);
  if (!hunter) return failResult(state, 'HUNTER_NOT_FOUND', 'Caçador não encontrado nesta equipe.');

  if (hunter.status !== HUNTER_STATUS.IDLE && hunter.status !== HUNTER_STATUS.STATIONED) {
    return failResult(state, 'HUNTER_UNAVAILABLE', 'Só é possível promover caçadores livres ou estacionados.');
  }

  const nextRank = config.ranks[hunter.rank]?.nextRank;
  if (!nextRank) return failResult(state, 'MAX_RANK', 'Caçador já está no Rank máximo (S).');

  const cost = config.ranks[nextRank].promoteCost;
  if (team.credits < cost) {
    return failResult(state, 'INSUFFICIENT_CREDITS', `Créditos insuficientes para promover ($${cost}).`);
  }

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits - cost,
    roster: t.roster.map((h) => (h.id === hunter.id ? { ...h, rank: nextRank } : h)),
  }));

  // Atualiza defenderPower ao vivo se o caçador promovido estiver guarnecendo um setor sob cerco
  if (hunter.status === HUNTER_STATUS.STATIONED && hunter.sectorId) {
    const updatedPower = getSectorGarrison({ state: next, sectorId: hunter.sectorId, config }).power;
    next = {
      ...next,
      activeSieges: next.activeSieges.map((s) =>
        s.sectorId === hunter.sectorId ? { ...s, defenderPower: updatedPower } : s
      ),
    };
  }

  next = {
    ...next,
    ...appendScopedLog({
      state: next,
      message: `${team.codename} promoveu ${hunter.name} para Rank ${nextRank}.`,
      severity: 'info',
      scope: LOG_SCOPE.TEAM,
      visibleToTeamIds: [actorTeamId],
    }),
  };

  return okResult(next, [{ type: 'HUNTER_PROMOTED', teamId: actorTeamId, hunterId: hunter.id, rank: nextRank }]);
}

function handleDismissHunter({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const hunter = team.roster.find((h) => h.id === payload?.hunterId);
  if (!hunter) return failResult(state, 'HUNTER_NOT_FOUND', 'Caçador não encontrado.');
  if (hunter.status !== HUNTER_STATUS.IDLE) {
    return failResult(state, 'HUNTER_NOT_IDLE', 'Recolha o caçador para a Base antes de dispensá-lo.');
  }
  if (team.roster.length <= 1) {
    return failResult(state, 'LAST_HUNTER', 'Você não pode dispensar seu último caçador.');
  }

  const refund = Math.round((config.ranks[hunter.rank].baseCost * config.match.dismissRefundPercent) / 100);

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits + refund,
    roster: t.roster.filter((h) => h.id !== hunter.id),
  }));

  next = {
    ...next,
    ...appendScopedLog({
      state: next,
      message: `${hunter.name} dispensado (+$${refund} reembolsados).`,
      severity: 'info',
      scope: LOG_SCOPE.TEAM,
      visibleToTeamIds: [actorTeamId],
    }),
  };

  return okResult(next, [{ type: 'HUNTER_DISMISSED', teamId: actorTeamId, hunterId: hunter.id, refund }]);
}

function handleHealHunter({ state, actorTeamId, payload }) {
  const team = getTeam({ state, teamId: actorTeamId });
  if ((team.inventory.medkit || 0) <= 0) {
    return failResult(state, 'NO_MEDKIT', 'Sem Kits Médicos no estoque.');
  }

  const hunter = team.roster.find((h) => h.id === payload?.hunterId && h.status === HUNTER_STATUS.INJURED);
  if (!hunter) return failResult(state, 'HUNTER_NOT_INJURED', 'Caçador não está ferido.');

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    inventory: { ...t.inventory, medkit: t.inventory.medkit - 1 },
    roster: t.roster.map((h) => (h.id === hunter.id ? { ...h, status: HUNTER_STATUS.IDLE, injuryTimer: 0 } : h)),
  }));

  next = {
    ...next,
    ...appendScopedLog({
      state: next,
      message: `Kit Médico aplicado em ${hunter.name}. Pronto na Base.`,
      severity: 'success',
      scope: LOG_SCOPE.TEAM,
      visibleToTeamIds: [actorTeamId],
    }),
  };

  return okResult(next, [{ type: 'HUNTER_HEALED', teamId: actorTeamId, hunterId: hunter.id }]);
}

function handleBuyConsumable({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const item = config.consumables.find((c) => c.id === payload?.itemId);
  if (!item) return failResult(state, 'INVALID_ITEM', 'Consumível inválido.');

  const currentStock = team.inventory[item.id] || 0;
  if (currentStock >= item.maxStack) {
    return failResult(state, 'STOCK_FULL', `Estoque máximo de ${item.name} atingido.`);
  }
  const cost = getTeamConsumableCost({ state, team, itemId: item.id, config });
  if (team.credits < cost) {
    return failResult(state, 'INSUFFICIENT_CREDITS', `Créditos insuficientes ($${cost}).`);
  }

  const prevPurchased = team.consumablePurchases?.[item.id] || 0;
  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits - cost,
    inventory: { ...t.inventory, [item.id]: currentStock + 1 },
    consumablePurchases: {
      ...(t.consumablePurchases || {}),
      [item.id]: prevPurchased + 1,
    },
  }));

  next = {
    ...next,
    ...appendScopedLog({
      state: next,
      message: `Equipamento adquirido: ${item.name} (-$${cost} • ${currentStock + 1}/${item.maxStack}).`,
      severity: 'success',
      scope: LOG_SCOPE.TEAM,
      visibleToTeamIds: [actorTeamId],
    }),
  };

  return okResult(next, [{ type: 'CONSUMABLE_BOUGHT', teamId: actorTeamId, itemId: item.id, cost }]);
}

function handleBuyUpgrade({ state, actorTeamId, payload, config }) {
  const team = getTeam({ state, teamId: actorTeamId });
  const upgrade = config.upgrades.find((u) => u.id === payload?.upgradeId);
  if (!upgrade) return failResult(state, 'INVALID_UPGRADE', 'Upgrade inválido.');
  if (team.upgrades.includes(upgrade.id)) {
    return failResult(state, 'ALREADY_OWNED', 'Upgrade já instalado.');
  }
  if (upgrade.requires && !team.upgrades.includes(upgrade.requires)) {
    return failResult(state, 'MISSING_PREREQUISITE', 'Requer o nível anterior instalado.');
  }
  if (team.credits < upgrade.cost) {
    return failResult(state, 'INSUFFICIENT_CREDITS', `Créditos insuficientes ($${upgrade.cost}).`);
  }

  let next = updateTeam(state, actorTeamId, (t) => ({
    ...t,
    credits: t.credits - upgrade.cost,
    upgrades: [...t.upgrades, upgrade.id],
  }));

  next = {
    ...next,
    ...appendScopedLog({
      state: next,
      message: `Upgrade instalado: ${upgrade.name} (-$${upgrade.cost}).`,
      severity: 'success',
      scope: LOG_SCOPE.TEAM,
      visibleToTeamIds: [actorTeamId],
    }),
  };

  return okResult(next, [{ type: 'UPGRADE_BOUGHT', teamId: actorTeamId, upgradeId: upgrade.id }]);
}

// ============================================================================
// REGISTRO EXTENSÍVEL DE HANDLERS (Etapas 1B e 1C injetam seus módulos aqui)
// ============================================================================

const BUILTIN_HANDLERS = {
  [ACTION_TYPES.HIRE_HUNTER_OFFER]: handleHireHunterOffer,
  [ACTION_TYPES.PROMOTE_HUNTER]: handlePromoteHunter,
  [ACTION_TYPES.DISMISS_HUNTER]: handleDismissHunter,
  [ACTION_TYPES.HEAL_HUNTER]: handleHealHunter,
  [ACTION_TYPES.BUY_CONSUMABLE]: handleBuyConsumable,
  [ACTION_TYPES.BUY_UPGRADE]: handleBuyUpgrade,
  ...TERRITORY_HANDLERS,
  ...HACK_AND_MODAL_HANDLERS,
};

// Ponto único de entrada autoritativo:
// Em Solo: chamado localmente. No Multiplayer: chamado dentro de POST /api/bounty/action com actorTeamId verificado pelo token do usuário!
export function dispatchAction({ state, actorTeamId, action, config, world, extraHandlers = null }) {
  if (!state || state.status !== MATCH_STATUS.RUNNING) {
    return failResult(state, 'MATCH_NOT_RUNNING', 'A partida não está em andamento.');
  }

  const team = getTeam({ state, teamId: actorTeamId });
  if (!team) {
    return failResult(state, 'UNKNOWN_ACTOR', 'Equipe solicitante não encontrada nesta partida.');
  }

  if (!action || typeof action.type !== 'string') {
    return failResult(state, 'INVALID_ACTION', 'Ação malformada.');
  }

  // Equipe em recuperação (congelada por Jammer/Ransomware) não pode iniciar operações ofensivas ou de mercado
  if (team.status === TEAM_STATUS.RECOVERING && action.type !== ACTION_TYPES.MODAL_ANSWER && action.type !== ACTION_TYPES.USE_AUTO_PURGE) {
    return failResult(state, 'TEAM_RECOVERING', `Sistema congelado por sabotagem (${team.recoverRemaining}s).`);
  }

  const handler = extraHandlers?.[action.type] || BUILTIN_HANDLERS[action.type];
  if (!handler) {
    const isPlannedAction = Object.values(ACTION_TYPES).includes(action.type);
    return failResult(
      state,
      isPlannedAction ? 'HANDLER_PENDING_STAGE' : 'UNKNOWN_ACTION_TYPE',
      isPlannedAction
        ? `Ação ${action.type} reservada no contrato (será conectada nas Etapas 1B/1C).`
        : `Tipo de ação desconhecido: ${action.type}.`
    );
  }

  return handler({
    state,
    actorTeamId,
    payload: action.payload || {},
    config,
    world,
  });
}
