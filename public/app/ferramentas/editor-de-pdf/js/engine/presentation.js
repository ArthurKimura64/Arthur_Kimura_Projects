(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { S, utils, model, render } = App;
  const { $, esc, clamp, normalizeHex } = utils;
  let presBarTimer = null;

  function renderSlide(direction = 0) {
    const p = S.doc.pages[S.present.idx] || S.doc.pages[0];
    const vp = $('presentViewport');
    const wrap = $('presentStageWrap');
    const stage = $('presentStage');
    if (!p || !vp || !wrap || !stage) return;
    const scale = Math.min(Math.max(120, vp.clientWidth - 40) / p.w, Math.max(120, vp.clientHeight - 40) / p.h);
    wrap.style.width = `${p.w * scale}px`;
    wrap.style.height = `${p.h * scale}px`;
    stage.style.width = `${p.w}px`;
    stage.style.height = `${p.h}px`;
    stage.style.transform = `scale(${scale})`;
    stage.style.backgroundColor = normalizeHex(p.bg, '#ffffff');
    const bgUrl = model.resolveAsset(p.bgAssetId);
    const bgHtml = bgUrl ? `<div style="position:absolute;inset:0;background:url('${esc(bgUrl)}') center/100% 100%;opacity:${p.bgOp ?? 1}"></div>` : '';
    const masters = model.getMasterElementsForPage ? model.getMasterElementsForPage(S.present.idx).map((m) => m.el) : [];
    const allVis = [...masters, ...p.elements.filter((e) => e.visible !== false)];
    stage.innerHTML = bgHtml + allVis.map((el) =>
      `<div style="position:absolute;left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;transform:rotate(${el.rotation || 0}deg);">${render.renderElInner(el, S.present.idx, 'pr')}</div>`
    ).join('');
    wrap.classList.remove('anim-fade', 'anim-slide-next', 'anim-slide-prev');
    if (direction !== 0 && S.present.transition !== 'none') {
      void wrap.offsetWidth;
      wrap.classList.add(S.present.transition === 'fade' ? 'anim-fade' : (direction > 0 ? 'anim-slide-next' : 'anim-slide-prev'));
    }
    if ($('presCounter')) $('presCounter').textContent = `${S.present.idx + 1} / ${S.doc.pages.length}`;
    if ($('presentNotesText')) $('presentNotesText').textContent = (p.notes || '').trim() || 'Nenhuma nota adicionada para este slide.';
    if ($('presPrev')) $('presPrev').disabled = S.present.idx <= 0;
    if ($('presNext')) $('presNext').disabled = S.present.idx >= S.doc.pages.length - 1;
  }

  function renderGrid() {
    const grid = $('presentGrid');
    if (!grid) return;
    grid.classList.toggle('hidden', !S.present.grid);
    $('presGridBtn')?.classList.toggle('active', S.present.grid);
    if (!S.present.grid) return;
    grid.innerHTML = '';
    S.doc.pages.forEach((p, idx) => {
      const sc = 204 / p.w;
      const bgUrl = model.resolveAsset(p.bgAssetId);
      const masters = model.getMasterElementsForPage ? model.getMasterElementsForPage(idx).map((m) => m.el) : [];
      const allVis = [...masters, ...p.elements.filter((e) => e.visible !== false)];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `present-thumb-card${idx === S.present.idx ? ' active' : ''}`;
      card.innerHTML = `<div class="present-thumb-box" style="height:${p.h * sc}px;background:${normalizeHex(p.bg, '#ffffff')}">${bgUrl ? `<div style="position:absolute;inset:0;background:url('${esc(bgUrl)}') center/100% 100%;opacity:${p.bgOp ?? 1}"></div>` : ''}<div style="width:${p.w}px;height:${p.h}px;transform:scale(${sc});transform-origin:top left;position:relative;pointer-events:none;">${allVis.map((el) => `<div style="position:absolute;left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;transform:rotate(${el.rotation || 0}deg);">${render.renderElInner(el, idx, 'pg')}</div>`).join('')}</div></div><span class="lbl">Slide ${idx + 1}${p.bookmarkTitle ? ` — ${esc(p.bookmarkTitle)}` : ''}</span>`;
      card.addEventListener('click', () => {
        S.present.idx = idx;
        S.present.grid = false;
        renderGrid();
        renderSlide(0);
      });
      grid.appendChild(card);
    });
  }

  function syncOverlays() {
    const ov = $('presentOverlay');
    const curtain = $('presentCurtain');
    const laser = $('presentLaser');
    ov?.classList.toggle('laser-active', S.present.laser && !S.present.grid);
    laser?.classList.toggle('hidden', !S.present.laser || S.present.grid);
    $('presLaserBtn')?.classList.toggle('active', S.present.laser);
    curtain?.classList.toggle('hidden', !S.present.curtain);
    curtain?.classList.toggle('white', S.present.curtain === 'white');
    $('presentNotesPanel')?.classList.toggle('hidden', !S.present.notes || S.present.grid || Boolean(S.present.curtain));
    $('presNotesBtn')?.classList.toggle('active', Boolean(S.present.notes));
  }

  function go(delta) {
    const next = clamp(S.present.idx + delta, 0, S.doc.pages.length - 1);
    if (next === S.present.idx) return;
    S.present.idx = next;
    S.present.curtain = '';
    syncOverlays();
    renderSlide(delta);
  }

  function start() {
    render.commitActiveControl();
    render.closeInline();
    render.hidePopovers();
    S.cropId = null;
    S.present.active = true;
    S.present.idx = S.pageIdx;
    S.present.curtain = '';
    S.present.grid = false;
    S.present.notes = false;
    const ov = $('presentOverlay');
    if (!ov) return;
    ov.classList.remove('hidden');
    syncOverlays();
    renderGrid();
    requestAnimationFrame(() => renderSlide(0));
    ov.requestFullscreen?.().catch(() => {});
  }

  function exit(skipRender = false) {
    clearTimeout(presBarTimer);
    if (!S.present.active) return;
    S.present.active = false;
    S.present.laser = false;
    S.present.curtain = '';
    S.present.grid = false;
    S.present.notes = false;
    $('presentOverlay')?.classList.add('hidden');
    syncOverlays();
    renderGrid();
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    S.pageIdx = clamp(S.present.idx, 0, S.doc.pages.length - 1);
    if (!skipRender) render.renderAll();
  }

  function handleKeyDown(e) {
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) {
      e.preventDefault(); if (!S.present.grid) go(1);
    } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) {
      e.preventDefault(); if (!S.present.grid) go(-1);
    } else if (e.key === 'Home') { e.preventDefault(); S.present.idx = 0; renderSlide(-1); }
    else if (e.key === 'End') { e.preventDefault(); S.present.idx = S.doc.pages.length - 1; renderSlide(1); }
    else if (e.key.toLowerCase() === 'l') { S.present.laser = !S.present.laser; syncOverlays(); }
    else if (e.key.toLowerCase() === 'b') { S.present.curtain = S.present.curtain === 'black' ? '' : 'black'; syncOverlays(); }
    else if (e.key.toLowerCase() === 'w') { S.present.curtain = S.present.curtain === 'white' ? '' : 'white'; syncOverlays(); }
    else if (e.key.toLowerCase() === 'n') { S.present.notes = !S.present.notes; syncOverlays(); }
    else if (e.key.toLowerCase() === 'g') { S.present.grid = !S.present.grid; syncOverlays(); renderGrid(); }
    else if (e.key === 'Escape') {
      e.preventDefault();
      if (S.present.grid) { S.present.grid = false; syncOverlays(); renderGrid(); }
      else if (S.present.curtain) { S.present.curtain = ''; syncOverlays(); }
      else exit();
    }
  }

  function bindEvents(signal) {
    const opts = signal ? { signal } : undefined;
    const on = (id, ev, fn) => $(id)?.addEventListener(ev, fn, opts);
    on('presPrev', 'click', (e) => { e.stopPropagation(); go(-1); });
    on('presNext', 'click', (e) => { e.stopPropagation(); go(1); });
    on('presExit', 'click', (e) => { e.stopPropagation(); exit(); });
    on('presTransition', 'change', (e) => { S.present.transition = e.target.value; });
    on('presLaserBtn', 'click', (e) => { e.stopPropagation(); S.present.laser = !S.present.laser; syncOverlays(); });
    on('presBlackBtn', 'click', (e) => { e.stopPropagation(); S.present.curtain = S.present.curtain === 'black' ? '' : 'black'; syncOverlays(); });
    on('presNotesBtn', 'click', (e) => { e.stopPropagation(); S.present.notes = !S.present.notes; syncOverlays(); });
    on('presGridBtn', 'click', (e) => { e.stopPropagation(); S.present.grid = !S.present.grid; syncOverlays(); renderGrid(); });
    $('presentViewport')?.addEventListener('click', () => {
      if (S.present.curtain) { S.present.curtain = ''; syncOverlays(); return; }
      go(1);
    }, opts);
    $('presentOverlay')?.addEventListener('pointermove', (e) => {
      if (!S.present.active) return;
      const ov = $('presentOverlay');
      ov.classList.add('bar-visible');
      clearTimeout(presBarTimer);
      presBarTimer = setTimeout(() => ov.classList.remove('bar-visible'), 1800);
      if (S.present.laser && $('presentLaser')) $('presentLaser').style.transform = `translate(${e.clientX - 7}px, ${e.clientY - 7}px)`;
    }, opts);
    document.addEventListener('fullscreenchange', () => {
      if (S.present.active && !document.fullscreenElement) exit();
    }, opts);
  }

  App.presentation = { start, exit, renderSlide, handleKeyDown, bindEvents };
})();
