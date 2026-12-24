(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { S, utils } = App;
  const { $ } = utils;

  const ctrlState = {
    mountAbort: null,
    preferInternalPaste: false,
    previewPdfUrl: null,
    previewPdfBytes: null,
    copiedPaintStyle: null,
    copiedRichText: null,
    copiedTextFormat: null,
    inlineMenuRange: null,
    forcePlainPasteUntil: 0,
    frMatches: [],
    frIndex: -1,
    mergePdfQueue: [],
    mountResizeObserver: null,
    fitZoomTimer: null,
    dataLoadedOnce: false,
  };

  function listen(el, ev, fn, opts) {
    if (!el || typeof el.addEventListener !== 'function') return;
    const sig = ctrlState.mountAbort?.signal;
    if (sig) {
      el.addEventListener(
        ev,
        fn,
        typeof opts === 'object' ? { ...opts, signal: sig } : opts === true ? { capture: true, signal: sig } : { signal: sig }
      );
    } else {
      el.addEventListener(ev, fn, opts);
    }
  }

  function on(id, ev, fn, opts) {
    listen($(id), ev, fn, opts);
  }

  function onNum(id, fn) {
    let lastVal = null;
    const handler = (e) => {
      if (e.target.value === '') { lastVal = null; return; }
      const v = Number(e.target.value);
      if (!Number.isFinite(v)) return;
      if (e.type === 'change' && v === lastVal) return;
      lastVal = v;
      fn(v, e);
    };
    on(id, 'input', handler);
    on(id, 'change', handler);
  }

  function onSel(id, fn) {
    on(id, 'change', (e) => { if (e.target.value !== '__varied__') fn(e.target.value); });
  }

  function syncSiteThemeStorage() {
    try {
      localStorage.setItem('ak_theme', S.prefs.darkMode ? 'dark' : 'light');
    } catch {}
  }

  App._mod['controllers/ctrl-state'] = {
    ctrlState,
    listen,
    on,
    onNum,
    onSel,
    syncSiteThemeStorage,
  };
})();
