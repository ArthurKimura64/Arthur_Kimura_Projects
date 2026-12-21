// Teste automatizado offline de Blindagem de Produção (rode com: node lib/bounty/verifyHardening.mjs)
import {
  sanitizeClientAction,
  checkRateLimit,
  clearRateLimitsForTest,
} from './security.js';
import {
  seedMatchCache,
  getServerCacheStats,
  clearServerCachesForTest,
} from './matchServer.js';
import { ACTION_TYPES } from '../../games/bounty-tablet/engine/core/constants.js';

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA NO TESTE BLINDAGEM: ${msg}`);
}

// 1. Anti-cheat: remove `forcedMode` e chaves extras em START_SECTOR_SIEGE
const siegeSan = sanitizeClientAction({
  type: ACTION_TYPES.START_SECTOR_SIEGE,
  payload: {
    sectorId: 'porto_sul',
    hunterIds: ['h1', 'h2', '', 123],
    forcedMode: 'SEQUENCE',
    __proto__: { polluted: true },
    extraCheatFlag: true,
  },
});
assert(siegeSan.ok, 'START_SECTOR_SIEGE válido deve passar');
assert(siegeSan.action.payload.sectorId === 'porto_sul', 'sectorId preservado');
assert(JSON.stringify(siegeSan.action.payload.hunterIds) === '["h1","h2"]', 'Apenas hunterIds strings válidos');
assert(!('forcedMode' in siegeSan.action.payload), 'forcedMode NUNCA pode passar pela API!');
assert(!('extraCheatFlag' in siegeSan.action.payload), 'Chaves arbitrárias devem ser removidas');

// 2. Anti-cheat: remove `forcedMode` e `skipAutoBlockForTest` em HIRE_HACKER_OFFER
const hackSan = sanitizeClientAction({
  type: ACTION_TYPES.HIRE_HACKER_OFFER,
  payload: {
    offerId: 'hk_1',
    targetTeamId: 'team_2',
    forcedMode: 'HEX',
    skipAutoBlockForTest: true,
  },
});
assert(hackSan.ok, 'HIRE_HACKER_OFFER válido deve passar');
assert(Object.keys(hackSan.action.payload).sort().join(',') === 'offerId,targetTeamId', 'Apenas offerId e targetTeamId permitidos');

// 3. Anti-cheat: limita tamanho de `values` em MODAL_ANSWER (<= 32) e rejeita ação inexistente
const modalSan = sanitizeClientAction({
  type: ACTION_TYPES.MODAL_ANSWER,
  payload: {
    modalId: 'm_1',
    values: Array.from({ length: 60 }, (_, i) => i + 1),
  },
});
assert(modalSan.ok && modalSan.action.payload.values.length === 32, 'MODAL_ANSWER deve limitar lote a 32 itens');

const invalidType = sanitizeClientAction({ type: 'GIVE_FREE_CREDITS', payload: { amount: 99999 } });
assert(!invalidType.ok && invalidType.error.code === 'INVALID_ACTION_TYPE', 'Ação desconhecida deve ser rejeitada');

// 4. Rate Limiter por usuário (sliding window)
clearRateLimitsForTest();
const t0 = 1_700_000_000_000;
for (let i = 0; i < 4; i += 1) {
  const r = checkRateLimit({ userId: 'u_test', bucket: 'ROOMS_CREATE', nowMs: t0 + i * 100 });
  assert(r.ok, `Requisição ${i + 1}/4 deve ser permitida`);
}
const blocked = checkRateLimit({ userId: 'u_test', bucket: 'ROOMS_CREATE', nowMs: t0 + 500 });
assert(!blocked.ok && blocked.error.code === 'RATE_LIMITED', '5ª criação em 60s deve ser bloqueada');

// Outro usuário não é afetado
const otherUser = checkRateLimit({ userId: 'u_other', bucket: 'ROOMS_CREATE', nowMs: t0 + 500 });
assert(otherUser.ok, 'Rate limit é isolado por userId');

// Após janela de 60s, libera novamente
const afterWindow = checkRateLimit({ userId: 'u_test', bucket: 'ROOMS_CREATE', nowMs: t0 + 61_000 });
assert(afterWindow.ok, 'Deve liberar após expirar a janela');
clearRateLimitsForTest();

// 5. Cache limitado no servidor (nunca passa de maxCachedRooms = 200)
clearServerCachesForTest();
for (let i = 0; i < 235; i += 1) {
  seedMatchCache({
    roomId: `room_${i}`,
    serverState: { version: 1 },
    version: 1,
    nowMs: t0 + i,
  });
}
const stats = getServerCacheStats();
assert(stats.matchStates <= stats.maxCachedRooms, `Cache excedeu limite: ${stats.matchStates}/${stats.maxCachedRooms}`);
clearServerCachesForTest();

console.log('BLINDAGEM OK! Anti-cheat whitelist, rate limiting por usuário e cache limitado validados!');
