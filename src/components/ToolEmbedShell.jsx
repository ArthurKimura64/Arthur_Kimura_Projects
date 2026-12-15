"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ExternalLink, Loader2 } from "lucide-react";

export default function ToolEmbedShell({ title, category, src }) {
  const iframeRef = useRef(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    const handleLoad = () => {
      setLoaded(true);
      try {
        iframe.contentWindow?.focus();
      } catch {}
    };

    iframe.addEventListener("load", handleLoad);
    try {
      if (iframe.contentDocument?.readyState === "complete") handleLoad();
    } catch {}

    return () => iframe.removeEventListener("load", handleLoad);
  }, []);

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-surface text-ink">
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-outline bg-panel px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/ferramentas/"
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:bg-panel-alt hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Ferramentas</span>
          </Link>

          <span className="h-4 w-px bg-outline" aria-hidden="true" />

          <h1 className="truncate font-display text-sm font-semibold text-ink">
            {title}
          </h1>

          {category && (
            <span className="hidden rounded-full bg-panel-alt px-2.5 py-0.5 font-mono text-[11px] text-ink-muted sm:inline-block">
              {category}
            </span>
          )}
        </div>

        <a
          href={src}
          target="_blank"
          rel="noreferrer"
          title="Abrir ferramenta em tela cheia numa nova aba"
          className="inline-flex items-center gap-1.5 rounded-full border border-outline bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-outline-strong hover:bg-panel-alt hover:text-ink"
        >
          <span className="hidden sm:inline">Abrir isolado</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </header>

      <div className="relative flex-1 bg-[#090d16]">
        {!loaded && (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-surface/95"
          >
            <Loader2
              className="h-6 w-6 animate-spin text-brand"
              aria-hidden="true"
            />
            <p className="text-xs font-medium text-ink-muted">
              Carregando {title}...
            </p>
          </div>
        )}

        <iframe
          ref={iframeRef}
          src={src}
          title={title}
          onPointerDown={() => {
            try {
              iframeRef.current?.contentWindow?.focus();
            } catch {}
          }}
          allow="clipboard-read; clipboard-write"
          className="h-full w-full border-0"
        />
      </div>
    </div>
  );
}