"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import ThemeToggle from "./ThemeToggle";

const NAV_LINKS = [
  { href: "/#projetos", label: "Projetos" },
  { href: "/#trajetoria", label: "Trajetória" },
  { href: "/#habilidades", label: "Habilidades" },
];

export default function SiteHeader() {
  const pathname = usePathname();
  const isTools = pathname?.startsWith("/ferramentas");
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-40 border-b border-outline bg-surface/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link
          href="/"
          aria-label="Arthur Issao Kimura, página inicial"
          className="flex items-center gap-2.5 rounded-full py-1 pr-2 font-display text-lg font-bold tracking-tight text-ink transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
        >
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-brand text-sm font-bold text-white shadow-xs">
            ak
          </span>
          <span className="hidden sm:inline">Arthur Kimura</span>
        </Link>

        <nav
          aria-label="Navegação principal"
          className="flex items-center gap-1 sm:gap-1.5"
        >
          <div className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-full px-3 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-panel-alt hover:text-ink"
              >
                {item.label}
              </Link>
            ))}
          </div>
          <Link
            href="/ferramentas/"
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
              isTools
                ? "bg-brand-soft text-brand"
                : "border border-outline bg-panel text-ink hover:border-outline-strong hover:bg-panel-alt"
            }`}
          >
            <span>Ferramentas</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>

          <div className="ml-1">
            <ThemeToggle />
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-menu"
            aria-label={menuOpen ? "Fechar menu de navegação" : "Abrir menu de navegação"}
            className="ml-0.5 inline-flex h-9 w-9 items-center justify-center rounded-full border border-outline bg-panel text-ink-muted transition-colors hover:bg-panel-alt hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:hidden"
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
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className="block rounded-xl px-3.5 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:bg-panel-alt hover:text-ink"
                >
                  {item.label}
                </Link>
              </li>
            ))}
            <li>
              <Link
                href="/ferramentas/"
                onClick={() => setMenuOpen(false)}
                className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  isTools
                    ? "bg-brand-soft text-brand"
                    : "text-ink hover:bg-panel-alt"
                }`}
              >
                <span>Catálogo de Ferramentas</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
}
