// Teste automatizado offline da Etapa 1C (rode com: node games/bounty-tablet/engine/core/verifyStage1C.mjs)
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MATCH_MODE,
  TEAM_STATUS,
  HUNTER_STATUS,
  ACTION_TYPES,
} from './constants.js';
import {
  createServerState,
  createHackerOffer,
  getTeam,
  isTeamInLockdown,
} from './serverState.js';
import {
  MINIGAME_MODES,
  getTwoAxisSiegePreview,
  getTwoAxisHackerPreview,
  buildTwoAxisPuzzle,
  resolveLockTierByPower,
  evaluateModalAnswer,
} from './minigameEngine.js';
import { dispatchAction } from './actionDispatcher.js';
import { advanceTicks } from './tickEngine.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(resolve(__dir, '../../data/gameConfig.json'), 'utf8'));
const world = JSON.parse(readFileSync(resolve(__dir, '../../data/worldData.json'), 'utf8'));

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA NO TESTE 1C: ${msg}`);
}

const pDominant = getTwoAxisSiegePreview({ attackerPower: 8, defenderPower: 1, hasAssaultDoctrine: false, config });
assert(pDominant.lockKey === 'LIGHT' && pDominant.timeDelta === 4, 'S(8) vs C(1) deve ser Trava Leve +4s');

const pHeavyTie = getTwoAxisSiegePreview({ attackerPower: 8, defenderPower: 8, hasAssaultDoctrine: false, config });
assert(pHeavyTie.lockKey === 'HEAVY' && pHeavyTie.timeDelta === 0, '2xA(8) vs S(8) deve ser Trava Pesada +0s');

const pUnderdog = getTwoAxisSiegePreview({ attackerPower: 2, defenderPower: 4, hasAssaultDoctrine: false, config });
assert(pUnderdog.lockKey === 'MEDIUM' && pUnderdog.timeDelta === -1, 'B(2) vs A(4) deve ser Trava Média -1s');

const pHackerS = getTwoAxisHackerPreview({ hackerRank: 'S', firewallLevel: 2, config });
assert(pHackerS.lockKey === 'ARMORED' && pHackerS.timeDelta === 4 && pHackerS.wrongPenalty === 1, 'Hacker S vs Firewall 2 deve ser Blindada +4s e erro -1s');

const heavyLock = resolveLockTierByPower({ defenderPower: 6, config });
for (const mode of MINIGAME_MODES) {
  let modal = buildTwoAxisPuzzle({ lockSpec: heavyLock, timeDelta: 0, wrongPenalty: 1, forcedMode: mode });
  let solved = false;
  for (let guard = 0; guard < 25 && !solved; guard += 1) {
    let answer;
    if (mode === 'SEQUENCE') answer = modal.nextExpected;
    else if (mode === 'CHAIN') answer = modal.sequence[modal.currentIndex];
    else if (mode === 'HEX') answer = modal.options.find((o) => o.isIntruder).id;
    else if (mode === 'CODEMATCH') answer = modal.targetCode;
    else if (mode === 'SLIDER_SYNC') answer = Math.round(modal.zoneStart + modal.zoneWidth / 2);
    else if (mode === 'WIRE_CUT') answer = modal.wires.find((w) => w.shouldCut && !w.cut).id;
    else if (mode === 'CIPHER_MATH') {
      const chips = modal.chips;
      let sol = null;
      for (let mask = 1; mask < (1 << chips.length); mask += 1) {
        let s = 0;
        const ids = [];
        for (let i = 0; i < chips.length; i += 1) {
          if (mask & (1 << i)) { s += chips[i].value; ids.push(chips[i].id); }
        }
        if (s === modal.targetSum) { sol = ids; break; }
      }
      answer = sol.find((id) => !modal.selectedIds.includes(id));
    } else if (mode === 'PATTERN_GRID') {
      answer = modal.pattern.find((idx) => !modal.matchedCells.includes(idx));
    } else if (mode === 'HEX_BREACH') {
      const expected = modal.targetSequence[modal.stepIndex];
      answer = modal.cells.find(
        (c) => c.code === expected && !modal.usedCellIds.includes(c.id) && (modal.axis === 'ROW' ? c.row === modal.activeLine : c.col === modal.activeLine)
      ).id;
    } else if (mode === 'BIT_MASK') {
      const diffIdx = modal.targetBits.findIndex((b, i) => modal.userBits[i] !== b);
      answer = diffIdx >= 0 ? diffIdx : '__SUBMIT__';
    } else if (mode === 'DOS_BLOCKER') {
      answer = modal.packets.find((p) => p.isMalicious && !p.blocked).id;
    }
    const res = evaluateModalAnswer({ modal, value: answer });
    if (res.outcome === 'SOLVED') solved = true;
    modal = res.modal;
  }
  assert(solved, `Minigame ${mode} deveria ser solucionável`);
}

const participants = [
  { teamId: 'team_1', userId: 'uuid-arthur', isBot: false, codename: 'Kimura', color: '#62c370', initialCredits: 1800 },
  { teamId: 'team_2', userId: 'uuid-rival',  isBot: false, codename: 'Sora',   color: '#eab042', initialCredits: 1200 },
  { teamId: 'team_3', userId: null, isBot: true, botProfileId: 'rival_viper', codename: 'Viper', color: '#de5246', initialCredits: 800 },
];

let state = createServerState({ matchId: 'room_1c', mode: MATCH_MODE.MULTIPLAYER, participants, config, world });
const secId = Object.keys(state.sectors)[0];
const t1Unit = state.teams.team_1.roster[0].id;
const t2Unit = state.teams.team_2.roster[0].id;
state = {
  ...state,
  sectors: { ...state.sectors, [secId]: { ...state.sectors[secId], ownerTeamId: 'team_2' } },
  teams: {
    ...state.teams,
    team_2: {
      ...state.teams.team_2,
      roster: state.teams.team_2.roster.map((h) => (h.id === t2Unit ? { ...h, status: HUNTER_STATUS.STATIONED, sectorId: secId } : h)),
    },
  },
};

let res = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.START_SECTOR_SIEGE, payload: { sectorId: secId, hunterIds: [t1Unit], forcedMode: 'SEQUENCE' } },
  config,
  world,
});
assert(res.ok, 'Cerco humano deveria iniciar');
state = res.state;
while (getTeam({ state, teamId: 'team_1' }).activeModal) {
  const m = getTeam({ state, teamId: 'team_1' }).activeModal;
  res = dispatchAction({
    state,
    actorTeamId: 'team_1',
    action: { type: ACTION_TYPES.MODAL_ANSWER, payload: { modalId: m.id, value: m.nextExpected } },
    config,
    world,
  });
  assert(res.ok, 'MODAL_ANSWER válido');
  state = res.state;
}
assert(state.sectors[secId].ownerTeamId === 'team_1', 'team_1 conquista setor após resolver minigame');

const hack1 = createHackerOffer({ config, world, offerId: 901, forcedRank: 'B' });
const hack2 = createHackerOffer({ config, world, offerId: 902, forcedRank: 'C' });
const empOffer = createHackerOffer({ config, world, offerId: 903, forcedRank: 'S', isEmergencyEmp: true });
state = { ...state, hackerOffers: [hack1, hack2, empOffer] };

res = dispatchAction({ state, actorTeamId: 'team_2', action: { type: ACTION_TYPES.BUY_CONSUMABLE, payload: { itemId: 'auto_purge' } }, config, world });
assert(res.ok, 'team_2 compra Purge Seletivo');
state = res.state;

res = dispatchAction({ state, actorTeamId: 'team_1', action: { type: ACTION_TYPES.HIRE_HACKER_OFFER, payload: { offerId: hack1.id, targetTeamId: 'team_2' } }, config, world });
assert(res.ok, 'Hacker B entra em team_2');
state = res.state;

res = dispatchAction({ state, actorTeamId: 'team_2', action: { type: ACTION_TYPES.USE_AUTO_PURGE }, config, world });
assert(res.ok && isTeamInLockdown({ state: res.state, team: getTeam({ state: res.state, teamId: 'team_2' }) }), 'Purge Seletivo ativa Lockdown');
state = res.state;

res = dispatchAction({ state, actorTeamId: 'team_1', action: { type: ACTION_TYPES.HIRE_HACKER_OFFER, payload: { offerId: hack2.id, targetTeamId: 'team_2' } }, config, world });
assert(!res.ok && res.error.code === 'TARGET_IN_LOCKDOWN', 'Lockdown bloqueia 2º Hacker comum');

state = { ...state, teams: { ...state.teams, team_2: { ...state.teams.team_2, status: TEAM_STATUS.EXTRACTING, extractingRemaining: 25 } } };
res = dispatchAction({ state, actorTeamId: 'team_1', action: { type: ACTION_TYPES.HIRE_HACKER_OFFER, payload: { offerId: empOffer.id, targetTeamId: 'team_2' } }, config, world });
assert(res.ok, 'EMP fura Lockdown durante Extração');

const hackBot = createHackerOffer({ config, world, offerId: 904, forcedRank: 'A' });
state = { ...res.state, hackerOffers: [hackBot] };
res = dispatchAction({ state, actorTeamId: 'team_1', action: { type: ACTION_TYPES.HIRE_HACKER_OFFER, payload: { offerId: hackBot.id, targetTeamId: 'team_3' } }, config, world });
assert(res.ok, 'Hacker contra Bot');
state = advanceTicks({ state: res.state, ticks: 8, config, world });
assert(isTeamInLockdown({ state, team: getTeam({ state, teamId: 'team_3' }) }), 'Bot entra em Lockdown após hack');

console.log('ETAPA 1C OK! 2 Eixos, todos os 11 minigames codificados, cercos PvP, Hackers simétricos e Lockdown validados!');
