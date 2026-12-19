(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { CONST, S, utils, storage } = App;
  const { $, esc, sanitizeFontName, toast } = utils;

  const registeredFaces = new Map();
  const fallbackRegularFaces = new Map();

  function trackFontFace(family, ff) {
    if (!registeredFaces.has(family)) registeredFaces.set(family, new Set());
    registeredFaces.get(family).add(ff);
  }

  function removeFallbackRegularFace(family) {
    const fb = fallbackRegularFaces.get(family);
    if (!fb) return;
    try { document.fonts?.delete(fb); } catch {}
    registeredFaces.get(family)?.delete(fb);
    fallbackRegularFaces.delete(family);
  }

  function unregisterBrowserFont(family) {
    removeFallbackRegularFace(family);
    const faces = registeredFaces.get(family);
    if (faces && document.fonts) {
      for (const ff of faces) {
        try { document.fonts.delete(ff); } catch {}
      }
      registeredFaces.delete(family);
    }
    document.querySelectorAll('link[data-gf-family]').forEach((lnk) => {
      if (lnk.dataset.gfFamily === family) lnk.remove();
    });
    S.gfCssLoaded.delete(family);
  }

  function clearBrowserFonts() {
    for (const family of Array.from(registeredFaces.keys())) {
      unregisterBrowserFont(family);
    }
    document.querySelectorAll('link[data-gf-family]').forEach((lnk) => lnk.remove());
  }

  // =========================================================================
  // 1. CONVERSOR WOFF -> SFNT
  // =========================================================================
  function woffToSfnt(woff) {
    if (!woff || woff.byteLength < 44) return woff;
    const dv = new DataView(woff.buffer, woff.byteOffset, woff.byteLength);
    if (dv.getUint32(0) !== 0x774F4646) return woff;

    const flavor = dv.getUint32(4);
    const numTables = dv.getUint16(12);
    const tables = [];

    for (let i = 0; i < numTables; i++) {
      const p = 44 + i * 20;
      if (p + 20 > woff.byteLength) return null;

      const tag = dv.getUint32(p);
      const offset = dv.getUint32(p + 4);
      const compLen = dv.getUint32(p + 8);
      const origLen = dv.getUint32(p + 12);
      const origSum = dv.getUint32(p + 16);

      if (offset + compLen > woff.byteLength) return null;
      const slice = woff.subarray(offset, offset + compLen);

      let data = slice;
      if (compLen < origLen) {
        if (!window.pako || typeof window.pako.inflate !== 'function') return null;
        try { data = window.pako.inflate(slice); } catch { return null; }
      }
      tables.push({ tag, data, origSum });
    }

    tables.sort((a, b) => a.tag - b.tag);

    let outLen = 12 + numTables * 16;
    tables.forEach((t) => { outLen += (t.data.length + 3) & ~3; });

    const out = new Uint8Array(outLen);
    const odw = new DataView(out.buffer);
    odw.setUint32(0, flavor);
    odw.setUint16(4, numTables);

    let maxPow = 1;
    let entrySel = 0;
    while (maxPow * 2 <= numTables) { maxPow *= 2; entrySel++; }
    odw.setUint16(6, maxPow * 16);
    odw.setUint16(8, entrySel);
    odw.setUint16(10, numTables * 16 - maxPow * 16);

    let dataOff = 12 + numTables * 16;
    tables.forEach((t, i) => {
      const rec = 12 + i * 16;
      odw.setUint32(rec, t.tag);
      odw.setUint32(rec + 4, t.origSum);
      odw.setUint32(rec + 8, dataOff);
      odw.setUint32(rec + 12, t.data.length);
      out.set(t.data, dataOff);
      dataOff += (t.data.length + 3) & ~3;
    });

    return out;
  }

  // =========================================================================
  // 2. REGISTRO NO NAVEGADOR E CARREGAMENTO (LOCAIS + GOOGLE FONTS)
  // =========================================================================
  async function registerBrowserFont(family, weight, style, bytes, { allowRegularFallback = false } = {}) {
    if (!window.FontFace || !document.fonts || !bytes) return;
    try {
      const safeFam = sanitizeFontName(family);
      const weightStr = String(weight);

      if (weightStr === '400' && style === 'normal') {
        removeFallbackRegularFace(safeFam);
      }

      const ff = new FontFace(safeFam, bytes.slice(0), { weight: weightStr, style });
      await ff.load();
      document.fonts.add(ff);
      trackFontFace(safeFam, ff);

      if (allowRegularFallback && weightStr !== '400' && style === 'normal') {
        const hasRegular = (S.localFonts[safeFam] || []).some(
          (v) => String(v.weight) === '400' && v.style === 'normal'
        );
        if (!hasRegular && !fallbackRegularFaces.has(safeFam)) {
          const fb = new FontFace(safeFam, bytes.slice(0), { weight: '400', style: 'normal' });
          await fb.load();
          document.fonts.add(fb);
          trackFontFace(safeFam, fb);
          fallbackRegularFaces.set(safeFam, fb);
        }
      }
    } catch {}
  }

  function loadGoogleFontCss(rawFamily) {
    const family = sanitizeFontName(rawFamily, '');
    if (
      !family ||
      CONST.STD_FONTS.includes(family) ||
      S.localFonts[family] ||
      S.gfCssLoaded.has(family) ||
      CONST.COMM_ALTS[family.toLowerCase()]
    ) {
      return;
    }

    S.gfCssLoaded.add(family);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.dataset.gfFamily = family;
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:ital,wght@0,400;0,700;1,400;1,700&display=swap`;
    link.onload = () => {
      if (document.fonts) {
        document.fonts.load(`16px '${family}'`).then(() => {
          App.render?.renderStage?.();
          App.render?.scheduleThumbRender?.();
        });
      }
    };
    link.onerror = () => {
      const fb = document.createElement('link');
      fb.rel = 'stylesheet';
      fb.dataset.gfFamily = family;
      fb.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@400;700&display=swap`;
      document.head.appendChild(fb);
    };
    document.head.appendChild(link);
  }

  async function fetchGoogleFontBytes(rawFamily, weight = 400, style = 'normal') {
    const family = sanitizeFontName(rawFamily, '');
    if (!family) return null;

    const key = `${family}::${weight}::${style}`;
    if (S.gfCache[key]) return S.gfCache[key];
    if (S.localFonts[family] || CONST.COMM_ALTS[family.toLowerCase()]) return null;

    try {
      const slug = family.toLowerCase().replace(/\s+/g, '-');
      if (!S.gfMeta[slug]) {
        const r = await fetch(`https://cdn.jsdelivr.net/npm/@fontsource/${slug}/metadata.json`);
        if (!r.ok) return null;
        S.gfMeta[slug] = await r.json();
      }
      const m = S.gfMeta[slug];
      const weights = m.weights || [400];
      const styles = m.styles || ['normal'];
      const subsets = m.subsets || ['latin'];

      const tw = weights.includes(weight) ? weight : (weights.includes(400) ? 400 : (weights[0] || 400));
      const ts = styles.includes(style) ? style : 'normal';
      const sub = subsets.includes('latin') ? 'latin' : (subsets[0] || 'latin');

      const res = await fetch(`https://cdn.jsdelivr.net/npm/@fontsource/${slug}/files/${slug}-${sub}-${tw}-${ts}.woff`);
      if (!res.ok) return null;

      if (!window.pako) await window.__SLIDEPDF_LOAD_VENDOR_LIBS__?.();
      const sfnt = woffToSfnt(new Uint8Array(await res.arrayBuffer()));
      if (!sfnt) return null;

      S.gfCache[key] = sfnt;
      await registerBrowserFont(family, tw, ts, sfnt);
      await storage.idbOp('gf', 'readwrite', (st) => st.put({ key, bytes: sfnt }));
      return sfnt;
    } catch {
      return null;
    }
  }

  function parseLocalFontFilename(filename) {
    const base = filename.replace(/\.(ttf|otf|woff)$/i, '').trim();
    const styleTokens = /(?:[-_ ]+(?:regular|bold|italic|oblique|medium|light|extralight|ultralight|semibold|demibold|extrabold|ultrabold|black|heavy|thin|book|roman|condensed|narrow|100|200|300|400|500|600|700|800|900))+$/i;
    const match = base.match(styleTokens);
    const suffix = (match ? match[0] : '').toLowerCase();

    const weight = /(bold|semibold|demibold|extrabold|ultrabold|black|heavy|600|700|800|900)/.test(suffix) ? 700 : 400;
    const style = /(italic|oblique)/.test(suffix) ? 'italic' : 'normal';
    const rawFamily = match ? base.slice(0, match.index).trim() : base;
    const family = sanitizeFontName(rawFamily || base, 'FonteLocal');

    return { family, weight, style };
  }

  async function importLocalFonts(files) {
    let count = 0;
    let failed = 0;

    const fileList = Array.from(files || []);
    if (!window.pako && fileList.some((f) => /\.woff$/i.test(f.name))) {
      try { await window.__SLIDEPDF_LOAD_VENDOR_LIBS__?.(); } catch {}
    }

    for (const f of fileList) {
      if (!/\.(ttf|otf|woff)$/i.test(f.name)) continue;
      const rawBytes = new Uint8Array(await f.arrayBuffer());
      const sfnt = woffToSfnt(rawBytes);
      if (!sfnt) { failed++; continue; }

      const { family, weight, style } = parseLocalFontFilename(f.name);
      S.localFonts[family] = (S.localFonts[family] || []).filter(
        (v) => !(v.weight === weight && v.style === style)
      );

      const item = { id: `${family}::${weight}::${style}`, family, weight, style, bytes: sfnt, name: f.name };
      S.localFonts[family].push(item);
      await registerBrowserFont(family, weight, style, sfnt, { allowRegularFallback: true });
      await storage.idbOp('local', 'readwrite', (st) => st.put(item));
      count++;
    }

    if (count) {
      refreshFontSelects();
      renderFontsModal();
      App.render?.renderStage?.();
      App.render?.scheduleThumbRender?.();
      toast(
        failed
          ? `${count} fonte(s) importada(s), ${failed} falhou (WOFF sem pako ou corrompido).`
          : `${count} fonte(s) local(is) importada(s)!`,
        failed > 0
      );
    } else if (failed) {
      toast('Não foi possível importar a fonte WOFF (verifique conexão com pako ou use .ttf/.otf).', true);
    }
  }

  async function removeLocalFont(family) {
    const variants = S.localFonts[family] || [];
    for (const v of variants) {
      await storage.idbOp('local', 'readwrite', (st) => st.delete(v.id));
    }
    delete S.localFonts[family];
    unregisterBrowserFont(family);
    if ((S.prefs.googleFonts || []).includes(family)) loadGoogleFontCss(family);
    refreshFontSelects();
    renderFontsModal();
    App.render?.renderStage?.();
    App.render?.scheduleThumbRender?.();
    toast(`Fonte local "${family}" removida.`);
  }

  async function removeGoogleFont(family) {
    S.prefs.googleFonts = (S.prefs.googleFonts || []).filter((f) => f !== family);
    for (const key of Object.keys(S.gfCache)) {
      if (key.startsWith(`${family}::`)) {
        delete S.gfCache[key];
        await storage.idbOp('gf', 'readwrite', (st) => st.delete(key));
      }
    }
    if (!S.localFonts[family]) unregisterBrowserFont(family);
    storage.scheduleSave();
    refreshFontSelects();
    renderFontsModal();
    App.render?.renderStage?.();
    App.render?.scheduleThumbRender?.();
    toast(`Google Font "${family}" removida.`);
  }

  async function loadSavedFontsFromIDB() {
    try {
      const localItems = (await storage.idbOp('local', 'readonly', (st) => st.getAll())) || [];
      for (const it of localItems) {
        (S.localFonts[it.family] ||= []).push(it);
      }
      for (const it of localItems) {
        await registerBrowserFont(it.family, it.weight, it.style, it.bytes, { allowRegularFallback: true });
      }

      const gfItems = await storage.idbOp('gf', 'readonly', (st) => st.getAll());
      for (const it of gfItems || []) {
        const key = String(it.key || '');
        if (!key || key.startsWith('__')) {
          if (key) storage.idbOp('gf', 'readwrite', (st) => st.delete(key));
          continue;
        }
        S.gfCache[key] = it.bytes;
        const [fam, w, st] = key.split('::');
        if (fam) await registerBrowserFont(fam, w || 400, st || 'normal', it.bytes);
      }
    } catch {}
  }

  // =========================================================================
  // 3. HELPERS DE UI PARA FONTES
  // =========================================================================
  const getAllFonts = () =>
    Array.from(
      new Set([
        ...CONST.STD_FONTS,
        ...Object.keys(S.localFonts),
        ...(S.prefs.googleFonts || []),
        ...(S.doc.theme?.titleFont ? [S.doc.theme.titleFont] : []),
        ...(S.doc.theme?.bodyFont ? [S.doc.theme.bodyFont] : []),
      ])
    );

  function cssFontFamily(fam) {
    const c = sanitizeFontName(fam, 'Helvetica');
    if (c === 'Helvetica') return 'Helvetica, Arial, sans-serif';
    if (c === 'Times') return "'Times New Roman', Times, serif";
    if (c === 'Courier') return "'Courier New', Courier, monospace";
    return `'${c}', Helvetica, Arial, sans-serif`;
  }

  function refreshFontSelects() {
    const fonts = getAllFonts();
    ['tbFont', 'pFont', 'pFieldFont', 'pBtnFont', 'pTblFont', 'themeTitleFont', 'themeBodyFont', 'repFrom', 'repTo'].forEach((id) => {
      const sel = $(id);
      if (!sel) return;
      const cur = sel.value;
      const hadVaried = sel.querySelector('option[value="__varied__"]');
      sel.innerHTML = fonts.map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join('');
      if (hadVaried) {
        const opt = document.createElement('option');
        opt.value = '__varied__';
        opt.textContent = '— Variado —';
        sel.prepend(opt);
      }
      if (fonts.includes(cur) || cur === '__varied__') sel.value = cur;
    });
  }

  function renderFontsModal() {
    const chips = $('gfChips');
    if (chips) {
      chips.innerHTML = CONST.POPULAR_GF.map(
        (f) => `<button type="button" class="chip${(S.prefs.googleFonts || []).includes(f) ? ' active' : ''}" data-gf-chip="${esc(f)}">${esc(f)}</button>`
      ).join('');
    }

    const list = $('fontsList');
    if (list) {
      const localRows = Object.entries(S.localFonts).map(
        ([f, v]) => `
          <div class="fld-row card">
            <span><b>${esc(f)}</b> <span class="lbl">(Local • ${v.length})</span></span>
            <div class="group">
              <span class="save-tag" style="color:var(--ok)">PDF OK</span>
              <button type="button" class="btn btn-ic btn-d" style="width:22px;height:22px" data-rm-local="${esc(f)}" title="Remover fonte local">✕</button>
            </div>
          </div>`
      );

      const gfRows = (S.prefs.googleFonts || []).map((f) => {
        const ok = Object.keys(S.gfCache).some((k) => k.startsWith(`${f}::`));
        return `
          <div class="fld-row card">
            <span><b>${esc(f)}</b> <span class="lbl">(Google)</span></span>
            <div class="group">
              <span class="save-tag" style="color:${ok ? 'var(--ok)' : 'var(--muted)'}">${ok ? 'PDF OK' : 'Sob demanda'}</span>
              <button type="button" class="btn btn-ic btn-d" style="width:22px;height:22px" data-rm-gf="${esc(f)}" title="Remover Google Font">✕</button>
            </div>
          </div>`;
      });

      list.innerHTML = [...localRows, ...gfRows].join('') || '<div class="lbl">Fontes padrão ativas.</div>';
    }

    refreshFontSelects();
  }

  async function addGoogleFont(raw) {
    const name = sanitizeFontName(raw, '');
    if (!name) return;

    const warn = $('gfWarn');
    const comm = CONST.COMM_ALTS[name.toLowerCase()];
    if (comm && warn) {
      warn.innerHTML = `<div>${esc(comm.note)}</div><button type="button" class="btn btn-p" id="btnUseAlt">Usar ${esc(comm.alt)}</button>`;
      warn.classList.remove('hidden');
      const altBtn = $('btnUseAlt');
      if (altBtn) {
        altBtn.addEventListener('click', () => {
          warn.classList.add('hidden');
          addGoogleFont(comm.alt);
        });
      }
      return;
    }

    warn?.classList.add('hidden');
    if (!S.prefs.googleFonts.includes(name)) S.prefs.googleFonts.push(name);
    loadGoogleFontCss(name);
    storage.scheduleSave();
    renderFontsModal();

    const ok = await fetchGoogleFontBytes(name, 400, 'normal');
    renderFontsModal();
    App.render?.renderStage?.();
    toast(ok ? `Fonte "${name}" pronta!` : `Fonte "${name}" adicionada (verifique o nome).`, !ok);
  }

  App.fonts = {
    woffToSfnt,
    registerBrowserFont,
    clearBrowserFonts,
    loadGoogleFontCss,
    fetchGoogleFontBytes,
    importLocalFonts,
    removeLocalFont,
    removeGoogleFont,
    loadSavedFontsFromIDB,
    getAllFonts,
    cssFontFamily,
    refreshFontSelects,
    renderFontsModal,
    addGoogleFont,
  };
})();
