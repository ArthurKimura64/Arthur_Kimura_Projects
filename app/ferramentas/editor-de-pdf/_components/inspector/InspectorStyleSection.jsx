"use client";

import { Ban, Palette } from "lucide-react";

export default function InspectorStyleSection() {
  return (
    <details id="secStyle" className="sec sec-card" open>
      <summary className="sec-t">
        <span className="sec-t-l">
          <Palette className="ic ic-sm sec-ic" aria-hidden="true" />
          <span>Aparência &amp; Efeitos</span>
        </span>
      </summary>
      <div className="sec-bd">
        {/* Preenchimento */}
        <div id="wrapFillMode" className="fld-row">
          <label htmlFor="pFillMode" className="lbl">Fundo</label>
          <select id="pFillMode" className="sel" style={{ width: 132 }} defaultValue="solid">
            <option value="solid">Cor Sólida</option>
            <option value="gradient">Gradiente</option>
          </select>
        </div>

        <div id="wrapFillColor" className="fld-row">
          <label htmlFor="pFill" className="lbl" id="lblFillColor">Preenchimento</label>
          <div className="color-pill">
            <input id="pFill" type="color" className="col-btn" defaultValue="#ffffff" />
            <button id="pFillNone" type="button" className="btn btn-ic gs-tb-xs" title="Fundo transparente" aria-label="Fundo transparente">
              <Ban className="ic ic-xs" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div id="wrapGradient" className="card hidden">
          <div className="fld-row">
            <label htmlFor="pGradColor2" className="lbl">2ª Cor</label>
            <input id="pGradColor2" type="color" className="col-btn" defaultValue="#6366f1" />
          </div>
          <div className="grid2">
            <select id="pGradType" className="sel" aria-label="Tipo de gradiente" defaultValue="linear">
              <option value="linear">Linear</option>
              <option value="radial">Radial</option>
            </select>
            <div className="inp-field" id="wrapGradAngle" title="Ângulo do gradiente em graus">
              <label htmlFor="pGradAngle" className="inp-prefix scrub" data-scrub="gradAngle">°</label>
              <input id="pGradAngle" type="number" min="0" max="360" step="15" className="inp-bare" defaultValue="135" aria-label="Ângulo do gradiente" />
            </div>
          </div>
        </div>

        {/* Borda compacta */}
        <div className="fld-row">
          <label htmlFor="pStroke" className="lbl">Borda</label>
          <div className="color-pill">
            <input id="pStroke" type="color" className="col-btn" defaultValue="#1e293b" />
            <button id="pStrokeNone" type="button" className="btn btn-ic gs-tb-xs" title="Sem borda" aria-label="Sem borda">
              <Ban className="ic ic-xs" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="grid2">
          <div className="inp-field" title="Espessura da borda em pontos (arraste para ajustar)">
            <label htmlFor="pStrokeW" className="inp-prefix scrub" data-scrub="strokeWidth">pt</label>
            <input id="pStrokeW" type="number" step="0.5" min="0" max="20" className="inp-bare" aria-label="Espessura da borda" />
          </div>
          <select id="pBorderStyle" className="sel" aria-label="Estilo da borda" defaultValue="solid">
            <option value="solid">Sólida</option>
            <option value="dashed">Tracejada</option>
            <option value="dotted">Pontilhada</option>
          </select>
        </div>

        {/* Sombra Projetada */}
        <div className="card">
          <label htmlFor="pShadowOn" className="fld-row pointer">
            <strong>Sombra Projetada</strong>
            <input id="pShadowOn" type="checkbox" />
          </label>
          <div id="wrapShadowOpts" className="stack-6 hidden">
            <div className="grid2">
              <div className="fld-row">
                <label htmlFor="pShadowColor" className="lbl">Cor</label>
                <input id="pShadowColor" type="color" className="col-btn" defaultValue="#0f172a" />
              </div>
              <div className="inp-field" title="Desfoque da sombra">
                <label htmlFor="pShadowBlur" className="inp-prefix scrub" data-scrub="shadowBlur">Blur</label>
                <input id="pShadowBlur" type="number" min="0" max="40" step="1" className="inp-bare" defaultValue="8" aria-label="Desfoque da sombra" />
              </div>
            </div>
            <label id="wrapShadowAboveHighlight" htmlFor="pShadowAboveHighlight" className="fld-row pointer">
              <span className="lbl">Passar sobre o marca-texto</span>
              <input id="pShadowAboveHighlight" type="checkbox" />
            </label>
            <div className="grid2">
              <div className="inp-field" title="Deslocamento horizontal da sombra">
                <label htmlFor="pShadowX" className="inp-prefix scrub" data-scrub="shadowX">X</label>
                <input id="pShadowX" type="number" min="-30" max="30" step="1" className="inp-bare" defaultValue="2" aria-label="Deslocamento X" />
              </div>
              <div className="inp-field" title="Deslocamento vertical da sombra">
                <label htmlFor="pShadowY" className="inp-prefix scrub" data-scrub="shadowY">Y</label>
                <input id="pShadowY" type="number" min="-30" max="30" step="1" className="inp-bare" defaultValue="4" aria-label="Deslocamento Y" />
              </div>
            </div>
          </div>
        </div>

        {/* Vínculo com Tema do Documento */}
        <details id="secThemeLink" className="sec-sub">
          <summary className="sec-sub-t">
            <span>Vínculo com Tema do Documento</span>
          </summary>
          <div className="sec-sub-bd">
            <div id="wrapThemeFill" className="fld">
              <label htmlFor="pThemeFill" className="lbl">Cor de Fundo / Destaque</label>
              <select id="pThemeFill" className="sel" defaultValue="none">
                <option value="none">Manual (sem vínculo)</option>
                <option value="primary">Cor Primária do Tema</option>
                <option value="accent">Cor de Destaque do Tema</option>
              </select>
            </div>
            <div id="wrapThemeText" className="fld">
              <label htmlFor="pThemeText" className="lbl">Cor do Texto</label>
              <select id="pThemeText" className="sel" defaultValue="none">
                <option value="none">Manual (sem vínculo)</option>
                <option value="primary">Cor Primária do Tema</option>
                <option value="accent">Cor de Destaque do Tema</option>
              </select>
            </div>
            <div id="wrapThemeFont" className="fld">
              <label htmlFor="pThemeFont" className="lbl">Fonte do Tema</label>
              <select id="pThemeFont" className="sel" defaultValue="none">
                <option value="none">Manual (sem vínculo)</option>
                <option value="title">Fonte de Título</option>
                <option value="body">Fonte de Corpo</option>
              </select>
            </div>
            <p className="lbl m0" style={{ fontSize: 10, lineHeight: 1.35 }}>
              Objetos vinculados atualizam automaticamente quando você troca a paleta do documento.
            </p>
          </div>
        </details>
      </div>
    </details>
  );
}
