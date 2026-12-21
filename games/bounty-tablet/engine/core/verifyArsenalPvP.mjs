// Teste automatizado do Arsenal Multiplayer (rode com: node games/bounty-tablet/engine/core/verifyArsenalPvP.mjs)
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MATCH_MODE,
  HUNTER_STATUS,
  ACTION_TYPES,
} from './constants.js';
import {
  createServerState,
  createHackerOffer,
  getTeam,
  getTeamIncomeBreakdown,
  getTeamLockdownDuration,
} from './serverState.js';
import { getTwoAxisSiegePreview } from './minigameEngine.js';
import { dispatchAction } from './actionDispatcher.js';
import { advanceTicks } from './tickEngine.js';
import { resolveHackOutcome } from './hackActions.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(resolve(__dir, '../../data/gameConfig.json'), 'utf8'));
const world = JSON.parse(readFileSync(resolve(__dir, '../../data/worldData.json'), 'utf8'));

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA NO TESTE ARSENAL PVP: ${msg}`);
}

const participants = [
  { teamId: 'team_1', userId: 'uuid-p1', isBot: false, codename: 'Kimura', color: '#62c370', initialCredits: 2500 },
  { teamId: 'team_2', userId: 'uuid-p2', isBot: false, codename: 'Sora',   color: '#eab042', initialCredits: 2500 },
];

let state = createServerState({
  matchId: 'room_arsenal_pvp',
  mode: MATCH_MODE.MULTIPLAYER,
  participants,
  config,
  world,
});

const secId = Object.keys(state.sectors)[0];
const t2h1 = state.teams.team_2.roster[0].id;
state = {
  ...state,
  sectors: {
    ...state.sectors,
    [secId]: { ...state.sectors[secId], ownerTeamId: 'team_2', hasMiner: true },
  },
  teams: {
    ...state.teams,
    team_2: {
      ...state.teams.team_2,
      roster: state.teams.team_2.roster.map((h) =>
        h.id === t2h1 ? { ...h, status: HUNTER_STATUS.STATIONED, sectorId: secId } : h
      ),
    },
  },
};

// 1. Carga de Brecha estoura Escudo ativo na hora e aciona recarga de 40s!
let res = dispatchAction({ state, actorTeamId: 'team_2', action: { type: ACTION_TYPES.BUY_CONSUMABLE, payload: { itemId: 'sector_shield' } }, config, world });
assert(res.ok, 'team_2 compra Escudo');
state = res.state;

res = dispatchAction({ state, actorTeamId: 'team_2', action: { type: ACTION_TYPES.APPLY_SHIELD, payload: { sectorId: secId } }, config, world });
assert(res.ok, 'Escudo proativo aceito');
state = res.state;
assert(state.sectors[secId].shieldSeconds === 20, 'Escudo proativo 20s');

res = dispatchAction({ state, actorTeamId: 'team_1', action: { type: ACTION_TYPES.BUY_CONSUMABLE, payload: { itemId: 'breach_charge' } }, config, world });
assert(res.ok, 'team_1 compra Carga de Brecha #1');
state = res.state;
res = dispatchAction({ state, actorTeamId: 'team_1', action: { type: ACTION_TYPES.BUY_CONSUMABLE, payload: { itemId: 'breach_charge' } }, config, world });
assert(res.ok, 'team_1 compra Carga de Brecha #2');
state = res.state;

res = dispatchAction({ state, actorTeamId: 'team_1', action: { type: ACTION_TYPES.USE_BREACH_CHARGE, payload: { sectorId: secId } }, config, world });
assert(res.ok, 'Carga de Brecha deve estourar Escudo inimigo');
state = res.state;
assert(state.sectors[secId].shieldSeconds === 0 && state.sectors[secId].shieldCooldownSeconds === 40, 'Escudo zerado e setor em recarga de 40s');

// 2. Segunda Carga de Brecha no setor sem escudo desativa o Minerador por 30s!
const incomeBefore = getTeamIncomeBreakdown({ state, teamId: 'team_2', config }).minerIncome;
assert(incomeBefore > 0, 'Minerador de team_2 deve estar gerando renda');

res = dispatchAction({ state, actorTeamId: 'team_1', action: { type: ACTION_TYPES.USE_BREACH_CHARGE, payload: { sectorId: secId } }, config, world });
assert(res.ok, 'Segunda Carga de Brecha desliga minerador');
state = res.state;
assert(state.sectors[secId].minerDisabledSeconds === 30, 'Minerador desligado por 30s');
assert(getTeamIncomeBreakdown({ state, teamId: 'team_2', config }).minerIncome === 0, 'Minerador sabotado gera $0/s');

// 3. Fortificação Territorial (-2s) vs Doutrina de Assalto (+2s) nos 2 Eixos!
const prevFortOnly = getTwoAxisSiegePreview({ attackerPower: 2, defenderPower: 2, hasAssaultDoctrine: false, defenderHasFortification: true, config });
assert(prevFortOnly.timeDelta === -2, `Fortificação deve tirar -2s no empate (got ${prevFortOnly.timeDelta})`);

const prevBoth = getTwoAxisSiegePreview({ attackerPower: 2, defenderPower: 2, hasAssaultDoctrine: true, defenderHasFortification: true, config });
assert(prevBoth.timeDelta === 0, 'Assalto (+2s) anula Fortificação (-2s)');

// 4. Operações Rápidas reduz -2s na captura neutra!
res = dispatchAction({ state, actorTeamId: 'team_1', action: { type: ACTION_TYPES.BUY_UPGRADE, payload: { upgradeId: 'rapid_ops' } }, config, world });
assert(res.ok, 'team_1 instala Operações Rápidas');
state = res.state;

const neutralId = Object.keys(state.sectors).find((id) => !state.sectors[id].ownerTeamId);
const t1h1 = state.teams.team_1.roster[0].id;
res = dispatchAction({ state, actorTeamId: 'team_1', action: { type: ACTION_TYPES.CAPTURE_NEUTRAL, payload: { sectorId: neutralId, hunterId: t1h1 } }, config, world });
assert(res.ok, 'Captura neutra iniciada');
state = res.state;
const capTask = state.activeTasks.find((t) => t.teamId === 'team_1' && t.sectorId === neutralId);
assert(capTask.totalSeconds === config.ranks.C.actionSeconds - 2, `Operações Rápidas deve cortar -2s (esperado 5s, veio ${capTask.totalSeconds}s)`);

// 5. Firewall Determinístico (ZERO RNG) + Lockdown 14s/18s + Redução de 35% de dano no Nív. 2!
res = dispatchAction({ state, actorTeamId: 'team_2', action: { type: ACTION_TYPES.BUY_UPGRADE, payload: { upgradeId: 'firewall_1' } }, config, world });
assert(res.ok, 'team_2 instala Firewall 1');
state = res.state;
assert(getTeamLockdownDuration({ team: getTeam({ state, teamId: 'team_2' }), config }) === 14, 'Firewall 1 => Lockdown 14s');

res = dispatchAction({ state, actorTeamId: 'team_2', action: { type: ACTION_TYPES.BUY_UPGRADE, payload: { upgradeId: 'firewall_2' } }, config, world });
assert(res.ok, 'team_2 instala Firewall 2');
state = res.state;
assert(getTeamLockdownDuration({ team: getTeam({ state, teamId: 'team_2' }), config }) === 18, 'Firewall 2 => Lockdown 18s');

// 6. Purge Seletivo: NÃO bloqueia Rank S, mas bloqueia Rank A!
res = dispatchAction({ state, actorTeamId: 'team_2', action: { type: ACTION_TYPES.BUY_CONSUMABLE, payload: { itemId: 'auto_purge' } }, config, world });
assert(res.ok, 'team_2 compra Purge Seletivo');
state = res.state;

const offerS = createHackerOffer({ config, world, offerId: 701, forcedRank: 'S' });
const offerA = createHackerOffer({ config, world, offerId: 702, forcedRank: 'A' });
state = { ...state, hackerOffers: [offerS, offerA] };

res = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.HIRE_HACKER_OFFER, payload: { offerId: offerS.id, targetTeamId: 'team_2' } },
  config,
  world,
});
assert(res.ok, 'Hacker S sempre entra (zero RNG auto-block!)');
state = res.state;
assert(state.teams.team_2.activeModal?.canAutoPurge === false, 'Modal de Rank S deve sinalizar canAutoPurge=false');

res = dispatchAction({ state, actorTeamId: 'team_2', action: { type: ACTION_TYPES.USE_AUTO_PURGE }, config, world });
assert(!res.ok && res.error.code === 'CANNOT_PURGE_RANK_S', 'Purge Seletivo NÃO pode bloquear Rank S!');

const creditsBeforeHack = state.teams.team_2.credits;
const activeHackId = state.activeHacks[0].id;
state = resolveHackOutcome({ state, hackId: activeHackId, hackSucceeded: true, config });
assert(state.teams.team_2.lockdownUntil === state.elapsed + 18, 'Firewall 2 deve aplicar Lockdown de 18s');
const expectedMaxSteal = Math.round(offerS.op.amount * 0.65);
assert(creditsBeforeHack - state.teams.team_2.credits === expectedMaxSteal, `Firewall 2 deve cortar roubo em 35% (esperado ${expectedMaxSteal}, perdeu ${creditsBeforeHack - state.teams.team_2.credits})`);

state = advanceTicks({ state, ticks: 19, config, world });
state = { ...state, hackerOffers: [offerA] };
res = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.HIRE_HACKER_OFFER, payload: { offerId: offerA.id, targetTeamId: 'team_2' } },
  config,
  world,
});
assert(res.ok, 'Hacker A entra após Lockdown');
state = res.state;
assert(state.teams.team_2.activeModal?.canAutoPurge === true, 'Modal de Rank A permite Purge Seletivo');

res = dispatchAction({ state, actorTeamId: 'team_2', action: { type: ACTION_TYPES.USE_AUTO_PURGE }, config, world });
assert(res.ok, 'Purge Seletivo deve neutralizar Hacker Rank A!');

console.log('ARSENAL PVP OK! Carga de Brecha, Fortificação/Assalto, Operações Rápidas, Firewall Determinístico (zero RNG) e Purge Seletivo validados!');
