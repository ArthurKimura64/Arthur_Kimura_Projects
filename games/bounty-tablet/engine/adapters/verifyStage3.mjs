// Teste automatizado offline da Etapa 3 (rode com: node games/bounty-tablet/engine/adapters/verifyStage3.mjs)
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  electTickLeader,
  shouldAcceptViewUpdate,
  computeCalibratedTickDelay,
  createOnlineAdapter,
} from './onlineAdapter.js';
import {
  getPrivateViewTopic,
  getRoomPresenceTopic,
} from '../../../../lib/supabase/realtimeBroadcast.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(resolve(__dir, '../../data/gameConfig.json'), 'utf8'));

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA NO TESTE ETAPA 3: ${msg}`);
}

// 1. Eleição determinística de tick leader via Presence
const leader1 = electTickLeader({
  team_3: [{ teamId: 'team_3' }],
  team_1: [{ teamId: 'team_1' }],
  team_2: [{ teamId: 'team_2' }],
});
assert(leader1 === 'team_1', `Leader esperado team_1, veio ${leader1}`);
assert(electTickLeader({ team_3: [{ teamId: 'team_3' }], team_2: [{ teamId: 'team_2' }] }) === 'team_2', 'Failover de leader');
assert(electTickLeader({}) === null, 'Sala vazia retorna null');

// 2. Monotonicidade de versão
assert(shouldAcceptViewUpdate(null, { matchId: 'm1', version: 5 }) === true, 'Aceita primeira view');
assert(shouldAcceptViewUpdate({ matchId: 'm1', version: 5 }, { matchId: 'm1', version: 4 }) === false, 'Rejeita versão atrasada');
assert(shouldAcceptViewUpdate({ matchId: 'm1', version: 5 }, { matchId: 'm1', version: 6 }) === true, 'Aceita versão nova');

// 2B. Calibração de delay de tick compensando RTT (sem pular segundos!)
const d250 = computeCalibratedTickDelay({ nextTickInMs: 1000, rttMs: 250, tickIntervalMs: 1000 });
assert(d250 >= 750 && d250 <= 820, `Delay calibrado esperado ~788ms para RTT 250ms, veio ${d250}`);
const dEarly = computeCalibratedTickDelay({ nextTickInMs: 150, rttMs: 250, tickIntervalMs: 1000 });
assert(dEarly === 120, 'Delay mínimo seguro deve ser 120ms');

// 3. Tópicos Realtime isolados
const topicA = getPrivateViewTopic({ roomId: 'room-1', channelKey: 'secretA' });
const topicB = getPrivateViewTopic({ roomId: 'room-1', channelKey: 'secretB' });
assert(topicA !== topicB && topicA.includes('secretA'), 'Canais privados isolados');
assert(getRoomPresenceTopic({ roomId: 'room-1' }) === 'bt:presence:room-1', 'Tópico de presence');

// 4. Mock realista do Supabase Realtime (reproduz erro se .on() for chamado após .subscribe())
const channels = {};
const mockSupabase = {
  getChannels() {
    return Object.values(channels);
  },
  channel(name) {
    if (channels[name]) return channels[name];
    const handlers = {};
    let subscribed = false;
    const ch = {
      name,
      topic: `realtime:${name}`,
      _presence: { team_1: [{ teamId: 'team_1' }], team_2: [{ teamId: 'team_2' }] },
      on(type, filter, cb) {
        if (subscribed) {
          throw new Error(`cannot add \`${type}\` callbacks for realtime:${name} after \`subscribe()\`.`);
        }
        handlers[`${type}:${filter.event}`] = cb;
        return ch;
      },
      subscribe(cb) {
        subscribed = true;
        cb?.('SUBSCRIBED');
        return ch;
      },
      async track() {
        handlers['presence:sync']?.();
      },
      presenceState() {
        return ch._presence;
      },
      _trigger(key, payload) {
        handlers[key]?.(payload);
      },
    };
    channels[name] = ch;
    return ch;
  },
  async removeChannel(ch) {
    delete channels[ch.name];
  },
};

let rejectNextAction = false;
const fetchCalls = [];
const mockFetch = async (url, opts) => {
  const parsedBody = opts.body ? JSON.parse(opts.body) : null;
  fetchCalls.push({ url, method: opts.method, auth: opts.headers.Authorization, body: parsedBody });

  if (url.includes('/state')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        view: {
          matchId: 'm1',
          version: 2,
          status: 'RUNNING',
          me: {
            teamId: 'team_1',
            codename: 'Kimura',
            color: '#62c370',
            status: 'ACTIVE',
            credits: 500,
            baseIncome: 2,
            minerIncome: 0,
            totalIncome: 2,
            idleCount: 1,
            injuredCount: 0,
            upgrades: [],
            firewallLevel: 0,
            inventory: { medkit: 0, sector_shield: 0, breach_charge: 0, auto_purge: 0 },
            roster: [{ id: 'h1', name: 'Kael', rank: 'C', status: 'IDLE', sectorId: null }],
            activeModal: {
              id: 'modal_seq_1',
              kind: 'TERRITORY_ATTACK',
              mode: 'SEQUENCE',
              nodes: [2, 1, 3],
              nextExpected: 1,
              remainingSeconds: 8,
              totalSeconds: 8,
              wrongPenalty: 1,
            },
          },
          sectors: {
            porto_sul: { id: 'porto_sul', name: 'Porto Sul', tier: 1, ownerTeamId: 'team_1', hasMiner: false, minerDisabledSeconds: 0, shieldSeconds: 0, shieldCooldownSeconds: 0, garrisonPower: 1, garrisonTopRank: 'C', garrisonCount: 1, publicCaptures: [], activeSieges: [] },
          },
          myTasks: [],
          requests: [],
          hunterOffers: [],
          hackerOffers: [],
          opponents: [],
          myHacks: [],
        },
      }),
    };
  }

  if (url.includes('/action')) {
    if (rejectNextAction) {
      rejectNextAction = false;
      return { ok: false, status: 400, json: async () => ({ ok: false, error: { code: 'REJECTED', message: 'Rejeitado pelo servidor.' } }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        view: {
          matchId: 'm1',
          version: 5,
          status: 'RUNNING',
          me: {
            teamId: 'team_1',
            codename: 'Kimura',
            color: '#62c370',
            status: 'ACTIVE',
            credits: 410,
            baseIncome: 2,
            minerIncome: 3,
            totalIncome: 5,
            idleCount: 1,
            injuredCount: 0,
            upgrades: [],
            firewallLevel: 0,
            inventory: { medkit: 0, sector_shield: 0, breach_charge: 0, auto_purge: 0 },
            roster: [{ id: 'h1', name: 'Kael', rank: 'C', status: 'IDLE', sectorId: null }],
            activeModal: null,
          },
          sectors: {
            porto_sul: { id: 'porto_sul', name: 'Porto Sul', tier: 1, ownerTeamId: 'team_1', hasMiner: true, minerDisabledSeconds: 0, shieldSeconds: 0, shieldCooldownSeconds: 0, garrisonPower: 1, garrisonTopRank: 'C', garrisonCount: 1, publicCaptures: [], activeSieges: [] },
          },
          myTasks: [],
          requests: [],
          hunterOffers: [],
          hackerOffers: [],
          opponents: [],
          myHacks: [],
        },
      }),
    };
  }
  return { ok: true, status: 200, json: async () => ({ ok: true }) };
};

const adapter = createOnlineAdapter({
  roomId: 'room-1',
  teamId: 'team_1',
  channelKey: 'secretA',
  userId: 'uuid-1',
  config,
  tickIntervalMs: 5000,
  supabaseClient: mockSupabase,
  getToken: async () => 'fake-jwt-token',
  fetchImpl: mockFetch,
});

// Simula React 19 Strict Mode chamando connect() DUAS VEZES em paralelo!
await Promise.all([adapter.connect(), adapter.connect()]);
assert(adapter.getSnapshot().view.version === 2, 'Deve carregar estado inicial via GET /state');
assert(adapter.getSnapshot().isTickLeader === true, 'team_1 deve ser eleito tick leader via Presence');
assert(fetchCalls.filter((c) => c.url.includes('/state')).length === 1, 'Não deve duplicar GET /state no boot');

// 5. Minigame otimista em 0ms + lote no servidor
const actionsBeforeModal = fetchCalls.filter((c) => c.url.endsWith('/action')).length;
await adapter.sendAction('MODAL_ANSWER', { modalId: 'modal_seq_1', value: 1 });
assert(adapter.getSnapshot().view.me.activeModal.nextExpected === 2, 'Clique 1 em 0ms');
await adapter.sendAction('MODAL_ANSWER', { modalId: 'modal_seq_1', value: 2 });
assert(adapter.getSnapshot().view.me.activeModal.nextExpected === 3, 'Clique 2 em 0ms');
assert(fetchCalls.filter((c) => c.url.endsWith('/action')).length === actionsBeforeModal, 'Cliques intermediários sem HTTP');

const finalRes = await adapter.sendAction('MODAL_ANSWER', { modalId: 'modal_seq_1', value: 3 });
assert(finalRes.ok, 'Envio em lote do minigame OK');

// 6. Ação normal otimista em 0ms (BUY_CONSUMABLE atualiza créditos e estoque ANTES do await!)
const buyPromise = adapter.sendAction('BUY_CONSUMABLE', { itemId: 'medkit' });
assert(adapter.getSnapshot().view.me.inventory.medkit === 1, 'Estoque de Kit Médico deve subir em 0ms antes da resposta HTTP!');
assert(adapter.getSnapshot().view.me.credits === 290, 'Créditos devem descontar em 0ms ($410 - $120 = $290)');
await buyPromise;

// 7. Rollback automático se o servidor rejeitar uma ação otimista!
rejectNextAction = true;
const badPromise = adapter.sendAction('BUY_CONSUMABLE', { itemId: 'medkit' });
assert(adapter.getSnapshot().view.me.inventory.medkit === 1, 'Otimista durante voo');
const badRes = await badPromise;
assert(!badRes.ok, 'Servidor rejeitou ação');
assert(adapter.getSnapshot().view.me.inventory.medkit === 0, 'Rollback automático deve desfazer previsão rejeitada!');

adapter.destroy();
assert(Object.keys(channels).length === 0, 'destroy() limpa todos os canais');

console.log('ETAPA 3 OK! Strict Mode, 0ms minigames, previsão otimista em 0ms e rollback automático validados!');
