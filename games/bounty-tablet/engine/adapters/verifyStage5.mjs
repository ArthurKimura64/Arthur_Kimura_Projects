// Teste automatizado offline da Etapa 5 (rode com: node games/bounty-tablet/engine/adapters/verifyStage5.mjs)
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatRoomCodeInput,
  getSectorCountForTeams,
  buildLobbySlots,
  getStartMatchValidation,
} from './lobbyHelpers.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const world = JSON.parse(readFileSync(resolve(__dir, '../../data/worldData.json'), 'utf8'));

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA NO TESTE ETAPA 5: ${msg}`);
}

// 1. Sanitização de código de sala
assert(formatRoomCodeInput('ab-12 c999') === 'AB12C9', 'Deve limpar símbolos e limitar a 6 caracteres maiúsculos');

// 2. Escala do mapa por quantidade total de equipes
assert(getSectorCountForTeams(2) === 12, '2 equipes -> 12 setores');
assert(getSectorCountForTeams(3) === 16, '3 equipes -> 16 setores');
assert(getSectorCountForTeams(4) === 20, '4 equipes -> 20 setores');

// 3. Sala mista (2 humanos + fillBots=true em sala de 4 -> 2 HUMAN + 2 BOT_PREVIEW)
const roomMixed = { id: 'r1', code: 'A1B2C3', hostUserId: 'u1', maxPlayers: 4, fillBots: true };
const twoHumansOnePending = [
  { teamId: 'team_1', userId: 'u1', codename: 'Kimura', color: '#62c370', isBot: false, isHost: true, isReady: true },
  { teamId: 'team_2', userId: 'u2', codename: 'Sora',   color: '#eab042', isBot: false, isHost: false, isReady: false },
];

const slotsMixed = buildLobbySlots({ room: roomMixed, players: twoHumansOnePending, botProfiles: world.rivals });
assert(slotsMixed.length === 4, 'Deve gerar 4 vagas');
assert(slotsMixed.filter((s) => s.kind === 'HUMAN').length === 2, '2 humanos');
assert(slotsMixed.filter((s) => s.kind === 'BOT_PREVIEW').length === 2, '2 bots de preview');

// Host bloqueado enquanto convidado não marcou PRONTO
const vUnready = getStartMatchValidation({ room: roomMixed, players: twoHumansOnePending, viewerUserId: 'u1' });
assert(!vUnready.canStart && vUnready.reason.includes('Sora'), 'Host não pode iniciar com convidado pendente');

// Convidado não pode iniciar mesmo quando todos estão prontos
const twoHumansReady = twoHumansOnePending.map((p) => ({ ...p, isReady: true }));
const vGuest = getStartMatchValidation({ room: roomMixed, players: twoHumansReady, viewerUserId: 'u2' });
assert(!vGuest.canStart, 'Convidado não pode iniciar partida');

// Host liberado quando todos prontos
const vHostOk = getStartMatchValidation({ room: roomMixed, players: twoHumansReady, viewerUserId: 'u1' });
assert(vHostOk.canStart && vHostOk.totalTeams === 4, 'Host deve poder iniciar sala mista 2H+2B');

// 4. Sala PvP puro (fillBots=false) com apenas 1 humano -> bloqueada (< 2 equipes)
const roomPvPOnly = { id: 'r2', code: 'Z9Y8X7', hostUserId: 'u1', maxPlayers: 4, fillBots: false };
const oneHuman = [twoHumansReady[0]];
const vNeedTwo = getStartMatchValidation({ room: roomPvPOnly, players: oneHuman, viewerUserId: 'u1' });
assert(!vNeedTwo.canStart, 'PvP puro com 1 humano deve ser bloqueado');

const slotsOpen = buildLobbySlots({ room: roomPvPOnly, players: oneHuman, botProfiles: world.rivals });
assert(slotsOpen.filter((s) => s.kind === 'OPEN').length === 3, 'Deve exibir 3 vagas abertas quando fillBots=false');

console.log('ETAPA 5 OK! Lobby slots, código de sala e regras de início (PvP puro + sala mista) validados!');
