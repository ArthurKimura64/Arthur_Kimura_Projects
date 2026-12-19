"use client";

import { FormInput, Link2, MousePointerClick } from "lucide-react";

export default function InspectorFieldSection() {
  return (
    <>
      {/* Campo Editável PDF */}
      <details id="secField" className="sec sec-card hidden" open>
        <summary className="sec-t">
          <span className="sec-t-l">
            <FormInput className="ic ic-sm sec-ic" aria-hidden="true" />
            <span>Campo Editável PDF</span>
          </span>
        </summary>
        <div className="sec-bd">
          <div className="fld">
            <label id="lblFieldName" htmlFor="pFieldName" className="lbl">Nome do Campo (ID)</label>
            <input id="pFieldName" type="text" className="inp" />
            <p id="dupFieldNameHint" className="hint-warn hidden m0">
              ID já usado em outro campo. Na exportação PDF ele receberá um sufixo automático.
            </p>
          </div>

          <div id="wrapRadio" className="stack-6 hidden">
            <div className="fld">
              <label htmlFor="pRadioValue" className="lbl">Valor desta Opção (único no grupo)</label>
              <input id="pRadioValue" type="text" className="inp" placeholder="Ex.: sim, nao, opcao_1" />
              <p id="dupRadioValHint" className="hint-warn hidden m0">
                Outra opção deste mesmo grupo já usa esse valor.
              </p>
            </div>
            <label htmlFor="pRadioChecked" className="fld-row pointer">
              <span>Selecionado por padrão</span>
              <input id="pRadioChecked" type="checkbox" />
            </label>
          </div>

          <div id="wrapPlaceholder" className="fld">
            <label htmlFor="pPlaceholder" className="lbl">Valor Padrão / Placeholder</label>
            <input id="pPlaceholder" type="text" className="inp" />
          </div>

          <div id="wrapFieldText" className="stack-6">
            <div className="fld">
              <label htmlFor="pFieldFont" className="lbl">Fonte do Campo</label>
              <select id="pFieldFont" className="sel" />
            </div>
            <div className="fld">
              <label htmlFor="pFieldSizeMode" className="lbl">Modo de Tamanho da Fonte</label>
              <select id="pFieldSizeMode" className="sel" defaultValue="auto">
                <option value="auto">Auto (Sem Limite Máx.)</option>
                <option value="autoMax">Auto (Tam. Máx. Definido)</option>
                <option value="fixed">Fixo (pt)</option>
              </select>
            </div>
            <div className="grid2">
              <div className="fld" id="wrapFieldFontSize">
                <label htmlFor="pFieldFontSize" className="lbl" id="lblFieldFontSize">Tam. Máx (pt)</label>
                <input id="pFieldFontSize" type="number" min="4" max="200" className="inp" />
              </div>
              <div className="fld">
                <label htmlFor="pFieldAlign" className="lbl">Alinhamento</label>
                <select id="pFieldAlign" className="sel" defaultValue="left">
                  <option value="left">Esquerda</option>
                  <option value="center">Centro</option>
                  <option value="right">Direita</option>
                </select>
              </div>
            </div>
            <div className="fld-row">
              <div className="group">
                <button id="pFieldBold" type="button" className="btn btn-o btn-ic" title="Negrito"><b>B</b></button>
                <button id="pFieldItalic" type="button" className="btn btn-o btn-ic" title="Itálico"><i>I</i></button>
              </div>
              <div className="group">
                <label htmlFor="pFieldColor" className="lbl">Cor</label>
                <input id="pFieldColor" type="color" className="col-btn" defaultValue="#0f172a" />
              </div>
            </div>
            <label id="wrapMultiline" htmlFor="pMultiline" className="fld-row pointer">
              <span>Multilinha</span>
              <input id="pMultiline" type="checkbox" />
            </label>
            <div id="multilineHint" className="card card-warn hidden">
              <p className="hint-warn m0">
                Leitores de PDF limitam <b>Multilinha + Auto</b> a 12pt. Desmarque Multilinha para preencher toda a altura da caixa.
              </p>
              <button id="btnFixMultiline" type="button" className="btn btn-o" style={{ height: 22, fontSize: 10 }}>
                Desmarcar Multilinha
              </button>
            </div>
            <p id="autoMaxHint" className="lbl hidden m0" style={{ fontSize: 10, lineHeight: 1.3 }}>
              O limite máximo automático usa AcroJS (suportado no Adobe Acrobat; leitores de navegador podem ignorar o limite).
            </p>

            {/* Revelação progressiva: Limite de caracteres e Modo Comb recolhidos por padrão */}
            <details className="sec-sub">
              <summary className="sec-sub-t">
                <span>Limite de Caracteres &amp; Modo Comb</span>
              </summary>
              <div className="sec-sub-bd">
                <div id="wrapTextAdvanced" className="grid2">
                  <div className="fld">
                    <label htmlFor="pMaxLen" className="lbl">Máx. caracteres</label>
                    <input id="pMaxLen" type="number" min="0" max="500" step="1" className="inp" placeholder="0 = livre" />
                  </div>
                  <div className="fld" style={{ justifyContent: "flex-end" }}>
                    <label
                      htmlFor="pComb"
                      className="fld-row pointer"
                      title="Divide o campo em quadradinhos iguais (ideal para CPF, CEP e datas)"
                    >
                      <span>Modo Comb</span>
                      <input id="pComb" type="checkbox" />
                    </label>
                  </div>
                </div>
              </div>
            </details>
          </div>

          <div id="wrapCheckbox" className="hidden">
            <label htmlFor="pChecked" className="fld-row pointer">
              <span>Marcado por padrão</span>
              <input id="pChecked" type="checkbox" />
            </label>
          </div>

          <div id="wrapDropdown" className="fld hidden">
            <label htmlFor="pOptions" className="lbl">Opções (1 por linha)</label>
            <textarea id="pOptions" rows={3} className="inp textarea-auto" />
          </div>

          <details className="sec-sub">
            <summary className="sec-sub-t">
              <span>Ordem Tab &amp; Permissões</span>
            </summary>
            <div className="sec-sub-bd">
              <div className="grid2">
                <div className="fld">
                  <label htmlFor="pTabOrder" className="lbl">Ordem Tab</label>
                  <input id="pTabOrder" type="number" min="0" max="999" step="1" className="inp" placeholder="Auto" />
                </div>
                <div className="fld" style={{ justifyContent: "flex-end" }}>
                  <label htmlFor="pReadOnly" className="fld-row pointer">
                    <span>Somente leitura</span>
                    <input id="pReadOnly" type="checkbox" />
                  </label>
                </div>
              </div>
            </div>
          </details>
        </div>
      </details>

      {/* Botão de Ação PDF */}
      <details id="secButton" className="sec sec-card hidden" open>
        <summary className="sec-t">
          <span className="sec-t-l">
            <MousePointerClick className="ic ic-sm sec-ic" aria-hidden="true" />
            <span>Botão de Ação PDF</span>
          </span>
        </summary>
        <div className="sec-bd">
          <div className="fld">
            <label htmlFor="pBtnLabel" className="lbl">Texto do Botão</label>
            <input id="pBtnLabel" type="text" className="inp" placeholder="Ex.: Limpar Formulário" />
          </div>
          <div className="fld">
            <label htmlFor="pBtnAction" className="lbl">Ação ao Clicar</label>
            <select id="pBtnAction" className="sel" defaultValue="reset">
              <option value="reset">Limpar Formulário (Reset)</option>
              <option value="print">Imprimir Documento</option>
              <option value="url">Abrir Link Externo (URL)</option>
              <option value="page">Ir para Página</option>
            </select>
          </div>
          <div id="wrapBtnUrl" className="fld hidden">
            <label htmlFor="pBtnUrl" className="lbl">URL de Destino</label>
            <input id="pBtnUrl" type="url" className="inp" placeholder="https://exemplo.com" />
          </div>
          <div id="wrapBtnPage" className="fld hidden">
            <label htmlFor="pBtnPage" className="lbl">Página de Destino</label>
            <input id="pBtnPage" type="number" min="1" step="1" className="inp" defaultValue="1" />
          </div>
          <div className="grid2">
            <div className="fld">
              <label htmlFor="pBtnFont" className="lbl">Fonte</label>
              <select id="pBtnFont" className="sel" />
            </div>
            <div className="fld">
              <label htmlFor="pBtnFontSize" className="lbl">Tamanho (pt)</label>
              <input id="pBtnFontSize" type="number" min="6" max="72" className="inp" />
            </div>
          </div>
          <div className="fld-row">
            <div className="group">
              <button id="pBtnBold" type="button" className="btn btn-o btn-ic" title="Negrito"><b>B</b></button>
              <button id="pBtnItalic" type="button" className="btn btn-o btn-ic" title="Itálico"><i>I</i></button>
            </div>
            <div className="group">
              <label htmlFor="pBtnColor" className="lbl">Cor Texto</label>
              <input id="pBtnColor" type="color" className="col-btn" defaultValue="#ffffff" />
            </div>
          </div>
        </div>
      </details>

      {/* Link Clicável no PDF — recolhido por padrão */}
      <details id="secLink" className="sec sec-card hidden">
        <summary className="sec-t">
          <span className="sec-t-l">
            <Link2 className="ic ic-sm sec-ic" aria-hidden="true" />
            <span>Link Clicável no PDF</span>
          </span>
        </summary>
        <div className="sec-bd">
          <div className="fld">
            <label htmlFor="pLinkType" className="lbl">Tipo de Link</label>
            <select id="pLinkType" className="sel" defaultValue="none">
              <option value="none">Sem link</option>
              <option value="url">Site externo (URL)</option>
              <option value="page">Ir para página do PDF</option>
            </select>
          </div>
          <div id="wrapLinkUrl" className="fld hidden">
            <label htmlFor="pLinkUrl" className="lbl">Endereço (URL ou mailto:)</label>
            <input id="pLinkUrl" type="url" className="inp" placeholder="https://exemplo.com" />
          </div>
          <div id="wrapLinkPage" className="fld hidden">
            <label htmlFor="pLinkPage" className="lbl">Número da Página</label>
            <input id="pLinkPage" type="number" min="1" step="1" className="inp" defaultValue="1" />
          </div>
        </div>
      </details>
    </>
  );
}
