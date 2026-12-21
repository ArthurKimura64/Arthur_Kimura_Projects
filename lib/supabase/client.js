import { createClient } from '@supabase/supabase-js';

let browserClient = null;
let cachedAccessToken = null;
let cachedTokenExpiresAtMs = 0;

export function isSupabaseConfigured() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

function updateTokenCache(session) {
  if (session?.access_token) {
    cachedAccessToken = session.access_token;
    cachedTokenExpiresAtMs = typeof session.expires_at === 'number'
      ? session.expires_at * 1000
      : Date.now() + 60_000;
  } else {
    cachedAccessToken = null;
    cachedTokenExpiresAtMs = 0;
  }
}

// Cliente público do navegador (usa apenas NEXT_PUBLIC_SUPABASE_ANON_KEY + Auth session)
export function getSupabaseBrowserClient() {
  if (!isSupabaseConfigured()) return null;

  if (!browserClient) {
    browserClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
        realtime: {
          params: {
            eventsPerSecond: 10,
          },
        },
      }
    );

    // Mantém o JWT em cache de memória para chamadas em 0ms nas ações do jogo
    browserClient.auth.onAuthStateChange((_event, session) => {
      updateTokenCache(session);
    });
  }

  return browserClient;
}

// Extrai o JWT da sessão atual em 0ms (memória) com fallback para getSession()
export async function getAccessToken() {
  if (cachedAccessToken && Date.now() < cachedTokenExpiresAtMs - 30_000) {
    return cachedAccessToken;
  }
  const client = getSupabaseBrowserClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  updateTokenCache(data?.session || null);
  return data?.session?.access_token || null;
}
