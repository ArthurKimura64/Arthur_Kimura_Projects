import { createClient } from '@supabase/supabase-js';

let browserClient = null;
let cachedAccessToken = null;
let cachedTokenExpiresAtMs = 0;

function readEnv(viteKey, legacyKey) {
  return import.meta.env?.[viteKey] || import.meta.env?.[legacyKey] || '';
}

export function isSupabaseConfigured() {
  return Boolean(
    readEnv('VITE_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL') &&
    readEnv('VITE_SUPABASE_ANON_KEY', 'NEXT_PUBLIC_SUPABASE_ANON_KEY')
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

export function getSupabaseBrowserClient() {
  if (!isSupabaseConfigured()) return null;

  if (!browserClient) {
    browserClient = createClient(
      readEnv('VITE_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'),
      readEnv('VITE_SUPABASE_ANON_KEY', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'),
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

    browserClient.auth.onAuthStateChange((_event, session) => {
      updateTokenCache(session);
    });
  }

  return browserClient;
}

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
