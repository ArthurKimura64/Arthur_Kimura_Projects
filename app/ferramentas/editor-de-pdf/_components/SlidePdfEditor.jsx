"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import "../editor.css";
import EditorTopbar from "./EditorTopbar";
import EditorToolbar from "./EditorToolbar";
import EditorPagesSidebar from "./EditorPagesSidebar";
import EditorCanvasArea from "./EditorCanvasArea";
import EditorStatusBar from "./EditorStatusBar";
import EditorInspector from "./EditorInspector";

const EditorOverlays = dynamic(() => import("./EditorOverlays"), { ssr: false });

const ENGINE_VER = "8.1";

const ENGINE_SCRIPTS = [
  { id: "sp-core-context", src: `/app/ferramentas/editor-de-pdf/js/core/context.js?v=${ENGINE_VER}` },
  { id: "sp-core-constants", src: `/app/ferramentas/editor-de-pdf/js/core/constants.js?v=${ENGINE_VER}` },
  { id: "sp-core-utils", src: `/app/ferramentas/editor-de-pdf/js/core/utils.js?v=${ENGINE_VER}` },
  { id: "sp-core-state", src: `/app/ferramentas/editor-de-pdf/js/core/state.js?v=${ENGINE_VER}` },
  { id: "sp-model-table-model", src: `/app/ferramentas/editor-de-pdf/js/model/table-model.js?v=${ENGINE_VER}` },
  { id: "sp-model-connector-model", src: `/app/ferramentas/editor-de-pdf/js/model/connector-model.js?v=${ENGINE_VER}` },
  { id: "sp-model-document-model", src: `/app/ferramentas/editor-de-pdf/js/model/document-model.js?v=${ENGINE_VER}` },
  { id: "sp-model-rich-text", src: `/app/ferramentas/editor-de-pdf/js/model/rich-text.js?v=${ENGINE_VER}` },
  { id: "sp-model-csv-merge", src: `/app/ferramentas/editor-de-pdf/js/model/csv-merge.js?v=${ENGINE_VER}` },
  { id: "sp-services-storage", src: `/app/ferramentas/editor-de-pdf/js/services/storage.js?v=${ENGINE_VER}` },
  { id: "sp-services-fonts", src: `/app/ferramentas/editor-de-pdf/js/services/fonts.js?v=${ENGINE_VER}` },
  { id: "sp-services-font-symbols", src: `/app/ferramentas/editor-de-pdf/js/services/font-symbols.js?v=${ENGINE_VER}` },
  { id: "sp-services-zip-pack", src: `/app/ferramentas/editor-de-pdf/js/services/zip-pack.js?v=${ENGINE_VER}` },
  { id: "sp-model-templates", src: `/app/ferramentas/editor-de-pdf/js/model/templates.js?v=${ENGINE_VER}` },
  { id: "sp-engine-geometry", src: `/app/ferramentas/editor-de-pdf/js/engine/geometry.js?v=${ENGINE_VER}` },
  { id: "sp-render-element-renderer", src: `/app/ferramentas/editor-de-pdf/js/render/element-renderer.js?v=${ENGINE_VER}` },
  { id: "sp-render-inline-editor", src: `/app/ferramentas/editor-de-pdf/js/render/inline-editor.js?v=${ENGINE_VER}` },
  { id: "sp-render-stage-renderer", src: `/app/ferramentas/editor-de-pdf/js/render/stage-renderer.js?v=${ENGINE_VER}` },
  { id: "sp-render-sidebar-renderer", src: `/app/ferramentas/editor-de-pdf/js/render/sidebar-renderer.js?v=${ENGINE_VER}` },
  { id: "sp-render-inspector-sync", src: `/app/ferramentas/editor-de-pdf/js/render/inspector-sync.js?v=${ENGINE_VER}` },
  { id: "sp-render-index", src: `/app/ferramentas/editor-de-pdf/js/render/index.js?v=${ENGINE_VER}` },
  { id: "sp-engine-pointer", src: `/app/ferramentas/editor-de-pdf/js/engine/pointer.js?v=${ENGINE_VER}` },
  { id: "sp-engine-color-picker", src: `/app/ferramentas/editor-de-pdf/js/engine/color-picker.js?v=${ENGINE_VER}` },
  { id: "sp-engine-presentation", src: `/app/ferramentas/editor-de-pdf/js/engine/presentation.js?v=${ENGINE_VER}` },
  { id: "sp-export-pdf-helpers", src: `/app/ferramentas/editor-de-pdf/js/export/pdf-helpers.js?v=${ENGINE_VER}` },
  { id: "sp-export-pdf-exporter", src: `/app/ferramentas/editor-de-pdf/js/export/pdf-exporter.js?v=${ENGINE_VER}` },
  { id: "sp-services-pdf-ocr", src: `/app/ferramentas/editor-de-pdf/js/services/pdf-ocr.js?v=${ENGINE_VER}` },
  { id: "sp-services-docs-manager", src: `/app/ferramentas/editor-de-pdf/js/services/docs-manager.js?v=${ENGINE_VER}` },
  { id: "sp-controllers-ctrl-state", src: `/app/ferramentas/editor-de-pdf/js/controllers/ctrl-state.js?v=${ENGINE_VER}` },
  { id: "sp-controllers-selection-actions", src: `/app/ferramentas/editor-de-pdf/js/controllers/selection-actions.js?v=${ENGINE_VER}` },
  { id: "sp-controllers-text-and-tools", src: `/app/ferramentas/editor-de-pdf/js/controllers/text-and-tools.js?v=${ENGINE_VER}` },
  { id: "sp-controllers-file-actions", src: `/app/ferramentas/editor-de-pdf/js/controllers/file-actions.js?v=${ENGINE_VER}` },
  { id: "sp-controllers-bindings-workspace", src: `/app/ferramentas/editor-de-pdf/js/controllers/bindings-workspace.js?v=${ENGINE_VER}` },
  { id: "sp-controllers-bindings-overlays", src: `/app/ferramentas/editor-de-pdf/js/controllers/bindings-overlays.js?v=${ENGINE_VER}` },
  { id: "sp-controllers-lifecycle", src: `/app/ferramentas/editor-de-pdf/js/controllers/lifecycle.js?v=${ENGINE_VER}` },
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

function loadScriptsParallelOrdered(items) {
  const promises = [];

  for (const { id, src } of items) {
    const cacheKey = `${id}::${src}`;
    if (scriptPromises.has(cacheKey)) {
      promises.push(scriptPromises.get(cacheKey));
      continue;
    }

    const existing = document.querySelector(`script[data-slidepdf-id="${id}"]`);
    if (existing) {
      if (existing.dataset.src === src && existing.dataset.loaded === "1") {
        promises.push(Promise.resolve());
        continue;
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
    promises.push(promise);
  }

  return Promise.all(promises);
}

export default function SlidePdfEditor() {
  const [overlaysReady, setOverlaysReady] = useState(false);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [uiState, setUiState] = useState({
    darkMode: true,
    selectionLocked: false,
  });

  const handleOverlaysReady = useCallback(() => {
    setOverlaysReady(true);
  }, []);

  useEffect(() => {
    const onUiState = (e) => {
      if (!e?.detail) return;
      setUiState((prev) => ({ ...prev, ...e.detail }));
    };
    window.addEventListener("slidepdf:ui-state", onUiState);
    return () => window.removeEventListener("slidepdf:ui-state", onUiState);
  }, []);

  useEffect(() => {
    if (!overlaysReady) return;

    let cancelled = false;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.__SLIDEPDF_NEXT_HOST__ = true;
    window.__SLIDEPDF_LOAD_VENDOR_LIBS__ = loadBundledVendorLibs;

    async function initEngine() {
      try {
        await loadScriptsParallelOrdered(ENGINE_SCRIPTS);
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
  }, [overlaysReady]);

  return (
    <div id="slidepdfRoot" className="slidepdf-app relative">
      {/* Inputs invisíveis para arquivos locais */}
      <input id="inImg" type="file" accept="image/png,image/jpeg,image/webp" multiple className="hidden" aria-hidden="true" />
      <input id="inBgImg" type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-hidden="true" />
      <input id="inJson" type="file" accept=".json,application/json" className="hidden" aria-hidden="true" />
      <input id="inFont" type="file" accept=".ttf,.otf,.woff" multiple className="hidden" aria-hidden="true" />
      <input id="inPdf" type="file" accept=".pdf,application/pdf" multiple className="hidden" aria-hidden="true" />
      <input id="inMergePdfs" type="file" accept=".pdf,application/pdf" multiple className="hidden" aria-hidden="true" />
      <input id="inReplaceImg" type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-hidden="true" />
      <input id="inCsv" type="file" accept=".csv,text/csv,text/plain" className="hidden" aria-hidden="true" />

      {/* Cabeçalho + Barra de Ferramentas em Pílula estilo Google Slides */}
      <EditorTopbar darkMode={uiState.darkMode} />
      <EditorToolbar />

      {/* Workspace amplo em 3 zonas: Filmstrip | Palco limpo | Gaveta flutuante */}
      <div className="workspace">
        <EditorPagesSidebar />
        <EditorCanvasArea />
        <EditorInspector selectionLocked={uiState.selectionLocked} />
      </div>

      <EditorStatusBar />
      <EditorOverlays onReady={handleOverlaysReady} />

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
