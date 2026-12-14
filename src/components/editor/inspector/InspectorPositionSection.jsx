"use client";

import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  FlipHorizontal2,
  FlipVertical2,
  LayoutGrid,
  MoveHorizontal,
  MoveVertical,
} from "lucide-react";

export default function InspectorPositionSection() {
  return (
    <details className="sec" open>
      <summary className="sec-t">
        <span>Posição &amp; Tamanho (mm)</span>
      </summary>
      <div className="sec-bd">
        <div className="grid2">
          <div className="fld">
            <label htmlFor="pX" className="lbl scrub" data-scrub="x">X (mm)</label>
            <input id="pX" type="number" step="0.5" className="inp" />
          </div>
          <div className="fld">
            <label htmlFor="pY" className="lbl scrub" data-scrub="y">Y (mm)</label>
            <input id="pY" type="number" step="0.5" className="inp" />
          </div>
          <div className="fld">
            <label htmlFor="pW" className="lbl scrub" data-scrub="w">Larg (mm)</label>
            <input id="pW" type="number" step="0.5" min="1" className="inp" />
          </div>
          <div className="fld">
            <label htmlFor="pH" className="lbl scrub" data-scrub="h">Alt (mm)</label>
            <input id="pH" type="number" step="0.5" min="1" className="inp" />
          </div>
          <div className="fld">
            <label htmlFor="pRot" className="lbl scrub" data-scrub="rotation">Rotação (°)</label>
            <input id="pRot" type="number" step="1" className="inp" />
          </div>
          <div className="fld">
            <label htmlFor="pOp" className="lbl scrub" data-scrub="opacity">Opacidade %</label>
            <input id="pOp" type="number" min="0" max="100" step="5" className="inp" />
          </div>
        </div>

        <label
          htmlFor="pLockRatio"
          className="fld-row pointer"
          title="Mantém a proporção Largura × Altura ao redimensionar ou digitar"
        >
          <span>Manter proporção</span>
          <input id="pLockRatio" type="checkbox" />
        </label>

        {/* Alinhamento rápido sempre visível */}
        <div className="grid6">
          <button type="button" className="btn btn-o btn-ic" data-align="left" title="Alinhar à esquerda" aria-label="Alinhar à esquerda">
            <AlignStartVertical className="ic" aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-o btn-ic" data-align="centerH" title="Centralizar horizontalmente" aria-label="Centralizar horizontalmente">
            <AlignCenterVertical className="ic" aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-o btn-ic" data-align="right" title="Alinhar à direita" aria-label="Alinhar à direita">
            <AlignEndVertical className="ic" aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-o btn-ic" data-align="top" title="Alinhar ao topo" aria-label="Alinhar ao topo">
            <AlignStartHorizontal className="ic" aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-o btn-ic" data-align="centerV" title="Centralizar verticalmente" aria-label="Centralizar verticalmente">
            <AlignCenterHorizontal className="ic" aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-o btn-ic" data-align="bottom" title="Alinhar à base" aria-label="Alinhar à base">
            <AlignEndHorizontal className="ic" aria-hidden="true" />
          </button>
        </div>

        {/* Revelação progressiva: ações avançadas de organização recolhidas por padrão */}
        <details className="sec-sub">
          <summary className="sec-sub-t">
            <span>Organizar, Espelhar &amp; Repetir</span>
          </summary>
          <div className="sec-sub-bd">
            <div className="grid4">
              <button type="button" className="btn btn-o" data-distribute="h" title="Distribuir horizontalmente (3+ selecionados)" aria-label="Distribuir horizontalmente">
                <AlignHorizontalDistributeCenter className="ic" aria-hidden="true" />
                <span>Dist. H</span>
              </button>
              <button type="button" className="btn btn-o" data-distribute="v" title="Distribuir verticalmente (3+ selecionados)" aria-label="Distribuir verticalmente">
                <AlignVerticalDistributeCenter className="ic" aria-hidden="true" />
                <span>Dist. V</span>
              </button>
              <button type="button" className="btn btn-o" data-match="w" title="Igualar largura ao 1º item selecionado" aria-label="Igualar largura">
                <MoveHorizontal className="ic" aria-hidden="true" />
                <span>= Larg</span>
              </button>
              <button type="button" className="btn btn-o" data-match="h" title="Igualar altura ao 1º item selecionado" aria-label="Igualar altura">
                <MoveVertical className="ic" aria-hidden="true" />
                <span>= Alt</span>
              </button>
            </div>
            <div className="grid2">
              <button id="pGroupBtn" type="button" className="btn btn-o">Agrupar (Ctrl+G)</button>
              <button id="pUngroupBtn" type="button" className="btn btn-o">Desagrupar</button>
            </div>
            <div className="grid2">
              <button id="pFlipH" type="button" className="btn btn-o" title="Espelhar horizontalmente">
                <FlipHorizontal2 className="ic" aria-hidden="true" />
                <span>Espelhar H</span>
              </button>
              <button id="pFlipV" type="button" className="btn btn-o" title="Espelhar verticalmente">
                <FlipVertical2 className="ic" aria-hidden="true" />
                <span>Espelhar V</span>
              </button>
            </div>
            <button id="pGridRepeatBtn" type="button" className="btn btn-o" title="Criar múltiplas cópias em linhas e colunas">
              <LayoutGrid className="ic" aria-hidden="true" />
              <span>Repetir em Grade...</span>
            </button>
            <label
              id="wrapRepeatAll"
              htmlFor="pRepeatAll"
              className="fld-row pointer"
              title="Repete este elemento estático na mesma posição em todas as páginas"
            >
              <span>Repetir em todas as páginas (Mestre)</span>
              <input id="pRepeatAll" type="checkbox" />
            </label>
          </div>
        </details>
      </div>
    </details>
  );
}
