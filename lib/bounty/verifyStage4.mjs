// Teste automatizado offline da Etapa 4 (rode com: node lib/bounty/verifyStage4.mjs)
import {
  generateRoomCode,
  sanitizeRoomForClient,
  buildMatchParticipants,
  createAuthoritativeInitialState,
  syncAndMutateMatch,
} from './matchServer.js';
import { ACTION_TYPES } from '../../games/bounty-tablet/engine/core/constants.js';

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA NO TESTE ETAPA 4: ${msg}`);
}

// 1. Código de sala de 6 caracteres válidos
const code = generateRoomCode(6);
assert(code.length === 6 && /^[A-Z2-9]{6}$/.test(code), `Código inválido: ${code}`);

// 2. Sanitização de sala (nunca vaza channel_key de outros jogadores!)
const room = {
  id: 'room-42',
  code,
  host_user_id: 'uuid-host',
  status: 'RUNNING',
  max_players: 4,
  fill_bots: true,
  tick_interval_ms: 1000,
};
const humanPlayers = [
  { id: 'p1', room_id: 'room-42', team_id: 'team_1', user_id: 'uuid-host', codename: 'Kimura', color: '#62c370', is_bot: false, is_ready: true, channel_key: 'SECRET_KEY_1' },
  { id: 'p2', room_id: 'room-42', team_id: 'team_2', user_id: 'uuid-p2',   codename: 'Sora',   color: '#eab042', is_bot: false, is_ready: true, channel_key: 'SECRET_KEY_2' },
];

const safeForP1 = sanitizeRoomForClient({ room, players: humanPlayers, viewerUserId: 'uuid-host' });
assert(safeForP1.myPlayer.channelKey === 'SECRET_KEY_1', 'Dono recebe seu próprio channelKey');
assert(!JSON.stringify(safeForP1.players).includes('SECRET_KEY_2'), 'channel_key de terceiros NUNCA pode vazar');

// 3. Montagem de sala mista (2 humanos + 2 bots) + estado inicial autoritativo
const { participants, botRowsToInsert } = buildMatchParticipants({
  humanPlayers,
  maxPlayers: 4,
  fillBots: true,
});
assert(participants.length === 4 && botRowsToInsert.length === 2, 'Sala mista 2H + 2B');

const allPlayers = [
  ...humanPlayers,
  ...botRowsToInsert.map((b, i) => ({ ...b, id: `bot_${i}`, room_id: room.id, channel_key: null })),
];

let dbRow = {
  room_id: room.id,
  server_state: createAuthoritativeInitialState({ roomId: room.id, participants }),
  version: 1,
  last_tick_at: new Date(1_700_000_000_000).toISOString(),
  updated_at: new Date(1_700_000_000_000).toISOString(),
};

// Mock do cliente Supabase Admin com simulação de conflito otimista na 1ª tentativa!
let injectConflictOnce = true;
let selectCount = 0;
const mockAdmin = {
  from(table) {
    assert(table === 'bt_matches' || table === 'bt_rooms', `Tabela inesperada: ${table}`);
    if (table === 'bt_rooms') {
      return { update: () => ({ eq: async () => ({ error: null }) }) };
    }
    return {
      select() {
        return {
          eq() {
            return {
              async maybeSingle() {
                selectCount += 1;
                return { data: structuredClone(dbRow), error: null };
              },
            };
          },
        };
      },
      update(patch) {
        return {
          eq(_c1, _v1) {
            return {
              eq(_c2, expectedVersion) {
                return {
                  select() {
                    return {
                      async maybeSingle() {
                        if (injectConflictOnce) {
                          injectConflictOnce = false;
                          return { data: null, error: null }; // força retry otimista!
                        }
                        if (dbRow.version !== expectedVersion) {
                          return { data: null, error: null };
                        }
                        dbRow = { ...dbRow, ...patch };
                        return { data: { version: dbRow.version }, error: null };
                      },
                    };
                  },
                };
              },
            };
          },
        };
      },
    };
  },
};

// 4. Testa catchUpTicks (3 segundos decorridos) + ação autoritativa + retry de conflito + broadcast filtrado por Fog of War
const broadcasts = [];
const mockBroadcast = async ({ roomId, humanPlayers: humans, projectForTeam }) => {
  broadcasts.push(
    humans.map((h) => ({
      roomId,
      teamId: h.team_id,
      channelKey: h.channel_key,
      view: projectForTeam(h.team_id),
    }))
  );
  return { ok: true };
};

const sectorId = Object.keys(dbRow.server_state.sectors)[0];
const hunterId = dbRow.server_state.teams.team_1.roster[0].id;

const res = await syncAndMutateMatch({
  admin: mockAdmin,
  room,
  players: allPlayers,
  actorTeamId: 'team_1',
  action: { type: ACTION_TYPES.CAPTURE_NEUTRAL, payload: { sectorId, hunterId } },
  nowMs: 1_700_000_003_000, // +3s decorridos
  broadcastFn: mockBroadcast,
});

assert(res.ok, `syncAndMutateMatch deveria passar após retry otimista: ${res.error?.message}`);
assert(res.ticked === true, 'Deve avançar 3 ticks pendentes (lazy-tick)');
assert(typeof res.nextTickInMs === 'number' && res.nextTickInMs >= 80 && res.nextTickInMs <= 1050, `nextTickInMs válido esperado, veio ${res.nextTickInMs}`);
assert(res.state.elapsed === 3, `Elapsed esperado 3, veio ${res.state.elapsed}`);
assert(dbRow.version === res.state.version, 'Versão gravada no DB deve bater com o estado retornado');
assert(broadcasts.length === 1 && broadcasts[0].length === 2, 'Broadcast deve enviar 1 visão individual para cada humano');

const bTeam1 = broadcasts[0].find((b) => b.teamId === 'team_1');
const bTeam2 = broadcasts[0].find((b) => b.teamId === 'team_2');
assert(bTeam1.channelKey === 'SECRET_KEY_1' && bTeam2.channelKey === 'SECRET_KEY_2', 'Cada jogador recebe em seu próprio canal secreto');
assert(bTeam1.view.me.teamId === 'team_1' && bTeam2.view.me.teamId === 'team_2', 'Cada visão projeta o próprio viewer como me');
assert(bTeam1.view.knownTreasureSectorId === null && bTeam2.view.knownTreasureSectorId === null, 'Fog of War preservado no broadcast');

// 5. Segundo pulso de tick no mesmo segundo (0ms decorridos) não deve re-gravar nem gastar cota de broadcast!
const resNoOp = await syncAndMutateMatch({
  admin: mockAdmin,
  room,
  players: allPlayers,
  actorTeamId: 'team_2',
  action: null,
  nowMs: 1_700_000_003_200, // apenas +200ms (< 1000ms)
  broadcastFn: mockBroadcast,
});
const selectsBeforeNoOp = selectCount;
assert(resNoOp.ok && resNoOp.ticked === false, 'Pulso duplicado no mesmo segundo deve ser no-op econômico');
assert(selectCount === selectsBeforeNoOp, 'Cache write-through deve resolver no-op com 0 SELECTs');
assert(broadcasts.length === 1, 'Não deve disparar broadcast redundante quando nada mudou');

console.log('ETAPA 4 OK! Sanitização, sala mista, retry de conflito otimista, catchUpTicks e broadcast individual Fog of War validados!');
