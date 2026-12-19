"use client";

import { Copy, Lock, Pencil, Trash2, Unlock, X } from "lucide-react";
import InspectorPageTab from "./inspector/InspectorPageTab";
import InspectorPositionSection from "./inspector/InspectorPositionSection";
import InspectorMediaSections from "./inspector/InspectorMediaSections";
import InspectorFieldSection from "./inspector/InspectorFieldSection";
import InspectorTypographySection from "./inspector/InspectorTypographySection";
import InspectorStyleSection from "./inspector/InspectorStyleSection";

export default function EditorInspector({ selectionLocked = false }) {
  return (
    <aside className="sidebar-r" id="inspectorSidebar" aria-label="Opções de formatação">
      <header className="gs-drawer-hd">
        <div className="min-w-0">
          <h2 id="inspectorTitle" className="gs-drawer-title">
            Opções da página
          </h2>
          <p id="inspectorSub" className="gs-drawer-sub">
            Clique em um objeto na folha para formatá-lo
          </p>
        </div>
        <button
          id="btnCloseInspector"
          type="button"
          className="gs-icon-btn h-7! w-7!"
          title="Fechar painel (Alt+F)"
          aria-label="Fechar painel de formatação"
        >
          <X className="ic" aria-hidden="true" />
        </button>
      </header>

      <div className="tab-body">
        {/* Exibido quando nenhum objeto está selecionado: configurações da página/slide */}
        <InspectorPageTab />

        {/* Exibido quando 1+ objetos estão selecionados: formatação do objeto */}
        <div id="propsPanel" className="hidden stack-8">
          <div className="gs-sel-header">
            <strong id="selBadge" className="sel-badge">1 selecionado</strong>
            <div className="seg-bar seg-bar--tight">
              <button
                id="btnEditTxt"
                type="button"
                className="btn btn-ic"
                title="Editar texto (Enter ou F2)"
                aria-label="Editar texto"
              >
                <Pencil className="ic ic-sm" aria-hidden="true" />
              </button>
              <button
                id="pLock"
                type="button"
                className="btn btn-ic"
                title={selectionLocked ? "Desbloquear" : "Bloquear"}
                aria-label={selectionLocked ? "Desbloquear" : "Bloquear"}
              >
                {selectionLocked ? (
                  <Lock className="ic ic-sm" aria-hidden="true" />
                ) : (
                  <Unlock className="ic ic-sm" aria-hidden="true" />
                )}
              </button>
              <button id="pDup" type="button" className="btn btn-ic" title="Duplicar (Ctrl+D)" aria-label="Duplicar">
                <Copy className="ic ic-sm" aria-hidden="true" />
              </button>
              <button id="pDel" type="button" className="btn btn-ic btn-d" title="Excluir (Del)" aria-label="Excluir">
                <Trash2 className="ic ic-sm" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div id="smartCombineCard" className="card card-ac hidden">
            <strong style={{ fontSize: 12 }}>Combinação Inteligente</strong>
            <span className="lbl">1 Forma + 1 Campo selecionados</span>
            <div className="grid2">
              <button id="btnFuseShapeField" type="button" className="btn btn-p" style={{ fontSize: 11 }}>
                Fundir Forma
              </button>
              <button id="btnFitGroup" type="button" className="btn btn-o" style={{ fontSize: 11 }}>
                Encaixar+Grupo
              </button>
            </div>
          </div>

          <InspectorPositionSection />
          <InspectorTypographySection />
          <InspectorFieldSection />
          <InspectorMediaSections />
          <InspectorStyleSection />
        </div>
      </div>
    </aside>
  );
}
