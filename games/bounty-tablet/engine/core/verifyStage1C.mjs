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

// ---------------------------------------------------------------------------
// 1. Validar Modelo de 2 Eixos (Trava x Margem de Tempo)
// ---------------------------------------------------------------------------
const pDominant = getTwoAxisSiegePreview({ attackerPower: 8, defenderPower: 1, hasTacticalTraining: false, config });
assert(pDominant.lockKey === 'LIGHT' && pDominant.timeDelta === 4, `S(8) vs C(1) deve ser Trava Leve +4s (got ${pDominant.lockKey} ${pDominant.timeDelta})`);

const pHeavyTie = getTwoAxisSiegePreview({ attackerPower: 8, defenderPower: 8, hasTacticalTraining: false, config });
assert(pHeavyTie.lockKey === 'HEAVY' && pHeavyTie.timeDelta === 0, `2xA(8) vs S(8) deve ser Trava Pesada +0s (got ${pHeavyTie.lockKey} ${pHeavyTie.timeDelta})`);

const pUnderdog = getTwoAxisSiegePreview({ attackerPower: 2, defenderPower: 4, hasTacticalTraining: false, config });
assert(pUnderdog.lockKey === 'MEDIUM' && pUnderdog.timeDelta === -1, `B(2) vs A(4) deve ser Trava Média -1s (got ${pUnderdog.lockKey} ${pUnderdog.timeDelta})`);

const pHackerS = getTwoAxisHackerPreview({ hackerRank: 'S', firewallLevel: 2, config });
assert(pHackerS.lockKey === 'ARMORED' && pHackerS.timeDelta === 4 && pHackerS.wrongPenalty === 1, 'Hacker S vs Firewall 2 deve ser Blindada +4s e erro -1s');

// ---------------------------------------------------------------------------
// 2. Validar todos os 9 minigames no avaliador puro
// ---------------------------------------------------------------------------
const heavyLock = resolveLockTierByPower({ defenderPower: 6, config });
for (const mode of MINIGAME_MODES) {
  let modal = buildTwoAxisPuzzle({ lockSpec: heavyLock, timeDelta: 0, wrongPenalty: 1, forcedMode: mode });
  assert(modal.mode === mode, `Deve gerar modo ${mode}`);
  let solved = false;

  for (let step = 0; step < 30 && !solved; step += 1) {
    let answer;
    if (mode === 'SEQUENCE') answer = modal.nextExpected;
    else if (mode === 'CHAIN') answer = modal.sequence[modal.currentIndex];
    else if (mode === 'HEX') answer = modal.options.find((o) => o.isIntruder).id;
    else if (mode === 'CODEMATCH') answer = modal.targetCode;
    else if (mode === 'POPUPS') answer = modal.popups[0].id;
    else if (mode === 'SLIDER_SYNC') answer = Math.round(modal.zoneStart + modal.zoneWidth / 2);
    else if (mode === 'WIRE_CUT') answer = modal.wires.find((w) => w.shouldCut && !w.cut).id;
    else if (mode === 'CIPHER_MATH') {
      // Acha subconjunto cuja soma == targetSum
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
      assert(sol, 'CIPHER_MATH deve sempre ter solução válida');
      answer = sol.find((id) => !modal.selectedIds.includes(id));
    } else if (mode === 'PATTERN_GRID') {
      answer = modal.pattern.find((c) => !modal.matchedCells.includes(c));
    }

    const res = evaluateModalAnswer({ modal, value: answer });
    modal = res.modal;
    if (res.outcome === 'SOLVED') solved = true;
  }
  assert(solved, `Modo ${mode} deveria ser resolúvel via evaluateModalAnswer`);
}

// ---------------------------------------------------------------------------
// 3. Cerco Humano -> Humano com Modal 2 Eixos + Resolução via MODAL_ANSWER
// ---------------------------------------------------------------------------
const participants = [
  { teamId: 'team_1', userId: 'uuid-arthur', isBot: false, codename: 'Kimura', color: '#62c370', initialCredits: 1200 },
  { teamId: 'team_2', userId: 'uuid-rival',  isBot: false, codename: 'Sora',   color: '#eab042', initialCredits: 1200 },
  { teamId: 'team_3', userId: null, isBot: true, botProfileId: 'rival_viper', codename: 'Viper', color: '#de5246', initialCredits: 800 },
];

let state = createServerState({
  matchId: 'room_1c_test',
  mode: MATCH_MODE.MULTIPLAYER,
  participants,
  config,
  world,
});

// Coloca team_2 controlando o primeiro setor
const secId = Object.keys(state.sectors)[0];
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

const t1Unit = state.teams.team_1.roster[0].id;
let res = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.START_SECTOR_SIEGE, payload: { sectorId: secId, hunterIds: [t1Unit], forcedMode: 'SEQUENCE' } },
  config,
  world,
});
assert(res.ok, `Cerco humano deveria abrir modal: ${res.error?.message}`);
state = res.state;
const siegeModal = getTeam({ state, teamId: 'team_1' }).activeModal;
assert(siegeModal && siegeModal.kind === 'TERRITORY_ATTACK', 'Humano atacante deve receber modal TERRITORY_ATTACK');
assert(!getTeam({ state, teamId: 'team_2' }).activeModal, 'Defensor NÃO deve abrir modal na defesa territorial');
assert(state.activeSieges[0].remaining === siegeModal.remainingSeconds, 'Timer do cerco sincronizado com modal');

// Resolve SEQUENCE via MODAL_ANSWER
while (getTeam({ state, teamId: 'team_1' }).activeModal) {
  const m = getTeam({ state, teamId: 'team_1' }).activeModal;
  res = dispatchAction({
    state,
    actorTeamId: 'team_1',
    action: { type: ACTION_TYPES.MODAL_ANSWER, payload: { modalId: m.id, value: m.nextExpected } },
    config,
    world,
  });
  assert(res.ok, 'MODAL_ANSWER deve aceitar jogada válida');
  state = res.state;
}
assert(state.sectors[secId].ownerTeamId === 'team_1', 'team_1 deve conquistar o setor ao vencer o minigame');
assert(state.activeSieges.length === 0, 'Cerco removido após resolução');

// ---------------------------------------------------------------------------
// 4. Hacker PvP (Humano -> Humano) + Auto-Purge + Lockdown de 10s Anti-Stunlock!
// ---------------------------------------------------------------------------
const hack1 = createHackerOffer({ config, world, offerId: 901, forcedRank: 'B' });
const hack2 = createHackerOffer({ config, world, offerId: 902, forcedRank: 'C' });
const empOffer = createHackerOffer({ config, world, offerId: 903, forcedRank: 'S', isEmergencyEmp: true });
state = { ...state, hackerOffers: [hack1, hack2, empOffer] };

// team_2 compra Auto-Purge
res = dispatchAction({
  state,
  actorTeamId: 'team_2',
  action: { type: ACTION_TYPES.BUY_CONSUMABLE, payload: { itemId: 'auto_purge' } },
  config,
  world,
});
assert(res.ok, 'team_2 compra Auto-Purge');
state = res.state;

// team_1 dispara Hacker em team_2
res = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.HIRE_HACKER_OFFER, payload: { offerId: hack1.id, targetTeamId: 'team_2', skipAutoBlockForTest: true } },
  config,
  world,
});
assert(res.ok, `Hacker PvP deveria iniciar: ${res.error?.message}`);
state = res.state;
assert(state.activeHacks.length === 1, 'Hack ativo registrado em activeHacks');
assert(getTeam({ state, teamId: 'team_2' }).activeModal?.kind === 'HACKER_DEFENSE', 'Alvo humano recebe modal HACKER_DEFENSE');

// team_2 usa Auto-Purge -> bloqueia e ativa Lockdown de 10s!
res = dispatchAction({
  state,
  actorTeamId: 'team_2',
  action: { type: ACTION_TYPES.USE_AUTO_PURGE },
  config,
  world,
});
assert(res.ok, 'Auto-Purge deve neutralizar ataque');
state = res.state;
assert(isTeamInLockdown({ state, team: getTeam({ state, teamId: 'team_2' }) }), 'Alvo entra em Lockdown pós-hack de 10s');

// Tentativa imediata de 2º Hacker comum deve ser BLOQUEADA pelo Lockdown!
res = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.HIRE_HACKER_OFFER, payload: { offerId: hack2.id, targetTeamId: 'team_2', skipAutoBlockForTest: true } },
  config,
  world,
});
assert(!res.ok && res.error.code === 'TARGET_IN_LOCKDOWN', 'Segundo Hacker comum deve ser bloqueado pelo Lockdown anti-stunlock');

// Mas se team_2 estiver EXTRAINDO, EMP de emergência DEVE furar o Lockdown!
state = {
  ...state,
  teams: { ...state.teams, team_2: { ...state.teams.team_2, status: TEAM_STATUS.EXTRACTING, extractingRemaining: 25 } },
};
res = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.HIRE_HACKER_OFFER, payload: { offerId: empOffer.id, targetTeamId: 'team_2', skipAutoBlockForTest: true } },
  config,
  world,
});
assert(res.ok, 'EMP de emergência deve furar Lockdown durante Extração');
state = res.state;

// ---------------------------------------------------------------------------
// 5. Hacker Humano -> Bot (janela real de 5-7s, SEM acerto instantâneo!)
// ---------------------------------------------------------------------------
const hackBot = createHackerOffer({ config, world, offerId: 904, forcedRank: 'C' });
state = { ...state, hackerOffers: [hackBot] };
res = dispatchAction({
  state,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.HIRE_HACKER_OFFER, payload: { offerId: hackBot.id, targetTeamId: 'team_3', skipAutoBlockForTest: true } },
  config,
  world,
});
assert(res.ok, 'Hacker contra Bot deveria entrar em activeHacks');
state = res.state;
const botHack = state.activeHacks.find((h) => h.targetTeamId === 'team_3');
assert(botHack && botHack.remaining >= 5 && botHack.remaining <= 7, `Hack contra bot deve ter janela real 5-7s (got ${botHack?.remaining})`);

// Avança 8 ticks: o hack contra o bot é resolvido e coloca o bot em Lockdown de 10s!
state = advanceTicks({ state, ticks: 8, config, world });
assert(!state.activeHacks.some((h) => h.id === botHack.id), 'Hack contra bot deve resolver ao zerar o timer');
assert(isTeamInLockdown({ state, team: getTeam({ state, teamId: 'team_3' }) }), 'Bot também entra em Lockdown de 10s após hack');

console.log('ETAPA 1C OK! 2 Eixos, todos os 9 minigames, cercos PvP, Hackers simétricos (PvP/PvBot) e Lockdown de 10s validados!');
