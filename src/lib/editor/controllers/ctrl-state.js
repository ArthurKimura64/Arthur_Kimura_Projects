import { App } from '../core/context.js';

const { S, utils } = App;
const { $ } = utils;

export const ctrlState = {
  mountAbort: null,
  preferInternalPaste: false,
  previewPdfUrl: null,
  previewPdfBytes: null,
  copiedPaintStyle: null,
  frMatches: [],
  frIndex: -1,
  mergePdfQueue: [],
  mountResizeObserver: null,
  fitZoomTimer: null,
  dataLoadedOnce: false,
};

export function listen(el, ev, fn, opts) {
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

export function on(id, ev, fn, opts) {
  listen($(id), ev, fn, opts);
}

export function onNum(id, fn) {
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

export function onSel(id, fn) {
  on(id, 'change', (e) => { if (e.target.value !== '__varied__') fn(e.target.value); });
}

export function syncSiteThemeStorage() {
  try {
    localStorage.setItem('ak_theme', S.prefs.darkMode ? 'dark' : 'light');
  } catch {}
}
