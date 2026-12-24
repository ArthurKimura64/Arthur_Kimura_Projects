(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { CONST, S, P, pg, selEls, utils, model, storage, geom, render } = App;
  const { $, clamp, uid, r1 } = utils;

  let moveRafId = null;
  let pendingMoveEvent = null;

  function clientToPt(e) {
    const r = $('stage').getBoundingClientRect();
    return { x: (e.clientX - r.left) / S.zoom, y: (e.clientY - r.top) / S.zoom };
  }

  /**
   * Serializa o documento para o histórico de Undo apenas no primeiro movimento real,
   * eliminando o custo de JSON.stringify em cliques simples de seleção.
   */
  function ensureSnap() {
    if (P.needsSnap && !P.snapDoc) {
      P.snapDoc = JSON.stringify(S.doc);
      P.needsSnap = false;
    }
  }

  /**
   * Converte um ponto da folha (pt) em coordenadas locais dentro de um elemento (desfazendo rotação).
   */
  function ptToElLocal(el, pt) {
    const cx = el.x + el.w / 2;
    const cy = el.y + el.h / 2;
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    const rad = (-(Number(el.rotation) || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return {
      x: dx * cos - dy * sin + el.w / 2,
      y: dx * sin + dy * cos + el.h / 2,
    };
  }

  /**
   * Restringe um ponto final (px, py) ao múltiplo de 45° mais próximo em relação à âncora (ox, oy).
   */
  function snapPoint45Deg(ox, oy, px, py) {
    const dx = px - ox;
    const dy = py - oy;
    const len = Math.hypot(dx, dy);
    if (len < 1) return { x: px, y: py };
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    return { x: ox + Math.cos(ang) * len, y: oy + Math.sin(ang) * len };
  }

  function refreshConnectedLinesLive() {
    const updated = App.connector?.syncAll?.(pg()) || [];
    for (const cEl of updated) render.updateElDom(cEl, true);
  }

  function collectSmartGuideTargets(movingIds) {
    const p = pg();
    const vx = [0, p.w / 2, p.w];
    const vy = [0, p.h / 2, p.h];

    if (S.prefs.showMargins) {
      const m = 10 * CONST.MM_TO_PT;
      vx.push(m, p.w - m);
      vy.push(m, p.h - m);
    }

    if (S.prefs.showManualGuides !== false && p.guides) {
      for (const gx of p.guides.v || []) vx.push(gx);
      for (const gy of p.guides.h || []) vy.push(gy);
    }

    for (const el of p.elements) {
      if (el.visible === false || movingIds.has(el.id)) continue;
      const b = geom.getElWorldBounds(el);
      vx.push(b.minX, (b.minX + b.maxX) / 2, b.maxX);
      vy.push(b.minY, (b.minY + b.maxY) / 2, b.maxY);
    }

    return { vx, vy };
  }

  // =========================================================================
  // 1. FUNÇÕES DEDICADAS PARA CADA MODO DE MOVIMENTO DO PONTEIRO
  // =========================================================================
  function handleIdleHover(e) {
    if (e.pointerType === 'touch') return;

    if (S.tool === 'connector') {
      const pt = S.cursorPt;
      const anchor = geom.findNearestAnchor(pg(), pt, new Set(), 14 / S.zoom);
      S.hoverAnchor = anchor;
      render.renderAnchors?.(anchor, pt);
      render.updateRulerCursor();
      return;
    }
    if (S.hoverAnchor) {
      S.hoverAnchor = null;
      render.renderAnchors?.(null, null);
    }

    const hid = S.tool === 'select' ? e.target.closest?.('.el-wrap')?.dataset.id || null : null;
    if (hid !== S.hoverId) {
      S.hoverId = hid;
      render.renderHover?.();
    }
    render.updateRulerCursor();
    if (S.altDown) render.renderMeasures?.(hid);
  }

  function handlePanMove(e, vp) {
    if (Math.hypot(e.clientX - P.sx, e.clientY - P.sy) > 4) {
      P.moved = true;
      vp.classList.add('panning');
    }
    if (P.moved) {
      vp.scrollLeft = P.sl - (e.clientX - P.sx);
      vp.scrollTop = P.st - (e.clientY - P.sy);
    }
  }

  function handleScrubMove(e) {
    const deltaSteps = Math.round((e.clientX - P.sx) / 3);
    if (deltaSteps === P.lastSteps) return;
    ensureSnap();
    P.lastSteps = deltaSteps;
    P.moved = true;
    const val = P.startVal + deltaSteps * P.step;

    render.mutateSel(
      (el) => {
        if (P.prop === 'x') el.x = val * CONST.MM_TO_PT;
        else if (P.prop === 'y') el.y = val * CONST.MM_TO_PT;
        else if (P.prop === 'w') {
          const nw = Math.max(4, val * CONST.MM_TO_PT);
          if (el.lockRatio && el.w > 0 && el.h > 0) el.h = Math.max(4, nw / (el.w / el.h));
          el.w = nw;
        } else if (P.prop === 'h') {
          const nh = Math.max(4, val * CONST.MM_TO_PT);
          if (el.lockRatio && el.w > 0 && el.h > 0) el.w = Math.max(4, nh * (el.w / el.h));
          el.h = nh;
        } else if (P.prop === 'opacity') el.opacity = clamp(val / 100, 0, 1);
        else if (P.prop === 'fontSize') el.fontSize = clamp(val, 4, 200);
        else if (P.prop === 'lineHeight') el.lineHeight = clamp(r1(val * 10) / 10, 0.5, 4);
        else if (P.prop === 'strokeWidth') {
          el.strokeWidth = clamp(val, 0, 40);
          if (el.strokeWidth > 0) el.strokeTransparent = false;
        } else if (P.prop === 'textStrokeWidth') {
          el.textStrokeWidth = clamp(val, 0, 15);
        } else if (P.prop === 'borderRadius') {
          el.borderRadius = Math.max(0, val);
        } else if (P.prop === 'imgRadius') {
          el.imgRadius = clamp(Math.round(val), 0, 200);
          if (el.imgRadius > 0 && el.imgMask === 'none') el.imgMask = 'rounded';
        } else if (P.prop === 'gradAngle') {
          el.gradAngle = ((Math.round(val) % 360) + 360) % 360;
        } else if (P.prop === 'shadowBlur') {
          el.shadowBlur = clamp(Math.round(val), 0, 40);
        } else if (P.prop === 'shadowX') {
          el.shadowX = clamp(Math.round(val), -30, 30);
        } else if (P.prop === 'shadowY') {
          el.shadowY = clamp(Math.round(val), -30, 30);
        } else if (P.prop === 'cellPadX') {
          el.cellPadX = clamp(Math.round(val), 0, 24);
        } else if (P.prop === 'cellPadY') {
          el.cellPadY = clamp(Math.round(val), 0, 24);
        } else if (P.prop === 'headSize') {
          el.headSize = clamp(Math.round(val), 4, 24);
        } else {
          el[P.prop] = val;
        }
      },
      false,
      { skipHistory: true, fast: true }
    );
    refreshConnectedLinesLive();
  }

  function handleMarqueeMove(e) {
    if (!P.marqueeActive && Math.hypot(e.clientX - P.sx, e.clientY - P.sy) < 4) return;
    P.marqueeActive = true;

    const l = Math.min(P.sx, e.clientX);
    const t = Math.min(P.sy, e.clientY);
    const w = Math.abs(e.clientX - P.sx);
    const h = Math.abs(e.clientY - P.sy);
    const mb = $('marqueeBox');
    mb.style.cssText = `left:${l}px;top:${t}px;width:${w}px;height:${h}px;`;
    mb.classList.remove('hidden');

    const sr = $('stage').getBoundingClientRect();
    const x1 = (l - sr.left) / S.zoom;
    const y1 = (t - sr.top) / S.zoom;
    const x2 = (l + w - sr.left) / S.zoom;
    const y2 = (t + h - sr.top) / S.zoom;

    const hits = pg()
      .elements.filter((el) => {
        if (el.locked || el.visible === false) return false;
        const b = geom.getElWorldBounds(el);
        return b.minX < x2 && b.maxX > x1 && b.minY < y2 && b.maxY > y1;
      })
      .map((el) => el.id);

    S.sel = P.shift ? Array.from(new Set([...P.initSel, ...hits])) : hits;
    render.renderSelection();
    render.syncInspector(true);
    render.renderLayers();
  }

  function handleOcrAreaMove(e) {
    const l = Math.min(P.sx, e.clientX);
    const t = Math.min(P.sy, e.clientY);
    const w = Math.abs(e.clientX - P.sx);
    const h = Math.abs(e.clientY - P.sy);
    if (w > 4 || h > 4) P.moved = true;

    const sb = $('ocrScanBox');
    if (sb) {
      sb.style.left = `${l}px`;
      sb.style.top = `${t}px`;
      sb.style.width = `${w}px`;
      sb.style.height = `${h}px`;
      sb.classList.remove('hidden');
    }

    const pt = clientToPt(e);
    const wMm = r1(Math.abs(pt.x - P.startPt.x) * CONST.PT_TO_MM);
    const hMm = r1(Math.abs(pt.y - P.startPt.y) * CONST.PT_TO_MM);
    render.showHud(e.clientX, e.clientY, `Lens OCR: ${wMm} × ${hMm} mm`);
  }

  function handleDrawMove(e) {
    const pt = clientToPt(e);

    if (P.el.type === 'connector') {
      const exclude = new Set([P.el.id]);
      const anchor = !e.ctrlKey ? geom.findNearestAnchor(pg(), pt, exclude, 14 / S.zoom) : null;
      let tx, ty;
      if (anchor) {
        tx = anchor.x;
        ty = anchor.y;
        P.el.endAnchor = { elId: anchor.elId, side: anchor.side };
      } else {
        P.el.endAnchor = null;
        tx = geom.snapPt(pt.x, e.ctrlKey).v;
        ty = geom.snapPt(pt.y, e.ctrlKey).v;
        if (e.shiftKey) {
          const s45 = snapPoint45Deg(P.el.x1, P.el.y1, tx, ty);
          tx = s45.x;
          ty = s45.y;
        }
      }
      P.el.x2 = tx;
      P.el.y2 = ty;
      App.connector.syncBounds(P.el);

      const lenMm = r1(Math.hypot(tx - P.el.x1, ty - P.el.y1) * CONST.PT_TO_MM);
      const deg = Math.round(((Math.atan2(ty - P.el.y1, tx - P.el.x1) * 180) / Math.PI + 360) % 360);
      render.renderAnchors?.(anchor, pt, exclude);
      render.showHud(e.clientX, e.clientY, anchor ? `Ancorado • ${lenMm} mm` : `${lenMm} mm • ${deg}°`);
      render.updateElDom(P.el, true);
      render.renderSelection();
      return;
    }

    let w = geom.snapPt(pt.x, e.ctrlKey).v - P.sx;
    let h = geom.snapPt(pt.y, e.ctrlKey).v - P.sy;

    if (e.shiftKey) {
      const side = Math.max(Math.abs(w), Math.abs(h));
      w = Math.sign(w || 1) * side;
      h = Math.sign(h || 1) * side;
    }

    P.el.x = w < 0 ? P.sx + w : P.sx;
    P.el.y = h < 0 ? P.sy + h : P.sy;
    P.el.w = Math.max(8, Math.abs(w));
    P.el.h = Math.max(8, Math.abs(h));
    if (P.el.type === 'shape' && P.el.shape === 'line') {
      const narrow = Math.abs(w) < 8;
      const short = Math.abs(h) < 8;
      if (narrow && short) {
        P.el.lineStartX = 0;
        P.el.lineStartY = 0.5;
        P.el.lineEndX = 1;
        P.el.lineEndY = 0.5;
      } else {
        P.el.x -= narrow ? 4 : 0;
        P.el.y -= short ? 4 : 0;
        P.el.lineStartX = narrow ? 0.5 : w < 0 ? 1 : 0;
        P.el.lineEndX = narrow ? 0.5 : w < 0 ? 0 : 1;
        P.el.lineStartY = short ? 0.5 : h < 0 ? 1 : 0;
        P.el.lineEndY = short ? 0.5 : h < 0 ? 0 : 1;
      }
    }

    render.showHud(e.clientX, e.clientY, `${r1(P.el.w * CONST.PT_TO_MM)} × ${r1(P.el.h * CONST.PT_TO_MM)} mm`);
    render.updateElDom(P.el);
    render.renderSelection();
  }

  function handleDragMove(e) {
    let dx = (e.clientX - P.sx) / S.zoom;
    let dy = (e.clientY - P.sy) / S.zoom;
    const threshold = e.pointerType === 'touch' ? 4 : 1.5;
    if (!P.moved && Math.hypot(e.clientX - P.sx, e.clientY - P.sy) < threshold) return;

    ensureSnap();
    P.moved = true;

    if (e.shiftKey) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }

    let nx = P.box.x + dx;
    let ny = P.box.y + dy;
    const guides = [];
    const hardGrid = !e.ctrlKey && S.prefs.snapGrid && (Number(S.prefs.snapRadiusMm) || 1.0) >= 50;

    if (!hardGrid && !e.ctrlKey && S.prefs.smartGuides && P.snapTargets) {
      const tol = 5 / S.zoom;
      let bestDx = tol;
      let guideX = null;
      let bestDy = tol;
      let guideY = null;

      for (const target of P.snapTargets.vx) {
        for (const edge of [nx, nx + P.box.w / 2, nx + P.box.w]) {
          const diff = target - edge;
          if (Math.abs(diff) < Math.abs(bestDx)) {
            bestDx = diff;
            guideX = target;
          }
        }
      }
      for (const target of P.snapTargets.vy) {
        for (const edge of [ny, ny + P.box.h / 2, ny + P.box.h]) {
          const diff = target - edge;
          if (Math.abs(diff) < Math.abs(bestDy)) {
            bestDy = diff;
            guideY = target;
          }
        }
      }

      if (guideX !== null) {
        nx += bestDx;
        guides.push({ axis: 'v', pos: guideX });
      }
      if (guideY !== null) {
        ny += bestDy;
        guides.push({ axis: 'h', pos: guideY });
      }
    }

    // Ímã de grade: testa bordas da seleção (esquerda/direita, topo/base) e,
    // em seleção múltipla, também as bordas dos elementos individuais
    const snapAxisEdges = (candidates) => {
      let best = null;
      for (const edge of candidates) {
        const res = geom.snapPt(edge, e.ctrlKey);
        if (!res.snapped) continue;
        const delta = res.v - edge;
        if (!best || Math.abs(delta) < Math.abs(best.delta)) {
          best = { delta, line: res.line };
        }
      }
      return best;
    };

    if (!guides.some((g) => g.axis === 'v')) {
      const boxEdgesX = [nx, nx + P.box.w];
      let bestX = snapAxisEdges(boxEdgesX);
      if (!bestX && P.origs.length > 1) {
        const curDx = nx - P.box.x;
        const itemEdgesX = [];
        for (const o of P.origs) {
          if (o.el.type === 'connector') {
            itemEdgesX.push(o.x1 + curDx, o.x2 + curDx);
          } else {
            itemEdgesX.push(o.x + curDx, o.x + o.el.w + curDx);
          }
        }
        bestX = snapAxisEdges(itemEdgesX);
      }
      if (bestX) {
        nx += bestX.delta;
        guides.push({ axis: 'v', pos: bestX.line, grid: true });
      }
    }

    if (!guides.some((g) => g.axis === 'h')) {
      const boxEdgesY = [ny, ny + P.box.h];
      let bestY = snapAxisEdges(boxEdgesY);
      if (!bestY && P.origs.length > 1) {
        const curDy = ny - P.box.y;
        const itemEdgesY = [];
        for (const o of P.origs) {
          if (o.el.type === 'connector') {
            itemEdgesY.push(o.y1 + curDy, o.y2 + curDy);
          } else {
            itemEdgesY.push(o.y + curDy, o.y + o.el.h + curDy);
          }
        }
        bestY = snapAxisEdges(itemEdgesY);
      }
      if (bestY) {
        ny += bestY.delta;
        guides.push({ axis: 'h', pos: bestY.line, grid: true });
      }
    }

    const finalDx = nx - P.box.x;
    const finalDy = ny - P.box.y;
    const movingIdSet = new Set(P.origs.map((o) => o.el.id));

    P.origs.forEach((o) => {
      if (o.el.type === 'connector') {
        o.el.x1 = o.x1 + finalDx;
        o.el.y1 = o.y1 + finalDy;
        o.el.x2 = o.x2 + finalDx;
        o.el.y2 = o.y2 + finalDy;
        if (P.moved) {
          if (o.el.startAnchor && !movingIdSet.has(o.el.startAnchor.elId)) o.el.startAnchor = null;
          if (o.el.endAnchor && !movingIdSet.has(o.el.endAnchor.elId)) o.el.endAnchor = null;
        }
        App.connector.syncBounds(o.el);
        render.updateElDom(o.el, true);
      } else {
        o.el.x = o.x + finalDx;
        o.el.y = o.y + finalDy;
        render.updateElDom(o.el);
      }
    });
    refreshConnectedLinesLive();

    render.showGuides(guides);
    render.showHud(e.clientX, e.clientY, `X: ${r1(nx * CONST.PT_TO_MM)} mm  Y: ${r1(ny * CONST.PT_TO_MM)} mm`);
    render.renderSelection();
    render.syncInspector();
  }

  function handleResizeSingleMove(e) {
    ensureSnap();
    P.moved = true;
    const dx = (e.clientX - P.sx) / S.zoom;
    const dy = (e.clientY - P.sy) / S.zoom;
    const o = P.orig;
    const keepRatio = P.h.length === 2 && (P.el.lockRatio ? !e.shiftKey : e.shiftKey);

    if (o.rot) {
      const rad = (o.rot * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const ldx = dx * cos + dy * sin;
      const ldy = -dx * sin + dy * cos;
      let nw = o.w;
      let nh = o.h;
      let shX = 0;
      let shY = 0;

      if (P.h.includes('e')) { nw = Math.max(8, o.w + ldx); shX = (nw - o.w) / 2; }
      if (P.h.includes('w')) { nw = Math.max(8, o.w - ldx); shX = -(nw - o.w) / 2; }
      if (P.h.includes('s')) { nh = Math.max(8, o.h + ldy); shY = (nh - o.h) / 2; }
      if (P.h.includes('n')) { nh = Math.max(8, o.h - ldy); shY = -(nh - o.h) / 2; }

      if (keepRatio) {
        const ratio = o.w / (o.h || 1);
        const relW = Math.abs(nw - o.w) / (o.w || 1);
        const relH = Math.abs(nh - o.h) / (o.h || 1);
        if (relH > relW) {
          nw = Math.max(8, nh * ratio);
          nh = Math.max(8, nw / ratio);
        } else {
          nh = Math.max(8, nw / ratio);
          nw = Math.max(8, nh * ratio);
        }
        shX = P.h.includes('w') ? -(nw - o.w) / 2 : (nw - o.w) / 2;
        shY = P.h.includes('n') ? -(nh - o.h) / 2 : (nh - o.h) / 2;
      }

      const ncx = o.x + o.w / 2 + shX * cos - shY * sin;
      const ncy = o.y + o.h / 2 + shX * sin + shY * cos;
      P.el.x = ncx - nw / 2;
      P.el.y = ncy - nh / 2;
      P.el.w = nw;
      P.el.h = nh;
    } else {
      let { x, y, w, h } = o;
      const guides = [];

      if (P.h.includes('e')) {
        const se = geom.snapPt(o.x + o.w + dx, e.ctrlKey);
        w = Math.max(8, se.v - o.x);
        if (se.snapped) guides.push({ axis: 'v', pos: se.line, grid: true });
      }
      if (P.h.includes('s')) {
        const ss = geom.snapPt(o.y + o.h + dy, e.ctrlKey);
        h = Math.max(8, ss.v - o.y);
        if (ss.snapped) guides.push({ axis: 'h', pos: ss.line, grid: true });
      }
      if (P.h.includes('w')) {
        const sw = geom.snapPt(o.x + dx, e.ctrlKey);
        const nx = Math.min(sw.v, o.x + o.w - 8);
        w = o.x + o.w - nx;
        x = nx;
        if (sw.snapped) guides.push({ axis: 'v', pos: sw.line, grid: true });
      }
      if (P.h.includes('n')) {
        const sn = geom.snapPt(o.y + dy, e.ctrlKey);
        const ny = Math.min(sn.v, o.y + o.h - 8);
        h = o.y + o.h - ny;
        y = ny;
        if (sn.snapped) guides.push({ axis: 'h', pos: sn.line, grid: true });
      }
      render.showGuides(guides);

      if (keepRatio) {
        const ratio = o.w / (o.h || 1);
        const relW = Math.abs(w - o.w) / (o.w || 1);
        const relH = Math.abs(h - o.h) / (o.h || 1);
        if (relH > relW) {
          w = Math.max(8, h * ratio);
          h = Math.max(8, w / ratio);
        } else {
          h = Math.max(8, w / ratio);
          w = Math.max(8, h * ratio);
        }
        if (P.h.includes('w')) x = o.x + o.w - w;
        if (P.h.includes('n')) y = o.y + o.h - h;
      }

      P.el.x = x;
      P.el.y = y;
      P.el.w = w;
      P.el.h = h;
    }

    render.showHud(e.clientX, e.clientY, `${r1(P.el.w * CONST.PT_TO_MM)} × ${r1(P.el.h * CONST.PT_TO_MM)} mm`);
    render.updateElDom(P.el);
    refreshConnectedLinesLive();
    render.renderSelection();
    render.syncInspector();
  }

  function handleResizeMultiMove(e) {
    ensureSnap();
    P.moved = true;
    const dx = (e.clientX - P.sx) / S.zoom;
    const dy = (e.clientY - P.sy) / S.zoom;
    const b = P.box;
    let nx = b.x;
    let ny = b.y;
    let nw = b.w;
    let nh = b.h;

    const guides = [];
    if (P.h.includes('e')) {
      const se = geom.snapPt(b.x + b.w + dx, e.ctrlKey);
      nw = Math.max(12, se.v - b.x);
      if (se.snapped) guides.push({ axis: 'v', pos: se.line, grid: true });
    }
    if (P.h.includes('s')) {
      const ss = geom.snapPt(b.y + b.h + dy, e.ctrlKey);
      nh = Math.max(12, ss.v - b.y);
      if (ss.snapped) guides.push({ axis: 'h', pos: ss.line, grid: true });
    }
    if (P.h.includes('w')) {
      const sw = geom.snapPt(b.x + dx, e.ctrlKey);
      const snappedX = Math.min(sw.v, b.x + b.w - 12);
      nw = Math.max(12, b.x + b.w - snappedX);
      nx = b.x + b.w - nw;
      if (sw.snapped) guides.push({ axis: 'v', pos: sw.line, grid: true });
    }
    if (P.h.includes('n')) {
      const sn = geom.snapPt(b.y + dy, e.ctrlKey);
      const snappedY = Math.min(sn.v, b.y + b.h - 12);
      nh = Math.max(12, b.y + b.h - snappedY);
      ny = b.y + b.h - nh;
      if (sn.snapped) guides.push({ axis: 'h', pos: sn.line, grid: true });
    }
    render.showGuides(guides);

    if (e.shiftKey && P.h.length === 2) {
      const ratio = b.w / (b.h || 1);
      const relW = Math.abs(nw - b.w) / (b.w || 1);
      const relH = Math.abs(nh - b.h) / (b.h || 1);
      if (relH > relW) {
        nw = Math.max(12, nh * ratio);
        nh = Math.max(12, nw / ratio);
      } else {
        nh = Math.max(12, nw / ratio);
        nw = Math.max(12, nh * ratio);
      }
      if (P.h.includes('w')) nx = b.x + b.w - nw;
      if (P.h.includes('n')) ny = b.y + b.h - nh;
    }

    const sx = nw / (b.w || 1);
    const sy = nh / (b.h || 1);

    P.origs.forEach((o) => {
      if (o.el.type === 'connector') {
        o.el.x1 = nx + (o.x1 - b.x) * sx;
        o.el.y1 = ny + (o.y1 - b.y) * sy;
        o.el.x2 = nx + (o.x2 - b.x) * sx;
        o.el.y2 = ny + (o.y2 - b.y) * sy;
        App.connector.syncBounds(o.el);
        render.updateElDom(o.el, true);
        return;
      }
      const rad = (o.rot * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const wScale = rad ? Math.hypot(sx * cos, sy * sin) : sx;
      const hScale = rad ? Math.hypot(sx * sin, sy * cos) : sy;
      const newW = Math.max(6, o.w * wScale);
      const newH = Math.max(6, o.h * hScale);
      const newCx = nx + (o.cx - b.x) * sx;
      const newCy = ny + (o.cy - b.y) * sy;

      o.el.w = newW;
      o.el.h = newH;
      o.el.x = newCx - newW / 2;
      o.el.y = newCy - newH / 2;
      render.updateElDom(o.el);
    });
    refreshConnectedLinesLive();

    render.showHud(e.clientX, e.clientY, `${r1(nw * CONST.PT_TO_MM)} × ${r1(nh * CONST.PT_TO_MM)} mm`);
    render.renderSelection();
    render.syncInspector();
  }

  function handleRotateMove(e) {
    ensureSnap();
    P.moved = true;
    let deg = ((Math.round((Math.atan2(e.clientY - P.cy, e.clientX - P.cx) * 180) / Math.PI + 90) % 360) + 360) % 360;
    if (e.shiftKey) deg = Math.round(deg / 15) * 15;
    P.el.rotation = deg % 360;
    render.showHud(e.clientX, e.clientY, `${P.el.rotation}°`);
    render.updateElDom(P.el);
    refreshConnectedLinesLive();
    render.renderSelection();
    render.syncInspector();
  }

  function handleCropMove(e) {
    ensureSnap();
    P.moved = true;
    const dx = (e.clientX - P.sx) / S.zoom;
    const dy = (e.clientY - P.sy) / S.zoom;
    const o = P.cropOrig;
    const rad = (o.rot * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const ldx = dx * cos + dy * sin;
    const ldy = -dx * sin + dy * cos;

    let cropT = o.cropT;
    let cropR = o.cropR;
    let cropB = o.cropB;
    let cropL = o.cropL;

    if (P.cropH === 'w') cropL = clamp(r1(o.cropL + (ldx / o.fullW) * 100), 0, 45);
    if (P.cropH === 'e') cropR = clamp(r1(o.cropR - (ldx / o.fullW) * 100), 0, 45);
    if (P.cropH === 'n') cropT = clamp(r1(o.cropT + (ldy / o.fullH) * 100), 0, 45);
    if (P.cropH === 's') cropB = clamp(r1(o.cropB - (ldy / o.fullH) * 100), 0, 45);

    const newW = Math.max(12, (o.fullW * (100 - cropL - cropR)) / 100);
    const newH = Math.max(12, (o.fullH * (100 - cropT - cropB)) / 100);

    const oldCx = ((o.cropL + (100 - o.cropR)) / 200) * o.fullW;
    const oldCy = ((o.cropT + (100 - o.cropB)) / 200) * o.fullH;
    const newCx = ((cropL + (100 - cropR)) / 200) * o.fullW;
    const newCy = ((cropT + (100 - cropB)) / 200) * o.fullH;
    const shX = newCx - oldCx;
    const shY = newCy - oldCy;

    const finalCx = o.origCx + shX * cos - shY * sin;
    const finalCy = o.origCy + shX * sin + shY * cos;

    P.el.cropT = cropT;
    P.el.cropR = cropR;
    P.el.cropB = cropB;
    P.el.cropL = cropL;
    P.el.w = newW;
    P.el.h = newH;
    P.el.x = finalCx - newW / 2;
    P.el.y = finalCy - newH / 2;

    render.showHud(e.clientX, e.clientY, `Recorte: ${r1(newW * CONST.PT_TO_MM)} × ${r1(newH * CONST.PT_TO_MM)} mm`);
    render.updateElDom(P.el, true);
    render.renderSelection();
    render.syncInspector();
  }

  function handleTableDividerMove(e) {
    ensureSnap();
    P.moved = true;
    const dx = (e.clientX - P.sx) / S.zoom;
    const dy = (e.clientY - P.sy) / S.zoom;
    const el = P.el;
    const rad = ((Number(el.rotation) || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    if (P.mode === 'tbl-col') {
      const localDx = dx * cos + dy * sin;
      const idx = P.divIdx;
      const totalPair = P.origRatios[idx] + P.origRatios[idx + 1];
      const minRatio = Math.min(totalPair * 0.4, 16 / Math.max(1, el.w));
      const nextA = clamp(P.origRatios[idx] + localDx / Math.max(1, el.w), minRatio, totalPair - minRatio);
      const ratios = [...P.origRatios];
      ratios[idx] = nextA;
      ratios[idx + 1] = totalPair - nextA;
      el.colWidths = ratios;
      render.showHud(e.clientX, e.clientY, `Col ${idx + 1}: ${r1(nextA * el.w * CONST.PT_TO_MM)} mm`);
    } else {
      const localDy = -dx * sin + dy * cos;
      const idx = P.divIdx;
      const totalPair = P.origRatios[idx] + P.origRatios[idx + 1];
      const minRatio = Math.min(totalPair * 0.4, 12 / Math.max(1, el.h));
      const nextA = clamp(P.origRatios[idx] + localDy / Math.max(1, el.h), minRatio, totalPair - minRatio);
      const ratios = [...P.origRatios];
      ratios[idx] = nextA;
      ratios[idx + 1] = totalPair - nextA;
      el.rowHeights = ratios;
      render.showHud(e.clientX, e.clientY, `Linha ${idx + 1}: ${r1(nextA * el.h * CONST.PT_TO_MM)} mm`);
    }

    render.updateElDom(el, true);
    render.renderSelection();
  }

  function handleConnEndMove(e) {
    ensureSnap();
    P.moved = true;
    const pt = clientToPt(e);
    const el = P.el;
    const isStart = P.connEnd === 'start';
    const otherX = isStart ? el.x2 : el.x1;
    const otherY = isStart ? el.y2 : el.y1;

    const exclude = new Set([el.id]);
    const anchor = !e.ctrlKey ? geom.findNearestAnchor(pg(), pt, exclude, 14 / S.zoom) : null;
    let tx, ty;
    if (anchor) {
      tx = anchor.x;
      ty = anchor.y;
      if (isStart) el.startAnchor = { elId: anchor.elId, side: anchor.side };
      else el.endAnchor = { elId: anchor.elId, side: anchor.side };
    } else {
      if (isStart) el.startAnchor = null;
      else el.endAnchor = null;
      tx = geom.snapPt(pt.x, e.ctrlKey).v;
      ty = geom.snapPt(pt.y, e.ctrlKey).v;
      if (e.shiftKey) {
        const s45 = snapPoint45Deg(otherX, otherY, tx, ty);
        tx = s45.x;
        ty = s45.y;
      }
    }

    if (isStart) { el.x1 = tx; el.y1 = ty; }
    else { el.x2 = tx; el.y2 = ty; }
    App.connector.syncBounds(el);

    const lenMm = r1(Math.hypot(el.x2 - el.x1, el.y2 - el.y1) * CONST.PT_TO_MM);
    const deg = Math.round(((Math.atan2(el.y2 - el.y1, el.x2 - el.x1) * 180) / Math.PI + 360) % 360);
    render.renderAnchors?.(anchor, pt, exclude);
    render.showHud(e.clientX, e.clientY, anchor ? `Ancorado • ${lenMm} mm` : `${lenMm} mm • ${deg}°`);
    render.updateElDom(el, true);
    render.renderSelection();
    render.syncInspector();
  }

  function handleGuideMove(e) {
    const pt = clientToPt(e);
    const axis = P.guideAxis;
    const raw = axis === 'v' ? pt.x : pt.y;
    const limit = axis === 'v' ? pg().w : pg().h;

    if (!P.moved && Math.hypot(e.clientX - P.sx, e.clientY - P.sy) > 3) {
      ensureSnap();
      P.moved = true;
      const guides = (pg().guides ||= { v: [], h: [] });
      if (P.guideIdx === -1) {
        guides[axis].push(raw);
        P.guideIdx = guides[axis].length - 1;
      }
      if (S.prefs.showManualGuides === false) {
        S.prefs.showManualGuides = true;
        render.syncInspector();
      }
    }
    if (!P.moved) return;

    const snapped = geom.snapPt(raw, e.ctrlKey).v;
    const isOutside = snapped < 0 || snapped > limit;
    pg().guides[axis][P.guideIdx] = snapped;

    render.renderManualGuides();
    render.showHud(
      e.clientX,
      e.clientY,
      isOutside
        ? 'Solte para remover guia'
        : `${axis === 'v' ? 'Guia X' : 'Guia Y'}: ${r1(snapped * CONST.PT_TO_MM)} mm`
    );
  }

  // =========================================================================
  // 2. INICIALIZAÇÃO DO MOTOR DE PONTEIRO UNIFICADO (MOUSE + TOUCH + CANETA)
  // =========================================================================
  function initPointerEngine(signal) {
    const vp = $('viewport');
    if (!vp) return;
    const evOpts = signal ? { signal } : undefined;

    const activeTouches = new Map();
    let lastTouchTap = { id: null, time: 0, x: 0, y: 0 };

    const getTwoTouchMetrics = () => {
      const pts = Array.from(activeTouches.values());
      if (pts.length < 2) return null;
      const [a, b] = pts;
      return {
        dist: Math.max(10, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)),
        midX: (a.clientX + b.clientX) / 2,
        midY: (a.clientY + b.clientY) / 2,
      };
    };

    const startPinchZoom = () => {
      const m = getTwoTouchMetrics();
      if (!m) return;
      if (P.mode === 'marquee') $('marqueeBox')?.classList.add('hidden');
      if (P.mode === 'ocr-area') $('ocrScanBox')?.classList.add('hidden');
      P.mode = 'pinch';
      P.pinchDist = m.dist;
      P.pinchZoom = S.zoom;
      P.pinchLastMidX = m.midX;
      P.pinchLastMidY = m.midY;
      P.needsSnap = false;
      P.snapDoc = null;
      P.moved = false;
    };

    if (signal) {
      signal.addEventListener('abort', () => {
        if (moveRafId !== null) {
          cancelAnimationFrame(moveRafId);
          moveRafId = null;
        }
        pendingMoveEvent = null;
        activeTouches.clear();
        P.mode = 'idle';
        P.snapDoc = null;
        P.needsSnap = false;
        P.snapTargets = null;
        document.body.style.cursor = '';
      });
    }

    document.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('#shapesPop, #btnShapesPop, #snapPop, #btnSnapPop, #alignPop, #btnAlignPop, #ctxMenu, #inlineCtxMenu, #floatingTextBar, #colorPop, .col-btn, .gs-color-btn, #fileMenuPop, #menuFileBtn, #editMenuPop, #menuEditBtn, #insertMenuPop, #menuInsertBtn, #arrangeMenuPop, #menuArrangeBtn, #toolsMenuPop, #menuToolsBtn, #fieldsPop, #btnFieldsPop')) {
        render.hidePopovers();
      }
    }, evOpts);

    const startGuideFromRuler = (axis, e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      render.hidePopovers();
      render.commitActiveControl();
      render.closeInline();
      storage.flushPendingSnap();

      P.mode = 'guide';
      P.pointerId = e.pointerId;
      P.guideAxis = axis;
      P.guideIdx = -1;
      P.guideIsNew = true;
      P.sx = e.clientX;
      P.sy = e.clientY;
      P.moved = false;
      P.snapDoc = null;
      P.needsSnap = true;
      document.body.style.cursor = axis === 'v' ? 'ew-resize' : 'ns-resize';
    };

    $('rulerH')?.addEventListener('pointerdown', (e) => startGuideFromRuler('h', e), evOpts);
    $('rulerV')?.addEventListener('pointerdown', (e) => startGuideFromRuler('v', e), evOpts);

    window.addEventListener('blur', () => {
      S.spaceDown = false;
      S.altDown = false;
      activeTouches.clear();
      vp.classList.remove('panning');
      vp.classList.toggle('pan-mode', S.tool === 'pan');
      render.renderMeasures?.(null);
    }, evOpts);

    const openTargetForEdit = (id, e) => {
      const target = pg().elements.find((x) => x.id === id);
      if (!target) return;
      S.sel = [id];
      if (target.type === 'table' && !target.locked) {
        const loc = ptToElLocal(target, clientToPt(e));
        const hit = geom.hitTestTableCell(target, loc.x, loc.y);
        if (!(S.editCell && S.editCell.elId === id && S.editCell.r === hit.r && S.editCell.c === hit.c)) {
          render.openTableCellInline(id, hit.r, hit.c);
        }
        return;
      }
      if (target.type === 'image' && !target.locked) {
        S.cropId = S.cropId === id ? null : id;
        render.renderStage();
        render.syncInspector(true);
        if (S.cropId) utils.toast('Modo Recorte ativo: arraste as alças laranja ou clique em Concluir.');
        return;
      }
      render.renderSelection();
      render.syncInspector(true);
      render.openInline(id);
    };

    vp.addEventListener('pointerdown', (e) => {
      render.hidePopovers();
      if ((S.editId || S.editCell) && e.target.closest?.('#inlineEditor')) return;

      // Rastreia dedos ativos para Pinch-to-Zoom em telas sensíveis ao toque
      if (e.pointerType === 'touch') {
        activeTouches.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
        if (activeTouches.size === 2 && !P.moved) {
          e.preventDefault();
          startPinchZoom();
          return;
        }
        if (activeTouches.size > 2) return;
      }

      render.commitActiveControl();
      render.closeInline();

      P.snapDoc = null;
      P.needsSnap = false;
      P.snapTargets = null;
      P.pointerId = e.pointerId;

      // 1) Pan (Ferramenta Mão, Espaço, botão do meio ou botão direito no mouse)
      if (
        S.tool === 'pan' ||
        S.spaceDown ||
        (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2))
      ) {
        if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
        P.mode = 'pan';
        P.btn = e.pointerType === 'mouse' ? e.button : 0;
        P.moved = false;
        P.sx = e.clientX;
        P.sy = e.clientY;
        P.sl = vp.scrollLeft;
        P.st = vp.scrollTop;
        if (e.button === 1 || e.pointerType === 'touch') e.preventDefault();
        return;
      }
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      // 1.5) Clique na etiqueta de Ordem de Tabulação
      const tabBadge = e.target.closest?.('.tab-badge');
      if (S.showTabOrder && tabBadge) {
        const targetEl = pg().elements.find((x) => x.id === tabBadge.dataset.tabId);
        if (targetEl) {
          storage.snapshot();
          targetEl.tabOrder = S.tabOrderNext++;
          S.sel = [targetEl.id];
          render.renderSelection();
          render.syncInspector(true);
          render.renderLayers();
          utils.toast(`Ordem Tab #${targetEl.tabOrder} definida (${targetEl.fieldName}).`);
        }
        return;
      }

      // 1.6) Arrastar guia manual existente
      const guideEl = e.target.closest?.('.mguide-v, .mguide-h');
      if (guideEl) {
        if (e.pointerType === 'touch') e.preventDefault();
        storage.flushPendingSnap();
        P.mode = 'guide';
        P.guideAxis = guideEl.dataset.guideAxis;
        P.guideIdx = Number(guideEl.dataset.guideIdx);
        P.guideIsNew = false;
        P.sx = e.clientX;
        P.sy = e.clientY;
        P.moved = false;
        P.needsSnap = true;
        document.body.style.cursor = P.guideAxis === 'v' ? 'ew-resize' : 'ns-resize';
        return;
      }

      // 1.65) Clique em bloco de texto nativo detectado no PDF
      const pdfHit = e.target.closest?.('.pdf-text-hit');
      if (pdfHit && S.pdfTextEdit?.active) {
        e.preventDefault();
        App.pdfOcr?.convertBlockByIndex?.(Number(pdfHit.dataset.pdfBlock));
        return;
      }

      // 1.7) Pincel de Formatação
      if (S.formatPainter) {
        const targetWrap = e.target.closest?.('.el-wrap');
        if (targetWrap) {
          const targetEl = pg().elements.find((x) => x.id === targetWrap.dataset.id);
          if (targetEl && !targetEl.locked) {
            storage.snapshot();
            model.applyPaintStyle(targetEl, S.formatPainter.style);
            S.sel = [targetEl.id];
            if (!S.formatPainter.locked) S.formatPainter = null;
            render.renderAll();
            utils.toast('Estilo aplicado!');
            return;
          }
        }
        S.formatPainter = null;
        render.syncToolbarPrefs();
      }

      // 1.8) Ferramenta Lens OCR
      if (S.tool === 'ocrarea') {
        e.preventDefault();
        P.mode = 'ocr-area';
        P.sx = e.clientX;
        P.sy = e.clientY;
        P.startPt = clientToPt(e);
        P.moved = false;
        const sb = $('ocrScanBox');
        if (sb) {
          sb.style.left = `${e.clientX}px`;
          sb.style.top = `${e.clientY}px`;
          sb.style.width = '0px';
          sb.style.height = '0px';
          sb.classList.remove('ocr-scanning');
          sb.classList.remove('hidden');
        }
        return;
      }

      // 2) Desenho de novo elemento
      if (S.tool !== 'select') {
        if (e.pointerType === 'touch') e.preventDefault();
        const pt = clientToPt(e);
        storage.snapshot();
        if (S.tool === 'connector') {
          const startAnc = !e.ctrlKey ? geom.findNearestAnchor(pg(), pt, new Set(), 14 / S.zoom) : null;
          const sx = startAnc ? startAnc.x : geom.snapPt(pt.x, e.ctrlKey).v;
          const sy = startAnc ? startAnc.y : geom.snapPt(pt.y, e.ctrlKey).v;
          P.mode = 'draw';
          P.sx = sx;
          P.sy = sy;
          const el = model.createEl('connector', {
            x1: sx,
            y1: sy,
            x2: sx + 4,
            y2: sy,
            startAnchor: startAnc ? { elId: startAnc.elId, side: startAnc.side } : null,
            endAnchor: null,
          });
          pg().elements.push(el);
          S.sel = [el.id];
          P.el = el;
          render.renderStage();
          return;
        }
        const sx = geom.snapPt(pt.x, e.ctrlKey).v;
        const sy = geom.snapPt(pt.y, e.ctrlKey).v;
        P.mode = 'draw';
        P.sx = sx;
        P.sy = sy;
        const ov = S.tool === 'shape' ? { shape: S.drawShape, editableField: S.insertEditable } : {};
        const el = model.createEl(S.tool, { ...ov, x: sx, y: sy, w: 10, h: 10 });
        pg().elements.push(el);
        S.sel = [el.id];
        P.el = el;
        render.renderStage();
        return;
      }

      // 2.5) Alças de recorte visual (Crop)
      if (e.target.dataset.cropH) {
        const el = pg().elements.find((x) => x.id === S.cropId);
        if (!el || el.locked) return;
        if (e.pointerType === 'touch') e.preventDefault();
        storage.flushPendingSnap();
        P.needsSnap = true;
        P.moved = false;
        P.mode = 'crop';
        P.cropH = e.target.dataset.cropH;
        P.el = el;
        P.sx = e.clientX;
        P.sy = e.clientY;
        const visW = Math.max(0.1, (100 - (el.cropL || 0) - (el.cropR || 0)) / 100);
        const visH = Math.max(0.1, (100 - (el.cropT || 0) - (el.cropB || 0)) / 100);
        P.cropOrig = {
          cropT: el.cropT || 0,
          cropR: el.cropR || 0,
          cropB: el.cropB || 0,
          cropL: el.cropL || 0,
          fullW: el.w / visW,
          fullH: el.h / visH,
          origCx: el.x + el.w / 2,
          origCy: el.y + el.h / 2,
          rot: el.rotation || 0,
        };
        document.body.style.cursor = getComputedStyle(e.target).cursor;
        return;
      }

      if (S.cropId) {
        const clickedId = e.target.closest?.('.el-wrap')?.dataset.id;
        if (clickedId !== S.cropId) {
          S.cropId = null;
          render.renderStage();
          render.syncInspector(true);
        }
      }

      // 2.55) Alças circulares das pontas do Conector
      if (e.target.dataset.connEnd) {
        const el = selEls()[0];
        if (!el || el.type !== 'connector' || el.locked) return;
        if (e.pointerType === 'touch') e.preventDefault();
        storage.flushPendingSnap();
        P.needsSnap = true;
        P.moved = false;
        P.mode = 'conn-end';
        P.connEnd = e.target.dataset.connEnd;
        P.el = el;
        document.body.style.cursor = 'grabbing';
        return;
      }

      // 2.6) Divisórias internas de Tabela
      if (e.target.dataset.tblCol !== undefined || e.target.dataset.tblRow !== undefined) {
        const el = selEls()[0];
        if (!el || el.type !== 'table' || el.locked) return;
        if (e.pointerType === 'touch') e.preventDefault();
        storage.flushPendingSnap();
        P.needsSnap = true;
        P.moved = false;
        P.el = el;
        P.sx = e.clientX;
        P.sy = e.clientY;
        if (e.target.dataset.tblCol !== undefined) {
          P.mode = 'tbl-col';
          P.divIdx = Number(e.target.dataset.tblCol);
          P.origRatios = [...App.table.normalizeRatios(el.colWidths, el.cols)];
          document.body.style.cursor = 'col-resize';
        } else {
          P.mode = 'tbl-row';
          P.divIdx = Number(e.target.dataset.tblRow);
          P.origRatios = [...App.table.normalizeRatios(el.rowHeights, el.rows)];
          document.body.style.cursor = 'row-resize';
        }
        return;
      }

      // 3) Alça de rotação
      if (e.target.dataset.rot) {
        const el = selEls()[0];
        if (!el || el.locked) return;
        if (e.pointerType === 'touch') e.preventDefault();
        storage.flushPendingSnap();
        P.needsSnap = true;
        P.moved = false;
        P.mode = 'rotate';
        P.el = el;
        const r = $('stage').getBoundingClientRect();
        P.cx = r.left + (el.x + el.w / 2) * S.zoom;
        P.cy = r.top + (el.y + el.h / 2) * S.zoom;
        document.body.style.cursor = 'grabbing';
        return;
      }

      // 4) Alças de redimensionamento
      if (e.target.dataset.h) {
        const els = selEls().filter((x) => !x.locked);
        if (!els.length) return;
        if (e.pointerType === 'touch') e.preventDefault();
        storage.flushPendingSnap();
        P.needsSnap = true;
        P.moved = false;
        P.h = e.target.dataset.h;
        P.sx = e.clientX;
        P.sy = e.clientY;
        document.body.style.cursor = getComputedStyle(e.target).cursor;

        if (els.length === 1) {
          P.mode = 'resize';
          P.el = els[0];
          P.orig = { x: els[0].x, y: els[0].y, w: els[0].w, h: els[0].h, rot: els[0].rotation || 0 };
        } else {
          const bds = els.map(geom.getElWorldBounds);
          const minX = Math.min(...bds.map((b) => b.minX));
          const minY = Math.min(...bds.map((b) => b.minY));
          const maxX = Math.max(...bds.map((b) => b.maxX));
          const maxY = Math.max(...bds.map((b) => b.maxY));
          P.mode = 'resize-multi';
          P.els = els;
          P.box = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
          P.origs = els.map((el) => ({
            el,
            cx: el.x + el.w / 2,
            cy: el.y + el.h / 2,
            w: el.w,
            h: el.h,
            rot: el.rotation || 0,
            x1: el.x1,
            y1: el.y1,
            x2: el.x2,
            y2: el.y2,
          }));
        }
        return;
      }

      // 5) Seleção e arraste de elemento(s)
      const wrap = e.target.closest('.el-wrap');
      const onMulti = e.target.id === 'multiBbox';
      if (wrap || onMulti) {
        if (e.pointerType === 'touch') e.preventDefault();

        let hitWrap = wrap;
        if (onMulti) {
          const pt = clientToPt(e);
          const under = [...pg().elements]
            .reverse()
            .find((el) => el.visible !== false && pt.x >= el.x && pt.x <= el.x + el.w && pt.y >= el.y && pt.y <= el.y + el.h);
          if (under && e.shiftKey) hitWrap = { dataset: { id: under.id } };
        }

        if (hitWrap) {
          const id = hitWrap.dataset.id;
          const el = pg().elements.find((x) => x.id === id);
          if (!el) return;

          // Detecção de duplo toque em telas touch para abrir editor de texto/tabela/recorte
          if (e.pointerType === 'touch') {
            const now = Date.now();
            if (
              lastTouchTap.id === id &&
              now - lastTouchTap.time < 340 &&
              Math.hypot(e.clientX - lastTouchTap.x, e.clientY - lastTouchTap.y) < 22
            ) {
              lastTouchTap = { id: null, time: 0, x: 0, y: 0 };
              openTargetForEdit(id, e);
              return;
            }
            lastTouchTap = { id, time: now, x: e.clientX, y: e.clientY };
          }

          if (el.type === 'table' && !e.altKey) {
            const loc = ptToElLocal(el, clientToPt(e));
            const cellHit = geom.hitTestTableCell(el, loc.x, loc.y);

            if (e.detail >= 2 && !e.shiftKey && !el.locked) {
              e.preventDefault();
              S.sel = [id];
              render.openTableCellInline(id, cellHit.r, cellHit.c);
              return;
            }

            if (e.shiftKey && S.sel.length === 1 && S.sel[0] === id && S.tableSel && S.tableSel.elId === id) {
              S.tableSel = { elId: id, r1: S.tableSel.r1, c1: S.tableSel.c1, r2: cellHit.r, c2: cellHit.c };
              render.syncTableCellSelection(el);
              render.syncInspector(true);
              return;
            }

            if (!e.shiftKey) {
              S.tableSel = { elId: id, r1: cellHit.r, c1: cellHit.c, r2: cellHit.r, c2: cellHit.c };
              render.syncTableCellSelection(el);
            }
          } else if (!e.shiftKey) {
            if (S.tableSel) {
              const prevTbl = pg().elements.find((x) => x.id === S.tableSel.elId);
              S.tableSel = null;
              if (prevTbl) render.syncTableCellSelection(prevTbl);
            }
          }

          if (e.shiftKey) {
            S.sel = S.sel.includes(id) ? S.sel.filter((x) => x !== id) : [...S.sel, id];
            S.tableSel = null;
            render.renderSelection();
            render.syncInspector(true);
            render.renderLayers();
            return;
          }
          if (!S.sel.includes(id)) {
            S.sel = el.groupId && !e.altKey
              ? pg().elements.filter((x) => x.groupId === el.groupId).map((x) => x.id)
              : [id];
          }
        }

        let moving = selEls().filter((x) => !x.locked);
        if (!moving.length) {
          render.renderSelection();
          render.syncInspector(true);
          render.renderLayers();
          return;
        }

        if (e.altKey) {
          storage.snapshot();
          const gMap = {};
          const idMap = {};
          const usedNames = model.collectFieldNames();
          const radioUsedByGroup = new Map();
          const cps = moving.map((m) => {
            const copy = JSON.parse(JSON.stringify(m));
            copy.id = uid(m.type);
            idMap[m.id] = copy.id;
            if (copy.type === 'table') {
              App.table?.cloneTableFieldNames?.(copy, usedNames);
            } else if (copy.type === 'radio') {
              copy.checked = false;
              let usedVals = radioUsedByGroup.get(copy.fieldName);
              if (!usedVals) {
                usedVals = new Set();
                S.doc.pages.forEach((p) =>
                  p.elements.forEach((x) => {
                    if (x.type === 'radio' && x.fieldName === copy.fieldName && x.radioValue) {
                      usedVals.add(String(x.radioValue));
                    }
                  })
                );
                radioUsedByGroup.set(copy.fieldName, usedVals);
              }
              copy.radioValue = model.nextRadioValue(copy.fieldName, copy.radioValue, usedVals);
            } else if (copy.fieldName) {
              copy.fieldName = model.nextFieldName(copy.fieldName, usedNames);
            }
            if (copy.groupId) copy.groupId = gMap[copy.groupId] || (gMap[copy.groupId] = uid('grp'));
            return copy;
          });
          App.connector?.remapAnchors?.(cps, idMap);
          pg().elements.push(...cps);
          S.sel = cps.map((c) => c.id);
          moving = cps;
          P.needsSnap = false;
          render.renderStage();
        } else {
          storage.flushPendingSnap();
          P.needsSnap = true;
          render.renderSelection();
        }

        P.mode = 'drag';
        P.sx = e.clientX;
        P.sy = e.clientY;
        P.moved = false;
        P.origs = moving.map((m) => ({ el: m, x: m.x, y: m.y, x1: m.x1, y1: m.y1, x2: m.x2, y2: m.y2 }));
        P.snapTargets = collectSmartGuideTargets(new Set(moving.map((m) => m.id)));

        const bds = moving.map(geom.getElWorldBounds);
        const minX = Math.min(...bds.map((b) => b.minX));
        const minY = Math.min(...bds.map((b) => b.minY));
        P.box = {
          x: minX,
          y: minY,
          w: Math.max(...bds.map((b) => b.maxX)) - minX,
          h: Math.max(...bds.map((b) => b.maxY)) - minY,
        };
        render.syncInspector(true);
        render.renderLayers();
        return;
      }

      // 6) Fundo vazio: em Touch faz Pan suave com 1 dedo; em Mouse/Caneta faz seleção Marquee
      if (!e.shiftKey && S.sel.length) {
        S.sel = [];
        S.tableSel = null;
        render.renderStage();
        render.renderSelection();
        render.syncInspector(true);
        render.renderLayers();
      }

      if (e.pointerType === 'touch') {
        P.mode = 'pan';
        P.btn = 0;
        P.moved = false;
        P.sx = e.clientX;
        P.sy = e.clientY;
        P.sl = vp.scrollLeft;
        P.st = vp.scrollTop;
        return;
      }

      P.mode = 'marquee';
      P.sx = e.clientX;
      P.sy = e.clientY;
      P.marqueeActive = false;
      P.shift = e.shiftKey;
      P.initSel = e.shiftKey ? [...S.sel] : [];
    }, evOpts);

    vp.addEventListener('dblclick', (e) => {
      if ((S.editId || S.editCell) && e.target.closest?.('#inlineEditor')) return;
      const guideEl = e.target.closest?.('.mguide-v, .mguide-h');
      if (guideEl) {
        const axis = guideEl.dataset.guideAxis;
        const idx = Number(guideEl.dataset.guideIdx);
        const list = pg().guides?.[axis];
        if (list && idx >= 0 && idx < list.length) {
          storage.snapshot();
          list.splice(idx, 1);
          render.renderManualGuides();
          utils.toast('Guia removida.');
        }
        return;
      }

      if (e.target.dataset?.h === 's') {
        const textEls = selEls().filter((el) => el.type === 'text' && !el.locked);
        if (textEls.length) {
          storage.snapshot();
          textEls.forEach((el) => {
            el.h = Math.max(16, render.measureTextHeightPt(el, S.pageIdx));
          });
          render.renderAll();
          utils.toast('Altura da caixa ajustada ao texto!');
          return;
        }
      }

      let id = e.target.closest('.el-wrap')?.dataset.id;
      if (!id && e.target.id === 'multiBbox') {
        const pt = clientToPt(e);
        id = [...pg().elements]
          .reverse()
          .find((el) => el.visible !== false && pt.x >= el.x && pt.x <= el.x + el.w && pt.y >= el.y && pt.y <= el.y + el.h)?.id;
      }

      if (id) openTargetForEdit(id, e);
    }, evOpts);

    vp.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (P.suppressCtx) {
        P.suppressCtx = false;
        return;
      }
      if (S.editId && e.target.closest?.('#inlineEditor')) {
        const editEl = pg().elements.find((x) => x.id === S.editId);
        if (editEl && App.textTools?.openInlineContextMenu) {
          App.textTools.openInlineContextMenu(e.clientX, e.clientY, editEl);
          return;
        }
      }
      const id = e.target.closest('.el-wrap')?.dataset.id;
      if (id && !S.sel.includes(id)) {
        S.sel = [id];
        render.renderSelection();
        render.syncInspector(true);
        render.renderLayers();
      }
      const m = $('ctxMenu');
      if (!m) return;
      m.style.left = `${Math.min(e.clientX, window.innerWidth - 210)}px`;
      m.style.top = `${Math.min(e.clientY, window.innerHeight - 320)}px`;
      m.classList.remove('hidden');
    }, evOpts);

    vp.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) {
          e.preventDefault();
          App.actions?.setZoom?.(S.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), {
            clientX: e.clientX,
            clientY: e.clientY,
          });
        } else if (e.shiftKey) {
          e.preventDefault();
          vp.scrollLeft += e.deltaY || e.deltaX;
        }
      },
      signal ? { passive: false, signal } : { passive: false }
    );

    vp.addEventListener('scroll', render.renderRulers, evOpts);

    function processPointerMove(e) {
      if (!$('stage')) return;

      if (e.pointerType === 'touch' && activeTouches.has(e.pointerId)) {
        activeTouches.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
        if (P.mode === 'pinch') {
          const m = getTwoTouchMetrics();
          if (m) {
            const nextZoom = clamp(P.pinchZoom * (m.dist / P.pinchDist), 0.25, 4);
            App.actions?.setZoom?.(nextZoom, { clientX: m.midX, clientY: m.midY });
            vp.scrollLeft -= m.midX - P.pinchLastMidX;
            vp.scrollTop -= m.midY - P.pinchLastMidY;
            P.pinchLastMidX = m.midX;
            P.pinchLastMidY = m.midY;
          }
          return;
        }
      }

      if (P.mode !== 'idle' && P.pointerId !== undefined && e.pointerId !== P.pointerId) {
        return;
      }

      S.cursorPt = clientToPt(e);

      if (P.mode === 'idle') return handleIdleHover(e);
      if (P.mode === 'pan') return handlePanMove(e, vp);
      if (P.mode === 'scrub') return handleScrubMove(e);
      if (P.mode === 'marquee') return handleMarqueeMove(e);
      if (P.mode === 'ocr-area') return handleOcrAreaMove(e);
      if (P.mode === 'draw') return handleDrawMove(e);
      if (P.mode === 'drag') return handleDragMove(e);
      if (P.mode === 'resize') return handleResizeSingleMove(e);
      if (P.mode === 'resize-multi') return handleResizeMultiMove(e);
      if (P.mode === 'rotate') return handleRotateMove(e);
      if (P.mode === 'crop') return handleCropMove(e);
      if (P.mode === 'tbl-col' || P.mode === 'tbl-row') return handleTableDividerMove(e);
      if (P.mode === 'conn-end') return handleConnEndMove(e);
      if (P.mode === 'guide') return handleGuideMove(e);
    }

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' && activeTouches.has(e.pointerId)) {
        activeTouches.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      }
      pendingMoveEvent = e;
      if (moveRafId !== null) return;
      moveRafId = requestAnimationFrame(() => {
        moveRafId = null;
        if (pendingMoveEvent) {
          const ev = pendingMoveEvent;
          pendingMoveEvent = null;
          processPointerMove(ev);
        }
      });
    }, evOpts);

    const finishPointerInteraction = (e) => {
      if (e?.pointerType === 'touch') {
        activeTouches.delete(e.pointerId);
        if (P.mode === 'pinch') {
          if (activeTouches.size < 2) {
            P.mode = 'idle';
            P.pointerId = undefined;
          }
          return;
        }
      }

      if (moveRafId !== null) {
        cancelAnimationFrame(moveRafId);
        moveRafId = null;
      }
      pendingMoveEvent = null;

      if (P.mode === 'idle') return;
      if (e && P.pointerId !== undefined && e.pointerId !== P.pointerId) return;

      const prev = P.mode;
      const didMove = P.moved;
      const hadMaster =
        (P.el && P.el.repeatAllPages) ||
        (Array.isArray(P.origs) && P.origs.some((o) => o.el?.repeatAllPages));

      document.body.style.cursor = '';

      if (prev === 'pan') {
        vp.classList.remove('panning');
        if (P.btn === 2 && didMove) P.suppressCtx = true;
        if (P.btn === 1 && !didMove) App.actions?.fitZoom?.();
      }

      if (prev === 'marquee') {
        $('marqueeBox')?.classList.add('hidden');
      }

      if (prev === 'ocr-area') {
        const sb = $('ocrScanBox');
        const endPt = S.cursorPt;
        const rx = Math.min(P.startPt.x, endPt.x);
        const ry = Math.min(P.startPt.y, endPt.y);
        const rw = Math.abs(endPt.x - P.startPt.x);
        const rh = Math.abs(endPt.y - P.startPt.y);
        if (didMove && rw >= 10 && rh >= 8) {
          App.actions?.setTool?.('select');
          App.pdfOcr?.runLensRegionOcr?.({ x: rx, y: ry, w: rw, h: rh });
        } else {
          sb?.classList.add('hidden');
          utils.toast('Arraste um retângulo ao redor do texto que deseja ler com o Lens OCR.');
        }
      }

      if (prev === 'guide') {
        const axis = P.guideAxis;
        const list = pg().guides?.[axis];
        const limit = axis === 'v' ? pg().w : pg().h;

        if (didMove && list && P.guideIdx >= 0 && P.guideIdx < list.length) {
          const val = list[P.guideIdx];
          if (val < 0 || val > limit) {
            list.splice(P.guideIdx, 1);
            if (!P.guideIsNew && P.snapDoc) {
              storage.commitSnapDoc(P.snapDoc);
              utils.toast('Guia removida.');
            }
          } else if (P.snapDoc) {
            storage.commitSnapDoc(P.snapDoc);
          }
          render.renderManualGuides();
        }
      }

      if (['drag', 'resize', 'resize-multi', 'rotate', 'scrub', 'crop', 'tbl-col', 'tbl-row', 'conn-end'].includes(prev)) {
        if (didMove && P.snapDoc) {
          storage.commitSnapDoc(P.snapDoc);
        }
      }

      if (prev === 'draw') {
        if (P.el.type === 'connector') {
          if (Math.hypot(P.el.x2 - P.el.x1, P.el.y2 - P.el.y1) < 10) {
            P.el.x2 = P.el.x1 + 140;
            P.el.y2 = P.el.y1;
            P.el.endAnchor = null;
            App.connector.syncBounds(P.el);
          }
        } else if (P.el.w < 14 && P.el.h < 14) {
          const def = model.createEl(P.el.type, { shape: P.el.shape });
          P.el.w = def.w;
          P.el.h = def.h;
        }
        const created = P.el;
        App.actions?.setTool?.('select');
        render.renderStage();
        if (created.type === 'table') {
          S.tableSel = { elId: created.id, r1: 0, c1: 0, r2: 0, c2: 0 };
          render.renderStage();
          render.syncInspector(true);
        } else if (created.type === 'text') {
          setTimeout(() => render.openInline(created.id), 10);
        }
      }

      P.mode = 'idle';
      P.pointerId = undefined;
      P.snapDoc = null;
      P.needsSnap = false;
      P.snapTargets = null;
      P.moved = false;
      render.renderAnchors?.(null, null);
      render.showGuides([]);
      render.hideHud();

      if (prev !== 'pan' && prev !== 'marquee' && prev !== 'guide' && prev !== 'ocr-area' && prev !== 'pinch') {
        if (prev !== 'drag' || didMove) {
          if (hadMaster) render.renderPagesSidebar();
          else render.updateActivePageThumb?.();
          render.renderLayers();
          storage.scheduleSave();
        }
      }
    };

    window.addEventListener('pointerup', finishPointerInteraction, evOpts);
    window.addEventListener('pointercancel', finishPointerInteraction, evOpts);
  }

  App.pointer = {
    clientToPt,
    initPointerEngine,
  };
})();
