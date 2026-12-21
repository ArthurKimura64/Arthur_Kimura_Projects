// Teste rápido offline da Etapa 1A (rode com: node games/bounty-tablet/engine/core/verifyStage1A.mjs)
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MATCH_MODE, ACTION_TYPES, LOG_SCOPE } from './constants.js';
import {
  createSoloParticipants,
  createServerState,
  getTeam,
  getTeamFirewallLevel,
  getTeamIncomeBreakdown,
} from './serverState.js';
import { dispatchAction } from './actionDispatcher.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(resolve(__dir, '../../data/gameConfig.json'), 'utf8'));
const world = JSON.parse(readFileSync(resolve(__dir, '../../data/worldData.json'), 'utf8'));

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA NO TESTE 1A: ${msg}`);
}

// 1. Partida mista simulando 2 usuários autenticados (UUIDs Supabase) + 2 bots
const participants = [
  { teamId: 'team_1', userId: 'uuid-arthur-001', isBot: false, codename: 'Kimura', color: '#62c370' },
  { teamId: 'team_2', userId: 'uuid-amigo-002',  isBot: false, codename: 'Sora',   color: '#eab042' },
  { teamId: 'team_3', userId: null, isBot: true, botProfileId: 'rival_viper', codename: 'Viper', color: '#de5246' },
  { teamId: 'team_4', userId: null, isBot: true, botProfileId: 'rival_corvo', codename: 'Corvo', color: '#53b0be' },
];

let state = createServerState({
  matchId: 'room_test_01',
  mode: MATCH_MODE.MULTIPLAYER,
  participants,
  config,
  world,
});

assert(state.teamOrder.length === 4, 'Deve criar 4 equipes simétricas');
assert(Object.keys(state.sectors).length === 20, '4 equipes devem ativar 20 setores');
assert(getTeam({ state, teamId: 'team_1' }).userId === 'uuid-arthur-001', 'userId preservado para Auth');
assert(getTeam({ state, teamId: 'team_3' }).isBot === true, 'Bot marcado corretamente');
assert(getTeamIncomeBreakdown({ state, teamId: 'team_1', config }).totalIncome === 2, 'Renda base $2/s');

// 2. Equipe humana contrata caçador do pool compartilhado
const offerId = state.hunterOffers[0].id;
let res = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.HIRE_HUNTER_OFFER, payload: { offerId } },
  config,
  world,
});
assert(res.ok, `Contratação deveria passar: ${res.error?.message}`);
state = res.state;
assert(getTeam({ state, teamId: 'team_1' }).roster.length === 3, 'Roster deve subir para 3');

// 3. Bot tenta contratar a MESMA oferta -> deve falhar (pool compartilhado real!)
res = dispatchAction({
  state,
  actorTeamId: 'team_3',
  action: { type: ACTION_TYPES.HIRE_HUNTER_OFFER, payload: { offerId } },
  config,
  world,
});
assert(!res.ok && res.error.code === 'OFFER_UNAVAILABLE', 'Bot não pode comprar oferta já levada');

// 4. Bot compra Firewall Nível 1 usando exatamente a mesma ação que um humano!
res = dispatchAction({
  state,
  actorTeamId: 'team_3',
  action: { type: ACTION_TYPES.BUY_UPGRADE, payload: { upgradeId: 'firewall_1' } },
  config,
  world,
});
assert(res.ok, `Bot deve conseguir comprar Firewall: ${res.error?.message}`);
state = res.state;
assert(getTeamFirewallLevel({ team: getTeam({ state, teamId: 'team_3' }) }) === 1, 'Bot com Firewall Nív.1');

// 5. Log de upgrade do bot tem escopo TEAM (não vaza para outros jogadores!)
assert(state.logs[0].scope === LOG_SCOPE.TEAM, 'Log de upgrade deve ser privado da equipe');

// 7. Validação do factory Solo (1 humano + 2 bots -> 16 setores)
const soloState = createServerState({
  mode: MATCH_MODE.SOLO,
  participants: createSoloParticipants({ humanUserId: 'uuid-arthur-001', rivalCount: 2, world, config }),
  config,
  world,
});
assert(Object.keys(soloState.sectors).length === 16, 'Solo 2R deve gerar 16 setores');

console.log('ETAPA 1A OK! Todas as 6 verificações de simetria passaram.');
