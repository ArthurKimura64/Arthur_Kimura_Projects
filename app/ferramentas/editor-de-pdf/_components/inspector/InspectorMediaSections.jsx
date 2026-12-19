"use client";

import { ArrowUpRight, Hexagon, Image as ImageIcon, ScanText, Table2 } from "lucide-react";

export default function InspectorMediaSections() {
  return (
    <>
      {/* Forma & Polígono */}
      <details id="secShape" className="sec sec-card hidden" open>
        <summary className="sec-t">
          <span className="sec-t-l">
            <Hexagon className="ic ic-sm sec-ic" aria-hidden="true" />
            <span>Forma &amp; Polígono</span>
          </span>
        </summary>
        <div className="sec-bd">
          <div className="grid2">
            <div className="fld" id="wrapRadius">
              <label htmlFor="pRadius" className="lbl scrub" data-scrub="borderRadius">Raio (pt)</label>
              <input id="pRadius" type="number" min="0" max="120" className="inp" />
            </div>
            <div className="fld" id="wrapSides">
              <label htmlFor="pSides" className="lbl">Lados (3-12)</label>
              <input id="pSides" type="number" min="3" max="12" className="inp" />
            </div>
          </div>
          <label htmlFor="pEditableField" className="fld-row pointer">
            <span>Forma Editável (Campo PDF)</span>
            <input id="pEditableField" type="checkbox" />
          </label>
          <div id="wrapSafePad" className="grid2 hidden">
            <div className="fld">
              <label htmlFor="pPadH" className="lbl">Recuo H (mm)</label>
              <input id="pPadH" type="number" step="0.5" min="-5" max="20" className="inp" />
            </div>
            <div className="fld">
              <label htmlFor="pPadV" className="lbl">Recuo V (mm)</label>
              <input id="pPadV" type="number" step="0.5" min="-5" max="20" className="inp" />
            </div>
          </div>
        </div>
      </details>

      {/* Imagem Pro */}
      <details id="secImage" className="sec sec-card hidden" open>
        <summary className="sec-t">
          <span className="sec-t-l">
            <ImageIcon className="ic ic-sm sec-ic" aria-hidden="true" />
            <span>Imagem &amp; Recorte</span>
          </span>
        </summary>
        <div className="sec-bd">
          <div className="grid2">
            <button id="pImgReplace" type="button" className="btn btn-o" title="Troca o arquivo mantendo posição, recorte e estilo">Substituir</button>
            <button id="pImgResetRatio" type="button" className="btn btn-o" title="Volta para a proporção original da foto">Proporção original</button>
          </div>
          <button id="pImgOcrBtn" type="button" className="btn btn-o" title="Reconhecer e extrair texto desta imagem usando OCR">
            <ScanText className="ic" aria-hidden="true" />
            <span>Extrair Texto (OCR)...</span>
          </button>

          <div className="grid2">
            <div className="fld">
              <label htmlFor="pImgMask" className="lbl">Máscara em Forma</label>
              <select id="pImgMask" className="sel" defaultValue="none">
                <option value="none">Retângulo</option>
                <option value="rounded">Arredondado</option>
                <option value="ellipse">Círculo / Oval</option>
                <option value="diamond">Losango</option>
                <option value="hexagon">Hexágono</option>
                <option value="triangle">Triângulo</option>
                <option value="star">Estrela</option>
              </select>
            </div>
            <div className="fld" id="wrapImgRadius">
              <label htmlFor="pImgRadius" className="lbl scrub" data-scrub="imgRadius">Raio (pt)</label>
              <input id="pImgRadius" type="number" min="0" max="200" step="2" className="inp" defaultValue="0" />
            </div>
          </div>

          <div className="card">
            <div className="fld-row">
              <strong style={{ fontSize: 11 }}>Recorte (Crop)</strong>
              <div className="group">
                <button id="pImgCropToggle" type="button" className="btn btn-o" style={{ height: 22, fontSize: 10 }} title="Ou dê duplo clique na imagem na folha">Recortar</button>
                <button id="pImgCropReset" type="button" className="btn btn-o" style={{ height: 22, fontSize: 10 }} title="Restaurar imagem inteira">Reset</button>
              </div>
            </div>
            <div className="grid2">
              <div className="fld"><label htmlFor="pCropT" className="lbl">Topo (%)</label><input id="pCropT" type="number" min="0" max="45" step="1" className="inp" defaultValue="0" /></div>
              <div className="fld"><label htmlFor="pCropB" className="lbl">Base (%)</label><input id="pCropB" type="number" min="0" max="45" step="1" className="inp" defaultValue="0" /></div>
              <div className="fld"><label htmlFor="pCropL" className="lbl">Esquerda (%)</label><input id="pCropL" type="number" min="0" max="45" step="1" className="inp" defaultValue="0" /></div>
              <div className="fld"><label htmlFor="pCropR" className="lbl">Direita (%)</label><input id="pCropR" type="number" min="0" max="45" step="1" className="inp" defaultValue="0" /></div>
            </div>
          </div>

          <details className="sec-sub">
            <summary className="sec-sub-t">
              <span>Ajustes de Foto (Brilho, Contraste, P&amp;B)</span>
            </summary>
            <div className="sec-sub-bd">
              <div className="fld-row">
                <span className="lbl">Filtros rápidos</span>
                <div className="group">
                  <button id="pImgGrayBtn" type="button" className="btn btn-o" style={{ height: 22, fontSize: 10 }}>P&amp;B</button>
                  <button id="pImgResetAdj" type="button" className="btn btn-o" style={{ height: 22, fontSize: 10 }}>Reset</button>
                </div>
              </div>
              <div className="fld">
                <div className="fld-row"><label htmlFor="pImgBright" className="lbl">Brilho</label><span id="valImgBright" className="lbl">100%</span></div>
                <input id="pImgBright" type="range" min="20" max="200" step="5" defaultValue="100" />
              </div>
              <div className="fld">
                <div className="fld-row"><label htmlFor="pImgContrast" className="lbl">Contraste</label><span id="valImgContrast" className="lbl">100%</span></div>
                <input id="pImgContrast" type="range" min="20" max="200" step="5" defaultValue="100" />
              </div>
              <div className="fld">
                <div className="fld-row"><label htmlFor="pImgSat" className="lbl">Saturação</label><span id="valImgSat" className="lbl">100%</span></div>
                <input id="pImgSat" type="range" min="0" max="200" step="5" defaultValue="100" />
              </div>
            </div>
          </details>
        </div>
      </details>

      {/* Tabela Nativa */}
      <details id="secTable" className="sec sec-card hidden" open>
        <summary className="sec-t">
          <span className="sec-t-l">
            <Table2 className="ic ic-sm sec-ic" aria-hidden="true" />
            <span>Tabela Nativa</span>
          </span>
        </summary>
        <div className="sec-bd">
          <div className="grid2">
            <button id="pTblAddRow" type="button" className="btn btn-o">+ Linha</button>
            <button id="pTblDelRow" type="button" className="btn btn-o btn-d">− Linha</button>
            <button id="pTblAddCol" type="button" className="btn btn-o">+ Coluna</button>
            <button id="pTblDelCol" type="button" className="btn btn-o btn-d">− Coluna</button>
            <button id="pTblEqCols" type="button" className="btn btn-o" title="Igualar largura de todas as colunas">Igualar Cols</button>
            <button id="pTblEqRows" type="button" className="btn btn-o" title="Igualar altura de todas as linhas">Igualar Linhas</button>
          </div>

          <div id="wrapTblCell" className="card">
            <div className="fld-row">
              <strong id="lblTblCellSel" style={{ fontSize: 11, color: "var(--ac)" }}>Célula L1 C1</strong>
              <div className="group">
                <button id="pTblMerge" type="button" className="btn btn-o" style={{ height: 22, fontSize: 10 }} title="Mesclar células selecionadas (use Shift+Clique na tabela)">Mesclar</button>
                <button id="pTblUnmerge" type="button" className="btn btn-o" style={{ height: 22, fontSize: 10 }} title="Dividir célula mesclada">Dividir</button>
              </div>
            </div>
            <div className="fld-row">
              <div className="group">
                <label htmlFor="pCellBg" className="lbl">Fundo</label>
                <input id="pCellBg" type="color" className="col-btn" defaultValue="#ffffff" />
                <button id="pCellBgClear" type="button" className="btn btn-ic btn-o" style={{ width: 22, height: 22 }} title="Usar cor padrão da tabela">∅</button>
              </div>
              <div className="group">
                <label htmlFor="pCellColor" className="lbl">Texto</label>
                <input id="pCellColor" type="color" className="col-btn" defaultValue="#0f172a" />
                <button id="pCellColorClear" type="button" className="btn btn-ic btn-o" style={{ width: 22, height: 22 }} title="Usar cor padrão da tabela">∅</button>
              </div>
            </div>
            <div className="fld-row">
              <div className="group">
                <button id="pCellBold" type="button" className="btn btn-o btn-ic" title="Negrito na célula"><b>B</b></button>
                <button id="pCellItalic" type="button" className="btn btn-o btn-ic" title="Itálico na célula"><i>I</i></button>
              </div>
              <select id="pCellAlign" className="sel" style={{ width: 86 }} aria-label="Alinhamento horizontal da célula" defaultValue="">
                <option value="">Padrão</option>
                <option value="left">Esquerda</option>
                <option value="center">Centro</option>
                <option value="right">Direita</option>
              </select>
              <select id="pCellVAlign" className="sel" style={{ width: 74 }} aria-label="Alinhamento vertical da célula" defaultValue="">
                <option value="">Padrão</option>
                <option value="top">Topo</option>
                <option value="middle">Meio</option>
                <option value="bottom">Base</option>
              </select>
            </div>

            <div className="card card-ac" style={{ padding: 6 }}>
              <label htmlFor="pCellEditable" className="fld-row pointer">
                <strong style={{ fontSize: 11 }}>Célula Editável (Campo PDF)</strong>
                <input id="pCellEditable" type="checkbox" />
              </label>
              <div id="wrapCellPdfOpts" className="stack-6 hidden">
                <div className="fld">
                  <label htmlFor="pCellFieldName" className="lbl">ID do Campo PDF</label>
                  <input id="pCellFieldName" type="text" className="inp" placeholder="Ex.: item_1_valor" />
                  <p id="dupCellFieldHint" className="hint-warn hidden m0">ID já usado em outro campo.</p>
                </div>
                <div className="grid2">
                  <div className="fld">
                    <label htmlFor="pCellSizeMode" className="lbl">Tam. Fonte</label>
                    <select id="pCellSizeMode" className="sel" defaultValue="auto">
                      <option value="auto">Auto (∞)</option>
                      <option value="autoMax">Auto Máx.</option>
                      <option value="fixed">Fixo (pt)</option>
                    </select>
                  </div>
                  <div className="fld" id="wrapCellFontSize">
                    <label htmlFor="pCellFontSize" className="lbl">Fonte (pt)</label>
                    <input id="pCellFontSize" type="number" min="4" max="72" className="inp" defaultValue="10" />
                  </div>
                </div>
                <label htmlFor="pCellMultiline" className="fld-row pointer">
                  <span>Multilinha no PDF</span>
                  <input id="pCellMultiline" type="checkbox" />
                </label>
              </div>
            </div>
            <p className="lbl m0" style={{ fontSize: 10, lineHeight: 1.3 }}>
              Dica: clique em uma célula para selecionar, <b>Shift+Clique</b> para selecionar várias e <b>duplo clique</b> para digitar (<b>Tab</b> avança).
            </p>
          </div>

          <details className="sec-sub">
            <summary className="sec-sub-t">
              <span>Estilo Geral da Tabela (Cabeçalho, Zebra, Fonte)</span>
            </summary>
            <div className="sec-sub-bd">
              <div className="card">
                <label htmlFor="pTblHeader" className="fld-row pointer">
                  <strong>Linha de Cabeçalho</strong>
                  <input id="pTblHeader" type="checkbox" defaultChecked />
                </label>
                <div id="wrapTblHeaderCols" className="grid2">
                  <div className="fld-row"><label htmlFor="pTblHeaderBg" className="lbl">Fundo</label><input id="pTblHeaderBg" type="color" className="col-btn" defaultValue="#1e293b" /></div>
                  <div className="fld-row"><label htmlFor="pTblHeaderColor" className="lbl">Texto</label><input id="pTblHeaderColor" type="color" className="col-btn" defaultValue="#ffffff" /></div>
                </div>
              </div>

              <div className="card">
                <label htmlFor="pTblZebra" className="fld-row pointer">
                  <strong>Linhas Alternadas (Zebra)</strong>
                  <input id="pTblZebra" type="checkbox" defaultChecked />
                </label>
                <div id="wrapTblZebraCol" className="fld-row">
                  <label htmlFor="pTblZebraColor" className="lbl">Cor das linhas alternadas</label>
                  <input id="pTblZebraColor" type="color" className="col-btn" defaultValue="#f8fafc" />
                </div>
              </div>

              <div className="fld">
                <label htmlFor="pTblBorders" className="lbl">Bordas da Grade</label>
                <select id="pTblBorders" className="sel" defaultValue="all">
                  <option value="all">Todas as bordas</option>
                  <option value="horizontal">Apenas horizontais</option>
                  <option value="outer">Apenas borda externa</option>
                  <option value="none">Sem bordas</option>
                </select>
              </div>

              <div className="grid2">
                <div className="fld"><label htmlFor="pTblPadX" className="lbl scrub" data-scrub="cellPadX">Margem H (pt)</label><input id="pTblPadX" type="number" min="0" max="24" step="1" className="inp" defaultValue="5" /></div>
                <div className="fld"><label htmlFor="pTblPadY" className="lbl scrub" data-scrub="cellPadY">Margem V (pt)</label><input id="pTblPadY" type="number" min="0" max="24" step="1" className="inp" defaultValue="3" /></div>
              </div>

              <div className="grid2">
                <div className="fld"><label htmlFor="pTblFont" className="lbl">Fonte Padrão</label><select id="pTblFont" className="sel" /></div>
                <div className="fld"><label htmlFor="pTblFontSize" className="lbl scrub" data-scrub="fontSize">Tamanho (pt)</label><input id="pTblFontSize" type="number" min="5" max="72" className="inp" defaultValue="10" /></div>
              </div>

              <div className="grid3">
                <div className="fld-row"><label htmlFor="pTblColor" className="lbl">Cor</label><input id="pTblColor" type="color" className="col-btn" defaultValue="#0f172a" /></div>
                <select id="pTblAlign" className="sel" aria-label="Alinhamento horizontal da tabela" defaultValue="left">
                  <option value="left">Esq.</option>
                  <option value="center">Centro</option>
                  <option value="right">Dir.</option>
                </select>
                <select id="pTblVAlign" className="sel" aria-label="Alinhamento vertical da tabela" defaultValue="middle">
                  <option value="top">Topo</option>
                  <option value="middle">Meio</option>
                  <option value="bottom">Base</option>
                </select>
              </div>
            </div>
          </details>
        </div>
      </details>

      {/* Conector Inteligente */}
      <details id="secConnector" className="sec sec-card hidden" open>
        <summary className="sec-t">
          <span className="sec-t-l">
            <ArrowUpRight className="ic ic-sm sec-ic" aria-hidden="true" />
            <span>Conector Inteligente</span>
          </span>
        </summary>
        <div className="sec-bd">
          <div className="fld">
            <label htmlFor="pConnStyle" className="lbl">Tipo de Traçado</label>
            <select id="pConnStyle" className="sel" defaultValue="straight">
              <option value="straight">Reto</option>
              <option value="elbow">Cotovelo (Ortogonal)</option>
              <option value="curved">Curva Suave (Bézier)</option>
            </select>
          </div>

          <div className="grid2">
            <div className="fld">
              <label htmlFor="pConnStartHead" className="lbl">Ponta Inicial</label>
              <select id="pConnStartHead" className="sel" defaultValue="none">
                <option value="none">Nenhuma</option>
                <option value="arrow">Seta Cheia</option>
                <option value="open">Seta Aberta</option>
                <option value="dot">Círculo</option>
                <option value="diamond">Losango</option>
              </select>
            </div>
            <div className="fld">
              <label htmlFor="pConnEndHead" className="lbl">Ponta Final</label>
              <select id="pConnEndHead" className="sel" defaultValue="arrow">
                <option value="none">Nenhuma</option>
                <option value="arrow">Seta Cheia</option>
                <option value="open">Seta Aberta</option>
                <option value="dot">Círculo</option>
                <option value="diamond">Losango</option>
              </select>
            </div>
          </div>

          <div className="grid2">
            <div className="fld">
              <label htmlFor="pConnHeadSize" className="lbl scrub" data-scrub="headSize">Tam. Ponta (pt)</label>
              <input id="pConnHeadSize" type="number" min="4" max="24" step="1" className="inp" defaultValue="8" />
            </div>
            <div className="fld" style={{ justifyContent: "flex-end" }}>
              <button id="pConnSwap" type="button" className="btn btn-o" title="Trocar ponta inicial e final">Inverter ⇄</button>
            </div>
          </div>

          <div className="card">
            <div className="fld-row">
              <strong style={{ fontSize: 11 }}>Âncoras Magnéticas</strong>
              <button id="pConnDetach" type="button" className="btn btn-o" style={{ height: 22, fontSize: 10 }} title="Desconectar das formas mantendo a posição atual">Soltar</button>
            </div>
            <p id="pConnAnchorInfo" className="lbl m0" style={{ fontSize: 10, lineHeight: 1.35 }}>Início: Livre • Fim: Livre</p>
            <p className="lbl m0" style={{ fontSize: 10, lineHeight: 1.3 }}>
              Arraste as pontas circulares perto de qualquer objeto para ancorar automaticamente. Segure <b>Shift</b> para ângulos de 45°.
            </p>
          </div>
        </div>
      </details>
    </>
  );
}
