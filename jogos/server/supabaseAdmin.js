import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const IS_PROD = process.env.NODE_ENV === 'production';

// Store em globalThis garante compartilhamento de adminClient e authCache entre handlers
const GLOBAL_ADMIN_KEY = '__mercOsSupabaseAdminStore';
const adminStore =
  globalThis[GLOBAL_ADMIN_KEY] ||
  (globalThis[GLOBAL_ADMIN_KEY] = {
    adminClient: null,
    authCache: new Map(),
  });

const AUTH_CACHE_TTL_MS = 300_000;
const AUTH_CACHE_MAX = 500;
const authCache = adminStore.authCache;

function readJwtExpMs(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(json);
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function getCachedAuthUser(token) {
  const entry = authCache.get(token);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    authCache.delete(token);
    return null;
  }
  return entry.user;
}

function setCachedAuthUser(token, user) {
  const jwtExp = readJwtExpMs(token);
  const now = Date.now();
  const maxUntil = now + AUTH_CACHE_TTL_MS;
  const expiresAt = jwtExp ? Math.min(maxUntil, jwtExp - 10_000) : maxUntil;
  if (expiresAt <= now) return;

  if (authCache.size >= AUTH_CACHE_MAX) {
    const oldestKey = authCache.keys().next().value;
    if (oldestKey) authCache.delete(oldestKey);
  }
  authCache.set(token, { user, expiresAt });
}

export function getSupabaseUrl() {
  return process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
}

export function getSupabaseAnonKey() {
  return process.env.VITE_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
}

export function generateChannelKey() {
  return randomBytes(16).toString('hex');
}

export function sanitizeCodename(raw, fallback = 'Agente') {
  const clean = String(raw || '').trim().replace(/\s+/g, ' ');
  if (clean.length < 2) return fallback;
  return clean.slice(0, 24);
}

// Em produção nunca expõe detalhes internos do Postgres ou nomes de arquivos de ambiente
export function diagnoseSupabaseError(error, fallbackMessage = 'Erro no servidor.') {
  if (!error) return { code: 'UNKNOWN_ERROR', message: fallbackMessage };

  const code = String(error.code || '');
  const msg = String(error.message || '');
  const low = msg.toLowerCase();

  if (IS_PROD) {
    if (code === '23503') {
      return {
        code: 'FOREIGN_KEY_ERROR',
        message: 'Sessão de usuário inconsistente. Faça logout e login novamente em /login.',
      };
    }
    if (code === '23514') {
      return {
        code: 'CONSTRAINT_ERROR',
        message: 'Valor inválido enviado para o servidor.',
      };
    }
    return {
      code: 'SERVER_ERROR',
      message: fallbackMessage,
    };
  }

  if (code === '42P01' || code === 'PGRST205' || low.includes('could not find the table') || low.includes('does not exist')) {
    return {
      code: 'SCHEMA_MISSING',
      message: 'Tabelas bt_* não encontradas no Supabase. Execute o arquivo supabase/bt_schema.sql no SQL Editor.',
    };
  }
  if (code === '42501' || low.includes('row-level security') || low.includes('permission denied')) {
    return {
      code: 'RLS_WRONG_KEY',
      message: 'Permissão bloqueada por RLS: verifique se SUPABASE_SERVICE_ROLE_KEY no .env.local é a chave service_role/secret.',
    };
  }
  if (code === '42883' || low.includes('gen_random_bytes')) {
    return {
      code: 'PGCRYPTO_MISSING',
      message: 'Função gen_random_bytes indisponível no schema public. Reexecute o supabase/bt_schema.sql atualizado.',
    };
  }
  if (low.includes('invalid api key') || low.includes('apikey')) {
    return {
      code: 'INVALID_SERVICE_KEY',
      message: 'SUPABASE_SERVICE_ROLE_KEY inválida no .env.local. Confira a chave no Supabase Dashboard.',
    };
  }
  if (code === '23503') {
    return {
      code: 'FOREIGN_KEY_ERROR',
      message: `Sessão de usuário inconsistente no banco (${msg}). Faça logout e login novamente em /login.`,
    };
  }
  if (code === '23514') {
    return {
      code: 'CONSTRAINT_ERROR',
      message: `Valor inválido rejeitado pelo banco (${msg}).`,
    };
  }

  return {
    code: code || 'DB_ERROR',
    message: msg ? `${fallbackMessage} (${msg})` : fallbackMessage,
  };
}

export function getPublicErrorMessage(err, fallback = 'Erro interno no servidor.') {
  if (IS_PROD) return fallback;
  return err?.message || fallback;
}

export function getSupabaseAdminClient() {
  if (typeof window !== 'undefined') {
    throw new Error('supabaseAdmin não pode ser importado no navegador!');
  }

  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error(
      IS_PROD
        ? 'Serviço multiplayer temporariamente indisponível.'
        : 'Variáveis VITE_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY precisam estar configuradas no .env.local.'
    );
  }

  if (serviceKey === anonKey || serviceKey.startsWith('sb_publishable_')) {
    throw new Error(
      IS_PROD
        ? 'Serviço multiplayer temporariamente indisponível.'
        : 'SUPABASE_SERVICE_ROLE_KEY está usando a chave pública (anon/publishable). Troque pela chave service_role/secret.'
    );
  }

  if (!adminStore.adminClient) {
    adminStore.adminClient = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  return adminStore.adminClient;
}

export async function authenticateRequest(request, { includeProfile = true } = {}) {
  const authHeader = request.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return { ok: false, status: 401, error: 'Token de autenticação ausente. Faça login em /login.' };
  }

  const token = match[1].trim();
  let admin;
  try {
    admin = getSupabaseAdminClient();
  } catch (err) {
    console.error('[supabaseAdmin] Config error:', err?.message);
    return { ok: false, status: 500, error: getPublicErrorMessage(err, 'Serviço indisponível no momento.') };
  }

  let user = getCachedAuthUser(token);
  if (!user) {
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data?.user) {
      return { ok: false, status: 401, error: 'Sessão inválida ou expirada. Faça login novamente em /login.' };
    }
    user = data.user;
    setCachedAuthUser(token, user);
  }

  if (!includeProfile) {
    return { ok: true, user, profile: null };
  }

  const { data: profile } = await admin
    .from('game_profiles')
    .select('user_id, nickname, avatar_color')
    .eq('user_id', user.id)
    .maybeSingle();

  const fallbackNick = sanitizeCodename(
    user.user_metadata?.nickname || user.email?.split('@')[0],
    `Agente_${user.id.slice(0, 4)}`
  );

  return {
    ok: true,
    user,
    profile: {
      user_id: user.id,
      nickname: sanitizeCodename(profile?.nickname, fallbackNick),
      avatar_color: profile?.avatar_color || user.user_metadata?.avatar_color || '#62c370',
    },
  };
}
