"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import "../../../app/ferramentas/editor-de-pdf/editor.css";
import EditorTopbar from "./EditorTopbar";
import EditorToolbar from "./EditorToolbar";
import EditorPagesSidebar from "./EditorPagesSidebar";
import EditorCanvasArea from "./EditorCanvasArea";
import EditorStatusBar from "./EditorStatusBar";
import EditorInspector from "./EditorInspector";
import EditorOverlays from "./EditorOverlays";

const EXTERNAL_SCRIPTS = [
  {
    id: "sp-pdf-lib",
    src: "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js",
  },
  {
    id: "sp-fontkit",
    src: "https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js",
  },
  {
    id: "sp-pako",
    src: "https://cdn.jsdelivr.net/npm/pako@2.1.0/dist/pako.min.js",
  },
];

const ENGINE_VER = "6.1";

const ENGINE_SCRIPTS = [
  { id: "sp-config", src: `/ferramentas/editor-de-pdf/js/config.js?v=${ENGINE_VER}` },
  { id: "sp-storage", src: `/ferramentas/editor-de-pdf/js/storage.js?v=${ENGINE_VER}` },
  { id: "sp-fonts", src: `/ferramentas/editor-de-pdf/js/fonts.js?v=${ENGINE_VER}` },
  { id: "sp-templates", src: `/ferramentas/editor-de-pdf/js/templates.js?v=${ENGINE_VER}` },
  { id: "sp-geometry", src: `/ferramentas/editor-de-pdf/js/geometry.js?v=${ENGINE_VER}` },
  { id: "sp-render", src: `/ferramentas/editor-de-pdf/js/render.js?v=${ENGINE_VER}` },
  { id: "sp-pointer", src: `/ferramentas/editor-de-pdf/js/pointer.js?v=${ENGINE_VER}` },
  { id: "sp-exporter", src: `/ferramentas/editor-de-pdf/js/pdf-exporter.js?v=${ENGINE_VER}` },
  { id: "sp-ocr", src: `/ferramentas/editor-de-pdf/js/pdf-ocr.js?v=${ENGINE_VER}` },
  { id: "sp-docs", src: `/ferramentas/editor-de-pdf/js/docs-manager.js?v=${ENGINE_VER}` },
  { id: "sp-app", src: `/ferramentas/editor-de-pdf/js/app.js?v=${ENGINE_VER}` },
];

const scriptPromises = new Map();

function loadScriptOnce({ id, src }) {
  const cacheKey = `${id}::${src}`;
  if (scriptPromises.has(cacheKey)) return scriptPromises.get(cacheKey);

  const existing = document.querySelector(`script[data-slidepdf-id="${id}"]`);
  if (existing) {
    if (existing.dataset.src === src && existing.dataset.loaded === "1") {
      return Promise.resolve();
    }
    if (existing.dataset.src !== src) {
      existing.remove();
    }
  }

  const current = document.querySelector(`script[data-slidepdf-id="${id}"]`);
  const promise = new Promise((resolve, reject) => {
    const sc = current || document.createElement("script");
    if (!current) {
      sc.src = src;
      sc.async = false;
      sc.dataset.slidepdfId = id;
      sc.dataset.src = src;
    }

    const onLoad = () => {
      sc.dataset.loaded = "1";
      resolve();
    };
    const onError = () => {
      scriptPromises.delete(cacheKey);
      if (!current) sc.remove();
      reject(new Error(`Falha ao carregar script: ${src}`));
    };

    sc.addEventListener("load", onLoad, { once: true });
    sc.addEventListener("error", onError, { once: true });
    if (!current) document.head.appendChild(sc);
  });

  scriptPromises.set(cacheKey, promise);
  return promise;
}

export default function SlidePdfEditor() {
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.__SLIDEPDF_NEXT_HOST__ = true;

    async function initEngine() {
      try {
        for (const item of EXTERNAL_SCRIPTS) {
          if (cancelled) return;
          await loadScriptOnce(item);
        }
        for (const item of ENGINE_SCRIPTS) {
          if (cancelled) return;
          await loadScriptOnce(item);
        }

        if (cancelled) return;
        if (typeof window.SlidePDF?.mount === "function") {
          await window.SlidePDF.mount();
        }
        if (!cancelled) setReady(true);
      } catch (err) {
        if (!cancelled) {
          console.error(err);
          setLoadError(err?.message || "Erro ao inicializar o editor.");
        }
      }
    }

    initEngine();

    return () => {
      cancelled = true;
      document.body.style.overflow = prevOverflow;
      window.SlidePDF?.unmount?.();
    };
  }, []);

  return (
    <div id="slidepdfRoot" className="slidepdf-app relative">
      {/* Inputs invisíveis para arquivos locais */}
      <input id="inImg" type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-hidden="true" />
      <input id="inBgImg" type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-hidden="true" />
      <input id="inJson" type="file" accept=".json,application/json" className="hidden" aria-hidden="true" />
      <input id="inFont" type="file" accept=".ttf,.otf,.woff" multiple className="hidden" aria-hidden="true" />
      <input id="inPdf" type="file" accept=".pdf,application/pdf" multiple className="hidden" aria-hidden="true" />
      <input id="inMergePdfs" type="file" accept=".pdf,application/pdf" multiple className="hidden" aria-hidden="true" />
      <input id="inReplaceImg" type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-hidden="true" />
      <input id="inCsv" type="file" accept=".csv,text/csv,text/plain" className="hidden" aria-hidden="true" />

      {/* Cabeçalho + Barra de Ferramentas em Pílula estilo Google Slides */}
      <EditorTopbar />
      <EditorToolbar />

      {/* Workspace amplo em 3 zonas: Filmstrip | Palco limpo | Gaveta flutuante */}
      <div className="workspace">
        <EditorPagesSidebar />
        <EditorCanvasArea />
        <EditorInspector />
      </div>

      <EditorStatusBar />
      <EditorOverlays />

      {/* Tela de carregamento limpa */}
      {!ready && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-[150] flex flex-col items-center justify-center gap-3 bg-[var(--bg)]/95 backdrop-blur-xs"
        >
          {loadError ? (
            <div className="max-w-md rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 text-center shadow-lg">
              <p className="text-sm font-semibold text-[var(--danger)]">
                Não foi possível carregar o editor
              </p>
              <p className="mt-1 text-xs text-[var(--muted)]">{loadError}</p>
            </div>
          ) : (
            <>
              <Loader2 className="h-7 w-7 animate-spin text-[var(--ac)]" aria-hidden="true" />
              <p className="text-xs font-medium text-[var(--muted)]">
                Abrindo SlidePDF Studio...
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
