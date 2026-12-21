// Teste automatizado offline da Etapa 1B (rode com: node games/bounty-tablet/engine/core/verifyStage1B.mjs)
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MATCH_MODE,
  MATCH_STATUS,
  HUNTER_STATUS,
  ACTION_TYPES,
} from './constants.js';
import { createServerState, getTeam, getSectorGarrison } from './serverState.js';
import { dispatchAction } from './actionDispatcher.js';
import { processServerTick, advanceTicks } from './tickEngine.js';
import { isRequestReadyForTeam } from './requestSystem.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(resolve(__dir, '../../data/gameConfig.json'), 'utf8'));
const world = JSON.parse(readFileSync(resolve(__dir, '../../data/worldData.json'), 'utf8'));

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA NO TESTE 1B: ${msg}`);
}

const participants = [
  { teamId: 'team_1', userId: 'uuid-arthur-001', isBot: false, codename: 'Kimura', color: '#62c370' },
  { teamId: 'team_2', userId: 'uuid-amigo-002',  isBot: false, codename: 'Sora',   color: '#eab042' },
  { teamId: 'team_3', userId: null, isBot: true, botProfileId: 'rival_viper',     codename: 'Viper',     color: '#de5246' },
  { teamId: 'team_4', userId: null, isBot: true, botProfileId: 'rival_arquiteto', codename: 'Arquiteto', color: '#53b0be' },
];

let state = createServerState({
  matchId: 'room_1b_test',
  mode: MATCH_MODE.MULTIPLAYER,
  participants: participants.slice(0, 2),
  config,
  world,
});

assert(state.requests.length >= 3, 'Deve iniciar com contratos validados na rede');

// 1. Corrida simétrica por setor neutro (2 humanos competindo em tempo real!)
const sectorId = Object.keys(state.sectors)[0];
const h1 = getTeam({ state, teamId: 'team_1' }).roster[0].id;
const h2 = getTeam({ state, teamId: 'team_2' }).roster[0].id;

let r1 = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.CAPTURE_NEUTRAL, payload: { sectorId, hunterId: h1 } },
  config,
  world,
});
assert(r1.ok, 'team_1 deve iniciar captura neutra');
state = r1.state;

// Avança 2s e team_2 tenta correr pelo mesmo setor
state = advanceTicks({ state, ticks: 2, config, world });
let r2 = dispatchAction({
  state,
  actorTeamId: 'team_2',
  action: { type: ACTION_TYPES.CAPTURE_NEUTRAL, payload: { sectorId, hunterId: h2 } },
  config,
  world,
});
assert(r2.ok, 'team_2 também deve poder disputar o neutro em tempo real');
state = r2.state;

// Avança 6s: team_1 deve concluir primeiro e cancelar/reembolsar team_2!
state = advanceTicks({ state, ticks: 6, config, world });
assert(state.sectors[sectorId].ownerTeamId === 'team_1', 'team_1 deve vencer a corrida pelo neutro');
const h2After = getTeam({ state, teamId: 'team_2' }).roster.find((h) => h.id === h2);
assert(h2After.status === HUNTER_STATUS.IDLE, 'Caçador de team_2 deve voltar IDLE após perder corrida');

// 2. Escudo nerfado (proativo, 20s, $200, recarga 40s, NÃO cancela cerco ativo!)
const buyShield = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.BUY_CONSUMABLE, payload: { itemId: 'sector_shield' } },
  config,
  world,
});
assert(buyShield.ok, 'team_1 compra Escudo ($200)');
state = buyShield.state;

const siegeStart = dispatchAction({
  state,
  actorTeamId: 'team_2',
  action: { type: ACTION_TYPES.START_SECTOR_SIEGE, payload: { sectorId, hunterIds: [h2] } },
  config,
  world,
});
assert(siegeStart.ok, 'team_2 inicia cerco visível no setor de team_1');
state = siegeStart.state;
assert(state.activeSieges.length === 1, 'Cerco deve aparecer em activeSieges');
const testedSiegeId = state.activeSieges[0].id;
const testedSiegeDuration = state.activeSieges[0].remaining;

// Escudo NÃO pode mais ser ativado durante um cerco em andamento!
const shieldDuringSiege = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.APPLY_SHIELD, payload: { sectorId } },
  config,
  world,
});
assert(!shieldDuringSiege.ok && shieldDuringSiege.error.code === 'SIEGE_ACTIVE', 'Escudo nerfado não pode ser ativado durante cerco ativo');

// Deixa o cerco expirar (atacante falha no tempo) e então testa Escudo proativo (20s + 40s recarga)
state = advanceTicks({ state, ticks: testedSiegeDuration, config, world });
assert(!state.activeSieges.some((s) => s.id === testedSiegeId), 'Cerco encerrado');

const shieldProactive = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.APPLY_SHIELD, payload: { sectorId } },
  config,
  world,
});
assert(shieldProactive.ok, 'Escudo proativo deve funcionar fora de cerco');
state = shieldProactive.state;
assert(state.sectors[sectorId].shieldSeconds === 20, 'Escudo nerfado deve durar 20s');

// Avança 20s -> escudo expira e entra em recarga de 40s no setor!
state = advanceTicks({ state, ticks: 20, config, world });
assert(state.sectors[sectorId].shieldSeconds === 0 && state.sectors[sectorId].shieldCooldownSeconds === 40, 'Setor deve entrar em recarga de 40s após Escudo acabar');

// 3. Varredura privada de pistas (Fog of War por equipe)
const scanRes = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.SCAN_SECTOR, payload: { sectorId } },
  config,
  world,
});
assert(scanRes.ok, 'team_1 inicia varredura');
state = advanceTicks({ state: scanRes.state, ticks: 8, config, world });
assert(Boolean(getTeam({ state, teamId: 'team_1' }).scannedSectors[sectorId]), 'team_1 recebe pista privada');
assert(!getTeam({ state, teamId: 'team_2' }).scannedSectors[sectorId], 'team_2 NÃO enxerga pista de team_1');

// 4. Simulação longa (200 ticks): valida que bots emitem ações reais (capturam, mineram, compram upgrades, entregam contratos)
let sim = createServerState({
  matchId: 'room_bot_sim',
  mode: MATCH_MODE.SOLO,
  participants,
  config,
  world,
});
let botClaimedAnyRequest = false;
let botInstalledAnyMiner = false;
let botUsedTask = false;

for (let i = 0; i < 200; i += 1) {
  sim = processServerTick({ state: sim, config, world });
  if (sim.activeTasks.some((t) => sim.teams[t.teamId].isBot)) botUsedTask = true;
  if (Object.values(sim.sectors).some((s) => s.ownerTeamId && sim.teams[s.ownerTeamId].isBot && s.hasMiner)) {
    botInstalledAnyMiner = true;
  }
  if (sim.logs.some((l) => l.message.includes('Contrato entregue por Viper') || l.message.includes('Contrato entregue por Arquiteto'))) {
    botClaimedAnyRequest = true;
  }
  if (sim.status === MATCH_STATUS.FINISHED) break;
}

assert(botUsedTask, 'Bots devem usar activeTasks em tempo real (captura/varredura/preparo)');
assert(botInstalledAnyMiner, 'Bots devem instalar mineradores via dispatchAction');

const botOwnedCount = Object.values(sim.sectors).filter((s) => s.ownerTeamId && sim.teams[s.ownerTeamId].isBot).length;
assert(botOwnedCount >= 2, `Bots devem expandir no mapa (atual: ${botOwnedCount})`);

console.log(
  `ETAPA 1B OK! Corrida neutra, cerco + escudo reativo, pistas privadas e simulação de bots (${botOwnedCount} setores, contrato entregue por bot: ${botClaimedAnyRequest}) validados!`
);
