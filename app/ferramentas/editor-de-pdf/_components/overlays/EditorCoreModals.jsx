"use client";

import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Eye,
  Lock,
  Trash2,
  X,
} from "lucide-react";

export default function EditorCoreModals() {
  return (
    <>
      {/* Modal de Fontes */}
      <div id="fontsModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="fontsModalTitle">
        <div className="modal">
          <header className="modal-hd">
            <h2 id="fontsModalTitle" className="modal-title">Fontes (Locais + Google Fonts)</h2>
            <button id="closeFonts" type="button" className="btn btn-ic rounded-full!" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="modal-bd">
            <div id="fontDrop" className="dropzone" tabIndex={0} role="button" aria-label="Importar fontes locais">
              <strong>Importar Fontes Locais (.ttf, .otf, .woff)</strong>
              <p className="lbl m0" style={{ marginTop: 4 }}>Clique ou arraste aqui. Salvas localmente e embutidas no PDF.</p>
            </div>
            <div className="fld">
              <label htmlFor="gfInput" className="lbl">Adicionar Google Font</label>
              <div className="group">
                <input id="gfInput" type="text" className="inp" style={{ flex: 1 }} placeholder="Ex.: Jost, Roboto, Cinzel..." />
                <button id="gfAddBtn" type="button" className="btn btn-p rounded-full! px-4!">Adicionar</button>
              </div>
              <div id="gfWarn" className="card card-ac hidden" style={{ marginTop: 6 }} />
            </div>
            <div className="fld">
              <span className="lbl">Populares (1 clique)</span>
              <div id="gfChips" className="chips" />
            </div>
            <section className="sec-plain">
              <h3 className="sec-t"><span>Fontes Ativas</span></h3>
              <div id="fontsList" className="stack-4" />
            </section>
            <section className="sec-plain">
              <h3 className="sec-t"><span>Substituir Fonte no Projeto</span></h3>
              <div className="grid3">
                <select id="repFrom" className="sel" aria-label="Fonte original" />
                <select id="repTo" className="sel" aria-label="Nova fonte" />
                <button id="btnReplaceFont" type="button" className="btn btn-p rounded-full!">Substituir</button>
              </div>
            </section>
          </div>
        </div>
      </div>

      {/* Modal de Configurações */}
      <div id="settingsModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="settingsModalTitle">
        <div className="modal" style={{ maxWidth: 420 }}>
          <header className="modal-hd">
            <h2 id="settingsModalTitle" className="modal-title">Preferências</h2>
            <button id="closeSettings" type="button" className="btn btn-ic rounded-full!" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="modal-bd">
            <label htmlFor="cfgDark" className="fld-row pointer"><span>Modo Escuro</span><input id="cfgDark" type="checkbox" /></label>
            <label htmlFor="cfgGrid" className="fld-row pointer"><span>Exibir Grade (mm)</span><input id="cfgGrid" type="checkbox" /></label>
            <label htmlFor="cfgSnap" className="fld-row pointer"><span>Snap to Grid (Ímã)</span><input id="cfgSnap" type="checkbox" /></label>
            <label htmlFor="cfgGuides" className="fld-row pointer"><span>Guias Inteligentes</span><input id="cfgGuides" type="checkbox" /></label>
            <label htmlFor="cfgRulers" className="fld-row pointer"><span>Exibir Réguas</span><input id="cfgRulers" type="checkbox" /></label>
            <label htmlFor="cfgMargins" className="fld-row pointer"><span>Margens de Segurança (10 mm)</span><input id="cfgMargins" type="checkbox" /></label>
            <label htmlFor="cfgBadges" className="fld-row pointer"><span>Etiquetas nos Campos PDF</span><input id="cfgBadges" type="checkbox" /></label>
            <label htmlFor="cfgAdobeNoHl" className="fld-row pointer"><span>Desativar destaque azul no Adobe</span><input id="cfgAdobeNoHl" type="checkbox" /></label>
            <label htmlFor="cfgEmbedEditable" className="fld-row pointer"><span>Embutir projeto editável nos PDFs</span><input id="cfgEmbedEditable" type="checkbox" /></label>
            <div className="fld">
              <label htmlFor="cfgDefaultFieldMode" className="lbl">Modo padrão de novos Campos PDF</label>
              <select id="cfgDefaultFieldMode" className="sel" defaultValue="auto">
                <option value="auto">Auto (Sem Limite Máx.)</option>
                <option value="autoMax">Auto (Tam. Máx. Definido)</option>
                <option value="fixed">Fixo (12pt)</option>
              </select>
            </div>
            <section className="sec-plain">
              <p className="lbl m0" style={{ lineHeight: 1.45 }}>
                Atalhos: <b>Ctrl+S</b> (salvar), <b>Ctrl+H</b> (substituir), <b>Ctrl+0</b> (ajustar), <b>F5</b> (apresentar),{" "}
                <b>Alt + Hover</b> (cotas mm), <b>Meio/Direito + Arrastar</b> (mover folha), <b>Tab</b> (recolher painéis).
              </p>
              <button id="btnClearCache" type="button" className="btn btn-o btn-d rounded-full!">
                Limpar Cache Local, Imagens e Fontes
              </button>
            </section>
          </div>
        </div>
      </div>

      {/* Modal de Confirmação Personalizado */}
      <div id="confirmModal" className="modal-bg hidden" style={{ zIndex: 90 }} role="dialog" aria-modal="true" aria-labelledby="confirmTitle">
        <div className="modal" style={{ maxWidth: 380 }}>
          <header className="modal-hd">
            <h2 id="confirmTitle" className="modal-title">Confirmar ação</h2>
            <button id="confirmClose" type="button" className="btn btn-ic rounded-full!" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="modal-bd">
            <p id="confirmMsg" className="m0" style={{ lineHeight: 1.5, color: "var(--text)" }} />
          </div>
          <footer className="modal-ft">
            <button id="confirmCancel" type="button" className="btn btn-o rounded-full! px-4!">Cancelar</button>
            <button id="confirmOk" type="button" className="btn btn-d-fill rounded-full! px-4!">Confirmar</button>
          </footer>
        </div>
      </div>

      {/* Modal: Repetir em Grade */}
      <div id="gridRepeatModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="gridRepeatTitle">
        <form id="gridRepeatForm" className="modal" style={{ maxWidth: 390 }}>
          <header className="modal-hd">
            <h2 id="gridRepeatTitle" className="modal-title">Repetir em Grade</h2>
            <button id="closeGridRepeat" type="button" className="btn btn-ic rounded-full!" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="modal-bd">
            <div className="grid2">
              <div className="fld"><label htmlFor="grCols" className="lbl">Colunas</label><input id="grCols" type="number" className="inp" min="1" max="30" step="1" defaultValue="2" required /></div>
              <div className="fld"><label htmlFor="grRows" className="lbl">Linhas</label><input id="grRows" type="number" className="inp" min="1" max="50" step="1" defaultValue="3" required /></div>
              <div className="fld"><label htmlFor="grGapX" className="lbl">Espaço H (mm)</label><input id="grGapX" type="number" className="inp" min="-50" max="200" step="0.5" defaultValue="5" required /></div>
              <div className="fld"><label htmlFor="grGapY" className="lbl">Espaço V (mm)</label><input id="grGapY" type="number" className="inp" min="-50" max="200" step="0.5" defaultValue="5" required /></div>
            </div>
            <div className="fld">
              <label htmlFor="grOrder" className="lbl">Ordem da numeração dos campos</label>
              <select id="grOrder" className="sel" defaultValue="row">
                <option value="row">Linha por linha (→ depois ↓)</option>
                <option value="col">Coluna por coluna (↓ depois →)</option>
              </select>
            </div>
            <div className="card">
              <p id="grSummary" className="lbl m0" style={{ color: "var(--text)", lineHeight: 1.4 }} />
              <p id="grWarn" className="hint-warn hidden m0">Atenção: parte da grade ultrapassa os limites da página atual.</p>
            </div>
          </div>
          <footer className="modal-ft">
            <button id="cancelGridRepeat" type="button" className="btn btn-o rounded-full! px-4!">Cancelar</button>
            <button type="submit" className="btn btn-p rounded-full! px-4!">Gerar Grade</button>
          </footer>
        </form>
      </div>

      {/* Modal: Localizar e Substituir */}
      <div id="findReplaceModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="findReplaceTitle">
        <div className="modal" style={{ maxWidth: 420 }}>
          <header className="modal-hd">
            <h2 id="findReplaceTitle" className="modal-title">Localizar e Substituir</h2>
            <button id="closeFindReplace" type="button" className="btn btn-ic rounded-full!" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="modal-bd">
            <div className="fld">
              <label htmlFor="frFind" className="lbl">Localizar</label>
              <input id="frFind" type="text" className="inp" placeholder="Digite o texto a procurar..." />
            </div>
            <div className="fld">
              <label htmlFor="frReplace" className="lbl">Substituir por</label>
              <input id="frReplace" type="text" className="inp" placeholder="Novo texto..." />
            </div>
            <label htmlFor="frCase" className="fld-row pointer"><span>Diferenciar maiúsculas/minúsculas</span><input id="frCase" type="checkbox" /></label>
            <label htmlFor="frIncludeFields" className="fld-row pointer"><span>Incluir valores padrão de campos e botões</span><input id="frIncludeFields" type="checkbox" defaultChecked /></label>
            <p id="frStatus" className="lbl m0" style={{ minHeight: 16 }} />
          </div>
          <footer className="modal-ft">
            <button id="frBtnNext" type="button" className="btn btn-o rounded-full! px-3.5!">Próximo</button>
            <button id="frBtnReplace" type="button" className="btn btn-o rounded-full! px-3.5!">Substituir</button>
            <button id="frBtnReplaceAll" type="button" className="btn btn-p rounded-full! px-4!">Substituir Tudo</button>
          </footer>
        </div>
      </div>

      {/* Modal: Guia Rápido de Atalhos (?) */}
      <div id="shortcutsModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="shortcutsTitle">
        <div className="modal" style={{ maxWidth: 560 }}>
          <header className="modal-hd">
            <h2 id="shortcutsTitle" className="modal-title">Atalhos de Teclado &amp; Mouse</h2>
            <button id="closeShortcuts" type="button" className="btn btn-ic rounded-full!" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="modal-bd">
            <div className="shortcuts-grid">
              <div className="card">
                <strong style={{ fontSize: 11, color: "var(--ac)" }}>Ferramentas &amp; Edição</strong>
                <div className="sc-row"><span>Mover / Selecionar</span><kbd className="kbd-pill">V</kbd></div>
                <div className="sc-row"><span>Mover Folha (Mão)</span><kbd className="kbd-pill">H</kbd></div>
                <div className="sc-row"><span>Inserir Texto</span><kbd className="kbd-pill">T</kbd></div>
                <div className="sc-row"><span>Conector Inteligente</span><kbd className="kbd-pill">L</kbd></div>
                <div className="sc-row"><span>Lens OCR (recorte)</span><kbd className="kbd-pill">O</kbd></div>
                <div className="sc-row"><span>Editar texto selecionado</span><kbd className="kbd-pill">Enter / F2</kbd></div>
                <div className="sc-row"><span>Negrito / Itálico / Sublinhado</span><kbd className="kbd-pill">Ctrl+B/I/U</kbd></div>
                <div className="sc-row"><span>Copiar / Colar Estilo</span><kbd className="kbd-pill">Ctrl+Alt+C/V</kbd></div>
                <div className="sc-row"><span>Localizar e Substituir</span><kbd className="kbd-pill">Ctrl+H</kbd></div>
              </div>
              <div className="card">
                <strong style={{ fontSize: 11, color: "var(--ac)" }}>Folha, Navegação &amp; Objetos</strong>
                <div className="sc-row"><span>Desfazer / Refazer</span><kbd className="kbd-pill">Ctrl+Z / Y</kbd></div>
                <div className="sc-row"><span>Duplicar / Agrupar</span><kbd className="kbd-pill">Ctrl+D / G</kbd></div>
                <div className="sc-row"><span>Salvar / Abrir JSON</span><kbd className="kbd-pill">Ctrl+S / O</kbd></div>
                <div className="sc-row"><span>Ajustar Zoom na Tela</span><kbd className="kbd-pill">Ctrl+0</kbd></div>
                <div className="sc-row"><span>Avançar / Recuar camada</span><kbd className="kbd-pill">Ctrl+↑ / ↓</kbd></div>
                <div className="sc-row"><span>Frente / Trás da pilha</span><kbd className="kbd-pill">Ctrl+Shift+↑/↓</kbd></div>
                <div className="sc-row"><span>Abrir / Fechar Formatar</span><kbd className="kbd-pill">Alt+F</kbd></div>
                <div className="sc-row"><span>Modo Foco (recolher painéis)</span><kbd className="kbd-pill">Tab</kbd></div>
                <div className="sc-row"><span>Apresentar em Tela Cheia</span><kbd className="kbd-pill">F5</kbd></div>
                <div className="sc-row"><span>Notas na Apresentação</span><kbd className="kbd-pill">N</kbd></div>
                <div className="sc-row"><span>Cotas de distância (mm)</span><kbd className="kbd-pill">Alt + Hover</kbd></div>
                <div className="sc-row"><span>Mover folha (Pan)</span><kbd className="kbd-pill">Espaço / Meio</kbd></div>
              </div>
            </div>
          </div>
          <footer className="modal-ft">
            <button id="btnCloseShortcutsFt" type="button" className="btn btn-p rounded-full! px-5!">Entendi</button>
          </footer>
        </div>
      </div>

      {/* Modal: Lista de Camadas da Página (acesso sob demanda via Organizar) */}
      <div id="layersModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="layersModalTitle">
        <div className="modal" style={{ maxWidth: 440 }}>
          <header className="modal-hd">
            <h2 id="layersModalTitle" className="modal-title">Camadas da Página</h2>
            <button id="closeLayersModal" type="button" className="btn btn-ic rounded-full!" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="modal-bd">
            <input
              id="laySearch"
              type="search"
              className="inp"
              placeholder="Filtrar objetos por nome ou ID..."
              aria-label="Filtrar camadas"
            />
            <div className="fld-row">
              <button id="laySelAll" type="button" className="btn btn-o" style={{ flex: 1 }}>Todas</button>
              <button id="laySelNone" type="button" className="btn btn-o" style={{ flex: 1 }}>Limpar</button>
            </div>
            <div className="grid6">
              <button id="layFront" type="button" className="btn btn-o btn-ic" title="Trazer para frente (Ctrl+Shift+↑)" aria-label="Trazer para frente">
                <ArrowUpToLine className="ic" aria-hidden="true" />
              </button>
              <button id="layUp" type="button" className="btn btn-o btn-ic" title="Avançar uma camada (Ctrl+↑)" aria-label="Avançar camada">
                <ArrowUp className="ic" aria-hidden="true" />
              </button>
              <button id="layDown" type="button" className="btn btn-o btn-ic" title="Recuar uma camada (Ctrl+↓)" aria-label="Recuar camada">
                <ArrowDown className="ic" aria-hidden="true" />
              </button>
              <button id="layBack" type="button" className="btn btn-o btn-ic" title="Enviar para trás (Ctrl+Shift+↓)" aria-label="Enviar para trás">
                <ArrowDownToLine className="ic" aria-hidden="true" />
              </button>
              <button id="layVis" type="button" className="btn btn-o btn-ic" title="Alternar visibilidade" aria-label="Alternar visibilidade">
                <Eye className="ic" aria-hidden="true" />
              </button>
              <button id="layLock" type="button" className="btn btn-o btn-ic" title="Alternar bloqueio" aria-label="Alternar bloqueio">
                <Lock className="ic" aria-hidden="true" />
              </button>
            </div>
            <div className="fld-row">
              <button id="layGroup" type="button" className="btn btn-o" style={{ flex: 1 }}>Agrupar</button>
              <select id="layMovePage" className="sel" style={{ flex: 1 }} aria-label="Mover elementos para página" />
              <button id="layDel" type="button" className="btn btn-o btn-d btn-ic" title="Excluir camadas selecionadas" aria-label="Excluir">
                <Trash2 className="ic" aria-hidden="true" />
              </button>
            </div>
            <div id="layersList" className="stack-4" style={{ maxHeight: 280, overflowY: "auto" }} />
          </div>
          <footer className="modal-ft">
            <button id="btnCloseLayersFt" type="button" className="btn btn-p rounded-full! px-5!">Concluir</button>
          </footer>
        </div>
      </div>

      {/* Modal: Galeria de Modelos & Temas (estilo Google Slides) */}
      <div id="templatesModal" className="modal-bg hidden" role="dialog" aria-modal="true" aria-labelledby="templatesModalTitle">
        <div className="modal" style={{ maxWidth: 680 }}>
          <header className="modal-hd">
            <div className="group">
              <h2 id="templatesModalTitle" className="modal-title">Galeria de Modelos &amp; Temas</h2>
              <span className="save-tag-pill">1 clique</span>
            </div>
            <button id="closeTemplatesModal" type="button" className="btn btn-ic rounded-full!" aria-label="Fechar">
              <X className="ic" aria-hidden="true" />
            </button>
          </header>
          <div className="modal-bd">
            <section className="stack-6">
              <div className="fld-row">
                <strong style={{ fontSize: 12 }}>Modelos Prontos</strong>
                <span className="lbl">Substitui o documento atual (pode desfazer com Ctrl+Z)</span>
              </div>
              <div id="templatesGrid" className="tpl-grid" />
            </section>

            <section className="sec-plain">
              <div className="fld-row">
                <strong style={{ fontSize: 12 }}>Aplicar Tema ao Documento Atual</strong>
                <span className="lbl">Atualiza cores e fontes vinculadas ao tema</span>
              </div>
              <div id="modalThemePresets" className="theme-presets-grid theme-presets-grid--wide" />
            </section>
          </div>
          <footer className="modal-ft">
            <button id="btnCloseTemplatesFt" type="button" className="btn btn-o rounded-full! px-4!">Fechar</button>
          </footer>
        </div>
      </div>
    </>
  );
}
