"use client";

import { BookOpen, FileText, FileUp, FormInput, LayoutTemplate, Paintbrush2, Palette, ScanText, Type } from "lucide-react";

export default function InspectorPageTab() {
  return (
    <div id="propsEmpty" className="stack-8">
      {/* Ações rápidas compactas em 1 faixa limpa */}
      <div className="gs-quick-strip" role="group" aria-label="Ações rápidas">
        <button id="quickAddText" type="button" className="gs-qstrip-btn" title="Adicionar texto (T)">
          <Type className="ic" aria-hidden="true" />
          <span>Texto</span>
        </button>
        <button id="quickAddField" type="button" className="gs-qstrip-btn" title="Adicionar campo preenchível PDF">
          <FormInput className="ic" aria-hidden="true" />
          <span>Campo</span>
        </button>
        <button id="quickImportPdf" type="button" className="gs-qstrip-btn" title="Importar PDF base">
          <FileUp className="ic" aria-hidden="true" />
          <span>PDF</span>
        </button>
        <button id="quickLensOcr" type="button" className="gs-qstrip-btn" title="Ler texto na folha com Lens OCR (O)">
          <ScanText className="ic" aria-hidden="true" />
          <span>OCR</span>
        </button>
      </div>

      <button id="btnOpenTemplatesQuick" type="button" className="btn btn-o gs-tpl-cta">
        <LayoutTemplate className="ic text-(--ac)" aria-hidden="true" />
        <span>Galeria de Modelos &amp; Temas...</span>
      </button>

      {/* Base vetorial PDF (aparece apenas quando a página veio de um PDF importado) */}
      <div id="pgPdfBaseCard" className="card card-ac hidden">
        <div className="fld-row">
          <strong style={{ fontSize: 11.5 }}>Base Vetorial PDF</strong>
          <button id="pgPdfBaseClear" type="button" className="btn btn-o btn-d" style={{ height: 22, fontSize: 10 }}>
            Desvincular
          </button>
        </div>
        <p id="pgPdfBaseInfo" className="lbl m0" style={{ fontSize: 10.5, lineHeight: 1.35 }} />
        <div className="grid2" style={{ marginTop: 2 }}>
          <button id="pgPdfEditTextsBtn" type="button" className="btn btn-p" style={{ height: 26, fontSize: 11 }}>
            Editar Textos
          </button>
          <button id="pgPdfOcrBtn" type="button" className="btn btn-o" style={{ height: 26, fontSize: 11 }}>
            OCR Escaneado
          </button>
        </div>
      </div>

      {/* Layout e Tamanho da Página */}
      <details className="sec sec-card" open>
        <summary className="sec-t">
          <span className="sec-t-l">
            <FileText className="ic ic-sm sec-ic" aria-hidden="true" />
            <span>Layout da Página</span>
          </span>
        </summary>
        <div className="sec-bd">
          <div className="fld">
            <label htmlFor="pgPreset" className="lbl">Formato</label>
            <select id="pgPreset" className="sel" defaultValue="A4">
              <option value="A4">A4 (210 × 297 mm)</option>
              <option value="LETTER">Carta (215.9 × 279.4 mm)</option>
              <option value="A5">A5 (148 × 210 mm)</option>
              <option value="SLIDE169">Slide 16:9 (254 × 142.9 mm)</option>
              <option value="CUSTOM">Personalizado</option>
            </select>
          </div>
          <div id="pgCustomWrap" className="grid2 hidden">
            <div className="fld"><label htmlFor="pgWmm" className="lbl">Larg (mm)</label><input id="pgWmm" type="number" min="50" max="1000" className="inp" /></div>
            <div className="fld"><label htmlFor="pgHmm" className="lbl">Alt (mm)</label><input id="pgHmm" type="number" min="50" max="1000" className="inp" /></div>
          </div>
          <div className="grid3">
            <button id="pgPortrait" type="button" className="btn btn-o">Retrato</button>
            <button id="pgLandscape" type="button" className="btn btn-o">Paisagem</button>
            <button id="pgRotate90" type="button" className="btn btn-o" title="Girar página e todos os elementos em 90°">Girar 90°</button>
          </div>
        </div>
      </details>

      {/* Plano de Fundo */}
      <details className="sec sec-card" open>
        <summary className="sec-t">
          <span className="sec-t-l">
            <Paintbrush2 className="ic ic-sm sec-ic" aria-hidden="true" />
            <span>Plano de Fundo</span>
          </span>
        </summary>
        <div className="sec-bd">
          <div className="fld-row">
            <label htmlFor="pgBg" className="lbl">Cor da folha</label>
            <input id="pgBg" type="color" className="col-btn" defaultValue="#ffffff" />
          </div>
          <div id="pgPalette" className="palette" />
          <button id="pgApplyAllBg" type="button" className="btn btn-o">
            Aplicar em todas as páginas
          </button>

          <details className="sec-sub">
            <summary className="sec-sub-t"><span>Imagem de Fundo</span></summary>
            <div className="sec-sub-bd">
              <div className="grid2">
                <button id="pgBgImgBtn" type="button" className="btn btn-o">Carregar</button>
                <button id="pgBgImgClear" type="button" className="btn btn-o btn-d">Remover</button>
              </div>
              <div className="fld">
                <label htmlFor="pgBgOp" className="lbl">Opacidade (%)</label>
                <input id="pgBgOp" type="range" min="5" max="100" defaultValue="100" />
              </div>
            </div>
          </details>
        </div>
      </details>

      {/* Tema Global */}
      <details className="sec sec-card">
        <summary className="sec-t">
          <span className="sec-t-l">
            <Palette className="ic ic-sm sec-ic" aria-hidden="true" />
            <span>Tema do Documento</span>
          </span>
        </summary>
        <div className="sec-bd">
          <div className="fld">
            <span className="lbl">Paletas prontas (1 clique)</span>
            <div id="themePresetsList" className="theme-presets-grid" />
          </div>
          <div className="grid2">
            <div className="fld-row"><label htmlFor="themePrimary" className="lbl">Primária</label><input id="themePrimary" type="color" className="col-btn" defaultValue="#2563eb" /></div>
            <div className="fld-row"><label htmlFor="themeAccent" className="lbl">Destaque</label><input id="themeAccent" type="color" className="col-btn" defaultValue="#10b981" /></div>
          </div>
          <div className="fld"><label htmlFor="themeTitleFont" className="lbl">Fonte de Título</label><select id="themeTitleFont" className="sel" /></div>
          <div className="fld"><label htmlFor="themeBodyFont" className="lbl">Fonte de Corpo</label><select id="themeBodyFont" className="sel" /></div>
          <p className="lbl m0" style={{ fontSize: 10.5, lineHeight: 1.35 }}>
            Alterar o tema atualiza os elementos que usam as cores e fontes do documento.
          </p>
        </div>
      </details>

      {/* Guias, Sumário e Metadados */}
      <details className="sec sec-card">
        <summary className="sec-t">
          <span className="sec-t-l">
            <BookOpen className="ic ic-sm sec-ic" aria-hidden="true" />
            <span>Guias, Sumário &amp; Metadados</span>
          </span>
        </summary>
        <div className="sec-bd">
          <div className="fld">
            <label htmlFor="pgBookmark" className="lbl">Marcador no Sumário PDF (Bookmark)</label>
            <input id="pgBookmark" type="text" className="inp" placeholder="Ex.: Capítulo 1 — Introdução" />
          </div>

          <label htmlFor="pgShowGuides" className="fld-row pointer">
            <span>Exibir guias manuais</span>
            <input id="pgShowGuides" type="checkbox" defaultChecked />
          </label>
          <button id="pgClearGuides" type="button" className="btn btn-o btn-d">
            Limpar guias desta página
          </button>

          <details className="sec-sub">
            <summary className="sec-sub-t"><span>Metadados &amp; Abertura PDF</span></summary>
            <div className="sec-sub-bd">
              <div className="fld"><label htmlFor="docAuthor" className="lbl">Autor</label><input id="docAuthor" type="text" className="inp" placeholder="Seu nome ou empresa" /></div>
              <div className="fld"><label htmlFor="docSubject" className="lbl">Assunto</label><input id="docSubject" type="text" className="inp" placeholder="Resumo do documento" /></div>
              <div className="fld"><label htmlFor="docKeywords" className="lbl">Palavras-chave</label><input id="docKeywords" type="text" className="inp" placeholder="contrato, ficha, relatório" /></div>
              <div className="fld">
                <label htmlFor="docPageLayout" className="lbl">Layout inicial</label>
                <select id="docPageLayout" className="sel" defaultValue="SinglePage">
                  <option value="SinglePage">Página única</option>
                  <option value="OneColumn">Rolagem contínua</option>
                  <option value="TwoPageLeft">Duas páginas (lado a lado)</option>
                </select>
              </div>
              <div className="fld">
                <label htmlFor="docPageMode" className="lbl">Painel inicial ao abrir</label>
                <select id="docPageMode" className="sel" defaultValue="UseNone">
                  <option value="UseNone">Padrão (Automático)</option>
                  <option value="UseOutlines">Abrir Sumário (Bookmarks)</option>
                  <option value="FullScreen">Tela Cheia</option>
                </select>
              </div>
            </div>
          </details>
        </div>
      </details>
    </div>
  );
}
