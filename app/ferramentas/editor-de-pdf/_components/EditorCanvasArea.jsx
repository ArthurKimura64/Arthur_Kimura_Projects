"use client";

import { FileUp, Image as ImageIcon, LayoutGrid, LayoutTemplate, Plus, StickyNote, Type, X } from "lucide-react";

export default function EditorCanvasArea() {
  return (
    <div className="editor-center-col">
      <main className="viewport-wrap" id="viewportWrap" aria-label="Área de edição da folha">
        <div className="ruler-corner" aria-hidden="true">mm</div>
        <canvas id="rulerH" aria-hidden="true" />
        <canvas id="rulerV" aria-hidden="true" />
        <div id="rulerCursorH" className="ruler-cursor-h" aria-hidden="true" />
        <div id="rulerCursorV" className="ruler-cursor-v" aria-hidden="true" />

        {/* Banner persistente de modo ativo (Crop, Pincel, Ordem Tab, Lens OCR) */}
        <div
          id="activeModeBanner"
          className="active-mode-banner hidden"
          role="status"
          aria-live="polite"
        >
          <span id="activeModeDot" className="active-mode-dot" aria-hidden="true" />
          <div className="active-mode-copy">
            <strong id="activeModeTitle" className="active-mode-title">Modo ativo</strong>
            <span id="activeModeDesc" className="active-mode-desc" />
          </div>
          <button
            id="btnActiveModeSecondary"
            type="button"
            className="btn btn-o hidden h-6! rounded-full! px-2.5! text-[11px]"
          >
            Ação
          </button>
          <button
            id="btnExitActiveMode"
            type="button"
            className="btn btn-p h-6! rounded-full! px-2.5! text-[11px]"
            title="Sair do modo atual (Esc)"
          >
            <span>Concluir</span>
            <X className="ic ic-xs" aria-hidden="true" />
          </button>
        </div>

        <div id="viewport" className="viewport">
          <div className="canvas-arena">
            <div id="stageWrap" className="stage-wrap">
              <div id="stage">
                <div id="bgImgLayer" />
                <div id="gridOverlay" />
                <div id="marginOverlay" className="hidden" />
                <div id="elementsLayer" />
                <div id="inlineEditorBg" className="hidden" aria-hidden="true" />
                <div
                  id="inlineEditor"
                  className="hidden"
                  contentEditable
                  suppressContentEditableWarning
                  spellCheck={false}
                  role="textbox"
                  aria-multiline="true"
                  aria-label="Editor de texto inline"
                />
              </div>
              <div id="manualGuidesLayer" />
              <div id="pdfTextOverlayLayer" />
              <div id="anchorsLayer" />
              <div id="selectionLayer" />
              <div id="guidesLayer" />
              <div id="measureLayer" />
            </div>
          </div>
        </div>

        {/* Guia inicial discreto quando o documento está totalmente em branco */}
        <div
          id="emptyCanvasGuide"
          className="empty-canvas-guide hidden"
          role="region"
          aria-label="Começar documento"
        >
          <div className="empty-guide-card">
            <div className="empty-guide-hd">
              <div>
                <strong className="empty-guide-title">Comece seu documento</strong>
                <p className="empty-guide-sub">Escolha um atalho abaixo ou solte um PDF/imagem na folha</p>
              </div>
              <button
                id="emptyBtnDismiss"
                type="button"
                className="gs-icon-btn h-7! w-7!"
                title="Ocultar guia e começar em branco"
                aria-label="Ocultar guia inicial"
              >
                <X className="ic ic-xs" aria-hidden="true" />
              </button>
            </div>
            <div className="empty-guide-actions">
              <button id="emptyBtnText" type="button" className="empty-guide-btn">
                <Type className="ic" aria-hidden="true" />
                <span>Inserir Texto</span>
              </button>
              <button id="emptyBtnPdf" type="button" className="empty-guide-btn">
                <FileUp className="ic" aria-hidden="true" />
                <span>Importar PDF</span>
              </button>
              <button id="emptyBtnTemplates" type="button" className="empty-guide-btn">
                <LayoutTemplate className="ic" aria-hidden="true" />
                <span>Usar Modelo</span>
              </button>
              <button id="emptyBtnImg" type="button" className="empty-guide-btn">
                <ImageIcon className="ic" aria-hidden="true" />
                <span>Inserir Imagem</span>
              </button>
            </div>
          </div>
        </div>

        {/* Modo Grade de Páginas (estilo Google Slides) */}
        <section
          id="pageGridOverlay"
          className="page-grid-overlay hidden"
          aria-label="Visualização em grade de páginas"
        >
          <header className="pg-grid-hd">
            <div className="group">
              <LayoutGrid className="ic text-[var(--ac)]" aria-hidden="true" />
              <strong className="pg-grid-title">Visão em Grade</strong>
              <span id="pageGridCount" className="save-tag-pill">1 página</span>
              <span className="lbl hide-md">Arraste os cartões para reordenar ou dê duplo clique para editar</span>
            </div>
            <div className="group">
              <select
                id="selGridCols"
                className="sel"
                style={{ width: 108, height: 30 }}
                aria-label="Tamanho da grade"
                defaultValue="4"
              >
                <option value="3">Grande (3)</option>
                <option value="4">Médio (4)</option>
                <option value="5">Compacto (5)</option>
              </select>
              <button
                id="btnGridAddPage"
                type="button"
                className="btn btn-o rounded-full! px-3.5!"
              >
                <Plus className="ic" aria-hidden="true" />
                <span>Nova página</span>
              </button>
              <button
                id="btnClosePageGrid"
                type="button"
                className="btn btn-p rounded-full! px-4!"
              >
                <span>Voltar ao editor</span>
              </button>
            </div>
          </header>
          <div id="pageGridCards" className="pg-grid-cards" />
        </section>
      </main>

      {/* Notas do Apresentador (recolhível no rodapé, igual ao Google Slides) */}
      <section
        id="speakerNotesDock"
        className="speaker-notes-dock hidden"
        aria-label="Notas do apresentador"
      >
        <header className="notes-hd">
          <div className="group">
            <StickyNote className="ic ic-xs text-[var(--ac)]" aria-hidden="true" />
            <strong id="speakerNotesTitle" className="notes-title">
              Notas do apresentador — Página 1
            </strong>
            <span className="lbl hide-sm">Visível na apresentação com a tecla N</span>
          </div>
          <button
            id="btnCloseNotes"
            type="button"
            className="gs-icon-btn h-6! w-6!"
            title="Ocultar notas"
            aria-label="Ocultar notas do apresentador"
          >
            <X className="ic ic-xs" aria-hidden="true" />
          </button>
        </header>
        <textarea
          id="speakerNotesInput"
          className="notes-textarea"
          rows={3}
          placeholder="Clique para adicionar anotações pessoais para este slide ou página..."
          aria-label="Texto das notas do apresentador"
        />
      </section>
    </div>
  );
}
