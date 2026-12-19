(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { CONST, S, utils } = App;
  const { clamp, r1 } = utils;

  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');

  // =========================================================================
  // 1. CAMINHOS SVG E GEOMETRIA DE FORMAS E MÁSCARAS DE IMAGEM
  // =========================================================================
  function buildShapePath(el, w, h) {
    const sh = el.shape || 'rect';
    if (sh === 'rect') return `M 0 0 L ${w} 0 L ${w} ${h} L 0 ${h} Z`;

    if (sh === 'rounded-rect') {
      const r = Math.min(Number(el.borderRadius || 0), w / 2, h / 2);
      if (r <= 0) return `M 0 0 L ${w} 0 L ${w} ${h} L 0 ${h} Z`;
      return `M ${r} 0 L ${w - r} 0 Q ${w} 0 ${w} ${r} L ${w} ${h - r} Q ${w} ${h} ${w - r} ${h} L ${r} ${h} Q 0 ${h} 0 ${h - r} L 0 ${r} Q 0 0 ${r} 0 Z`;
    }

    if (sh === 'ellipse') {
      return `M ${w / 2} 0 A ${w / 2} ${h / 2} 0 1 0 ${w / 2} ${h} A ${w / 2} ${h / 2} 0 1 0 ${w / 2} 0 Z`;
    }
    if (sh === 'triangle') return `M ${w / 2} 0 L ${w} ${h} L 0 ${h} Z`;
    if (sh === 'diamond') return `M ${w / 2} 0 L ${w} ${h / 2} L ${w / 2} ${h} L 0 ${h / 2} Z`;
    if (sh === 'line') {
      const sx = Number.isFinite(Number(el.lineStartX)) ? Number(el.lineStartX) * w : 0;
      const sy = Number.isFinite(Number(el.lineStartY)) ? Number(el.lineStartY) * h : h / 2;
      const ex = Number.isFinite(Number(el.lineEndX)) ? Number(el.lineEndX) * w : w;
      const ey = Number.isFinite(Number(el.lineEndY)) ? Number(el.lineEndY) * h : h / 2;
      return `M ${sx} ${sy} L ${ex} ${ey}`;
    }
    if (sh === 'arrow') {
      return `M 0 ${h * 0.28} L ${w * 0.62} ${h * 0.28} L ${w * 0.62} 0 L ${w} ${h / 2} L ${w * 0.62} ${h} L ${w * 0.62} ${h * 0.72} L 0 ${h * 0.72} Z`;
    }

    if (sh === 'star') {
      return (
        Array.from({ length: 10 }, (_, i) => {
          const a = ((-90 + i * 36) * Math.PI) / 180;
          const rx = i % 2 ? w * 0.22 : w / 2;
          const ry = i % 2 ? h * 0.22 : h / 2;
          return `${i ? 'L' : 'M'} ${(w / 2 + rx * Math.cos(a)).toFixed(2)} ${(h / 2 + ry * Math.sin(a)).toFixed(2)}`;
        }).join(' ') + ' Z'
      );
    }

    const n = { pentagon: 5, hexagon: 6, octagon: 8, polygon: clamp(Number(el.sides) || 6, 3, 12) }[sh] || 6;
    const start = sh === 'octagon' ? -67.5 : -90;
    return (
      Array.from({ length: n }, (_, i) => {
        const a = ((start + (360 / n) * i) * Math.PI) / 180;
        return `${i ? 'L' : 'M'} ${(w / 2 + (w / 2) * Math.cos(a)).toFixed(2)} ${(h / 2 + (h / 2) * Math.sin(a)).toFixed(2)}`;
      }).join(' ') + ' Z'
    );
  }

  /**
   * Gera o caminho SVG correspondente à máscara escolhida para uma imagem.
   */
  function buildImageMaskPath(el, w, h) {
    const m = el.imgMask || 'none';
    if (m === 'ellipse') return buildShapePath({ shape: 'ellipse' }, w, h);
    if (m === 'diamond') return buildShapePath({ shape: 'diamond' }, w, h);
    if (m === 'hexagon') return buildShapePath({ shape: 'hexagon' }, w, h);
    if (m === 'triangle') return buildShapePath({ shape: 'triangle' }, w, h);
    if (m === 'star') return buildShapePath({ shape: 'star' }, w, h);
    if (m === 'rounded' || (m === 'none' && (Number(el.imgRadius) || 0) > 0)) {
      return buildShapePath({ shape: 'rounded-rect', borderRadius: Number(el.imgRadius) || 12 }, w, h);
    }
    return `M 0 0 L ${w} 0 L ${w} ${h} L 0 ${h} Z`;
  }

  function getSafeRectPt(el) {
    const sw = el.strokeTransparent ? 0 : Number(el.strokeWidth || 0);
    let ix = sw / 2 + 0.75;
    let iy = sw / 2 + 0.5;

    if (el.shape === 'rounded-rect') {
      const r = Math.min(Number(el.borderRadius || 0), el.w / 2, el.h / 2);
      const corner = r * 0.28 + sw / 2;
      ix = Math.max(ix, corner);
      iy = Math.max(iy, corner);
    } else if (['ellipse', 'hexagon', 'octagon', 'pentagon', 'polygon'].includes(el.shape)) {
      ix = Math.max(ix, el.w * 0.16);
      iy = Math.max(iy, el.h * 0.16);
    } else if (el.shape === 'diamond' || el.shape === 'triangle') {
      ix = Math.max(ix, el.w * 0.22);
      iy = Math.max(iy, el.h * 0.24);
    }

    ix += (Number(el.padH) || 0) * CONST.MM_TO_PT;
    iy += (Number(el.padV) || 0) * CONST.MM_TO_PT;

    const iw = Math.max(8, el.w - ix * 2);
    const ih = Math.max(8, el.h - iy * 2);
    return {
      ix: clamp(ix, 0, Math.max(0, el.w - iw)),
      iy: clamp(iy, 0, Math.max(0, el.h - ih)),
      iw,
      ih,
    };
  }

  function getElWorldBounds(el) {
    if (el.type === 'connector') {
      return {
        minX: Math.min(el.x1, el.x2),
        minY: Math.min(el.y1, el.y2),
        maxX: Math.max(el.x1, el.x2),
        maxY: Math.max(el.y1, el.y2),
      };
    }
    const rad = ((el.rotation || 0) * Math.PI) / 180;
    if (!rad) {
      return { minX: el.x, minY: el.y, maxX: el.x + el.w, maxY: el.y + el.h };
    }
    const cx = el.x + el.w / 2;
    const cy = el.y + el.h / 2;
    const hw = el.w / 2;
    const hh = el.h / 2;
    const c = Math.abs(Math.cos(rad));
    const s = Math.abs(Math.sin(rad));
    const rx = hw * c + hh * s;
    const ry = hw * s + hh * c;
    return { minX: cx - rx, minY: cy - ry, maxX: cx + rx, maxY: cy + ry };
  }

  // =========================================================================
  // 2. QUEBRA DE LINHA, AUTOSIZE DE CAMPOS, VARIÁVEIS E SNAP NA GRADE
  // =========================================================================
  function wrapTextLines(text, maxW, measureFn) {
    const lines = [];
    for (const para of String(text ?? '').split('\n')) {
      if (!para) {
        lines.push('');
        continue;
      }
      let cur = '';
      for (const word of para.split(' ')) {
        const test = cur ? `${cur} ${word}` : word;
        if (measureFn(test) <= maxW) {
          cur = test;
        } else {
          if (cur) {
            lines.push(cur);
            cur = '';
          }
          if (measureFn(word) <= maxW) {
            cur = word;
          } else {
            let chunk = '';
            for (const ch of Array.from(word)) {
              if (measureFn(chunk + ch) <= maxW) {
                chunk += ch;
              } else {
                if (chunk) lines.push(chunk);
                chunk = ch;
              }
            }
            cur = chunk;
          }
        }
      }
      if (cur) lines.push(cur);
    }
    return lines;
  }

  function getEffectiveFieldFontSize(el, boxW, boxH, sampleOverride = null) {
    const mode = el.fieldSizeMode || 'auto';
    if (mode === 'fixed') return clamp(Number(el.fieldFontSize) || 12, 4, 200);

    const maxW = Math.max(8, boxW - CONST.TEXT_PAD_X * 2);
    const maxH = Math.max(6, boxH - CONST.TEXT_PAD_Y * 2);
    const isMulti = el.type !== 'dropdown' && !!el.multiline;
    const ceiling = mode === 'autoMax'
      ? clamp(Number(el.fieldFontSize) || 12, 4, 200)
      : clamp(maxH * 0.86, 4, 200);

    const rawTxt = sampleOverride !== null ? sampleOverride : String(el.placeholder || '');
    const txt = rawTxt.trim() || '00';
    if (!measureCtx) return r1(ceiling);

    const fam = App.fonts?.cssFontFamily ? App.fonts.cssFontFamily(el.fieldFont) : 'Helvetica, Arial, sans-serif';
    const wt = el.bold ? '700' : '400';
    const st = el.italic ? 'italic' : 'normal';

    const fits = (sz) => {
      measureCtx.font = `${st} ${wt} ${sz}px ${fam}`;
      if (!isMulti) {
        return measureCtx.measureText(txt.replace(/\n/g, ' ')).width <= maxW && sz * 1.12 <= maxH;
      }
      const lines = wrapTextLines(txt, maxW, (s) => measureCtx.measureText(s).width);
      return lines.length * sz * 1.18 <= maxH + 1;
    };

    if (fits(ceiling)) return r1(ceiling);

    let lo = 4;
    let hi = ceiling;
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    return r1(lo);
  }

  function formatDisplayText(el, pageIdx = S.pageIdx, mergeRowOverride = undefined, rowInfoOverride = null) {
    let t = App.model?.resolveTemplateVars
      ? App.model.resolveTemplateVars(el.text || '', pageIdx, mergeRowOverride, rowInfoOverride)
      : String(el.text || '');

    if (el.textCase === 'uppercase') {
      t = t.toUpperCase();
    } else if (el.textCase === 'lowercase') {
      t = t.toLowerCase();
    } else if (el.textCase === 'capitalize') {
      t = t.toLowerCase().replace(/(^|[\s([{"'—-])(\p{L})/gu, (_, s, c) => s + c.toUpperCase());
    }

    if (el.listType === 'bullet') {
      t = t.split('\n').map((l) => (l.trim() ? `• ${l}` : l)).join('\n');
    } else if (el.listType === 'number') {
      let n = 1;
      t = t.split('\n').map((l) => (l.trim() ? `${n++}. ${l}` : l)).join('\n');
    }
    return t;
  }

  function snapPt(val, bypass = false) {
    if (bypass || !S.prefs.snapGrid) return { v: val, snapped: false };
    const step = (Number(S.prefs.gridStepMm) || 5) * CONST.MM_TO_PT;
    const near = Math.round(val / step) * step;
    const rad = (Number(S.prefs.snapRadiusMm) || 1.0) * CONST.MM_TO_PT;
    if (rad >= 50 || Math.abs(val - near) <= rad) {
      return { v: near, snapped: true, line: near };
    }
    return { v: val, snapped: false };
  }

  function fieldBadgeText(el) {
    const mode = el.fieldSizeMode || 'auto';
    if (mode === 'fixed') return `${el.fieldFontSize || 12}pt`;
    if (mode === 'autoMax') return `Auto ≤${el.fieldFontSize || 12}pt`;
    return el.multiline ? 'Auto ∞↓' : 'Auto ∞';
  }

  // =========================================================================
  // 3. GEOMETRIA DE TABELAS NATIVAS (COLUNAS, LINHAS, CÉLULAS E HIT-TEST)
  // =========================================================================
  function getTableMetrics(el) {
    const cols = Math.max(1, el.cols || 1);
    const rows = Math.max(1, el.rows || 1);
    const colRatios = App.table?.normalizeRatios ? App.table.normalizeRatios(el.colWidths, cols) : Array.from({ length: cols }, () => 1 / cols);
    const rowRatios = App.table?.normalizeRatios ? App.table.normalizeRatios(el.rowHeights, rows) : Array.from({ length: rows }, () => 1 / rows);

    const colStarts = [0];
    let accX = 0;
    for (let c = 0; c < cols; c++) {
      accX += colRatios[c] * el.w;
      colStarts.push(c === cols - 1 ? el.w : accX);
    }

    const rowStarts = [0];
    let accY = 0;
    for (let r = 0; r < rows; r++) {
      accY += rowRatios[r] * el.h;
      rowStarts.push(r === rows - 1 ? el.h : accY);
    }

    return { colStarts, rowStarts, cols, rows };
  }

  function getTableCellBox(el, r, c, metrics = null) {
    const m = metrics || getTableMetrics(el);
    const cell = el.cells?.[r]?.[c] || { rowSpan: 1, colSpan: 1 };
    const r2 = Math.min(m.rows, r + (cell.rowSpan || 1));
    const c2 = Math.min(m.cols, c + (cell.colSpan || 1));
    const x = m.colStarts[c] ?? 0;
    const y = m.rowStarts[r] ?? 0;
    const w = Math.max(1, (m.colStarts[c2] ?? el.w) - x);
    const h = Math.max(1, (m.rowStarts[r2] ?? el.h) - y);
    return { x, y, w, h, rowSpan: r2 - r, colSpan: c2 - c };
  }

  function hitTestTableCell(el, localX, localY) {
    const m = getTableMetrics(el);
    let r = m.rows - 1;
    for (let i = 0; i < m.rows; i++) {
      if (localY < m.rowStarts[i + 1]) { r = i; break; }
    }
    let c = m.cols - 1;
    for (let j = 0; j < m.cols; j++) {
      if (localX < m.colStarts[j + 1]) { c = j; break; }
    }
    return App.table?.getRootCoord ? App.table.getRootCoord(el, r, c) : { r, c };
  }

  // =========================================================================
  // 4. CONECTORES INTELIGENTES: ÂNCORAS MAGNÉTICAS, ROTAS E PONTAS SVG
  // =========================================================================
  /**
   * Retorna os 4 pontos magnéticos (N, E, S, W) de um objeto em coordenadas da página,
   * respeitando rotação, junto com o vetor normal apontando para fora do objeto.
   */
  function getElementAnchors(el) {
    if (!el || el.type === 'connector') return [];
    const cx = el.x + el.w / 2;
    const cy = el.y + el.h / 2;
    const hw = el.w / 2;
    const hh = el.h / 2;
    const rad = ((Number(el.rotation) || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    const defs = [
      { side: 'n', lx: 0, ly: -hh, nx: 0, ny: -1 },
      { side: 'e', lx: hw, ly: 0, nx: 1, ny: 0 },
      { side: 's', lx: 0, ly: hh, nx: 0, ny: 1 },
      { side: 'w', lx: -hw, ly: 0, nx: -1, ny: 0 },
    ];

    return defs.map((d) => ({
      elId: el.id,
      side: d.side,
      x: cx + d.lx * cos - d.ly * sin,
      y: cy + d.lx * sin + d.ly * cos,
      nx: d.nx * cos - d.ny * sin,
      ny: d.nx * sin + d.ny * cos,
    }));
  }

  function getAnchorPoint(el, side) {
    const anchors = getElementAnchors(el);
    return anchors.find((a) => a.side === side) || anchors[0] || null;
  }

  function findNearestAnchor(page, pt, excludeIds = new Set(), maxDistPt = 14) {
    if (!page || !Array.isArray(page.elements)) return null;
    let best = null;
    let bestDist = maxDistPt;

    for (const el of page.elements) {
      if (el.visible === false || el.type === 'connector' || excludeIds.has(el.id)) continue;
      const b = getElWorldBounds(el);
      if (
        pt.x < b.minX - maxDistPt ||
        pt.x > b.maxX + maxDistPt ||
        pt.y < b.minY - maxDistPt ||
        pt.y > b.maxY + maxDistPt
      ) {
        continue;
      }
      for (const a of getElementAnchors(el)) {
        const d = Math.hypot(pt.x - a.x, pt.y - a.y);
        if (d < bestDist) {
          bestDist = d;
          best = a;
        }
      }
    }
    return best;
  }

  /**
   * Gera o path SVG de uma ponta (seta cheia, seta aberta, círculo ou losango)
   * alinhada exatamente ao ângulo `angleRad` de chegada no ponto (tipX, tipY).
   */
  function buildConnectorHeadPath(headType, tipX, tipY, angleRad, size = 8) {
    if (!headType || headType === 'none') return null;
    const sz = clamp(Number(size) || 8, 4, 24);
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);
    const f = (n) => n.toFixed(2);

    if (headType === 'arrow' || headType === 'open') {
      const len = sz;
      const halfW = sz * 0.46;
      const bx = tipX - cos * len;
      const by = tipY - sin * len;
      const p1x = bx - sin * halfW;
      const p1y = by + cos * halfW;
      const p2x = bx + sin * halfW;
      const p2y = by - cos * halfW;
      if (headType === 'arrow') {
        return { d: `M ${f(tipX)} ${f(tipY)} L ${f(p1x)} ${f(p1y)} L ${f(p2x)} ${f(p2y)} Z`, filled: true };
      }
      return { d: `M ${f(p1x)} ${f(p1y)} L ${f(tipX)} ${f(tipY)} L ${f(p2x)} ${f(p2y)}`, filled: false };
    }

    if (headType === 'dot') {
      const r = sz * 0.36;
      const cx = tipX - cos * r;
      const cy = tipY - sin * r;
      return {
        d: `M ${f(cx)} ${f(cy - r)} A ${f(r)} ${f(r)} 0 1 0 ${f(cx)} ${f(cy + r)} A ${f(r)} ${f(r)} 0 1 0 ${f(cx)} ${f(cy - r)} Z`,
        filled: true,
      };
    }

    if (headType === 'diamond') {
      const len = sz * 1.15;
      const halfW = sz * 0.42;
      const mx = tipX - cos * (len * 0.5);
      const my = tipY - sin * (len * 0.5);
      const bx = tipX - cos * len;
      const by = tipY - sin * len;
      const p1x = mx - sin * halfW;
      const p1y = my + cos * halfW;
      const p2x = mx + sin * halfW;
      const p2y = my - cos * halfW;
      return {
        d: `M ${f(tipX)} ${f(tipY)} L ${f(p1x)} ${f(p1y)} L ${f(bx)} ${f(by)} L ${f(p2x)} ${f(p2y)} Z`,
        filled: true,
      };
    }

    return null;
  }

  /**
   * Calcula o traçado SVG (Reto, Cotovelo ou Curva Bézier) e as pontas inicial/final
   * em coordenadas locais relativas a (el.x, el.y), compartilhado entre palco e PDF.
   */
  function buildConnectorGeometry(el, page = null) {
    const p1 = { x: el.x1 - el.x, y: el.y1 - el.y };
    const p2 = { x: el.x2 - el.x, y: el.y2 - el.y };
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dist = Math.hypot(dx, dy);
    const style = el.connStyle || 'straight';
    const headSz = clamp(Number(el.headSize) || 8, 4, 24);
    const trimStart = el.startHead === 'arrow' ? headSz * 0.65 : el.startHead === 'diamond' ? headSz * 0.5 : 0;
    const trimEnd = el.endHead === 'arrow' ? headSz * 0.65 : el.endHead === 'diamond' ? headSz * 0.5 : 0;
    const f = (n) => n.toFixed(2);

    // Recupera as normais das âncoras (se conectado) para orientar curvas e cotovelos
    let n1 = null;
    let n2 = null;
    const srcPage = page || App.pg?.();
    if (srcPage && Array.isArray(srcPage.elements)) {
      if (el.startAnchor) {
        const t1 = srcPage.elements.find((o) => o.id === el.startAnchor.elId);
        if (t1) {
          const a1 = getAnchorPoint(t1, el.startAnchor.side);
          if (a1) n1 = { x: a1.nx, y: a1.ny };
        }
      }
      if (el.endAnchor) {
        const t2 = srcPage.elements.find((o) => o.id === el.endAnchor.elId);
        if (t2) {
          const a2 = getAnchorPoint(t2, el.endAnchor.side);
          if (a2) n2 = { x: a2.nx, y: a2.ny };
        }
      }
    }

    let pathD = '';
    let hitD = '';
    let angStart = Math.atan2(-dy, -dx);
    let angEnd = Math.atan2(dy, dx);

    if (style === 'curved') {
      const cOff = clamp(dist * 0.42, 22, 130);
      const d1 = n1 || (Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx || 1), y: 0 } : { x: 0, y: Math.sign(dy || 1) });
      const d2 = n2 || (Math.abs(dx) >= Math.abs(dy) ? { x: -Math.sign(dx || 1), y: 0 } : { x: 0, y: -Math.sign(dy || 1) });
      const c1 = { x: p1.x + d1.x * cOff, y: p1.y + d1.y * cOff };
      const c2 = { x: p2.x + d2.x * cOff, y: p2.y + d2.y * cOff };

      angStart = Math.atan2(p1.y - c1.y, p1.x - c1.x);
      angEnd = Math.atan2(p2.y - c2.y, p2.x - c2.x);

      const s1 = dist > trimStart + trimEnd + 4
        ? { x: p1.x - Math.cos(angStart) * trimStart, y: p1.y - Math.sin(angStart) * trimStart }
        : p1;
      const s2 = dist > trimStart + trimEnd + 4
        ? { x: p2.x - Math.cos(angEnd) * trimEnd, y: p2.y - Math.sin(angEnd) * trimEnd }
        : p2;

      pathD = `M ${f(s1.x)} ${f(s1.y)} C ${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(s2.x)} ${f(s2.y)}`;
      hitD = `M ${f(p1.x)} ${f(p1.y)} C ${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p2.x)} ${f(p2.y)}`;
    } else if (style === 'elbow') {
      const startAxis = n1 ? (Math.abs(n1.x) >= Math.abs(n1.y) ? 'h' : 'v') : (Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v');
      const endAxis = n2 ? (Math.abs(n2.x) >= Math.abs(n2.y) ? 'h' : 'v') : startAxis;
      const stub = 18;
      let rawPts = [];

      if (startAxis === 'h' && endAxis === 'h') {
        const sDir = n1 ? Math.sign(n1.x || 1) : Math.sign(dx || 1);
        const eDir = n2 ? Math.sign(n2.x || -1) : -Math.sign(dx || 1);
        const natural = sDir * dx > 8 && eDir * dx < -8;
        if (natural || (!n1 && !n2)) {
          const midX = (p1.x + p2.x) / 2;
          rawPts = [p1, { x: midX, y: p1.y }, { x: midX, y: p2.y }, p2];
        } else {
          const out1 = { x: p1.x + sDir * stub, y: p1.y };
          const out2 = { x: p2.x + eDir * stub, y: p2.y };
          const midY = (p1.y + p2.y) / 2;
          rawPts = [p1, out1, { x: out1.x, y: midY }, { x: out2.x, y: midY }, out2, p2];
        }
      } else if (startAxis === 'v' && endAxis === 'v') {
        const sDir = n1 ? Math.sign(n1.y || 1) : Math.sign(dy || 1);
        const eDir = n2 ? Math.sign(n2.y || -1) : -Math.sign(dy || 1);
        const natural = sDir * dy > 8 && eDir * dy < -8;
        if (natural || (!n1 && !n2)) {
          const midY = (p1.y + p2.y) / 2;
          rawPts = [p1, { x: p1.x, y: midY }, { x: p2.x, y: midY }, p2];
        } else {
          const out1 = { x: p1.x, y: p1.y + sDir * stub };
          const out2 = { x: p2.x, y: p2.y + eDir * stub };
          const midX = (p1.x + p2.x) / 2;
          rawPts = [p1, out1, { x: midX, y: out1.y }, { x: midX, y: out2.y }, out2, p2];
        }
      } else if (startAxis === 'h' && endAxis === 'v') {
        const sDir = n1 ? Math.sign(n1.x || 1) : Math.sign(dx || 1);
        const eDir = n2 ? Math.sign(n2.y || -1) : -Math.sign(dy || 1);
        if ((!n1 || sDir * dx > 4) && (!n2 || eDir * dy < -4)) {
          rawPts = [p1, { x: p2.x, y: p1.y }, p2];
        } else {
          const out1 = { x: p1.x + sDir * stub, y: p1.y };
          const out2 = { x: p2.x, y: p2.y + eDir * stub };
          rawPts = [p1, out1, { x: out1.x, y: out2.y }, out2, p2];
        }
      } else {
        const sDir = n1 ? Math.sign(n1.y || 1) : Math.sign(dy || 1);
        const eDir = n2 ? Math.sign(n2.x || -1) : -Math.sign(dx || 1);
        if ((!n1 || sDir * dy > 4) && (!n2 || eDir * dx < -4)) {
          rawPts = [p1, { x: p1.x, y: p2.y }, p2];
        } else {
          const out1 = { x: p1.x, y: p1.y + sDir * stub };
          const out2 = { x: p2.x + eDir * stub, y: p2.y };
          rawPts = [p1, out1, { x: out2.x, y: out1.y }, out2, p2];
        }
      }

      // Remove pontos duplicados muito próximos
      const pts = [];
      for (const pt of rawPts) {
        const prev = pts[pts.length - 1];
        if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.5) pts.push({ x: pt.x, y: pt.y });
      }
      if (pts.length < 2) pts.push({ x: p2.x, y: p2.y });

      angStart = Math.atan2(pts[0].y - pts[1].y, pts[0].x - pts[1].x);
      const last = pts.length - 1;
      angEnd = Math.atan2(pts[last].y - pts[last - 1].y, pts[last].x - pts[last - 1].x);

      hitD = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${f(pt.x)} ${f(pt.y)}`).join(' ');

      const visPts = pts.map((pt) => ({ x: pt.x, y: pt.y }));
      const segStartLen = Math.hypot(visPts[1].x - visPts[0].x, visPts[1].y - visPts[0].y);
      if (trimStart > 0 && segStartLen > trimStart + 2) {
        visPts[0].x -= Math.cos(angStart) * trimStart;
        visPts[0].y -= Math.sin(angStart) * trimStart;
      }
      const segEndLen = Math.hypot(visPts[last].x - visPts[last - 1].x, visPts[last].y - visPts[last - 1].y);
      if (trimEnd > 0 && segEndLen > trimEnd + 2) {
        visPts[last].x -= Math.cos(angEnd) * trimEnd;
        visPts[last].y -= Math.sin(angEnd) * trimEnd;
      }
      pathD = visPts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${f(pt.x)} ${f(pt.y)}`).join(' ');
    } else {
      // Reto (Straight)
      const len = dist || 1;
      const ux = dx / len;
      const uy = dy / len;
      angStart = Math.atan2(-dy, -dx);
      angEnd = Math.atan2(dy, dx);

      const canTrim = dist > trimStart + trimEnd + 3;
      const s1 = canTrim ? { x: p1.x + ux * trimStart, y: p1.y + uy * trimStart } : p1;
      const s2 = canTrim ? { x: p2.x - ux * trimEnd, y: p2.y - uy * trimEnd } : p2;

      pathD = `M ${f(s1.x)} ${f(s1.y)} L ${f(s2.x)} ${f(s2.y)}`;
      hitD = `M ${f(p1.x)} ${f(p1.y)} L ${f(p2.x)} ${f(p2.y)}`;
    }

    return {
      p1,
      p2,
      pathD,
      hitD,
      startHead: buildConnectorHeadPath(el.startHead, p1.x, p1.y, angStart, headSz),
      endHead: buildConnectorHeadPath(el.endHead, p2.x, p2.y, angEnd, headSz),
    };
  }

  App.geom = {
    buildShapePath,
    buildImageMaskPath,
    getSafeRectPt,
    getElWorldBounds,
    wrapTextLines,
    getEffectiveFieldFontSize,
    formatDisplayText,
    snapPt,
    fieldBadgeText,
    getTableMetrics,
    getTableCellBox,
    hitTestTableCell,
    getElementAnchors,
    getAnchorPoint,
    findNearestAnchor,
    buildConnectorHeadPath,
    buildConnectorGeometry,
  };
})();
