import {
  ACTION_TYPES,
  TEAM_STATUS,
  HUNTER_STATUS,
  TASK_TYPE,
} from '../core/constants.js';
import {
  getHunterHireCost,
  getConsumableCost,
  getActiveDistrictSynergies,
  isSectorFrontierForTeam,
  getSquadPower,
} from '../utils.js';

export const OPTIMISTIC_HUNTER_PREFIX = 'opt_h_';

export function isOptimisticHunterId(id) {
  return typeof id === 'string' && id.startsWith(OPTIMISTIC_HUNTER_PREFIX);
}

export function remapTempHunterIdsInPayload(payload, idMap) {
  if (!payload || typeof payload !== 'object' || !idMap || idMap.size === 0) return payload;
  let changed = false;
  const next = { ...payload };

  if (typeof next.hunterId === 'string' && idMap.has(next.hunterId)) {
    next.hunterId = idMap.get(next.hunterId);
    changed = true;
  }

  if (Array.isArray(next.hunterIds)) {
    let arrChanged = false;
    const mapped = next.hunterIds.map((id) => {
      if (typeof id === 'string' && idMap.has(id)) {
        arrChanged = true;
        return idMap.get(id);
      }
      return id;
    });
    if (arrChanged) {
      next.hunterIds = mapped;
      changed = true;
    }
  }

  return changed ? next : payload;
}

export function payloadHasUnresolvedTempHunterId(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (isOptimisticHunterId(payload.hunterId)) return true;
  if (Array.isArray(payload.hunterIds) && payload.hunterIds.some(isOptimisticHunterId)) return true;
  return false;
}

function recalcMyIncome(me, sectors, config) {
  const baseIncome = config.match.baseIncomePerSecond || 0;
  const logisticsPct = me.upgrades.includes('collect_logistics')
    ? (config.pvp?.collectLogisticsBonusPercent ?? 35)
    : 0;
  const districtSynergies = getActiveDistrictSynergies({ sectorsMap: sectors, teamId: me.teamId, config });
  const mult = 1 + (logisticsPct + (districtSynergies.minerIncomeBonusPercent || 0)) / 100;
  let rawMiner = 0;
  for (const s of Object.values(sectors)) {
    if (s.ownerTeamId === me.teamId && s.hasMiner && (s.minerDisabledSeconds || 0) <= 0) {
      rawMiner += config.sectorTiers[String(s.tier)]?.minerIncome || 0;
    }
  }
  const minerIncome = Math.round(rawMiner * mult);
  return { baseIncome, minerIncome, totalIncome: baseIncome + minerIncome, districtSynergies };
}

function recalcSectorGarrison(sector, roster, config) {
  const stationed = roster.filter(
    (h) => h.status === HUNTER_STATUS.STATIONED && h.sectorId === sector.id
  );
  const power = getSquadPower(stationed, config);
  const topRank = stationed.length
    ? [...stationed].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0].rank
    : '-';
  return {
    ...sector,
    garrisonPower: power,
    garrisonTopRank: topRank,
    garrisonCount: stationed.length,
  };
}

// Aplica uma previsão otimista pura em 0ms sobre o ClientView.
// Nunca muta o objeto `view` original; se o servidor rejeitar a ação, basta remover
// a operação da fila pendente para voltar instantaneamente ao estado autoritativo!
export function applyOptimisticActionToView({ view, type, payload = {}, config }) {
  if (!view || !view.me || !config) return view;
  const { me } = view;
  if (me.status === TEAM_STATUS.RECOVERING && type !== ACTION_TYPES.USE_AUTO_PURGE) {
    return view;
  }

  // 1. DOMINAR SETOR NEUTRO
  if (type === ACTION_TYPES.CAPTURE_NEUTRAL) {
    const sector = view.sectors[payload.sectorId];
    const hunter = me.roster.find((h) => h.id === payload.hunterId && h.status === HUNTER_STATUS.IDLE);
    const cost = config.territory.neutralCaptureCost;
    if (!sector || sector.ownerTeamId !== null || !hunter || me.credits < cost) return view;

    const baseSec = config.ranks[hunter.rank]?.actionSeconds || 5;
    const districtOpsCut = getActiveDistrictSynergies({ sectorsMap: view.sectors, teamId: me.teamId, config }).opsTimeReductionSeconds || 0;
    const frontierCut = isSectorFrontierForTeam({ sectorsMap: view.sectors, sectorId: sector.id, teamId: me.teamId })
      ? (config.territory?.frontierCaptureTimeBonusSeconds ?? 1)
      : 0;
    const duration = Math.max(1, baseSec - (me.upgrades.includes('rapid_ops') ? 2 : 0) - districtOpsCut - frontierCut);
    const taskId = `opt_cap_${sector.id}`;

    const nextRoster = me.roster.map((h) =>
      h.id === hunter.id ? { ...h, status: HUNTER_STATUS.BUSY, taskId } : h
    );
    const nextSector = {
      ...sector,
      publicCaptures: [
        ...(sector.publicCaptures || []),
        {
          taskId,
          teamId: me.teamId,
          codename: me.codename,
          color: me.color,
          remaining: duration,
          totalSeconds: duration,
        },
      ],
    };

    return {
      ...view,
      me: {
        ...me,
        credits: me.credits - cost,
        roster: nextRoster,
        idleCount: Math.max(0, me.idleCount - 1),
      },
      sectors: { ...view.sectors, [sector.id]: nextSector },
      myTasks: [
        ...view.myTasks,
        {
          id: taskId,
          type: TASK_TYPE.CAPTURE,
          label: `Dominar ${sector.name}`,
          sectorId: sector.id,
          prepId: null,
          remaining: duration,
          totalSeconds: duration,
        },
      ],
    };
  }

  // 2. INSTALAR MINERADOR
  if (type === ACTION_TYPES.INSTALL_MINER) {
    const sector = view.sectors[payload.sectorId];
    if (!sector || sector.ownerTeamId !== me.teamId || sector.hasMiner) return view;
    const cost = config.sectorTiers[String(sector.tier)]?.minerCost || 0;
    if (me.credits < cost) return view;

    const nextSectors = {
      ...view.sectors,
      [sector.id]: { ...sector, hasMiner: true },
    };
    const inc = recalcMyIncome(me, nextSectors, config);

    return {
      ...view,
      me: { ...me, credits: me.credits - cost, ...inc },
      sectors: nextSectors,
    };
  }

  // 3. REFORÇAR GUARNIÇÃO
  if (type === ACTION_TYPES.REINFORCE_SECTOR) {
    const sector = view.sectors[payload.sectorId];
    const hunter = me.roster.find((h) => h.id === payload.hunterId && h.status === HUNTER_STATUS.IDLE);
    if (!sector || sector.ownerTeamId !== me.teamId || !hunter) return view;
    if (sector.garrisonCount >= config.match.maxSectorGarrison) return view;

    const nextRoster = me.roster.map((h) =>
      h.id === hunter.id ? { ...h, status: HUNTER_STATUS.STATIONED, sectorId: sector.id } : h
    );
    const nextSector = recalcSectorGarrison(sector, nextRoster, config);

    return {
      ...view,
      me: { ...me, roster: nextRoster, idleCount: Math.max(0, me.idleCount - 1) },
      sectors: { ...view.sectors, [sector.id]: nextSector },
    };
  }

  // 4. RECOLHER CAÇADOR À BASE
  if (type === ACTION_TYPES.RECALL_HUNTER) {
    const hunter = me.roster.find((h) => h.id === payload.hunterId && h.status === HUNTER_STATUS.STATIONED);
    if (!hunter) return view;
    const sector = view.sectors[hunter.sectorId];
    if (!sector) return view;

    const nextRoster = me.roster.map((h) =>
      h.id === hunter.id ? { ...h, status: HUNTER_STATUS.IDLE, sectorId: null } : h
    );
    const remainingStationed = nextRoster.filter(
      (h) => h.status === HUNTER_STATUS.STATIONED && h.sectorId === sector.id
    );
    const nextSector =
      remainingStationed.length === 0
        ? {
            ...sector,
            ownerTeamId: null,
            hasMiner: false,
            minerDisabledSeconds: 0,
            shieldSeconds: 0,
            shieldCooldownSeconds: 0,
            garrisonPower: 0,
            garrisonTopRank: '-',
            garrisonCount: 0,
          }
        : recalcSectorGarrison(sector, nextRoster, config);

    const nextSectors = { ...view.sectors, [sector.id]: nextSector };
    const inc = recalcMyIncome(me, nextSectors, config);

    return {
      ...view,
      me: { ...me, roster: nextRoster, idleCount: me.idleCount + 1, ...inc },
      sectors: nextSectors,
    };
  }

  // 5. PROMOVER CAÇADOR
  if (type === ACTION_TYPES.PROMOTE_HUNTER) {
    const hunter = me.roster.find((h) => h.id === payload.hunterId);
    if (!hunter) return view;
    if (hunter.status !== HUNTER_STATUS.IDLE && hunter.status !== HUNTER_STATUS.STATIONED) return view;
    const nextRank = config.ranks[hunter.rank]?.nextRank;
    if (!nextRank) return view;
    const cost = config.ranks[nextRank].promoteCost;
    if (me.credits < cost) return view;

    const nextRoster = me.roster.map((h) => (h.id === hunter.id ? { ...h, rank: nextRank } : h));
    let nextSectors = view.sectors;
    if (hunter.status === HUNTER_STATUS.STATIONED && hunter.sectorId && view.sectors[hunter.sectorId]) {
      nextSectors = {
        ...view.sectors,
        [hunter.sectorId]: recalcSectorGarrison(view.sectors[hunter.sectorId], nextRoster, config),
      };
    }

    return {
      ...view,
      me: { ...me, credits: me.credits - cost, roster: nextRoster },
      sectors: nextSectors,
    };
  }

  // 6. DISPENSAR CAÇADOR
  if (type === ACTION_TYPES.DISMISS_HUNTER) {
    const hunter = me.roster.find((h) => h.id === payload.hunterId && h.status === HUNTER_STATUS.IDLE);
    if (!hunter || me.roster.length <= 1) return view;
    const refund = Math.round((config.ranks[hunter.rank].baseCost * config.match.dismissRefundPercent) / 100);
    return {
      ...view,
      me: {
        ...me,
        credits: me.credits + refund,
        roster: me.roster.filter((h) => h.id !== hunter.id),
        idleCount: Math.max(0, me.idleCount - 1),
      },
    };
  }

  // 7. CURAR CAÇADOR COM KIT MÉDICO
  if (type === ACTION_TYPES.HEAL_HUNTER) {
    if ((me.inventory.medkit || 0) <= 0) return view;
    const hunter = me.roster.find((h) => h.id === payload.hunterId && h.status === HUNTER_STATUS.INJURED);
    if (!hunter) return view;
    const nextRoster = me.roster.map((h) =>
      h.id === hunter.id ? { ...h, status: HUNTER_STATUS.IDLE, injuryTimer: 0 } : h
    );
    return {
      ...view,
      me: {
        ...me,
        inventory: { ...me.inventory, medkit: me.inventory.medkit - 1 },
        roster: nextRoster,
        idleCount: me.idleCount + 1,
        injuredCount: Math.max(0, me.injuredCount - 1),
      },
    };
  }

  // 8. COMPRAR CONSUMÍVEL (com escalada progressiva + desconto de Setor Sul)
  if (type === ACTION_TYPES.BUY_CONSUMABLE) {
    const item = config.consumables.find((c) => c.id === payload.itemId);
    if (!item) return view;
    const cur = me.inventory[item.id] || 0;
    const prevPurchased = me.consumablePurchases?.[item.id] || 0;
    const discountPercent = getActiveDistrictSynergies({
      sectorsMap: view.sectors,
      teamId: me.teamId,
      config,
    }).consumableDiscountPercent || 0;
    const cost = getConsumableCost({
      baseCost: item.cost,
      purchaseCount: prevPurchased,
      config,
      discountPercent,
    });
    if (cur >= item.maxStack || me.credits < cost) return view;
    return {
      ...view,
      me: {
        ...me,
        credits: me.credits - cost,
        inventory: { ...me.inventory, [item.id]: cur + 1 },
        consumablePurchases: {
          ...(me.consumablePurchases || {}),
          [item.id]: prevPurchased + 1,
        },
      },
    };
  }

  // 9. COMPRAR UPGRADE / DOUTRINA
  if (type === ACTION_TYPES.BUY_UPGRADE) {
    const up = config.upgrades.find((u) => u.id === payload.upgradeId);
    if (!up || me.upgrades.includes(up.id) || me.credits < up.cost) return view;
    if (up.requires && !me.upgrades.includes(up.requires)) return view;

    const nextUpgrades = [...me.upgrades, up.id];
    const nextFw = nextUpgrades.includes('firewall_2') ? 2 : nextUpgrades.includes('firewall_1') ? 1 : 0;
    const tempMe = { ...me, upgrades: nextUpgrades };
    const inc = recalcMyIncome(tempMe, view.sectors, config);

    return {
      ...view,
      me: {
        ...me,
        credits: me.credits - up.cost,
        upgrades: nextUpgrades,
        firewallLevel: nextFw,
        ...inc,
      },
    };
  }

  // 10. ATIVAR ESCUDO PROATIVO (20s)
  if (type === ACTION_TYPES.APPLY_SHIELD) {
    const sector = view.sectors[payload.sectorId];
    if (!sector || sector.ownerTeamId !== me.teamId) return view;
    if ((me.inventory.sector_shield || 0) <= 0 || sector.shieldSeconds > 0 || (sector.shieldCooldownSeconds || 0) > 0) {
      return view;
    }
    if ((sector.activeSieges || []).length > 0) return view;

    return {
      ...view,
      me: {
        ...me,
        inventory: { ...me.inventory, sector_shield: me.inventory.sector_shield - 1 },
      },
      sectors: {
        ...view.sectors,
        [sector.id]: { ...sector, shieldSeconds: config.territory.shieldDurationSeconds },
      },
    };
  }

  // 11. CARGA DE BRECHA (ESTOURAR ESCUDO OU DESLIGAR MINERADOR 30s)
  if (type === ACTION_TYPES.USE_BREACH_CHARGE) {
    const sector = view.sectors[payload.sectorId];
    if (!sector || !sector.ownerTeamId || sector.ownerTeamId === me.teamId) return view;
    if ((me.inventory.breach_charge || 0) <= 0) return view;

    const hasShield = sector.shieldSeconds > 0;
    const hasActiveMiner = sector.hasMiner && (sector.minerDisabledSeconds || 0) <= 0;
    if (!hasShield && !hasActiveMiner) return view;

    const nextSector = hasShield
      ? { ...sector, shieldSeconds: 0, shieldCooldownSeconds: config.territory.shieldCooldownSeconds ?? 40 }
      : { ...sector, minerDisabledSeconds: config.territory.breachMinerDisableSeconds ?? 30 };

    return {
      ...view,
      me: {
        ...me,
        inventory: { ...me.inventory, breach_charge: me.inventory.breach_charge - 1 },
      },
      sectors: { ...view.sectors, [sector.id]: nextSector },
    };
  }

  // 12. VARRER PISTA
  if (type === ACTION_TYPES.SCAN_SECTOR) {
    const sector = view.sectors[payload.sectorId];
    const cost = config.territory.scanCost;
    if (!sector || sector.ownerTeamId !== me.teamId || me.treasureFound || me.credits < cost) return view;

    const stationed = me.roster.filter((h) => h.status === HUNTER_STATUS.STATIONED && h.sectorId === sector.id);
    if (!stationed.length) return view;
    const fastest = Math.min(...stationed.map((h) => config.ranks[h.rank].actionSeconds));
    const districtOpsCut = getActiveDistrictSynergies({ sectorsMap: view.sectors, teamId: me.teamId, config }).opsTimeReductionSeconds || 0;
    const duration = Math.max(1, fastest - (me.upgrades.includes('rapid_ops') ? 2 : 0) - districtOpsCut);

    return {
      ...view,
      me: { ...me, credits: me.credits - cost },
      myTasks: [
        ...view.myTasks,
        {
          id: `opt_scan_${sector.id}`,
          type: TASK_TYPE.SCAN,
          label: `Varrer ${sector.name}`,
          sectorId: sector.id,
          prepId: null,
          remaining: duration,
          totalSeconds: duration,
        },
      ],
    };
  }

  // 13. TRAVAR COFRE DO TESOURO (respeita desconto de Pioneiro)
  if (type === ACTION_TYPES.LOCK_TREASURE) {
    const cost = me.lockCost ?? config.treasure.lockCost;
    if (!me.treasureFound || me.treasureLocked || me.credits < cost) return view;
    return {
      ...view,
      me: {
        ...me,
        credits: me.credits - cost,
        treasureLocked: true,
        progressPercent: Math.max(me.progressPercent, config.treasure.lockProgress),
      },
    };
  }

  // 14. INICIAR PREPARO DO COFRE
  if (type === ACTION_TYPES.START_PREP) {
    const prep = config.treasure.prepTasks.find((p) => p.id === payload.prepId);
    const hunter = me.roster.find((h) => h.id === payload.hunterId && h.status === HUNTER_STATUS.IDLE);
    if (!prep || !hunter || !me.treasureLocked || me.credits < prep.cost) return view;

    const cut = hunter.rank === 'S' ? 5 : hunter.rank === 'A' ? 4 : hunter.rank === 'B' ? 2 : 0;
    const duration = Math.max(2, prep.baseSeconds - cut - (me.upgrades.includes('rapid_ops') ? 2 : 0));
    const taskId = `opt_prep_${prep.id}`;

    return {
      ...view,
      me: {
        ...me,
        credits: me.credits - prep.cost,
        roster: me.roster.map((h) => (h.id === hunter.id ? { ...h, status: HUNTER_STATUS.BUSY, taskId } : h)),
        idleCount: Math.max(0, me.idleCount - 1),
      },
      myTasks: [
        ...view.myTasks,
        {
          id: taskId,
          type: TASK_TYPE.PREP,
          label: prep.name,
          sectorId: null,
          prepId: prep.id,
          remaining: duration,
          totalSeconds: duration,
        },
      ],
    };
  }

  // 15. INICIAR EXTRAÇÃO
  if (type === ACTION_TYPES.START_EXTRACTION) {
    const cost = config.treasure.extractionCost;
    if (!me.treasureLocked || me.credits < cost) return view;
    return {
      ...view,
      me: {
        ...me,
        credits: me.credits - cost,
        status: TEAM_STATUS.EXTRACTING,
        extractingRemaining: config.match.extractionSeconds,
        progressPercent: 95,
      },
    };
  }

  // 16. RECEBER CONTRATO PRONTO
  if (type === ACTION_TYPES.CLAIM_REQUEST) {
    const req = view.requests.find((r) => r.id === payload.requestId && r.isReady);
    if (!req) return view;
    return {
      ...view,
      me: { ...me, credits: me.credits + req.reward },
      requests: view.requests.filter((r) => r.id !== req.id),
    };
  }

  // 17. RECRUTAR CAÇADOR DA REDE
  if (type === ACTION_TYPES.HIRE_HUNTER_OFFER) {
    const offer = view.hunterOffers.find((o) => o.id === payload.offerId);
    if (!offer || me.idleCount >= config.match.maxIdleHunters) return view;
    const discountPercent = getActiveDistrictSynergies({
      sectorsMap: view.sectors,
      teamId: me.teamId,
      config,
    }).hireDiscountPercent || 0;
    const cost = getHunterHireCost({
      rank: offer.rank,
      totalHunters: me.roster.length,
      config,
      discountPercent,
    });
    if (me.credits < cost) return view;

    const newHunter = {
      id: `${OPTIMISTIC_HUNTER_PREFIX}${offer.id}`,
      name: offer.name,
      rank: offer.rank,
      status: HUNTER_STATUS.IDLE,
      sectorId: null,
      taskId: null,
      siegeId: null,
      injuryTimer: 0,
      isOptimistic: true,
    };

    return {
      ...view,
      me: {
        ...me,
        credits: me.credits - cost,
        roster: [...me.roster, newHunter],
        idleCount: me.idleCount + 1,
      },
      hunterOffers: view.hunterOffers.filter((o) => o.id !== offer.id),
    };
  }

  // 18. DISPARAR HACKER EM RIVAL
  if (type === ACTION_TYPES.HIRE_HACKER_OFFER) {
    const offer = view.hackerOffers.find((o) => o.id === payload.offerId);
    const target = view.opponents.find((o) => o.teamId === payload.targetTeamId);
    if (!offer || !target || target.isHackBusy || me.credits < offer.cost) return view;

    return {
      ...view,
      me: { ...me, credits: me.credits - offer.cost },
      opponents: view.opponents.map((opp) =>
        opp.teamId === target.teamId ? { ...opp, isHackBusy: true } : opp
      ),
      hackerOffers: view.hackerOffers.filter((o) => o.id !== offer.id),
      myHacks: [
        ...view.myHacks,
        {
          id: `opt_hack_${offer.id}`,
          direction: 'OUTGOING',
          attackerTeamId: me.teamId,
          attackerCodename: me.codename,
          targetTeamId: target.teamId,
          targetCodename: target.codename,
          hackerCodename: offer.codename,
          hackerRank: offer.rank,
          opLabel: offer.op.label,
          remaining: 8,
          totalSeconds: 8,
        },
      ],
    };
  }

  // 19. INICIAR CERCO TERRITORIAL (feedback visual instantâneo enquanto o servidor gera o minigame)
  if (type === ACTION_TYPES.START_SECTOR_SIEGE) {
    const sector = view.sectors[payload.sectorId];
    const cost = config.territory.rivalInvasionCost;
    const requestedIds = Array.isArray(payload.hunterIds) ? payload.hunterIds : [];
    const squad = me.roster.filter((h) => requestedIds.includes(h.id) && h.status === HUNTER_STATUS.IDLE);
    if (!sector || !sector.ownerTeamId || sector.ownerTeamId === me.teamId || sector.shieldSeconds > 0) return view;
    if (squad.length === 0 || me.credits < cost || me.activeModal) return view;

    const squadSet = new Set(squad.map((h) => h.id));
    const atkPower = getSquadPower(squad, config);
    const optSiege = {
      id: `opt_siege_${sector.id}`,
      attackerTeamId: me.teamId,
      attackerCodename: me.codename,
      attackerColor: me.color,
      defenderTeamId: sector.ownerTeamId,
      attackerPower: atkPower,
      defenderPower: Math.max(1, sector.garrisonPower),
      remaining: 10,
      totalSeconds: 10,
    };

    return {
      ...view,
      me: {
        ...me,
        credits: me.credits - cost,
        roster: me.roster.map((h) => (squadSet.has(h.id) ? { ...h, status: HUNTER_STATUS.BUSY, siegeId: optSiege.id } : h)),
        idleCount: Math.max(0, me.idleCount - squad.length),
      },
      sectors: {
        ...view.sectors,
        [sector.id]: {
          ...sector,
          activeSieges: [...(sector.activeSieges || []), optSiege],
        },
      },
    };
  }

  // 20. PURGE SELETIVO (fecha o modal em 0ms!)
  if (type === ACTION_TYPES.USE_AUTO_PURGE) {
    const modal = me.activeModal;
    if (!modal || modal.kind !== 'HACKER_DEFENSE' || modal.canAutoPurge === false) return view;
    if ((me.inventory.auto_purge || 0) <= 0) return view;

    const fw = me.firewallLevel || 0;
    const lockSec = config.pvp?.lockdownByFirewallLevel?.[String(fw)] ?? 10 + fw * 4;
    return {
      ...view,
      me: {
        ...me,
        inventory: { ...me.inventory, auto_purge: me.inventory.auto_purge - 1 },
        lockdownRemaining: lockSec,
        activeModal: null,
        lastModalResult: {
          modalId: modal.id,
          kind: modal.kind,
          outcome: 'PURGED',
          hackerRank: modal.hackerRank,
        },
      },
    };
  }

  return view;
}

export function applyPendingOptimisticActions({ baseView, pendingOps, config }) {
  if (!baseView || !Array.isArray(pendingOps) || pendingOps.length === 0) return baseView;
  let projected = baseView;
  for (const op of pendingOps) {
    projected = applyOptimisticActionToView({
      view: projected,
      type: op.type,
      payload: op.payload,
      config,
    });
  }
  return projected;
}
