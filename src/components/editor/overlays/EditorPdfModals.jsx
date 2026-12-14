"use client";

import { ChevronLeft, ChevronRight, FolderOpen, HardDrive, Image as ImageIcon, Plus, Upload, X } from "lucide-react";

export default function EditorPdfModals() {
  return (
    <>
      {/* Modal: Pré-visualização de PDF e Preflight */}
      <div id="pdfPreviewModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="pdfPreviewTitle">
        <div className="modal modal-wide">
          <header className="modal-hd">
            <div className="group">
              <h2 id="pdfPreviewTitle" className="modal-title">Pré-visualização &amp; Preflight do PDF</h2>
              <span id="pdfMetaTag" className="save-tag">Gerando...</span>
            </div>
            <button id="closePdfPreview" type="button" className="btn btn-ic !rounded-full" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="pdf-preview-body">
            <aside className="preflight-pane" aria-label="Diagnóstico pré-exportação">
              <h3 className="sec-t" style={{ marginBottom: 4 }}><span>Opções de Exportação</span></h3>
              <div className="card">
                <label htmlFor="expEmbedProject" className="fld-row pointer" title="Anexa o JSON editável dentro do PDF para reabrir e editar todas as camadas depois">
                  <span>PDF Autoeditável</span>
                  <input id="expEmbedProject" type="checkbox" defaultChecked />
                </label>
                <label htmlFor="expFlatten" className="fld-row pointer" title="Converte campos preenchidos em desenho fixo (trava edição no PDF)">
                  <span>Achatar campos (Flatten)</span>
                  <input id="expFlatten" type="checkbox" />
                </label>
                <div className="fld">
                  <label htmlFor="expQuality" className="lbl">Otimização de tamanho (Imagens)</label>
                  <select id="expQuality" className="sel" defaultValue="high">
                    <option value="high">Alta — Qualidade original</option>
                    <option value="balanced">Equilibrada — Web (mais leve)</option>
                    <option value="compact">Compacta — E-mail (menor KB)</option>
                  </select>
                </div>
                <div className="fld">
                  <label htmlFor="expPageRange" className="lbl">Intervalo de páginas (opcional)</label>
                  <input id="expPageRange" type="text" className="inp status-mono" placeholder="Ex.: 1-3, 5 (vazio = todas)" />
                </div>
              </div>

              <h3 className="sec-t" style={{ marginTop: 6, marginBottom: 4 }}><span>Checklist Preflight</span></h3>
              <div id="preflightList" className="stack-6" />
            </aside>
            <div className="pdf-frame-wrap">
              <iframe id="pdfPreviewFrame" className="pdf-frame" title="Pré-visualização do documento PDF" />
            </div>
          </div>
          <footer className="modal-ft">
            <button id="btnOpenExportImagesFromPreview" type="button" className="btn btn-o !rounded-full !px-4" title="Exportar páginas como imagens PNG ou JPEG">
              <ImageIcon className="ic" aria-hidden="true" />
              <span>Exportar PNG/JPG</span>
            </button>
            <button id="btnSplitPdf" type="button" className="btn btn-o !rounded-full !px-4" title="Baixa cada página do intervalo como um PDF separado">Dividir PDF</button>
            <button id="btnRefreshPdfPreview" type="button" className="btn btn-o !rounded-full !px-4">Atualizar Prévia</button>
            <button id="btnDownloadPreviewPdf" type="button" className="btn btn-p !rounded-full !px-5">Baixar PDF</button>
          </footer>
        </div>
      </div>

      {/* Modal: Mala Direta em Lote via CSV */}
      <div id="mailMergeModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="mailMergeTitle">
        <div className="modal modal-mm">
          <header className="modal-hd">
            <div className="group">
              <h2 id="mailMergeTitle" className="modal-title">Mala Direta em Lote (CSV)</h2>
              <span id="mmFileBadge" className="save-tag">Nenhum CSV carregado</span>
            </div>
            <button id="closeMailMerge" type="button" className="btn btn-ic !rounded-full" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="modal-bd">
            <div className="grid2">
              <div id="mmDrop" className="dropzone" tabIndex={0} role="button" aria-label="Carregar arquivo CSV">
                <strong>Carregar Planilha (.csv)</strong>
                <p className="lbl m0" style={{ marginTop: 4 }}>Clique ou arraste aqui (aceita vírgula ou ponto e vírgula).</p>
              </div>
              <div className="card" style={{ justifyContent: "space-between" }}>
                <div>
                  <strong style={{ fontSize: 11 }}>Como vincular colunas do CSV</strong>
                  <p className="lbl m0" style={{ fontSize: 10, lineHeight: 1.4, marginTop: 3 }}>
                    • Em textos/tabelas, use <b>{"{{nome_da_coluna}}"}</b>.<br />
                    • Em campos PDF, use o mesmo nome em <b>ID do Campo</b>.
                  </p>
                </div>
                <button id="mmDownloadTpl" type="button" className="btn btn-o !rounded-full" title="Gera uma planilha CSV pronta com os campos e variáveis do seu documento">Baixar CSV Modelo</button>
              </div>
            </div>

            <div id="mmLoadedWrap" className="stack-10 hidden">
              <div className="fld">
                <div className="fld-row">
                  <span className="lbl">Colunas detectadas (clique para copiar {"{{variável}}"})</span>
                  <span id="mmMatchSummary" className="save-tag" />
                </div>
                <div id="mmColsChips" className="chips" />
              </div>

              <div className="card">
                <div className="fld-row">
                  <strong style={{ fontSize: 11 }}>Prévia dos Dados (primeiras linhas)</strong>
                  <div className="group">
                    <label htmlFor="mmLivePreview" className="fld-row pointer" style={{ gap: 5 }}>
                      <span className="lbl">Visualizar na folha</span>
                      <input id="mmLivePreview" type="checkbox" />
                    </label>
                    <button id="mmPrevRow" type="button" className="btn btn-o btn-ic" style={{ height: 22, width: 22 }} title="Registro anterior">‹</button>
                    <span id="mmRowCounter" className="lbl status-mono">1 / 1</span>
                    <button id="mmNextRow" type="button" className="btn btn-o btn-ic" style={{ height: 22, width: 22 }} title="Próximo registro">›</button>
                  </div>
                </div>
                <div id="mmTableWrap" className="mm-table-wrap" />
              </div>

              <div className="grid2">
                <div className="fld">
                  <label htmlFor="mmOutputMode" className="lbl">Modo de Exportação</label>
                  <select id="mmOutputMode" className="sel" defaultValue="single">
                    <option value="single">PDF Único Multipágina (todos os registros)</option>
                    <option value="individual">PDFs Individuais (1 arquivo por linha)</option>
                  </select>
                </div>
                <div className="fld">
                  <label htmlFor="mmRowRange" className="lbl">Intervalo de linhas (opcional)</label>
                  <input id="mmRowRange" type="text" className="inp status-mono" placeholder="Ex.: 1-10, 15 (vazio = todas)" />
                </div>
              </div>

              <div id="mmFilenameWrap" className="fld hidden">
                <label htmlFor="mmNamePattern" className="lbl">Padrão de nome dos arquivos individuais</label>
                <input id="mmNamePattern" type="text" className="inp status-mono" defaultValue="{{title}}_{{row}}" placeholder="Ex.: Certificado_{{nome}}" />
              </div>

              <label htmlFor="mmFlatten" className="fld-row pointer">
                <span>Achatar campos no PDF gerado (Flatten — recomendado para certificados/recibos)</span>
                <input id="mmFlatten" type="checkbox" defaultChecked />
              </label>

              <div id="mmProgressWrap" className="card hidden">
                <div className="fld-row">
                  <span id="mmProgressText" className="lbl">Processando...</span>
                  <span id="mmProgressPct" className="lbl status-mono">0%</span>
                </div>
                <div className="mm-progress-track"><div id="mmProgressBar" className="mm-progress-bar" /></div>
              </div>
            </div>
          </div>
          <footer className="modal-ft">
            <button id="mmClearBtn" type="button" className="btn btn-o btn-d hidden !rounded-full !px-4">Remover CSV</button>
            <button id="mmCancelBtn" type="button" className="btn btn-o !rounded-full !px-4">Fechar</button>
            <button id="mmGenerateBtn" type="button" className="btn btn-p !rounded-full !px-5" disabled>Gerar PDFs em Lote</button>
          </footer>
        </div>
      </div>

      {/* Modal: Texto PDF & OCR Avançado */}
      <div id="pdfOcrModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="pdfOcrTitle">
        <div className="modal modal-ocr">
          <header className="modal-hd">
            <div className="group">
              <h2 id="pdfOcrTitle" className="modal-title">Texto PDF &amp; OCR Avançado</h2>
              <span id="ocrTargetBadge" className="save-tag">Página atual</span>
            </div>
            <button id="closePdfOcr" type="button" className="btn btn-ic !rounded-full" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="modal-bd">
            <div className="card card-ac">
              <div className="fld-row">
                <div>
                  <strong style={{ fontSize: 12 }}>Modo Google Lens (Recorte Direto na Folha)</strong>
                  <p className="lbl m0" style={{ fontSize: 10, marginTop: 2, color: "var(--text)" }}>
                    Arraste um retângulo sobre qualquer trecho de PDF, print ou foto na folha — muito mais rápido e preciso.
                  </p>
                </div>
                <button id="btnOcrLensArea" type="button" className="btn btn-p !rounded-full !px-4" title="Ativar ferramenta Lens OCR (Tecla O)">
                  Selecionar Área (O)
                </button>
              </div>
            </div>

            <section className="card">
              <div className="fld-row">
                <strong style={{ fontSize: 12 }}>1. Texto Nativo de PDF Importado (100% Preciso)</strong>
                <span id="pdfNativeStatus" className="save-tag">PDF vetorial</span>
              </div>
              <p className="lbl m0" style={{ lineHeight: 1.4 }}>
                Para PDFs digitais (não escaneados), lê o texto direto do arquivo vetorial com fidelidade exata e amostra a cor do fundo/tinta automaticamente.
              </p>
              <div className="grid3">
                <button id="btnPdfInteractiveEdit" type="button" className="btn btn-p !rounded-full" title="Destaca os textos clicáveis na folha atual">Selecionar na Folha</button>
                <button id="btnPdfConvertPage" type="button" className="btn btn-o !rounded-full" title="Converte todos os textos desta página de uma vez">Converter Página</button>
                <button id="btnPdfConvertAllPages" type="button" className="btn btn-o !rounded-full" title="Converte textos em todas as páginas com PDF">Todas as Páginas</button>
              </div>
            </section>

            <section className="card">
              <div className="fld-row">
                <strong style={{ fontSize: 12 }}>2. OCR — Imagens, Prints e PDFs Escaneados</strong>
                <span id="ocrEngineTag" className="save-tag">Local Avançado</span>
              </div>

              <div className="fld">
                <label htmlFor="ocrEngine" className="lbl">Motor de Reconhecimento</label>
                <select id="ocrEngine" className="sel" defaultValue="local">
                  <option value="local">Local Avançado (Tesseract + Pré-processamento — Ilimitado)</option>
                  <option value="native">Nativo do Navegador (Chrome TextDetector API)</option>
                </select>
                <p id="ocrEngineHint" className="lbl m0" style={{ fontSize: 10, lineHeight: 1.35 }} />
              </div>

              <div className="grid2">
                <div className="fld">
                  <label htmlFor="ocrTarget" className="lbl">Origem da Imagem</label>
                  <select id="ocrTarget" className="sel" defaultValue="page">
                    <option value="page">Página atual (PDF, fundo e imagens)</option>
                    <option value="batch">Várias páginas (OCR em lote)</option>
                    <option value="image">Imagem selecionada na folha</option>
                  </select>
                </div>
                <div className="fld">
                  <label htmlFor="ocrLang" className="lbl">Idioma do Texto</label>
                  <select id="ocrLang" className="sel" defaultValue="por">
                    <option value="por">Português (por)</option>
                    <option value="eng">Inglês (eng)</option>
                    <option value="spa">Espanhol (spa)</option>
                    <option value="por+eng">Português + Inglês</option>
                  </select>
                </div>
              </div>

              <div id="wrapOcrBatchRange" className="fld hidden">
                <label htmlFor="ocrBatchRange" className="lbl">Intervalo de páginas para OCR em lote</label>
                <input
                  id="ocrBatchRange"
                  type="text"
                  className="inp status-mono"
                  placeholder="Ex.: 1-5, 8 (deixe vazio para todas as páginas)"
                />
              </div>

              <div className="grid2">
                <div className="fld" id="wrapOcrPreprocess">
                  <label htmlFor="ocrPreprocess" className="lbl">Filtro de Imagem (Pré-OCR)</label>
                  <select id="ocrPreprocess" className="sel" defaultValue="auto">
                    <option value="auto">Automático (Detecta Dark Mode)</option>
                    <option value="scan">Documento / Foto (Alto Contraste B&amp;W)</option>
                    <option value="dark">Print Modo Escuro (Inverter)</option>
                    <option value="raw">Original (Sem filtro)</option>
                  </select>
                </div>
                <div className="fld">
                  <label htmlFor="ocrInsertMode" className="lbl">Após Reconhecer</label>
                  <select id="ocrInsertMode" className="sel" defaultValue="lens">
                    <option value="lens">Destacar na Folha (Estilo Google Lens)</option>
                    <option value="overlay">Converter Tudo em Caixas Editáveis</option>
                    <option value="single">Inserir como 1 Caixa de Texto</option>
                    <option value="extract">Apenas Extrair Texto abaixo</option>
                  </select>
                </div>
              </div>

              <div id="ocrProgressWrap" className="card hidden" style={{ background: "var(--panel)" }}>
                <div className="fld-row">
                  <span id="ocrProgressText" className="lbl">Iniciando OCR...</span>
                  <span id="ocrProgressPct" className="lbl status-mono">0%</span>
                </div>
                <div className="mm-progress-track"><div id="ocrProgressBar" className="mm-progress-bar" /></div>
              </div>

              <div id="ocrResultWrap" className="fld hidden">
                <div className="fld-row">
                  <label htmlFor="ocrResultText" className="lbl">Texto Reconhecido</label>
                  <div className="group">
                    <button id="btnOcrCopyText" type="button" className="btn btn-o" style={{ height: 22, fontSize: 10 }}>Copiar</button>
                    <button id="btnOcrInsertBox" type="button" className="btn btn-p" style={{ height: 22, fontSize: 10 }}>Inserir na Folha</button>
                  </div>
                </div>
                <textarea id="ocrResultText" rows={5} className="inp textarea-auto ocr-result-box" />
              </div>

              <div className="fld-row" style={{ justifyContent: "flex-end", marginTop: 2 }}>
                <button id="btnOcrCancel" type="button" className="btn btn-o btn-d hidden !rounded-full !px-4">Cancelar OCR</button>
                <button id="btnOcrRun" type="button" className="btn btn-p !rounded-full !px-5">Executar OCR</button>
              </div>
            </section>
          </div>
          <footer className="modal-ft">
            <button id="btnClosePdfOcrFt" type="button" className="btn btn-o !rounded-full !px-4">Fechar</button>
          </footer>
        </div>
      </div>


      {/* Modal: Mesclar Múltiplos PDFs (estilo Adobe Acrobat) */}
      <div id="mergePdfModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="mergePdfTitle">
        <div className="modal" style={{ maxWidth: 640 }}>
          <header className="modal-hd">
            <div className="group">
              <h2 id="mergePdfTitle" className="modal-title">Mesclar Múltiplos PDFs</h2>
              <span id="mergePdfBadge" className="save-tag-pill">0 arquivos</span>
            </div>
            <button id="closeMergePdf" type="button" className="btn btn-ic !rounded-full" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="modal-bd">
            <div id="mergePdfDrop" className="dropzone" tabIndex={0} role="button" aria-label="Selecionar arquivos PDF para mesclar">
              <strong>Adicionar arquivos PDF (.pdf)</strong>
              <p className="lbl m0" style={{ marginTop: 4 }}>
                Clique ou arraste 2 ou mais PDFs aqui. Você pode reordenar e escolher intervalos de páginas por arquivo.
              </p>
            </div>

            <div id="mergePdfList" className="stack-6" />

            <div className="fld">
              <label htmlFor="mergePdfOutputName" className="lbl">Nome do arquivo mesclado</label>
              <input
                id="mergePdfOutputName"
                type="text"
                className="inp"
                defaultValue="Documento_Mesclado"
                placeholder="Ex.: Proposta_Completa"
              />
            </div>

            <div id="mergePdfProgressWrap" className="card hidden">
              <div className="fld-row">
                <span id="mergePdfProgressText" className="lbl">Combinando PDFs...</span>
                <span id="mergePdfProgressPct" className="lbl status-mono">0%</span>
              </div>
              <div className="mm-progress-track"><div id="mergePdfProgressBar" className="mm-progress-bar" /></div>
            </div>
          </div>
          <footer className="modal-ft">
            <button id="btnMergePdfClear" type="button" className="btn btn-o btn-d hidden !rounded-full !px-3.5">Limpar lista</button>
            <button id="btnMergePdfClose" type="button" className="btn btn-o !rounded-full !px-4">Fechar</button>
            <button id="btnMergePdfImport" type="button" className="btn btn-o !rounded-full !px-4" disabled title="Abre as páginas combinadas dentro do editor para continuar editando">
              Abrir no Editor
            </button>
            <button id="btnMergePdfDownload" type="button" className="btn btn-p !rounded-full !px-5" disabled>
              Baixar PDF Mesclado
            </button>
          </footer>
        </div>
      </div>


      {/* Modal: Exportar Páginas como Imagens (PNG / JPEG) */}
      <div id="exportImagesModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="exportImagesTitle">
        <div className="modal" style={{ maxWidth: 450 }}>
          <header className="modal-hd">
            <div className="group">
              <h2 id="exportImagesTitle" className="modal-title">Exportar como Imagens</h2>
              <span className="save-tag-pill">PNG / JPEG</span>
            </div>
            <button id="closeExportImages" type="button" className="btn btn-ic !rounded-full" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="modal-bd">
            <div className="grid2">
              <div className="fld">
                <label htmlFor="imgExpFormat" className="lbl">Formato da imagem</label>
                <select id="imgExpFormat" className="sel" defaultValue="png">
                  <option value="png">PNG (Nitidez máxima)</option>
                  <option value="jpeg">JPEG (Arquivo menor)</option>
                </select>
              </div>
              <div className="fld">
                <label htmlFor="imgExpScale" className="lbl">Resolução</label>
                <select id="imgExpScale" className="sel" defaultValue="2">
                  <option value="1">Padrão (1x — ~96 DPI)</option>
                  <option value="2">Alta (2x — ~192 DPI)</option>
                  <option value="3">Impressão (3x — ~288 DPI)</option>
                </select>
              </div>
            </div>

            <div className="fld">
              <label htmlFor="imgExpScope" className="lbl">Quais páginas exportar</label>
              <select id="imgExpScope" className="sel" defaultValue="current">
                <option value="current">Apenas a página atual</option>
                <option value="all">Todas as páginas do documento</option>
                <option value="range">Intervalo personalizado</option>
              </select>
            </div>

            <div id="wrapImgExpRange" className="fld hidden">
              <label htmlFor="imgExpRange" className="lbl">Intervalo de páginas</label>
              <input id="imgExpRange" type="text" className="inp status-mono" placeholder="Ex.: 1-3, 5" />
            </div>

            <div id="wrapImgExpQuality" className="fld hidden">
              <div className="fld-row">
                <label htmlFor="imgExpQuality" className="lbl">Qualidade JPEG</label>
                <span id="valImgExpQuality" className="lbl status-mono">92%</span>
              </div>
              <input id="imgExpQuality" type="range" min="60" max="100" step="2" defaultValue="92" />
            </div>

            <div id="imgExpProgressWrap" className="card hidden">
              <div className="fld-row">
                <span id="imgExpProgressText" className="lbl">Preparando...</span>
                <span id="imgExpProgressPct" className="lbl status-mono">0%</span>
              </div>
              <div className="mm-progress-track"><div id="imgExpProgressBar" className="mm-progress-bar" /></div>
            </div>
          </div>
          <footer className="modal-ft">
            <button id="btnCancelExportImages" type="button" className="btn btn-o !rounded-full !px-4">Fechar</button>
            <button id="btnRunExportImages" type="button" className="btn btn-p !rounded-full !px-5">Baixar Imagens</button>
          </footer>
        </div>
      </div>

      {/* Modal: Meus Documentos (Navegador + Salvamento Contínuo no PC) */}
      <div id="docsModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="docsModalTitle">
        <div className="modal" style={{ maxWidth: 660 }}>
          <header className="modal-hd">
            <div className="group">
              <h2 id="docsModalTitle" className="modal-title">Meus Documentos</h2>
              <span id="docsSyncStatusPill" className="save-tag-pill">Salvando neste navegador</span>
            </div>
            <button id="closeDocsModal" type="button" className="btn btn-ic !rounded-full" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>

          <div className="modal-bd">
            {/* Salvamento contínuo direto no disco do usuário */}
            <div className="card card-ac">
              <div className="fld-row">
                <div className="min-w-0">
                  <strong style={{ fontSize: 12 }}>Salvamento contínuo direto no seu PC</strong>
                  <p id="localSyncStatusText" className="lbl m0" style={{ fontSize: 11, marginTop: 2, color: "var(--text)" }}>
                    Escolha um arquivo .json em qualquer pasta do seu PC para gravar automaticamente cada alteração.
                  </p>
                </div>
              </div>
              <div className="group" style={{ flexWrap: "wrap", gap: 6 }}>
                <button id="btnLinkLocalFile" type="button" className="btn btn-p !rounded-full !px-3.5">
                  <HardDrive className="ic ic-xs" aria-hidden="true" />
                  <span>Vincular novo arquivo no PC</span>
                </button>
                <button id="btnOpenLocalFile" type="button" className="btn btn-o !rounded-full !px-3.5">
                  <FolderOpen className="ic ic-xs" aria-hidden="true" />
                  <span>Abrir arquivo do PC</span>
                </button>
                <button id="btnUnlinkLocalFile" type="button" className="btn btn-o btn-d hidden !rounded-full !px-3">
                  Desvincular
                </button>
              </div>
            </div>

            {/* Busca + Novo documento */}
            <div className="fld-row">
              <input
                id="docsSearch"
                type="search"
                className="inp"
                style={{ flex: 1 }}
                placeholder="Filtrar documentos salvos neste navegador..."
                aria-label="Filtrar documentos"
              />
              <button id="btnDocsNew" type="button" className="btn btn-p !rounded-full !px-4">
                <Plus className="ic ic-xs" aria-hidden="true" />
                <span>Novo documento</span>
              </button>
            </div>

            {/* Lista de documentos salvos localmente */}
            <div id="localDocsList" className="stack-6 docs-list-scroll" />
          </div>

          <footer className="modal-ft">
            <button id="btnCloseDocsFt" type="button" className="btn btn-o !rounded-full !px-4">Fechar</button>
          </footer>
        </div>
      </div>

      {/* Overlay: Modo Apresentação em Tela Cheia */}
      <div id="presentOverlay" className="present-overlay hidden" role="dialog" aria-modal="true" aria-label="Modo apresentação">
        <div id="presentViewport" className="present-viewport">
          <div id="presentStageWrap" className="present-stage-wrap">
            <div id="presentStage" className="present-stage" />
          </div>
        </div>

        <div id="presentCurtain" className="present-curtain hidden" aria-hidden="true" />
        <div id="presentLaser" className="present-laser hidden" aria-hidden="true" />
        <div id="presentGrid" className="present-grid hidden" aria-label="Visão geral dos slides" />
        <aside id="presentNotesPanel" className="present-notes-panel hidden" aria-label="Notas do apresentador">
          <div className="present-notes-hd">
            <strong>Notas do apresentador</strong>
            <span className="lbl">Tecla N para ocultar</span>
          </div>
          <p id="presentNotesText" className="present-notes-body m0" />
        </aside>

        <div className="present-bar" id="presentBar">
          <button id="presPrev" type="button" className="btn btn-ic" title="Slide anterior (←)" aria-label="Slide anterior">
            <ChevronLeft className="ic" aria-hidden="true" />
          </button>
          <span id="presCounter" className="status-mono" style={{ padding: "0 6px", fontWeight: 700 }}>1 / 1</span>
          <button id="presNext" type="button" className="btn btn-ic" title="Próximo slide (→ ou Espaço)" aria-label="Próximo slide">
            <ChevronRight className="ic" aria-hidden="true" />
          </button>

          <div className="sep" role="separator" />

          <select id="presTransition" className="sel" style={{ width: 98, height: 24 }} title="Transição entre slides" aria-label="Transição" defaultValue="fade">
            <option value="none">Sem transição</option>
            <option value="fade">Suave (Fade)</option>
            <option value="slide">Deslizar</option>
          </select>

          <button id="presLaserBtn" type="button" className="btn" title="Ponteiro Laser (L)">Laser</button>
          <button id="presBlackBtn" type="button" className="btn" title="Tela Preta (B)">Preta</button>
          <button id="presNotesBtn" type="button" className="btn" title="Notas do apresentador (N)">Notas</button>
          <button id="presGridBtn" type="button" className="btn" title="Visão Geral (G)">Grade</button>

          <div className="sep" role="separator" />

          <button id="presExit" type="button" className="btn btn-d" title="Sair da apresentação (Esc)">Sair</button>
        </div>
      </div>

      {/* Overlay de Drag & Drop de Arquivos */}
      <div id="fileDropOverlay" className="file-drop-overlay hidden" aria-hidden="true">
        <div className="file-drop-card">
          <Upload className="h-7 w-7 text-[var(--ac)]" aria-hidden="true" />
          <strong>Solte os arquivos para importar</strong>
          <span className="lbl">
            PDF (.pdf), Planilha (.csv), Imagens (.png, .jpg, .webp), Projeto (.json) ou Fontes (.ttf, .otf, .woff)
          </span>
        </div>
      </div>

      {/* Elementos flutuantes de feedback visual */}
      <div id="marqueeBox" className="hidden" aria-hidden="true" />
      <div id="ocrScanBox" className="ocr-scan-box hidden" aria-hidden="true" />
      <div id="hudBox" className="hidden" aria-hidden="true" />
      <div id="toast" className="hidden" role="status" aria-live="polite" />
    </>
  );
}
