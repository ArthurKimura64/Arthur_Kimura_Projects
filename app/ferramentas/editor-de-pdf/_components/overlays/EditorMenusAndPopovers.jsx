"use client";

import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpRight,
  ArrowUpToLine,
  Ban,
  CheckSquare,
  CircleDot,
  Clipboard,
  Copy,
  Download,
  Eraser,
  Eye,
  FilePlus2,
  HardDrive,
  FileUp,
  Files,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  FormInput,
  Group,
  Hexagon,
  Highlighter,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  ListFilter,
  ListOrdered,
  Lock,
  MousePointerClick,
  PlusSquare,
  Redo2,
  Save,
  ScanText,
  Search,
  Settings,
  Table2,
  TableProperties,
  Trash2,
  Type,
  Undo2,
  Ungroup,
} from "lucide-react";

export default function EditorMenusAndPopovers() {
  return (
    <>
      {/* Menu Dropdown: Arquivo */}
      <menu id="fileMenuPop" className="ctx-menu menu-pop hidden" role="menu" aria-label="Menu Arquivo">
        <button id="btnNew" type="button" className="ctx-item" role="menuitem">
          <span className="menu-item-l"><FilePlus2 className="ic" aria-hidden="true" />Novo documento</span>
        </button>
        <button id="btnOpenTemplates" type="button" className="ctx-item" role="menuitem">
          <span className="menu-item-l"><LayoutTemplate className="ic" aria-hidden="true" />Galeria de modelos...</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="open-docs">
          <span className="menu-item-l"><FolderOpen className="ic" aria-hidden="true" />Meus Documentos...</span>
        </button>
        <div className="menu-div" role="separator" />
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="link-pc">
          <span className="menu-item-l"><HardDrive className="ic" aria-hidden="true" />Salvamento contínuo no PC...</span>
        </button>
        <button id="btnOpen" type="button" className="ctx-item" role="menuitem">
          <span className="menu-item-l"><FolderOpen className="ic" aria-hidden="true" />Abrir arquivo (.json)</span>
          <kbd className="kbd">Ctrl+O</kbd>
        </button>
        <button id="btnSave" type="button" className="ctx-item" role="menuitem">
          <span className="menu-item-l"><Save className="ic" aria-hidden="true" />Baixar cópia (.json)</span>
          <kbd className="kbd">Ctrl+S</kbd>
        </button>
        <div className="menu-div" role="separator" />
        <button id="btnImportPdf" type="button" className="ctx-item" role="menuitem">
          <span className="menu-item-l"><FileUp className="ic" aria-hidden="true" />Importar PDF base</span>
        </button>
        <button id="btnMergePdfs" type="button" className="ctx-item" role="menuitem">
          <span className="menu-item-l"><Files className="ic" aria-hidden="true" />Mesclar múltiplos PDFs...</span>
        </button>
        <div className="menu-div" role="separator" />
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="page-settings">
          <span className="menu-item-l"><Settings className="ic" aria-hidden="true" />Configuração da página</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="preview">
          <span className="menu-item-l"><Eye className="ic" aria-hidden="true" />Pré-visualizar &amp; Preflight</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="export-images">
          <span className="menu-item-l"><ImageIcon className="ic" aria-hidden="true" />Exportar como imagens (PNG/JPG)...</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="export">
          <span className="menu-item-l"><Download className="ic" aria-hidden="true" />Exportar PDF</span>
        </button>
      </menu>

      {/* Menu Dropdown: Editar */}
      <menu id="editMenuPop" className="ctx-menu menu-pop hidden" role="menu" aria-label="Menu Editar">
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="undo">
          <span className="menu-item-l"><Undo2 className="ic" aria-hidden="true" />Desfazer</span>
          <kbd className="kbd">Ctrl+Z</kbd>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="redo">
          <span className="menu-item-l"><Redo2 className="ic" aria-hidden="true" />Refazer</span>
          <kbd className="kbd">Ctrl+Y</kbd>
        </button>
        <div className="menu-div" role="separator" />
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="copy">
          <span className="menu-item-l"><Copy className="ic" aria-hidden="true" />Copiar</span>
          <kbd className="kbd">Ctrl+C</kbd>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="paste">
          <span className="menu-item-l"><Clipboard className="ic" aria-hidden="true" />Colar</span>
          <kbd className="kbd">Ctrl+V</kbd>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="dup">
          <span className="menu-item-l"><Copy className="ic" aria-hidden="true" />Duplicar</span>
          <kbd className="kbd">Ctrl+D</kbd>
        </button>
        <button type="button" className="ctx-item btn-d" role="menuitem" data-menu-act="del">
          <span className="menu-item-l"><Trash2 className="ic" aria-hidden="true" />Excluir</span>
          <kbd className="kbd">Del</kbd>
        </button>
        <div className="menu-div" role="separator" />
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="find">
          <span className="menu-item-l"><Search className="ic" aria-hidden="true" />Localizar e Substituir</span>
          <kbd className="kbd">Ctrl+H</kbd>
        </button>
      </menu>

      {/* Menu Dropdown: Inserir */}
      <menu id="insertMenuPop" className="ctx-menu menu-pop hidden" role="menu" aria-label="Menu Inserir">
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="tool-text">
          <span className="menu-item-l"><Type className="ic" aria-hidden="true" />Caixa de texto</span>
          <kbd className="kbd">T</kbd>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="insert-img">
          <span className="menu-item-l"><ImageIcon className="ic" aria-hidden="true" />Imagem do computador</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="tool-shape">
          <span className="menu-item-l"><Hexagon className="ic" aria-hidden="true" />Forma geométrica</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="tool-connector">
          <span className="menu-item-l"><ArrowUpRight className="ic" aria-hidden="true" />Conector / Seta</span>
          <kbd className="kbd">L</kbd>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="tool-table">
          <span className="menu-item-l"><Table2 className="ic" aria-hidden="true" />Tabela</span>
        </button>
        <div className="menu-div" role="separator" />
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="tool-textfield">
          <span className="menu-item-l"><FormInput className="ic" aria-hidden="true" />Campo de Texto PDF</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="tool-checkbox">
          <span className="menu-item-l"><CheckSquare className="ic" aria-hidden="true" />Checkbox PDF</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="tool-dropdown">
          <span className="menu-item-l"><ListFilter className="ic" aria-hidden="true" />Lista Suspensa PDF</span>
        </button>
        <div className="menu-div" role="separator" />
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="add-page">
          <span className="menu-item-l"><PlusSquare className="ic" aria-hidden="true" />Nova página / slide</span>
        </button>
      </menu>

      {/* Menu Dropdown: Organizar (Ordenação de camadas igual ao Google Slides!) */}
      <menu id="arrangeMenuPop" className="ctx-menu menu-pop hidden" role="menu" aria-label="Menu Organizar">
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="front">
          <span className="menu-item-l"><ArrowUpToLine className="ic" aria-hidden="true" />Trazer para a frente</span>
          <kbd className="kbd">Ctrl+Shift+↑</kbd>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="up">
          <span className="menu-item-l"><ArrowUp className="ic" aria-hidden="true" />Avançar um nível</span>
          <kbd className="kbd">Ctrl+↑</kbd>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="down">
          <span className="menu-item-l"><ArrowDown className="ic" aria-hidden="true" />Recuar um nível</span>
          <kbd className="kbd">Ctrl+↓</kbd>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="back">
          <span className="menu-item-l"><ArrowDownToLine className="ic" aria-hidden="true" />Enviar para trás</span>
          <kbd className="kbd">Ctrl+Shift+↓</kbd>
        </button>
        <div className="menu-div" role="separator" />
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="group">
          <span className="menu-item-l"><Group className="ic" aria-hidden="true" />Agrupar</span>
          <kbd className="kbd">Ctrl+G</kbd>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="ungroup">
          <span className="menu-item-l"><Ungroup className="ic" aria-hidden="true" />Desagrupar</span>
          <kbd className="kbd">Ctrl+Shift+G</kbd>
        </button>
        <div className="menu-div" role="separator" />
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="flip-h">
          <span className="menu-item-l"><FlipHorizontal2 className="ic" aria-hidden="true" />Espelhar horizontalmente</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="flip-v">
          <span className="menu-item-l"><FlipVertical2 className="ic" aria-hidden="true" />Espelhar verticalmente</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="toggle-lock">
          <span className="menu-item-l"><Lock className="ic" aria-hidden="true" />Bloquear / Desbloquear</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="toggle-vis">
          <span className="menu-item-l"><Eye className="ic" aria-hidden="true" />Ocultar / Exibir</span>
        </button>
        <div className="menu-div" role="separator" />
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="open-layers">
          <span className="menu-item-l"><Layers className="ic" aria-hidden="true" />Lista de camadas da página...</span>
        </button>
      </menu>

      {/* Menu Dropdown: Ferramentas */}
      <menu id="toolsMenuPop" className="ctx-menu menu-pop hidden" role="menu" aria-label="Menu Ferramentas">
        <button id="btnPdfOcr" type="button" className="ctx-item" role="menuitem">
          <span className="menu-item-l"><ScanText className="ic" aria-hidden="true" />Texto PDF &amp; OCR (Lote)</span>
          <kbd className="kbd">O</kbd>
        </button>
        <button id="btnMailMerge" type="button" className="ctx-item" role="menuitem">
          <span className="menu-item-l"><TableProperties className="ic" aria-hidden="true" />Mala Direta (CSV)</span>
        </button>
        <button id="btnFindReplace" type="button" className="ctx-item" role="menuitem">
          <span className="menu-item-l"><Search className="ic" aria-hidden="true" />Localizar e Substituir</span>
          <kbd className="kbd">Ctrl+H</kbd>
        </button>
        <button type="button" className="ctx-item" role="menuitem" data-menu-act="tab-order">
          <span className="menu-item-l"><ListOrdered className="ic" aria-hidden="true" />Ordem da Tecla Tab</span>
        </button>
        <div className="menu-div" role="separator" />
        <button id="btnFonts" type="button" className="ctx-item" role="menuitem">
          <span className="menu-item-l"><Type className="ic" aria-hidden="true" />Gerenciar Fontes</span>
        </button>
        <button id="btnSettings" type="button" className="ctx-item" role="menuitem">
          <span className="menu-item-l"><Settings className="ic" aria-hidden="true" />Preferências</span>
        </button>
      </menu>

      {/* Popover: Campos Interativos PDF */}
      <div id="fieldsPop" className="popover fields-pop hidden" role="dialog" aria-label="Escolher campo interativo de PDF">
        <div className="sec-t" style={{ margin: "2px 4px 6px" }}><span>Campos Interativos PDF</span></div>
        <button id="toolTextField" type="button" className="field-opt">
          <span className="field-opt-ic"><FormInput className="ic" aria-hidden="true" /></span>
          <span className="field-opt-txt"><strong>Campo de Texto</strong><small>Entrada livre, multilinha ou modo Comb</small></span>
        </button>
        <button id="toolCheckbox" type="button" className="field-opt">
          <span className="field-opt-ic"><CheckSquare className="ic" aria-hidden="true" /></span>
          <span className="field-opt-txt"><strong>Checkbox</strong><small>Caixa de marcação independente</small></span>
        </button>
        <button id="toolRadio" type="button" className="field-opt">
          <span className="field-opt-ic"><CircleDot className="ic" aria-hidden="true" /></span>
          <span className="field-opt-txt"><strong>Botão de Rádio</strong><small>Escolha única dentro de um grupo</small></span>
        </button>
        <button id="toolDropdown" type="button" className="field-opt">
          <span className="field-opt-ic"><ListFilter className="ic" aria-hidden="true" /></span>
          <span className="field-opt-txt"><strong>Lista Suspensa</strong><small>Menu dropdown com opções pré-definidas</small></span>
        </button>
        <button id="toolButton" type="button" className="field-opt">
          <span className="field-opt-ic"><MousePointerClick className="ic" aria-hidden="true" /></span>
          <span className="field-opt-txt"><strong>Botão de Ação</strong><small>Limpar formulário, imprimir ou abrir link</small></span>
        </button>
      </div>

      {/* Popover: Formas */}
      <div id="shapesPop" className="popover hidden" role="dialog" aria-label="Escolher forma geométrica">
        <label htmlFor="chkInsertEditable" className="fld-row pop-highlight pointer">
          <span style={{ fontWeight: 600, fontSize: 11.5 }}>Inserir como Forma Editável PDF</span>
          <input id="chkInsertEditable" type="checkbox" />
        </label>
        <div id="shapesGrid" className="shapes-grid" />
      </div>

      {/* Popover: Grade e Sensibilidade do Ímã */}
      <div id="snapPop" className="popover hidden" style={{ width: 236 }} role="dialog" aria-label="Grade e sensibilidade do ímã">
        <div className="sec-t" style={{ marginBottom: 8 }}>Grade &amp; Ímã</div>
        <div className="fld" style={{ marginBottom: 10 }}>
          <label htmlFor="tbGridStep" className="lbl">Passo da grade</label>
          <select id="tbGridStep" className="sel" defaultValue="5">
            <option value="0.5">0.5 mm (Ultra fino)</option>
            <option value="1">1 mm (Milimetrado)</option>
            <option value="2">2 mm</option>
            <option value="2.5">2.5 mm</option>
            <option value="5">5 mm (Padrão)</option>
            <option value="10">10 mm (1 cm)</option>
            <option value="20">20 mm (2 cm)</option>
          </select>
        </div>
        <div className="grid2" style={{ marginBottom: 8 }}>
          <button type="button" className="btn btn-o" data-snap-preset="0.5">Suave (0.5mm)</button>
          <button type="button" className="btn btn-o" data-snap-preset="1.0">Média (1.0mm)</button>
          <button type="button" className="btn btn-o" data-snap-preset="1.8">Forte (1.8mm)</button>
          <button type="button" className="btn btn-o" data-snap-preset="99">Rígido</button>
        </div>
        <div className="fld" style={{ marginBottom: 8 }}>
          <div className="fld-row"><label htmlFor="snapRadRange" className="lbl">Raio do ímã (mm)</label><span id="snapRadVal">1.0 mm</span></div>
          <input id="snapRadRange" type="range" min="0.3" max="3" step="0.1" defaultValue="1" />
        </div>
        <div className="fld" style={{ marginBottom: 10 }}>
          <label htmlFor="snapCustomStep" className="lbl">Passo personalizado (mm)</label>
          <input id="snapCustomStep" type="number" step="0.25" min="0.25" max="50" defaultValue="5" className="inp" />
        </div>
        <div className="menu-div" role="separator" />
        <div className="fld-row" style={{ marginTop: 6 }}>
          <button
            id="tbTabOrder"
            type="button"
            className="btn btn-o"
            style={{ flex: 1 }}
            title="Mostrar e editar ordem da tecla Tab no PDF"
          >
            <ListOrdered className="ic ic-xs" aria-hidden="true" />
            <span>Ordem Tab PDF</span>
          </button>
          <button
            id="btnAutoTabOrder"
            type="button"
            className="btn btn-p hidden gs-mini-btn"
            title="Ordenar campos automaticamente"
          >
            Auto
          </button>
        </div>
      </div>

      {/* Popover: Alinhamento Horizontal e Vertical (estilo Google Slides) */}
      <div id="alignPop" className="popover align-pop hidden" role="dialog" aria-label="Alinhamento do texto">
        <div className="align-pop-row" role="group" aria-label="Alinhamento horizontal">
          <button id="tbAlignL" type="button" className="btn btn-ic gs-tb-btn" title="Alinhar à esquerda" aria-label="Alinhar à esquerda">
            <AlignLeft className="ic" aria-hidden="true" />
          </button>
          <button id="tbAlignC" type="button" className="btn btn-ic gs-tb-btn" title="Centralizar" aria-label="Centralizar">
            <AlignCenter className="ic" aria-hidden="true" />
          </button>
          <button id="tbAlignR" type="button" className="btn btn-ic gs-tb-btn" title="Alinhar à direita" aria-label="Alinhar à direita">
            <AlignRight className="ic" aria-hidden="true" />
          </button>
          <button id="tbAlignJ" type="button" className="btn btn-ic gs-tb-btn" title="Justificar texto" aria-label="Justificar texto">
            <AlignJustify className="ic" aria-hidden="true" />
          </button>
        </div>
        <div className="menu-div" role="separator" />
        <div className="align-pop-row" role="group" aria-label="Alinhamento vertical">
          <button id="tbVAlignTop" type="button" className="btn btn-ic gs-tb-btn" title="Alinhar ao topo" aria-label="Alinhar ao topo">
            <AlignStartHorizontal className="ic" aria-hidden="true" />
          </button>
          <button id="tbVAlignMid" type="button" className="btn btn-ic gs-tb-btn" title="Centralizar verticalmente" aria-label="Centralizar verticalmente">
            <AlignCenterHorizontal className="ic" aria-hidden="true" />
          </button>
          <button id="tbVAlignBot" type="button" className="btn btn-ic gs-tb-btn" title="Alinhar à base" aria-label="Alinhar à base">
            <AlignEndHorizontal className="ic" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Mini Barra Flutuante de Texto */}
      <div
        id="floatingTextBar"
        className="floating-text-bar hidden"
        role="toolbar"
        aria-label="Formatação rápida do trecho selecionado"
      >
        <button id="ftBold" type="button" className="btn btn-ic" title="Negrito (Ctrl+B)" aria-label="Negrito"><b>B</b></button>
        <button id="ftItalic" type="button" className="btn btn-ic" title="Itálico (Ctrl+I)" aria-label="Itálico"><i>I</i></button>
        <button id="ftUnder" type="button" className="btn btn-ic" title="Sublinhado (Ctrl+U)" aria-label="Sublinhado"><u>U</u></button>
        <button id="ftStrike" type="button" className="btn btn-ic" title="Tachado" aria-label="Tachado"><s>S</s></button>

        <div className="sep" role="separator" />

        <input id="ftColor" type="color" className="col-btn" title="Cor do texto selecionado" aria-label="Cor do trecho" defaultValue="#0f172a" />

        <span className="ft-hl-wrap" title="Marca-texto no trecho selecionado">
          <Highlighter className="ic ic-xs text-[var(--muted)]" aria-hidden="true" />
          <input id="ftHighlight" type="color" className="col-btn" aria-label="Cor do marca-texto" defaultValue="#fef08a" />
          <button id="ftHighlightNone" type="button" className="btn btn-ic h-5! w-5!" title="Remover marca-texto" aria-label="Remover marca-texto">
            <Ban className="ic ic-xs" aria-hidden="true" />
          </button>
        </span>

        <div className="sep" role="separator" />

        <button id="ftClear" type="button" className="btn btn-ic" title="Unificar formatação" aria-label="Unificar formatação">
          <Eraser className="ic ic-xs" aria-hidden="true" />
        </button>
      </div>

      {/* Menu de Contexto (Botão Direito — Ordenação igual ao Google Slides) */}
      <menu id="ctxMenu" className="ctx-menu hidden" role="menu" aria-label="Ações do elemento">
        <button type="button" className="ctx-item" role="menuitem" data-ctx="format"><span>Opções de formatação</span><kbd className="kbd">Alt+F</kbd></button>
        <button type="button" className="ctx-item" role="menuitem" data-ctx="edit"><span>Editar Texto</span><kbd className="kbd">Enter</kbd></button>
        <div className="menu-div" role="separator" />
        <button type="button" className="ctx-item" role="menuitem" data-ctx="copy"><span>Copiar</span><kbd className="kbd">Ctrl+C</kbd></button>
        <button type="button" className="ctx-item" role="menuitem" data-ctx="paste"><span>Colar</span><kbd className="kbd">Ctrl+V</kbd></button>
        <button type="button" className="ctx-item" role="menuitem" data-ctx="dup"><span>Duplicar</span><kbd className="kbd">Ctrl+D</kbd></button>
        <button type="button" className="ctx-item" role="menuitem" data-ctx="paint"><span>Copiar Estilo (Pincel)</span><kbd className="kbd">Ctrl+Alt+C</kbd></button>
        <button type="button" className="ctx-item" role="menuitem" data-ctx="gridRepeat"><span>Repetir em Grade...</span></button>
        <div className="menu-div" role="separator" />
        <button type="button" className="ctx-item" role="menuitem" data-ctx="front"><span>Trazer p/ Frente</span><kbd className="kbd">Ctrl+Shift+↑</kbd></button>
        <button type="button" className="ctx-item" role="menuitem" data-ctx="up"><span>Avançar</span><kbd className="kbd">Ctrl+↑</kbd></button>
        <button type="button" className="ctx-item" role="menuitem" data-ctx="down"><span>Recuar</span><kbd className="kbd">Ctrl+↓</kbd></button>
        <button type="button" className="ctx-item" role="menuitem" data-ctx="back"><span>Enviar p/ Trás</span><kbd className="kbd">Ctrl+Shift+↓</kbd></button>
        <button type="button" className="ctx-item" role="menuitem" data-ctx="group"><span>Agrupar</span><kbd className="kbd">Ctrl+G</kbd></button>
        <div className="menu-div" role="separator" />
        <button type="button" className="ctx-item btn-d" role="menuitem" data-ctx="del"><span>Excluir</span><kbd className="kbd">Del</kbd></button>
      </menu>
    </>
  );
}
