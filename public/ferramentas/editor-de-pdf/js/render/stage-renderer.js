(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { applyElToNode, elLabel, renderElInner } = App._mod['render/element-renderer'];
  const { syncInlineEditor } = App._mod['render/inline-editor'];
  const { CONST, S, P, pg, selEls, utils, model, geom } = App;
  const { $, esc, r1, normalizeHex } = utils;

  const rulerCache = { wH: 0, hV: 0, dpr: 0, ox: 0, oy: 0 };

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
    App.render.syncEmptyCanvasGuide?.();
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
    ['shapesPop', 'snapPop', 'alignPop', 'ctxMenu', 'inlineCtxMenu', 'colorPop', 'fileMenuPop', 'editMenuPop', 'insertMenuPop', 'arrangeMenuPop', 'toolsMenuPop', 'fieldsPop'].forEach((id) =>
      $(id)?.classList.add('hidden')
    );
    ['menuFileBtn', 'menuEditBtn', 'menuInsertBtn', 'menuArrangeBtn', 'menuToolsBtn'].forEach((id) => $(id)?.setAttribute('aria-expanded', 'false'));
  }

  App._mod['render/stage-renderer'] = {
    updateStatusBar,
    updateRulerCursor,
    renderHover,
    renderSelection,
    renderStage,
    renderRulers,
    renderManualGuides,
    renderPdfTextOverlay,
    renderAnchors,
    showGuides,
    renderMeasures,
    showHud,
    hideHud,
    hidePopovers,
  };
})();
