(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { ctrlState } = App._mod['controllers/ctrl-state'];
  const { CONST, S, pg, selEls, utils, model, storage, geom, render } = App;
  const { $, clamp, uid, r1, toast } = utils;

  function setTool(toolName) {
    S.tool = toolName;
    ['Select', 'Pan', 'Text', 'TextField', 'Checkbox', 'Radio', 'Dropdown', 'Button', 'Table', 'Connector', 'OcrArea'].forEach((n) =>
      $(`tool${n}`)?.classList.toggle('active', toolName === n.toLowerCase())
    );
    const isPdfFieldTool = ['textfield', 'checkbox', 'radio', 'dropdown', 'button'].includes(toolName);
    $('btnFieldsPop')?.classList.toggle('active', isPdfFieldTool);
    $('btnShapesPop')?.classList.toggle('active', toolName === 'shape');
    if (toolName !== 'connector') render.renderAnchors?.(null, null);
    $('viewport')?.classList.toggle('ocr-mode', toolName === 'ocrarea');
    $('viewport')?.classList.toggle('pan-mode', toolName === 'pan' || S.spaceDown);
    render.syncActiveModeBanner?.();
    render.syncEmptyCanvasGuide?.();
  }

  function setZoom(z, anchor = null) {
    const vp = $('viewport');
    const st = $('stage');
    const oldZ = S.zoom;
    const newZ = clamp(Math.round(z * 100) / 100, 0.25, 4);

    let pt = null;
    let vpRect = null;
    if (anchor && vp && st) {
      const sr = st.getBoundingClientRect();
      vpRect = vp.getBoundingClientRect();
      pt = { x: (anchor.clientX - sr.left) / oldZ, y: (anchor.clientY - sr.top) / oldZ };
    }

    S.zoom = newZ;
    const sz = $('selZoom');
    if (sz) {
      let customOpt = sz.querySelector('option[data-custom]');
      const match = Array.from(sz.options).find((o) => !o.dataset.custom && Math.abs(Number(o.value) - newZ) < 0.01);
      if (match) {
        if (customOpt) customOpt.remove();
        sz.value = match.value;
      } else {
        if (!customOpt) {
          customOpt = document.createElement('option');
          customOpt.dataset.custom = '1';
          sz.appendChild(customOpt);
        }
        customOpt.value = String(newZ);
        customOpt.textContent = `${Math.round(newZ * 100)}%`;
        sz.value = customOpt.value;
      }
    }

    render.renderStage();

    if (anchor && pt && vp && st) {
      const sr2 = st.getBoundingClientRect();
      vp.scrollLeft += sr2.left - vpRect.left + pt.x * newZ - (anchor.clientX - vpRect.left);
      vp.scrollTop += sr2.top - vpRect.top + pt.y * newZ - (anchor.clientY - vpRect.top);
      render.renderRulers();
    }
  }

  function stepZoom(dir) {
    const lvls = CONST.ZOOM_LEVELS;
    if (dir > 0) {
      const next = lvls.find((v) => v > S.zoom + 0.01);
      setZoom(next ?? lvls[lvls.length - 1]);
    } else {
      const prev = [...lvls].reverse().find((v) => v < S.zoom - 0.01);
      setZoom(prev ?? lvls[0]);
    }
  }

  function fitZoom() {
    const vp = $('viewport');
    if (!vp) return;
    setZoom(Math.min((vp.clientWidth - 96) / pg().w, (vp.clientHeight - 96) / pg().h, 1.5));
    vp.scrollLeft = Math.max(0, (vp.scrollWidth - vp.clientWidth) / 2);
    vp.scrollTop = Math.max(0, (vp.scrollHeight - vp.clientHeight) / 2);
    render.renderRulers();
  }

  function toggleSidebar(panelId, btnId, forceOpen = null) {
    const panel = $(panelId);
    const btn = $(btnId);
    if (!panel) return;
    const willCollapse = forceOpen !== null ? !forceOpen : !panel.classList.contains('collapsed');
    panel.classList.toggle('collapsed', willCollapse);
    btn?.classList.toggle('active', !willCollapse);
    if (panelId === 'inspectorSidebar') {
      $('btnFormatDrawer')?.classList.toggle('active', !willCollapse);
    }
    requestAnimationFrame(() => render.renderRulers());
  }

  function toggleFocusPanels() {
    const leftCollapsed = $('pagesSidebar')?.classList.contains('collapsed');
    const rightCollapsed = $('inspectorSidebar')?.classList.contains('collapsed');
    const shouldOpenBoth = Boolean(leftCollapsed && rightCollapsed);
    toggleSidebar('pagesSidebar', 'btnTogglePages', shouldOpenBoth);
    toggleSidebar('inspectorSidebar', 'btnToggleInspector', shouldOpenBoth);
  }

  function openInspectorTab(tabName = 'props') {
    if (tabName === 'layers') {
      $('layersModal')?.classList.remove('hidden');
      render.renderLayers();
      return;
    }
    if (tabName === 'page' && S.sel.length) {
      S.sel = [];
      S.tableSel = null;
      render.renderSelection();
      render.syncInspector(true);
    }
    toggleSidebar('inspectorSidebar', 'btnToggleInspector', true);
  }

  function cloneElementsWithOffset(sourceList, offsetX = 12, offsetY = 12, usedNames = null, radioUsedByGroup = null) {
    const gMap = {};
    const idMap = {};
    const names = usedNames || model.collectFieldNames();
    const rMap = radioUsedByGroup || new Map();

    const copies = sourceList.map((c) => {
      const n = JSON.parse(JSON.stringify(c));
      n.id = uid(n.type);
      idMap[c.id] = n.id;
      if (n.type === 'connector') {
        App.connector.moveBy(n, offsetX, offsetY);
      } else {
        n.x += offsetX;
        n.y += offsetY;
      }
      n.locked = false;

      if (n.type === 'table') {
        App.table?.cloneTableFieldNames?.(n, names);
      } else if (n.type === 'radio') {
        n.checked = false;
        let usedVals = rMap.get(n.fieldName);
        if (!usedVals) {
          usedVals = new Set();
          S.doc.pages.forEach((p) =>
            p.elements.forEach((x) => {
              if (x.type === 'radio' && x.fieldName === n.fieldName && x.radioValue) {
                usedVals.add(String(x.radioValue));
              }
            })
          );
          rMap.set(n.fieldName, usedVals);
        }
        n.radioValue = model.nextRadioValue(n.fieldName, n.radioValue, usedVals);
      } else if (n.fieldName) {
        n.fieldName = model.nextFieldName(n.fieldName, names);
      }

      if (n.groupId) n.groupId = gMap[n.groupId] || (gMap[n.groupId] = uid('grp'));
      return n;
    });
    App.connector?.remapAnchors?.(copies, idMap);
    return copies;
  }

  function copySel() {
    const els = selEls();
    if (!els.length) return;
    S.clipboard = JSON.parse(JSON.stringify(els));
    ctrlState.preferInternalPaste = true;
    toast(`${els.length} copiado(s).`);
  }

  function pasteSel() {
    if (!S.clipboard.length) return;
    render.closeInline();
    storage.snapshot();
    const pasted = cloneElementsWithOffset(S.clipboard, 12, 12);
    pg().elements.push(...pasted);
    S.sel = pasted.map((p) => p.id);
    render.renderAll();
  }

  function dupSel() {
    const els = selEls();
    if (!els.length) return;
    render.closeInline();
    storage.snapshot();
    const duped = cloneElementsWithOffset(els, 12, 12);
    pg().elements.push(...duped);
    S.sel = duped.map((d) => d.id);
    render.renderAll();
  }

  function delSel() {
    if (!S.sel.length) return;
    const removable = selEls().filter((e) => !e.locked);
    if (!removable.length) return toast('Elementos bloqueados não podem ser excluídos.', true);

    const remIds = new Set(removable.map((e) => e.id));
    if (S.cropId && remIds.has(S.cropId)) S.cropId = null;
    if (S.tableSel && remIds.has(S.tableSel.elId)) S.tableSel = null;
    render.closeInline();
    storage.snapshot();
    pg().elements = pg().elements.filter((e) => !remIds.has(e.id));
    S.sel = S.sel.filter((id) => !remIds.has(id));
    App.connector?.syncAll?.(pg());
    render.renderAll();
  }

  function groupSel() {
    const els = selEls().filter((e) => !e.locked);
    if (els.length < 2) return toast('Selecione ao menos 2 elementos desbloqueados para agrupar.', true);
    storage.snapshot();
    const gid = uid('grp');
    els.forEach((e) => { e.groupId = gid; });
    render.renderAll();
    toast('Agrupado!');
  }

  function ungroupSel() {
    const els = selEls().filter((e) => !e.locked && e.groupId);
    if (!els.length) return;
    storage.snapshot();
    els.forEach((e) => { e.groupId = ''; });
    render.renderAll();
    toast('Desagrupado!');
  }

  function reorderSel(dir) {
    if (!S.sel.length) return;
    storage.snapshot();
    const list = pg().elements;
    const mv = list.filter((e) => S.sel.includes(e.id));
    const rest = list.filter((e) => !S.sel.includes(e.id));
    if (dir === 'front') pg().elements = [...rest, ...mv];
    else if (dir === 'back') pg().elements = [...mv, ...rest];
    else if (dir === 'up') {
      for (let i = list.length - 2; i >= 0; i--) {
        if (S.sel.includes(list[i].id) && !S.sel.includes(list[i + 1].id)) {
          [list[i], list[i + 1]] = [list[i + 1], list[i]];
        }
      }
    } else if (dir === 'down') {
      for (let i = 1; i < list.length; i++) {
        if (S.sel.includes(list[i].id) && !S.sel.includes(list[i - 1].id)) {
          [list[i], list[i - 1]] = [list[i - 1], list[i]];
        }
      }
    }
    render.renderAll();
  }

  // =========================================================================
  // 2. PRODUTIVIDADE, ACROFORM, IMAGENS PRO E MODO APRESENTAÇÃO
  // =========================================================================
  function distributeSel(axis) {
    const els = selEls().filter((e) => !e.locked);
    if (els.length < 3) return toast('Selecione ao menos 3 elementos desbloqueados para distribuir.', true);

    storage.snapshot();
    const posKey = axis === 'h' ? 'x' : 'y';
    const sizeKey = axis === 'h' ? 'w' : 'h';
    const sorted = [...els].sort((a, b) => a[posKey] - b[posKey]);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const innerSpan = last[posKey] - (first[posKey] + first[sizeKey]);
    const middleSizes = sorted.slice(1, -1).reduce((sum, el) => sum + el[sizeKey], 0);
    const gap = (innerSpan - middleSizes) / (sorted.length - 1);

    let cursor = first[posKey] + first[sizeKey] + gap;
    for (let i = 1; i < sorted.length - 1; i++) {
      const el = sorted[i];
      if (el.type === 'connector') {
        const delta = cursor - el[posKey];
        App.connector.moveBy(el, axis === 'h' ? delta : 0, axis === 'v' ? delta : 0);
      } else {
        el[posKey] = cursor;
      }
      cursor += el[sizeKey] + gap;
    }
    App.connector?.syncAll?.(pg());

    render.renderAll();
    toast(axis === 'h' ? 'Distribuído horizontalmente!' : 'Distribuído verticalmente!');
  }

  function matchSizeSel(sizeKey) {
    const els = selEls().filter((e) => !e.locked);
    if (els.length < 2) return toast('Selecione ao menos 2 elementos desbloqueados para igualar o tamanho.', true);

    const firstSelId = S.sel.find((id) => els.some((e) => e.id === id));
    const ref = els.find((e) => e.id === firstSelId) || els[0];

    storage.snapshot();
    els.forEach((el) => { el[sizeKey] = ref[sizeKey]; });
    render.renderAll();
    toast(sizeKey === 'w' ? 'Largura igualada ao 1º elemento!' : 'Altura igualada ao 1º elemento!');
  }

  function getSelectionBoundsPt(els) {
    const bds = els.map(geom.getElWorldBounds);
    const minX = Math.min(...bds.map((b) => b.minX));
    const minY = Math.min(...bds.map((b) => b.minY));
    const maxX = Math.max(...bds.map((b) => b.maxX));
    const maxY = Math.max(...bds.map((b) => b.maxY));
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  function updateGridRepeatPreview() {
    const els = selEls();
    if (!els.length) return;

    const cols = clamp(Math.round(Number($('grCols')?.value) || 1), 1, 30);
    const rows = clamp(Math.round(Number($('grRows')?.value) || 1), 1, 50);
    const gapXmm = Number($('grGapX')?.value) || 0;
    const gapYmm = Number($('grGapY')?.value) || 0;

    const box = getSelectionBoundsPt(els);
    const totalCells = cols * rows;
    const newCopies = Math.max(0, totalCells - 1);
    const totalWpt = box.w * cols + gapXmm * CONST.MM_TO_PT * (cols - 1);
    const totalHpt = box.h * rows + gapYmm * CONST.MM_TO_PT * (rows - 1);

    const summary = $('grSummary');
    if (summary) {
      summary.textContent =
        newCopies === 0
          ? 'Defina mais de 1 linha ou 1 coluna para gerar cópias.'
          : `Criará ${newCopies} nova(s) cópia(s) (${cols} × ${rows} = ${totalCells} células • ${r1(totalWpt * CONST.PT_TO_MM)} × ${r1(totalHpt * CONST.PT_TO_MM)} mm).`;
    }

    const p = pg();
    const overflows = box.x + totalWpt > p.w + 0.5 || box.y + totalHpt > p.h + 0.5 || box.x + totalWpt < 0 || box.y + totalHpt < 0;
    $('grWarn')?.classList.toggle('hidden', !overflows);
  }

  function openGridRepeatModal() {
    const els = selEls();
    if (!els.length) return toast('Selecione ao menos 1 elemento para repetir em grade.', true);
    render.commitActiveControl();
    render.closeInline();
    updateGridRepeatPreview();
    $('gridRepeatModal')?.classList.remove('hidden');
    $('grCols')?.focus();
    $('grCols')?.select();
  }

  function applyGridRepeat() {
    const sourceEls = selEls();
    if (!sourceEls.length) return;

    const cols = clamp(Math.round(Number($('grCols')?.value) || 1), 1, 30);
    const rows = clamp(Math.round(Number($('grRows')?.value) || 1), 1, 50);
    if (cols * rows <= 1) return toast('Escolha pelo menos 2 colunas ou 2 linhas.', true);

    const gapXpt = (Number($('grGapX')?.value) || 0) * CONST.MM_TO_PT;
    const gapYpt = (Number($('grGapY')?.value) || 0) * CONST.MM_TO_PT;
    const order = $('grOrder')?.value || 'row';

    const box = getSelectionBoundsPt(sourceEls);
    const stepX = box.w + gapXpt;
    const stepY = box.h + gapYpt;

    const coords = [];
    if (order === 'col') {
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) if (c !== 0 || r !== 0) coords.push({ c, r });
      }
    } else {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) if (c !== 0 || r !== 0) coords.push({ c, r });
      }
    }

    storage.snapshot();
    const usedNames = model.collectFieldNames();
    const radioUsedByGroup = new Map();
    const created = [];

    for (const { c, r } of coords) {
      created.push(...cloneElementsWithOffset(sourceEls, c * stepX, r * stepY, usedNames, radioUsedByGroup));
    }

    pg().elements.push(...created);
    S.sel = [...sourceEls.map((e) => e.id), ...created.map((e) => e.id)];
    $('gridRepeatModal')?.classList.add('hidden');
    render.renderAll();
    toast(`Grade ${cols} × ${rows} gerada (${coords.length} cópia(s))!`);
  }

  function autoOrderTabFields() {
    const fields = pg().elements.filter((el) => el.visible !== false && utils.isAcroField(el));
    if (!fields.length) return toast('Nenhum campo interativo nesta página.', true);

    const byY = [...fields].sort((a, b) => a.y - b.y);
    const rows = [];
    for (const el of byY) {
      const lastRow = rows[rows.length - 1];
      if (lastRow && Math.abs(el.y - lastRow.baseY) <= 10) lastRow.items.push(el);
      else rows.push({ baseY: el.y, items: [el] });
    }

    storage.snapshot();
    let seq = 1;
    for (const row of rows) {
      row.items.sort((a, b) => a.x - b.x);
      for (const el of row.items) el.tabOrder = seq++;
    }

    S.tabOrderNext = seq;
    render.renderSelection();
    render.syncInspector(true);
    toast(`Ordem Tab aplicada a ${seq - 1} campo(s)!`);
  }

  function rotateImageDataUrl90(dataUrl) {
    return new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = im.naturalHeight || im.height || 1;
        c.height = im.naturalWidth || im.width || 1;
        const ctx = c.getContext('2d');
        ctx.translate(c.width, 0);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(im, 0, 0);
        resolve(c.toDataURL('image/jpeg', 0.92));
      };
      im.onerror = () => resolve('');
      im.src = dataUrl;
    });
  }

  async function rotatePageByIndex90(pageIndex = S.pageIdx) {
    const p = S.doc.pages[pageIndex];
    if (!p) return;
    render.commitActiveControl();
    render.closeInline();
    storage.snapshot();
    const oldW = p.w;
    const oldH = p.h;
    p.w = oldH;
    p.h = oldW;
    p.orientation = p.w > p.h ? 'landscape' : 'portrait';

    for (const el of p.elements) {
      if (el.type === 'connector') {
        const nx1 = oldH - el.y1;
        const ny1 = el.x1;
        const nx2 = oldH - el.y2;
        const ny2 = el.x2;
        el.x1 = nx1; el.y1 = ny1; el.x2 = nx2; el.y2 = ny2;
        App.connector.syncBounds(el);
      } else {
        const cx = el.x + el.w / 2;
        const cy = el.y + el.h / 2;
        const newCx = oldH - cy;
        const newCy = cx;
        el.x = newCx - el.w / 2;
        el.y = newCy - el.h / 2;
        el.rotation = (((Number(el.rotation) || 0) + 90) % 360 + 360) % 360;
      }
    }
    App.connector?.syncAll?.(p);

    if (p.guides) {
      const prevV = p.guides.v || [];
      const prevH = p.guides.h || [];
      p.guides = { v: prevH.map((y) => oldH - y), h: [...prevV] };
    }

    if (p.bgPdfId) p.bgPdfRotate = ((Number(p.bgPdfRotate) || 0) + 90) % 360;
    if (p.bgAssetId) {
      const src = model.resolveAsset(p.bgAssetId);
      if (src) {
        const rotatedUrl = await rotateImageDataUrl90(src);
        if (rotatedUrl) p.bgAssetId = model.registerAsset(rotatedUrl);
      }
    }

    render.renderAll();
    fitZoom();
    toast('Página girada 90°!');
  }

  function toggleBoolProp(prop, options = {}) {
    const { allowLocked = false } = options;
    const all = selEls();
    const targets = allowLocked ? all : all.filter((e) => !e.locked);
    if (!targets.length) {
      if (all.length) toast('Elemento bloqueado. Desbloqueie para editar.', true);
      return;
    }
    const nextVal = prop === 'visible'
      ? targets.every((e) => e.visible === false)
      : !targets.every((e) => !!e[prop]);

    render.mutateSel((el) => { el[prop] = nextVal; }, true, { allowLocked });
  }

  App._mod['controllers/selection-actions'] = {
    setTool,
    setZoom,
    stepZoom,
    fitZoom,
    toggleSidebar,
    toggleFocusPanels,
    openInspectorTab,
    cloneElementsWithOffset,
    copySel,
    pasteSel,
    dupSel,
    delSel,
    groupSel,
    ungroupSel,
    reorderSel,
    distributeSel,
    matchSizeSel,
    getSelectionBoundsPt,
    updateGridRepeatPreview,
    openGridRepeatModal,
    applyGridRepeat,
    autoOrderTabFields,
    rotateImageDataUrl90,
    rotatePageByIndex90,
    toggleBoolProp,
  };
})();
