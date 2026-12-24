import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Gamepad2,
  Play,
  Radio,
  Search,
  Shield,
  Terminal,
  User,
  Users,
  X,
} from 'lucide-react';
import { useGameAuth } from '../hooks/useGameAuth.js';
import ui from './gamesHub.module.css';

const DEFAULT_PORTFOLIO_URL = import.meta.env.DEV
  ? 'http://localhost:5173'
  : 'https://arthur-kimura.vercel.app';

const PORTFOLIO_URL = (
  import.meta.env.VITE_PORTFOLIO_URL || DEFAULT_PORTFOLIO_URL
).replace(/\/+$/, '');

const ACCENT_STYLES = {
  amber: {
    badge: 'bg-[#241d0c] border-[#eab042]/60 text-[#eab042]',
    btn: 'bg-[#eab042] hover:bg-[#f5c45e] text-[#090b09]',
    borderHover: 'hover:border-[#eab042]/75',
  },
  green: {
    badge: 'bg-[#132416] border-[#62c370]/60 text-[#62c370]',
    btn: 'bg-[#62c370] hover:bg-[#77d484] text-[#090b09]',
    borderHover: 'hover:border-[#62c370]/75',
  },
  cyan: {
    badge: 'bg-[#0f2226] border-[#53b0be]/60 text-[#53b0be]',
    btn: 'bg-[#53b0be] hover:bg-[#6bc4d2] text-[#090b09]',
    borderHover: 'hover:border-[#53b0be]/75',
  },
};

const STATUS_LABELS = {
  ativo: { text: 'DISPONÍVEL', cls: 'border-[#62c370]/60 bg-[#132416] text-[#62c370]' },
  beta: { text: 'BETA', cls: 'border-[#eab042]/60 bg-[#241d0c] text-[#eab042]' },
  'em-breve': { text: 'EM BREVE', cls: 'border-[#3a4238] bg-[#141814] text-[#9ca698]' },
};

export default function GamesHubPage({ games = [] }) {
  const { loading: authLoading, user, profile, signOut } = useGameAuth();
  const [query, setQuery] = useState('');
  const [activeMode, setActiveMode] = useState('Todos');

  const featuredGame = useMemo(
    () => games.find((g) => g.featured && g.status !== 'em-breve') || games[0] || null,
    [games]
  );

  const modes = useMemo(() => {
    const set = new Set();
    for (const g of games) {
      for (const m of g.modes || []) set.add(m);
    }
    return ['Todos', ...Array.from(set)];
  }, [games]);

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    return games.filter((g) => {
      if (activeMode !== 'Todos' && !(g.modes || []).includes(activeMode)) {
        return false;
      }
      if (!q) return true;
      const hay = [
        g.name,
        g.subtitle,
        g.genre,
        g.tagline,
        g.description,
        ...(g.tags || []),
        ...(g.modes || []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [games, query, activeMode]);

  const activeCount = games.filter((g) => g.status !== 'em-breve').length;

  return (
    <div className={`${ui.portalBg} min-h-[100dvh] flex flex-col`}>
      <header className="sticky top-0 z-40 border-b border-[#272d26] bg-[#080a08]/92 backdrop-blur-md">
        <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/"
              className="flex items-center gap-2.5 font-mono text-sm font-black tracking-[0.16em] text-[#eab042] hover:text-[#f5c45e] transition-colors"
            >
              <span className="grid h-8 w-8 place-items-center border border-[#eab042]/60 bg-[#1a150a] text-[#eab042]">
                <Gamepad2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="flex items-center gap-2">
                <span>AK {'//'} ARCADE</span>
                <span
                  aria-hidden="true"
                  className={`${ui.ledPulse} inline-block h-2 w-2 bg-[#62c370]`}
                />
              </span>
            </Link>

            <span className="hidden md:inline-block border-l border-[#272d26] pl-3 font-mono text-[10.5px] uppercase tracking-[0.18em] text-[#8f998a]">
              CENTRAL DE JOGOS
            </span>
          </div>

          <nav
            aria-label="Navegação da área de jogos"
            className="flex flex-wrap items-center gap-2 font-mono text-xs"
          >
            {authLoading ? (
              <span role="status" className="px-2 text-[11px] text-[#8f998a]">
                VERIFICANDO...
              </span>
            ) : user ? (
              <>
                <span className="inline-flex min-h-[36px] max-w-[170px] items-center gap-2 border border-[#2c332b] bg-[#121612] px-2.5 py-1 sm:max-w-none">
                  <span
                    aria-hidden="true"
                    className="inline-block h-2.5 w-2.5 shrink-0"
                    style={{ backgroundColor: profile?.avatar_color || '#62c370' }}
                  />
                  <strong className="truncate text-[#f0eadc]">
                    {profile?.nickname || user.email}
                  </strong>
                </span>
                <Link
                  to="/login"
                  className="inline-flex min-h-[36px] items-center gap-1.5 border border-[#2c332b] bg-[#101310] px-2.5 py-1 text-[11px] font-bold text-[#d5d0c3] transition hover:border-[#eab042] hover:text-[#eab042]"
                >
                  <User className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>PERFIL</span>
                </Link>
                <button
                  type="button"
                  onClick={signOut}
                  className="inline-flex min-h-[36px] cursor-pointer items-center border border-[#5c2824] bg-[#211010] px-2.5 py-1 text-[11px] font-bold text-[#f2958d] transition hover:bg-[#de5246] hover:text-[#090b09]"
                >
                  SAIR
                </button>
              </>
            ) : (
              <Link
                to="/login"
                className={`${ui.cutBtn} inline-flex min-h-[36px] items-center gap-1.5 bg-[#eab042] px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-[#090b09] transition hover:bg-[#f5c45e]`}
              >
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                <span>ENTRAR / CONTA</span>
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-7 sm:px-6 sm:py-10">
        <section aria-labelledby="arcade-hero-title" className={`${ui.chassis} p-5 sm:p-7`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222821] pb-4 font-mono text-[10.5px] uppercase tracking-[0.18em] text-[#959f90]">
            <span className="inline-flex items-center gap-2">
              <Radio className="h-3.5 w-3.5 text-[#62c370]" aria-hidden="true" />
              <span>SISTEMA DE JOGOS ONLINE {'//'} PORTAL INDEPENDENTE</span>
            </span>
            <span className="text-[#eab042]">
              {activeCount} {activeCount === 1 ? 'JOGO ATIVO' : 'JOGOS ATIVOS'}
            </span>
          </div>

          {featuredGame && (
            <div className="mt-6 grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
              <div className="flex flex-col justify-between gap-5 lg:col-span-7">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] font-bold">
                    <span className="border border-[#eab042]/60 bg-[#241d0c] px-2 py-0.5 text-[#eab042]">
                      DESTAQUE {'//'} {featuredGame.code}
                    </span>
                    <span className="border border-[#62c370]/60 bg-[#132416] px-2 py-0.5 text-[#62c370]">
                      {featuredGame.players}
                    </span>
                    <span className="border border-[#2e362d] bg-[#121612] px-2 py-0.5 text-[#b4bdb0]">
                      {featuredGame.genre}
                    </span>
                  </div>

                  <h1
                    id="arcade-hero-title"
                    className="font-mono text-2xl font-black tracking-tight text-[#f3eee2] sm:text-4xl"
                  >
                    {featuredGame.name}
                  </h1>

                  <p className="text-sm font-medium text-[#eab042] sm:text-base">
                    {featuredGame.tagline}
                  </p>

                  <p className="text-xs leading-relaxed text-[#adb6a9] sm:text-sm">
                    {featuredGame.description}
                  </p>
                </div>

                <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(featuredGame.highlights || []).map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2 border border-[#232922] bg-[#0d100d] px-3 py-2 text-xs text-[#c7cfc3]"
                    >
                      <span aria-hidden="true" className="mt-1 inline-block h-1.5 w-1.5 shrink-0 bg-[#62c370]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    to={featuredGame.href}
                    className={`${ui.cutBtn} inline-flex min-h-[48px] items-center justify-center gap-2 bg-[#eab042] px-6 py-3 font-mono text-xs font-black uppercase tracking-wider text-[#090b09] transition hover:bg-[#f5c45e]`}
                  >
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span>JOGAR AGORA</span>
                  </Link>

                  <Link
                    to="/login"
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 border border-[#343d33] bg-[#111511] px-4 py-3 font-mono text-xs font-bold uppercase tracking-wider text-[#d5d0c3] transition hover:border-[#62c370] hover:text-[#62c370]"
                  >
                    <Shield className="h-4 w-4" aria-hidden="true" />
                    <span>{user ? 'GERENCIAR PERFIL' : 'CONTA MULTIPLAYER'}</span>
                  </Link>
                </div>
              </div>

              <div
                aria-hidden="true"
                className={`${ui.radarGrid} relative flex min-h-[240px] flex-col justify-between overflow-hidden border border-[#2a3329] p-4 lg:col-span-5`}
              >
                <div className="flex items-center justify-between font-mono text-[10px] text-[#62c370]">
                  <span>RADAR {'//'} SETOR ALPHA</span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className={`${ui.ledPulse} inline-block h-2 w-2 bg-[#62c370]`} />
                    LIVE
                  </span>
                </div>

                <svg
                  viewBox="0 0 320 180"
                  className="my-2 h-40 w-full"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <circle cx="160" cy="90" r="68" stroke="#62c370" strokeOpacity="0.22" strokeDasharray="4 4" />
                  <circle cx="160" cy="90" r="38" stroke="#eab042" strokeOpacity="0.35" />
                  <line x1="62" y1="54" x2="160" y2="90" stroke="#62c370" strokeOpacity="0.5" strokeWidth="1.5" />
                  <line x1="160" y1="90" x2="254" y2="48" stroke="#eab042" strokeOpacity="0.7" strokeWidth="1.5" />
                  <line x1="160" y1="90" x2="236" y2="138" stroke="#53b0be" strokeOpacity="0.55" strokeWidth="1.5" />
                  <line x1="62" y1="54" x2="94" y2="136" stroke="#62c370" strokeOpacity="0.4" strokeWidth="1.5" />
                  <line x1="94" y1="136" x2="236" y2="138" stroke="#53b0be" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="5 4" />

                  <rect x="52" y="44" width="20" height="20" fill="#101811" stroke="#62c370" strokeWidth="1.8" />
                  <rect x="84" y="126" width="20" height="20" fill="#101811" stroke="#62c370" strokeWidth="1.8" />
                  <rect x="226" y="128" width="20" height="20" fill="#0d1719" stroke="#53b0be" strokeWidth="1.8" />
                  <polygon points="254,36 266,48 254,60 242,48" fill="#241d0c" stroke="#eab042" strokeWidth="2" />
                  <circle cx="160" cy="90" r="10" fill="#1a150a" stroke="#eab042" strokeWidth="2.2" />
                  <circle cx="160" cy="90" r="3.5" fill="#eab042" />
                </svg>

                <div className="grid grid-cols-3 gap-2 font-mono text-[10px]">
                  <div className="border border-[#263026] bg-[#0b0e0b]/90 px-2.5 py-1.5">
                    <div className="text-[#8f998a]">MODOS</div>
                    <div className="font-bold text-[#62c370]">SOLO / PVP</div>
                  </div>
                  <div className="border border-[#263026] bg-[#0b0e0b]/90 px-2.5 py-1.5">
                    <div className="text-[#8f998a]">MINIGAMES</div>
                    <div className="font-bold text-[#eab042]">11 ATIVOS</div>
                  </div>
                  <div className="border border-[#263026] bg-[#0b0e0b]/90 px-2.5 py-1.5">
                    <div className="text-[#8f998a]">SALAS</div>
                    <div className="font-bold text-[#53b0be]">REALTIME</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        <section aria-labelledby="arcade-catalog-title" className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#8f998a]">
                CATÁLOGO {'//'} BIBLIOTECA
              </p>
              <h2
                id="arcade-catalog-title"
                className="mt-0.5 font-mono text-lg font-black tracking-wide text-[#f0eadc] sm:text-xl"
              >
                JOGOS DISPONÍVEIS
              </h2>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#8f998a]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filtrar jogos..."
                  aria-label="Filtrar jogos"
                  className="h-9 w-full border border-[#2c332b] bg-[#0e110e] pr-8 pl-9 font-mono text-xs text-[#f0eadc] placeholder:text-[#788275] focus:border-[#eab042] focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Limpar busca"
                    className="absolute top-1/2 right-2 grid h-5 w-5 -translate-y-1/2 cursor-pointer place-items-center text-[#8f998a] hover:text-[#f0eadc]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {modes.length > 2 && (
                <div role="group" aria-label="Filtrar por modo" className="flex flex-wrap gap-1.5">
                  {modes.map((mode) => {
                    const isSelected = activeMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setActiveMode(mode)}
                        className={`cursor-pointer border px-2.5 py-1.5 font-mono text-[11px] font-bold transition ${
                          isSelected
                            ? 'border-[#eab042] bg-[#241d0c] text-[#eab042]'
                            : 'border-[#272d26] bg-[#0f120f] text-[#959f90] hover:border-[#3e483c] hover:text-[#dfd9cb]'
                        }`}
                      >
                        {mode}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {filteredGames.map((game) => {
              const accent = ACCENT_STYLES[game.accent] || ACCENT_STYLES.amber;
              const status = STATUS_LABELS[game.status] || STATUS_LABELS.ativo;
              const isUpcoming = game.status === 'em-breve' || !game.href;

              return (
                <article
                  key={game.slug}
                  className={`${ui.bracketBox} flex flex-col justify-between gap-5 p-5 transition ${accent.borderHover}`}
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] font-bold">
                      <span className={`border px-2 py-0.5 ${accent.badge}`}>
                        {game.code} {'//'} {game.subtitle}
                      </span>
                      <span className={`border px-2 py-0.5 ${status.cls}`}>
                        {status.text}
                      </span>
                    </div>

                    <div>
                      <h3 className="font-mono text-lg font-black text-[#f0eadc]">
                        {game.name}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-[#adb6a9]">
                        {game.description}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#959f90]">
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-[#62c370]" aria-hidden="true" />
                        {game.players}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Terminal className="h-3.5 w-3.5 text-[#53b0be]" aria-hidden="true" />
                        {game.genre}
                      </span>
                    </div>

                    {game.tags?.length > 0 && (
                      <ul className="flex flex-wrap gap-1.5 pt-1">
                        {game.tags.map((tag) => (
                          <li
                            key={tag}
                            className="border border-[#262d25] bg-[#0b0e0b] px-2 py-0.5 font-mono text-[10.5px] text-[#9ca698]"
                          >
                            {tag}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="pt-1">
                    {isUpcoming ? (
                      <span className="inline-flex min-h-[44px] w-full items-center justify-center border border-[#2c332b] bg-[#0c0f0c] font-mono text-xs font-bold uppercase text-[#788275]">
                        EM DESENVOLVIMENTO
                      </span>
                    ) : (
                      <Link
                        to={game.href}
                        className={`${ui.cutBtn} inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5 font-mono text-xs font-black uppercase tracking-wider transition ${accent.btn}`}
                      >
                        <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        <span>ABRIR JOGO</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}

            <article className="flex flex-col justify-between gap-4 border border-dashed border-[#2d352c] bg-[#0a0d0a]/80 p-5">
              <div className="space-y-2.5">
                <span className="inline-block border border-[#2f382e] bg-[#121612] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[#8f998a]">
                  PRÓXIMO SLOT {'//'} EM PRODUÇÃO
                </span>
                <h3 className="font-mono text-lg font-black text-[#c7cfc3]">
                  Novos projetos chegando
                </h3>
                <p className="text-xs leading-relaxed text-[#8f998a]">
                  Este espaço funciona como um site separado do portfólio para
                  protótipos jogáveis no navegador, jogos de tabuleiro digitais e
                  novas experiências multiplayer.
                </p>
              </div>
              <div className="border-t border-[#222821] pt-3 font-mono text-[11px] text-[#62c370]">
                ● Mesma conta unificada para todos os jogos futuros
              </div>
            </article>
          </div>

          {filteredGames.length === 0 && (
            <div className="border border-dashed border-[#343d33] bg-[#0b0e0b] p-6 text-center font-mono text-xs text-[#959f90]">
              Nenhum jogo encontrado para &ldquo;{query}&rdquo;.
            </div>
          )}
        </section>

        <section
          aria-labelledby="arcade-account-title"
          className={`${ui.bracketBoxGreen} flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center`}
        >
          <div className="space-y-1">
            <h2
              id="arcade-account-title"
              className="font-mono text-sm font-black uppercase tracking-wider text-[#62c370]"
            >
              {user
                ? `OPERADOR AUTENTICADO: ${profile?.nickname || user.email}`
                : 'CONTA UNIFICADA DE JOGADOR'}
            </h2>
            <p className="text-xs leading-relaxed text-[#adb6a9]">
              {user
                ? 'Seu codinome e cor da guilda estão sincronizados para criar e entrar em salas multiplayer.'
                : 'Jogue offline sem cadastro ou crie uma conta rápida para salvar seu codinome, cor da guilda e disputar partidas multiplayer online.'}
            </p>
          </div>
          <Link
            to="/login"
            className={`${ui.cutBtn} inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 bg-[#62c370] px-4 py-2 font-mono text-xs font-black uppercase tracking-wider text-[#090b09] transition hover:bg-[#77d484]`}
          >
            <User className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{user ? 'EDITAR PERFIL' : 'ENTRAR / CADASTRAR'}</span>
          </Link>
        </section>
      </main>

      <footer className="border-t border-[#222821] bg-[#080a08]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-5 font-mono text-[11px] text-[#8f998a] sm:flex-row sm:px-6">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 bg-[#eab042]" aria-hidden="true" />
            <span>AK {'//'} ARCADE — ÁREA INDEPENDENTE DE JOGOS</span>
          </div>
          <div className="flex items-center gap-4">
            <Link to="/login" className="transition hover:text-[#eab042]">
              Conta de Jogador
            </Link>
            <a href={PORTFOLIO_URL} className="transition hover:text-[#dfd9cb]">
              ← Voltar ao Portfólio
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
