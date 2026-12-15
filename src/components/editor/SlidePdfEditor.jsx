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

const ENGINE_VER = "6.6";

const ENGINE_SCRIPTS = [
  { id: "sp-config", src: `/app/ferramentas/editor-de-pdf/js/config.js?v=${ENGINE_VER}` },
  { id: "sp-rich-text", src: `/app/ferramentas/editor-de-pdf/js/rich-text.js?v=${ENGINE_VER}` },
  { id: "sp-csv-merge", src: `/app/ferramentas/editor-de-pdf/js/csv-merge.js?v=${ENGINE_VER}` },
  { id: "sp-storage", src: `/app/ferramentas/editor-de-pdf/js/storage.js?v=${ENGINE_VER}` },
  { id: "sp-fonts", src: `/app/ferramentas/editor-de-pdf/js/fonts.js?v=${ENGINE_VER}` },
  { id: "sp-font-symbols", src: `/app/ferramentas/editor-de-pdf/js/font-symbols.js?v=${ENGINE_VER}` },
  { id: "sp-zip", src: `/app/ferramentas/editor-de-pdf/js/zip-pack.js?v=${ENGINE_VER}` },
  { id: "sp-templates", src: `/app/ferramentas/editor-de-pdf/js/templates.js?v=${ENGINE_VER}` },
  { id: "sp-geometry", src: `/app/ferramentas/editor-de-pdf/js/geometry.js?v=${ENGINE_VER}` },
  { id: "sp-render", src: `/app/ferramentas/editor-de-pdf/js/render.js?v=${ENGINE_VER}` },
  { id: "sp-pointer", src: `/app/ferramentas/editor-de-pdf/js/pointer.js?v=${ENGINE_VER}` },
  { id: "sp-color-picker", src: `/app/ferramentas/editor-de-pdf/js/color-picker.js?v=${ENGINE_VER}` },
  { id: "sp-presentation", src: `/app/ferramentas/editor-de-pdf/js/presentation.js?v=${ENGINE_VER}` },
  { id: "sp-exporter", src: `/app/ferramentas/editor-de-pdf/js/pdf-exporter.js?v=${ENGINE_VER}` },
  { id: "sp-ocr", src: `/app/ferramentas/editor-de-pdf/js/pdf-ocr.js?v=${ENGINE_VER}` },
  { id: "sp-docs", src: `/app/ferramentas/editor-de-pdf/js/docs-manager.js?v=${ENGINE_VER}` },
  { id: "sp-app", src: `/app/ferramentas/editor-de-pdf/js/app.js?v=${ENGINE_VER}` },
];

const scriptPromises = new Map();
let vendorLibsPromise = null;

function loadBundledVendorLibs() {
  if (window.PDFLib && window.fontkit && window.pako) {
    return Promise.resolve();
  }
  if (!vendorLibsPromise) {
    vendorLibsPromise = Promise.all([
      import("pdf-lib"),
      import("@pdf-lib/fontkit"),
      import("pako"),
    ])
      .then(([pdfLibMod, fontkitMod, pakoMod]) => {
        window.PDFLib = pdfLibMod;
        window.fontkit = fontkitMod.default || fontkitMod;
        window.pako = pakoMod.default || pakoMod;
      })
      .catch((err) => {
        vendorLibsPromise = null;
        throw err;
      });
  }
  return vendorLibsPromise;
}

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
        await loadBundledVendorLibs();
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
          className="fixed inset-0 z-150 flex flex-col items-center justify-center gap-3 bg-(--bg)/95 backdrop-blur-xs"
        >
          {loadError ? (
            <div className="max-w-md rounded-2xl border border-(--border) bg-(--panel) p-6 text-center shadow-lg">
              <p className="text-sm font-semibold text-(--danger)">
                Não foi possível carregar o editor
              </p>
              <p className="mt-1 text-xs text-(--muted)">{loadError}</p>
            </div>
          ) : (
            <>
              <Loader2 className="h-7 w-7 animate-spin text-(--ac)" aria-hidden="true" />
              <p className="text-xs font-medium text-(--muted)">
                Abrindo SlidePDF Studio...
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
