(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { CONST, utils, model, render } = App;
  const { $, clamp, normalizeHex } = utils;

  const NONE_BUTTON_MAP = {
    tbFill: 'tbFillNone', tbBorder: 'tbBorderNone', tbHighlight: 'tbHighlightNone',
    pFill: 'pFillNone', pStroke: 'pStrokeNone', pHighlight: 'pHighlightNone',
    ftHighlight: 'ftHighlightNone', pCellBg: 'pCellBgClear', pCellColor: 'pCellColorClear',
  };

  function hexToHsv(hex) {
    const c = normalizeHex(hex, '#000000').slice(1);
    const r = parseInt(c.slice(0, 2), 16) / 255;
    const g = parseInt(c.slice(2, 4), 16) / 255;
    const b = parseInt(c.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (max === g) h = ((b - r) / d + 2) * 60;
      else h = ((r - g) / d + 4) * 60;
    }
    return { h: Math.round(h) % 360, s: max === 0 ? 0 : d / max, v: max };
  }

  function hsvToHex(h, s, v) {
    h = ((h % 360) + 360) % 360;
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    const to2 = (n) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
    return `#${to2(r)}${to2(g)}${to2(b)}`;
  }

  function init(signal) {
    const evOpts = signal ? { signal } : undefined;
    $('colorPop')?.remove();
    const pop = document.createElement('div');
    pop.id = 'colorPop';
    pop.className = 'popover color-pop hidden';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Seletor de cor');
    pop.innerHTML = `
      <div class="cp-visor-wrap"><canvas id="cpVisor" class="cp-visor" width="226" height="124"></canvas></div>
      <input id="cpHue" type="range" min="0" max="359" value="220" class="cp-hue" aria-label="Matiz da cor">
      <div class="cp-hex-row"><div id="cpPreview" class="cp-preview"></div><input id="cpHex" type="text" class="inp cp-hex-inp" maxlength="9" placeholder="#000000" aria-label="Código hexadecimal"><button id="cpNone" type="button" class="btn btn-o hidden" title="Deixar transparente">Sem cor</button></div>
      <div class="fld"><span class="lbl">Paleta padrão</span><div id="cpStdPalette" class="palette"></div></div>
      <div id="cpDocWrap" class="fld hidden"><span class="lbl">Cores no documento</span><div id="cpDocPalette" class="palette"></div></div>`;
    ($('slidepdfRoot') || document.body).appendChild(pop);
    const visor = $('cpVisor');
    const ctx = visor.getContext('2d');
    const hueInp = $('cpHue');
    const preview = $('cpPreview');
    const hexInp = $('cpHex');
    const noneBtn = $('cpNone');
    const stdPal = $('cpStdPalette');
    const docWrap = $('cpDocWrap');
    const docPal = $('cpDocPalette');
    let activeInput = null;
    let curH = 220, curS = 0.8, curV = 0.9;

    const drawVisor = () => {
      const w = visor.width, h = visor.height;
      ctx.fillStyle = `hsl(${curH}, 100%, 50%)`; ctx.fillRect(0, 0, w, h);
      const white = ctx.createLinearGradient(0, 0, w, 0);
      white.addColorStop(0, 'rgba(255,255,255,1)'); white.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = white; ctx.fillRect(0, 0, w, h);
      const black = ctx.createLinearGradient(0, 0, 0, h);
      black.addColorStop(0, 'rgba(0,0,0,0)'); black.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.fillStyle = black; ctx.fillRect(0, 0, w, h);
      const px = clamp(curS * w, 0, w), py = clamp((1 - curV) * h, 0, h);
      ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.arc(px, py, 4.5, 0, Math.PI * 2); ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1.2; ctx.stroke();
    };

    const refreshDocPalette = () => {
      const colors = model.collectDocumentColors ? model.collectDocumentColors() : [];
      docWrap.classList.toggle('hidden', colors.length === 0);
      docPal.innerHTML = colors.map((c) => `<button type="button" class="swatch" style="background:${c}" data-cp-col="${c}" title="${c}" aria-label="Cor do documento ${c}"></button>`).join('');
    };

    const applyColor = (raw, syncText = true, syncHsv = true) => {
      if (!activeInput) return;
      const valid = normalizeHex(raw, '');
      if (!valid) return;
      if (syncHsv) {
        const hsv = hexToHsv(valid);
        if (hsv.s > 0.001) curH = hsv.h;
        curS = hsv.s; curV = hsv.v;
        hueInp.value = String(curH); drawVisor();
      }
      preview.style.background = valid;
      if (syncText || document.activeElement !== hexInp) hexInp.value = valid.toUpperCase();
      activeInput.value = valid;
      activeInput.dispatchEvent(new Event('input', { bubbles: true }));
      refreshDocPalette();
    };

    const pick = (x, y) => {
      const rect = visor.getBoundingClientRect();
      curS = clamp((x - rect.left) / rect.width, 0, 1);
      curV = clamp(1 - (y - rect.top) / rect.height, 0, 1);
      drawVisor();
      applyColor(hsvToHex(curH, curS, curV), true, false);
    };

    stdPal.innerHTML = CONST.PALETTE.map((c) => `<button type="button" class="swatch" style="background:${c}" data-cp-col="${c}" title="${c}" aria-label="Cor ${c}"></button>`).join('');

    const openForInput = (target) => {
      const same = !pop.classList.contains('hidden') && activeInput === target;
      render.hidePopovers();
      if (same) { activeInput = null; return; }
      activeInput = target;
      const cur = normalizeHex(target.value, '#000000');
      const hsv = hexToHsv(cur);
      curH = hsv.s > 0.001 ? hsv.h : curH;
      curS = hsv.s; curV = hsv.v;
      hueInp.value = String(curH); preview.style.background = cur; hexInp.value = cur.toUpperCase();
      drawVisor(); noneBtn.classList.toggle('hidden', !NONE_BUTTON_MAP[target.id]); refreshDocPalette();
      pop.classList.remove('hidden');
      const r = target.getBoundingClientRect();
      const pw = pop.offsetWidth || 244, ph = pop.offsetHeight || 290;
      pop.style.left = `${clamp(r.left, 8, window.innerWidth - pw - 8)}px`;
      pop.style.top = `${r.bottom + 6 + ph <= window.innerHeight ? r.bottom + 6 : Math.max(8, r.top - ph - 6)}px`;
    };

    pop.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.addEventListener('pointerdown', (e) => {
      if (pop.classList.contains('hidden')) return;
      if (e.target.closest?.('#colorPop, input[type="color"].col-btn, .gs-color-btn')) return;
      pop.classList.add('hidden'); activeInput = null;
    }, evOpts);
    document.addEventListener('click', (e) => {
      const input = e.target.closest?.('input[type="color"].col-btn');
      if (!input) return;
      e.preventDefault(); e.stopPropagation(); openForInput(input);
    }, signal ? { capture: true, signal } : true);
    visor.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { visor.setPointerCapture?.(e.pointerId); } catch {}
      pick(e.clientX, e.clientY);
      const move = (m) => { if (m.pointerId === e.pointerId) pick(m.clientX, m.clientY); };
      const up = (u) => {
        if (u.pointerId !== e.pointerId) return;
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
    hueInp.addEventListener('input', (e) => {
      curH = Number(e.target.value) || 0; drawVisor(); applyColor(hsvToHex(curH, curS, curV), true, false);
    });
    hexInp.addEventListener('input', (e) => {
      const raw = e.target.value.trim();
      const hex = raw.startsWith('#') ? raw : `#${raw}`;
      if (/^#[0-9a-f]{6}$/i.test(hex)) applyColor(hex, false, true);
    });
    hexInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const raw = hexInp.value.trim();
        const hex = raw.startsWith('#') ? raw : `#${raw}`;
        const normalized = normalizeHex(hex, '');
        if (normalized) applyColor(normalized, true, true);
        pop.classList.add('hidden');
        activeInput = null;
      } else if (e.key === 'Escape') {
        e.preventDefault();
        pop.classList.add('hidden');
        activeInput = null;
      }
      e.stopPropagation();
    });
    pop.addEventListener('click', (e) => {
      const swatch = e.target.closest('[data-cp-col]');
      if (swatch) applyColor(swatch.dataset.cpCol, true, true);
    });
    noneBtn.addEventListener('click', () => {
      const mapped = activeInput ? NONE_BUTTON_MAP[activeInput.id] : null;
      if (mapped) $(mapped)?.click();
      pop.classList.add('hidden'); activeInput = null;
    });
  }

  App.colorPicker = { init };
})();
