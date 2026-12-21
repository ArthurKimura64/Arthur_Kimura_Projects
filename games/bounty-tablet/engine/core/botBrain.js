import {
  getSquadPower,
  analyzeScansMap,
} from '../utils.js';
import {
  TEAM_STATUS,
  HUNTER_STATUS,
  TASK_TYPE,
  ACTION_TYPES,
} from './constants.js';
import {
  getTeam,
  getTeamIdleHunters,
  getTeamStationedHunters,
  getTeamOwnedSectors,
  getTeamFirewallLevel,
  getTeamHireCost,
  getTeamProgressPercent,
  getSectorGarrison,
  isTeamInLockdown,
} from './selectors.js';
import { isRequestReadyForTeam } from './requestSystem.js';

function chooseBestSquad(idleUnits, targetPower, config) {
  if (!idleUnits.length) return [];
  const sorted = [...idleUnits].sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power);
  let best = null;
  let bestScore = Infinity;
  const n = sorted.length;

  for (let mask = 1; mask < (1 << n); mask += 1) {
    let power = 0;
    const picked = [];
    for (let i = 0; i < n; i += 1) {
      if (mask & (1 << i)) {
        power += config.ranks[sorted[i].rank].power;
        picked.push(sorted[i]);
      }
    }
    if (power >= targetPower) {
      const score = (power - targetPower) * 100 + picked.length;
      if (score < bestScore) {
        bestScore = score;
        best = picked;
      }
    }
  }
  return best || sorted;
}

function findRecallCandidate({ state, team, config, allowMinerRecall = false, allowTreasureExtra = false }) {
  const owned = getTeamOwnedSectors({ state, teamId: team.teamId });
  const candidates = [];

  for (const s of owned) {
    const stationed = getTeamStationedHunters({ team, sectorId: s.id });
    if (stationed.length === 0) continue;

    if (s.id === state.treasureSectorId) {
      if (allowTreasureExtra && stationed.length >= 2) {
        const extra = [...stationed].sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power)[0];
        candidates.push({ hunterId: extra.id, score: 85 });
      }
      continue;
    }

    if (stationed.length >= 2) {
      const unit = [...stationed].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
      candidates.push({ hunterId: unit.id, score: 100 - s.tier * 10 });
    } else if (owned.length >= 2 && (!s.hasMiner || allowMinerRecall)) {
      const penalty = s.hasMiner ? 45 : 0;
      candidates.push({ hunterId: stationed[0].id, score: 50 - s.tier * 12 - penalty });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.hunterId || null;
}

function computeSavingsReserve({ state, team, ownsTreasure, config }) {
  if (!ownsTreasure) return 0;
  if (team.treasureLocked) {
    if (team.completedPreps.length >= config.treasure.prepTasks.length) {
      return config.treasure.extractionCost;
    }
    const nextPrep = config.treasure.prepTasks.find((p) => !team.completedPreps.includes(p.id));
    return nextPrep ? nextPrep.cost : 0;
  }
  if (team.treasureFound) return config.treasure.lockCost;
  return 0;
}

// Função pura: lê o ServerState e devolve até 3 ações padrão (exatamente como um jogador humano!)
export function decideBotActions({ state, botTeamId, config, world }) {
  const team = getTeam({ state, teamId: botTeamId });
  if (!team || !team.isBot || team.status !== TEAM_STATUS.ACTIVE) return [];

  const profile =
    world.rivals.find((r) => r.id === team.botProfileId) ||
    world.rivals[0];

  const actions = [];
  let projectedCredits = team.credits;
  const usedHunterIds = new Set();
  const owned = getTeamOwnedSectors({ state, teamId: botTeamId });
  const treasureSector = state.sectors[state.treasureSectorId];
  const ownsTreasure = treasureSector?.ownerTeamId === botTeamId;
  const clues = analyzeScansMap(state.sectors, team.scannedSectors);
  const treasureReserve = computeSavingsReserve({ state, team, ownsTreasure, config });
  const initialMinersOwned = owned.filter((s) => s.hasMiner).length;
  const cheapestUnmined = owned
    .filter((s) => !s.hasMiner)
    .sort((a, b) => a.tier - b.tier)[0];
  const firstMinerReserve =
    initialMinersOwned === 0
      ? (cheapestUnmined ? config.sectorTiers[String(cheapestUnmined.tier)].minerCost : config.sectorTiers['2'].minerCost)
      : 0;
  const reserve = Math.max(treasureReserve, firstMinerReserve);

  const availableIdle = () =>
    getTeamIdleHunters({ team }).filter((h) => !usedHunterIds.has(h.id));

  const queue = (type, payload, cost = 0, consumedIds = []) => {
    if (actions.length >= 3) return false;
    if (projectedCredits < cost) return false;
    projectedCredits -= cost;
    for (const id of consumedIds) usedHunterIds.add(id);
    actions.push({ type, payload });
    return true;
  };

  // -------------------------------------------------------------------------
  // 0. ENTREGAR CONTRATOS PRONTOS DA REDE COMPARTILHADA (mesmo mural dos humanos!)
  // -------------------------------------------------------------------------
  for (const req of state.requests) {
    if (isRequestReadyForTeam(req, state, botTeamId, config)) {
      actions.push({ type: ACTION_TYPES.CLAIM_REQUEST, payload: { requestId: req.id } });
      projectedCredits += req.reward;
      if (actions.length >= 3) return actions;
    }
  }

  // -------------------------------------------------------------------------
  // 1. REAÇÃO DEFENSIVA A CERCOS ATIVOS (Escudo em setor sob ataque!)
  // -------------------------------------------------------------------------
  const incomingSiege = state.activeSieges
    .filter((s) => s.defenderTeamId === botTeamId)
    .sort((a, b) => {
      const aPri = a.sectorId === state.treasureSectorId ? 100 : (state.sectors[a.sectorId]?.tier || 1) * 10;
      const bPri = b.sectorId === state.treasureSectorId ? 100 : (state.sectors[b.sectorId]?.tier || 1) * 10;
      return bPri - aPri;
    })[0];

  // Reação defensiva durante cerco: reforça guarnição OU promove defensor no ato!
  if (incomingSiege) {
    const sec = state.sectors[incomingSiege.sectorId];
    const important = sec && (sec.id === state.treasureSectorId || sec.hasMiner || sec.tier >= 3);
    if (important) {
      const stationed = getTeamStationedHunters({ team, sectorId: sec.id });
      const idle = availableIdle();
      if (stationed.length < config.match.maxSectorGarrison && idle.length > 0) {
        const strong = [...idle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
        queue(ACTION_TYPES.REINFORCE_SECTOR, { sectorId: sec.id, hunterId: strong.id }, 0, [strong.id]);
      } else if (stationed.length > 0) {
        const promotableGuard = [...stationed]
          .filter((h) => config.ranks[h.rank]?.nextRank)
          .sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power)[0];
        if (promotableGuard) {
          const nextRank = config.ranks[promotableGuard.rank].nextRank;
          const pCost = config.ranks[nextRank].promoteCost;
          if (projectedCredits >= pCost) {
            queue(ACTION_TYPES.PROMOTE_HUNTER, { hunterId: promotableGuard.id }, pCost);
          }
        }
      }
    }
  }

  // Curar caçador forte ferido (usa Kit Médico existente ou compra 1 para Rank A/S!)
  const topInjured = team.roster
    .filter((h) => h.status === HUNTER_STATUS.INJURED)
    .sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
  if (topInjured) {
    if ((team.inventory.medkit || 0) > 0) {
      queue(ACTION_TYPES.HEAL_HUNTER, { hunterId: topInjured.id });
    } else if ((topInjured.rank === 'A' || topInjured.rank === 'S') && topInjured.injuryTimer >= 8) {
      const medItem = config.consumables.find((c) => c.id === 'medkit');
      if (medItem && projectedCredits - reserve >= medItem.cost) {
        if (queue(ACTION_TYPES.BUY_CONSUMABLE, { itemId: 'medkit' }, medItem.cost)) {
          queue(ACTION_TYPES.HEAL_HUNTER, { hunterId: topInjured.id });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. ANTI-EXTRAÇÃO: invadir setor do Tesouro se outra equipe estiver extraindo!
  // -------------------------------------------------------------------------
  const extractingEnemy = state.teamOrder
    .map((tid) => state.teams[tid])
    .find((t) => t.teamId !== botTeamId && t.status === TEAM_STATUS.EXTRACTING);

  if (extractingEnemy) {
    const empOffer = state.hackerOffers.find(
      (h) => (h.isEmergencyEmp || h.op.requiresExtracting) && projectedCredits >= h.cost
    );
    const enemyAlreadyHacked = state.activeHacks.some((h) => h.targetTeamId === extractingEnemy.teamId);
    if (empOffer && !enemyAlreadyHacked && (extractingEnemy.isBot || !extractingEnemy.activeModal)) {
      if (queue(ACTION_TYPES.HIRE_HACKER_OFFER, { offerId: empOffer.id, targetTeamId: extractingEnemy.teamId }, empOffer.cost)) {
        return actions;
      }
    }
  }

  // Se o extrator blindou o Tesouro com Escudo, bot usa Carga de Brecha (ou compra) para estourar!
  if (extractingEnemy && treasureSector && treasureSector.ownerTeamId === extractingEnemy.teamId && treasureSector.shieldSeconds > 0) {
    if ((team.inventory.breach_charge || 0) > 0) {
      if (queue(ACTION_TYPES.USE_BREACH_CHARGE, { sectorId: treasureSector.id })) return actions;
    } else {
      const breachItem = config.consumables.find((c) => c.id === 'breach_charge');
      if (breachItem && projectedCredits >= breachItem.cost) {
        if (queue(ACTION_TYPES.BUY_CONSUMABLE, { itemId: 'breach_charge' }, breachItem.cost)) {
          queue(ACTION_TYPES.USE_BREACH_CHARGE, { sectorId: treasureSector.id });
          return actions;
        }
      }
    }
  }

  if (extractingEnemy && treasureSector && treasureSector.ownerTeamId === extractingEnemy.teamId && treasureSector.shieldSeconds === 0) {
    const idle = availableIdle();
    const alreadySieging = state.activeSieges.some(
      (s) => s.attackerTeamId === botTeamId && s.sectorId === treasureSector.id
    );
    if (!alreadySieging && projectedCredits >= config.territory.rivalInvasionCost) {
      if (idle.length > 0) {
        const garrison = getSectorGarrison({ state, sectorId: treasureSector.id, config });
        const squad = chooseBestSquad(idle, Math.max(1, garrison.power), config);
        if (getSquadPower(squad, config) / Math.max(1, garrison.power) >= 0.5) {
          queue(
            ACTION_TYPES.START_SECTOR_SIEGE,
            { sectorId: treasureSector.id, hunterIds: squad.map((h) => h.id) },
            config.territory.rivalInvasionCost,
            squad.map((h) => h.id)
          );
          return actions;
        }
      } else {
        const recallId = findRecallCandidate({ state, team, config, allowMinerRecall: true, allowTreasureExtra: true });
        if (recallId) queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: recallId });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. BASE ECONÔMICA (Mineradores por riqueza, priorizando o 1º minerador)
  // -------------------------------------------------------------------------
  let currentMiners = owned.filter((s) => s.hasMiner).length;
  if (currentMiners < profile.desiredMiners) {
    const noMiner = owned
      .filter((s) => !s.hasMiner)
      .sort((a, b) => (currentMiners === 0 ? a.tier - b.tier : b.tier - a.tier));
    if (noMiner.length > 0) {
      const target = noMiner[0];
      const cost = config.sectorTiers[String(target.tier)].minerCost;
      const budget = currentMiners < 2 ? projectedCredits : projectedCredits - treasureReserve;
      if (budget >= cost) {
        if (queue(ACTION_TYPES.INSTALL_MINER, { sectorId: target.id }, cost)) {
          currentMiners += 1;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. PROGRESSÃO NO TESOURO MAIOR COMPARTILHADO
  // -------------------------------------------------------------------------
  const myTasks = state.activeTasks.filter((t) => t.teamId === botTeamId);
  const myBusyOnPrep = myTasks.some((t) => t.type === TASK_TYPE.PREP);
  const myBusyOnScan = myTasks.some((t) => t.type === TASK_TYPE.SCAN);

  if (team.treasureLocked) {
    if (ownsTreasure) {
      if (team.completedPreps.length >= config.treasure.prepTasks.length) {
        if (projectedCredits >= config.treasure.extractionCost) {
          // Protege o Tesouro com Escudo se tiver no estoque antes de extrair!
          if ((team.inventory.sector_shield || 0) > 0 && treasureSector.shieldSeconds === 0 && (treasureSector.shieldCooldownSeconds || 0) === 0 && !state.activeSieges.some((s) => s.sectorId === treasureSector.id)) {
            queue(ACTION_TYPES.APPLY_SHIELD, { sectorId: treasureSector.id });
          }
          queue(ACTION_TYPES.START_EXTRACTION, {}, config.treasure.extractionCost);
          return actions;
        }
      } else if (!myBusyOnPrep) {
        const nextPrep = config.treasure.prepTasks.find((p) => !team.completedPreps.includes(p.id));
        if (nextPrep && projectedCredits >= nextPrep.cost) {
          const idle = availableIdle();
          if (idle.length > 0) {
            const best = [...idle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
            queue(ACTION_TYPES.START_PREP, { prepId: nextPrep.id, hunterId: best.id }, nextPrep.cost, [best.id]);
          } else {
            const recallId = findRecallCandidate({ state, team, config, allowMinerRecall: false, allowTreasureExtra: true });
            if (recallId) queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: recallId });
          }
        }
      }
    } else if (treasureSector) {
      // Perdeu o setor do Tesouro: retomar!
      const idle = availableIdle();
      if (idle.length === 0) {
        const recallId = findRecallCandidate({ state, team, config, allowMinerRecall: true, allowTreasureExtra: true });
        if (recallId) queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: recallId });
      } else if (!treasureSector.ownerTeamId) {
        const capRunning = myTasks.some((t) => t.type === TASK_TYPE.CAPTURE && t.sectorId === treasureSector.id);
        if (!capRunning && projectedCredits >= config.territory.neutralCaptureCost) {
          const best = [...idle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
          queue(ACTION_TYPES.CAPTURE_NEUTRAL, { sectorId: treasureSector.id, hunterId: best.id }, config.territory.neutralCaptureCost, [best.id]);
        }
      } else if (treasureSector.shieldSeconds === 0 && projectedCredits >= config.territory.rivalInvasionCost) {
        const garrison = getSectorGarrison({ state, sectorId: treasureSector.id, config });
        const squad = chooseBestSquad(idle, Math.max(1, garrison.power), config);
        if (getSquadPower(squad, config) / Math.max(1, garrison.power) >= profile.minAttackRatio) {
          queue(
            ACTION_TYPES.START_SECTOR_SIEGE,
            { sectorId: treasureSector.id, hunterIds: squad.map((h) => h.id) },
            config.territory.rivalInvasionCost,
            squad.map((h) => h.id)
          );
        }
      }
    }
  } else if (team.treasureFound && treasureSector) {
    if (ownsTreasure) {
      if (projectedCredits >= config.treasure.lockCost) {
        queue(ACTION_TYPES.LOCK_TREASURE, {}, config.treasure.lockCost);
      }
    } else {
      const idle = availableIdle();
      if (idle.length === 0) {
        const recallId = findRecallCandidate({ state, team, config, allowMinerRecall: true, allowTreasureExtra: true });
        if (recallId) queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: recallId });
      } else if (!treasureSector.ownerTeamId) {
        const capRunning = myTasks.some((t) => t.type === TASK_TYPE.CAPTURE && t.sectorId === treasureSector.id);
        if (!capRunning && projectedCredits >= config.territory.neutralCaptureCost) {
          const best = [...idle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
          queue(ACTION_TYPES.CAPTURE_NEUTRAL, { sectorId: treasureSector.id, hunterId: best.id }, config.territory.neutralCaptureCost, [best.id]);
        }
      } else if (treasureSector.shieldSeconds === 0 && projectedCredits >= config.territory.rivalInvasionCost) {
        const garrison = getSectorGarrison({ state, sectorId: treasureSector.id, config });
        const squad = chooseBestSquad(idle, Math.max(1, garrison.power), config);
        if (getSquadPower(squad, config) / Math.max(1, garrison.power) >= profile.minAttackRatio) {
          queue(
            ACTION_TYPES.START_SECTOR_SIEGE,
            { sectorId: treasureSector.id, hunterIds: squad.map((h) => h.id) },
            config.territory.rivalInvasionCost,
            squad.map((h) => h.id)
          );
        }
      }
    }
  } else if (!myBusyOnScan && (currentMiners >= 1 || projectedCredits >= firstMinerReserve + config.territory.scanCost) && projectedCredits >= config.territory.scanCost) {
    const scannable = owned
      .filter((s) => !team.scannedSectors[s.id] && !clues.ruledOutIds.has(s.id))
      .sort((a, b) => {
        const aSus = clues.suspectIds.has(a.id) ? 100 : 0;
        const bSus = clues.suspectIds.has(b.id) ? 100 : 0;
        return (bSus + b.neighbors.length) - (aSus + a.neighbors.length);
      });
    if (scannable.length > 0) {
      queue(ACTION_TYPES.SCAN_SECTOR, { sectorId: scannable[0].id }, config.territory.scanCost);
    }
  }

  // -------------------------------------------------------------------------
  // 5. ARSENAL MULTIPLAYER (Doutrinas determinísticas + Consumíveis de counterplay)
  // -------------------------------------------------------------------------
  const spendable = projectedCredits - reserve;
  const fwLevel = getTeamFirewallLevel({ team });

  if ((team.inventory.breach_charge || 0) > 0) {
    const breachTarget = Object.values(state.sectors)
      .filter(
        (s) =>
          s.ownerTeamId &&
          s.ownerTeamId !== botTeamId &&
          (s.shieldSeconds > 0 || (s.hasMiner && (s.minerDisabledSeconds || 0) <= 0 && s.tier >= 3))
      )
      .sort((a, b) => (b.shieldSeconds > 0 ? 100 : 0) + b.tier * 10 - ((a.shieldSeconds > 0 ? 100 : 0) + a.tier * 10))[0];
    if (breachTarget) {
      queue(ACTION_TYPES.USE_BREACH_CHARGE, { sectorId: breachTarget.id });
    }
  }

  if (!team.upgrades.includes('rapid_ops') && currentMiners >= 1 && spendable >= 260) {
    const u = config.upgrades.find((x) => x.id === 'rapid_ops');
    if (u && spendable >= u.cost + 40) queue(ACTION_TYPES.BUY_UPGRADE, { upgradeId: u.id }, u.cost);
  } else if (fwLevel === 0 && currentMiners >= 1 && spendable >= 300) {
    const fw1 = config.upgrades.find((u) => u.id === 'firewall_1');
    if (fw1 && spendable >= fw1.cost + 50) queue(ACTION_TYPES.BUY_UPGRADE, { upgradeId: 'firewall_1' }, fw1.cost);
  } else if (!team.upgrades.includes('collect_logistics') && currentMiners >= 2) {
    const logUp = config.upgrades.find((u) => u.id === 'collect_logistics');
    if (logUp && spendable >= logUp.cost + 60) queue(ACTION_TYPES.BUY_UPGRADE, { upgradeId: 'collect_logistics' }, logUp.cost);
  } else if (ownsTreasure && !team.upgrades.includes('fortification')) {
    const fort = config.upgrades.find((u) => u.id === 'fortification');
    if (fort && spendable >= fort.cost + 50) queue(ACTION_TYPES.BUY_UPGRADE, { upgradeId: 'fortification' }, fort.cost);
  } else if (!team.upgrades.includes('assault_doctrine') && profile.aggressionChance >= 50) {
    const asslt = config.upgrades.find((u) => u.id === 'assault_doctrine');
    if (asslt && spendable >= asslt.cost + 60) queue(ACTION_TYPES.BUY_UPGRADE, { upgradeId: 'assault_doctrine' }, asslt.cost);
  } else if (ownsTreasure && (team.inventory.sector_shield || 0) === 0) {
    const shieldItem = config.consumables.find((c) => c.id === 'sector_shield');
    if (shieldItem && spendable >= shieldItem.cost + 40) {
      queue(ACTION_TYPES.BUY_CONSUMABLE, { itemId: 'sector_shield' }, shieldItem.cost);
    }
  } else if (team.treasureLocked && fwLevel === 1) {
    const fw2 = config.upgrades.find((u) => u.id === 'firewall_2');
    if (fw2 && spendable >= fw2.cost + 40) queue(ACTION_TYPES.BUY_UPGRADE, { upgradeId: 'firewall_2' }, fw2.cost);
  } else if (!team.upgrades.includes('infirmary') && currentMiners >= 2 && (team.roster.some((h) => h.status === HUNTER_STATUS.INJURED) || spendable >= 320)) {
    const inf = config.upgrades.find((u) => u.id === 'infirmary');
    if (inf && spendable >= inf.cost + 40) queue(ACTION_TYPES.BUY_UPGRADE, { upgradeId: 'infirmary' }, inf.cost);
  } else if (team.treasureLocked && (team.inventory.auto_purge || 0) === 0) {
    const purgeItem = config.consumables.find((c) => c.id === 'auto_purge');
    if (purgeItem && spendable >= purgeItem.cost + 60) {
      queue(ACTION_TYPES.BUY_CONSUMABLE, { itemId: 'auto_purge' }, purgeItem.cost);
    }
  } else if ((team.inventory.breach_charge || 0) === 0 && currentMiners >= 2) {
    const juicyBreachTarget = Object.values(state.sectors).some(
      (s) => s.ownerTeamId && s.ownerTeamId !== botTeamId && (s.shieldSeconds > 0 || (s.hasMiner && (s.minerDisabledSeconds || 0) <= 0 && s.tier >= 4))
    );
    const breachItem = config.consumables.find((c) => c.id === 'breach_charge');
    if (juicyBreachTarget && breachItem && spendable >= breachItem.cost + 70) {
      queue(ACTION_TYPES.BUY_CONSUMABLE, { itemId: 'breach_charge' }, breachItem.cost);
    }
  }

  // -------------------------------------------------------------------------
  // 6. RECRUTAMENTO NO POOL COMPARTILHADO E PROMOÇÃO
  // -------------------------------------------------------------------------
  const idleNow = availableIdle();
  const needsUnit = idleNow.length === 0 && currentMiners >= 1 && (team.treasureFound || team.roster.length < 3);
  const hireReserve = needsUnit ? 0 : reserve;
  if (idleNow.length < Math.min(3, config.match.maxIdleHunters) && state.hunterOffers.length > 0) {
    const affordable = state.hunterOffers
      .map((offer) => ({ offer, cost: getTeamHireCost({ team, rank: offer.rank, config }) }))
      .filter(({ cost }) => projectedCredits - hireReserve >= cost + 25)
      .sort((a, b) => config.ranks[b.offer.rank].power - config.ranks[a.offer.rank].power);

    if (affordable.length > 0 && (needsUnit || Math.random() < 0.55)) {
      const { offer, cost } = affordable[0];
      queue(ACTION_TYPES.HIRE_HUNTER_OFFER, { offerId: offer.id }, cost);
    }
  }

  if ((team.botMemory?.promoteCooldown ?? 1) === 0) {
    const promotable = team.roster
      .filter((h) => (h.status === HUNTER_STATUS.IDLE || h.status === HUNTER_STATUS.STATIONED) && config.ranks[h.rank].nextRank)
      .sort((a, b) => {
        const aPrio = a.sectorId === state.treasureSectorId ? 100 : a.status === HUNTER_STATUS.IDLE ? 50 : 10;
        const bPrio = b.sectorId === state.treasureSectorId ? 100 : b.status === HUNTER_STATUS.IDLE ? 50 : 10;
        return (bPrio - aPrio) || (config.ranks[a.rank].power - config.ranks[b.rank].power);
      })[0];

    if (promotable) {
      const nextRank = config.ranks[promotable.rank].nextRank;
      const pCost = config.ranks[nextRank].promoteCost;
      if (projectedCredits - reserve >= pCost + 60) {
        queue(ACTION_TYPES.PROMOTE_HUNTER, { hunterId: promotable.id }, pCost);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 7. EXPANSÃO, REFORÇO DE GUARNIÇÃO & BUSCA NO MAPA (TEMPO REAL)
  // -------------------------------------------------------------------------
  const availAfter = availableIdle();
  const keepOneForPrep = team.treasureLocked && team.completedPreps.length < config.treasure.prepTasks.length;

  // Fortificar o Tesouro com 2ª guarnição (ou substituir Rank C fraco por unidade mais forte livre!)
  if (ownsTreasure && availAfter.length > (keepOneForPrep ? 1 : 0)) {
    const tGuard = getTeamStationedHunters({ team, sectorId: state.treasureSectorId });
    const strongestIdle = [...availAfter].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
    if (tGuard.length < config.match.maxSectorGarrison) {
      queue(ACTION_TYPES.REINFORCE_SECTOR, { sectorId: state.treasureSectorId, hunterId: strongestIdle.id }, 0, [strongestIdle.id]);
    } else if (tGuard.length === config.match.maxSectorGarrison) {
      const weakestGuard = [...tGuard].sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power)[0];
      if (config.ranks[strongestIdle.rank].power >= config.ranks[weakestGuard.rank].power * 2) {
        queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: weakestGuard.id });
      }
    }
  }

  // Anti-deadlock de busca: se não achou Tesouro e não tem nada pra varrer nem livres, recolhe 1
  const hasUnscannedOwn = owned.some((s) => !team.scannedSectors[s.id] && !clues.ruledOutIds.has(s.id));
  if (!team.treasureFound && !hasUnscannedOwn && availAfter.length === 0 && myTasks.length === 0) {
    const recallId = findRecallCandidate({
      state,
      team,
      config,
      allowMinerRecall: projectedCredits < 120,
      allowTreasureExtra: true,
    });
    if (recallId) queue(ACTION_TYPES.RECALL_HUNTER, { hunterId: recallId });
  }

  // Setores marcados por Contratos ativos da Rede recebem bônus tático na expansão!
  const contractSectorBonus = new Set();
  for (const r of state.requests) {
    if (r.sectorId) contractSectorBonus.add(r.sectorId);
    if (Array.isArray(r.sectorIds)) {
      for (const sid of r.sectorIds) contractSectorBonus.add(sid);
    }
  }

  const idleForExpand = availableIdle();
  const hasUnownedSuspect =
    !team.treasureFound &&
    [...clues.suspectIds].some((id) => state.sectors[id] && state.sectors[id].ownerTeamId !== botTeamId);
  const canExpandNow = owned.length < profile.maxSectors || hasUnownedSuspect;

  if (idleForExpand.length > (keepOneForPrep ? 1 : 0) && canExpandNow) {
    const scoreSector = (s) => {
      if (s.ownerTeamId === botTeamId) return -9999;
      let score = s.tier * 12;
      if (currentMiners === 0 && !team.treasureFound) {
        score = s.tier === 2 ? 64 : s.tier === 1 ? 56 : s.tier === 3 ? 28 : 14;
      }
      if (!team.treasureFound) {
        if (clues.suspectIds.has(s.id)) score += profile.treasurePriority + 40;
        else if (!team.scannedSectors[s.id] && !clues.ruledOutIds.has(s.id)) score += 28 + s.neighbors.length * 5;
      } else if (s.id === state.treasureSectorId) {
        score += 300;
      }
      if (contractSectorBonus.has(s.id)) score += 45;
      if (!s.ownerTeamId) score += 26;
      if (s.shieldSeconds > 0) score -= 500;
      return score;
    };

    const candidates = Object.values(state.sectors)
      .filter((s) => s.ownerTeamId !== botTeamId && s.shieldSeconds === 0)
      .filter((s) => owned.length < profile.maxSectors || clues.suspectIds.has(s.id))
      .sort((a, b) => scoreSector(b) - scoreSector(a));

    const best = candidates[0];
    const siegeCd = team.botMemory?.siegeCooldown ?? team.botMemory?.attackCooldown ?? 0;
    if (best) {
      if (!best.ownerTeamId) {
        const capRunning = myTasks.some((t) => t.type === TASK_TYPE.CAPTURE && t.sectorId === best.id);
        if (!capRunning && projectedCredits - (team.treasureLocked ? treasureReserve : 0) >= config.territory.neutralCaptureCost) {
          const unit =
            best.tier >= 3 || clues.suspectIds.has(best.id)
              ? [...idleForExpand].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0]
              : [...idleForExpand].sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power)[0];
          queue(ACTION_TYPES.CAPTURE_NEUTRAL, { sectorId: best.id, hunterId: unit.id }, config.territory.neutralCaptureCost, [unit.id]);
        }
      } else if (
        Math.random() * 100 < profile.aggressionChance &&
        siegeCd === 0 &&
        projectedCredits >= config.territory.rivalInvasionCost
      ) {
        const garrison = getSectorGarrison({ state, sectorId: best.id, config });
        const squad = chooseBestSquad(idleForExpand, Math.max(1, garrison.power), config);
        if (getSquadPower(squad, config) / Math.max(1, garrison.power) >= profile.minAttackRatio) {
          queue(
            ACTION_TYPES.START_SECTOR_SIEGE,
            { sectorId: best.id, hunterIds: squad.map((h) => h.id) },
            config.territory.rivalInvasionCost,
            squad.map((h) => h.id)
          );
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 8. HACKERS OPORTUNISTAS CONTRA O LÍDER (RESPEITANDO LOCKDOWN DE 10s!)
  // -------------------------------------------------------------------------
  if (
    actions.length < 3 &&
    (team.botMemory?.hackCooldown ?? team.botMemory?.attackCooldown ?? 0) === 0 &&
    state.hackerOffers.length > 0 &&
    Math.random() * 100 < (profile.hackerBudgetChance ?? 45)
  ) {
    const targets = state.teamOrder
      .filter((tid) => tid !== botTeamId)
      .map((tid) => ({ team: state.teams[tid], pct: getTeamProgressPercent({ state, teamId: tid, config }) }))
      .filter(({ team: t }) => {
        if (isTeamInLockdown({ state, team: t })) return false;
        if (state.activeHacks.some((h) => h.targetTeamId === t.teamId)) return false;
        if (!t.isBot && t.activeModal) return false;
        return true;
      })
      .sort((a, b) => b.pct - a.pct);

    const leader = targets[0];
    if (leader && (leader.pct >= 15 || Math.random() < 0.3)) {
      const usableOffer = state.hackerOffers.find(
        (o) => !o.isEmergencyEmp && !o.op.requiresExtracting && projectedCredits - reserve >= o.cost + 40
      );
      if (usableOffer) {
        queue(
          ACTION_TYPES.HIRE_HACKER_OFFER,
          { offerId: usableOffer.id, targetTeamId: leader.team.teamId },
          usableOffer.cost
        );
      }
    }
  }

  return actions;
}
