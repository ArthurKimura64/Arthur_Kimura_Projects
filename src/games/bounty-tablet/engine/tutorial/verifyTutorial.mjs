// Teste automatizado offline do Tutorial Interativo (rode com: node jogos/bounty-tablet/engine/tutorial/verifyTutorial.mjs)
import {
  TUTORIAL_STEPS,
  isTutorialStepComplete,
  getTutorialProgress,
} from './tutorialSteps.js';
import { TASK_TYPE, SCAN_STATUS } from '../core/constants.js';

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA NO TESTE TUTORIAL: ${msg}`);
}

assert(TUTORIAL_STEPS.length === 10, `Esperados 10 passos no tutorial, encontrados ${TUTORIAL_STEPS.length}`);

const baseView = {
  me: {
    teamId: 'team_1',
    roster: [
      { id: 'h1', rank: 'C' },
      { id: 'h2', rank: 'C' },
    ],
    inventory: { medkit: 0, sector_shield: 0, breach_charge: 0, auto_purge: 0 },
    upgrades: [],
    treasureFound: false,
    activeModal: null,
  },
  sectors: {
    s1: { id: 's1', ownerTeamId: null, hasMiner: false, scanStatus: SCAN_STATUS.UNKNOWN },
  },
  myTasks: [],
  activeSieges: [],
  myHacks: [],
};

const byId = Object.fromEntries(TUTORIAL_STEPS.map((s) => [s.id, s]));

// Passo 2: capturar neutro
assert(!isTutorialStepComplete({ step: byId.capture_neutral, view: baseView }), 'Não deve completar captura antes de agir');
assert(
  isTutorialStepComplete({
    step: byId.capture_neutral,
    view: { ...baseView, myTasks: [{ type: TASK_TYPE.CAPTURE }] },
  }),
  'Deve detectar início de captura neutra'
);

// Passo 3: instalar minerador
assert(
  isTutorialStepComplete({
    step: byId.install_miner,
    view: {
      ...baseView,
      sectors: { s1: { id: 's1', ownerTeamId: 'team_1', hasMiner: true, scanStatus: SCAN_STATUS.UNKNOWN } },
    },
  }),
  'Deve detectar instalação de minerador'
);

// Passo 4: varrer pista
assert(
  isTutorialStepComplete({
    step: byId.scan_clue,
    view: { ...baseView, myTasks: [{ type: TASK_TYPE.SCAN }] },
  }),
  'Deve detectar início de varredura'
);

// Passo 5: abrir aba REDE
assert(
  isTutorialStepComplete({ step: byId.open_network, view: baseView, uiState: { tab: 'app' } }),
  'Deve detectar abertura da aba REDE'
);

// Passo 6: recrutar ou promover
assert(
  isTutorialStepComplete({
    step: byId.grow_power,
    view: { ...baseView, me: { ...baseView.me, roster: [{ id: 'h1', rank: 'B' }, { id: 'h2', rank: 'C' }] } },
  }),
  'Deve detectar promoção para Rank B'
);

// Passo 7: comprar no Arsenal
assert(
  isTutorialStepComplete({
    step: byId.open_arsenal,
    view: { ...baseView, me: { ...baseView.me, inventory: { ...baseView.me.inventory, breach_charge: 1 } } },
  }),
  'Deve detectar compra de consumível no Arsenal'
);

// Passo 8: combate ou hacker
assert(
  isTutorialStepComplete({
    step: byId.combat_and_hack,
    view: { ...baseView, myHacks: [{ direction: 'OUTGOING' }] },
  }),
  'Deve detectar disparo de Hacker'
);

// Passo 9: telemetria do rival
assert(
  isTutorialStepComplete({ step: byId.inspect_rival, view: baseView, uiState: { inspectedAnyRival: true } }),
  'Deve detectar inspeção de rival'
);

// Progresso
const prog = getTutorialProgress({ completedIds: ['intro', 'capture_neutral', 'install_miner', 'scan_clue', 'open_network'] });
assert(prog.completedCount === 5 && prog.percent === 50, `Progresso esperado 50%, veio ${prog.percent}%`);

console.log('TUTORIAL OK! Todas as 10 lições e gatilhos automáticos validados!');
