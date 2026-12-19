(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { ICONS, colorForGroup, elLabel, renderElInner, updateElDom } = App._mod['render/element-renderer'];
  const { closeInline } = App._mod['render/inline-editor'];
  const { renderSelection, updateStatusBar } = App._mod['render/stage-renderer'];
  const { S, pg, utils, model, storage } = App;
  const { $, esc, clamp, uid, isAcroField, normalizeHex, toast } = utils;

  let draggedPageIdx = -1;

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

  function computeMastersSignature() {
    const parts = [];
    (S.doc.pages || []).forEach((page, idx) => {
      for (const el of page.elements || []) {
        if (el.visible !== false && el.repeatAllPages && !isAcroField(el)) {
          parts.push(`${idx}:${JSON.stringify(el)}`);
        }
      }
    });
    return parts.join('|');
  }

  function pageThumbSignature(p, pageIdx, masterSig) {
    return `${pageIdx}|${S.doc.pages.length}|${p.w}|${p.h}|${p.bg}|${p.bgAssetId}|${p.bgOp ?? 1}|${S.prefs.showBadges ? 1 : 0}|${S.csvMerge?.previewRowIdx ?? -1}|${masterSig}|${JSON.stringify(p.elements)}`;
  }

  function ensurePagesListDelegation(list) {
    if (!list || list.dataset.spDelegated === '1') return;
    list.dataset.spDelegated = '1';

    list.addEventListener('click', (e) => {
      const card = e.target.closest('.page-card');
      if (!card || !list.contains(card)) return;
      const idx = Number(card.dataset.pageIdx);
      if (!Number.isInteger(idx) || idx < 0 || idx >= S.doc.pages.length) return;

      App.render.commitActiveControl();
      closeInline();

      if (e.target.closest('[data-pg-dup]')) {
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
        App.render.renderAll();
        return;
      }

      if (e.target.closest('[data-pg-del]')) {
        if (S.doc.pages.length <= 1) return toast('Mínimo de 1 página.', true);
        storage.snapshot();
        S.doc.pages.splice(idx, 1);
        S.pageIdx = clamp(S.pageIdx, 0, S.doc.pages.length - 1);
        S.sel = [];
        S.cropId = null;
        App.render.renderAll();
        return;
      }

      if (S.pageIdx !== idx || S.sel.length) {
        S.pageIdx = idx;
        S.sel = [];
        S.cropId = null;
        if (S.pdfTextEdit?.active && S.pdfTextEdit.pageIdx !== idx) {
          S.pdfTextEdit = { active: false, pageIdx: -1, source: 'pdf', blocks: [], fullText: '' };
        }
        App.render.renderAll();
      }
    });

    list.addEventListener('dragstart', (e) => {
      const card = e.target.closest('.page-card');
      if (!card || !list.contains(card)) return;
      const idx = Number(card.dataset.pageIdx);
      if (!Number.isInteger(idx)) return;
      draggedPageIdx = idx;
      card.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', 'page-reorder');
    });

    list.addEventListener('dragend', () => {
      draggedPageIdx = -1;
      for (const c of list.querySelectorAll('.page-card')) {
        c.classList.remove('dragging', 'drag-over-top', 'drag-over-bottom');
      }
    });

    list.addEventListener('dragover', (e) => {
      const card = e.target.closest('.page-card');
      if (!card || draggedPageIdx === -1) return;
      const idx = Number(card.dataset.pageIdx);
      if (draggedPageIdx === idx) return;
      e.preventDefault();
      const rect = card.getBoundingClientRect();
      const isTop = e.clientY < rect.top + rect.height / 2;
      card.classList.toggle('drag-over-top', isTop);
      card.classList.toggle('drag-over-bottom', !isTop);
    });

    list.addEventListener('dragleave', (e) => {
      const card = e.target.closest('.page-card');
      if (!card || card.contains(e.relatedTarget)) return;
      card.classList.remove('drag-over-top', 'drag-over-bottom');
    });

    list.addEventListener('drop', (e) => {
      const card = e.target.closest('.page-card');
      if (!card || draggedPageIdx === -1) return;
      const idx = Number(card.dataset.pageIdx);
      if (draggedPageIdx === idx) return;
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
      App.render.renderAll();
      toast(`Página movida para a posição ${insertAt + 1}.`);
    });
  }

  function updateActivePageThumb() {
    const p = pg();
    const card = $('pagesList')?.querySelector(`.page-card[data-page-idx="${S.pageIdx}"]`);
    const thumb = card?.querySelector('.page-thumb');
    if (!card || !thumb) {
      renderPagesSidebar();
      return;
    }
    const sc = THUMB_W / p.w;
    thumb.style.height = `${p.h * sc}px`;
    thumb.style.background = normalizeHex(p.bg, '#ffffff');
    thumb.innerHTML = buildPageThumbHtml(p, S.pageIdx);
    card.dataset.thumbSig = pageThumbSignature(p, S.pageIdx, computeMastersSignature());
  }

  function scheduleThumbRender() {
    clearTimeout(S.thumbTimer);
    S.thumbTimer = setTimeout(updateActivePageThumb, 180);
  }

  function renderPagesSidebar(forceFull = false) {
    const list = $('pagesList');
    if (!list) return;
    ensurePagesListDelegation(list);

    const totalPages = S.doc.pages.length;
    if ($('pagesCount')) $('pagesCount').textContent = String(totalPages);

    const masterSig = computeMastersSignature();
    const existingById = new Map();
    for (const child of Array.from(list.children)) {
      if (child.dataset?.pageId) existingById.set(child.dataset.pageId, child);
    }

    const orderedCards = [];

    S.doc.pages.forEach((p, idx) => {
      const sc = THUMB_W / p.w;
      const sig = pageThumbSignature(p, idx, masterSig);
      let card = existingById.get(p.id);

      if (card) {
        existingById.delete(p.id);
        card.classList.toggle('active', idx === S.pageIdx);
        card.dataset.pageIdx = String(idx);
        const numEl = card.querySelector('.gs-slide-num');
        if (numEl && numEl.textContent !== String(idx + 1)) numEl.textContent = String(idx + 1);
        const dupBtn = card.querySelector('[data-pg-dup]');
        if (dupBtn) dupBtn.dataset.pgDup = String(idx);
        const delBtn = card.querySelector('[data-pg-del]');
        if (delBtn) delBtn.dataset.pgDel = String(idx);

        if (forceFull || card.dataset.thumbSig !== sig) {
          const thumb = card.querySelector('.page-thumb');
          if (thumb) {
            thumb.style.height = `${p.h * sc}px`;
            thumb.style.background = normalizeHex(p.bg, '#ffffff');
            thumb.innerHTML = buildPageThumbHtml(p, idx);
          }
          card.dataset.thumbSig = sig;
        }
      } else {
        card = document.createElement('div');
        card.className = `page-card${idx === S.pageIdx ? ' active' : ''}`;
        card.dataset.pageId = p.id;
        card.dataset.pageIdx = String(idx);
        card.dataset.thumbSig = sig;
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
      }

      orderedCards.push(card);
    });

    for (const staleCard of existingById.values()) staleCard.remove();

    orderedCards.forEach((card, index) => {
      const currentAtSlot = list.children[index];
      if (currentAtSlot !== card) list.insertBefore(card, currentAtSlot || null);
    });

    const mv = $('layMovePage');
    if (mv && mv.dataset.pageCount !== String(totalPages)) {
      mv.dataset.pageCount = String(totalPages);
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
          App.render.renderAll();
          return;
        }
        if (e.target.closest('[data-g-del]')) {
          if (S.doc.pages.length <= 1) return toast('Mínimo de 1 página.', true);
          storage.snapshot();
          S.doc.pages.splice(idx, 1);
          S.pageIdx = clamp(S.pageIdx, 0, S.doc.pages.length - 1);
          S.sel = [];
          App.render.renderAll();
          return;
        }
        S.pageIdx = idx;
        S.sel = [];
        App.render.renderAll();
      });

      card.addEventListener('dblclick', (e) => {
        if (e.target.closest('button')) return;
        S.pageIdx = idx;
        S.pageGridView = false;
        S.sel = [];
        App.render.renderAll();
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
        App.render.renderAll();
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
      App.render.syncInspector(true);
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

  function ensureLayersListDelegation(list) {
    if (!list || list.dataset.spDelegated === '1') return;
    list.dataset.spDelegated = '1';

    list.addEventListener('dblclick', (e) => {
      const nameSpan = e.target.closest('.layer-name');
      const row = nameSpan?.closest('.layer-item');
      if (!row || !list.contains(row)) return;
      const el = pg().elements.find((x) => x.id === row.dataset.elId);
      if (!el) return;
      e.stopPropagation();
      startLayerRename(row, nameSpan, el);
    });

    list.addEventListener('click', (e) => {
      const row = e.target.closest('.layer-item');
      if (!row || !list.contains(row)) return;
      const els = pg().elements;
      const elId = row.dataset.elId;
      const i = els.findIndex((x) => x.id === elId);
      if (i === -1) return;
      const el = els[i];

      App.render.commitActiveControl();
      closeInline();

      if (e.target.closest('[data-lvis]')) {
        storage.snapshot();
        el.visible = el.visible === false;
        App.render.renderAll();
        return;
      }
      if (e.target.closest('[data-llock]')) {
        storage.snapshot();
        el.locked = !el.locked;
        App.render.renderAll();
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
      App.render.syncInspector(true);
      renderLayers();
    });

    list.addEventListener('dragstart', (e) => {
      const row = e.target.closest('.layer-item');
      if (!row || !list.contains(row)) return;
      const elId = row.dataset.elId;
      if (!elId) return;
      if (!S.sel.includes(elId)) S.sel = [elId];
      e.dataTransfer.setData('text/plain', 'layers');
    });

    list.addEventListener('dragover', (e) => {
      if (draggedPageIdx !== -1) return;
      const row = e.target.closest('.layer-item');
      if (!row || !list.contains(row)) return;
      e.preventDefault();
      const rect = row.getBoundingClientRect();
      const isTopHalf = e.clientY < rect.top + rect.height / 2;
      row.classList.toggle('drag-over-top', isTopHalf);
      row.classList.toggle('drag-over-bottom', !isTopHalf);
    });

    list.addEventListener('dragleave', (e) => {
      const row = e.target.closest('.layer-item');
      if (!row || row.contains(e.relatedTarget)) return;
      row.classList.remove('drag-over-top', 'drag-over-bottom');
    });

    list.addEventListener('drop', (e) => {
      if (draggedPageIdx !== -1) return;
      const row = e.target.closest('.layer-item');
      if (!row || !list.contains(row)) return;
      e.preventDefault();
      const dropAbove = row.classList.contains('drag-over-top');
      row.classList.remove('drag-over-top', 'drag-over-bottom');
      const elId = row.dataset.elId;
      if (!elId || S.sel.includes(elId)) return;

      storage.snapshot();
      const curEls = pg().elements;
      const moving = curEls.filter((x) => S.sel.includes(x.id));
      const rest = curEls.filter((x) => !S.sel.includes(x.id));
      const targetIdx = rest.findIndex((x) => x.id === elId);
      if (targetIdx === -1) return;

      rest.splice(dropAbove ? targetIdx + 1 : targetIdx, 0, ...moving);
      pg().elements = rest;
      App.render.renderAll();
    });
  }

  function renderLayers() {
    const modal = $('layersModal');
    if (modal && modal.classList.contains('hidden')) return;
    const list = $('layersList');
    if (!list) return;
    ensureLayersListDelegation(list);

    const els = pg().elements;
    const query = ($('laySearch')?.value || '').trim().toLowerCase();

    if (!els.length) {
      list.innerHTML = '<div class="lbl" style="text-align:center;padding:12px">Sem camadas</div>';
      return;
    }

    const selSet = new Set(S.sel);
    const rowsHtml = [];

    for (let i = els.length - 1; i >= 0; i--) {
      const el = els[i];
      const label = elLabel(el);
      const searchable = `${label} ${el.fieldName || ''} ${el.type}`.toLowerCase();
      if (query && !searchable.includes(query)) continue;

      const isSel = selSet.has(el.id);
      const groupBar = el.groupId
        ? `<span class="layer-group-bar" style="background:${colorForGroup(el.groupId)}" title="Elemento agrupado"></span>`
        : '';
      const masterTag = el.repeatAllPages ? '<span class="master-tag" title="Repetido em todas as páginas">Mestre</span>' : '';

      rowsHtml.push(`
        <div class="layer-item${isSel ? ' is-sel' : ''}" data-el-id="${esc(el.id)}" draggable="true">
          <input type="checkbox" ${isSel ? 'checked' : ''} data-lchk="${esc(el.id)}" aria-label="Selecionar camada" />
          ${groupBar}
          <span class="layer-name" title="Duplo clique para renomear">${esc(label)}</span>
          ${masterTag}
          <button type="button" class="btn btn-ic" style="height:22px;width:22px" data-lvis="${esc(el.id)}" title="Visibilidade" aria-label="Visibilidade">${el.visible === false ? ICONS.eyeOff : ICONS.eye}</button>
          <button type="button" class="btn btn-ic" style="height:22px;width:22px" data-llock="${esc(el.id)}" title="Bloqueio" aria-label="Bloqueio">${el.locked ? ICONS.lock : ICONS.unlock}</button>
        </div>`);
    }

    list.innerHTML = rowsHtml.length
      ? rowsHtml.join('')
      : '<div class="lbl" style="text-align:center;padding:12px">Nenhuma camada encontrada</div>';
  }

  App._mod['render/sidebar-renderer'] = {
    buildPageThumbHtml,
    updateActivePageThumb,
    scheduleThumbRender,
    renderPagesSidebar,
    renderPageGrid,
    syncSpeakerNotes,
    renderLayers,
  };
})();
