"use client";

import {
  AlignLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FormInput,
  Grid3x3,
  Hexagon,
  Highlighter,
  Image as ImageIcon,
  Magnet,
  Minus,
  MousePointer2,
  PaintBucket,
  Paintbrush,
  Pencil,
  Plus,
  Redo2,
  SlidersHorizontal,
  Type,
  Undo2,
} from "lucide-react";

export default function EditorToolbar() {
  return (
    <div className="toolbar-shell">
      <div className="toolbar-row">
        <div className="toolbar-scroll-wrap">
          <button
            id="tbScrollLeft"
            type="button"
            className="tb-scroll-btn tb-scroll-l hidden"
            title="Ver ferramentas à esquerda"
            aria-label="Rolar barra de ferramentas para a esquerda"
          >
            <ChevronLeft className="ic ic-xs" aria-hidden="true" />
          </button>

          <nav className="toolbar" id="toolbar" aria-label="Barra de ferramentas">
            {/* 1. Nova Página + Histórico + Pincel (estilo Google Slides) */}
            <div className="group">
              <button
                id="btnToolbarAddPage"
                type="button"
                className="btn btn-ic gs-tb-btn"
                title="Nova página / slide"
                aria-label="Nova página"
              >
                <Plus className="ic" aria-hidden="true" />
              </button>

              <div className="sep" role="separator" />

              <button
                id="btnUndo"
                type="button"
                className="btn btn-ic gs-tb-btn"
                title="Desfazer (Ctrl+Z)"
                aria-label="Desfazer"
              >
                <Undo2 className="ic" aria-hidden="true" />
              </button>
              <button
                id="btnRedo"
                type="button"
                className="btn btn-ic gs-tb-btn"
                title="Refazer (Ctrl+Y)"
                aria-label="Refazer"
              >
                <Redo2 className="ic" aria-hidden="true" />
              </button>
              <button
                id="btnFormatPainter"
                type="button"
                className="btn btn-ic gs-tb-btn"
                title="Pincel de Formatação (1 clique: 1x | Duplo clique: contínuo)"
                aria-label="Pincel de formatação"
              >
                <Paintbrush className="ic" aria-hidden="true" />
              </button>
            </div>

            <div className="sep" role="separator" />

            {/* 2. Ferramentas essenciais estilo Google Slides */}
            <div className="group" role="group" aria-label="Inserir e selecionar">
              <button
                id="toolSelect"
                type="button"
                className="btn btn-ic gs-tb-btn active"
                title="Selecionar e mover (V)"
                aria-label="Selecionar"
              >
                <MousePointer2 className="ic" aria-hidden="true" />
              </button>

              <button
                id="toolText"
                type="button"
                className="btn btn-ic gs-tb-btn"
                title="Caixa de texto (T)"
                aria-label="Caixa de texto"
              >
                <Type className="ic" aria-hidden="true" />
              </button>

              <button
                id="btnAddImg"
                type="button"
                className="btn btn-ic gs-tb-btn"
                title="Inserir imagem"
                aria-label="Inserir imagem"
              >
                <ImageIcon className="ic" aria-hidden="true" />
              </button>

              <button
                id="btnShapesPop"
                type="button"
                className="btn gs-tb-btn gs-tb-drop"
                aria-haspopup="dialog"
                title="Formas geométricas"
                aria-label="Formas"
              >
                <Hexagon className="ic" aria-hidden="true" />
                <ChevronDown className="ic ic-xs opacity-70" aria-hidden="true" />
              </button>

              <button
                id="toolConnector"
                type="button"
                className="btn btn-ic gs-tb-btn"
                title="Linha / Conector inteligente (L)"
                aria-label="Conector"
              >
                <ArrowUpRight className="ic" aria-hidden="true" />
              </button>

              <button
                id="btnFieldsPop"
                type="button"
                className="btn gs-tb-btn gs-tb-drop"
                aria-haspopup="dialog"
                title="Campos preenchíveis PDF (Texto, Checkbox, Rádio, Lista, Botão)"
                aria-label="Campos PDF"
              >
                <FormInput className="ic" aria-hidden="true" />
                <ChevronDown className="ic ic-xs opacity-70" aria-hidden="true" />
              </button>
            </div>

            {/* 3. Dica discreta quando nada está selecionado */}
            <div id="tbEmptyHint" className="group tb-hint hide-xl">
              <div className="sep" role="separator" />
              <span className="lbl">Solte um <b>PDF</b> ou <b>imagem</b> direto na folha</span>
            </div>

            {/* 4. Banner interativo estilo Google Lens (PDF Nativo ou OCR) */}
            <div id="tbPdfEditBanner" className="group tb-pdf-banner hidden">
              <span
                id="pdfEditCount"
                className="save-tag-pill"
                style={{ color: "var(--ac)", borderColor: "var(--ac)" }}
              >
                0 textos
              </span>
              <span className="lbl hide-lg">Clique em um bloco para editar</span>
              <button id="btnLensCopy" type="button" className="btn btn-o gs-mini-btn" title="Copiar todo o texto reconhecido">Copiar</button>
              <button id="btnLensSingleBox" type="button" className="btn btn-o gs-mini-btn" title="Inserir tudo em 1 caixa de texto">1 Caixa</button>
              <button id="btnPdfConvertAll" type="button" className="btn btn-p gs-mini-btn" title="Converter todos os blocos em textos editáveis">Editar Todos</button>
              <button id="btnLensNewArea" type="button" className="btn btn-o gs-mini-btn" title="Nova área OCR (O)">Nova Área</button>
              <button id="btnPdfEditDone" type="button" className="btn btn-o gs-mini-btn">Concluir</button>
            </div>

            {/* 5. Preenchimento e Borda compactos (ícone + barra de cor estilo Google Slides) */}
            <div id="tbGroupStyle" className="group hidden">
              <div className="sep" role="separator" />

              <label id="wrapTbFill" className="gs-color-btn" title="Cor de preenchimento (Fundo)">
                <PaintBucket className="ic gs-color-ic" aria-hidden="true" />
                <span id="tbFillBar" className="gs-color-bar" style={{ background: "#ffffff" }} />
                <input id="tbFill" type="color" className="col-btn gs-color-native" aria-label="Cor de preenchimento" defaultValue="#ffffff" />
              </label>
              <button id="tbFillNone" type="button" className="hidden" tabIndex={-1} aria-hidden="true" />

              <label className="gs-color-btn" title="Cor da borda">
                <Pencil className="ic gs-color-ic" aria-hidden="true" />
                <span id="tbBorderBar" className="gs-color-bar" style={{ background: "#1e293b" }} />
                <input id="tbBorder" type="color" className="col-btn gs-color-native" aria-label="Cor da borda" defaultValue="#1e293b" />
              </label>
              <button id="tbBorderNone" type="button" className="hidden" tabIndex={-1} aria-hidden="true" />
            </div>

            {/* 6. Formatação Contextual de Texto estilo Google Slides (com Marca-texto!) */}
            <div id="tbGroupText" className="group hidden">
              <div className="sep" role="separator" />

              <select
                id="tbFont"
                className="sel gs-tb-sel"
                style={{ width: 108 }}
                title="Fonte"
                aria-label="Fonte"
              />
              <button
                id="btnFontsToolbar"
                type="button"
                className="btn btn-ic gs-tb-btn gs-tb-compact"
                title="Adicionar ou gerenciar fontes"
                aria-label="Adicionar ou gerenciar fontes"
              >
                <Plus className="ic ic-xs" aria-hidden="true" />
              </button>

              <div className="sep" role="separator" />

              <div className="gs-size-stepper" role="group" aria-label="Tamanho da fonte">
                <button
                  id="tbSizeDec"
                  type="button"
                  className="gs-step-btn"
                  title="Diminuir fonte"
                  aria-label="Diminuir tamanho da fonte"
                >
                  <Minus className="h-3 w-3" aria-hidden="true" />
                </button>
                <input
                  id="tbSize"
                  type="number"
                  className="gs-size-inp"
                  min={4}
                  max={200}
                  step={1}
                  title="Tamanho da fonte (pt)"
                  aria-label="Tamanho da fonte"
                />
                <button
                  id="tbSizeInc"
                  type="button"
                  className="gs-step-btn"
                  title="Aumentar fonte"
                  aria-label="Aumentar tamanho da fonte"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>

              <div className="sep" role="separator" />

              <button id="tbBold" type="button" className="btn btn-ic gs-tb-btn gs-tb-sm" title="Negrito (Ctrl+B)" aria-label="Negrito"><b>B</b></button>
              <button id="tbItalic" type="button" className="btn btn-ic gs-tb-btn gs-tb-sm" title="Itálico (Ctrl+I)" aria-label="Itálico"><i>I</i></button>
              <button id="tbUnder" type="button" className="btn btn-ic gs-tb-btn gs-tb-sm" title="Sublinhado (Ctrl+U)" aria-label="Sublinhado"><u>U</u></button>
              <button id="tbStrike" type="button" className="btn btn-ic gs-tb-btn gs-tb-sm" title="Tachado" aria-label="Tachado"><s>S</s></button>

              <label className="gs-color-btn" title="Cor do texto">
                <span className="gs-color-glyph" aria-hidden="true">A</span>
                <span id="tbColorBar" className="gs-color-bar" style={{ background: "#0f172a" }} />
                <input
                  id="tbColor"
                  type="color"
                  className="col-btn gs-color-native"
                  aria-label="Cor do texto"
                  defaultValue="#0f172a"
                />
              </label>

              <label id="wrapTbHighlight" className="gs-color-btn" title="Cor do marca-texto">
                <Highlighter className="ic gs-color-ic" aria-hidden="true" />
                <span id="tbHighlightBar" className="gs-color-bar is-none" />
                <input
                  id="tbHighlight"
                  type="color"
                  className="col-btn gs-color-native"
                  aria-label="Cor do marca-texto"
                  defaultValue="#fef08a"
                />
              </label>
              <button id="tbHighlightNone" type="button" className="hidden" tabIndex={-1} aria-hidden="true" />

              <div className="sep" role="separator" />

              <button
                id="btnAlignPop"
                type="button"
                className="btn gs-tb-btn gs-tb-drop"
                aria-haspopup="dialog"
                title="Alinhamento horizontal e vertical"
                aria-label="Alinhamento"
              >
                <AlignLeft className="ic" aria-hidden="true" />
                <ChevronDown className="ic ic-xs opacity-70" aria-hidden="true" />
              </button>
            </div>

            {/* 7. Direita da pílula: Grade e Ímã compactos */}
            <div className="group tb-right">
              <button id="tbGrid" type="button" className="btn btn-ic gs-tb-btn gs-tb-sm" title="Exibir ou ocultar grade (mm)" aria-label="Grade">
                <Grid3x3 className="ic" aria-hidden="true" />
              </button>
              <button id="tbSnap" type="button" className="btn btn-ic gs-tb-btn gs-tb-sm" title="Ativar ou desativar ímã na grade" aria-label="Ímã">
                <Magnet className="ic" aria-hidden="true" />
              </button>
              <button
                id="btnSnapPop"
                type="button"
                className="btn btn-ic gs-tb-xs"
                title="Passo da grade, sensibilidade do ímã e ordem Tab"
                aria-label="Opções de grade e ímã"
              >
                <ChevronDown className="ic ic-xs" aria-hidden="true" />
              </button>
            </div>
          </nav>

          <button
            id="tbScrollRight"
            type="button"
            className="tb-scroll-btn tb-scroll-r hidden"
            title="Ver mais ferramentas à direita"
            aria-label="Rolar barra de ferramentas para a direita"
          >
            <ChevronRight className="ic ic-xs" aria-hidden="true" />
          </button>
        </div>

        {/* Botão PINADO à direita — NUNCA é cortado ou escondido pelo scroll */}
        <button
          id="btnFormatDrawer"
          type="button"
          className="gs-format-pinned active"
          title="Abrir ou fechar Opções de formatação (Alt+F)"
        >
          <SlidersHorizontal className="ic" aria-hidden="true" />
          <span className="hide-lg">Formatar</span>
        </button>
      </div>
    </div>
  );
}
