// Teste automatizado offline da Etapa 1D (rode com: node games/bounty-tablet/engine/core/verifyStage1D.mjs)
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MATCH_MODE, ACTION_TYPES } from './constants.js';
import { createServerState } from './serverState.js';
import { dispatchAction } from './actionDispatcher.js';
import { projectClientView } from './clientProjection.js';
import { createLocalAdapter } from '../adapters/localAdapter.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(resolve(__dir, '../../data/gameConfig.json'), 'utf8'));
const world = JSON.parse(readFileSync(resolve(__dir, '../../data/worldData.json'), 'utf8'));

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA NO TESTE 1D: ${msg}`);
}

// 1. Fog of War em segredos (Tesouro, pistas e logs privados) + Telemetria Natural de Oponentes
const participants = [
  { teamId: 'team_1', userId: 'uuid-arthur', isBot: false, codename: 'Kimura', color: '#62c370', initialCredits: 500 },
  { teamId: 'team_2', userId: 'uuid-amigo',  isBot: false, codename: 'Sora',   color: '#eab042', initialCredits: 777 },
  { teamId: 'team_3', userId: null, isBot: true, botProfileId: 'rival_viper', codename: 'Viper', color: '#de5246', initialCredits: 666 },
];

let state = createServerState({
  matchId: 'room_1d_fog',
  mode: MATCH_MODE.MULTIPLAYER,
  participants,
  config,
  world,
});

const firstSec = Object.keys(state.sectors)[0];
state = {
  ...state,
  teams: {
    ...state.teams,
    team_2: {
      ...state.teams.team_2,
      scannedSectors: { [firstSec]: 'RESIDUAL' },
    },
  },
};

const upRes = dispatchAction({
  state,
  actorTeamId: 'team_2',
  action: { type: ACTION_TYPES.BUY_UPGRADE, payload: { upgradeId: 'firewall_1' } },
  config,
  world,
});
assert(upRes.ok, 'team_2 compra Firewall 1');
state = upRes.state;

const view1 = projectClientView({ state, viewerTeamId: 'team_1', config });
// Segredos continuam protegidos por Fog of War!
assert(view1.knownTreasureSectorId === null, 'treasureSectorId NÃO pode vazar antes de ser descoberto');
assert(view1.sectors[firstSec].scanStatus === 'UNKNOWN', 'Pista privada de team_2 NÃO pode vazar para team_1');
assert(!view1.logs.some((l) => l.message.includes('Firewall')), 'Log privado (TEAM) de team_2 NÃO pode vazar para team_1');

// Telemetria pública natural (antigo Spyware) agora visível para todos sem custo!
const opp2 = view1.opponents.find((o) => o.teamId === 'team_2');
assert(typeof opp2.credits === 'number' && opp2.creditsLabel === `$${opp2.credits}`, 'Créditos do rival visíveis naturalmente');
assert(opp2.firewallLevel === 1, 'Firewall do rival visível naturalmente');
assert(opp2.rosterTotal === 2 && opp2.idleCount === 2, 'Roster do rival visível naturalmente');
assert(opp2.isHackBusy === false, 'Rival livre deve projetar isHackBusy=false');

// 2. Teste do localAdapter (fluxo completo Solo offline)
const adapter = createLocalAdapter({ config, world, humanUserId: 'uuid-arthur', humanCodename: 'Kimura' });
let updates = 0;
const unsub = adapter.subscribe(() => { updates += 1; });

adapter.reset({ rivalCount: 2 });
const snap = adapter.getSnapshot();
assert(snap.view && snap.view.teamCount === 3, 'localAdapter 2R deve criar 3 equipes (16 setores)');
assert(Object.keys(snap.view.sectors).length === 16, '2R deve projetar 16 setores');

const secId = Object.keys(snap.view.sectors)[0];
const hunterId = snap.view.me.roster[0].id;
const actRes = adapter.sendAction(ACTION_TYPES.CAPTURE_NEUTRAL, { sectorId: secId, hunterId });
assert(actRes.ok, 'localAdapter deve executar CAPTURE_NEUTRAL');
assert(adapter.getSnapshot().view.myTasks.length === 1, 'Captura deve aparecer em myTasks');

adapter.togglePause();
assert(adapter.getSnapshot().paused === true, 'Pausa local deve funcionar');

unsub();
adapter.destroy();
assert(updates >= 3, 'Subscribers devem ser notificados nas mudanças de estado');

console.log('ETAPA 1D OK! Fog of War em segredos, telemetria natural de rivais e localAdapter validados!');
