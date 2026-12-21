import {
  pick,
  clamp,
  getHunterHireCost,
  getSquadPower,
  getSectorStationedHunters,
  getCombatProfileByRatio,
  analyzeScansMap,
} from './utils';

export const RIVAL_STATE = {
  SEARCHING: 'SEARCHING',
  PREPARING: 'PREPARING',
  SABOTAGING: 'SABOTAGING',
  RECOVERING: 'RECOVERING',
  EXTRACTING: 'EXTRACTING',
};

export function createInitialRivals({ rivalProfiles, rivalCount, world }) {
  return rivalProfiles.slice(0, rivalCount).map((p, rIdx) => {
    const tag = p.codename.slice(0, 2).toUpperCase();
    return {
      id: p.id,
      codename: p.codename,
      style: p.style,
      color: p.color,
      state: RIVAL_STATE.SEARCHING,
      credits: p.initialCredits,
      // Progresso REAL no mesmo Tesouro Maior do mapa
      scannedSectors: {},     // sectorId -> 'NEGATIVE' | 'RESIDUAL' | 'CONFIRMED'
      treasureFound: false,
      treasureLocked: false,
      completedPreps: [],
      activeTask: null,       // { type: 'SCAN' | 'PREP', sectorId?, prepId?, hunterId?, remaining }
      decisionTick: rIdx,     // escalona decisões entre bots
      timer: 0,
      attackCooldown: p.graceSeconds,
      promoteCooldown: 16 + rIdx * 4,
      spywareSeconds: 0,
      pendingStrike: null,
      nextUnitNum: 3,
      roster: [
        { id: `${p.id}_h1`, name: `${tag}-${world.hunterNames[(rIdx * 3 + 2) % world.hunterNames.length]}`, rank: 'C', status: 'IDLE', sectorId: null, injuryTimer: 0 },
        { id: `${p.id}_h2`, name: `${tag}-${world.hunterNames[(rIdx * 3 + 4) % world.hunterNames.length]}`, rank: 'C', status: 'IDLE', sectorId: null, injuryTimer: 0 },
      ],
    };
  });
}

export function getRivalProgressPercent(rival, config) {
  let pct = 0;
  if (rival.treasureLocked) pct += config.treasure.lockProgress;
  else if (rival.treasureFound) pct += config.treasure.foundProgress;
  else pct += Math.min(10, Object.keys(rival.scannedSectors || {}).length * 3);
  pct += (rival.completedPreps?.length || 0) * config.treasure.prepProgressEach;
  return clamp(pct, 0, 95);
}

export function getRivalView({ rival, sectors, config }) {
  const exact = rival.state === RIVAL_STATE.EXTRACTING ? 95 : getRivalProgressPercent(rival, config);
  const spy = rival.spywareSeconds > 0;
  const approx = Math.min(95, Math.round(exact / 5) * 5);
  const owned = Object.values(sectors).filter((s) => s.ownerId === rival.id);
  const miners = owned.filter((s) => s.hasMiner).length;
  const idleCount = rival.roster.filter((h) => h.status === 'IDLE').length;
  const injuredCount = rival.roster.filter((h) => h.status === 'INJURED').length;

  let statusLabel = 'Buscando Tesouro';
  if (rival.state === RIVAL_STATE.RECOVERING) statusLabel = `Sabotado (${rival.timer}s)`;
  else if (rival.state === RIVAL_STATE.EXTRACTING) statusLabel = `EXTRAINDO (${rival.timer}s)!`;
  else if (rival.state === RIVAL_STATE.SABOTAGING) statusLabel = spy ? 'PREPARANDO ATAQUE!' : 'Movimento Suspeito';
  else if (rival.treasureLocked) statusLabel = `Cofre (${rival.completedPreps.length}/3 prep)`;
  else if (rival.treasureFound) statusLabel = spy ? 'Localizou Tesouro!' : 'Avançando no Mapa';

  return {
    spy,
    ownedCount: owned.length,
    minerCount: miners,
    rosterTotal: spy ? rival.roster.length : '?',
    idleCount: spy ? idleCount : '?',
    injuredCount: spy ? injuredCount : '?',
    displayPercent: spy || rival.state === RIVAL_STATE.EXTRACTING || rival.treasureLocked ? exact : approx,
    progressLabel: spy || rival.state === RIVAL_STATE.EXTRACTING || rival.treasureLocked ? `${exact}%` : `~${approx}%`,
    creditsLabel: spy ? `$${rival.credits}` : '???',
    statusLabel,
  };
}

export function injureRosterUnits(roster, ids, config, halved = false) {
  const set = new Set(ids);
  return roster.map((h) => {
    if (!set.has(h.id)) return h;
    const base = config.ranks[h.rank].injurySeconds;
    return { ...h, status: 'INJURED', sectorId: null, injuryTimer: halved ? Math.ceil(base / 2) : base };
  });
}

function chooseBotSquad(idleUnits, targetPower, config) {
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

function tryRecallOneHunter({ rival, sectors, treasureSectorId, config, allowMinerRecall = false, allowTreasureExtra = false }) {
  const owned = Object.values(sectors).filter((s) => s.ownerId === rival.id);
  const candidates = [];

  for (const s of owned) {
    const stationed = getSectorStationedHunters(rival.roster, s.id);
    if (stationed.length === 0) continue;

    // Nunca abandona o setor do Tesouro, mas pode puxar o 2º guarda extra para fazer preparo/ataque!
    if (s.id === treasureSectorId) {
      if (allowTreasureExtra && stationed.length >= 2) {
        const extra = [...stationed].sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power)[0];
        candidates.push({ unit: extra, sector: s, abandons: false, score: 85 });
      }
      continue;
    }

    if (stationed.length >= 2) {
      const unit = [...stationed].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
      candidates.push({ unit, sector: s, abandons: false, score: 100 - s.tier * 10 });
    } else if (owned.length >= 2 && (!s.hasMiner || allowMinerRecall)) {
      const unit = stationed[0];
      const penalty = s.hasMiner ? 45 : 0;
      candidates.push({ unit, sector: s, abandons: true, score: 50 - s.tier * 12 - penalty });
    }
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score);
  const chosen = candidates[0];

  const nextRoster = rival.roster.map((h) =>
    h.id === chosen.unit.id ? { ...h, status: 'IDLE', sectorId: null } : h
  );
  const nextSectors = chosen.abandons
    ? { ...sectors, [chosen.sector.id]: { ...chosen.sector, ownerId: null, hasMiner: false, shieldSeconds: 0 } }
    : sectors;

  return { roster: nextRoster, sectors: nextSectors, recalledUnit: chosen.unit };
}

function computeSavingsReserve({ rival, ownsTreasure, config }) {
  if (rival.treasureLocked) {
    if (rival.completedPreps.length >= config.treasure.prepTasks.length) {
      return ownsTreasure ? config.treasure.extractionCost : config.territory.rivalInvasionCost + 80;
    }
    const nextPrep = config.treasure.prepTasks.find((p) => !rival.completedPreps.includes(p.id));
    return nextPrep ? nextPrep.cost : 0;
  }
  if (rival.treasureFound && ownsTreasure) return config.treasure.lockCost;
  return 0;
}

export function tickRival({
  rival,
  allRivals,
  profile,
  sectors,
  treasureSectorId,
  treasureRevealedToAll,
  playerHunters,
  playerProgressPercent,
  playerIsExtracting,
  hunterOffers,
  hackerOffers,
  config,
  canTriggerModal,
}) {
  const events = [];
  let nextSectors = sectors;
  let nextHunterOffers = hunterOffers;
  let nextHackerOffers = hackerOffers;
  const otherRivalPatches = {};
  let strike = null;
  let won = false;
  let revealedTreasureNow = false;

  const owned = Object.values(nextSectors).filter((s) => s.ownerId === rival.id);
  const minerIncome = owned.reduce(
    (sum, s) => sum + (s.hasMiner ? config.sectorTiers[String(s.tier)].minerIncome : 0),
    0
  );

  const tickedRoster = rival.roster.map((h) => {
    if (h.status !== 'INJURED') return h;
    return h.injuryTimer <= 1 ? { ...h, status: 'IDLE', injuryTimer: 0 } : { ...h, injuryTimer: h.injuryTimer - 1 };
  });

  let nextScanned = rival.scannedSectors || {};
  let nextTreasureFound = rival.treasureFound;
  if (treasureRevealedToAll && !nextTreasureFound) {
    nextTreasureFound = true;
    nextScanned = { ...nextScanned, [treasureSectorId]: 'CONFIRMED' };
  }

  let next = {
    ...rival,
    credits: rival.credits + (config.match.baseIncomePerSecond || 0) + minerIncome,
    roster: tickedRoster,
    scannedSectors: nextScanned,
    treasureFound: nextTreasureFound,
    attackCooldown: Math.max(0, rival.attackCooldown - 1),
    promoteCooldown: Math.max(0, rival.promoteCooldown - 1),
    spywareSeconds: Math.max(0, rival.spywareSeconds - 1),
  };

  // Se perdeu o setor do Tesouro durante a Extração, ela é cancelada na hora!
  const ownsTreasure = nextSectors[treasureSectorId]?.ownerId === next.id;
  if (next.state === RIVAL_STATE.EXTRACTING && !ownsTreasure) {
    next.state = RIVAL_STATE.PREPARING;
    next.timer = 0;
    const msg = `${next.codename} perdeu o setor do Tesouro! Extração cancelada!`;
    events.push({ message: msg, severity: 'success', marketAlert: msg });
  }

  // Tarefas ativas do rival (SCAN / PREP)
  if (next.activeTask && next.state !== RIVAL_STATE.RECOVERING) {
    if (next.activeTask.remaining <= 1) {
      const done = next.activeTask;
      next.activeTask = null;

      if (done.type === 'SCAN') {
        const s = nextSectors[done.sectorId];
        if (s) {
          let result = 'NEGATIVE';
          if (s.id === treasureSectorId) result = 'CONFIRMED';
          else if (s.neighbors.includes(treasureSectorId)) result = 'RESIDUAL';
          next.scannedSectors = { ...next.scannedSectors, [s.id]: result };
          if (result === 'CONFIRMED') {
            next.treasureFound = true;
            if (next.spywareSeconds > 0) {
              events.push({ message: `SPYWARE: ${next.codename} encontrou o Tesouro em ${s.name}!`, severity: 'danger' });
            }
          }
        }
      } else if (done.type === 'PREP') {
        next.roster = next.roster.map((h) => (h.id === done.hunterId ? { ...h, status: 'IDLE' } : h));
        if (!next.completedPreps.includes(done.prepId)) {
          next.completedPreps = [...next.completedPreps, done.prepId];
          events.push({
            message: `Radar: ${next.codename} concluiu preparo (${next.completedPreps.length}/3) no cofre!`,
            severity: 'warning',
          });
        }
      }
    } else {
      next.activeTask = { ...next.activeTask, remaining: next.activeTask.remaining - 1 };
    }
  }

  if (next.state === RIVAL_STATE.RECOVERING) {
    next.timer = Math.max(0, next.timer - 1);
    if (next.timer === 0) next.state = next.treasureLocked ? RIVAL_STATE.PREPARING : RIVAL_STATE.SEARCHING;
    return { rival: next, sectors: nextSectors, hunterOffers: nextHunterOffers, hackerOffers: nextHackerOffers, otherRivalPatches, events, strike, won, revealedTreasureNow };
  }

  if (next.state === RIVAL_STATE.EXTRACTING) {
    next.timer = Math.max(0, next.timer - 1);
    if (next.timer === 0) {
      won = true;
      events.push({ message: `DERROTA! ${next.codename} extraiu o Tesouro Maior em ${nextSectors[treasureSectorId]?.name}!`, severity: 'danger', marketAlert: `${next.codename} concluiu a Extração!` });
    }
    return { rival: next, sectors: nextSectors, hunterOffers: nextHunterOffers, hackerOffers: nextHackerOffers, otherRivalPatches, events, strike, won, revealedTreasureNow };
  }

  if (next.state === RIVAL_STATE.SABOTAGING) {
    next.timer = Math.max(0, next.timer - 1);
    if (next.timer === 0) {
      strike = { ...next.pendingStrike, attackerRival: next };
      next.pendingStrike = null;
      next.state = next.treasureLocked ? RIVAL_STATE.PREPARING : RIVAL_STATE.SEARCHING;
      next.attackCooldown = profile.attackCooldown;
    }
    return { rival: next, sectors: nextSectors, hunterOffers: nextHunterOffers, hackerOffers: nextHackerOffers, otherRivalPatches, events, strike, won, revealedTreasureNow };
  }

  // =========================================================================
  // MOTOR DE DECISÃO ESTRATÉGICA (a cada 2s)
  // =========================================================================
  next.decisionTick += 1;
  if (next.decisionTick < (profile.decisionInterval || 2)) {
    return { rival: next, sectors: nextSectors, hunterOffers: nextHunterOffers, hackerOffers: nextHackerOffers, otherRivalPatches, events, strike, won, revealedTreasureNow };
  }
  next.decisionTick = 0;

  const treasureSector = nextSectors[treasureSectorId];
  const clues = analyzeScansMap(nextSectors, next.scannedSectors);
  const reserve = computeSavingsReserve({ rival: next, ownsTreasure, config });

  const attemptInvasion = (targetSector, forceMinRatio = null) => {
    if (!targetSector || targetSector.ownerId === next.id || targetSector.shieldSeconds > 0) return false;
    if (next.credits < config.territory.rivalInvasionCost) return false;

    let idle = next.roster.filter((h) => h.status === 'IDLE');
    if (idle.length === 0) {
      const rec = tryRecallOneHunter({
        rival: next,
        sectors: nextSectors,
        treasureSectorId,
        config,
        allowMinerRecall: targetSector.id === treasureSectorId,
        allowTreasureExtra: true,
      });
      if (rec) {
        next.roster = rec.roster;
        nextSectors = rec.sectors;
        idle = next.roster.filter((h) => h.status === 'IDLE');
      }
    }
    if (idle.length === 0) return false;

    const enemyRoster =
      targetSector.ownerId === 'player'
        ? playerHunters
        : allRivals.find((r) => r.id === targetSector.ownerId)?.roster || [];
    const defenders = getSectorStationedHunters(enemyRoster, targetSector.id);
    const defPower = Math.max(1, getSquadPower(defenders, config));

    const squad = chooseBotSquad(idle, defPower, config);
    const atkPower = getSquadPower(squad, config);
    const minRatio = forceMinRatio ?? profile.minAttackRatio;
    if (atkPower / defPower < minRatio) return false;

    if (targetSector.ownerId === 'player') {
      if (next.attackCooldown > 0) return false;
      next.credits -= config.territory.rivalInvasionCost;
      next.state = RIVAL_STATE.SABOTAGING;
      next.timer = 4;
      const leadRank = [...squad].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0].rank;
      next.pendingStrike = {
        kind: 'SECTOR_INVASION',
        sectorId: targetSector.id,
        attackerHunterIds: squad.map((u) => u.id),
        attackPower: atkPower,
        attackRank: leadRank,
      };
      if (next.spywareSeconds > 0 || targetSector.id === treasureSectorId) {
        events.push({
          message: `ALERTA: ${next.codename} (Poder ${atkPower}) marchando sobre ${targetSector.name}!`,
          severity: 'danger',
        });
      }
      return true;
    }

    const defenderRival = allRivals.find((r) => r.id === targetSector.ownerId);
    if (!defenderRival) return false;
    next.credits -= config.territory.rivalInvasionCost;
    const combat = getCombatProfileByRatio({ yourPower: atkPower, enemyPower: defPower });

    if (Math.random() < combat.botWinChance) {
      const garrisonIds = new Set(squad.slice(0, config.match.maxSectorGarrison).map((u) => u.id));
      next.roster = next.roster.map((h) => (garrisonIds.has(h.id) ? { ...h, status: 'STATIONED', sectorId: targetSector.id } : h));
      const salvage = config.territory.salvagePerEnemyPower * defPower;
      next.credits += salvage;
      otherRivalPatches[defenderRival.id] = {
        roster: injureRosterUnits(defenderRival.roster, defenders.map((d) => d.id), config, false),
      };
      nextSectors = { ...nextSectors, [targetSector.id]: { ...targetSector, ownerId: next.id, hasMiner: false, shieldSeconds: 0 } };
      events.push({
        message: `Confronto: ${next.codename} (P${atkPower}) tomou ${targetSector.name} de ${defenderRival.codename}!`,
        severity: targetSector.id === treasureSectorId ? 'warning' : 'info',
      });
    } else {
      next.roster = injureRosterUnits(next.roster, squad.map((u) => u.id), config, false);
    }
    return true;
  };

  const attemptHireHacker = (targetRivalOrPlayer, urgent = false) => {
    const usable = nextHackerOffers.filter((h) => {
      if (h.isEmergencyEmp || h.op.requiresExtracting) {
        return targetRivalOrPlayer !== 'player' && targetRivalOrPlayer.state === RIVAL_STATE.EXTRACTING && next.credits >= h.cost;
      }
      return next.credits - (urgent ? 0 : reserve) >= h.cost + (urgent ? 0 : 40);
    });
    if (!usable.length) return false;

    const chosen = urgent
      ? [...usable].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0]
      : pick(usable);

    if (targetRivalOrPlayer === 'player') {
      if (!canTriggerModal || next.attackCooldown > 0) return false;
      next.credits -= chosen.cost;
      next.state = RIVAL_STATE.SABOTAGING;
      next.timer = 5;
      next.pendingStrike = { kind: 'HACKER', hackerListing: chosen };
      nextHackerOffers = nextHackerOffers.filter((x) => x.id !== chosen.id);
      const alertText = `${next.codename} contratou ${chosen.codename} [${chosen.rank}] da Rede!`;
      events.push({
        message: next.spywareSeconds > 0 ? `SPYWARE: ${next.codename} enviará ${chosen.codename} [${chosen.rank}] em 5s!` : alertText,
        severity: next.spywareSeconds > 0 ? 'danger' : 'warning',
        marketAlert: alertText,
      });
      return true;
    }

    next.credits -= chosen.cost;
    nextHackerOffers = nextHackerOffers.filter((x) => x.id !== chosen.id);
    const res = applyHackerOpToRival({ rival: targetRivalOrPlayer, op: chosen.op });
    next.credits += res.stolen;
    otherRivalPatches[targetRivalOrPlayer.id] = {
      credits: res.rival.credits,
      state: res.rival.state,
      timer: res.rival.timer,
      completedPreps: res.rival.completedPreps,
      scannedSectors: res.rival.scannedSectors,
      treasureFound: res.rival.treasureFound,
      activeTask: res.rival.activeTask,
    };
    const msg = `${next.codename} contratou ${chosen.codename} [${chosen.rank}] contra ${targetRivalOrPlayer.codename}!`;
    events.push({ message: msg, severity: 'warning', marketAlert: msg });
    return true;
  };

  // =========================================================================
  // PRIORIDADE 0: IMPEDIR EXTRAÇÃO DE OUTRO JOGADOR / RIVAL
  // =========================================================================
  const extractingOtherRival = allRivals.find((r) => r.id !== next.id && r.state === RIVAL_STATE.EXTRACTING);
  if (playerIsExtracting && treasureSector) {
    if (attemptHireHacker('player', true) || attemptInvasion(treasureSector, 0.5)) {
      return { rival: next, sectors: nextSectors, hunterOffers: nextHunterOffers, hackerOffers: nextHackerOffers, otherRivalPatches, events, strike, won, revealedTreasureNow };
    }
  } else if (extractingOtherRival && treasureSector) {
    if (attemptHireHacker(extractingOtherRival, true) || attemptInvasion(treasureSector, 0.5)) {
      return { rival: next, sectors: nextSectors, hunterOffers: nextHunterOffers, hackerOffers: nextHackerOffers, otherRivalPatches, events, strike, won, revealedTreasureNow };
    }
  }

  // =========================================================================
  // PRIORIDADE 1: BASE ECONÔMICA INICIAL (1º MINERADOR LOGO NO INÍCIO)
  // =========================================================================
  let currentOwned = Object.values(nextSectors).filter((s) => s.ownerId === next.id);
  let currentMiners = currentOwned.filter((s) => s.hasMiner).length;
  if (currentMiners < profile.desiredMiners) {
    const noMiner = currentOwned
      .filter((s) => !s.hasMiner)
      .sort((a, b) => (currentMiners === 0 ? a.tier - b.tier : b.tier - a.tier));
    if (noMiner.length > 0) {
      const chosen = noMiner[0];
      const mCost = config.sectorTiers[String(chosen.tier)].minerCost;
      const budget = currentMiners === 0 ? next.credits : next.credits - reserve;
      if (budget >= mCost) {
        next.credits -= mCost;
        nextSectors = { ...nextSectors, [chosen.id]: { ...chosen, hasMiner: true } };
        currentMiners += 1;
        events.push({ message: `Mapa: ${next.codename} instalou minerador (N${chosen.tier}) em ${chosen.name}.`, severity: 'info' });
      }
    }
  }

  // =========================================================================
  // PRIORIDADE 2: AVANÇAR NO TESOURO MAIOR COMPARTILHADO
  // =========================================================================
  if (next.treasureLocked) {
    if (ownsTreasure) {
      if (next.completedPreps.length >= config.treasure.prepTasks.length) {
        if (next.credits >= config.treasure.extractionCost) {
          next.credits -= config.treasure.extractionCost;
          next.state = RIVAL_STATE.EXTRACTING;
          next.timer = config.match.extractionSeconds;
          revealedTreasureNow = true;
          const msg = `EMERGÊNCIA: ${next.codename} iniciou a EXTRAÇÃO em ${treasureSector.name}! Invada o setor ou use EMP!`;
          events.push({ message: msg, severity: 'danger', marketAlert: msg });
          return { rival: next, sectors: nextSectors, hunterOffers: nextHunterOffers, hackerOffers: nextHackerOffers, otherRivalPatches, events, strike, won, revealedTreasureNow };
        }
      } else if (!next.activeTask) {
        const nextPrep = config.treasure.prepTasks.find((p) => !next.completedPreps.includes(p.id));
        if (nextPrep && next.credits >= nextPrep.cost) {
          let idle = next.roster.filter((h) => h.status === 'IDLE');
          if (idle.length === 0) {
            const rec = tryRecallOneHunter({ rival: next, sectors: nextSectors, treasureSectorId, config, allowMinerRecall: false, allowTreasureExtra: true });
            if (rec) {
              next.roster = rec.roster;
              nextSectors = rec.sectors;
              idle = next.roster.filter((h) => h.status === 'IDLE');
            }
          }
          if (idle.length > 0) {
            const h = [...idle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
            const cut = h.rank === 'S' ? 5 : h.rank === 'A' ? 4 : h.rank === 'B' ? 2 : 0;
            const sec = Math.max(3, nextPrep.baseSeconds - cut);
            next.credits -= nextPrep.cost;
            next.roster = next.roster.map((u) => (u.id === h.id ? { ...u, status: 'BUSY' } : u));
            next.activeTask = { type: 'PREP', prepId: nextPrep.id, hunterId: h.id, remaining: sec };
          }
        }
      }
    } else if (treasureSector) {
      if (!treasureSector.ownerId && next.credits >= config.territory.neutralCaptureCost) {
        let idle = next.roster.filter((h) => h.status === 'IDLE');
        if (idle.length === 0) {
          const rec = tryRecallOneHunter({ rival: next, sectors: nextSectors, treasureSectorId, config, allowMinerRecall: true, allowTreasureExtra: true });
          if (rec) {
            next.roster = rec.roster;
            nextSectors = rec.sectors;
            idle = next.roster.filter((h) => h.status === 'IDLE');
          }
        }
        if (idle.length > 0) {
          const unit = [...idle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
          next.credits -= config.territory.neutralCaptureCost;
          next.roster = next.roster.map((h) => (h.id === unit.id ? { ...h, status: 'STATIONED', sectorId: treasureSector.id } : h));
          nextSectors = { ...nextSectors, [treasureSector.id]: { ...treasureSector, ownerId: next.id, hasMiner: false } };
          events.push({ message: `${next.codename} retomou o setor do Tesouro (${treasureSector.name})!`, severity: 'warning' });
        }
      } else if (treasureSector.ownerId && attemptInvasion(treasureSector)) {
        return { rival: next, sectors: nextSectors, hunterOffers: nextHunterOffers, hackerOffers: nextHackerOffers, otherRivalPatches, events, strike, won, revealedTreasureNow };
      }
    }
  } else if (next.treasureFound && treasureSector) {
    if (ownsTreasure && next.credits >= config.treasure.lockCost) {
      next.credits -= config.treasure.lockCost;
      next.treasureLocked = true;
      next.state = RIVAL_STATE.PREPARING;
      revealedTreasureNow = true;
      const msg = `ALERTA: ${next.codename} travou o Cofre do Tesouro em ${treasureSector.name}!`;
      events.push({ message: msg, severity: 'danger', marketAlert: msg });
    } else if (!ownsTreasure) {
      if (!treasureSector.ownerId && next.credits >= config.territory.neutralCaptureCost) {
        let idle = next.roster.filter((h) => h.status === 'IDLE');
        if (idle.length === 0) {
          const rec = tryRecallOneHunter({ rival: next, sectors: nextSectors, treasureSectorId, config, allowMinerRecall: true, allowTreasureExtra: true });
          if (rec) {
            next.roster = rec.roster;
            nextSectors = rec.sectors;
            idle = next.roster.filter((h) => h.status === 'IDLE');
          }
        }
        if (idle.length > 0) {
          const unit = [...idle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
          next.credits -= config.territory.neutralCaptureCost;
          next.roster = next.roster.map((h) => (h.id === unit.id ? { ...h, status: 'STATIONED', sectorId: treasureSector.id } : h));
          nextSectors = { ...nextSectors, [treasureSector.id]: { ...treasureSector, ownerId: next.id, hasMiner: false } };
        }
      } else if (treasureSector.ownerId && attemptInvasion(treasureSector)) {
        return { rival: next, sectors: nextSectors, hunterOffers: nextHunterOffers, hackerOffers: nextHackerOffers, otherRivalPatches, events, strike, won, revealedTreasureNow };
      }
    }
  } else if (!next.activeTask && next.credits >= config.territory.scanCost) {
    const scannableOwned = Object.values(nextSectors)
      .filter((s) => s.ownerId === next.id && !next.scannedSectors[s.id] && !clues.ruledOutIds.has(s.id))
      .sort((a, b) => {
        const aSus = clues.suspectIds.has(a.id) ? 100 : 0;
        const bSus = clues.suspectIds.has(b.id) ? 100 : 0;
        return (bSus + b.neighbors.length) - (aSus + a.neighbors.length);
      });

    if (scannableOwned.length > 0) {
      const target = scannableOwned[0];
      const stationed = getSectorStationedHunters(next.roster, target.id);
      const sec = stationed.length ? Math.min(...stationed.map((h) => config.ranks[h.rank].actionSeconds)) : 6;
      next.credits -= config.territory.scanCost;
      next.activeTask = { type: 'SCAN', sectorId: target.id, remaining: sec };
    }
  }

  // =========================================================================
  // PRIORIDADE 3: RECRUTAR DA REDE COMPARTILHADA & PROMOVER (RESPEITANDO RESERVA)
  // =========================================================================
  const idleNow = next.roster.filter((h) => h.status === 'IDLE');
  const needsUnitForPrepOrAssault = idleNow.length === 0 && (next.treasureFound || next.roster.length < 3);
  const effectiveReserve = needsUnitForPrepOrAssault ? 0 : reserve;
  const maxDesiredIdle = next.treasureFound && !ownsTreasure ? 4 : 3;

  if (idleNow.length < Math.min(maxDesiredIdle, config.match.maxIdleHunters) && nextHunterOffers.length > 0) {
    const affordable = nextHunterOffers
      .map((offer) => ({ offer, cost: getHunterHireCost({ rank: offer.rank, totalHunters: next.roster.length, config }) }))
      .filter(({ cost }) => next.credits - effectiveReserve >= cost + 25)
      .sort((a, b) => config.ranks[b.offer.rank].power - config.ranks[a.offer.rank].power);

    if (affordable.length > 0 && (needsUnitForPrepOrAssault || Math.random() < 0.55)) {
      const { offer, cost } = affordable[0];
      next.credits -= cost;
      next.roster = [
        ...next.roster,
        { id: `${next.id}_h${next.nextUnitNum}`, name: offer.name, rank: offer.rank, status: 'IDLE', sectorId: null, injuryTimer: 0 },
      ];
      next.nextUnitNum += 1;
      nextHunterOffers = nextHunterOffers.filter((item) => item.id !== offer.id);
      const msg = `${next.codename} recrutou ${offer.name} [Rank ${offer.rank}] da Rede!`;
      events.push({ message: msg, severity: 'warning', marketAlert: msg });
    }
  }

  if (next.promoteCooldown === 0) {
    const promotable = next.roster
      .filter((h) => h.status !== 'INJURED' && h.status !== 'BUSY' && config.ranks[h.rank].nextRank)
      .sort((a, b) => {
        const aPrio = a.sectorId === treasureSectorId ? 100 : a.status === 'IDLE' ? 50 : 10;
        const bPrio = b.sectorId === treasureSectorId ? 100 : b.status === 'IDLE' ? 50 : 10;
        return (bPrio - aPrio) || (config.ranks[a.rank].power - config.ranks[b.rank].power);
      })[0];

    if (promotable) {
      const nextRank = config.ranks[promotable.rank].nextRank;
      const pCost = config.ranks[nextRank].promoteCost;
      if (next.credits - reserve >= pCost + 50) {
        next.credits -= pCost;
        next.promoteCooldown = config.market.botPromoteCooldownSeconds;
        next.roster = next.roster.map((h) => (h.id === promotable.id ? { ...h, rank: nextRank } : h));
        events.push({ message: `${next.codename} promoveu ${promotable.name} para Rank ${nextRank}.`, severity: 'info' });
      }
    }
  }

  // =========================================================================
  // PRIORIDADE 4: EXPANSÃO INTELIGENTE, REFORÇO DE GUARNIÇÃO & BUSCA NO MAPA
  // =========================================================================
  currentOwned = Object.values(nextSectors).filter((s) => s.ownerId === next.id);
  let availIdle = next.roster.filter((h) => h.status === 'IDLE');

  // Fortificar o Tesouro (só se sobrar caçador ou já tiver concluído os 3 preparos!)
  const keepOneForPrep = next.treasureLocked && next.completedPreps.length < config.treasure.prepTasks.length;
  if (ownsTreasure && availIdle.length > (keepOneForPrep ? 1 : 0)) {
    const treasureGuard = getSectorStationedHunters(next.roster, treasureSectorId);
    if (treasureGuard.length < config.match.maxSectorGarrison) {
      const strong = [...availIdle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0];
      next.roster = next.roster.map((h) => (h.id === strong.id ? { ...h, status: 'STATIONED', sectorId: treasureSectorId } : h));
      availIdle = availIdle.filter((h) => h.id !== strong.id);
    }
  }

  // Anti-deadlock de busca: se não achou o Tesouro e não tem setores próprios não-escaneados nem livres, libera 1 unidade!
  const hasUnscannedOwn = currentOwned.some((s) => !next.scannedSectors[s.id] && !clues.ruledOutIds.has(s.id));
  if (!next.treasureFound && !hasUnscannedOwn && availIdle.length === 0) {
    const rec = tryRecallOneHunter({
      rival: next,
      sectors: nextSectors,
      treasureSectorId,
      config,
      allowMinerRecall: next.credits < 120,
      allowTreasureExtra: true,
    });
    if (rec) {
      next.roster = rec.roster;
      nextSectors = rec.sectors;
      availIdle = next.roster.filter((h) => h.status === 'IDLE');
    }
  }

  if (availIdle.length > (keepOneForPrep ? 1 : 0) && currentOwned.length < profile.maxSectors) {
    const scoreSector = (s) => {
      if (s.ownerId === next.id) return -9999;
      let score = s.tier * 12;
      if (!next.treasureFound) {
        if (clues.suspectIds.has(s.id)) score += profile.treasurePriority;
        else if (!next.scannedSectors[s.id] && !clues.ruledOutIds.has(s.id)) score += 28 + s.neighbors.length * 5;
      } else if (s.id === treasureSectorId) {
        score += 300;
      }
      if (!s.ownerId) score += 26;
      if (s.shieldSeconds > 0) score -= 500;
      return score;
    };

    const candidates = Object.values(nextSectors)
      .filter((s) => s.ownerId !== next.id && s.shieldSeconds === 0)
      .sort((a, b) => scoreSector(b) - scoreSector(a));

    const bestTarget = candidates[0];
    if (bestTarget) {
      if (!bestTarget.ownerId && next.credits - (next.treasureLocked ? reserve : 0) >= config.territory.neutralCaptureCost) {
        const unit =
          bestTarget.tier >= 3 || clues.suspectIds.has(bestTarget.id)
            ? [...availIdle].sort((a, b) => config.ranks[b.rank].power - config.ranks[a.rank].power)[0]
            : [...availIdle].sort((a, b) => config.ranks[a.rank].power - config.ranks[b.rank].power)[0];
        next.credits -= config.territory.neutralCaptureCost;
        next.roster = next.roster.map((h) => (h.id === unit.id ? { ...h, status: 'STATIONED', sectorId: bestTarget.id } : h));
        nextSectors = { ...nextSectors, [bestTarget.id]: { ...bestTarget, ownerId: next.id, hasMiner: false } };
        events.push({ message: `Mapa: ${next.codename} ocupou ${bestTarget.name} [${unit.rank}].`, severity: 'info' });
      } else if (bestTarget.ownerId && Math.random() * 100 < profile.aggressionChance) {
        if (attemptInvasion(bestTarget)) {
          return { rival: next, sectors: nextSectors, hunterOffers: nextHunterOffers, hackerOffers: nextHackerOffers, otherRivalPatches, events, strike, won, revealedTreasureNow };
        }
      }
    }
  } else if (availIdle.length > (keepOneForPrep ? 1 : 0)) {
    const needsBackup = currentOwned
      .filter((s) => s.tier >= 3 && getSectorStationedHunters(next.roster, s.id).length < config.match.maxSectorGarrison)
      .sort((a, b) => b.tier - a.tier)[0];
    if (needsBackup) {
      const unit = availIdle[0];
      next.roster = next.roster.map((h) => (h.id === unit.id ? { ...h, status: 'STATIONED', sectorId: needsBackup.id } : h));
    }
  }

  // =========================================================================
  // PRIORIDADE 5: HACKERS OPORTUNISTAS CONTRA O LÍDER REAL (JOGADOR OU OUTRO BOT)
  // =========================================================================
  if (Math.random() * 100 < profile.hackerBudgetChance) {
    const rivalsWithPct = allRivals
      .filter((r) => r.id !== next.id)
      .map((r) => ({ target: r, pct: getRivalProgressPercent(r, config) }));
    const allTargets = [{ target: 'player', pct: playerProgressPercent }, ...rivalsWithPct]
      .sort((a, b) => b.pct - a.pct);

    const leader = allTargets[0];
    if (leader && (leader.pct >= 15 || Math.random() < 0.35)) {
      attemptHireHacker(leader.target, false);
    }
  }

  return { rival: next, sectors: nextSectors, hunterOffers: nextHunterOffers, hackerOffers: nextHackerOffers, otherRivalPatches, events, strike, won, revealedTreasureNow };
}

export function applyHackerOpToRival({ rival, op }) {
  const next = { ...rival };
  let stolen = 0;
  let message = '';

  const sabotageOnePrepOrClues = () => {
    if (next.completedPreps.length > 0) {
      next.completedPreps = next.completedPreps.slice(0, -1);
      return 'sabotou 1 preparo (-20%)';
    }
    const keys = Object.keys(next.scannedSectors || {});
    if (!next.treasureLocked && keys.length > 0) {
      const copy = { ...next.scannedSectors };
      for (const k of keys.slice(0, 2)) delete copy[k];
      next.scannedSectors = copy;
      if (!Object.values(copy).includes('CONFIRMED')) next.treasureFound = false;
      return 'apagou pistas da rede';
    }
    return 'atrasou operações';
  };

  if (op.type === 'SIPHON') {
    stolen = Math.min(next.credits, op.amount);
    next.credits -= stolen;
    message = `${op.label}: drenou $${stolen} da conta de ${next.codename}.`;
  } else if (op.type === 'FREEZE') {
    next.state = RIVAL_STATE.RECOVERING;
    next.pendingStrike = null;
    next.timer = Math.max(next.timer, op.seconds);
    message = `${op.label}: ${next.codename} congelado por ${op.seconds}s.`;
  } else if (op.type === 'SPOOF') {
    const effect = sabotageOnePrepOrClues();
    next.state = RIVAL_STATE.RECOVERING;
    next.timer = Math.max(next.timer, op.seconds || 8);
    message = `${op.label} em ${next.codename}: ${effect} e travou ${op.seconds || 8}s!`;
  } else if (op.type === 'RANSOM') {
    next.pendingStrike = null;
    if (next.credits >= op.buyout) {
      next.credits -= op.buyout;
      next.state = RIVAL_STATE.RECOVERING;
      next.timer = op.fastSeconds;
      message = `Ransomware forçou ${next.codename} a queimar $${op.buyout} (${op.fastSeconds}s).`;
    } else {
      next.state = RIVAL_STATE.RECOVERING;
      next.timer = op.seconds;
      message = `Ransomware congelou ${next.codename} sem caixa por ${op.seconds}s.`;
    }
  } else if (op.type === 'EMP') {
    next.state = RIVAL_STATE.RECOVERING;
    next.timer = op.seconds || 10;
    const effect = sabotageOnePrepOrClues();
    message = `CORTE EMP! Extração de ${next.codename} cancelada (${effect})!`;
  } else if (op.type === 'TOTAL') {
    const effect = sabotageOnePrepOrClues();
    stolen = Math.min(next.credits, op.amount);
    next.credits -= stolen;
    next.state = RIVAL_STATE.RECOVERING;
    next.timer = Math.max(next.timer, op.seconds || 10);
    message = `Invasão Total em ${next.codename}: ${effect} e +$${stolen} roubados!`;
  }

  return { rival: next, stolen, message };
}
