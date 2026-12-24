import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, Gamepad2, Menu, X } from 'lucide-react';
import { GAMES_URL } from '../data/profile.js';
import ThemeToggle from './ThemeToggle.jsx';

const NAV_LINKS = [
  { href: '/#projetos', hash: '#projetos', label: 'Projetos' },
  { href: '/#trajetoria', hash: '#trajetoria', label: 'Trajetória' },
  { href: '/#habilidades', hash: '#habilidades', label: 'Habilidades' },
];

export default function SiteHeader() {
  const location = useLocation();
  const isTools = location.pathname.startsWith('/ferramentas');
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;

    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };

    const onPointerDown = (e) => {
      if (headerRef.current && !headerRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [menuOpen]);

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 border-b border-outline bg-surface/85 backdrop-blur-md"
    >
      <a
        href="#conteudo-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-brand focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-brand-ink focus:shadow-md"
      >
        Pular para o conteúdo
      </a>

      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link
          to="/"
          aria-label="Arthur Issao Kimura, página inicial"
          className="flex items-center gap-2.5 rounded-full py-1 pr-2 font-display text-lg font-bold tracking-tight text-ink transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
        >
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-brand text-sm font-bold text-brand-ink shadow-xs">
            ak
          </span>
          <span className="hidden sm:inline">Arthur Kimura</span>
        </Link>

        <nav
          aria-label="Navegação principal"
          className="flex items-center gap-1 sm:gap-1.5"
        >
          <div className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map((item) => {
              const active = location.pathname === '/' && location.hash === item.hash;
              return (
                <Link
                  key={item.href}
                  to={item.href}
                  className={`rounded-full px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-brand-soft text-brand'
                      : 'text-ink-muted hover:bg-panel-alt hover:text-ink'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>

          <Link
            to="/ferramentas"
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${
              isTools
                ? 'bg-brand-soft text-brand'
                : 'border border-outline bg-panel text-ink hover:border-outline-strong hover:bg-panel-alt'
            }`}
          >
            <span>Ferramentas</span>
          </Link>

          <a
            href={GAMES_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-50/70 px-3.5 py-2 text-sm font-medium text-amber-800 transition-colors hover:border-amber-500/60 hover:bg-amber-100/80 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
          >
            <Gamepad2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Jogos</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>

          <div className="ml-1">
            <ThemeToggle />
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-menu"
            aria-label={menuOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
            className="ml-0.5 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-outline bg-panel text-ink-muted transition-colors hover:bg-panel-alt hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:hidden"
          >
            {menuOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </nav>
      </div>

      {menuOpen && (
        <nav
          id="mobile-nav-menu"
          aria-label="Navegação mobile"
          className="border-t border-outline bg-panel px-5 py-3 shadow-md md:hidden"
        >
          <ul className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => (
              <li key={item.href}>
                <Link
                  to={item.href}
                  onClick={() => setMenuOpen(false)}
                  className="block rounded-xl px-3.5 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:bg-panel-alt hover:text-ink"
                >
                  {item.label}
                </Link>
              </li>
            ))}
            <li>
              <Link
                to="/ferramentas"
                onClick={() => setMenuOpen(false)}
                className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  isTools
                    ? 'bg-brand-soft text-brand'
                    : 'text-ink hover:bg-panel-alt'
                }`}
              >
                <span>Catálogo de Ferramentas</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </li>
            <li>
              <a
                href={GAMES_URL}
                target="_blank"
                rel="noreferrer"
                onClick={() => setMenuOpen(false)}
                className="flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium text-amber-800 transition-colors hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-500/10"
              >
                <span className="inline-flex items-center gap-2">
                  <Gamepad2 className="h-4 w-4" aria-hidden="true" />
                  <span>Área de Jogos (Arcade)</span>
                </span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </a>
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
}
