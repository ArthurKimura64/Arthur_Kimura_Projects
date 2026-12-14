"use client";

import { Ban } from "lucide-react";

export default function InspectorStyleSection() {
  return (
    <>
      <details id="secStyle" className="sec" open>
        <summary className="sec-t">
          <span>Preenchimento, Borda &amp; Efeitos</span>
        </summary>
        <div className="sec-bd">
          <div className="fld-row">
            <label htmlFor="pFillMode" className="lbl">Tipo de Fundo</label>
            <select id="pFillMode" className="sel" style={{ width: 120 }} defaultValue="solid">
              <option value="solid">Cor Sólida</option>
              <option value="gradient">Gradiente</option>
            </select>
          </div>

          <div className="fld-row">
            <label htmlFor="pFill" className="lbl" id="lblFillColor">Preenchimento</label>
            <div className="group">
              <input id="pFill" type="color" className="col-btn" defaultValue="#ffffff" />
              <button id="pFillNone" type="button" className="btn btn-ic btn-o" title="Transparente" aria-label="Fundo transparente">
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
              <div className="fld">
                <label htmlFor="pGradType" className="lbl">Estilo</label>
                <select id="pGradType" className="sel" defaultValue="linear">
                  <option value="linear">Linear</option>
                  <option value="radial">Radial</option>
                </select>
              </div>
              <div className="fld" id="wrapGradAngle">
                <label htmlFor="pGradAngle" className="lbl scrub" data-scrub="gradAngle">Ângulo (°)</label>
                <input id="pGradAngle" type="number" min="0" max="360" step="15" className="inp" defaultValue="135" />
              </div>
            </div>
          </div>

          <div className="fld-row">
            <label htmlFor="pStroke" className="lbl">Cor da Borda</label>
            <div className="group">
              <input id="pStroke" type="color" className="col-btn" defaultValue="#1e293b" />
              <button id="pStrokeNone" type="button" className="btn btn-ic btn-o" title="Sem borda" aria-label="Sem borda">
                <Ban className="ic ic-xs" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid2">
            <div className="fld">
              <label htmlFor="pStrokeW" className="lbl scrub" data-scrub="strokeWidth">Espess. (pt)</label>
              <input id="pStrokeW" type="number" step="0.5" min="0" max="20" className="inp" />
            </div>
            <div className="fld">
              <label htmlFor="pBorderStyle" className="lbl">Estilo Borda</label>
              <select id="pBorderStyle" className="sel" defaultValue="solid">
                <option value="solid">Sólida</option>
                <option value="dashed">Tracejada</option>
                <option value="dotted">Pontilhada</option>
              </select>
            </div>
          </div>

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
                <div className="fld">
                  <label htmlFor="pShadowBlur" className="lbl scrub" data-scrub="shadowBlur">Desfoque</label>
                  <input id="pShadowBlur" type="number" min="0" max="40" step="1" className="inp" defaultValue="8" />
                </div>
              </div>
              <div className="grid2">
                <div className="fld">
                  <label htmlFor="pShadowX" className="lbl scrub" data-scrub="shadowX">Desloc. X</label>
                  <input id="pShadowX" type="number" min="-30" max="30" step="1" className="inp" defaultValue="2" />
                </div>
                <div className="fld">
                  <label htmlFor="pShadowY" className="lbl scrub" data-scrub="shadowY">Desloc. Y</label>
                  <input id="pShadowY" type="number" min="-30" max="30" step="1" className="inp" defaultValue="4" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </details>

      {/* Vínculo com Tema Global — recolhido por padrão */}
      <details id="secThemeBind" className="sec">
        <summary className="sec-t">
          <span>Vínculo com Tema Global</span>
        </summary>
        <div className="sec-bd">
          <div className="fld">
            <label htmlFor="pThemeFill" className="lbl">Cor de Fundo pelo Tema</label>
            <select id="pThemeFill" className="sel" defaultValue="none">
              <option value="none">Livre (manual)</option>
              <option value="primary">Cor Primária do Tema</option>
              <option value="accent">Cor de Destaque do Tema</option>
            </select>
          </div>
          <div className="fld">
            <label htmlFor="pThemeText" className="lbl">Cor do Texto pelo Tema</label>
            <select id="pThemeText" className="sel" defaultValue="none">
              <option value="none">Livre (manual)</option>
              <option value="primary">Cor Primária do Tema</option>
              <option value="accent">Cor de Destaque do Tema</option>
            </select>
          </div>
          <div className="fld">
            <label htmlFor="pThemeFont" className="lbl">Fonte pelo Tema</label>
            <select id="pThemeFont" className="sel" defaultValue="none">
              <option value="none">Livre (manual)</option>
              <option value="title">Fonte de Título</option>
              <option value="body">Fonte de Corpo</option>
            </select>
          </div>
        </div>
      </details>
    </>
  );
}
