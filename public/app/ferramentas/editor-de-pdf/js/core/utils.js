(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const $ = (id) => document.getElementById(id);
  const on = (id, ev, fn) => {
    const el = $(id);
    if (el) el.addEventListener(ev, fn);
  };

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const uid = (p = 'el') => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const r1 = (v) => Math.round(v * 10) / 10;

  const isFieldEl = (el) =>
    Boolean(el && (el.type === 'textfield' || el.type === 'dropdown' || (el.type === 'shape' && el.editableField)));

  const isAcroField = (el) =>
    Boolean(
      el &&
      (['textfield', 'checkbox', 'radio', 'dropdown', 'button'].includes(el.type) ||
        (el.type === 'shape' && el.editableField && el.shape !== 'line'))
    );

  function normalizeHex(raw, fallback = '#000000') {
    const s = String(raw || '').trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(s)) return s;
    if (/^#[0-9a-f]{3}$/.test(s)) {
      return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
    }
    return fallback;
  }

  function sanitizeColor(raw, fallback = '#000000', allowTransparent = false) {
    const s = String(raw || '').trim().toLowerCase();
    if (allowTransparent && (s === 'transparent' || s === 'none' || !s)) return 'transparent';
    return normalizeHex(s, fallback);
  }

  function sanitizeFontName(name, fallback = 'Helvetica') {
    const cleaned = String(name || '')
      .replace(/['";<>{}\\`]/g, '')
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, 80);
    return cleaned || fallback;
  }

  function sanitizeImageSrc(src) {
    if (typeof src !== 'string') return '';
    const trimmed = src.trim();
    if (/^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
      return trimmed.replace(/\s+/g, '');
    }
    return '';
  }

  function sanitizeUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^(https?:\/\/|mailto:)/i.test(s)) return s;
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return `https://${s}`;
    return '';
  }

  function parsePageRange(rawRange, totalPages) {
    const all = Array.from({ length: totalPages }, (_, i) => i);
    const cleaned = String(rawRange || '').trim();
    if (!cleaned) return { ok: true, indices: all };

    const out = new Set();
    for (const part of cleaned.split(',')) {
      const piece = part.trim();
      if (!piece) continue;
      const rangeMatch = piece.match(/^(\d+)\s*-\s*(\d+)$/);
      if (rangeMatch) {
        const a = Number(rangeMatch[1]);
        const b = Number(rangeMatch[2]);
        if (a < 1 || b < 1 || a > totalPages || b > totalPages) {
          return { ok: false, error: `Intervalo "${piece}" fora do limite (1–${totalPages}).`, indices: all };
        }
        const start = Math.min(a, b);
        const end = Math.max(a, b);
        for (let n = start; n <= end; n++) out.add(n - 1);
      } else if (/^\d+$/.test(piece)) {
        const n = Number(piece);
        if (n < 1 || n > totalPages) {
          return { ok: false, error: `Página "${n}" não existe (total: ${totalPages}).`, indices: all };
        }
        out.add(n - 1);
      } else {
        return { ok: false, error: `Formato inválido em "${piece}". Use ex.: 1-3, 5.`, indices: all };
      }
    }

    const indices = Array.from(out).sort((a, b) => a - b);
    return indices.length
      ? { ok: true, indices }
      : { ok: false, error: 'Nenhuma página válida informada.', indices: all };
  }

  let toastTimer = null;
  function toast(msg, isErr = false) {
    const t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = isErr ? 'err' : '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 3200);
  }

  function confirmDialog({ title = 'Confirmar ação', message = '', okText = 'Confirmar', danger = true } = {}) {
    return new Promise((resolve) => {
      const bg = $('confirmModal');
      const ttl = $('confirmTitle');
      const msg = $('confirmMsg');
      const btnOk = $('confirmOk');
      const btnCancel = $('confirmCancel');
      const btnClose = $('confirmClose');
      if (!bg || !btnOk || !btnCancel) return resolve(false);

      ttl.textContent = title;
      msg.textContent = message;
      btnOk.textContent = okText;
      btnOk.className = danger ? 'btn btn-d-fill' : 'btn btn-p';
      bg.classList.remove('hidden');

      const cleanup = (result) => {
        bg.classList.add('hidden');
        btnOk.removeEventListener('click', onOk);
        btnCancel.removeEventListener('click', onCancel);
        btnClose?.removeEventListener('click', onCancel);
        bg.removeEventListener('click', onBg);
        window.removeEventListener('keydown', onKey);
        resolve(result);
      };

      const onOk = () => cleanup(true);
      const onCancel = () => cleanup(false);
      const onBg = (e) => { if (e.target === bg) cleanup(false); };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); cleanup(false); }
        else if (e.key === 'Enter') { e.preventDefault(); cleanup(true); }
      };

      btnOk.addEventListener('click', onOk);
      btnCancel.addEventListener('click', onCancel);
      btnClose?.addEventListener('click', onCancel);
      bg.addEventListener('click', onBg);
      window.addEventListener('keydown', onKey);
      btnOk.focus();
    });
  }

  const utils = {
    $,
    on,
    esc,
    clamp,
    uid,
    r1,
    isFieldEl,
    isAcroField,
    normalizeHex,
    sanitizeColor,
    sanitizeFontName,
    sanitizeImageSrc,
    sanitizeUrl,
    parsePageRange,
    toast,
    confirmDialog,
  };

  App.utils = utils;

  App._mod['core/utils'] = {
    utils,
    $,
    on,
    esc,
    clamp,
    uid,
    r1,
    isFieldEl,
    isAcroField,
    normalizeHex,
    sanitizeColor,
    sanitizeFontName,
    sanitizeImageSrc,
    sanitizeUrl,
    parsePageRange,
    toast,
    confirmDialog,
  };
})();
