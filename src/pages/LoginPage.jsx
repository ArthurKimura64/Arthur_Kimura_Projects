import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useGameAuth, GUILD_COLORS } from '../hooks/useGameAuth.js';
import GuildColorPicker from '../components/GuildColorPicker.jsx';
import ui from '../components/terminalTheme.module.css';

function ProfileEditForm({ initialNickname, initialColor, onSave, submitting }) {
  const [nickname, setNickname] = useState(initialNickname);
  const [avatarColor, setAvatarColor] = useState(initialColor);

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave({ nickname, avatarColor });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <div>
        <label htmlFor="profile-nick" className="block text-[10.5px] font-mono uppercase text-[#9ca698] font-bold mb-1">
          Codinome nas Partidas
        </label>
        <input
          id="profile-nick"
          type="text"
          required
          minLength={2}
          maxLength={24}
          autoComplete="nickname"
          enterKeyHint="done"
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          className="w-full min-h-[44px] px-3 py-2 bg-[#0c0e0c] border border-[#2c332b] focus:border-[#eab042] focus:outline-none font-mono text-base sm:text-sm text-[#ece6d8]"
        />
      </div>

      <GuildColorPicker
        colors={GUILD_COLORS}
        selectedColor={avatarColor}
        onSelect={setAvatarColor}
      />

      <button
        type="submit"
        disabled={submitting}
        className={`${ui.cutBtn} w-full min-h-[46px] py-2.5 bg-[#eab042] hover:bg-[#f5c45e] disabled:opacity-50 text-[#090b09] font-mono text-xs font-black uppercase tracking-wider cursor-pointer`}
      >
        {submitting ? 'SALVANDO...' : 'SALVAR PERFIL'}
      </button>
    </form>
  );
}

export default function LoginPage() {
  const { configured, loading, user, profile, authError, signIn, signUp, updateProfile, signOut } = useGameAuth();

  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [nickname, setNickname] = useState('');
  const [avatarColor, setAvatarColor] = useState(GUILD_COLORS[0].hex);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);

    if (mode === 'login') {
      const res = await signIn({ email, password });
      if (res.ok) setFeedback({ type: 'success', text: 'Acesso autorizado ao AK // ARCADE.' });
    } else {
      const res = await signUp({ email, password, nickname, avatarColor });
      if (res.ok) {
        setFeedback({
          type: 'success',
          text: res.needsEmailConfirmation
            ? 'Conta criada! Confirme o e-mail enviado pelo Supabase para entrar.'
            : 'Conta criada e autenticada! Perfil de jogador ativo.',
        });
      }
    }

    setSubmitting(false);
  };

  const handleProfileSave = async ({ nickname: nextNick, avatarColor: nextColor }) => {
    setSubmitting(true);
    setFeedback(null);
    const res = await updateProfile({ nickname: nextNick, avatarColor: nextColor });
    if (res.ok) setFeedback({ type: 'success', text: 'Identidade de campo atualizada.' });
    setSubmitting(false);
  };

  const handleTabKeyDown = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setMode((cur) => (cur === 'login' ? 'signup' : 'login'));
      setFeedback(null);
    }
  };

  const activeNick = profile?.nickname || user?.email || '';
  const activeColor = profile?.avatar_color || GUILD_COLORS[0].hex;
  const profileFormKey = `${user?.id || 'anon'}:${profile?.nickname || ''}:${profile?.avatar_color || ''}`;

  return (
    <main className={`${ui.safeTop} ${ui.safeBottom} min-h-[100dvh] w-full bg-[#060706] text-[#dfd9cb] flex items-center justify-center p-3 sm:p-4 font-sans`}>
      <section
        aria-labelledby="jogos-auth-title"
        className={`${ui.chassis} w-full max-w-md p-4 sm:p-6 space-y-5 relative`}
      >
        <header className="border-b border-[#272d26] pb-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#959f90]">
              ACESSO UNIFICADO {'//'} ARCADE
            </p>
            <h1 id="jogos-auth-title" className="text-lg font-mono font-black text-[#eab042] tracking-wider mt-0.5">
              CONTA DE JOGADOR
            </h1>
          </div>
          <span
            aria-label={user ? 'Operador conectado' : 'Aguardando autenticação'}
            className={`${ui.ledPulse} w-2.5 h-2.5 inline-block shrink-0 ${user ? 'bg-[#62c370]' : 'bg-[#eab042]'}`}
          />
        </header>

        {!configured && (
          <div role="alert" className="bg-[#2a1110] border border-[#de5246] p-3 text-xs font-mono text-[#f2958d] space-y-1">
            <strong className="block">SUPABASE NÃO CONFIGURADO</strong>
            <p>
              Crie o arquivo <code>.env.local</code> na raiz do projeto (e <code>.env.example</code>). com{' '}
              <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> (use{' '}
              <code>jogos/.env.example</code> como modelo).
            </p>
          </div>
        )}

        {loading && (
          <p role="status" aria-live="polite" className="py-8 text-center font-mono text-xs text-[#eab042] uppercase tracking-widest">
            VERIFICANDO CREDENCIAIS...
          </p>
        )}

        {!loading && user && (
          <div className="space-y-4">
            <article aria-label="Dados da conta conectada" className={`${ui.bracketBox} p-3 flex items-center justify-between gap-2 text-xs font-mono`}>
              <div className="min-w-0">
                <span className="block text-[9.5px] text-[#959f90]">OPERADOR LOGADO</span>
                <strong className="text-sm text-[#ece6d8] flex items-center gap-2 truncate mt-0.5">
                  <span aria-hidden="true" className="w-2.5 h-2.5 inline-block shrink-0" style={{ backgroundColor: activeColor }} />
                  <span className="truncate">{activeNick}</span>
                </strong>
                <span className="text-[10.5px] text-[#9ca698] truncate block">{user.email}</span>
              </div>
              <button
                type="button"
                onClick={signOut}
                className="min-h-[40px] px-3 py-1.5 border border-[#5c2824] bg-[#211010] hover:bg-[#de5246] hover:text-[#090b09] text-[#f2958d] text-[11px] font-bold cursor-pointer shrink-0 touch-manipulation"
              >
                SAIR
              </button>
            </article>

            <ProfileEditForm
              key={profileFormKey}
              initialNickname={profile?.nickname || ''}
              initialColor={activeColor}
              onSave={handleProfileSave}
              submitting={submitting}
            />

            <nav aria-label="Navegar" className="pt-2 border-t border-[#252b24] flex flex-col gap-2">
              <Link
                to="/jogos/bounty-tablet"
                className={`${ui.cutBtn} min-h-[48px] flex items-center justify-center text-center py-2.5 bg-[#62c370] hover:bg-[#77d484] text-[#090b09] font-mono text-xs font-black uppercase tracking-wider`}
              >
                ABRIR MERC-OS {'//'} FIELD DECK →
              </Link>
              <Link
                to="/jogos"
                className="min-h-[40px] flex items-center justify-center text-xs font-mono text-[#aeb6aa] hover:text-[#eab042]"
              >
                ← Voltar ao Arcade
              </Link>
            </nav>
          </div>
        )}

        {!loading && !user && (
          <div className="space-y-4">
            <div role="tablist" aria-label="Modo de acesso" className="grid grid-cols-2 border border-[#2c332b] font-mono text-xs">
              <button
                id="auth-tab-login"
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                aria-controls="auth-tabpanel"
                tabIndex={mode === 'login' ? 0 : -1}
                onKeyDown={handleTabKeyDown}
                onClick={() => { setMode('login'); setFeedback(null); }}
                className={`min-h-[44px] py-2 font-bold cursor-pointer touch-manipulation ${
                  mode === 'login' ? 'bg-[#eab042] text-[#090b09]' : 'bg-[#101310] text-[#9ca698]'
                }`}
              >
                ENTRAR
              </button>
              <button
                id="auth-tab-signup"
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                aria-controls="auth-tabpanel"
                tabIndex={mode === 'signup' ? 0 : -1}
                onKeyDown={handleTabKeyDown}
                onClick={() => { setMode('signup'); setFeedback(null); }}
                className={`min-h-[44px] py-2 font-bold cursor-pointer touch-manipulation ${
                  mode === 'signup' ? 'bg-[#eab042] text-[#090b09]' : 'bg-[#101310] text-[#9ca698]'
                }`}
              >
                CRIAR CONTA
              </button>
            </div>

            <div
              id="auth-tabpanel"
              role="tabpanel"
              aria-labelledby={mode === 'login' ? 'auth-tab-login' : 'auth-tab-signup'}
            >
              <form onSubmit={handleAuthSubmit} className="space-y-3.5">
                {mode === 'signup' && (
                  <>
                    <div>
                      <label htmlFor="auth-nick" className="block text-[10.5px] font-mono uppercase text-[#9ca698] font-bold mb-1">
                        Codinome (Apelido)
                      </label>
                      <input
                        id="auth-nick"
                        type="text"
                        required
                        minLength={2}
                        maxLength={24}
                        autoComplete="nickname"
                        enterKeyHint="next"
                        placeholder="Ex: Kimura"
                        value={nickname}
                        onChange={(e) => setNickname(e.target.value)}
                        className="w-full min-h-[44px] px-3 py-2 bg-[#0c0e0c] border border-[#2c332b] focus:border-[#eab042] focus:outline-none font-mono text-base sm:text-sm text-[#ece6d8]"
                      />
                    </div>

                    <GuildColorPicker
                      colors={GUILD_COLORS}
                      selectedColor={avatarColor}
                      onSelect={setAvatarColor}
                    />
                  </>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-[10.5px] font-mono uppercase text-[#9ca698] font-bold mb-1">
                    E-mail
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    inputMode="email"
                    enterKeyHint="next"
                    placeholder="voce@email.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 bg-[#0c0e0c] border border-[#2c332b] focus:border-[#eab042] focus:outline-none font-mono text-base sm:text-sm text-[#ece6d8]"
                  />
                </div>

                <div>
                  <label htmlFor="auth-pass" className="block text-[10.5px] font-mono uppercase text-[#9ca698] font-bold mb-1">
                    Senha
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="auth-pass"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      enterKeyHint="done"
                      placeholder="Mínimo 6 caracteres"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="flex-1 min-w-0 min-h-[44px] px-3 py-2 bg-[#0c0e0c] border border-[#2c332b] focus:border-[#eab042] focus:outline-none font-mono text-base sm:text-sm text-[#ece6d8]"
                    />
                    <button
                      type="button"
                      aria-pressed={showPassword}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      onClick={() => setShowPassword((v) => !v)}
                      className="min-w-[68px] min-h-[44px] px-2.5 border border-[#2c332b] bg-[#101310] hover:border-[#eab042] text-[#aeb6aa] font-mono text-[10.5px] font-bold cursor-pointer touch-manipulation shrink-0"
                    >
                      {showPassword ? 'OCULTAR' : 'VER'}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !configured}
                  className={`${ui.cutBtn} w-full min-h-[48px] py-2.5 bg-[#62c370] hover:bg-[#77d484] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] font-mono text-xs font-black uppercase tracking-wider cursor-pointer disabled:cursor-not-allowed`}
                >
                  {submitting ? 'PROCESSANDO...' : mode === 'login' ? 'ENTRAR NO TERMINAL' : 'REGISTRAR OPERADOR'}
                </button>
              </form>
            </div>

            <footer className="pt-3 border-t border-[#252b24] text-center space-y-1">
              <nav aria-label="Acesso offline" className="flex flex-col items-center gap-1">
                <Link
                  to="/jogos/bounty-tablet"
                  className="inline-flex items-center min-h-[38px] px-2 text-xs font-mono text-[#aeb6aa] hover:text-[#eab042] underline"
                >
                  Continuar no Modo Solo Offline sem login →
                </Link>
                <Link
                  to="/jogos"
                  className="inline-flex items-center min-h-[34px] px-2 text-xs font-mono text-[#8f998a] hover:text-[#dfd9cb]"
                >
                  ← Voltar ao Arcade
                </Link>
              </nav>
            </footer>
          </div>
        )}

        {(authError || feedback) && (
          <output
            role={authError ? 'alert' : 'status'}
            aria-live="polite"
            className={`block text-xs font-mono p-3 border ${
              authError
                ? 'bg-[#2a1110] border-[#de5246] text-[#f2958d]'
                : 'bg-[#112214] border-[#62c370] text-[#9de0a7]'
            }`}
          >
            {authError || feedback.text}
          </output>
        )}
      </section>
    </main>
  );
}
