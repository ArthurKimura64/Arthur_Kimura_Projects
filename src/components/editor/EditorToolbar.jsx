"use client";

import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowUpRight,
  Ban,
  ChevronDown,
  FormInput,
  Grid3x3,
  Hexagon,
  Image as ImageIcon,
  ListOrdered,
  Magnet,
  Minus,
  MousePointer2,
  PaintBucket,
  Paintbrush,
  Plus,
  Redo2,
  ScanText,
  SlidersHorizontal,
  Square,
  Table2,
  Type,
  Undo2,
} from "lucide-react";

export default function EditorToolbar() {
  return (
    <div className="toolbar-shell">
      <div className="toolbar-row">
        <nav className="toolbar" id="toolbar" aria-label="Barra de ferramentas">
          {/* 1. Nova Página + Histórico + Pincel */}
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

          {/* 2. Ferramentas de Criação compactas estilo Google Slides */}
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
              id="toolTable"
              type="button"
              className="btn btn-ic gs-tb-btn"
              title="Inserir tabela"
              aria-label="Tabela"
            >
              <Table2 className="ic" aria-hidden="true" />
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

            <button
              id="toolOcrArea"
              type="button"
              className="btn btn-ic gs-tb-btn"
              title="Lens OCR: arraste sobre qualquer texto na folha para ler (O)"
              aria-label="Lens OCR"
            >
              <ScanText className="ic" aria-hidden="true" />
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

          {/* 5. Formatação Contextual de Texto */}
          <div id="tbGroupText" className="group hidden">
            <div className="sep" role="separator" />

            <select
              id="tbFont"
              className="sel gs-tb-sel"
              style={{ width: 112 }}
              title="Fonte"
              aria-label="Fonte"
            />
            <button
              id="btnFontsToolbar"
              type="button"
              className="btn btn-ic gs-tb-btn"
              title="Adicionar ou gerenciar fontes"
              aria-label="Adicionar ou gerenciar fontes"
            >
              <Plus className="ic" aria-hidden="true" />
            </button>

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

            <button id="tbBold" type="button" className="btn btn-ic gs-tb-btn" title="Negrito (Ctrl+B)" aria-label="Negrito"><b>B</b></button>
            <button id="tbItalic" type="button" className="btn btn-ic gs-tb-btn" title="Itálico (Ctrl+I)" aria-label="Itálico"><i>I</i></button>
            <button id="tbUnder" type="button" className="btn btn-ic gs-tb-btn" title="Sublinhado (Ctrl+U)" aria-label="Sublinhado"><u>U</u></button>
            <button id="tbStrike" type="button" className="btn btn-ic gs-tb-btn" title="Tachado" aria-label="Tachado"><s>S</s></button>

            <input
              id="tbColor"
              type="color"
              className="col-btn"
              title="Cor do texto"
              aria-label="Cor do texto"
              defaultValue="#0f172a"
            />

            <div className="sep" role="separator" />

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
            <select id="tbVAlign" className="sel gs-tb-sel" style={{ width: 76 }} title="Alinhamento vertical" aria-label="Alinhamento vertical" defaultValue="top">
              <option value="top">Topo</option>
              <option value="middle">Meio</option>
              <option value="bottom">Base</option>
            </select>
          </div>

          {/* 6. Preenchimento e Borda compactos (ícone + cor + transparente) */}
          <div id="tbGroupStyle" className="group hidden">
            <div className="sep" role="separator" />
            <div className="color-pair" title="Cor de preenchimento (Fundo)">
              <PaintBucket className="ic ic-xs text-(--muted)" aria-hidden="true" />
              <input id="tbFill" type="color" className="col-btn" aria-label="Cor de preenchimento" defaultValue="#ffffff" />
              <button id="tbFillNone" type="button" className="btn btn-ic gs-tb-xs" title="Fundo transparente" aria-label="Fundo transparente">
                <Ban className="ic ic-xs" aria-hidden="true" />
              </button>
            </div>

            <div className="color-pair" title="Cor da borda">
              <Square className="ic ic-xs text-(--muted)" aria-hidden="true" />
              <input id="tbBorder" type="color" className="col-btn" aria-label="Cor da borda" defaultValue="#1e293b" />
              <button id="tbBorderNone" type="button" className="btn btn-ic gs-tb-xs" title="Sem borda" aria-label="Sem borda">
                <Ban className="ic ic-xs" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* 7. Direita da pílula: Ordem Tab, Grade e Ímã (Passo da grade foi para #snapPop) */}
          <div className="group tb-right">
            <button
              id="tbTabOrder"
              type="button"
              className="btn btn-ic gs-tb-btn"
              title="Mostrar e editar ordem da tecla Tab no PDF"
              aria-label="Ordem Tab"
            >
              <ListOrdered className="ic" aria-hidden="true" />
            </button>
            <button
              id="btnAutoTabOrder"
              type="button"
              className="btn btn-o hidden gs-mini-btn"
              title="Ordenar campos automaticamente"
            >
              Auto Tab
            </button>

            <button id="tbGrid" type="button" className="btn btn-ic gs-tb-btn" title="Exibir ou ocultar grade (mm)" aria-label="Grade">
              <Grid3x3 className="ic" aria-hidden="true" />
            </button>
            <button id="tbSnap" type="button" className="btn btn-ic gs-tb-btn" title="Ativar ou desativar ímã na grade" aria-label="Ímã">
              <Magnet className="ic" aria-hidden="true" />
            </button>
            <button
              id="btnSnapPop"
              type="button"
              className="btn btn-ic gs-tb-xs"
              title="Passo da grade e sensibilidade do ímã"
              aria-label="Opções de grade e ímã"
            >
              <ChevronDown className="ic ic-xs" aria-hidden="true" />
            </button>
          </div>
        </nav>

        {/* Botão PINADO à direita — NUNCA é cortado ou escondido pelo scroll */}
        <button
          id="btnFormatDrawer"
          type="button"
          className="gs-format-pinned active"
          title="Abrir ou fechar Opções de formatação (Alt+F)"
        >
          <SlidersHorizontal className="ic" aria-hidden="true" />
          <span>Formatar</span>
        </button>
      </div>
    </div>
  );
}
