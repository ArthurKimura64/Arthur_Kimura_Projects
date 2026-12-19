(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { CONST, S, pg, utils, model, fonts, geom } = App;
  const { $, esc, clamp, r1, isFieldEl, isAcroField, normalizeHex, sanitizeColor } = utils;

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

  const GROUP_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#f97316'];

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

  function elHasHighlight(el) {
    if (sanitizeColor(el.highlight, 'transparent', true) !== 'transparent') return true;
    return Array.isArray(el.runs) && el.runs.some((r) => sanitizeColor(r.highlight, 'transparent', true) !== 'transparent');
  }

  /**
   * Renderiza texto com formatação mista (runs) ou simples em HTML seguro (anti-XSS).
   * mode === 'bg': desenha apenas os retângulos do marca-texto (camada de trás).
   * mode === 'fg': desenha apenas as letras, contornos e sombras (camada da frente).
   */
  function renderTextContentHtml(el, pageIdx = S.pageIdx, mode = 'fg') {
    const paragraphGap = Math.max(0, Number(el.paragraphSpacingBefore) || 0);
    const shadowColor = normalizeHex(el.shadowColor, '#0f172a');
    const shadowCss = el.shadowOn && el.shadowAboveHighlight
      ? `text-shadow:${Number(el.shadowX) || 0}px ${Number(el.shadowY) || 0}px ${Math.max(0, Number(el.shadowBlur) || 0)}px ${shadowColor};`
      : '';

    const makeHlCss = (col) =>
      `background-color:${col};box-shadow:0.24em 0 0 ${col},-0.24em 0 0 ${col};padding:0.04em 0;box-decoration-break:clone;-webkit-box-decoration-break:clone;border-radius:2px;`;

    if (Array.isArray(el.runs) && el.runs.length && App.richText) {
      const paragraphs = App.richText.resolveRunsForDisplay(el, pageIdx);
      return paragraphs
        .map((para, index) => {
          const content = para.length
            ? para
                .map((r) => {
                  const hasHl = Boolean(r.highlight && r.highlight !== 'transparent');
                  if (mode === 'bg') {
                    const hl = hasHl ? makeHlCss(r.highlight) : '';
                    return `<span style="font-size:${r.fontSize}px;font-weight:${r.bold ? '700' : '400'};font-style:${r.italic ? 'italic' : 'normal'};color:transparent;-webkit-text-stroke:0 transparent;text-decoration:none;${hl}">${esc(r.text)}</span>`;
                  }
                  const deco = [r.underline ? 'underline' : '', r.strike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none';
                  const sh = hasHl && el.shadowOn && el.shadowAboveHighlight ? shadowCss : '';
                  return `<span style="font-size:${r.fontSize}px;font-weight:${r.bold ? '700' : '400'};font-style:${r.italic ? 'italic' : 'normal'};text-decoration:${deco};color:${r.color};${sh}">${esc(r.text)}</span>`;
                })
                .join('')
            : '<br>';
          return `<div style="${index ? `margin-top:${paragraphGap}px;` : ''}">${content}</div>`;
        })
        .join('');
    }

    const hlCol = sanitizeColor(el.highlight, 'transparent', true);
    const hasHl = hlCol !== 'transparent';
    return geom.formatDisplayText(el, pageIdx).split('\n').map((para, index) => {
      const text = esc(para);
      if (!text) return `<div style="${index ? `margin-top:${paragraphGap}px;` : ''}"><br></div>`;
      if (mode === 'bg') {
        const hl = hasHl ? makeHlCss(hlCol) : '';
        return `<div style="${index ? `margin-top:${paragraphGap}px;` : ''}"><span style="color:transparent;-webkit-text-stroke:0 transparent;text-decoration:none;${hl}">${text}</span></div>`;
      }
      const sh = hasHl && el.shadowOn && el.shadowAboveHighlight ? shadowCss : '';
      const content = sh ? `<span style="${sh}">${text}</span>` : text;
      return `<div style="${index ? `margin-top:${paragraphGap}px;` : ''}">${content}</div>`;
    }).join('');
  }

  function renderTextBlockHtml(el, pageIdx = S.pageIdx) {
    const hasRuns = Array.isArray(el.runs) && el.runs.length > 0 && Boolean(App.richText);
    const baseStyle = `width:100%;white-space:pre-wrap;overflow-wrap:break-word;${textCssStyle(el, hasRuns)}`;
    if (!elHasHighlight(el)) {
      return `<div style="${baseStyle}">${renderTextContentHtml(el, pageIdx, 'fg')}</div>`;
    }
    const bgLayerStyle = 'position:absolute;inset:0;pointer-events:none;user-select:none;color:transparent;-webkit-text-stroke:0 transparent;text-decoration:none;';
    return `<div style="position:relative;${baseStyle}"><div aria-hidden="true" style="${bgLayerStyle}">${renderTextContentHtml(el, pageIdx, 'bg')}</div><div style="position:relative;z-index:1;">${renderTextContentHtml(el, pageIdx, 'fg')}</div></div>`;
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

  function textCssStyle(el, omitDecoration = false) {
    const deco = omitDecoration ? 'none' : ([el.underline ? 'underline' : '', el.strike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none');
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

    const hasLink = Boolean(!isAcroField(el) && el.linkType && el.linkType !== 'none');
    const linkTag = hasLink
      ? `<span class="link-tag" title="${el.linkType === 'page' ? `Link para Página ${el.linkPage || 1}` : esc(el.linkUrl || 'Link')}">↗</span>`
      : '';

    const activeMergeRow = App.csv?.getActiveMergeContext?.().row || null;
    const csvFieldVal = activeMergeRow && el.fieldName ? App.csv.lookupRowValue(activeMergeRow, el.fieldName) : undefined;

    const fieldDisp = (bw, bh) => {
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
        extra = `<div style="position:absolute;left:${sf.ix}px;top:${sf.iy}px;width:${sf.iw}px;height:${sf.ih}px;border:1px dashed rgba(59,130,246,.75);background:rgba(59,130,246,.07);display:flex;align-items:${fd.hasVal && el.multiline ? 'flex-start' : 'center'};padding:${CONST.TEXT_PAD_Y}px ${CONST.TEXT_PAD_X}px;overflow:hidden;font-family:${fonts.cssFontFamily(el.fieldFont)};font-size:${fd.fz}px;line-height:1.18;font-weight:${el.bold ? '700' : '400'};font-style:${el.italic ? 'italic' : 'normal'};color:${fCol};text-align:${el.fieldAlign || 'left'};"><span style="width:100%;opacity:${fd.hasVal ? 1 : 0.55};white-space:${fd.hasVal && !el.multiline ? 'nowrap' : 'pre-wrap'};overflow:hidden;word-break:break-word;">${fd.txt}</span>${combOverlay(sf.iw)}${mkBadge(sf.iw, sf.ih)}</div>`;
      } else if (el.text && el.shape !== 'line' && S.editId !== el.id) {
        extra = `<div style="position:absolute;inset:0;padding:${CONST.TEXT_PAD_Y}px ${CONST.TEXT_PAD_X}px;display:flex;flex-direction:column;justify-content:${jc};overflow:visible;">${renderTextBlockHtml(el, pageIdx)}</div>`;
      }

      return `<svg width="100%" height="100%" viewBox="0 0 ${el.w} ${el.h}" style="display:block;overflow:visible;opacity:${op};pointer-events:none;${flipCss}${shadowCss}">${svgDefs}<path d="${d}" fill="${pathFill}" stroke="${stroke}" stroke-width="${sw}" ${da ? `stroke-dasharray="${da}"` : ''} stroke-linejoin="round" stroke-linecap="round"/></svg>${extra}${linkTag}`;
    }

    if (el.type === 'text') {
      const bdr = sw > 0 ? `${sw}px ${bStyle} ${stroke}` : 'none';
      const bodyHtml = S.editId === el.id ? '' : renderTextBlockHtml(el, pageIdx);
      return `<div style="position:relative;width:100%;height:100%;padding:${CONST.TEXT_PAD_Y}px ${CONST.TEXT_PAD_X}px;background:${bgFill};border:${bdr};opacity:${op};display:flex;flex-direction:column;justify-content:${jc};overflow:visible;${flipCss}${shadowCss}">${bodyHtml}${linkTag}</div>`;
    }

    if (el.type === 'textfield') {
      const borderClass = sw > 0 ? '' : 'field-borderless';
      const bdr = sw > 0 ? `${sw}px ${bStyle} ${stroke}` : 'none';
      const fd = fieldDisp(el.w, el.h);
      const fCol = normalizeHex(el.fieldColor, '#0f172a');
      const padX = fd.hasVal ? CONST.TEXT_PAD_X : Math.max(6, CONST.TEXT_PAD_X);
      return `<div class="${borderClass}" style="width:100%;height:100%;padding:${CONST.TEXT_PAD_Y}px ${padX}px;background:${fill === 'transparent' ? 'rgba(59,130,246,.06)' : fill};border:${bdr};opacity:${op};position:relative;display:flex;align-items:${fd.hasVal && el.multiline ? 'flex-start' : 'center'};overflow:hidden;font-family:${fonts.cssFontFamily(el.fieldFont)};font-size:${fd.fz}px;line-height:1.18;font-weight:${el.bold ? '700' : '400'};font-style:${el.italic ? 'italic' : 'normal'};color:${fCol};text-align:${el.fieldAlign || 'left'};"><span style="width:100%;opacity:${fd.hasVal ? 1 : 0.58};white-space:${!fd.hasVal || !el.multiline ? 'nowrap' : 'pre-wrap'};text-overflow:ellipsis;overflow:hidden;word-break:break-word;">${fd.txt}</span>${combOverlay(el.w)}${mkBadge(el.w, el.h)}</div>`;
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

  App._mod['render/element-renderer'] = {
    ICONS,
    GROUP_COLORS,
    colorForGroup,
    measureTextHeightPt,
    elHasHighlight,
    renderTextContentHtml,
    renderTextBlockHtml,
    cssFillStyle,
    buildSvgGradientDef,
    cssShadowFilter,
    cssFlipTransform,
    elLabel,
    hasTypography,
    textCssStyle,
    dashCss,
    imageRenderKey,
    renderElInner,
    applyElToNode,
    updateElDom,
    syncTableCellSelection,
  };
})();
