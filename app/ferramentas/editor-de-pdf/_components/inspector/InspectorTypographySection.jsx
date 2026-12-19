"use client";

import { Ban, Highlighter, Type } from "lucide-react";

export default function InspectorTypographySection() {
  return (
    <details id="secText" className="sec sec-card hidden" open>
      <summary className="sec-t">
        <span className="sec-t-l">
          <Type className="ic ic-sm sec-ic" aria-hidden="true" />
          <span>Tipografia</span>
        </span>
      </summary>
      <div className="sec-bd">
        {/* Fonte + Tamanho em 1 linha compacta */}
        <div className="insp-row-split">
          <select id="pFont" className="sel" style={{ flex: 1 }} aria-label="Fonte" title="Família da fonte" />
          <div className="inp-field" style={{ width: 82 }} title="Tamanho da fonte em pontos (arraste para ajustar)">
            <label htmlFor="pFontSize" className="inp-prefix scrub" data-scrub="fontSize">pt</label>
            <input id="pFontSize" type="number" min="4" max="200" className="inp-bare" aria-label="Tamanho da fonte (pt)" />
          </div>
        </div>

        {/* Estilos B/I/U/S + Cor do Texto + Marca-Texto na mesma área principal */}
        <div className="fld-row">
          <div className="seg-bar" role="group" aria-label="Estilo do texto">
            <button id="pBold" type="button" className="btn btn-ic" title="Negrito (Ctrl+B)" aria-label="Negrito"><b>B</b></button>
            <button id="pItalic" type="button" className="btn btn-ic" title="Itálico (Ctrl+I)" aria-label="Itálico"><i>I</i></button>
            <button id="pUnder" type="button" className="btn btn-ic" title="Sublinhado (Ctrl+U)" aria-label="Sublinhado"><u>U</u></button>
            <button id="pStrike" type="button" className="btn btn-ic" title="Tachado" aria-label="Tachado"><s>S</s></button>
          </div>

          <div className="group" style={{ gap: 6 }}>
            <label className="color-pill" title="Cor do texto">
              <span className="color-pill-lbl">A</span>
              <input id="pColor" type="color" className="col-btn" aria-label="Cor do texto" defaultValue="#0f172a" />
            </label>
            <div className="color-pill" title="Marca-texto">
              <Highlighter className="ic ic-xs text-(--muted)" aria-hidden="true" />
              <input id="pHighlight" type="color" className="col-btn" aria-label="Cor do marca-texto" defaultValue="#fef08a" />
              <button id="pHighlightNone" type="button" className="btn btn-ic gs-tb-xs" title="Remover marca-texto" aria-label="Sem marca-texto">
                <Ban className="ic ic-xs" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Espaçamento, Lista e Contorno */}
        <details className="sec-sub">
          <summary className="sec-sub-t">
            <span>Parágrafo, Lista &amp; Contorno</span>
          </summary>
          <div className="sec-sub-bd">
            <div className="grid2">
              <div className="inp-field" title="Altura da linha (arraste para ajustar)">
                <label htmlFor="pLineHeight" className="inp-prefix scrub" data-scrub="lineHeight">Lin.</label>
                <input id="pLineHeight" type="number" step="0.05" min="0.7" max="3" className="inp-bare" aria-label="Entrelinha" />
              </div>
              <div className="inp-field" title="Espaçamento entre letras (arraste para ajustar)">
                <label htmlFor="pLetterSpacing" className="inp-prefix scrub" data-scrub="letterSpacing">Let.</label>
                <input id="pLetterSpacing" type="number" step="0.2" min="-5" max="30" className="inp-bare" aria-label="Espaçamento entre letras" />
              </div>
            </div>

            <div className="inp-field" title="Espaço extra antes de cada novo parágrafo (pt)">
              <label htmlFor="pParagraphSpacingBefore" className="inp-prefix inp-prefix--wide">Parágrafo (pt)</label>
              <input id="pParagraphSpacingBefore" type="number" step="1" min="0" max="80" className="inp-bare" defaultValue="0" aria-label="Espaço antes do parágrafo (pt)" />
            </div>

            <div className="grid3">
              <select id="pCase" className="sel" aria-label="Caixa do texto" title="Maiúsculas / minúsculas" defaultValue="none">
                <option value="none">Normal</option>
                <option value="uppercase">MAIÚSC.</option>
                <option value="lowercase">minúsc.</option>
                <option value="capitalize">Título</option>
              </select>
              <select id="pListType" className="sel" aria-label="Tipo de lista" title="Lista" defaultValue="none">
                <option value="none">Sem lista</option>
                <option value="bullet">• Bolinha</option>
                <option value="number">1. Núm.</option>
              </select>
              <select id="pVAlign" className="sel" aria-label="Alinhamento vertical" title="Alinhamento vertical" defaultValue="top">
                <option value="top">Topo</option>
                <option value="middle">Meio</option>
                <option value="bottom">Base</option>
              </select>
            </div>

            <div className="card">
              <label htmlFor="pTextStrokeOn" className="fld-row pointer">
                <strong>Contorno da Letra</strong>
                <input id="pTextStrokeOn" type="checkbox" />
              </label>
              <div className="grid2">
                <div className="fld-row">
                  <label htmlFor="pTextStrokeColor" className="lbl">Cor</label>
                  <input id="pTextStrokeColor" type="color" className="col-btn" defaultValue="#000000" />
                </div>
                <div className="inp-field" title="Espessura do contorno da letra em pontos">
                  <label htmlFor="pTextStrokeWidth" className="inp-prefix scrub" data-scrub="textStrokeWidth">pt</label>
                  <input id="pTextStrokeWidth" type="number" step="0.25" min="0.1" max="10" className="inp-bare" aria-label="Espessura do contorno" />
                </div>
              </div>
            </div>
          </div>
        </details>

        {/* Edição de Texto, Variáveis Dinâmicas e Cobertura PDF */}
        <details className="sec-sub">
          <summary className="sec-sub-t">
            <span>Texto &amp; Variáveis Dinâmicas</span>
          </summary>
          <div className="sec-sub-bd">
            <textarea id="pText" rows={2} className="inp textarea-auto" aria-label="Conteúdo do texto" />
            <div className="var-chips" aria-label="Inserir variável dinâmica">
              <button type="button" className="chip var-chip" data-insert-var="{{page}}" title="Número da página atual">{"{{page}}"}</button>
              <button type="button" className="chip var-chip" data-insert-var="{{totalPages}}" title="Total de páginas">{"{{totalPages}}"}</button>
              <button type="button" className="chip var-chip" data-insert-var="{{title}}" title="Título do documento">{"{{title}}"}</button>
              <button type="button" className="chip var-chip" data-insert-var="{{date}}" title="Data atual">{"{{date}}"}</button>
            </div>
            <div id="richTextBar" className="fld-row rich-bar">
              <span id="richTextStatus" className="lbl" style={{ fontSize: 10 }}>
                Selecione palavras na folha para formatar trechos ao vivo.
              </span>
              <button
                id="btnClearRichText"
                type="button"
                className="btn btn-o hidden"
                style={{ height: 20, fontSize: 10, padding: "0 6px" }}
                title="Remove formatação parcial e unifica o texto"
              >
                Unificar
              </button>
            </div>
            <div id="wrapPdfCover" className="fld-row card card-ac hidden" style={{ padding: "5px 7px" }}>
              <span className="lbl" style={{ color: "var(--text)", fontSize: 10 }}>Cobertura de texto PDF</span>
              <button
                id="btnResampleCover"
                type="button"
                className="btn btn-o"
                style={{ height: 22, fontSize: 10 }}
                title="Amostra novamente a cor atrás desta caixa"
              >
                Reamostrar
              </button>
            </div>
          </div>
        </details>
      </div>
    </details>
  );
}
