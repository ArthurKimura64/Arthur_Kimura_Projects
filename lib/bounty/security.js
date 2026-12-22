import { ACTION_TYPES } from '../../games/bounty-tablet/engine/core/constants.js';

const MAX_STR_LEN = 80;
const MAX_HUNTER_IDS = 12;
const MAX_MODAL_VALUES = 32;
const MAX_ACTION_BATCH = 8;
const MAX_RATE_BUCKETS = 2000;

const VALID_ACTION_SET = new Set(Object.values(ACTION_TYPES));

function cleanId(val, maxLen = MAX_STR_LEN) {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}

function cleanModalValue(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed || trimmed.length > MAX_STR_LEN) return null;
    return trimmed;
  }
  // Suporta payload determinístico do SLIDER_SYNC: { pos, elapsedMs }
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    const elapsedMs = Number(val.elapsedMs);
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs > 300_000) return null;
    const out = { elapsedMs: Math.round(elapsedMs) };
    if (typeof val.pos === 'number' && Number.isFinite(val.pos)) {
      out.pos = Math.round(val.pos);
    }
    return out;
  }
  return null;
}

// Whitelist estrita de payload por ACTION_TYPES:
// Impede que clientes injetem flags internas de teste (`forcedMode`, `skipAutoBlockForTest`)
// ou objetos arbitrários em POST /api/bounty/action.
export function sanitizeClientAction({ type, payload }) {
  if (typeof type !== 'string' || !VALID_ACTION_SET.has(type)) {
    return {
      ok: false,
      error: { code: 'INVALID_ACTION_TYPE', message: 'Tipo de ação desconhecido ou não permitido.' },
    };
  }

  const raw = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const clean = {};

  switch (type) {
    case ACTION_TYPES.HIRE_HUNTER_OFFER: {
      const offerId = cleanId(raw.offerId);
      if (offerId) clean.offerId = offerId;
      break;
    }

    case ACTION_TYPES.PROMOTE_HUNTER:
    case ACTION_TYPES.DISMISS_HUNTER:
    case ACTION_TYPES.HEAL_HUNTER:
    case ACTION_TYPES.RECALL_HUNTER: {
      const hunterId = cleanId(raw.hunterId);
      if (hunterId) clean.hunterId = hunterId;
      break;
    }

    case ACTION_TYPES.BUY_CONSUMABLE: {
      const itemId = cleanId(raw.itemId);
      if (itemId) clean.itemId = itemId;
      break;
    }

    case ACTION_TYPES.BUY_UPGRADE: {
      const upgradeId = cleanId(raw.upgradeId);
      if (upgradeId) clean.upgradeId = upgradeId;
      break;
    }

    case ACTION_TYPES.CAPTURE_NEUTRAL:
    case ACTION_TYPES.REINFORCE_SECTOR: {
      const sectorId = cleanId(raw.sectorId);
      const hunterId = cleanId(raw.hunterId);
      if (sectorId) clean.sectorId = sectorId;
      if (hunterId) clean.hunterId = hunterId;
      break;
    }

    case ACTION_TYPES.START_SECTOR_SIEGE: {
      const sectorId = cleanId(raw.sectorId);
      if (sectorId) clean.sectorId = sectorId;
      if (Array.isArray(raw.hunterIds)) {
        clean.hunterIds = raw.hunterIds
          .slice(0, MAX_HUNTER_IDS)
          .map((id) => cleanId(id))
          .filter(Boolean);
      } else {
        clean.hunterIds = [];
      }
      break;
    }

    case ACTION_TYPES.INSTALL_MINER:
    case ACTION_TYPES.APPLY_SHIELD:
    case ACTION_TYPES.USE_BREACH_CHARGE:
    case ACTION_TYPES.SCAN_SECTOR: {
      const sectorId = cleanId(raw.sectorId);
      if (sectorId) clean.sectorId = sectorId;
      break;
    }

    case ACTION_TYPES.START_PREP: {
      const prepId = cleanId(raw.prepId);
      const hunterId = cleanId(raw.hunterId);
      if (prepId) clean.prepId = prepId;
      if (hunterId) clean.hunterId = hunterId;
      break;
    }

    case ACTION_TYPES.CLAIM_REQUEST: {
      const requestId = cleanId(raw.requestId);
      if (requestId) clean.requestId = requestId;
      break;
    }

    case ACTION_TYPES.HIRE_HACKER_OFFER: {
      const offerId = cleanId(raw.offerId);
      const targetTeamId = cleanId(raw.targetTeamId);
      if (offerId) clean.offerId = offerId;
      if (targetTeamId) clean.targetTeamId = targetTeamId;
      break;
    }

    case ACTION_TYPES.MODAL_ANSWER: {
      const modalId = cleanId(raw.modalId);
      if (modalId) clean.modalId = modalId;
      if (Array.isArray(raw.values)) {
        clean.values = raw.values
          .slice(0, MAX_MODAL_VALUES)
          .map(cleanModalValue)
          .filter((v) => v !== null);
      } else {
        const val = cleanModalValue(raw.value);
        if (val !== null) clean.value = val;
      }
      break;
    }

    case ACTION_TYPES.LOCK_TREASURE:
    case ACTION_TYPES.START_EXTRACTION:
    case ACTION_TYPES.USE_AUTO_PURGE:
      break;

    default:
      return {
        ok: false,
        error: { code: 'INVALID_ACTION_TYPE', message: 'Ação não suportada.' },
      };
  }

  return { ok: true, action: { type, payload: clean } };
}

// Aceita tanto ação única ({ type, payload }) quanto lote ({ actions: [{ type, payload }, ...] })
export function sanitizeClientActionBatch({ type, payload, actions }) {
  if (Array.isArray(actions)) {
    if (actions.length === 0 || actions.length > MAX_ACTION_BATCH) {
      return {
        ok: false,
        error: {
          code: 'INVALID_BATCH',
          message: `Lote de ações deve conter entre 1 e ${MAX_ACTION_BATCH} itens.`,
        },
      };
    }
    const cleanActions = [];
    for (const item of actions) {
      const res = sanitizeClientAction({ type: item?.type, payload: item?.payload });
      if (!res.ok) return res;
      cleanActions.push(res.action);
    }
    return { ok: true, actions: cleanActions, isBatch: true };
  }

  const single = sanitizeClientAction({ type, payload });
  if (!single.ok) return single;
  return { ok: true, actions: [single.action], isBatch: false };
}

// ============================================================================
// RATE LIMITER EM MEMÓRIA POR USUÁRIO (protege a cota gratuita do Supabase)
// ============================================================================

export const RATE_LIMIT_RULES = {
  ROOMS_CREATE: { maxRequests: 4,  windowMs: 60_000 },
  ROOMS_JOIN:   { maxRequests: 12, windowMs: 60_000 },
  ROOMS_MUTATE: { maxRequests: 24, windowMs: 30_000 },
  MATCH_ACTION: { maxRequests: 24, windowMs: 5_000  },
  MATCH_TICK:   { maxRequests: 8,  windowMs: 3_000  },
};

const rateBuckets = new Map();

function pruneRateBuckets(nowMs) {
  if (rateBuckets.size < MAX_RATE_BUCKETS) return;
  for (const [key, entry] of rateBuckets.entries()) {
    if (nowMs - entry.lastSeenAt > entry.windowMs * 2) {
      rateBuckets.delete(key);
    }
  }
  while (rateBuckets.size >= MAX_RATE_BUCKETS) {
    const oldest = rateBuckets.keys().next().value;
    if (!oldest) break;
    rateBuckets.delete(oldest);
  }
}

export function checkRateLimit({ userId, bucket, maxRequests, windowMs, nowMs = Date.now() }) {
  const rule = RATE_LIMIT_RULES[bucket];
  const limit = maxRequests ?? rule?.maxRequests ?? 20;
  const winMs = windowMs ?? rule?.windowMs ?? 10_000;
  const key = `${bucket}:${userId || 'anon'}`;

  pruneRateBuckets(nowMs);

  let entry = rateBuckets.get(key);
  if (!entry) {
    entry = { timestamps: [], windowMs: winMs, lastSeenAt: nowMs };
    rateBuckets.set(key, entry);
  }

  const cutoff = nowMs - winMs;
  const fresh = entry.timestamps.filter((ts) => ts > cutoff);

  if (fresh.length >= limit) {
    entry.timestamps = fresh;
    entry.lastSeenAt = nowMs;
    const retryAfterMs = Math.max(200, fresh[0] + winMs - nowMs);
    return {
      ok: false,
      retryAfterMs,
      error: {
        code: 'RATE_LIMITED',
        message: 'Muitas requisições em sequência. Aguarde um instante e tente novamente.',
      },
    };
  }

  fresh.push(nowMs);
  entry.timestamps = fresh;
  entry.lastSeenAt = nowMs;

  return {
    ok: true,
    remaining: Math.max(0, limit - fresh.length),
  };
}

export function clearRateLimitsForTest() {
  rateBuckets.clear();
}
