import { useEffect, useState, useCallback } from 'react';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '../lib/supabase/client.js';

export const GUILD_COLORS = [
  { hex: '#62c370', label: 'Verde Sinal' },
  { hex: '#eab042', label: 'Âmbar Fósforo' },
  { hex: '#53b0be', label: 'Ciano Radar' },
  { hex: '#de5246', label: 'Carmesim Tático' },
  { hex: '#d97f42', label: 'Laranja Cobre' },
  { hex: '#b483d9', label: 'Violeta Ciber' },
];

// Hook compartilhado para toda a área de jogos (jogos/).
// Gerencia sessão do Supabase Auth + perfil persistido em `game_profiles`.
export function useGameAuth() {
  const configured = isSupabaseConfigured();
  const [loading, setLoading] = useState(() => Boolean(configured && getSupabaseBrowserClient()));
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authError, setAuthError] = useState(null);

  const loadProfile = useCallback(async (authUser) => {
    const client = getSupabaseBrowserClient();
    if (!client || !authUser) {
      setProfile(null);
      return null;
    }

    const { data, error } = await client
      .from('game_profiles')
      .select('user_id, nickname, avatar_color')
      .eq('user_id', authUser.id)
      .maybeSingle();

    if (!error && data) {
      setProfile(data);
      return data;
    }

    const fallback = {
      user_id: authUser.id,
      nickname: authUser.user_metadata?.nickname || authUser.email?.split('@')[0] || 'Agente',
      avatar_color: authUser.user_metadata?.avatar_color || '#62c370',
    };
    setProfile(fallback);
    return fallback;
  }, []);

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client) return undefined;

    let active = true;

    client.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      const sessionUser = data?.session?.user || null;
      setUser(sessionUser);
      if (sessionUser) await loadProfile(sessionUser);
      if (active) setLoading(false);
    });

    const { data: sub } = client.auth.onAuthStateChange(async (_event, session) => {
      const nextUser = session?.user || null;
      setUser(nextUser);
      if (nextUser) await loadProfile(nextUser);
      else setProfile(null);
    });

    return () => {
      active = false;
      sub?.subscription?.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = useCallback(async ({ email, password }) => {
    const client = getSupabaseBrowserClient();
    if (!client) return { ok: false, error: 'Supabase não configurado no .env.local.' };
    setAuthError(null);
    const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setAuthError(error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true, user: data.user };
  }, []);

  const signUp = useCallback(async ({ email, password, nickname, avatarColor = '#62c370' }) => {
    const client = getSupabaseBrowserClient();
    if (!client) return { ok: false, error: 'Supabase não configurado no .env.local.' };
    setAuthError(null);

    const cleanNick = nickname.trim();
    if (cleanNick.length < 2 || cleanNick.length > 24) {
      const msg = 'O apelido precisa ter entre 2 e 24 caracteres.';
      setAuthError(msg);
      return { ok: false, error: msg };
    }

    const { data, error } = await client.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          nickname: cleanNick,
          avatar_color: avatarColor,
        },
      },
    });

    if (error) {
      setAuthError(error.message);
      return { ok: false, error: error.message };
    }

    return {
      ok: true,
      user: data.user,
      needsEmailConfirmation: !data.session,
    };
  }, []);

  const updateProfile = useCallback(async ({ nickname, avatarColor }) => {
    const client = getSupabaseBrowserClient();
    if (!client || !user) return { ok: false, error: 'Usuário não autenticado.' };
    setAuthError(null);

    const cleanNick = nickname.trim();
    if (cleanNick.length < 2 || cleanNick.length > 24) {
      const msg = 'O apelido precisa ter entre 2 e 24 caracteres.';
      setAuthError(msg);
      return { ok: false, error: msg };
    }

    const { data, error } = await client
      .from('game_profiles')
      .upsert(
        {
          user_id: user.id,
          nickname: cleanNick,
          avatar_color: avatarColor,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      )
      .select('user_id, nickname, avatar_color')
      .single();

    if (error) {
      setAuthError(error.message);
      return { ok: false, error: error.message };
    }

    setProfile(data);
    return { ok: true, profile: data };
  }, [user]);

  const signOut = useCallback(async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    await client.auth.signOut();
    setUser(null);
    setProfile(null);
  }, []);

  return {
    configured,
    loading,
    user,
    profile,
    authError,
    signIn,
    signUp,
    updateProfile,
    signOut,
  };
}
