// Teste automatizado dos 11 minigames (estilo WTTG, sem POPUPS) + Bot AI aprimorada
// Rode com: node games/bounty-tablet/engine/core/verifyBotAndWttg.mjs
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MATCH_MODE,
  TEAM_STATUS,
  HUNTER_STATUS,
  SCAN_STATUS,
  ACTION_TYPES,
} from './constants.js';
import {
  MINIGAME_MODES,
  resolveLockTierByPower,
  buildTwoAxisPuzzle,
  evaluateModalAnswer,
} from './minigameEngine.js';
import { createServerState, createHackerOffer } from './serverState.js';
import { decideBotActions } from './botBrain.js';
import { resolveHackOutcome } from './hackActions.js';
import { dispatchAction } from './actionDispatcher.js';
import { processServerTick } from './tickEngine.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(resolve(__dir, '../../data/gameConfig.json'), 'utf8'));
const world = JSON.parse(readFileSync(resolve(__dir, '../../data/worldData.json'), 'utf8'));

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA NO TESTE WTTG/BOT: ${msg}`);
}

// 1. POPUPS removido e 11 modos codificados presentes
assert(!MINIGAME_MODES.includes('POPUPS'), 'POPUPS não deve mais existir em MINIGAME_MODES');
assert(MINIGAME_MODES.length === 11, `Esperados 11 minigames, encontrados ${MINIGAME_MODES.length}`);
assert(
  MINIGAME_MODES.includes('HEX_BREACH') &&
    MINIGAME_MODES.includes('BIT_MASK') &&
    MINIGAME_MODES.includes('DOS_BLOCKER'),
  'Os 3 modos estilo Welcome to the Game devem estar registrados'
);

// 2. Resolver TODOS os 11 modos em LIGHT e ARMORED garantindo 100% de solvabilidade!
for (const defPower of [1, 12]) {
  const lockSpec = resolveLockTierByPower({ defenderPower: defPower, config });
  for (const mode of MINIGAME_MODES) {
    let modal = buildTwoAxisPuzzle({ lockSpec, timeDelta: 0, wrongPenalty: 1, forcedMode: mode });
    let solved = false;
    for (let guard = 0; guard < 30 && !solved; guard += 1) {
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
          let sum = 0;
          const ids = [];
          for (let i = 0; i < chips.length; i += 1) {
            if (mask & (1 << i)) {
              sum += chips[i].value;
              ids.push(chips[i].id);
            }
          }
          if (sum === modal.targetSum) { sol = ids; break; }
        }
        assert(sol, 'CIPHER_MATH precisa ter solução');
        answer = sol.find((id) => !modal.selectedIds.includes(id));
      } else if (mode === 'PATTERN_GRID') {
        answer = modal.pattern.find((idx) => !modal.matchedCells.includes(idx));
      } else if (mode === 'HEX_BREACH') {
        const targetCode = modal.targetSequence[modal.stepIndex];
        const cell = modal.cells.find(
          (c) =>
            c.code === targetCode &&
            !modal.usedCellIds.includes(c.id) &&
            (modal.axis === 'ROW' ? c.row === modal.activeLine : c.col === modal.activeLine)
        );
        assert(cell, `HEX_BREACH precisa ter célula válida para ${targetCode}`);
        answer = cell.id;
      } else if (mode === 'BIT_MASK') {
        const diffIdx = modal.targetBits.findIndex((b, i) => modal.userBits[i] !== b);
        answer = diffIdx >= 0 ? diffIdx : '__SUBMIT__';
      } else if (mode === 'DOS_BLOCKER') {
        answer = modal.packets.find((p) => p.isMalicious && !p.blocked).id;
      }

      const res = evaluateModalAnswer({ modal, value: answer });
      assert(res.outcome !== 'FAILED', `Modo ${mode} (${lockSpec.key}) não deveria falhar com resposta certa`);
      if (res.outcome === 'SOLVED') solved = true;
      modal = res.modal;
    }
    assert(solved, `Modo ${mode} (${lockSpec.key}) não foi resolvido!`);
  }
}

// 3. Reembolso de 30% ($195) ao cancelar Extração com EMP
const participants = [
  { teamId: 'team_1', userId: 'u1', isBot: false, codename: 'Kimura', color: '#62c370', initialCredits: 1000 },
  { teamId: 'team_2', userId: null, isBot: true, botProfileId: 'rival_viper', codename: 'Viper', color: '#de5246', initialCredits: 300 },
  { teamId: 'team_3', userId: null, isBot: true, botProfileId: 'rival_corvo', codename: 'Corvo', color: '#d9a036', initialCredits: 300 },
];

let state = createServerState({ matchId: 'wttg_bot_test', mode: MATCH_MODE.SOLO, participants, config, world });
assert(world.rivals.find((r) => r.id === 'rival_viper').initialCredits === 300, 'Viper deve iniciar com $300 simétrico');

const emp = createHackerOffer({ config, world, offerId: 888, forcedRank: 'S', isEmergencyEmp: true });
state = {
  ...state,
  hackerOffers: [emp],
  teams: {
    ...state.teams,
    team_2: {
      ...state.teams.team_2,
      credits: 100,
      status: TEAM_STATUS.EXTRACTING,
      extractingRemaining: 20,
      completedPreps: ['prep_sec'],
    },
  },
};

let act = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.HIRE_HACKER_OFFER, payload: { offerId: emp.id, targetTeamId: 'team_2' } },
  config,
  world,
});
assert(act.ok, 'EMP disparado contra Extração');
state = resolveHackOutcome({ state: act.state, hackId: act.state.activeHacks[0].id, hackSucceeded: true, config });
const expectedRefund = Math.round((config.treasure.extractionCost * 30) / 100);
assert(state.teams.team_2.credits === 100 + expectedRefund, `Extração cancelada deve devolver $${expectedRefund}`);

// 4. Bot AI: cooldowns separados (siegeCooldown vs hackCooldown) + bypass de maxSectors para suspeitos
const allSecs = Object.values(state.sectors);
const suspectSec = allSecs[0];
const suspectNbSet = new Set(suspectSec.neighbors);
const residualNeighbor = state.sectors[suspectSec.neighbors[0]];
// Possui o vizinho RESIDUAL + todos os demais vizinhos dele (exceto suspectSec) até completar 5 setores
const fiveOwnedIds = [
  residualNeighbor.id,
  ...residualNeighbor.neighbors.filter((id) => id !== suspectSec.id),
];
for (const s of allSecs) {
  if (fiveOwnedIds.length >= 5) break;
  if (s.id !== suspectSec.id && !fiveOwnedIds.includes(s.id)) fiveOwnedIds.push(s.id);
}

const sectorsForBot = { ...state.sectors };
for (const sid of fiveOwnedIds) {
  sectorsForBot[sid] = { ...sectorsForBot[sid], ownerTeamId: 'team_2', hasMiner: true };
}
sectorsForBot[suspectSec.id] = { ...sectorsForBot[suspectSec.id], ownerTeamId: null, hasMiner: false };

const botRoster = [
  ...fiveOwnedIds.map((sid, i) => ({ id: `b_s_${i}`, name: `G${i}`, rank: 'C', status: HUNTER_STATUS.STATIONED, sectorId: sid, taskId: null, siegeId: null, injuryTimer: 0 })),
  { id: 'b_idle', name: 'Livre', rank: 'B', status: HUNTER_STATUS.IDLE, sectorId: null, taskId: null, siegeId: null, injuryTimer: 0 },
];
// Vizinhos de suspectSec ficam RESIDUAL; demais setores próprios ficam NEGATIVE (sem descartar suspectSec!)
const scannedMap = {};
for (const sid of fiveOwnedIds) {
  scannedMap[sid] = suspectNbSet.has(sid) ? SCAN_STATUS.RESIDUAL : SCAN_STATUS.NEGATIVE;
}

const botTestState = {
  ...state,
  requests: [],
  hunterOffers: [],
  hackerOffers: [],
  sectors: sectorsForBot,
  teams: {
    ...state.teams,
    team_2: {
      ...state.teams.team_2,
      status: TEAM_STATUS.ACTIVE,
      credits: 400,
      treasureFound: false,
      scannedSectors: scannedMap,
      roster: botRoster,
      botMemory: { decisionTick: 0, siegeCooldown: 0, hackCooldown: 20, attackCooldown: 0, promoteCooldown: 20 },
    },
  },
};

const botPlan = decideBotActions({ state: botTestState, botTeamId: 'team_2', config, world });
assert(
  botPlan.some((a) => a.type === ACTION_TYPES.CAPTURE_NEUTRAL && a.payload.sectorId === suspectSec.id),
  'Bot deve capturar setor SUSPEITO mesmo já atingindo maxSectors!'
);

const afterTick = processServerTick({ state: botTestState, config, world });
assert(afterTick.teams.team_2.botMemory.hackCooldown === 19, 'hackCooldown deve decrementar independentemente');

console.log('WTTG & BOT AI OK! 11 minigames (HEX_BREACH, BIT_MASK, DOS_BLOCKER), zero POPUPS, reembolso 30% e melhorias da IA validados!');
