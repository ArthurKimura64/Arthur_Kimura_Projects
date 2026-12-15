(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  const { CONST, S, P, pg, selEls, utils, model, storage, fonts, geom } = App;
  const { $, esc, clamp, uid, r1, isFieldEl, isAcroField, normalizeHex, sanitizeColor, toast } = utils;

  // =========================================================================
  // 1. ÍCONES SVG, CACHE DE RÉGUAS E HELPERS VISUAIS
  // =========================================================================
  const ICONS = {
    sun: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    moon: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/></svg>',
    lock: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    unlock: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.4-2"/></svg>',
    eye: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a16.8 16.8 0 0 1-3.3 4.3"/><path d="M6.6 6.6A16.5 16.5 0 0 0 2 12s3.5 7 10 7c1.6 0 3.1-.4 4.4-1"/></svg>',
    dup: '<svg class="ic" style="width:12px;height:12px" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    close: '<svg class="ic" style="width:12px;height:12px" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    rotate: '<svg class="ic" style="width:12px;height:12px" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
  };

  const rulerCache = { wH: 0, hV: 0, dpr: 0, ox: 0, oy: 0 };
  const GROUP_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#f97316'];
  let draggedPageIdx = -1;

  const overflowCtx = document.createElement('canvas').getContext('2d');

  function colorForGroup(groupId) {
    let hash = 0;
    for (let i = 0; i < groupId.length; i++) {
      hash = (hash * 31 + groupId.charCodeAt(i)) | 0;
    }
    return GROUP_COLORS[Math.abs(hash) % GROUP_COLORS.length];
  }

  function measureTextHeightPt(el, pageIdx = S.pageIdx) {
    if (!overflowCtx || !el) return el?.h || 0;
    const lhMult = Number(el.lineHeight) || 1.25;
    const ls = Number(el.letterSpacing) || 0;
    const maxW = Math.max(8, el.w - CONST.TEXT_PAD_X * 2);

    if (Array.isArray(el.runs) && el.runs.length && App.richText) {
      const paragraphs = App.richText.resolveRunsForDisplay(el, pageIdx);
      let totalH = CONST.TEXT_PAD_Y * 2 + 2;
      paragraphs.forEach((para, index) => {
        if (index > 0) totalH += Number(el.paragraphSpacingBefore) || 0;
        if (!para.length) {
          totalH += (Number(el.fontSize) || 14) * lhMult;
          return;
        }
        let lineW = 0;
        let maxSz = Number(el.fontSize) || 14;
        for (const run of para) {
          const sz = Number(run.fontSize) || 14;
          overflowCtx.font = `${run.italic ? 'italic' : 'normal'} ${run.bold ? '700' : '400'} ${sz}px ${fonts.cssFontFamily(el.fontFamily)}`;
          const tokens = run.text.split(/(\s+)/).filter(Boolean);
          for (const tok of tokens) {
            const tw = overflowCtx.measureText(tok).width + ls * Math.max(0, tok.length - 1);
            if (lineW > 0 && lineW + tw > maxW) {
              totalH += maxSz * lhMult;
              lineW = tok.trim() ? tw : 0;
              maxSz = sz;
            } else {
              lineW += tw;
              if (sz > maxSz) maxSz = sz;
            }
          }
        }
        totalH += maxSz * lhMult;
      });
      return Math.ceil(totalH);
    }

    const txt = geom.formatDisplayText(el, pageIdx);
    if (!txt.trim()) return el.h;

    const size = Number(el.fontSize) || 14;
    const lh = size * lhMult;
    const wt = el.bold ? '700' : '400';
    const st = el.italic ? 'italic' : 'normal';
    overflowCtx.font = `${st} ${wt} ${size}px ${fonts.cssFontFamily(el.fontFamily)}`;

    const measure = (s) => overflowCtx.measureText(s).width + ls * Math.max(0, s.length - 1);
    const lines = geom.wrapTextLines(txt, maxW, measure);
    const paragraphCount = txt.split('\n').length;
    const paragraphGap = Math.max(0, Number(el.paragraphSpacingBefore) || 0);
    return Math.ceil(lines.length * lh + Math.max(0, paragraphCount - 1) * paragraphGap + CONST.TEXT_PAD_Y * 2 + 2);
  }

  /**
   * Renderiza texto com formatação mista (runs) ou simples em HTML seguro (anti-XSS).
   */
  function renderTextContentHtml(el, pageIdx = S.pageIdx) {
    const paragraphGap = Math.max(0, Number(el.paragraphSpacingBefore) || 0);
    const shadowColor = normalizeHex(el.shadowColor, '#0f172a');
    const shadowCss = el.shadowOn && el.shadowAboveHighlight
      ? `text-shadow:${Number(el.shadowX) || 0}px ${Number(el.shadowY) || 0}px ${Math.max(0, Number(el.shadowBlur) || 0)}px ${shadowColor};`
      : '';
    if (Array.isArray(el.runs) && el.runs.length && App.richText) {
      const paragraphs = App.richText.resolveRunsForDisplay(el, pageIdx);
      return paragraphs
        .map((para, index) => {
          const content = para.length
            ? para
            .map((r) => {
              const deco = [r.underline ? 'underline' : '', r.strike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none';
              const hl = r.highlight && r.highlight !== 'transparent'
                ? `background-color:${r.highlight};padding:0.08em 0;box-decoration-break:clone;-webkit-box-decoration-break:clone;${el.shadowOn && el.shadowAboveHighlight ? shadowCss : ''}`
                : '';
              return `<span style="font-size:${r.fontSize}px;font-weight:${r.bold ? '700' : '400'};font-style:${r.italic ? 'italic' : 'normal'};text-decoration:${deco};color:${r.color};${hl}">${esc(r.text)}</span>`;
            })
            .join('')
            : '<br>';
          return `<div style="${index ? `margin-top:${paragraphGap}px;` : ''}">${content}</div>`;
        })
        .join('');
    }

    const hlCol = sanitizeColor(el.highlight, 'transparent', true);
    const hl = hlCol !== 'transparent' ? `background-color:${hlCol};padding:0.08em 0;box-decoration-break:clone;-webkit-box-decoration-break:clone;${shadowCss}` : '';
    return geom.formatDisplayText(el, pageIdx).split('\n').map((para, index) => {
      const text = esc(para);
      const content = hl ? `<span style="${hl}">${text || '<br>'}</span>` : (text || '<br>');
      return `<div style="${index ? `margin-top:${paragraphGap}px;` : ''}">${content}</div>`;
    }).join('');
  }

  function cssFillStyle(el, fallback = 'transparent') {
    if (el.fillTransparent) return fallback;
    const c1 = normalizeHex(el.fill, '#ffffff');
    if (el.fillMode === 'gradient') {
      const c2 = normalizeHex(el.gradColor2, '#6366f1');
      if (el.gradType === 'radial') return `radial-gradient(circle, ${c1}, ${c2})`;
      const ang = ((Number(el.gradAngle) || 135) % 360 + 360) % 360;
      return `linear-gradient(${ang}deg, ${c1}, ${c2})`;
    }
    return c1;
  }

  function buildSvgGradientDef(el, gradId) {
    const c1 = normalizeHex(el.fill, '#ffffff');
    const c2 = normalizeHex(el.gradColor2, '#6366f1');
    if (el.gradType === 'radial') {
      return `<defs><radialGradient id="${gradId}" cx="50%" cy="50%" r="55%"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></radialGradient></defs>`;
    }
    const rad = (((Number(el.gradAngle) || 135) - 90) * Math.PI) / 180;
    const x1 = (50 - Math.cos(rad) * 50).toFixed(1);
    const y1 = (50 - Math.sin(rad) * 50).toFixed(1);
    const x2 = (50 + Math.cos(rad) * 50).toFixed(1);
    const y2 = (50 + Math.sin(rad) * 50).toFixed(1);
    return `<defs><linearGradient id="${gradId}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs>`;
  }

  function cssShadowFilter(el) {
    if (!el.shadowOn) return '';
    const col = normalizeHex(el.shadowColor, '#0f172a');
    const sx = Number(el.shadowX) || 0;
    const sy = Number(el.shadowY) || 0;
    const blur = Math.max(0, Number(el.shadowBlur) || 0);
    return `filter:drop-shadow(${sx}px ${sy}px ${blur}px ${col});`;
  }

  function cssFlipTransform(el) {
    const sx = el.flipX ? -1 : 1;
    const sy = el.flipY ? -1 : 1;
    return sx === 1 && sy === 1 ? '' : `transform:scale(${sx}, ${sy});`;
  }

  // =========================================================================
  // 2. CONTEÚDO INTERNO DOS ELEMENTOS (ANTI-XSS)
  // =========================================================================
  function elLabel(el) {
    if (el.name && el.name.trim()) return el.name.trim();
    if (el.type === 'text') return `T: ${(el.text || 'Texto').slice(0, 18)}`;
    if (el.type === 'textfield') return `Campo: ${el.fieldName}`;
    if (el.type === 'checkbox') return `Check: ${el.fieldName}`;
    if (el.type === 'radio') return `Rádio: ${el.fieldName} (${el.radioValue || 'opção'})`;
    if (el.type === 'dropdown') return `Lista: ${el.fieldName}`;
    if (el.type === 'button') return `Botão: ${el.buttonLabel || 'Ação'}`;
    if (el.type === 'image') return 'Imagem';
    if (el.type === 'table') return `Tabela (${el.rows || 1}×${el.cols || 1})`;
    if (el.type === 'connector') {
      const nm = { straight: 'Reto', elbow: 'Cotovelo', curved: 'Curva' }[el.connStyle] || 'Reto';
      return `Conector (${nm})`;
    }
    const shName = CONST.SHAPES.find((s) => s[0] === el.shape)?.[1] || 'Forma';
    return el.editableField ? `${shName} (Campo)` : shName;
  }

  function hasTypography(el) {
    return el.type === 'text' || el.type === 'button' || el.type === 'table' || isFieldEl(el) || (el.type === 'shape' && el.shape !== 'line');
  }

  function textCssStyle(el) {
    const deco = [el.underline ? 'underline' : '', el.strike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none';
    const sw = el.textStrokeOn ? (Number(el.textStrokeWidth) || 0.75) * 2 : 0;
    const strokeCol = normalizeHex(el.textStrokeColor, '#000000');
    const strokeCss = sw > 0 ? `-webkit-text-stroke:${sw}px ${strokeCol};paint-order:stroke fill;` : '';
    const color = normalizeHex(el.color, '#0f172a');
    return `font-family:${fonts.cssFontFamily(el.fontFamily)};font-size:${Number(el.fontSize) || 14}px;font-weight:${el.bold ? '700' : '400'};font-style:${el.italic ? 'italic' : 'normal'};text-decoration:${deco};text-align:${el.align || 'left'};letter-spacing:${Number(el.letterSpacing) || 0}px;line-height:${Number(el.lineHeight) || 1.25};color:${color};${strokeCss}`;
  }

  function dashCss(borderStyle, width) {
    const s = Math.max(1, Number(width) || 1);
    if (borderStyle === 'dashed') return `${s * 4} ${s * 3}`;
    if (borderStyle === 'dotted') return `${s} ${s * 2}`;
    return '';
  }

  function imageRenderKey(el) {
    const cropping = S.cropId === el.id ? 1 : 0;
    return [
      el.assetId, el.opacity, el.strokeTransparent, el.stroke, el.strokeWidth, el.borderStyle,
      el.flipX, el.flipY, el.shadowOn, el.shadowColor, el.shadowBlur, el.shadowX, el.shadowY,
      el.linkType, el.imgMask, el.imgRadius, el.cropT, el.cropR, el.cropB, el.cropL,
      el.brightness, el.contrast, el.saturate, cropping,
    ].join('|');
  }

  function renderElInner(el, pageIdx = S.pageIdx, scope = 'st') {
    const op = clamp(Number(el.opacity ?? 1), 0, 1);
    const fill = el.fillTransparent ? 'transparent' : normalizeHex(el.fill, '#ffffff');
    const bgFill = cssFillStyle(el, 'transparent');
    const shadowCss = cssShadowFilter(el);
    const flipCss = cssFlipTransform(el);
    const stroke = (el.strokeTransparent || !el.strokeWidth) ? 'none' : normalizeHex(el.stroke, '#1e293b');
    const sw = stroke === 'none' ? 0 : Number(el.strokeWidth || 1);
    const bStyle = ['solid', 'dashed', 'dotted'].includes(el.borderStyle) ? el.borderStyle : 'solid';
    const jc = el.vAlign === 'middle' ? 'center' : el.vAlign === 'bottom' ? 'flex-end' : 'flex-start';

    const mkBadge = (bw, bh) =>
      S.prefs.showBadges && bw >= 42 && bh >= 18
        ? `<span style="position:absolute;bottom:1px;right:2px;font-size:6.5px;font-weight:700;background:rgba(219,234,254,.92);color:#1d4ed8;padding:0 3px;border-radius:2px;pointer-events:none;line-height:1.3;">${esc(geom.fieldBadgeText(el))}</span>`
        : '';

    const hasFormula = Boolean(el.formula && el.formula.trim() && el.type !== 'dropdown');
    const formulaTag = hasFormula ? '<span class="formula-tag" title="Campo calculado por fórmula">fx</span>' : '';

    const hasLink = Boolean(!isAcroField(el) && el.linkType && el.linkType !== 'none');
    const linkTag = hasLink
      ? `<span class="link-tag" title="${el.linkType === 'page' ? `Link para Página ${el.linkPage || 1}` : esc(el.linkUrl || 'Link')}">↗</span>`
      : '';

    const activeMergeRow = App.csv?.getActiveMergeContext?.().row || null;
    const csvFieldVal = activeMergeRow && el.fieldName ? App.csv.lookupRowValue(activeMergeRow, el.fieldName) : undefined;

    const fieldDisp = (bw, bh) => {
      if (hasFormula) {
        const calc = model.evaluateFormulaPreview ? model.evaluateFormulaPreview(el) : { ok: true, value: '' };
        const disp = calc.ok ? (calc.value || '0') : '#ERRO';
        const fz = geom.getEffectiveFieldFontSize(el, bw, bh, disp);
        return { hasVal: true, fz, txt: S.editId === el.id ? '' : esc(disp) };
      }
      const rawVal = csvFieldVal !== undefined ? String(csvFieldVal) : String(el.placeholder || '');
      const hasVal = rawVal.length > 0;
      const fz = hasVal ? geom.getEffectiveFieldFontSize(el, bw, bh, rawVal) : clamp(Math.min(8.5, bh * 0.42, bw * 0.22), 5, 9);
      return {
        hasVal,
        fz,
        txt: S.editId === el.id ? '' : esc(hasVal ? rawVal : `[${el.fieldName}]`),
      };
    };

    const combOverlay = (bw) => {
      const n = Math.round(Number(el.maxLength) || 0);
      if (!el.comb || n < 2 || el.multiline) return '';
      const cells = Math.min(n, 40);
      const stepPx = bw / cells;
      return `<div style="position:absolute;inset:0;pointer-events:none;background-image:repeating-linear-gradient(to right, transparent 0, transparent ${Math.max(1, stepPx - 1).toFixed(2)}px, rgba(59,130,246,.35) ${Math.max(1, stepPx - 1).toFixed(2)}px, rgba(59,130,246,.35) ${stepPx.toFixed(2)}px);"></div>`;
    };

    if (el.type === 'shape') {
      const d = geom.buildShapePath(el, el.w, el.h);
      const da = dashCss(bStyle, sw);
      const useGrad = !el.fillTransparent && el.fillMode === 'gradient';
      const gradId = `g_${scope}_${el.id}_${pageIdx}`;
      const svgDefs = useGrad ? buildSvgGradientDef(el, gradId) : '';
      const pathFill = el.fillTransparent ? 'none' : (useGrad ? `url(#${gradId})` : fill);
      let extra = '';

      if (el.editableField && el.shape !== 'line') {
        const sf = geom.getSafeRectPt(el);
        const fd = fieldDisp(sf.iw, sf.ih);
        const fCol = normalizeHex(el.fieldColor, '#0f172a');
        extra = `<div style="position:absolute;left:${sf.ix}px;top:${sf.iy}px;width:${sf.iw}px;height:${sf.ih}px;border:1px dashed rgba(59,130,246,.75);background:rgba(59,130,246,.07);display:flex;align-items:${fd.hasVal && el.multiline ? 'flex-start' : 'center'};padding:${CONST.TEXT_PAD_Y}px ${CONST.TEXT_PAD_X}px;overflow:hidden;font-family:${fonts.cssFontFamily(el.fieldFont)};font-size:${fd.fz}px;line-height:1.18;font-weight:${el.bold ? '700' : '400'};font-style:${el.italic ? 'italic' : 'normal'};color:${fCol};text-align:${el.fieldAlign || 'left'};"><span style="width:100%;opacity:${fd.hasVal ? 1 : 0.55};white-space:${fd.hasVal && !el.multiline ? 'nowrap' : 'pre-wrap'};overflow:hidden;word-break:break-word;">${fd.txt}</span>${combOverlay(sf.iw)}${formulaTag}${mkBadge(sf.iw, sf.ih)}</div>`;
      } else if (el.text && el.shape !== 'line' && S.editId !== el.id) {
        extra = `<div style="position:absolute;inset:0;padding:${CONST.TEXT_PAD_Y}px ${CONST.TEXT_PAD_X}px;display:flex;flex-direction:column;justify-content:${jc};overflow:visible;"><div style="width:100%;white-space:pre-wrap;overflow-wrap:break-word;${textCssStyle(el)}">${renderTextContentHtml(el, pageIdx)}</div></div>`;
      }

      return `<svg width="100%" height="100%" viewBox="0 0 ${el.w} ${el.h}" style="display:block;overflow:visible;opacity:${op};pointer-events:none;${flipCss}${shadowCss}">${svgDefs}<path d="${d}" fill="${pathFill}" stroke="${stroke}" stroke-width="${sw}" ${da ? `stroke-dasharray="${da}"` : ''} stroke-linejoin="round" stroke-linecap="round"/></svg>${extra}${linkTag}`;
    }

    if (el.type === 'text') {
      const bdr = sw > 0 ? `${sw}px ${bStyle} ${stroke}` : 'none';
      const bodyHtml = S.editId === el.id ? '' : renderTextContentHtml(el, pageIdx);
      return `<div style="position:relative;width:100%;height:100%;padding:${CONST.TEXT_PAD_Y}px ${CONST.TEXT_PAD_X}px;background:${bgFill};border:${bdr};opacity:${op};display:flex;flex-direction:column;justify-content:${jc};overflow:visible;${flipCss}${shadowCss}"><div style="width:100%;white-space:pre-wrap;overflow-wrap:break-word;${textCssStyle(el)}">${bodyHtml}</div>${linkTag}</div>`;
    }

    if (el.type === 'textfield') {
      const borderClass = sw > 0 ? '' : 'field-borderless';
      const bdr = sw > 0 ? `${sw}px ${bStyle} ${stroke}` : 'none';
      const fd = fieldDisp(el.w, el.h);
      const fCol = normalizeHex(el.fieldColor, '#0f172a');
      const padX = fd.hasVal ? CONST.TEXT_PAD_X : Math.max(6, CONST.TEXT_PAD_X);
      return `<div class="${borderClass}" style="width:100%;height:100%;padding:${CONST.TEXT_PAD_Y}px ${padX}px;background:${fill === 'transparent' ? 'rgba(59,130,246,.06)' : fill};border:${bdr};opacity:${op};position:relative;display:flex;align-items:${fd.hasVal && el.multiline ? 'flex-start' : 'center'};overflow:hidden;font-family:${fonts.cssFontFamily(el.fieldFont)};font-size:${fd.fz}px;line-height:1.18;font-weight:${el.bold ? '700' : '400'};font-style:${el.italic ? 'italic' : 'normal'};color:${fCol};text-align:${el.fieldAlign || 'left'};"><span style="width:100%;opacity:${fd.hasVal ? 1 : 0.58};white-space:${!fd.hasVal || !el.multiline ? 'nowrap' : 'pre-wrap'};text-overflow:ellipsis;overflow:hidden;word-break:break-word;">${fd.txt}</span>${combOverlay(el.w)}${formulaTag}${mkBadge(el.w, el.h)}</div>`;
    }

    if (el.type === 'checkbox') {
      const fz = Math.max(10, Math.min(el.w, el.h) * 0.72);
      const isChk = csvFieldVal !== undefined ? App.csv.isTruthyCsv(csvFieldVal) : !!el.checked;
      return `<div style="width:100%;height:100%;background:${fill};border:${sw > 0 ? `${sw}px solid ${stroke}` : '1px solid #334155'};opacity:${op};display:grid;place-items:center;font-weight:900;color:#0f172a;font-size:${fz}px;line-height:1;">${isChk ? '✓' : ''}</div>`;
    }

    if (el.type === 'radio') {
      const dotSize = Math.max(5, Math.round(Math.min(el.w, el.h) * 0.44));
      const isRadSel = csvFieldVal !== undefined ? String(csvFieldVal).trim().toLowerCase() === String(el.radioValue || '').trim().toLowerCase() : !!el.checked;
      return `<div style="width:100%;height:100%;border-radius:50%;background:${fill};border:${sw > 0 ? `${sw}px solid ${stroke}` : '1.4px solid #334155'};opacity:${op};display:grid;place-items:center;">${isRadSel ? `<span style="width:${dotSize}px;height:${dotSize}px;border-radius:50%;background:#0f172a;display:block;"></span>` : ''}</div>`;
    }

    if (el.type === 'dropdown') {
      const borderClass = sw > 0 ? '' : 'field-borderless';
      const bdr = sw > 0 ? `${sw}px solid ${stroke}` : 'none';
      const fz = geom.getEffectiveFieldFontSize(el, el.w - 14, el.h);
      const fCol = normalizeHex(el.fieldColor, '#0f172a');
      const ddDisp = csvFieldVal !== undefined && String(csvFieldVal).trim() ? String(csvFieldVal) : (el.placeholder || el.options?.[0] || 'Selecionar');
      return `<div class="${borderClass}" style="width:100%;height:100%;padding:0 ${CONST.TEXT_PAD_X + 2}px;background:${fill};border:${bdr};opacity:${op};display:flex;align-items:center;justify-content:space-between;overflow:hidden;font-family:${fonts.cssFontFamily(el.fieldFont)};font-size:${fz}px;font-weight:${el.bold ? '700' : '400'};font-style:${el.italic ? 'italic' : 'normal'};color:${fCol};"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(ddDisp)}</span><span>▾</span></div>`;
    }

    if (el.type === 'button') {
      const bdr = sw > 0 ? `${sw}px ${bStyle} ${stroke}` : 'none';
      const fCol = normalizeHex(el.fieldColor, '#ffffff');
      const fz = clamp(Number(el.fieldFontSize) || 12, 6, 72);
      return `<div style="width:100%;height:100%;border-radius:4px;background:${bgFill};border:${bdr};opacity:${op};display:flex;align-items:center;justify-content:center;padding:0 6px;overflow:hidden;font-family:${fonts.cssFontFamily(el.fieldFont)};font-size:${fz}px;font-weight:${el.bold ? '700' : '400'};font-style:${el.italic ? 'italic' : 'normal'};color:${fCol};text-align:center;${shadowCss}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(el.buttonLabel || 'Botão')}</span></div>`;
    }

    if (el.type === 'image') {
      const safeSrc = model.resolveAsset(el.assetId);
      const da = dashCss(bStyle, sw);
      if (!safeSrc) {
        return `<div style="width:100%;height:100%;background:rgba(148,163,184,.18);border:1px dashed #64748b;display:grid;place-items:center;color:#64748b;font-size:10px;opacity:${op};">Imagem ausente</div>`;
      }

      const cropT = Number(el.cropT) || 0;
      const cropR = Number(el.cropR) || 0;
      const cropB = Number(el.cropB) || 0;
      const cropL = Number(el.cropL) || 0;
      const visW = Math.max(0.1, (100 - cropL - cropR) / 100);
      const visH = Math.max(0.1, (100 - cropT - cropB) / 100);
      const fullW = el.w / visW;
      const fullH = el.h / visH;
      const imgX = -(cropL / 100) * fullW;
      const imgY = -(cropT / 100) * fullH;

      const br = Number(el.brightness ?? 100);
      const ct = Number(el.contrast ?? 100);
      const st = Number(el.saturate ?? 100);
      const adjCss = br !== 100 || ct !== 100 || st !== 100
        ? `filter:brightness(${br}%) contrast(${ct}%) saturate(${st}%);`
        : '';

      const maskPath = geom.buildImageMaskPath(el, el.w, el.h);
      const clipId = `ic_${scope}_${el.id}_${pageIdx}`;
      const isCropping = S.cropId === el.id && pageIdx === S.pageIdx;

      const ghostImg = isCropping
        ? `<image href="${esc(safeSrc)}" x="${imgX}" y="${imgY}" width="${fullW}" height="${fullH}" preserveAspectRatio="none" opacity="0.32" style="${adjCss}"/>`
        : '';

      const borderPath = sw > 0
        ? `<path d="${maskPath}" fill="none" stroke="${stroke}" stroke-width="${sw}" ${da ? `stroke-dasharray="${da}"` : ''} stroke-linejoin="round"/>`
        : '';

      return `<svg width="100%" height="100%" viewBox="0 0 ${el.w} ${el.h}" style="display:block;overflow:visible;opacity:${op};pointer-events:none;${flipCss}${shadowCss}"><defs><clipPath id="${clipId}"><path d="${maskPath}"/></clipPath></defs>${ghostImg}<image href="${esc(safeSrc)}" x="${imgX}" y="${imgY}" width="${fullW}" height="${fullH}" preserveAspectRatio="none" clip-path="url(#${clipId})" style="${adjCss}"/>${borderPath}</svg>${linkTag}`;
    }

    if (el.type === 'table') {
      const m = geom.getTableMetrics(el);
      const bMode = el.gridBorderMode || 'all';
      const hasBdr = bMode !== 'none' && stroke !== 'none' && sw > 0;
      const bCss = hasBdr ? `${sw}px ${bStyle} ${stroke}` : 'none';
      const padX = clamp(Number(el.cellPadX ?? 5), 0, 24);
      const padY = clamp(Number(el.cellPadY ?? 3), 0, 24);
      const fam = fonts.cssFontFamily(el.fontFamily || 'Jost');
      const baseFz = clamp(Number(el.fontSize) || 10, 5, 72);
      const baseCol = normalizeHex(el.color, '#0f172a');
      const hdrBg = normalizeHex(el.headerBg, '#1e293b');
      const hdrCol = normalizeHex(el.headerColor, '#ffffff');
      const zebCol = normalizeHex(el.zebraColor, '#f8fafc');

      let selRange = null;
      if (S.tableSel && S.tableSel.elId === el.id && pageIdx === S.pageIdx && App.table) {
        selRange = App.table.getSelectionRange(el, S.tableSel);
      }

      const cellsHtml = [];
      for (let r = 0; r < m.rows; r++) {
        for (let c = 0; c < m.cols; c++) {
          const cell = el.cells?.[r]?.[c];
          if (!cell || cell.mergedInto) continue;

          const box = geom.getTableCellBox(el, r, c, m);
          const isHeader = el.headerRow && r === 0;
          const isZebra = el.zebraOn && (el.headerRow ? (r > 0 && r % 2 === 0) : (r % 2 === 1));
          const cellBg = cell.bg
            ? normalizeHex(cell.bg, fill)
            : isHeader
              ? hdrBg
              : isZebra
                ? zebCol
                : (cell.editable && el.fillTransparent ? 'rgba(59,130,246,.06)' : fill);

          const cellColor = cell.color
            ? normalizeHex(cell.color, baseCol)
            : (isHeader ? hdrCol : baseCol);

          const isBold = cell.bold !== null && cell.bold !== undefined ? cell.bold : (isHeader ? true : !!el.bold);
          const isItalic = cell.italic !== null && cell.italic !== undefined ? cell.italic : !!el.italic;
          const hAlign = cell.align || el.align || 'left';
          const vAl = cell.vAlign || el.vAlign || 'middle';
          const jcCell = vAl === 'top' ? 'flex-start' : vAl === 'bottom' ? 'flex-end' : 'center';

          const atBottom = r + box.rowSpan >= m.rows;
          const atRight = c + box.colSpan >= m.cols;
          const bTop = hasBdr && r === 0 ? bCss : 'none';
          const bLeft = hasBdr && c === 0 && bMode !== 'horizontal' ? bCss : 'none';
          const bRight = hasBdr && ((bMode === 'all') || (bMode === 'outer' && atRight)) ? bCss : 'none';
          const bBottom = hasBdr && ((bMode === 'all') || (bMode === 'horizontal') || (bMode === 'outer' && atBottom)) ? bCss : 'none';

          const isEditingThis = Boolean(S.editCell && S.editCell.elId === el.id && S.editCell.r === r && S.editCell.c === c && pageIdx === S.pageIdx);
          const isSelCell = Boolean(
            selRange &&
            r + box.rowSpan - 1 >= selRange.rMin &&
            r <= selRange.rMax &&
            c + box.colSpan - 1 >= selRange.cMin &&
            c <= selRange.cMax
          );

          let cellFz = baseFz;
          let dispText = '';
          let textOp = 1;
          let badge = '';

          if (cell.editable) {
            const csvCellVal = activeMergeRow && cell.fieldName ? App.csv.lookupRowValue(activeMergeRow, cell.fieldName) : undefined;
            const rawCellVal = csvCellVal !== undefined ? String(csvCellVal) : String(cell.text || '');
            const hasVal = rawCellVal.length > 0;
            const fakeField = {
              type: 'textfield',
              fieldFont: el.fontFamily || 'Jost',
              fieldSizeMode: cell.fieldSizeMode || 'autoMax',
              fieldFontSize: cell.fieldFontSize || baseFz,
              multiline: !!cell.multiline,
              bold: isBold,
              italic: isItalic,
              placeholder: rawCellVal,
            };
            cellFz = hasVal
              ? geom.getEffectiveFieldFontSize(fakeField, Math.max(8, box.w - padX * 2), Math.max(8, box.h - padY * 2), rawCellVal)
              : clamp(Math.min(8.5, box.h * 0.45, box.w * 0.2), 5, 9);
            dispText = isEditingThis ? '' : esc(hasVal ? rawCellVal : `[${cell.fieldName || 'campo'}]`);
            textOp = hasVal ? 1 : 0.55;
            if (S.prefs.showBadges && box.w >= 28 && box.h >= 14) {
              badge = '<span class="tbl-cell-pdf-badge">PDF</span>';
            }
          } else {
            const resolved = model.resolveTemplateVars ? model.resolveTemplateVars(cell.text || '', pageIdx) : String(cell.text || '');
            dispText = isEditingThis ? '' : esc(resolved);
          }

          const cls = `tbl-cell${cell.editable ? ' is-editable' : ''}${isSelCell ? ' is-cell-sel' : ''}`;
          cellsHtml.push(
            `<div class="${cls}" data-cell-r="${r}" data-cell-c="${c}" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;background:${cellBg};border-top:${bTop};border-left:${bLeft};border-right:${bRight};border-bottom:${bBottom};padding:${padY}px ${padX}px;justify-content:${jcCell};font-family:${fam};font-size:${cellFz}px;font-weight:${isBold ? '700' : '400'};font-style:${isItalic ? 'italic' : 'normal'};color:${cellColor};text-align:${hAlign};line-height:1.2;"><span style="width:100%;opacity:${textOp};white-space:pre-wrap;overflow-wrap:break-word;overflow:hidden;">${dispText}</span>${badge}</div>`
          );
        }
      }

      return `<div class="tbl-root" style="opacity:${op};${shadowCss}">${cellsHtml.join('')}</div>${linkTag}`;
    }

    if (el.type === 'connector') {
      const targetPage = S.doc.pages[pageIdx] || pg();
      const cg = geom.buildConnectorGeometry(el, targetPage);
      const col = stroke === 'none' ? normalizeHex(el.stroke, '#1e293b') : stroke;
      const lineW = Math.max(0.5, Number(el.strokeWidth || 1.8));
      const da = dashCss(bStyle, lineW);

      const renderHead = (head) => {
        if (!head) return '';
        if (head.filled) {
          return `<path d="${head.d}" fill="${col}" stroke="none" style="pointer-events:none;"/>`;
        }
        return `<path d="${head.d}" fill="none" stroke="${col}" stroke-width="${lineW}" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;"/>`;
      };

      return `<svg width="100%" height="100%" viewBox="0 0 ${el.w} ${el.h}" style="display:block;overflow:visible;opacity:${op};pointer-events:none;${shadowCss}"><path class="conn-hit" d="${cg.hitD}" fill="none" stroke="transparent" stroke-width="${Math.max(14, lineW + 10)}" stroke-linecap="round" stroke-linejoin="round"/><path d="${cg.pathD}" fill="none" stroke="${col}" stroke-width="${lineW}" ${da ? `stroke-dasharray="${da}"` : ''} stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;"/>${renderHead(cg.startHead)}${renderHead(cg.endHead)}</svg>`;
    }

    return '';
  }

  function applyElToNode(node, el, forceInner = false) {
    node.style.left = `${el.x}px`;
    node.style.top = `${el.y}px`;
    node.style.width = `${el.w}px`;
    node.style.height = `${el.h}px`;
    node.style.transform = `rotate(${el.rotation || 0}deg)`;
    node.className = `el-wrap${el.type === 'connector' ? ' is-connector' : ''}${S.sel.includes(el.id) ? ' is-sel' : ''}${el.locked ? ' locked' : ''}`;

    if (el.type === 'image') {
      const sig = `${imageRenderKey(el)}|${r1(el.w)}|${r1(el.h)}`;
      if (forceInner || node.dataset.imgSig !== sig) {
        node.innerHTML = renderElInner(el);
        node.dataset.imgSig = sig;
      }
      return;
    }

    if (forceInner || el.type === 'shape' || el.type === 'text' || el.type === 'table' || el.type === 'connector' || isFieldEl(el) || el.type === 'checkbox' || el.type === 'radio' || el.type === 'button') {
      node.innerHTML = renderElInner(el);
    }
  }

  function updateElDom(el, forceInner = false) {
    const node = $('elementsLayer')?.querySelector(`[data-id="${el.id}"]`);
    if (node) applyElToNode(node, el, forceInner);
  }

  /**
   * Atualiza apenas a classe .is-cell-sel nas células da tabela SEM recriar innerHTML.
   * Mantém os nós DOM intactos entre o 1º e o 2º clique para que o duplo clique funcione sempre.
   */
  function syncTableCellSelection(el) {
    if (!el || el.type !== 'table') return;
    const node = $('elementsLayer')?.querySelector(`[data-id="${el.id}"]`);
    if (!node) return;
    const selRange =
      S.tableSel && S.tableSel.elId === el.id && App.table
        ? App.table.getSelectionRange(el, S.tableSel)
        : null;

    for (const cellEl of node.querySelectorAll('.tbl-cell')) {
      const r = Number(cellEl.dataset.cellR);
      const c = Number(cellEl.dataset.cellC);
      const cellData = el.cells?.[r]?.[c];
      const rs = cellData?.rowSpan || 1;
      const cs = cellData?.colSpan || 1;
      const isSel = Boolean(
        selRange &&
        r + rs - 1 >= selRange.rMin &&
        r <= selRange.rMax &&
        c + cs - 1 >= selRange.cMin &&
        c <= selRange.cMax
      );
      cellEl.classList.toggle('is-cell-sel', isSel);
    }
  }

  // =========================================================================
  // 3. PALCO, SELEÇÃO, RÉGUAS OTIMIZADAS, GUIAS MANUAIS E COTAS (ALT)
  // =========================================================================
  function updateStatusBar() {
    const pageInfo = $('statusPageInfo');
    if (pageInfo) pageInfo.textContent = `Pág. ${S.pageIdx + 1} / ${S.doc.pages.length}`;

    const selInfo = $('statusSelInfo');
    if (selInfo) {
      const els = selEls();
      selInfo.textContent =
        els.length === 0
          ? 'Nenhum selecionado'
          : els.length === 1
            ? elLabel(els[0])
            : `${els.length} selecionados`;
    }

    const mPill = $('statusMergePill');
    if (mPill) {
      const mm = S.csvMerge;
      const active = Boolean(mm && mm.previewRowIdx >= 0 && mm.rows.length);
      mPill.classList.toggle('hidden', !active);
      if (active) mPill.textContent = `CSV: Reg. ${mm.previewRowIdx + 1}/${mm.rows.length}`;
    }
  }

  function updateRulerCursor() {
    const curX = S.cursorPt.x;
    const curY = S.cursorPt.y;

    const statusCursor = $('statusCursorInfo');
    if (statusCursor) {
      const xMm = (Math.round(curX * CONST.PT_TO_MM * 10) / 10).toFixed(1);
      const yMm = (Math.round(curY * CONST.PT_TO_MM * 10) / 10).toFixed(1);
      statusCursor.textContent = `X: ${xMm} mm • Y: ${yMm} mm`;
    }

    const cH = $('rulerCursorH');
    const cV = $('rulerCursorV');
    if (!cH || !cV) return;

    if (!S.prefs.showRulers) {
      cH.classList.add('hidden');
      cV.classList.add('hidden');
      return;
    }

    const pxX = rulerCache.ox + curX * S.zoom;
    const pxY = rulerCache.oy + curY * S.zoom;
    const showH = pxX >= 0 && pxX <= rulerCache.wH;
    const showV = pxY >= 0 && pxY <= rulerCache.hV;

    cH.classList.toggle('hidden', !showH);
    cV.classList.toggle('hidden', !showV);

    if (showH) cH.style.transform = `translateX(${pxX.toFixed(1)}px)`;
    if (showV) cV.style.transform = `translateY(${pxY.toFixed(1)}px)`;
  }

  /**
   * Atualiza apenas o contorno de hover sem reconstruir o #selectionLayer nem redesenhar as réguas.
   */
  function renderHover() {
    const sw = $('stageWrap');
    if (!sw) return;

    let box = $('hoverBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'hoverBox';
      box.className = 'sel-hover hidden';
      box.style.zIndex = '19';
      sw.appendChild(box);
    }

    if (!S.hoverId || S.sel.includes(S.hoverId) || P.mode !== 'idle' || S.tool !== 'select') {
      box.classList.add('hidden');
      return;
    }

    const h = pg().elements.find((e) => e.id === S.hoverId && e.visible !== false);
    if (!h) {
      box.classList.add('hidden');
      return;
    }

    const z = S.zoom;
    box.style.left = `${h.x * z}px`;
    box.style.top = `${h.y * z}px`;
    box.style.width = `${h.w * z}px`;
    box.style.height = `${h.h * z}px`;
    box.style.transform = `rotate(${h.rotation || 0}deg)`;
    box.classList.remove('hidden');
  }

  function renderSelection() {
    const layer = $('selectionLayer');
    if (!layer) return;

    const z = S.zoom;
    const selected = selEls();
    const selSet = new Set(S.sel);
    const html = [];
    const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
      .map((h) => `<div class="handle h-${h}" data-h="${h}"></div>`)
      .join('');

    const elsLayer = $('elementsLayer');
    if (elsLayer) {
      for (const child of elsLayer.children) {
        child.classList.toggle('is-sel', selSet.has(child.dataset.id));
      }
    }



    if (selected.length === 1) {
      const el = selected[0];
      if (el.type === 'connector') {
        if (!el.locked) {
          const sCls = el.startAnchor ? ' is-anchored' : '';
          const eCls = el.endAnchor ? ' is-anchored' : '';
          html.push(
            `<div class="conn-end-handle${sCls}" data-conn-end="start" style="left:${el.x1 * z}px;top:${el.y1 * z}px;" title="Ponta inicial — arraste para mover ou ancorar em um objeto"></div>`
          );
          html.push(
            `<div class="conn-end-handle${eCls}" data-conn-end="end" style="left:${el.x2 * z}px;top:${el.y2 * z}px;" title="Ponta final — arraste para mover ou ancorar em um objeto"></div>`
          );
        }
      } else if (S.cropId === el.id && el.type === 'image' && !el.locked) {
        const cropHandles = ['n', 's', 'w', 'e']
          .map((side) => `<div class="crop-handle crop-h-${side}" data-crop-h="${side}"></div>`)
          .join('');
        html.push(
          `<div class="crop-box" style="left:${el.x * z}px;top:${el.y * z}px;width:${el.w * z}px;height:${el.h * z}px;transform:rotate(${el.rotation || 0}deg);">${cropHandles}</div>`
        );
      } else {
        let tblDivs = '';
        if (el.type === 'table' && !el.locked && !S.editCell) {
          const m = geom.getTableMetrics(el);
          for (let c = 1; c < m.cols; c++) {
            tblDivs += `<div class="tbl-div-col" data-tbl-col="${c - 1}" style="left:${m.colStarts[c] * z}px" title="Arraste para ajustar a largura da coluna"></div>`;
          }
          for (let r = 1; r < m.rows; r++) {
            tblDivs += `<div class="tbl-div-row" data-tbl-row="${r - 1}" style="top:${m.rowStarts[r] * z}px" title="Arraste para ajustar a altura da linha"></div>`;
          }
        }
        const ctrls =
          !el.locked && S.editId !== el.id && !(S.editCell && S.editCell.elId === el.id)
            ? `<div class="rot-stem"></div><div class="rot-handle" data-rot="1"></div>${handles}${tblDivs}`
            : '';
        html.push(
          `<div class="sel-box${el.locked ? ' locked' : ''}" style="left:${el.x * z}px;top:${el.y * z}px;width:${el.w * z}px;height:${el.h * z}px;transform:rotate(${el.rotation || 0}deg);">${ctrls}</div>`
        );
      }
    } else if (selected.length > 1) {
      selected.forEach((el) =>
        html.push(
          `<div class="sel-box multi-item${el.locked ? ' locked' : ''}" style="left:${el.x * z}px;top:${el.y * z}px;width:${el.w * z}px;height:${el.h * z}px;transform:rotate(${el.rotation || 0}deg);"></div>`
        )
      );
      const bds = selected.map(geom.getElWorldBounds);
      const minX = Math.min(...bds.map((b) => b.minX));
      const minY = Math.min(...bds.map((b) => b.minY));
      const maxX = Math.max(...bds.map((b) => b.maxX));
      const maxY = Math.max(...bds.map((b) => b.maxY));
      const unlocked = selected.some((e) => !e.locked);
      html.push(
        `<div id="multiBbox" class="sel-box multi-main" style="left:${minX * z}px;top:${minY * z}px;width:${(maxX - minX) * z}px;height:${(maxY - minY) * z}px;">${unlocked ? handles : ''}</div>`
      );
    }

    if (S.showTabOrder) {
      const ordered = model.getOrderedAcroFields(pg());
      ordered.forEach((el, idx) => {
        const assigned = el.tabOrder > 0 ? ' is-assigned' : '';
        html.push(
          `<button type="button" class="tab-badge${assigned}" data-tab-id="${esc(el.id)}" style="left:${el.x * z}px;top:${el.y * z}px;" title="Ordem Tab #${idx + 1} (${esc(el.fieldName)}) — clique para definir o próximo número">${idx + 1}</button>`
        );
      });
    }

    layer.innerHTML = html.join('');
    renderHover();
    updateStatusBar();
    renderRulers();
  }

  function renderStage() {
    const p = pg();
    App.connector?.syncAll?.(p);
    const sw = $('stageWrap');
    const st = $('stage');
    if (!sw || !st) return;

    sw.style.width = `${p.w * S.zoom}px`;
    sw.style.height = `${p.h * S.zoom}px`;
    st.style.width = `${p.w}px`;
    st.style.height = `${p.h}px`;
    st.style.transform = `scale(${S.zoom})`;
    st.style.backgroundColor = normalizeHex(p.bg, '#ffffff');

    const bgL = $('bgImgLayer');
    if (bgL) {
      const bgUrl = model.resolveAsset(p.bgAssetId);
      bgL.style.backgroundImage = bgUrl ? `url("${bgUrl}")` : 'none';
      bgL.style.opacity = String(p.bgOp ?? 1);
    }

    const gEl = $('gridOverlay');
    if (gEl) {
      if (S.prefs.showGrid) {
        const step = (Number(S.prefs.gridStepMm) || 5) * CONST.MM_TO_PT;
        gEl.style.backgroundImage =
          'linear-gradient(to right, rgba(148,163,184,.28) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,.28) 1px, transparent 1px)';
        gEl.style.backgroundSize = `${step}px ${step}px`;
      } else {
        gEl.style.backgroundImage = 'none';
      }
    }

    const mEl = $('marginOverlay');
    if (mEl) {
      mEl.classList.toggle('hidden', !S.prefs.showMargins);
      mEl.style.inset = `${10 * CONST.MM_TO_PT}px`;
    }

    // Camada de elementos mestres vindos de outras páginas
    let masterLayer = $('masterElementsLayer');
    if (!masterLayer) {
      masterLayer = document.createElement('div');
      masterLayer.id = 'masterElementsLayer';
      masterLayer.style.cssText = 'position:absolute;inset:0;z-index:4;pointer-events:none;';
      st.insertBefore(masterLayer, $('elementsLayer'));
    }
    const masters = model.getMasterElementsForPage ? model.getMasterElementsForPage(S.pageIdx) : [];
    masterLayer.innerHTML = masters
      .map(
        ({ el }) =>
          `<div class="el-master-ghost" style="left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;transform:rotate(${el.rotation || 0}deg);">${renderElInner(el, S.pageIdx, 'ms')}</div>`
      )
      .join('');

    const layer = $('elementsLayer');
    const existingNodes = new Map();
    for (const child of Array.from(layer.children)) {
      if (child.dataset.id) existingNodes.set(child.dataset.id, child);
    }

    const visibleEls = p.elements.filter((el) => el.visible !== false);
    const orderedNodes = [];

    for (const el of visibleEls) {
      let node = existingNodes.get(el.id);
      if (node) {
        existingNodes.delete(el.id);
        applyElToNode(node, el, el.type !== 'image');
      } else {
        node = document.createElement('div');
        node.dataset.id = el.id;
        applyElToNode(node, el, true);
      }
      orderedNodes.push(node);
    }

    for (const staleNode of existingNodes.values()) staleNode.remove();

    orderedNodes.forEach((node, index) => {
      const currentAtSlot = layer.children[index];
      if (currentAtSlot !== node) layer.insertBefore(node, currentAtSlot || null);
    });

    syncInlineEditor();
    renderManualGuides();
    renderPdfTextOverlay();
    renderSelection();
  }

  function renderRulers() {
    const RULER_SIZE = 20;
    const show = S.prefs.showRulers;
    const rH = $('rulerH');
    const rV = $('rulerV');
    const vp = $('viewport');
    const st = $('stage');
    if (!rH || !rV || !vp || !st) return;

    rH.classList.toggle('hidden', !show);
    rV.classList.toggle('hidden', !show);
    document.querySelector('.ruler-corner')?.classList.toggle('hidden', !show);
    vp.style.top = show ? `${RULER_SIZE}px` : '0';
    vp.style.left = show ? `${RULER_SIZE}px` : '0';

    if (!show) {
      updateRulerCursor();
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    const stR = st.getBoundingClientRect();
    const hR = rH.getBoundingClientRect();
    const vR = rV.getBoundingClientRect();
    const wH = Math.max(1, Math.round(hR.width));
    const hV = Math.max(1, Math.round(vR.height));
    const ox = stR.left - hR.left;
    const oy = stR.top - vR.top;

    if (rulerCache.wH !== wH || rulerCache.dpr !== dpr) {
      rH.width = Math.round(wH * dpr);
      rH.height = Math.round(RULER_SIZE * dpr);
      rulerCache.wH = wH;
    }
    if (rulerCache.hV !== hV || rulerCache.dpr !== dpr) {
      rV.width = Math.round(RULER_SIZE * dpr);
      rV.height = Math.round(hV * dpr);
      rulerCache.hV = hV;
    }
    rulerCache.dpr = dpr;
    rulerCache.ox = ox;
    rulerCache.oy = oy;

    const pxMm = CONST.MM_TO_PT * S.zoom;
    const step = pxMm < 2.2 ? 20 : pxMm < 5 ? 10 : pxMm < 12 ? 5 : 1;
    const cs = getComputedStyle(document.documentElement);
    const fg = cs.getPropertyValue('--muted').trim() || '#8b95a9';
    const txt = cs.getPropertyValue('--text').trim() || '#e6eaf2';
    const bds = selEls().map(geom.getElWorldBounds);
    const p = pg();

    const ch = rH.getContext('2d');
    ch.setTransform(dpr, 0, 0, dpr, 0, 0);
    ch.clearRect(0, 0, wH, RULER_SIZE);
    ch.fillStyle = 'rgba(148,163,184,0.12)';
    ch.fillRect(ox, 0, p.w * S.zoom, RULER_SIZE);
    if (bds.length) {
      const x1 = Math.min(...bds.map((b) => b.minX)) * S.zoom + ox;
      const x2 = Math.max(...bds.map((b) => b.maxX)) * S.zoom + ox;
      ch.fillStyle = 'rgba(59,130,246,0.26)';
      ch.fillRect(x1, 0, x2 - x1, RULER_SIZE);
    }
    ch.strokeStyle = fg;
    ch.fillStyle = txt;
    ch.font = '9px sans-serif';
    for (
      let m = Math.max(0, Math.floor(-ox / pxMm / step) * step);
      m <= Math.min(Math.ceil(p.w * CONST.PT_TO_MM), Math.ceil((wH - ox) / pxMm));
      m += step
    ) {
      const x = Math.round(ox + m * pxMm) + 0.5;
      const maj = m % (step >= 10 ? step : step * 2) === 0;
      ch.beginPath();
      ch.moveTo(x, maj ? 5 : 13);
      ch.lineTo(x, RULER_SIZE);
      ch.stroke();
      if (maj) ch.fillText(String(m), x + 2, 9);
    }

    const cv = rV.getContext('2d');
    cv.setTransform(dpr, 0, 0, dpr, 0, 0);
    cv.clearRect(0, 0, RULER_SIZE, hV);
    cv.fillStyle = 'rgba(148,163,184,0.12)';
    cv.fillRect(0, oy, RULER_SIZE, p.h * S.zoom);
    if (bds.length) {
      const y1 = Math.min(...bds.map((b) => b.minY)) * S.zoom + oy;
      const y2 = Math.max(...bds.map((b) => b.maxY)) * S.zoom + oy;
      cv.fillStyle = 'rgba(59,130,246,0.26)';
      cv.fillRect(0, y1, RULER_SIZE, y2 - y1);
    }
    cv.strokeStyle = fg;
    cv.fillStyle = txt;
    cv.font = '9px sans-serif';
    for (
      let m = Math.max(0, Math.floor(-oy / pxMm / step) * step);
      m <= Math.min(Math.ceil(p.h * CONST.PT_TO_MM), Math.ceil((hV - oy) / pxMm));
      m += step
    ) {
      const y = Math.round(oy + m * pxMm) + 0.5;
      const maj = m % (step >= 10 ? step : step * 2) === 0;
      cv.beginPath();
      cv.moveTo(maj ? 5 : 13, y);
      cv.lineTo(RULER_SIZE, y);
      cv.stroke();
      if (maj) {
        cv.save();
        cv.translate(9, y - 2);
        cv.rotate(-Math.PI / 2);
        cv.fillText(String(m), -14, 0);
        cv.restore();
      }
    }

    updateRulerCursor();
  }

  function renderManualGuides() {
    const layer = $('manualGuidesLayer');
    if (!layer) return;

    const p = pg();
    const g = p.guides || { v: [], h: [] };
    if (S.prefs.showManualGuides === false) {
      layer.innerHTML = '';
      return;
    }

    const z = S.zoom;
    const html = [];

    (g.v || []).forEach((pos, idx) => {
      const mm = r1(pos * CONST.PT_TO_MM);
      html.push(
        `<div class="mguide-v" data-guide-axis="v" data-guide-idx="${idx}" style="left:${pos * z}px" title="Guia vertical (${mm} mm) — arraste para mover ou duplo clique para remover"></div>`
      );
    });

    (g.h || []).forEach((pos, idx) => {
      const mm = r1(pos * CONST.PT_TO_MM);
      html.push(
        `<div class="mguide-h" data-guide-axis="h" data-guide-idx="${idx}" style="top:${pos * z}px" title="Guia horizontal (${mm} mm) — arraste para mover ou duplo clique para remover"></div>`
      );
    });

    layer.innerHTML = html.join('');
  }

  /**
   * Exibe os pontos magnéticos (N, E, S, W) nos objetos próximos enquanto o usuário
   * desenha um conector ou arrasta uma de suas pontas.
   */
  /**
   * Exibe retângulos azuis clicáveis sobre os textos nativos detectados no PDF importado
   * quando o modo interativo de edição de texto PDF está ativo.
   */
  function renderPdfTextOverlay() {
    const layer = $('pdfTextOverlayLayer');
    if (!layer) return;

    const st = S.pdfTextEdit;
    if (!st || !st.active || st.pageIdx !== S.pageIdx || !Array.isArray(st.blocks) || !st.blocks.length) {
      layer.innerHTML = '';
      return;
    }

    const z = S.zoom;
    const isOcr = st.source === 'ocr';
    layer.innerHTML = st.blocks
      .map((b, idx) => {
        const confTxt = isOcr && b.confidence ? ` (${b.confidence}%)` : '';
        return `<div class="pdf-text-hit${isOcr ? ' is-ocr' : ''}" data-pdf-block="${idx}" style="left:${b.x * z}px;top:${b.y * z}px;width:${b.w * z}px;height:${b.h * z}px;" title="Clique para editar${confTxt}: ${esc(b.text.slice(0, 110))}"></div>`;
      })
      .join('');
  }

  function renderAnchors(hotAnchor = null, focusPt = null, excludeIds = new Set()) {
    const layer = $('anchorsLayer');
    if (!layer) return;

    if (!focusPt && !hotAnchor) {
      layer.innerHTML = '';
      return;
    }

    const p = pg();
    const z = S.zoom;
    const radius = 90 / z;
    const html = [];

    for (const el of p.elements) {
      if (el.visible === false || el.type === 'connector' || excludeIds.has(el.id)) continue;
      const b = geom.getElWorldBounds(el);
      const isHotEl = hotAnchor && hotAnchor.elId === el.id;
      const isNear = focusPt &&
        focusPt.x >= b.minX - radius &&
        focusPt.x <= b.maxX + radius &&
        focusPt.y >= b.minY - radius &&
        focusPt.y <= b.maxY + radius;

      if (!isHotEl && !isNear) continue;

      for (const a of geom.getElementAnchors(el)) {
        const hot = Boolean(hotAnchor && hotAnchor.elId === a.elId && hotAnchor.side === a.side);
        html.push(
          `<div class="conn-anchor-dot${hot ? ' is-hot' : ''}" style="left:${a.x * z}px;top:${a.y * z}px;"></div>`
        );
      }
    }

    layer.innerHTML = html.join('');
  }

  function showGuides(lines) {
    const gl = $('guidesLayer');
    if (!gl) return;
    gl.innerHTML = lines
      .map((l) => `<div class="guide-${l.axis}${l.grid ? ' grid' : ''}" style="${l.axis === 'v' ? 'left' : 'top'}:${l.pos * S.zoom}px"></div>`)
      .join('');
  }

  function renderMeasures(targetId = null) {
    const layer = $('measureLayer');
    if (!layer) return;

    const sel = selEls();
    if (!S.altDown || !sel.length || P.mode !== 'idle') {
      layer.innerHTML = '';
      return;
    }

    const selBds = sel.map(geom.getElWorldBounds);
    const A = {
      minX: Math.min(...selBds.map((b) => b.minX)),
      minY: Math.min(...selBds.map((b) => b.minY)),
      maxX: Math.max(...selBds.map((b) => b.maxX)),
      maxY: Math.max(...selBds.map((b) => b.maxY)),
    };
    const acx = (A.minX + A.maxX) / 2;
    const acy = (A.minY + A.maxY) / 2;

    const targetEl = targetId && !S.sel.includes(targetId)
      ? pg().elements.find((e) => e.id === targetId && e.visible !== false)
      : null;

    const z = S.zoom;
    const html = [];

    const addH = (x1, x2, y) => {
      const distPt = Math.abs(x2 - x1);
      if (distPt < 0.5) return;
      const left = Math.min(x1, x2) * z;
      const w = distPt * z;
      const mm = r1(distPt * CONST.PT_TO_MM);
      html.push(`<div class="measure-line-h" style="left:${left}px;top:${y * z}px;width:${w}px"></div>`);
      html.push(`<div class="measure-pill" style="left:${left + w / 2}px;top:${y * z - 10}px">${mm} mm</div>`);
    };

    const addV = (y1, y2, x) => {
      const distPt = Math.abs(y2 - y1);
      if (distPt < 0.5) return;
      const top = Math.min(y1, y2) * z;
      const h = distPt * z;
      const mm = r1(distPt * CONST.PT_TO_MM);
      html.push(`<div class="measure-line-v" style="left:${x * z}px;top:${top}px;height:${h}px"></div>`);
      html.push(`<div class="measure-pill" style="left:${x * z + 22}px;top:${top + h / 2}px">${mm} mm</div>`);
    };

    if (targetEl) {
      const B = geom.getElWorldBounds(targetEl);
      if (A.maxX <= B.minX) addH(A.maxX, B.minX, acy);
      else if (B.maxX <= A.minX) addH(B.maxX, A.minX, acy);
      else addH(A.minX, B.minX, Math.min(A.minY, B.minY));

      if (A.maxY <= B.minY) addV(A.maxY, B.minY, acx);
      else if (B.maxY <= A.minY) addV(B.maxY, A.minY, acx);
      else addV(A.minY, B.minY, Math.min(A.minX, B.minX));
    } else {
      const p = pg();
      addH(0, A.minX, acy);
      addH(A.maxX, p.w, acy);
      addV(0, A.minY, acx);
      addV(A.maxY, p.h, acx);
    }

    layer.innerHTML = html.join('');
  }

  function showHud(x, y, txt) {
    const h = $('hudBox');
    if (!h) return;
    h.textContent = txt;
    h.style.left = `${x + 14}px`;
    h.style.top = `${y + 14}px`;
    h.classList.remove('hidden');
  }

  function hideHud() { $('hudBox')?.classList.add('hidden'); }
  function hidePopovers() {
    ['shapesPop', 'snapPop', 'ctxMenu', 'colorPop', 'fileMenuPop', 'editMenuPop', 'insertMenuPop', 'arrangeMenuPop', 'toolsMenuPop', 'fieldsPop'].forEach((id) =>
      $(id)?.classList.add('hidden')
    );
    ['menuFileBtn', 'menuEditBtn', 'menuInsertBtn', 'menuArrangeBtn', 'menuToolsBtn'].forEach((id) => $(id)?.setAttribute('aria-expanded', 'false'));
  }

  // =========================================================================
  // 4. MINIATURAS DE PÁGINAS E PAINEL DE CAMADAS
  // =========================================================================
  const THUMB_W = 140;

  function buildPageThumbHtml(p, pageIdx = S.pageIdx) {
    const sc = THUMB_W / p.w;
    const bgUrl = model.resolveAsset(p.bgAssetId);
    const masters = model.getMasterElementsForPage ? model.getMasterElementsForPage(pageIdx).map((m) => m.el) : [];
    const allVis = [...masters, ...p.elements.filter((e) => e.visible !== false)];
    return `
      ${bgUrl ? `<div style="position:absolute;inset:0;background:url('${esc(bgUrl)}') center/100% 100%;opacity:${p.bgOp ?? 1}"></div>` : ''}
      <div style="width:${p.w}px;height:${p.h}px;transform:scale(${sc});transform-origin:top left;position:relative;">
        ${allVis
          .map(
            (el) =>
              `<div style="position:absolute;left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;transform:rotate(${el.rotation || 0}deg);">${renderElInner(el, pageIdx, 'th')}</div>`
          )
          .join('')}
      </div>`;
  }

  function updateActivePageThumb() {
    const p = pg();
    const thumb = $('pagesList')?.querySelector(`.page-card[data-page-idx="${S.pageIdx}"] .page-thumb`);
    if (!thumb) {
      renderPagesSidebar();
      return;
    }
    const sc = THUMB_W / p.w;
    thumb.style.height = `${p.h * sc}px`;
    thumb.style.background = normalizeHex(p.bg, '#ffffff');
    thumb.innerHTML = buildPageThumbHtml(p, S.pageIdx);
  }

  function scheduleThumbRender() {
    clearTimeout(S.thumbTimer);
    S.thumbTimer = setTimeout(updateActivePageThumb, 180);
  }

  function renderPagesSidebar() {
    const list = $('pagesList');
    if (!list) return;
    if ($('pagesCount')) $('pagesCount').textContent = String(S.doc.pages.length);
    list.innerHTML = '';

    S.doc.pages.forEach((p, idx) => {
      const sc = THUMB_W / p.w;
      const card = document.createElement('div');
      card.className = `page-card${idx === S.pageIdx ? ' active' : ''}`;
      card.dataset.pageIdx = String(idx);
      card.draggable = true;
      card.innerHTML = `
        <span class="gs-slide-num">${idx + 1}</span>
        <div class="gs-slide-body">
          <div class="gs-slide-actions">
            <button type="button" class="btn btn-ic" style="height:20px;width:20px;border-radius:99px" data-pg-dup="${idx}" title="Duplicar página" aria-label="Duplicar página">${ICONS.dup}</button>
            <button type="button" class="btn btn-ic btn-d" style="height:20px;width:20px;border-radius:99px" data-pg-del="${idx}" title="Excluir página" aria-label="Excluir página">${ICONS.close}</button>
          </div>
          <div class="page-thumb" style="height:${p.h * sc}px;background:${normalizeHex(p.bg, '#ffffff')}">
            ${buildPageThumbHtml(p, idx)}
          </div>
        </div>`;

      card.addEventListener('click', (e) => {
        commitActiveControl();
        closeInline();

        const dupBtn = e.target.closest('[data-pg-dup]');
        if (dupBtn) {
          storage.snapshot();
          const cp = JSON.parse(JSON.stringify(S.doc.pages[idx]));
          cp.id = uid('pg');
          const gMap = {};
          const idMap = {};
          const radioGroupMap = {};
          const usedNames = model.collectFieldNames();
          cp.elements.forEach((el) => {
            const oldId = el.id;
            el.id = uid(el.type);
            idMap[oldId] = el.id;
            if (el.type === 'table') {
              App.table?.cloneTableFieldNames?.(el, usedNames);
            } else if (el.type === 'radio' && el.fieldName) {
              if (!radioGroupMap[el.fieldName]) {
                radioGroupMap[el.fieldName] = model.nextFieldName(el.fieldName, usedNames);
              }
              el.fieldName = radioGroupMap[el.fieldName];
            } else if (el.fieldName) {
              el.fieldName = model.nextFieldName(el.fieldName, usedNames);
            }
            if (el.groupId) el.groupId = gMap[el.groupId] || (gMap[el.groupId] = uid('grp'));
          });
          App.connector?.remapAnchors?.(cp.elements, idMap);
          S.doc.pages.splice(idx + 1, 0, cp);
          S.pageIdx = idx + 1;
          S.sel = [];
          S.cropId = null;
          renderAll();
          return;
        }

        const delBtn = e.target.closest('[data-pg-del]');
        if (delBtn) {
          if (S.doc.pages.length <= 1) return toast('Mínimo de 1 página.', true);
          storage.snapshot();
          S.doc.pages.splice(idx, 1);
          S.pageIdx = clamp(S.pageIdx, 0, S.doc.pages.length - 1);
          S.sel = [];
          S.cropId = null;
          renderAll();
          return;
        }

        S.pageIdx = idx;
        S.sel = [];
        S.cropId = null;
        if (S.pdfTextEdit?.active && S.pdfTextEdit.pageIdx !== idx) S.pdfTextEdit = { active: false, pageIdx: -1, source: 'pdf', blocks: [], fullText: '' };
        renderAll();
      });

      card.addEventListener('dragstart', (e) => {
        draggedPageIdx = idx;
        card.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', 'page-reorder');
      });

      card.addEventListener('dragend', () => {
        draggedPageIdx = -1;
        card.classList.remove('dragging', 'drag-over-top', 'drag-over-bottom');
      });

      card.addEventListener('dragover', (e) => {
        if (draggedPageIdx === -1 || draggedPageIdx === idx) return;
        e.preventDefault();
        const rect = card.getBoundingClientRect();
        const isTop = e.clientY < rect.top + rect.height / 2;
        card.classList.toggle('drag-over-top', isTop);
        card.classList.toggle('drag-over-bottom', !isTop);
      });

      card.addEventListener('dragleave', () => {
        card.classList.remove('drag-over-top', 'drag-over-bottom');
      });

      card.addEventListener('drop', (e) => {
        if (draggedPageIdx === -1 || draggedPageIdx === idx) return;
        e.preventDefault();
        e.stopPropagation();

        const dropBefore = card.classList.contains('drag-over-top');
        card.classList.remove('drag-over-top', 'drag-over-bottom');

        const activeId = pg().id;
        storage.snapshot();

        const [movedPage] = S.doc.pages.splice(draggedPageIdx, 1);
        let insertAt = draggedPageIdx < idx ? idx - 1 : idx;
        if (!dropBefore) insertAt++;
        S.doc.pages.splice(insertAt, 0, movedPage);

        S.pageIdx = Math.max(0, S.doc.pages.findIndex((item) => item.id === activeId));
        draggedPageIdx = -1;
        renderAll();
        toast(`Página movida para a posição ${insertAt + 1}.`);
      });

      list.appendChild(card);
    });

    const mv = $('layMovePage');
    if (mv) {
      mv.innerHTML =
        '<option value="">Mover p/ pág...</option>' +
        S.doc.pages.map((_, i) => `<option value="${i}">Página ${i + 1}</option>`).join('');
    }
    updateStatusBar();
    renderPageGrid();
  }

  function renderPageGrid() {
    const ov = $('pageGridOverlay');
    const grid = $('pageGridCards');
    const btn = $('btnPageGridView');
    if (btn) btn.classList.toggle('active', !!S.pageGridView);
    if (!ov || !grid) return;

    ov.classList.toggle('hidden', !S.pageGridView);
    if (!S.pageGridView) return;

    const total = S.doc.pages.length;
    if ($('pageGridCount')) {
      $('pageGridCount').textContent = `${total} ${total === 1 ? 'página' : 'páginas'}`;
    }

    const cols = clamp(Number(S.pageGridCols) || 4, 3, 5);
    grid.style.setProperty('--pg-grid-cols', String(cols));
    if ($('selGridCols')) $('selGridCols').value = String(cols);

    const cardThumbW = cols === 3 ? 250 : cols === 5 ? 164 : 204;
    grid.innerHTML = '';

    let gridDragIdx = -1;

    S.doc.pages.forEach((p, idx) => {
      const sc = cardThumbW / p.w;
      const bgUrl = model.resolveAsset(p.bgAssetId);
      const masters = model.getMasterElementsForPage ? model.getMasterElementsForPage(idx).map((m) => m.el) : [];
      const allVis = [...masters, ...p.elements.filter((e) => e.visible !== false)];
      const hasNotes = Boolean(p.notes && p.notes.trim());

      const card = document.createElement('div');
      card.className = `pg-grid-card${idx === S.pageIdx ? ' active' : ''}`;
      card.dataset.gridPageIdx = String(idx);
      card.draggable = true;
      card.innerHTML = `
        <div class="pg-grid-card-hd">
          <span class="pg-grid-num">${idx + 1}${p.bookmarkTitle ? ` · ${esc(p.bookmarkTitle)}` : ''}</span>
          <div class="group">
            ${hasNotes ? '<span class="pg-grid-note-dot" title="Possui notas do apresentador"></span>' : ''}
            <button type="button" class="btn btn-ic" style="height:22px;width:22px;border-radius:99px" data-g-rot="${idx}" title="Girar página 90°" aria-label="Girar página">${ICONS.rotate}</button>
            <button type="button" class="btn btn-ic" style="height:22px;width:22px;border-radius:99px" data-g-dup="${idx}" title="Duplicar página" aria-label="Duplicar página">${ICONS.dup}</button>
            <button type="button" class="btn btn-ic btn-d" style="height:22px;width:22px;border-radius:99px" data-g-del="${idx}" title="Excluir página" aria-label="Excluir página">${ICONS.close}</button>
          </div>
        </div>
        <div class="pg-grid-preview-wrap">
          <div class="pg-grid-thumb" style="width:${cardThumbW}px;height:${Math.round(p.h * sc)}px;background:${normalizeHex(p.bg, '#ffffff')}">
            ${bgUrl ? `<div style="position:absolute;inset:0;background:url('${esc(bgUrl)}') center/100% 100%;opacity:${p.bgOp ?? 1}"></div>` : ''}
            <div style="width:${p.w}px;height:${p.h}px;transform:scale(${sc});transform-origin:top left;position:relative;pointer-events:none;">
              ${allVis
                .map(
                  (el) =>
                    `<div style="position:absolute;left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;transform:rotate(${el.rotation || 0}deg);">${renderElInner(el, idx, 'gr')}</div>`
                )
                .join('')}
            </div>
          </div>
        </div>`;

      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-g-rot]')) {
          App.actions?.rotatePageByIndex90?.(idx);
          return;
        }
        if (e.target.closest('[data-g-dup]')) {
          storage.snapshot();
          const cp = JSON.parse(JSON.stringify(S.doc.pages[idx]));
          cp.id = uid('pg');
          const gMap = {};
          const idMap = {};
          const radioGroupMap = {};
          const usedNames = model.collectFieldNames();
          cp.elements.forEach((el) => {
            const oldId = el.id;
            el.id = uid(el.type);
            idMap[oldId] = el.id;
            if (el.type === 'table') App.table?.cloneTableFieldNames?.(el, usedNames);
            else if (el.type === 'radio' && el.fieldName) {
              if (!radioGroupMap[el.fieldName]) radioGroupMap[el.fieldName] = model.nextFieldName(el.fieldName, usedNames);
              el.fieldName = radioGroupMap[el.fieldName];
            } else if (el.fieldName) el.fieldName = model.nextFieldName(el.fieldName, usedNames);
            if (el.groupId) el.groupId = gMap[el.groupId] || (gMap[el.groupId] = uid('grp'));
          });
          App.connector?.remapAnchors?.(cp.elements, idMap);
          S.doc.pages.splice(idx + 1, 0, cp);
          S.pageIdx = idx + 1;
          S.sel = [];
          renderAll();
          return;
        }
        if (e.target.closest('[data-g-del]')) {
          if (S.doc.pages.length <= 1) return toast('Mínimo de 1 página.', true);
          storage.snapshot();
          S.doc.pages.splice(idx, 1);
          S.pageIdx = clamp(S.pageIdx, 0, S.doc.pages.length - 1);
          S.sel = [];
          renderAll();
          return;
        }
        S.pageIdx = idx;
        S.sel = [];
        renderAll();
      });

      card.addEventListener('dblclick', (e) => {
        if (e.target.closest('button')) return;
        S.pageIdx = idx;
        S.pageGridView = false;
        S.sel = [];
        renderAll();
        App.actions?.fitZoom?.();
      });

      card.addEventListener('dragstart', (e) => {
        gridDragIdx = idx;
        card.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', 'grid-page');
      });

      card.addEventListener('dragend', () => {
        gridDragIdx = -1;
        card.classList.remove('dragging', 'drag-over');
      });

      card.addEventListener('dragover', (e) => {
        if (gridDragIdx === -1 || gridDragIdx === idx) return;
        e.preventDefault();
        card.classList.add('drag-over');
      });

      card.addEventListener('dragleave', () => card.classList.remove('drag-over'));

      card.addEventListener('drop', (e) => {
        if (gridDragIdx === -1 || gridDragIdx === idx) return;
        e.preventDefault();
        e.stopPropagation();
        card.classList.remove('drag-over');
        const activeId = pg().id;
        storage.snapshot();
        const [moved] = S.doc.pages.splice(gridDragIdx, 1);
        S.doc.pages.splice(idx, 0, moved);
        S.pageIdx = Math.max(0, S.doc.pages.findIndex((item) => item.id === activeId));
        gridDragIdx = -1;
        renderAll();
        toast(`Página movida para a posição ${idx + 1}.`);
      });

      grid.appendChild(card);
    });

    // Cartão final "+ Nova página"
    const addCard = document.createElement('button');
    addCard.type = 'button';
    addCard.className = 'pg-grid-add-card';
    addCard.innerHTML = '<span class="pg-grid-add-plus">+</span><span>Nova página</span>';
    addCard.addEventListener('click', () => $('btnAddPage')?.click());
    grid.appendChild(addCard);
  }

  function syncSpeakerNotes() {
    const dock = $('speakerNotesDock');
    const btn = $('btnToggleNotes');
    const inp = $('speakerNotesInput');
    const title = $('speakerNotesTitle');

    if (btn) btn.classList.toggle('active', !!S.showNotes);
    if (!dock) return;

    const show = Boolean(S.showNotes && !S.pageGridView);
    dock.classList.toggle('hidden', !show);

    const p = pg();
    if (title) {
      title.textContent = `Notas do apresentador — Página ${S.pageIdx + 1}${p?.bookmarkTitle ? ` (${p.bookmarkTitle})` : ''}`;
    }
    if (inp && document.activeElement !== inp) {
      inp.value = p?.notes || '';
    }
  }


  function startLayerRename(row, nameSpan, el) {
    if (row.querySelector('.layer-rename-inp')) return;

    row.draggable = false;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'layer-rename-inp';
    inp.value = el.name || elLabel(el);
    inp.maxLength = 60;

    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      if (save) {
        const nextName = inp.value.trim();
        if (nextName !== (el.name || '')) {
          storage.snapshot();
          el.name = nextName;
        }
      }
      renderLayers();
      syncInspector(true);
      updateStatusBar();
    };

    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('mousedown', (e) => e.stopPropagation());
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      e.stopPropagation();
    });
    inp.addEventListener('blur', () => finish(true));

    nameSpan.replaceWith(inp);
    inp.focus();
    inp.select();
  }

  function renderLayers() {
    const modal = $('layersModal');
    if (modal && modal.classList.contains('hidden')) return;
    const list = $('layersList');
    if (!list) return;
    const els = pg().elements;
    const query = ($('laySearch')?.value || '').trim().toLowerCase();
    list.innerHTML = '';

    if (!els.length) {
      list.innerHTML = '<div class="lbl" style="text-align:center;padding:12px">Sem camadas</div>';
      return;
    }

    let shown = 0;

    for (let i = els.length - 1; i >= 0; i--) {
      const el = els[i];
      const label = elLabel(el);
      const searchable = `${label} ${el.fieldName || ''} ${el.type}`.toLowerCase();
      if (query && !searchable.includes(query)) continue;

      shown++;
      const isSel = S.sel.includes(el.id);
      const groupBar = el.groupId
        ? `<span class="layer-group-bar" style="background:${colorForGroup(el.groupId)}" title="Elemento agrupado"></span>`
        : '';
      const masterTag = el.repeatAllPages ? '<span class="master-tag" title="Repetido em todas as páginas">Mestre</span>' : '';

      const row = document.createElement('div');
      row.className = `layer-item${isSel ? ' is-sel' : ''}`;
      row.draggable = true;
      row.innerHTML = `
        <input type="checkbox" ${isSel ? 'checked' : ''} data-lchk="${esc(el.id)}" aria-label="Selecionar camada" />
        ${groupBar}
        <span class="layer-name" title="Duplo clique para renomear">${esc(label)}</span>
        ${masterTag}
        <button type="button" class="btn btn-ic" style="height:22px;width:22px" data-lvis="${esc(el.id)}" title="Visibilidade" aria-label="Visibilidade">${el.visible === false ? ICONS.eyeOff : ICONS.eye}</button>
        <button type="button" class="btn btn-ic" style="height:22px;width:22px" data-llock="${esc(el.id)}" title="Bloqueio" aria-label="Bloqueio">${el.locked ? ICONS.lock : ICONS.unlock}</button>`;

      const nameSpan = row.querySelector('.layer-name');
      nameSpan?.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        startLayerRename(row, nameSpan, el);
      });

      row.addEventListener('click', (e) => {
        commitActiveControl();
        closeInline();

        if (e.target.closest('[data-lvis]')) {
          storage.snapshot();
          el.visible = el.visible === false;
          renderAll();
          return;
        }
        if (e.target.closest('[data-llock]')) {
          storage.snapshot();
          el.locked = !el.locked;
          renderAll();
          return;
        }
        if (e.target.closest('[data-lchk]') || e.ctrlKey || e.metaKey) {
          S.sel = S.sel.includes(el.id) ? S.sel.filter((x) => x !== el.id) : [...S.sel, el.id];
        } else if (e.shiftKey && S.lastLayerClick >= 0) {
          const a = Math.min(S.lastLayerClick, i);
          const b = Math.max(S.lastLayerClick, i);
          S.sel = Array.from(new Set([...S.sel, ...els.slice(a, b + 1).map((x) => x.id)]));
        } else {
          S.sel = [el.id];
        }
        if (S.tableSel && !S.sel.includes(S.tableSel.elId)) {
          const prevTbl = pg().elements.find((x) => x.id === S.tableSel.elId);
          S.tableSel = null;
          if (prevTbl) updateElDom(prevTbl, true);
        }
        S.lastLayerClick = i;
        renderSelection();
        syncInspector(true);
        renderLayers();
      });

      row.addEventListener('dragstart', (e) => {
        if (!S.sel.includes(el.id)) S.sel = [el.id];
        e.dataTransfer.setData('text/plain', 'layers');
      });

      row.addEventListener('dragover', (e) => {
        if (draggedPageIdx !== -1) return;
        e.preventDefault();
        const rect = row.getBoundingClientRect();
        const isTopHalf = e.clientY < rect.top + rect.height / 2;
        row.classList.toggle('drag-over-top', isTopHalf);
        row.classList.toggle('drag-over-bottom', !isTopHalf);
      });

      row.addEventListener('dragleave', () => {
        row.classList.remove('drag-over-top', 'drag-over-bottom');
      });

      row.addEventListener('drop', (e) => {
        if (draggedPageIdx !== -1) return;
        e.preventDefault();
        const dropAbove = row.classList.contains('drag-over-top');
        row.classList.remove('drag-over-top', 'drag-over-bottom');
        if (S.sel.includes(el.id)) return;

        storage.snapshot();
        const curEls = pg().elements;
        const moving = curEls.filter((x) => S.sel.includes(x.id));
        const rest = curEls.filter((x) => !S.sel.includes(x.id));
        const targetIdx = rest.findIndex((x) => x.id === el.id);
        if (targetIdx === -1) return;

        rest.splice(dropAbove ? targetIdx + 1 : targetIdx, 0, ...moving);
        pg().elements = rest;
        renderAll();
      });

      list.appendChild(row);
    }

    if (shown === 0) {
      list.innerHTML = '<div class="lbl" style="text-align:center;padding:12px">Nenhuma camada encontrada</div>';
    }
  }

  // =========================================================================
  // 5. INSPETOR, BARRA CONTEXTUAL, MUTAÇÕES E EDITOR INLINE
  // =========================================================================
  function commitActiveControl() {
    const ae = document.activeElement;
    if (ae && ae !== document.body && ae.id !== 'inlineEditor' && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName)) {
      ae.blur();
    }
  }

  const commonVal = (arr, fn) => {
    const v = fn(arr[0]);
    return arr.every((x) => fn(x) === v) ? { varied: false, val: v } : { varied: true, val: '' };
  };

  const setInp = (id, cv, rnd = false, force = false) => {
    const el = $(id);
    if (!el || (!force && document.activeElement === el)) return;
    el.placeholder = cv.varied ? 'Variado' : '';
    el.value = cv.varied ? '' : (rnd ? r1(cv.val) : (cv.val ?? ''));
  };

  const setSel = (id, cv, force = false) => {
    const el = $(id);
    if (!el || (!force && document.activeElement === el)) return;
    let opt = el.querySelector('option[value="__varied__"]');
    if (cv.varied) {
      if (!opt) {
        opt = document.createElement('option');
        opt.value = '__varied__';
        opt.textContent = '— Variado —';
        el.prepend(opt);
      }
      el.value = '__varied__';
    } else {
      if (opt) opt.remove();
      el.value = cv.val ?? '';
    }
  };

  const setChk = (id, cv) => {
    const el = $(id);
    if (!el) return;
    el.indeterminate = cv.varied;
    el.checked = !cv.varied && !!cv.val;
  };

  const setCol = (id, cv) => {
    const el = $(id);
    if (el && !cv.varied && cv.val) el.value = normalizeHex(cv.val, '#000000');
  };

  function syncContextualToolbar(els, force = false) {
    const hasSel = els.length > 0;
    const showTextTools = hasSel && els.some(hasTypography);

    const pdfEditOn = Boolean(S.pdfTextEdit?.active && S.pdfTextEdit.pageIdx === S.pageIdx);
    $('tbEmptyHint')?.classList.toggle('hidden', hasSel || pdfEditOn);
    $('tbGroupText')?.classList.toggle('hidden', !showTextTools);
    $('tbGroupStyle')?.classList.toggle('hidden', !hasSel);

    if (!hasSel) return;

    const first = els[0];
    const isF = isFieldEl(first) || first.type === 'button';

    if ($('tbFont')) $('tbFont').value = isF ? (first.fieldFont || 'Jost') : (first.fontFamily || 'Jost');
    if ($('tbSize') && (force || document.activeElement !== $('tbSize'))) {
      if (isFieldEl(first) && first.fieldSizeMode === 'auto') {
        $('tbSize').value = '';
        $('tbSize').placeholder = 'Auto';
      } else {
        $('tbSize').placeholder = '';
        $('tbSize').value = isF ? (first.fieldFontSize || 12) : (first.fontSize || 14);
      }
    }

    $('tbBold')?.classList.toggle('active', els.every((e) => !!e.bold));
    $('tbItalic')?.classList.toggle('active', els.every((e) => !!e.italic));
    $('tbUnder')?.classList.toggle('active', els.every((e) => !!e.underline));
    $('tbStrike')?.classList.toggle('active', els.every((e) => !!e.strike));
    $('tbStrokeOn')?.classList.toggle('active', els.every((e) => !!e.textStrokeOn));

    const curAl = isF ? (first.fieldAlign || 'left') : (first.align || 'left');
    $('tbAlignL')?.classList.toggle('active', curAl === 'left');
    $('tbAlignC')?.classList.toggle('active', curAl === 'center');
    $('tbAlignR')?.classList.toggle('active', curAl === 'right');
    $('tbAlignJ')?.classList.toggle('active', curAl === 'justify');
    if ($('tbAlignJ')) {
      $('tbAlignJ').disabled = !els.every((el) => el.type === 'text' || (el.type === 'shape' && !el.editableField));
    }
    const verticals = new Set(els.map((e) => e.vAlign || 'top'));
    if ($('tbVAlign') && (force || document.activeElement !== $('tbVAlign'))) {
      $('tbVAlign').value = verticals.size === 1 ? verticals.values().next().value : '';
    }

    if ($('tbColor')) $('tbColor').value = normalizeHex(isF ? first.fieldColor : first.color, '#0f172a');
    if ($('tbStrokeCol')) $('tbStrokeCol').value = normalizeHex(first.textStrokeColor, '#000000');
    if ($('tbFill')) $('tbFill').value = normalizeHex(first.fill, '#ffffff');
    if ($('tbBorder')) $('tbBorder').value = normalizeHex(first.stroke, '#1e293b');
  }

  function syncInspector(force = false) {
    const els = selEls();
    $('propsEmpty')?.classList.toggle('hidden', els.length > 0);
    $('propsPanel')?.classList.toggle('hidden', els.length === 0);
    if ($('inspectorTitle')) {
      $('inspectorTitle').textContent = els.length > 0 ? 'Opções de formatação' : 'Opções da página';
    }
    if ($('inspectorSub')) {
      $('inspectorSub').textContent =
        els.length === 0
          ? 'Clique em um objeto na folha para formatá-lo'
          : els.length === 1
            ? elLabel(els[0])
            : `${els.length} objetos selecionados`;
    }

    syncContextualToolbar(els, force);

    if (els.length) {
      $('selBadge').textContent = els.length === 1 ? elLabel(els[0]) : `${els.length} selecionados`;
      const allLocked = els.every((e) => e.locked);
      if ($('pLock')) $('pLock').innerHTML = allLocked ? ICONS.lock : ICONS.unlock;

      $('smartCombineCard')?.classList.toggle(
        'hidden',
        !(els.length === 2 && els.some((e) => e.type === 'shape' && e.shape !== 'line') && els.some((e) => e.type === 'textfield'))
      );

      setInp('pX', commonVal(els, (e) => e.x * CONST.PT_TO_MM), true, force);
      setInp('pY', commonVal(els, (e) => e.y * CONST.PT_TO_MM), true, force);
      setInp('pW', commonVal(els, (e) => e.w * CONST.PT_TO_MM), true, force);
      setInp('pH', commonVal(els, (e) => e.h * CONST.PT_TO_MM), true, force);
      setInp('pRot', commonVal(els, (e) => e.rotation || 0), true, force);
      setInp('pOp', commonVal(els, (e) => Math.round((e.opacity ?? 1) * 100)), false, force);
      setChk('pLockRatio', commonVal(els, (e) => !!e.lockRatio));
      $('pFlipH')?.classList.toggle('active', els.every((e) => !!e.flipX));
      $('pFlipV')?.classList.toggle('active', els.every((e) => !!e.flipY));

      const canMaster = els.every((e) => !isAcroField(e));
      $('wrapRepeatAll')?.classList.toggle('hidden', !canMaster);
      if (canMaster) setChk('pRepeatAll', commonVal(els, (e) => !!e.repeatAllPages));

      const allShape = els.every((e) => e.type === 'shape');
      $('secShape').classList.toggle('hidden', !allShape);
      if (allShape) {
        $('wrapRadius').classList.toggle('hidden', !els.some((e) => e.shape === 'rounded-rect'));
        $('wrapSides').classList.toggle('hidden', !els.some((e) => e.shape === 'polygon'));
        setInp('pRadius', commonVal(els, (e) => e.borderRadius ?? 10), false, force);
        setInp('pSides', commonVal(els, (e) => e.sides ?? 6), false, force);
        setChk('pEditableField', commonVal(els, (e) => !!e.editableField));
        $('wrapSafePad').classList.toggle('hidden', !els.some((e) => e.editableField));
        setInp('pPadH', commonVal(els, (e) => e.padH ?? 0), false, force);
        setInp('pPadV', commonVal(els, (e) => e.padV ?? 0), false, force);
      }

      const allImage = els.every((e) => e.type === 'image');
      $('secImage')?.classList.toggle('hidden', !allImage);
      if (allImage) {
        const maskCv = commonVal(els, (e) => e.imgMask || 'none');
        setSel('pImgMask', maskCv, force);
        const showRadius = maskCv.varied || maskCv.val === 'none' || maskCv.val === 'rounded';
        $('wrapImgRadius')?.classList.toggle('hidden', !showRadius);
        setInp('pImgRadius', commonVal(els, (e) => e.imgRadius ?? 0), false, force);

        const isCropOn = els.length === 1 && S.cropId === els[0].id;
        $('pImgCropToggle')?.classList.toggle('active', isCropOn);
        if ($('pImgCropToggle')) $('pImgCropToggle').textContent = isCropOn ? 'Concluir' : 'Recortar';

        setInp('pCropT', commonVal(els, (e) => e.cropT ?? 0), true, force);
        setInp('pCropB', commonVal(els, (e) => e.cropB ?? 0), true, force);
        setInp('pCropL', commonVal(els, (e) => e.cropL ?? 0), true, force);
        setInp('pCropR', commonVal(els, (e) => e.cropR ?? 0), true, force);

        const brCv = commonVal(els, (e) => e.brightness ?? 100);
        const ctCv = commonVal(els, (e) => e.contrast ?? 100);
        const stCv = commonVal(els, (e) => e.saturate ?? 100);
        if ($('pImgBright') && !brCv.varied) $('pImgBright').value = brCv.val;
        if ($('valImgBright')) $('valImgBright').textContent = brCv.varied ? '—' : `${brCv.val}%`;
        if ($('pImgContrast') && !ctCv.varied) $('pImgContrast').value = ctCv.val;
        if ($('valImgContrast')) $('valImgContrast').textContent = ctCv.varied ? '—' : `${ctCv.val}%`;
        if ($('pImgSat') && !stCv.varied) $('pImgSat').value = stCv.val;
        if ($('valImgSat')) $('valImgSat').textContent = stCv.varied ? '—' : `${stCv.val}%`;
        $('pImgGrayBtn')?.classList.toggle('active', els.every((e) => (e.saturate ?? 100) === 0));
      }

      const allTable = els.every((e) => e.type === 'table');
      $('secTable')?.classList.toggle('hidden', !allTable);
      if (allTable) {
        const singleTbl = els.length === 1 ? els[0] : null;
        $('wrapTblCell')?.classList.toggle('hidden', !singleTbl);

        if (singleTbl && App.table) {
          if (!S.tableSel || S.tableSel.elId !== singleTbl.id) {
            S.tableSel = { elId: singleTbl.id, r1: 0, c1: 0, r2: 0, c2: 0 };
          }
          const rng = App.table.getSelectionRange(singleTbl, S.tableSel);
          const roots = App.table.getSelectedRootCells(singleTbl, S.tableSel);
          const cellsArr = roots.map((x) => x.cell);

          if ($('lblTblCellSel')) {
            const spanR = rng.rMax - rng.rMin + 1;
            const spanC = rng.cMax - rng.cMin + 1;
            $('lblTblCellSel').textContent =
              roots.length === 1
                ? `Célula L${roots[0].r + 1} C${roots[0].c + 1}${cellsArr[0].rowSpan > 1 || cellsArr[0].colSpan > 1 ? ` (${cellsArr[0].rowSpan}×${cellsArr[0].colSpan})` : ''}`
                : `${roots.length} células (${spanR}×${spanC})`;
          }

          if ($('pTblMerge')) $('pTblMerge').disabled = rng.rMin === rng.rMax && rng.cMin === rng.cMax;
          if ($('pTblUnmerge')) $('pTblUnmerge').disabled = !cellsArr.some((c) => (c.rowSpan || 1) > 1 || (c.colSpan || 1) > 1);
          if ($('pTblDelRow')) $('pTblDelRow').disabled = singleTbl.rows <= 1;
          if ($('pTblDelCol')) $('pTblDelCol').disabled = singleTbl.cols <= 1;

          if (cellsArr.length) {
            setCol('pCellBg', commonVal(cellsArr, (c) => c.bg || singleTbl.fill || '#ffffff'));
            setCol('pCellColor', commonVal(cellsArr, (c) => c.color || singleTbl.color || '#0f172a'));
            $('pCellBold')?.classList.toggle('active', cellsArr.every((c) => c.bold === true));
            $('pCellItalic')?.classList.toggle('active', cellsArr.every((c) => c.italic === true));
            setSel('pCellAlign', commonVal(cellsArr, (c) => c.align || ''), force);
            setSel('pCellVAlign', commonVal(cellsArr, (c) => c.vAlign || ''), force);

            const edCv = commonVal(cellsArr, (c) => !!c.editable);
            setChk('pCellEditable', edCv);
            const anyEd = cellsArr.some((c) => c.editable);
            $('wrapCellPdfOpts')?.classList.toggle('hidden', !anyEd);
            if (anyEd) {
              const edCells = cellsArr.filter((c) => c.editable);
              setInp('pCellFieldName', commonVal(edCells, (c) => c.fieldName || ''), false, force);
              const dupCell = $('dupCellFieldHint');
              if (dupCell) {
                const hasDup = roots.length === 1 && model.hasTableCellNameConflict(singleTbl, roots[0].r, roots[0].c);
                dupCell.classList.toggle('hidden', !hasDup);
              }
              const smCv = commonVal(edCells, (c) => c.fieldSizeMode || 'autoMax');
              setSel('pCellSizeMode', smCv, force);
              $('wrapCellFontSize')?.classList.toggle('hidden', !smCv.varied && smCv.val === 'auto');
              setInp('pCellFontSize', commonVal(edCells, (c) => c.fieldFontSize || singleTbl.fontSize || 10), false, force);
              setChk('pCellMultiline', commonVal(edCells, (c) => !!c.multiline));
            }
          }
        }

        setChk('pTblHeader', commonVal(els, (e) => !!e.headerRow));
        $('wrapTblHeaderCols')?.classList.toggle('hidden', !els.some((e) => e.headerRow));
        setCol('pTblHeaderBg', commonVal(els, (e) => e.headerBg || '#1e293b'));
        setCol('pTblHeaderColor', commonVal(els, (e) => e.headerColor || '#ffffff'));

        setChk('pTblZebra', commonVal(els, (e) => !!e.zebraOn));
        $('wrapTblZebraCol')?.classList.toggle('hidden', !els.some((e) => e.zebraOn));
        setCol('pTblZebraColor', commonVal(els, (e) => e.zebraColor || '#f8fafc'));

        setSel('pTblBorders', commonVal(els, (e) => e.gridBorderMode || 'all'), force);
        setInp('pTblPadX', commonVal(els, (e) => e.cellPadX ?? 5), false, force);
        setInp('pTblPadY', commonVal(els, (e) => e.cellPadY ?? 3), false, force);
        setSel('pTblFont', commonVal(els, (e) => e.fontFamily || 'Jost'), force);
        setInp('pTblFontSize', commonVal(els, (e) => e.fontSize || 10), false, force);
        setCol('pTblColor', commonVal(els, (e) => e.color || '#0f172a'));
        setSel('pTblAlign', commonVal(els, (e) => e.align || 'left'), force);
        setSel('pTblVAlign', commonVal(els, (e) => e.vAlign || 'middle'), force);
      }

      const allConn = els.every((e) => e.type === 'connector');
      $('secConnector')?.classList.toggle('hidden', !allConn);
      if (allConn) {
        setSel('pConnStyle', commonVal(els, (e) => e.connStyle || 'straight'), force);
        setSel('pConnStartHead', commonVal(els, (e) => e.startHead || 'none'), force);
        setSel('pConnEndHead', commonVal(els, (e) => e.endHead || 'arrow'), force);
        setInp('pConnHeadSize', commonVal(els, (e) => e.headSize ?? 8), false, force);

        const anyAnchored = els.some((e) => e.startAnchor || e.endAnchor);
        if ($('pConnDetach')) $('pConnDetach').disabled = !anyAnchored;

        if ($('pConnAnchorInfo')) {
          if (els.length === 1) {
            const cEl = els[0];
            const fmtAnc = (anc) => {
              if (!anc) return 'Livre';
              const target = pg().elements.find((o) => o.id === anc.elId);
              const sideLbl = { n: 'Topo', e: 'Direita', s: 'Base', w: 'Esquerda' }[anc.side] || anc.side;
              return target ? `${elLabel(target)} (${sideLbl})` : 'Livre';
            };
            $('pConnAnchorInfo').textContent = `Início: ${fmtAnc(cEl.startAnchor)} • Fim: ${fmtAnc(cEl.endAnchor)}`;
          } else {
            $('pConnAnchorInfo').textContent = anyAnchored ? 'Alguns conectores estão ancorados.' : 'Todos livres.';
          }
        }
      }

      const allField = els.every((e) => isAcroField(e) && e.type !== 'button');
      $('secField').classList.toggle('hidden', !allField);
      if (allField) {
        const allRadio = els.every((e) => e.type === 'radio');
        const allCheckOrRadio = els.every((e) => e.type === 'checkbox' || e.type === 'radio');

        if ($('lblFieldName')) $('lblFieldName').textContent = allRadio ? 'Nome do Grupo (ID)' : 'Nome do Campo (ID)';
        setInp('pFieldName', commonVal(els, (e) => e.fieldName || ''), false, force);

        const dupHint = $('dupFieldNameHint');
        if (dupHint) {
          const hasDup = els.length === 1 && model.hasFieldNameConflict(els[0]);
          dupHint.classList.toggle('hidden', !hasDup);
        }

        $('wrapRadio')?.classList.toggle('hidden', !allRadio);
        if (allRadio) {
          setInp('pRadioValue', commonVal(els, (e) => e.radioValue || ''), false, force);
          setChk('pRadioChecked', commonVal(els, (e) => !!e.checked));
          const dupRadioHint = $('dupRadioValHint');
          if (dupRadioHint) dupRadioHint.classList.toggle('hidden', !(els.length === 1 && model.hasRadioValueConflict(els[0])));
        }

        $('wrapPlaceholder')?.classList.toggle('hidden', allCheckOrRadio);
        if (!allCheckOrRadio) setInp('pPlaceholder', commonVal(els, (e) => e.placeholder || ''), false, force);

        const hasTxtF = els.some(isFieldEl);
        const hasNonDropdownTxtF = els.some((e) => isFieldEl(e) && e.type !== 'dropdown');
        $('wrapFieldText').classList.toggle('hidden', !hasTxtF);
        $('wrapCheckbox').classList.toggle('hidden', !els.every((e) => e.type === 'checkbox'));
        $('wrapDropdown').classList.toggle('hidden', !els.every((e) => e.type === 'dropdown'));

        if (hasTxtF) {
          setSel('pFieldFont', commonVal(els, (e) => e.fieldFont || 'Jost'), force);
          const mCv = commonVal(els, (e) => e.fieldSizeMode || 'auto');
          setSel('pFieldSizeMode', mCv, force);
          $('wrapFieldFontSize').classList.toggle('hidden', !mCv.varied && mCv.val === 'auto');
          $('lblFieldFontSize').textContent = mCv.val === 'autoMax' ? 'Tam. Máx (pt)' : 'Tamanho (pt)';
          setInp('pFieldFontSize', commonVal(els, (e) => e.fieldFontSize || 12), false, force);
          setSel('pFieldAlign', commonVal(els, (e) => e.fieldAlign || 'left'), force);
          $('pFieldBold')?.classList.toggle('active', els.every((e) => !!e.bold));
          $('pFieldItalic')?.classList.toggle('active', els.every((e) => !!e.italic));
          setCol('pFieldColor', commonVal(els, (e) => e.fieldColor || '#0f172a'));

          $('wrapMultiline')?.classList.toggle('hidden', !hasNonDropdownTxtF);
          $('wrapTextAdvanced')?.classList.toggle('hidden', !hasNonDropdownTxtF);
          $('wrapFormula')?.classList.toggle('hidden', !hasNonDropdownTxtF);
          if (hasNonDropdownTxtF) {
            const textFieldsOnly = els.filter((e) => isFieldEl(e) && e.type !== 'dropdown');
            setChk('pMultiline', commonVal(textFieldsOnly, (e) => !!e.multiline));
            setInp('pMaxLen', commonVal(textFieldsOnly, (e) => (e.maxLength > 0 ? e.maxLength : '')), false, force);
            setChk('pComb', commonVal(textFieldsOnly, (e) => !!e.comb));
            setInp('pFormula', commonVal(textFieldsOnly, (e) => e.formula || ''), false, force);
            setSel('pNumDecimals', commonVal(textFieldsOnly, (e) => String(e.numDecimals ?? -1)), force);

            const errHint = $('formulaErrorHint');
            if (errHint) {
              const singleF = textFieldsOnly.length === 1 ? textFieldsOnly[0].formula : '';
              const check = singleF ? model.compileFormulaToAcroJS(singleF) : { ok: true };
              errHint.textContent = check.ok ? '' : check.error;
              errHint.classList.toggle('hidden', check.ok);
            }
          }

          const warnMulti = els.some((e) => e.type !== 'dropdown' && (e.fieldSizeMode || 'auto') === 'auto' && e.multiline);
          $('multilineHint')?.classList.toggle('hidden', !warnMulti);

          const showAutoMaxHint = els.some((e) => (e.fieldSizeMode || 'auto') === 'autoMax');
          $('autoMaxHint')?.classList.toggle('hidden', !showAutoMaxHint);
        }

        if (els.every((e) => e.type === 'checkbox')) setChk('pChecked', commonVal(els, (e) => !!e.checked));
        if (els.every((e) => e.type === 'dropdown')) setInp('pOptions', commonVal(els, (e) => (e.options || []).join('\n')), false, force);

        setInp('pTabOrder', commonVal(els, (e) => (e.tabOrder > 0 ? e.tabOrder : '')), false, force);
        setChk('pReadOnly', commonVal(els, (e) => !!e.readOnly));
      }

      const allButton = els.every((e) => e.type === 'button');
      $('secButton')?.classList.toggle('hidden', !allButton);
      if (allButton) {
        setInp('pBtnLabel', commonVal(els, (e) => e.buttonLabel || ''), false, force);
        const actCv = commonVal(els, (e) => e.buttonAction || 'reset');
        setSel('pBtnAction', actCv, force);
        $('wrapBtnUrl')?.classList.toggle('hidden', actCv.varied || actCv.val !== 'url');
        $('wrapBtnPage')?.classList.toggle('hidden', actCv.varied || actCv.val !== 'page');
        setInp('pBtnUrl', commonVal(els, (e) => e.linkUrl || ''), false, force);
        setInp('pBtnPage', commonVal(els, (e) => e.linkPage || 1), false, force);
        setSel('pBtnFont', commonVal(els, (e) => e.fieldFont || 'Jost'), force);
        setInp('pBtnFontSize', commonVal(els, (e) => e.fieldFontSize || 12), false, force);
        $('pBtnBold')?.classList.toggle('active', els.every((e) => !!e.bold));
        $('pBtnItalic')?.classList.toggle('active', els.every((e) => !!e.italic));
        setCol('pBtnColor', commonVal(els, (e) => e.fieldColor || '#ffffff'));
      }

      const canLink = els.every((e) => ['text', 'image', 'table'].includes(e.type) || (e.type === 'shape' && !e.editableField));
      $('secLink')?.classList.toggle('hidden', !canLink);
      if (canLink) {
        const ltCv = commonVal(els, (e) => e.linkType || 'none');
        setSel('pLinkType', ltCv, force);
        $('wrapLinkUrl')?.classList.toggle('hidden', ltCv.varied || ltCv.val !== 'url');
        $('wrapLinkPage')?.classList.toggle('hidden', ltCv.varied || ltCv.val !== 'page');
        setInp('pLinkUrl', commonVal(els, (e) => e.linkUrl || ''), false, force);
        setInp('pLinkPage', commonVal(els, (e) => e.linkPage || 1), false, force);
      }

      const allTextCap = els.every((e) => e.type === 'text' || (e.type === 'shape' && !e.editableField && e.shape !== 'line'));
      $('secText').classList.toggle('hidden', !allTextCap);
      if (allTextCap) {
        setInp('pText', commonVal(els, (e) => e.text || ''), false, force);
        const hasRich = els.some((e) => Array.isArray(e.runs) && e.runs.length > 0);
        $('richTextBar')?.classList.toggle('has-rich', hasRich);
        $('btnClearRichText')?.classList.toggle('hidden', !hasRich);
        const hasCover = els.some((e) => !!e.isPdfCover);
        $('wrapPdfCover')?.classList.toggle('hidden', !hasCover);
        if ($('richTextStatus')) {
          $('richTextStatus').textContent = hasRich
            ? 'Formatação mista ativa neste texto. Selecione trechos para ajustar.'
            : 'Selecione qualquer palavra no editor da folha (ou acima) para estilizar ao vivo (Ctrl+B/I/U).';
        }
        setSel('pFont', commonVal(els, (e) => e.fontFamily || 'Jost'), force);
        setInp('pFontSize', commonVal(els, (e) => e.fontSize || 14), false, force);
        ['Bold', 'Italic', 'Under', 'Strike'].forEach((k) =>
          $(`p${k}`)?.classList.toggle('active', els.every((e) => !!e[k === 'Under' ? 'underline' : k.toLowerCase()]))
        );
        setCol('pColor', commonVal(els, (e) => e.color || '#0f172a'));
        setSel('pCase', commonVal(els, (e) => e.textCase || 'none'), force);
        setSel('pListType', commonVal(els, (e) => e.listType || 'none'), force);
        setSel('pVAlign', commonVal(els, (e) => e.vAlign || 'top'), force);
        setInp('pLineHeight', commonVal(els, (e) => e.lineHeight || 1.25), false, force);
        setInp('pParagraphSpacingBefore', commonVal(els, (e) => e.paragraphSpacingBefore || 0), false, force);
        setInp('pLetterSpacing', commonVal(els, (e) => e.letterSpacing || 0), false, force);
        setCol('pHighlight', commonVal(els, (e) => (e.highlight && e.highlight !== 'transparent' ? e.highlight : '#fef08a')));
        setChk('pTextStrokeOn', commonVal(els, (e) => !!e.textStrokeOn));
        setCol('pTextStrokeColor', commonVal(els, (e) => e.textStrokeColor || '#000000'));
        setInp('pTextStrokeWidth', commonVal(els, (e) => e.textStrokeWidth ?? 0.75), false, force);
      }

      setCol('pFill', commonVal(els, (e) => e.fill || '#ffffff'));
      setCol('pStroke', commonVal(els, (e) => e.stroke || '#1e293b'));
      setInp('pStrokeW', commonVal(els, (e) => e.strokeWidth ?? 1), false, force);
      setSel('pBorderStyle', commonVal(els, (e) => e.borderStyle || 'solid'), force);

      const fmCv = commonVal(els, (e) => e.fillMode || 'solid');
      setSel('pFillMode', fmCv, force);
      const isGrad = !fmCv.varied && fmCv.val === 'gradient';
      $('wrapGradient')?.classList.toggle('hidden', !isGrad);
      if ($('lblFillColor')) $('lblFillColor').textContent = isGrad ? '1ª Cor' : 'Preenchimento';
      if (isGrad) {
        setCol('pGradColor2', commonVal(els, (e) => e.gradColor2 || '#6366f1'));
        const gtCv = commonVal(els, (e) => e.gradType || 'linear');
        setSel('pGradType', gtCv, force);
        $('wrapGradAngle')?.classList.toggle('hidden', !gtCv.varied && gtCv.val === 'radial');
        setInp('pGradAngle', commonVal(els, (e) => e.gradAngle ?? 135), false, force);
      }

      setChk('pShadowOn', commonVal(els, (e) => !!e.shadowOn));
      setChk('pShadowAboveHighlight', commonVal(els, (e) => !!e.shadowAboveHighlight));
      $('wrapShadowOpts')?.classList.toggle('hidden', !els.some((e) => e.shadowOn));
      if (els.some((e) => e.shadowOn)) {
        setCol('pShadowColor', commonVal(els, (e) => e.shadowColor || '#0f172a'));
        setInp('pShadowBlur', commonVal(els, (e) => e.shadowBlur ?? 8), false, force);
        setInp('pShadowX', commonVal(els, (e) => e.shadowX ?? 2), false, force);
        setInp('pShadowY', commonVal(els, (e) => e.shadowY ?? 4), false, force);
      }

      setSel('pThemeFill', commonVal(els, (e) => e.themeFill || 'none'), force);
      setSel('pThemeText', commonVal(els, (e) => e.themeText || 'none'), force);
      setSel('pThemeFont', commonVal(els, (e) => e.themeFont || 'none'), force);
    }

    const p = pg();
    if ($('pgPreset')) $('pgPreset').value = p.preset || 'A4';
    $('pgCustomWrap')?.classList.toggle('hidden', p.preset !== 'CUSTOM');
    setInp('pgWmm', { varied: false, val: p.w * CONST.PT_TO_MM }, true, force);
    setInp('pgHmm', { varied: false, val: p.h * CONST.PT_TO_MM }, true, force);
    $('pgPortrait')?.classList.toggle('active', p.orientation === 'portrait');
    $('pgLandscape')?.classList.toggle('active', p.orientation === 'landscape');
    if ($('pgBg')) $('pgBg').value = normalizeHex(p.bg, '#ffffff');
    if ($('pgBgOp')) $('pgBgOp').value = Math.round((p.bgOp ?? 1) * 100);
    if ($('pgShowGuides')) $('pgShowGuides').checked = S.prefs.showManualGuides !== false;

    const hasPdfBase = Boolean(p.bgPdfId);
    $('pgPdfBaseCard')?.classList.toggle('hidden', !hasPdfBase);
    if (hasPdfBase && $('pgPdfBaseInfo')) {
      $('pgPdfBaseInfo').textContent = `Página ${(p.bgPdfPageIdx || 0) + 1} do PDF importado (exportada como vetor nítido).`;
    }

    setInp('pgBookmark', { varied: false, val: p.bookmarkTitle || '' }, false, force);
    const meta = S.doc.meta || {};
    setInp('docAuthor', { varied: false, val: meta.author || '' }, false, force);
    setInp('docSubject', { varied: false, val: meta.subject || '' }, false, force);
    setInp('docKeywords', { varied: false, val: meta.keywords || '' }, false, force);
    if ($('docPageLayout')) $('docPageLayout').value = meta.pageLayout || 'SinglePage';
    if ($('docPageMode')) $('docPageMode').value = meta.pageMode || 'UseNone';

    const th = S.doc.theme || {};
    if ($('themePrimary')) $('themePrimary').value = normalizeHex(th.primary, '#2563eb');
    if ($('themeAccent')) $('themeAccent').value = normalizeHex(th.accent, '#10b981');
    if ($('themeTitleFont') && th.titleFont) $('themeTitleFont').value = th.titleFont;
    if ($('themeBodyFont') && th.bodyFont) $('themeBodyFont').value = th.bodyFont;
    syncActiveModeBanner();
  }

  /**
   * Exibe um banner persistente no topo do palco para modos especiais
   * (Recorte de Imagem, Pincel de Formatação, Ordem Tab e Lens OCR).
   */
  function syncActiveModeBanner() {
    const banner = $('activeModeBanner');
    if (!banner) return;

    const titleEl = $('activeModeTitle');
    const descEl = $('activeModeDesc');
    const secBtn = $('btnActiveModeSecondary');

    let mode = null;
    if (S.cropId) {
      mode = {
        cls: 'is-crop',
        title: 'Modo Recorte',
        desc: 'Arraste as alças laranja para recortar a imagem',
        secLabel: 'Resetar',
      };
    } else if (S.formatPainter) {
      mode = {
        cls: 'is-paint',
        title: S.formatPainter.locked ? 'Pincel Contínuo' : 'Pincel de Formatação',
        desc: S.formatPainter.locked
          ? 'Clique em quantos objetos quiser para aplicar o estilo'
          : 'Clique no objeto de destino para aplicar o estilo copiado',
        secLabel: '',
      };
    } else if (S.showTabOrder) {
      mode = {
        cls: 'is-tab',
        title: 'Ordem da Tecla Tab',
        desc: `Clique nos campos em sequência (próximo: #${S.tabOrderNext || 1})`,
        secLabel: 'Auto Tab',
      };
    } else if (S.tool === 'ocrarea') {
      mode = {
        cls: 'is-ocr',
        title: 'Lens OCR',
        desc: 'Arraste um retângulo sobre o texto que deseja ler na folha',
        secLabel: '',
      };
    }

    banner.classList.remove('is-crop', 'is-paint', 'is-tab', 'is-ocr');
    if (!mode) {
      banner.classList.add('hidden');
      return;
    }

    banner.classList.add(mode.cls);
    banner.classList.remove('hidden');
    if (titleEl) titleEl.textContent = mode.title;
    if (descEl) descEl.textContent = mode.desc;
    if (secBtn) {
      secBtn.classList.toggle('hidden', !mode.secLabel);
      if (mode.secLabel) secBtn.textContent = mode.secLabel;
    }
  }

  function hideFloatingTextBar() {
    $('floatingTextBar')?.classList.add('hidden');
  }

  function updateFloatingTextBar(el, start, end) {
    const bar = $('floatingTextBar');
    const ed = $('inlineEditor');
    if (!bar || !ed || !el || S.editId !== el.id || end <= start || !App.richText) {
      hideFloatingTextBar();
      return;
    }

    const sel = window.getSelection?.();
    if (!sel || !sel.rangeCount || sel.isCollapsed) {
      hideFloatingTextBar();
      return;
    }

    const range = sel.getRangeAt(0);
    if (!ed.contains(range.startContainer) || !ed.contains(range.endContainer)) {
      hideFloatingTextBar();
      return;
    }

    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      hideFloatingTextBar();
      return;
    }

    const st = App.richText.getRangeStyle(el, start, end);
    $('ftBold')?.classList.toggle('active', st.bold);
    $('ftItalic')?.classList.toggle('active', st.italic);
    $('ftUnder')?.classList.toggle('active', st.underline);
    $('ftStrike')?.classList.toggle('active', st.strike);
    if ($('ftColor')) $('ftColor').value = st.color;
    if ($('ftHighlight')) $('ftHighlight').value = st.highlight !== 'transparent' ? st.highlight : '#fef08a';

    bar.classList.remove('hidden');
    const barW = bar.offsetWidth || 248;
    const barH = bar.offsetHeight || 36;
    const left = clamp(rect.left + rect.width / 2 - barW / 2, 10, window.innerWidth - barW - 10);
    const top = rect.top - barH - 10 >= 56 ? rect.top - barH - 10 : Math.min(window.innerHeight - barH - 10, rect.bottom + 10);
    bar.style.left = `${Math.round(left)}px`;
    bar.style.top = `${Math.round(top)}px`;
  }

  function syncToolbarPrefs() {
    $('tbGrid')?.classList.toggle('active', S.prefs.showGrid);
    $('tbSnap')?.classList.toggle('active', S.prefs.snapGrid);
    $('tbTabOrder')?.classList.toggle('active', !!S.showTabOrder);
    const pdfEditOn = Boolean(S.pdfTextEdit?.active && S.pdfTextEdit.pageIdx === S.pageIdx);
    $('tbPdfEditBanner')?.classList.toggle('hidden', !pdfEditOn);
    if (pdfEditOn && $('pdfEditCount')) {
      const n = S.pdfTextEdit.blocks.length;
      const prefix = S.pdfTextEdit.source === 'ocr' ? 'OCR' : 'PDF';
      $('pdfEditCount').textContent = `${prefix}: ${n} ${n === 1 ? 'bloco' : 'blocos'}`;
      $('pdfEditCount').style.color = S.pdfTextEdit.source === 'ocr' ? 'var(--ok)' : 'var(--ac)';
      $('pdfEditCount').style.borderColor = S.pdfTextEdit.source === 'ocr' ? 'var(--ok)' : 'var(--ac)';
    }
    $('viewport')?.classList.toggle('ocr-mode', S.tool === 'ocrarea');
    $('btnAutoTabOrder')?.classList.toggle('hidden', !S.showTabOrder);

    const fpBtn = $('btnFormatPainter');
    if (fpBtn) {
      fpBtn.classList.toggle('active', Boolean(S.formatPainter && !S.formatPainter.locked));
      fpBtn.classList.toggle('paint-locked', Boolean(S.formatPainter && S.formatPainter.locked));
    }
    $('viewport')?.classList.toggle('paint-mode', Boolean(S.formatPainter));

    if ($('tbGridStep') && Array.from($('tbGridStep').options).some((o) => o.value === String(S.prefs.gridStepMm))) {
      $('tbGridStep').value = String(S.prefs.gridStepMm);
    }
    document.documentElement.dataset.theme = S.prefs.darkMode ? 'dark' : 'light';
    if ($('btnTheme')) $('btnTheme').innerHTML = S.prefs.darkMode ? ICONS.sun : ICONS.moon;
    if ($('docTitle') && document.activeElement !== $('docTitle')) $('docTitle').value = S.doc.title;
    syncActiveModeBanner();
  }

  function refreshFormulaFields() {
    for (const el of pg().elements) {
      if (el.visible !== false && el.formula && el.formula.trim()) {
        updateElDom(el, true);
      }
    }
  }

  function renderAll() {
    syncToolbarPrefs();
    renderStage();
    renderPagesSidebar();
    renderLayers();
    syncInspector(true);
    syncSpeakerNotes();
    storage.syncUndoBtns();
  }

  function mutateSel(fn, record = true, options = {}) {
    const { allowLocked = false, skipHistory = false, fast = false } = options;
    const allSelected = selEls();
    if (!allSelected.length) return;

    const targets = allowLocked ? allSelected : allSelected.filter((el) => !el.locked);
    if (!targets.length) {
      if (record) toast('Elemento bloqueado. Desbloqueie para editar.', true);
      return;
    }

    if (!skipHistory) {
      if (record) storage.snapshot();
      else storage.snapshotDebounced();
    }

    targets.forEach((el) => fn(el, targets));

    if (fast) {
      targets.forEach((el) => updateElDom(el, true));
      if (S.editId && targets.some((el) => el.id === S.editId)) {
        syncInlineEditor();
      }
      renderSelection();
      syncInspector();
      scheduleThumbRender();
    } else {
      renderStage();
      syncInspector();
      if (record) {
        if (targets.some((el) => el.repeatAllPages)) renderPagesSidebar();
        else updateActivePageThumb();
        renderLayers();
      } else {
        scheduleThumbRender();
      }
    }
  }

  // =========================================================================
  // 5.1. EDITOR INLINE RICO (CONTENTEDITABLE COM FORMATAÇÃO MISTA AO VIVO)
  // =========================================================================
  /**
   * Extrai o texto puro exato de #inlineEditor (convertendo <br>/<div>/<p> em \n
   * e ignorando o <br data-sentinel="1"> usado para linhas vazias finais).
   */
  function getInlinePlainText(ed = $('inlineEditor')) {
    if (!ed) return '';
    let out = '';

    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        out += node.nodeValue.replace(/\r/g, '');
        return;
      }
      if (node.nodeName === 'BR') {
        if (!node.dataset?.sentinel) out += '\n';
        return;
      }
      if (node.nodeType === Node.ELEMENT_NODE) {
        const children = node.childNodes;
        for (let i = 0; i < children.length; i++) {
          const child = children[i];
          const isBlock = child.nodeType === Node.ELEMENT_NODE && /^(DIV|P|LI)$/.test(child.nodeName);
          if (isBlock && i > 0 && !out.endsWith('\n')) out += '\n';
          walk(child);
        }
      }
    };

    walk(ed);
    return out;
  }

  function offsetFromDomPoint(root, targetNode, targetOffset) {
    let count = 0;
    let found = false;

    const walkChild = (parent, idx) => {
      const child = parent.childNodes[idx];
      if (!child) return;
      const isBlock = child.nodeType === Node.ELEMENT_NODE && /^(DIV|P|LI)$/.test(child.nodeName);
      if (isBlock && idx > 0) count += 1;
      walk(child);
    };

    const walk = (node) => {
      if (found) return;
      if (node === targetNode) {
        if (node.nodeType === Node.TEXT_NODE) {
          count += Math.min(targetOffset, node.nodeValue.replace(/\r/g, '').length);
          found = true;
          return;
        }
        const limit = Math.min(targetOffset, node.childNodes.length);
        for (let i = 0; i < limit; i++) {
          walkChild(node, i);
          if (found) return;
        }
        found = true;
        return;
      }

      if (node.nodeType === Node.TEXT_NODE) {
        count += node.nodeValue.replace(/\r/g, '').length;
      } else if (node.nodeName === 'BR') {
        if (!node.dataset?.sentinel) count += 1;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        for (let i = 0; i < node.childNodes.length; i++) {
          walkChild(node, i);
          if (found) return;
        }
      }
    };

    walk(root);
    return count;
  }

  function getInlineSelectionOffsets(ed = $('inlineEditor')) {
    if (!ed || !window.getSelection) return null;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!ed.contains(range.startContainer) || !ed.contains(range.endContainer)) return null;
    const a = offsetFromDomPoint(ed, range.startContainer, range.startOffset);
    const b = offsetFromDomPoint(ed, range.endContainer, range.endOffset);
    return { start: Math.min(a, b), end: Math.max(a, b) };
  }

  function findDomPointAtOffset(root, targetOffset) {
    let remaining = Math.max(0, targetOffset);
    let lastText = null;

    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        lastText = node;
        const len = node.nodeValue.length;
        if (remaining <= len) return { node, offset: remaining };
        remaining -= len;
        return null;
      }
      if (node.nodeName === 'BR') {
        if (node.dataset?.sentinel) return null;
        if (remaining === 0) {
          const parent = node.parentNode;
          const idx = Array.prototype.indexOf.call(parent.childNodes, node);
          return { node: parent, offset: idx };
        }
        remaining -= 1;
        return null;
      }
      if (node.nodeType === Node.ELEMENT_NODE) {
        for (let i = 0; i < node.childNodes.length; i++) {
          const res = walk(node.childNodes[i]);
          if (res) return res;
        }
      }
      return null;
    };

    const found = walk(root);
    if (found) return found;
    if (lastText) return { node: lastText, offset: lastText.nodeValue.length };
    return { node: root, offset: 0 };
  }

  function restoreInlineSelectionOffsets(ed, start, end = start) {
    if (!ed || !window.getSelection) return;
    const sPt = findDomPointAtOffset(ed, start);
    const ePt = findDomPointAtOffset(ed, end);
    const range = document.createRange();
    try {
      range.setStart(sPt.node, sPt.offset);
      range.setEnd(ePt.node, ePt.offset);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch {}
  }

  function selectAllInline(ed = $('inlineEditor')) {
    if (!ed || !window.getSelection) return;
    const txt = getInlinePlainText(ed);
    if (!txt.length) {
      restoreInlineSelectionOffsets(ed, 0, 0);
      return;
    }
    restoreInlineSelectionOffsets(ed, 0, txt.length);
  }

  /**
   * Gera o HTML rico ao vivo (usando o texto/runs crus, sem resolver {{variáveis}})
   * para que a formatação mista seja vista diretamente dentro do #inlineEditor.
   */
  function buildInlineRichHtml(el) {
    const baseBold = !!el.bold;
    const baseItalic = !!el.italic;
    const baseUnder = !!el.underline;
    const baseStrike = !!el.strike;
    const baseCol = normalizeHex(el.color, '#0f172a');
    const baseSz = Number(el.fontSize) || 14;
    const baseHl = sanitizeColor(el.highlight, 'transparent', true);

    const rawRuns =
      Array.isArray(el.runs) && el.runs.length
        ? el.runs
        : String(el.text ?? '')
          ? [{ text: String(el.text ?? '') }]
          : [];

    if (!rawRuns.length) return '';

    const fullTxt = rawRuns.map((r) => r.text).join('');
    if (!fullTxt) return '';

    const paragraphs = [[]];
    rawRuns.forEach((r) => {
      const b = r.bold !== undefined ? r.bold : baseBold;
      const it = r.italic !== undefined ? r.italic : baseItalic;
      const u = r.underline !== undefined ? r.underline : baseUnder;
      const st = r.strike !== undefined ? r.strike : baseStrike;
      const col = r.color !== undefined ? normalizeHex(r.color, baseCol) : baseCol;
      const sz = r.fontSize !== undefined ? Number(r.fontSize) : baseSz;
      const hl = r.highlight !== undefined ? sanitizeColor(r.highlight, 'transparent', true) : baseHl;
      const deco = [u ? 'underline' : '', st ? 'line-through' : ''].filter(Boolean).join(' ') || 'none';
      const shadowColor = normalizeHex(el.shadowColor, '#0f172a');
      const shadowCss = el.shadowOn && el.shadowAboveHighlight
        ? `text-shadow:${Number(el.shadowX) || 0}px ${Number(el.shadowY) || 0}px ${Math.max(0, Number(el.shadowBlur) || 0)}px ${shadowColor};`
        : '';
      const hlCss = hl !== 'transparent'
        ? `background-color:${hl};padding:0.08em 0;${shadowCss}`
        : '';
      const parts = String(r.text || '').split('\n');
      parts.forEach((part, index) => {
        if (index > 0) paragraphs.push([]);
        if (part) {
          paragraphs[paragraphs.length - 1].push(
            `<span style="font-size:${sz}px;font-weight:${b ? '700' : '400'};font-style:${it ? 'italic' : 'normal'};text-decoration:${deco};color:${col};${hlCss}">${esc(part)}</span>`
          );
        }
      });
    });

    const trailingNewline = fullTxt.endsWith('\n');
    const paragraphGap = Math.max(0, Number(el.paragraphSpacingBefore) || 0);
    return paragraphs.map((parts, index) => {
      const emptyContent = trailingNewline && index === paragraphs.length - 1
        ? '<br data-sentinel="1" />'
        : '<br />';
      return `<div style="${index ? `margin-top:${paragraphGap}px;` : ''}">${parts.join('') || emptyContent}</div>`;
    }).join('');
  }

  /**
   * Sincroniza os botões da barra superior e do inspetor com o estilo do trecho selecionado.
   */
  function syncRichSelectionToolbar(el, start, end) {
    if (!el || !App.richText || end <= start) return;
    const st = App.richText.getRangeStyle(el, start, end);
    $('tbBold')?.classList.toggle('active', st.bold);
    $('tbItalic')?.classList.toggle('active', st.italic);
    $('tbUnder')?.classList.toggle('active', st.underline);
    $('tbStrike')?.classList.toggle('active', st.strike);
    $('pBold')?.classList.toggle('active', st.bold);
    $('pItalic')?.classList.toggle('active', st.italic);
    $('pUnder')?.classList.toggle('active', st.underline);
    $('pStrike')?.classList.toggle('active', st.strike);

    if ($('tbColor')) $('tbColor').value = st.color;
    if ($('pColor')) $('pColor').value = st.color;
    if ($('tbSize') && document.activeElement !== $('tbSize')) $('tbSize').value = st.fontSize;
    if ($('pFontSize') && document.activeElement !== $('pFontSize')) $('pFontSize').value = st.fontSize;
    if ($('pHighlight') && st.highlight !== 'transparent') $('pHighlight').value = st.highlight;
    updateFloatingTextBar(el, start, end);
  }

  function openTableCellInline(elId, r, c) {
    const el = pg().elements.find((e) => e.id === elId);
    if (!el || el.type !== 'table' || el.locked) return;
    const root = App.table ? App.table.getRootCoord(el, r, c) : { r, c };
    const cell = el.cells?.[root.r]?.[root.c];
    if (!cell) return;

    S.editId = null;
    S.textSelection = null;
    S.editCell = { elId, r: root.r, c: root.c };
    S.tableSel = { elId, r1: root.r, c1: root.c, r2: root.r, c2: root.c };

    const ed = $('inlineEditor');
    if (!ed) return;
    ed.classList.remove('hidden');

    // Atualiza o nó da tabela (exibe texto da célula anterior e oculta o da nova célula)
    updateElDom(el, true);
    renderSelection();
    syncInlineEditor(true);
    syncInspector(true);

    ed.focus();
    selectAllInline(ed);
  }

  function openInline(id) {
    const el = pg().elements.find((e) => e.id === id);
    if (!el || el.locked) return;
    if (el.type === 'table') {
      const r = S.tableSel?.elId === id ? S.tableSel.r1 : 0;
      const c = S.tableSel?.elId === id ? S.tableSel.c1 : 0;
      openTableCellInline(id, r, c);
      return;
    }
    if (!['text', 'textfield', 'shape'].includes(el.type) || (el.type === 'shape' && el.shape === 'line')) {
      return;
    }
    S.editCell = null;
    S.textSelection = null;
    S.editId = id;

    const ed = $('inlineEditor');
    if (!ed) return;
    ed.classList.remove('hidden');
    renderStage();
    syncInlineEditor(true);
    ed.focus();
    selectAllInline(ed);
  }

  function syncInlineEditor(forceContent = false, explicitSel = null) {
    const ed = $('inlineEditor');
    if (!ed) return;

    // 1) Edição inline de célula de tabela
    if (S.editCell) {
      const el = pg().elements.find((e) => e.id === S.editCell.elId);
      const cell = el?.type === 'table' ? el.cells?.[S.editCell.r]?.[S.editCell.c] : null;
      if (!el || !cell || cell.mergedInto) {
        S.editCell = null;
        ed.classList.add('hidden');
        return;
      }

      const box = geom.getTableCellBox(el, S.editCell.r, S.editCell.c);
      const isHeader = el.headerRow && S.editCell.r === 0;
      const isZebra = el.zebraOn && (el.headerRow ? (S.editCell.r > 0 && S.editCell.r % 2 === 0) : (S.editCell.r % 2 === 1));
      const bgCol = cell.bg
        ? normalizeHex(cell.bg, '#ffffff')
        : isHeader
          ? normalizeHex(el.headerBg, '#1e293b')
          : isZebra
            ? normalizeHex(el.zebraColor, '#f8fafc')
            : (el.fillTransparent ? normalizeHex(pg().bg, '#ffffff') : normalizeHex(el.fill, '#ffffff'));
      const txtCol = cell.color
        ? normalizeHex(cell.color, '#0f172a')
        : (isHeader ? normalizeHex(el.headerColor, '#ffffff') : normalizeHex(el.color, '#0f172a'));
      const isBold = cell.bold !== null && cell.bold !== undefined ? cell.bold : (isHeader ? true : !!el.bold);
      const isItalic = cell.italic !== null && cell.italic !== undefined ? cell.italic : !!el.italic;
      const fz = cell.editable ? (Number(cell.fieldFontSize) || Number(el.fontSize) || 10) : (Number(el.fontSize) || 10);
      const padX = clamp(Number(el.cellPadX ?? 5), 0, 24);
      const padY = clamp(Number(el.cellPadY ?? 3), 0, 24);

      const rot = Number(el.rotation) || 0;
      const rad = (rot * Math.PI) / 180;
      const ox = box.x + box.w / 2 - el.w / 2;
      const oy = box.y + box.h / 2 - el.h / 2;
      const cx = el.x + el.w / 2 + ox * Math.cos(rad) - oy * Math.sin(rad);
      const cy = el.y + el.h / 2 + ox * Math.sin(rad) + oy * Math.cos(rad);

      ed.style.cssText = `left:${cx - box.w / 2}px;top:${cy - box.h / 2}px;width:${box.w}px;height:${box.h}px;transform:rotate(${rot}deg);padding:${padY}px ${padX}px;background:${bgCol};font-family:${fonts.cssFontFamily(el.fontFamily || 'Jost')};font-size:${fz}px;font-weight:${isBold ? '700' : '400'};font-style:${isItalic ? 'italic' : 'normal'};text-align:${cell.align || el.align || 'left'};line-height:1.2;color:${txtCol};`;

      if (forceContent || document.activeElement !== ed) {
        const saved = explicitSel || (document.activeElement === ed ? getInlineSelectionOffsets(ed) : null);
        const rawTxt = String(cell.text || '');
        ed.innerHTML = rawTxt ? `${esc(rawTxt)}${rawTxt.endsWith('\n') ? '<br data-sentinel="1" />' : ''}` : '';
        if (saved && document.activeElement === ed) restoreInlineSelectionOffsets(ed, saved.start, saved.end);
      }
      return;
    }

    // 2) Sem elemento em edição
    if (!S.editId) {
      ed.classList.add('hidden');
      return;
    }
    const el = pg().elements.find((e) => e.id === S.editId);
    if (!el) {
      S.editId = null;
      ed.classList.add('hidden');
      return;
    }

    const isF = isFieldEl(el);
    const sf = el.type === 'shape' && el.editableField ? geom.getSafeRectPt(el) : { ix: 0, iy: 0, iw: el.w, ih: el.h };
    const fz = isF ? geom.getEffectiveFieldFontSize(el, sf.iw, sf.ih, el.placeholder || '00') : (Number(el.fontSize) || 14);
    const sw = !isF && el.textStrokeOn ? (Number(el.textStrokeWidth) || 0.75) * 2 : 0;
    const padTop = isF && !el.multiline ? Math.max(CONST.TEXT_PAD_Y, Math.round((sf.ih - fz * 1.18) / 2)) : CONST.TEXT_PAD_Y;
    const bgCol = el.fillTransparent ? normalizeHex(pg().bg, '#ffffff') : cssFillStyle(el, normalizeHex(pg().bg, '#ffffff'));
    const txtCol = normalizeHex(isF ? el.fieldColor : el.color, '#0f172a');
    const stCol = normalizeHex(el.textStrokeColor, '#000000');

    ed.style.cssText = `left:${el.x + sf.ix}px;top:${el.y + sf.iy}px;width:${sf.iw}px;height:${sf.ih}px;transform:rotate(${el.rotation || 0}deg);padding:${padTop}px ${CONST.TEXT_PAD_X}px ${CONST.TEXT_PAD_Y}px;background:${bgCol};font-family:${fonts.cssFontFamily(isF ? el.fieldFont : el.fontFamily)};font-size:${fz}px;font-weight:${el.bold ? '700' : '400'};font-style:${el.italic ? 'italic' : 'normal'};text-decoration:${[el.underline && 'underline', el.strike && 'line-through'].filter(Boolean).join(' ') || 'none'};text-transform:${isF ? 'none' : (el.textCase || 'none')};text-align:${isF ? (el.fieldAlign || 'left') : (el.align || 'left')};line-height:${isF ? 1.18 : (Number(el.lineHeight) || 1.25)};letter-spacing:${isF ? 0 : (Number(el.letterSpacing) || 0)}px;--paragraph-spacing-before:${Number(el.paragraphSpacingBefore) || 0}px;color:${txtCol};-webkit-text-stroke:${sw > 0 ? `${sw}px ${stCol}` : '0px transparent'};paint-order:stroke fill;`;

    if (forceContent || document.activeElement !== ed) {
      const wasFocused = document.activeElement === ed;
      const saved = explicitSel || (wasFocused ? getInlineSelectionOffsets(ed) : null);
      if (isF) {
        const rawTxt = String(el.placeholder || '');
        ed.innerHTML = rawTxt ? `${esc(rawTxt)}${rawTxt.endsWith('\n') ? '<br data-sentinel="1" />' : ''}` : '';
      } else {
        ed.innerHTML = buildInlineRichHtml(el);
      }
      if (saved && wasFocused) {
        restoreInlineSelectionOffsets(ed, saved.start, saved.end);
      }
    }
  }

  function closeInline(silent = false) {
    hideFloatingTextBar();
    if (!S.editId && !S.editCell) return;
    storage.flushPendingSnap();

    const editedId = S.editId;
    const editedEl = editedId ? pg().elements.find((e) => e.id === editedId) : null;
    const isMaster = Boolean(editedEl?.repeatAllPages);

    S.editId = null;
    S.editCell = null;
    S.textSelection = null;
    const ed = $('inlineEditor');
    if (ed) {
      ed.classList.add('hidden');
      ed.innerHTML = '';
    }
    if (!silent) {
      renderStage();
      if (isMaster) renderPagesSidebar();
      else updateActivePageThumb();
      renderLayers();
    }
  }

  App.render = {
    elLabel,
    measureTextHeightPt,
    renderElInner,
    updateElDom,
    syncTableCellSelection,
    renderHover,
    renderSelection,
    renderStage,
    renderRulers,
    updateRulerCursor,
    updateStatusBar,
    renderManualGuides,
    renderPdfTextOverlay,
    renderAnchors,
    showGuides,
    renderMeasures,
    showHud,
    hideHud,
    hidePopovers,
    scheduleThumbRender,
    updateActivePageThumb,
    renderPagesSidebar,
    renderLayers,
    commitActiveControl,
    syncInspector,
    syncToolbarPrefs,
    refreshFormulaFields,
    renderAll,
    mutateSel,
    openInline,
    openTableCellInline,
    syncInlineEditor,
    closeInline,
    getInlinePlainText,
    getInlineSelectionOffsets,
    restoreInlineSelectionOffsets,
    selectAllInline,
    buildInlineRichHtml,
    syncRichSelectionToolbar,
    syncActiveModeBanner,
    updateFloatingTextBar,
    hideFloatingTextBar,
    renderPageGrid,
    syncSpeakerNotes,
  };
})();
