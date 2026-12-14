"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import ThemeToggle from "./ThemeToggle";

export default function SiteHeader() {
  const pathname = usePathname();
  const isTools = pathname?.startsWith("/ferramentas");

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
          <Link
            href="/#projetos"
            className="rounded-full px-3 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-panel-alt hover:text-ink"
          >
            Projetos
          </Link>
          <Link
            href="/#trajetoria"
            className="hidden rounded-full px-3 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-panel-alt hover:text-ink md:inline-flex"
          >
            Trajetória
          </Link>
          <Link
            href="/#habilidades"
            className="hidden rounded-full px-3 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-panel-alt hover:text-ink sm:inline-flex"
          >
            Habilidades
          </Link>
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
        </nav>
      </div>
    </header>
  );
}
