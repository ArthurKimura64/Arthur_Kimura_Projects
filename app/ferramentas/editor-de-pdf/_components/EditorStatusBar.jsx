"use client";

import { Hand, LayoutGrid, Minus, PanelLeft, PanelRight, Plus, StickyNote } from "lucide-react";

export default function EditorStatusBar() {
  return (
    <footer className="statusbar" id="statusBar">
      <div className="group">
        <button
          id="btnTogglePages"
          type="button"
          className="btn btn-ic status-btn active"
          title="Mostrar/ocultar painel de páginas"
          aria-label="Alternar painel de páginas"
        >
          <PanelLeft className="ic" aria-hidden="true" />
        </button>

        <button
          id="btnPageGridView"
          type="button"
          className="btn status-btn"
          title="Visualização em grade de páginas"
          aria-label="Modo grade de páginas"
        >
          <LayoutGrid className="ic ic-xs" aria-hidden="true" />
          <span className="hide-sm">Grade</span>
        </button>

        <button
          id="btnToggleNotes"
          type="button"
          className="btn status-btn"
          title="Mostrar/ocultar notas do apresentador"
          aria-label="Notas do apresentador"
        >
          <StickyNote className="ic ic-xs" aria-hidden="true" />
          <span className="hide-sm">Notas</span>
        </button>

        <div className="sep" role="separator" />

        <span id="statusPageInfo" className="status-pill">Pág. 1 / 1</span>
        <span id="statusSelInfo" className="status-pill">Nenhum selecionado</span>
        <button
          id="statusMergePill"
          type="button"
          className="btn status-btn status-merge hidden"
          title="Clique para abrir a Mala Direta CSV"
        >
          CSV: Reg. 1/1
        </button>
        <span id="statusCursorInfo" className="status-pill status-mono">
          X: 0.0 mm • Y: 0.0 mm
        </span>
      </div>

      <div className="group">
        <button
          id="toolPan"
          type="button"
          className="btn btn-ic status-btn"
          title="Mover folha / Mão (H ou segure Espaço)"
          aria-label="Mover folha"
        >
          <Hand className="ic ic-xs" aria-hidden="true" />
        </button>

        <div className="sep" role="separator" />

        <button
          id="btnZoomOut"
          type="button"
          className="btn btn-ic status-btn"
          title="Diminuir zoom (Ctrl+-)"
          aria-label="Diminuir zoom"
        >
          <Minus className="ic" aria-hidden="true" />
        </button>
        <select
          id="selZoom"
          className="sel status-zoom"
          aria-label="Nível de zoom"
          defaultValue="1"
        >
          <option value="0.25">25%</option>
          <option value="0.5">50%</option>
          <option value="0.75">75%</option>
          <option value="1">100%</option>
          <option value="1.25">125%</option>
          <option value="1.5">150%</option>
          <option value="2">200%</option>
          <option value="3">300%</option>
          <option value="4">400%</option>
        </select>
        <button
          id="btnZoomIn"
          type="button"
          className="btn btn-ic status-btn"
          title="Aumentar zoom (Ctrl++)"
          aria-label="Aumentar zoom"
        >
          <Plus className="ic" aria-hidden="true" />
        </button>
        <button
          id="btnZoomFit"
          type="button"
          className="btn status-btn"
          title="Ajustar folha na tela (Ctrl+0 ou botão do meio)"
        >
          Ajustar
        </button>

        <div className="sep" role="separator" />

        <button
          id="btnToggleInspector"
          type="button"
          className="btn btn-ic status-btn active"
          title="Mostrar/ocultar opções de formatação (Alt+F)"
          aria-label="Alternar painel de formatação"
        >
          <PanelRight className="ic" aria-hidden="true" />
        </button>
      </div>
    </footer>
  );
}
