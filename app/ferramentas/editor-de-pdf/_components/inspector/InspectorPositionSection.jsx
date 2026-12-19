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
  Move,
  MoveHorizontal,
  MoveVertical,
} from "lucide-react";

export default function InspectorPositionSection() {
  return (
    <details className="sec sec-card" open>
      <summary className="sec-t">
        <span className="sec-t-l">
          <Move className="ic ic-sm sec-ic" aria-hidden="true" />
          <span>Posição &amp; Tamanho</span>
          <span className="sec-unit">mm</span>
        </span>
      </summary>
      <div className="sec-bd">
        <div className="grid2">
          <div className="inp-field" title="Posição horizontal X em milímetros (arraste a letra para ajustar)">
            <label htmlFor="pX" className="inp-prefix scrub" data-scrub="x">X</label>
            <input id="pX" type="number" step="0.5" className="inp-bare" aria-label="Posição X (mm)" />
          </div>
          <div className="inp-field" title="Posição vertical Y em milímetros (arraste a letra para ajustar)">
            <label htmlFor="pY" className="inp-prefix scrub" data-scrub="y">Y</label>
            <input id="pY" type="number" step="0.5" className="inp-bare" aria-label="Posição Y (mm)" />
          </div>
          <div className="inp-field" title="Largura em milímetros (arraste a letra para ajustar)">
            <label htmlFor="pW" className="inp-prefix scrub" data-scrub="w">L</label>
            <input id="pW" type="number" step="0.5" min="1" className="inp-bare" aria-label="Largura (mm)" />
          </div>
          <div className="inp-field" title="Altura em milímetros (arraste a letra para ajustar)">
            <label htmlFor="pH" className="inp-prefix scrub" data-scrub="h">A</label>
            <input id="pH" type="number" step="0.5" min="1" className="inp-bare" aria-label="Altura (mm)" />
          </div>
          <div id="wrapRot" className="inp-field" title="Rotação em graus (arraste o símbolo para ajustar)">
            <label htmlFor="pRot" className="inp-prefix scrub" data-scrub="rotation">°</label>
            <input id="pRot" type="number" step="1" className="inp-bare" aria-label="Rotação (°)" />
          </div>
          <div className="inp-field" title="Opacidade em porcentagem (arraste o símbolo para ajustar)">
            <label htmlFor="pOp" className="inp-prefix scrub" data-scrub="opacity">%</label>
            <input id="pOp" type="number" min="0" max="100" step="5" className="inp-bare" aria-label="Opacidade (%)" />
          </div>
        </div>

        <label
          htmlFor="pLockRatio"
          className="fld-row fld-row-compact pointer"
          title="Mantém a proporção Largura × Altura ao redimensionar ou digitar"
        >
          <span className="lbl">Manter proporção</span>
          <input id="pLockRatio" type="checkbox" />
        </label>

        {/* Barra segmentada de alinhamento rápido */}
        <div className="seg-bar seg-bar--6" role="group" aria-label="Alinhar objeto">
          <button type="button" className="btn btn-ic" data-align="left" title="Alinhar à esquerda" aria-label="Alinhar à esquerda">
            <AlignStartVertical className="ic ic-sm" aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-ic" data-align="centerH" title="Centralizar horizontalmente" aria-label="Centralizar horizontalmente">
            <AlignCenterVertical className="ic ic-sm" aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-ic" data-align="right" title="Alinhar à direita" aria-label="Alinhar à direita">
            <AlignEndVertical className="ic ic-sm" aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-ic" data-align="top" title="Alinhar ao topo" aria-label="Alinhar ao topo">
            <AlignStartHorizontal className="ic ic-sm" aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-ic" data-align="centerV" title="Centralizar verticalmente" aria-label="Centralizar verticalmente">
            <AlignCenterHorizontal className="ic ic-sm" aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-ic" data-align="bottom" title="Alinhar à base" aria-label="Alinhar à base">
            <AlignEndHorizontal className="ic ic-sm" aria-hidden="true" />
          </button>
        </div>

        {/* Ações avançadas recolhidas por padrão */}
        <details className="sec-sub">
          <summary className="sec-sub-t">
            <span>Distribuir, Agrupar &amp; Repetir</span>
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
              <button id="pGroupBtn" type="button" className="btn btn-o">Agrupar</button>
              <button id="pUngroupBtn" type="button" className="btn btn-o">Desagrupar</button>
            </div>
            <div className="grid2">
              <button id="pFlipH" type="button" className="btn btn-o" title="Espelhar horizontalmente">
                <FlipHorizontal2 className="ic ic-sm" aria-hidden="true" />
                <span>Espelhar H</span>
              </button>
              <button id="pFlipV" type="button" className="btn btn-o" title="Espelhar verticalmente">
                <FlipVertical2 className="ic ic-sm" aria-hidden="true" />
                <span>Espelhar V</span>
              </button>
            </div>
            <button id="pGridRepeatBtn" type="button" className="btn btn-o" title="Criar múltiplas cópias em linhas e colunas">
              <LayoutGrid className="ic ic-sm" aria-hidden="true" />
              <span>Repetir em Grade...</span>
            </button>
            <label
              id="wrapRepeatAll"
              htmlFor="pRepeatAll"
              className="fld-row pointer"
              title="Repete este elemento estático na mesma posição em todas as páginas"
            >
              <span>Repetir em todas as páginas</span>
              <input id="pRepeatAll" type="checkbox" />
            </label>
          </div>
        </details>
      </div>
    </details>
  );
}
