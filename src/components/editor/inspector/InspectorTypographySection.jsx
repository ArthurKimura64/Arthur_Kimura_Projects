"use client";

import { Ban } from "lucide-react";

export default function InspectorTypographySection() {
  return (
    <details id="secText" className="sec hidden" open>
      <summary className="sec-t">
        <span>Tipografia &amp; Formatação</span>
      </summary>
      <div className="sec-bd">
        <div className="fld">
          <label htmlFor="pText" className="lbl">Texto</label>
          <textarea id="pText" rows={2} className="inp textarea-auto" />
          <div className="var-chips" aria-label="Inserir variável dinâmica">
            <button type="button" className="chip var-chip" data-insert-var="{{page}}" title="Número da página atual">{"{{page}}"}</button>
            <button type="button" className="chip var-chip" data-insert-var="{{totalPages}}" title="Total de páginas">{"{{totalPages}}"}</button>
            <button type="button" className="chip var-chip" data-insert-var="{{title}}" title="Título do documento">{"{{title}}"}</button>
            <button type="button" className="chip var-chip" data-insert-var="{{date}}" title="Data atual">{"{{date}}"}</button>
          </div>
          <div id="richTextBar" className="fld-row rich-bar">
            <span id="richTextStatus" className="lbl" style={{ fontSize: 10 }}>
              Selecione qualquer palavra na folha para abrir a barra flutuante de formatação.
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
          <div id="wrapPdfCover" className="fld-row card card-ac hidden" style={{ padding: "5px 7px", marginTop: 3 }}>
            <span className="lbl" style={{ color: "var(--text)", fontSize: 10 }}>Cobertura de texto do PDF</span>
            <button
              id="btnResampleCover"
              type="button"
              className="btn btn-o"
              style={{ height: 22, fontSize: 10 }}
              title="Amostra novamente a cor atrás desta caixa"
            >
              Reamostrar Fundo
            </button>
          </div>
        </div>

        <div className="grid2">
          <div className="fld">
            <label htmlFor="pFont" className="lbl">Fonte</label>
            <select id="pFont" className="sel" />
          </div>
          <div className="fld">
            <label htmlFor="pFontSize" className="lbl scrub" data-scrub="fontSize">Tamanho (pt)</label>
            <input id="pFontSize" type="number" min="4" max="200" className="inp" />
          </div>
        </div>

        <div className="fld-row">
          <div className="group">
            <button id="pBold" type="button" className="btn btn-o btn-ic" title="Negrito"><b>B</b></button>
            <button id="pItalic" type="button" className="btn btn-o btn-ic" title="Itálico"><i>I</i></button>
            <button id="pUnder" type="button" className="btn btn-o btn-ic" title="Sublinhado"><u>U</u></button>
            <button id="pStrike" type="button" className="btn btn-o btn-ic" title="Tachado"><s>S</s></button>
          </div>
          <div className="group">
            <label htmlFor="pColor" className="lbl">Cor</label>
            <input id="pColor" type="color" className="col-btn" defaultValue="#0f172a" />
          </div>
        </div>

        {/* Revelação progressiva: espaçamento, listas, marca-texto e contorno */}
        <details className="sec-sub">
          <summary className="sec-sub-t">
            <span>Parágrafo, Espaçamento &amp; Contorno</span>
          </summary>
          <div className="sec-sub-bd">
            <div className="grid2">
              <div className="fld">
                <label htmlFor="pCase" className="lbl">Caixa</label>
                <select id="pCase" className="sel" defaultValue="none">
                  <option value="none">Normal</option>
                  <option value="uppercase">MAIÚSCULAS</option>
                  <option value="lowercase">minúsculas</option>
                  <option value="capitalize">Capitalizado</option>
                </select>
              </div>
              <div className="fld">
                <label htmlFor="pListType" className="lbl">Lista</label>
                <select id="pListType" className="sel" defaultValue="none">
                  <option value="none">Nenhuma</option>
                  <option value="bullet">• Marcadores</option>
                  <option value="number">1. Numerada</option>
                </select>
              </div>
            </div>

            <div className="grid2">
              <div className="fld">
                <label htmlFor="pVAlign" className="lbl">Alinh. Vertical</label>
                <select id="pVAlign" className="sel" defaultValue="top">
                  <option value="top">Topo</option>
                  <option value="middle">Meio</option>
                  <option value="bottom">Base</option>
                </select>
              </div>
              <div className="fld">
                <label htmlFor="pLineHeight" className="lbl scrub" data-scrub="lineHeight">Entrelinha</label>
                <input id="pLineHeight" type="number" step="0.05" min="0.7" max="3" className="inp" />
              </div>
            </div>

            <div className="fld">
              <label htmlFor="pParagraphSpacingBefore" className="lbl">Espaço antes do parágrafo (pt)</label>
              <input id="pParagraphSpacingBefore" type="number" step="1" min="0" max="80" className="inp" defaultValue="0" />
            </div>

            <div className="grid2">
              <div className="fld">
                <label htmlFor="pLetterSpacing" className="lbl scrub" data-scrub="letterSpacing">Espaç. Letras</label>
                <input id="pLetterSpacing" type="number" step="0.2" min="-5" max="30" className="inp" />
              </div>
              <div className="fld">
                <label htmlFor="pHighlight" className="lbl">Marca-Texto</label>
                <div className="group">
                  <input id="pHighlight" type="color" className="col-btn" defaultValue="#fef08a" />
                  <button id="pHighlightNone" type="button" className="btn btn-ic btn-o" title="Sem marca-texto" aria-label="Sem marca-texto">
                    <Ban className="ic ic-xs" aria-hidden="true" />
                  </button>
                </div>
              </div>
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
                <div className="fld">
                  <label htmlFor="pTextStrokeWidth" className="lbl scrub" data-scrub="textStrokeWidth">Espess. (pt)</label>
                  <input id="pTextStrokeWidth" type="number" step="0.25" min="0.1" max="10" className="inp" />
                </div>
              </div>
            </div>
          </div>
        </details>
      </div>
    </details>
  );
}
