import Link from "next/link";
import { ArrowUp } from "lucide-react";

export default function SiteFooter() {
  return (
    <footer className="border-t border-outline bg-surface">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-ink-muted sm:flex-row sm:px-8">
        <div className="flex items-center gap-2.5">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-panel-alt font-display text-xs font-bold text-ink">
            ak
          </span>
          <span>Feito por Arthur Kimura</span>
        </div>

        <div className="flex items-center gap-5">
          <Link
            href="/ferramentas/"
            className="transition-colors hover:text-ink"
          >
            Ferramentas
          </Link>
          <a
            href="#inicio"
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-colors hover:bg-panel-alt hover:text-ink"
          >
            <span>Topo</span>
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </footer>
  );
}
