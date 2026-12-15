(() => {
  'use strict';

  /**
   * Namespace global compartilhado entre todos os módulos do SlidePDF Studio.
   * Permite execução direta via protocolo file:// sem necessidade de servidor HTTP.
   */
  const App = (window.SlidePDF = window.SlidePDF || {});

  // =========================================================================
  // 1. CONSTANTES GLOBAIS
  // =========================================================================
  const MM_TO_PT = 72 / 25.4;
  const PT_TO_MM = 25.4 / 72;
  const TEXT_PAD_X = 2;
  const TEXT_PAD_Y = 1;

  const STORAGE_DOC = 'slidepdf_v12_doc';
  const STORAGE_DOC_LEGACY = 'slidepdf_v11_doc';
  const STORAGE_PREFS = 'slidepdf_v12_prefs';
  const STORAGE_PREFS_LEGACY = 'slidepdf_v11_prefs';
  const IDB_NAME = 'SlidePDF_v10_Fonts';
  const IDB_VERSION = 4;
  const MAX_HISTORY = 50;

  const PRESETS = {
    A4: { w: 210 * MM_TO_PT, h: 297 * MM_TO_PT },
    LETTER: { w: 612, h: 792 },
    A5: { w: 148 * MM_TO_PT, h: 210 * MM_TO_PT },
    SLIDE169: { w: 720, h: 405 },
  };

  const ZOOM_LEVELS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
  const STD_FONTS = ['Helvetica', 'Times', 'Courier'];
  const POPULAR_GF = [
    'Jost', 'Inter', 'Roboto', 'Open Sans', 'Montserrat', 'Poppins',
    'Lato', 'Oswald', 'Playfair Display', 'Cinzel', 'Merriweather', 'Bebas Neue',
  ];

  const COMM_ALTS = {
    futura: { alt: 'Jost', note: 'Futura é comercial. Use Jost ou importe o .ttf/.otf local.' },
    arial: { alt: 'Inter', note: 'Use Helvetica/Inter ou importe o .ttf local.' },
    calibri: { alt: 'Lato', note: 'Use Lato ou importe o .ttf local.' },
    gotham: { alt: 'Montserrat', note: 'Use Montserrat ou importe o .ttf local.' },
  };

  const SHAPES = [
    ['rect', 'Retângulo'], ['rounded-rect', 'Arredondado'], ['ellipse', 'Círculo'], ['triangle', 'Triângulo'],
    ['diamond', 'Losango'], ['pentagon', 'Pentágono'], ['hexagon', 'Hexágono'], ['octagon', 'Octógono'],
    ['star', 'Estrela'], ['arrow', 'Seta'], ['line', 'Linha'], ['polygon', 'Polígono N'],
  ];

  const PALETTE = [
    '#ffffff', '#f8fafc', '#e2e8f0', '#94a3b8', '#334155', '#0f172a', '#000000', '#1e1b4b', '#172554',
    '#fef2f2', '#fee2e2', '#ef4444', '#f97316', '#f59e0b', '#10b981', '#06b6d4', '#3b82f6', '#8b5cf6',
  ];

  const DEFAULT_PREFS = {
    darkMode: true,
    showGrid: false,
    snapGrid: true,
    snapRadiusMm: 1.0,
    gridStepMm: 5,
    smartGuides: true,
    showRulers: true,
    showManualGuides: true,
    showMargins: false,
    showBadges: true,
    adobeNoHighlight: true,
    embedEditableProject: true,
    ocrEngine: 'local',
    ocrLang: 'por',
    ocrPreprocess: 'auto',
    defaultFieldMode: 'auto',
    googleFonts: ['Jost', 'Inter'],
  };

  // =========================================================================
  // 2. HELPERS DE DOM, SEGURANÇA (ANTI-XSS) E FORMATAÇÃO
  // =========================================================================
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

  // =========================================================================
  // 3. ESTADO GLOBAL E MODELO DE DADOS
  // =========================================================================
  const blankPage = () => ({
    id: uid('pg'),
    preset: 'A4',
    orientation: 'portrait',
    w: PRESETS.A4.w,
    h: PRESETS.A4.h,
    bg: '#ffffff',
    bgAssetId: '',
    bgOp: 1,
    bgPdfId: '',
    bgPdfPageIdx: 0,
    bgPdfRotate: 0,
    bookmarkTitle: '',
    notes: '',
    guides: { v: [], h: [] },
    elements: [],
  });

  const blankDoc = () => ({
    title: 'Documento sem título',
    meta: {
      author: '',
      subject: '',
      keywords: '',
      pageLayout: 'SinglePage',
      pageMode: 'UseNone',
    },
    theme: {
      primary: '#2563eb',
      accent: '#10b981',
      titleFont: 'Jost',
      bodyFont: 'Inter',
    },
    pages: [blankPage()],
  });

  const S = {
    doc: blankDoc(),
    prefs: { ...DEFAULT_PREFS },
    pageIdx: 0,
    sel: [],
    hoverId: null,
    tool: 'select',
    drawShape: 'rect',
    insertEditable: false,
    showTabOrder: false,
    tabOrderNext: 1,
    zoom: 1,
    editId: null,
    past: [],
    future: [],
    clipboard: [],
    assets: {},
    pdfAssets: {},
    localFonts: {},
    gfCache: {},
    gfMeta: {},
    gfCssLoaded: new Set(),
    saveTimer: null,
    histTimer: null,
    thumbTimer: null,
    pendingSnap: null,
    cursorPt: { x: 0, y: 0 },
    spaceDown: false,
    formatPainter: null,
    altDown: false,
    cropId: null,
    tableSel: null,     // { elId, r1, c1, r2, c2 } seleção de célula(s) em tabela
    editCell: null,     // { elId, r, c } célula atualmente em edição inline
    hoverAnchor: null,  // { elId, side, x, y } âncora magnética ativa ao conectar
    textSelection: null, // { elId, start, end } seleção parcial ativa para Rich Text Runs
    csvMerge: {
      filename: '',
      headers: [],
      rows: [],
      delimiter: ',',
      previewRowIdx: -1, // >= 0 exibe o registro correspondente ao vivo na folha
    },
    pdfTextEdit: { active: false, pageIdx: -1, source: 'pdf', blocks: [], fullText: '' },
    pageGridView: false,
    pageGridCols: 4,
    showNotes: false,
    present: {
      active: false,
      idx: 0,
      laser: false,
      curtain: '',
      transition: 'fade',
      grid: false,
      notes: false,
    },
    lastLayerClick: -1,
    currentDocId: '',
    syncMode: 'browser', // 'browser' | 'local-file'
    localFileHandle: null,
    localFileName: '',
  };

  const P = {
    mode: 'idle',
    suppressCtx: false,
    snapDoc: null,
  };

  const pg = () => S.doc.pages[S.pageIdx] || S.doc.pages[0];
  const selEls = () => pg().elements.filter((e) => S.sel.includes(e.id));

  function registerAsset(rawSrc, preferredId = '') {
    const safe = sanitizeImageSrc(rawSrc);
    if (!safe) return '';

    if (preferredId && S.assets[preferredId] === safe) return preferredId;

    for (const [id, existing] of Object.entries(S.assets)) {
      if (existing === safe) return id;
    }

    const id = preferredId && /^[a-zA-Z0-9_-]+$/.test(preferredId) ? preferredId : uid('img');
    S.assets[id] = safe;
    App.storage?.saveAsset?.(id, safe);
    return id;
  }

  function resolveAsset(assetIdOrSrc) {
    if (!assetIdOrSrc) return '';
    if (S.assets[assetIdOrSrc]) return S.assets[assetIdOrSrc];
    return sanitizeImageSrc(assetIdOrSrc);
  }

  // =========================================================================
  // 3.1. HELPERS DE TABELAS NATIVAS (CÉLULAS, PROPORÇÕES, MESCLAGEM)
  // =========================================================================
  function createTableCell(ov = {}) {
    return {
      text: '',
      rowSpan: 1,
      colSpan: 1,
      mergedInto: null,
      bg: '',
      color: '',
      bold: null,
      italic: null,
      align: '',
      vAlign: '',
      editable: false,
      fieldName: '',
      fieldSizeMode: 'autoMax',
      fieldFontSize: 10,
      multiline: false,
      ...ov,
    };
  }

  function normalizeRatios(arr, count) {
    const n = Math.max(1, Math.round(Number(count) || 1));
    const vals = Array.isArray(arr) && arr.length === n
      ? arr.map((v) => (Number.isFinite(Number(v)) && Number(v) > 0.01 ? Number(v) : 1 / n))
      : Array.from({ length: n }, () => 1 / n);
    const sum = vals.reduce((a, b) => a + b, 0) || 1;
    return vals.map((v) => v / sum);
  }

  function buildDefaultTableCells(rows, cols, headerRow = true) {
    const grid = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        row.push(createTableCell({
          text: headerRow && r === 0 ? `Coluna ${c + 1}` : '',
        }));
      }
      grid.push(row);
    }
    return grid;
  }

  function normalizeTableCells(rawCells, rows, cols) {
    const grid = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      const srcRow = Array.isArray(rawCells?.[r]) ? rawCells[r] : [];
      for (let c = 0; c < cols; c++) {
        const raw = srcRow[c] || {};
        const rs = clamp(Math.round(Number(raw.rowSpan) || 1), 1, rows - r);
        const cs = clamp(Math.round(Number(raw.colSpan) || 1), 1, cols - c);
        row.push(createTableCell({
          text: String(raw.text ?? ''),
          rowSpan: rs,
          colSpan: cs,
          mergedInto: null,
          bg: raw.bg ? normalizeHex(raw.bg, '') : '',
          color: raw.color ? normalizeHex(raw.color, '') : '',
          bold: raw.bold === null || raw.bold === undefined ? null : !!raw.bold,
          italic: raw.italic === null || raw.italic === undefined ? null : !!raw.italic,
          align: ['left', 'center', 'right'].includes(raw.align) ? raw.align : '',
          vAlign: ['top', 'middle', 'bottom'].includes(raw.vAlign) ? raw.vAlign : '',
          editable: !!raw.editable,
          fieldName: String(raw.fieldName || '').trim().slice(0, 80),
          fieldSizeMode: ['auto', 'autoMax', 'fixed'].includes(raw.fieldSizeMode) ? raw.fieldSizeMode : 'autoMax',
          fieldFontSize: clamp(Number(raw.fieldFontSize) || 10, 4, 72),
          multiline: !!raw.multiline,
        }));
      }
      grid.push(row);
    }

    // Reconstroi ponteiros mergedInto de forma consistente para evitar spans sobrepostos
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = grid[r][c];
        if (cell.mergedInto) {
          cell.rowSpan = 1;
          cell.colSpan = 1;
          continue;
        }
        if (cell.rowSpan > 1 || cell.colSpan > 1) {
          let maxR = Math.min(rows, r + cell.rowSpan);
          let maxC = Math.min(cols, c + cell.colSpan);
          let conflict = false;
          for (let rr = r; rr < maxR && !conflict; rr++) {
            for (let cc = c; cc < maxC; cc++) {
              if (rr === r && cc === c) continue;
              if (grid[rr][cc].mergedInto) { conflict = true; break; }
            }
          }
          if (conflict) {
            cell.rowSpan = 1;
            cell.colSpan = 1;
          } else {
            for (let rr = r; rr < maxR; rr++) {
              for (let cc = c; cc < maxC; cc++) {
                if (rr === r && cc === c) continue;
                grid[rr][cc].mergedInto = { r, c };
                grid[rr][cc].rowSpan = 1;
                grid[rr][cc].colSpan = 1;
                grid[rr][cc].editable = false;
              }
            }
          }
        }
      }
    }
    return grid;
  }

  function getTableRootCoord(el, r, c) {
    const rr = clamp(r, 0, (el.rows || 1) - 1);
    const cc = clamp(c, 0, (el.cols || 1) - 1);
    const cell = el.cells?.[rr]?.[cc];
    if (cell?.mergedInto) return { r: cell.mergedInto.r, c: cell.mergedInto.c };
    return { r: rr, c: cc };
  }

  /**
   * Expande uma seleção retangular (r1,c1)-(r2,c2) para englobar totalmente
   * qualquer célula mesclada que ela toque.
   */
  function getTableSelectionRange(el, sel) {
    const maxR = (el.rows || 1) - 1;
    const maxC = (el.cols || 1) - 1;
    let rMin = clamp(Math.min(sel.r1, sel.r2), 0, maxR);
    let rMax = clamp(Math.max(sel.r1, sel.r2), 0, maxR);
    let cMin = clamp(Math.min(sel.c1, sel.c2), 0, maxC);
    let cMax = clamp(Math.max(sel.c1, sel.c2), 0, maxC);

    let changed = true;
    while (changed) {
      changed = false;
      for (let r = rMin; r <= rMax; r++) {
        for (let c = cMin; c <= cMax; c++) {
          const root = getTableRootCoord(el, r, c);
          const cell = el.cells[root.r][root.c];
          const er = root.r + (cell.rowSpan || 1) - 1;
          const ec = root.c + (cell.colSpan || 1) - 1;
          if (root.r < rMin) { rMin = root.r; changed = true; }
          if (root.c < cMin) { cMin = root.c; changed = true; }
          if (er > rMax) { rMax = er; changed = true; }
          if (ec > cMax) { cMax = ec; changed = true; }
        }
      }
    }
    return { rMin, rMax, cMin, cMax };
  }

  function getSelectedTableRootCells(el, sel) {
    if (!el || el.type !== 'table') return [];
    const safeSel = sel && sel.elId === el.id ? sel : { elId: el.id, r1: 0, c1: 0, r2: 0, c2: 0 };
    const { rMin, rMax, cMin, cMax } = getTableSelectionRange(el, safeSel);
    const out = [];
    const seen = new Set();
    for (let r = rMin; r <= rMax; r++) {
      for (let c = cMin; c <= cMax; c++) {
        const root = getTableRootCoord(el, r, c);
        const key = `${root.r}:${root.c}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const cell = el.cells?.[root.r]?.[root.c];
        if (cell) out.push({ r: root.r, c: root.c, cell });
      }
    }
    return out;
  }

  function clearCellMerge(el, r, c) {
    const cell = el.cells?.[r]?.[c];
    if (!cell) return;
    const rs = cell.rowSpan || 1;
    const cs = cell.colSpan || 1;
    cell.rowSpan = 1;
    cell.colSpan = 1;
    for (let rr = r; rr < r + rs && rr < el.rows; rr++) {
      for (let cc = c; cc < c + cs && cc < el.cols; cc++) {
        if (rr === r && cc === c) continue;
        if (el.cells[rr]?.[cc]) {
          el.cells[rr][cc].mergedInto = null;
          el.cells[rr][cc].rowSpan = 1;
          el.cells[rr][cc].colSpan = 1;
        }
      }
    }
  }

  function mergeTableCells(el, sel) {
    const { rMin, rMax, cMin, cMax } = getTableSelectionRange(el, sel);
    if (rMin === rMax && cMin === cMax) return false;

    const texts = [];
    for (let r = rMin; r <= rMax; r++) {
      for (let c = cMin; c <= cMax; c++) {
        const cell = el.cells[r][c];
        if (!cell.mergedInto && cell.text && cell.text.trim()) texts.push(cell.text.trim());
        cell.rowSpan = 1;
        cell.colSpan = 1;
        cell.mergedInto = (r === rMin && c === cMin) ? null : { r: rMin, c: cMin };
        if (r !== rMin || c !== cMin) {
          cell.text = '';
          cell.editable = false;
        }
      }
    }

    const master = el.cells[rMin][cMin];
    master.rowSpan = rMax - rMin + 1;
    master.colSpan = cMax - cMin + 1;
    master.text = texts.join(' ');
    return { rMin, cMin, rMax, cMax };
  }

  function unmergeTableCells(el, sel) {
    const roots = getSelectedTableRootCells(el, sel);
    let did = false;
    for (const { r, c, cell } of roots) {
      if ((cell.rowSpan || 1) > 1 || (cell.colSpan || 1) > 1) {
        clearCellMerge(el, r, c);
        did = true;
      }
    }
    return did;
  }

  function addTableRow(el, afterRow = -1) {
    if (el.rows >= 40) return false;
    const insertAt = afterRow >= 0 && afterRow < el.rows ? afterRow + 1 : el.rows;
    // Se alguma célula mesclada atravessa a linha de inserção, desfaz a mesclagem dela primeiro
    for (let r = 0; r < insertAt; r++) {
      for (let c = 0; c < el.cols; c++) {
        const cell = el.cells[r][c];
        if (!cell.mergedInto && r + (cell.rowSpan || 1) > insertAt) {
          clearCellMerge(el, r, c);
        }
      }
    }
    const avgH = el.h / Math.max(1, el.rows);
    const oldPx = normalizeRatios(el.rowHeights, el.rows).map((ratio) => ratio * el.h);
    oldPx.splice(insertAt, 0, avgH);
    el.h = oldPx.reduce((a, b) => a + b, 0);
    el.rows += 1;
    el.rowHeights = normalizeRatios(oldPx, el.rows);

    const newRow = Array.from({ length: el.cols }, () => createTableCell());
    el.cells.splice(insertAt, 0, newRow);
    el.cells = normalizeTableCells(el.cells, el.rows, el.cols);
    return insertAt;
  }

  function removeTableRow(el, rowIdx) {
    if (el.rows <= 1) return false;
    const target = clamp(rowIdx, 0, el.rows - 1);
    for (let r = 0; r < el.rows; r++) {
      for (let c = 0; c < el.cols; c++) {
        const cell = el.cells[r][c];
        if (!cell.mergedInto && r <= target && r + (cell.rowSpan || 1) > target && (cell.rowSpan || 1) > 1) {
          clearCellMerge(el, r, c);
        }
      }
    }
    const oldPx = normalizeRatios(el.rowHeights, el.rows).map((ratio) => ratio * el.h);
    oldPx.splice(target, 1);
    el.h = Math.max(20, oldPx.reduce((a, b) => a + b, 0));
    el.rows -= 1;
    el.rowHeights = normalizeRatios(oldPx, el.rows);
    el.cells.splice(target, 1);
    el.cells = normalizeTableCells(el.cells, el.rows, el.cols);
    return true;
  }

  function addTableCol(el, afterCol = -1) {
    if (el.cols >= 20) return false;
    const insertAt = afterCol >= 0 && afterCol < el.cols ? afterCol + 1 : el.cols;
    for (let r = 0; r < el.rows; r++) {
      for (let c = 0; c < insertAt; c++) {
        const cell = el.cells[r][c];
        if (!cell.mergedInto && c + (cell.colSpan || 1) > insertAt) {
          clearCellMerge(el, r, c);
        }
      }
    }
    const avgW = el.w / Math.max(1, el.cols);
    const oldPx = normalizeRatios(el.colWidths, el.cols).map((ratio) => ratio * el.w);
    oldPx.splice(insertAt, 0, avgW);
    el.w = oldPx.reduce((a, b) => a + b, 0);
    el.cols += 1;
    el.colWidths = normalizeRatios(oldPx, el.cols);

    for (let r = 0; r < el.rows; r++) {
      el.cells[r].splice(insertAt, 0, createTableCell({
        text: el.headerRow && r === 0 ? `Coluna ${insertAt + 1}` : '',
      }));
    }
    el.cells = normalizeTableCells(el.cells, el.rows, el.cols);
    return insertAt;
  }

  function removeTableCol(el, colIdx) {
    if (el.cols <= 1) return false;
    const target = clamp(colIdx, 0, el.cols - 1);
    for (let r = 0; r < el.rows; r++) {
      for (let c = 0; c < el.cols; c++) {
        const cell = el.cells[r][c];
        if (!cell.mergedInto && c <= target && c + (cell.colSpan || 1) > target && (cell.colSpan || 1) > 1) {
          clearCellMerge(el, r, c);
        }
      }
    }
    const oldPx = normalizeRatios(el.colWidths, el.cols).map((ratio) => ratio * el.w);
    oldPx.splice(target, 1);
    el.w = Math.max(24, oldPx.reduce((a, b) => a + b, 0));
    el.cols -= 1;
    el.colWidths = normalizeRatios(oldPx, el.cols);
    for (let r = 0; r < el.rows; r++) {
      el.cells[r].splice(target, 1);
    }
    el.cells = normalizeTableCells(el.cells, el.rows, el.cols);
    return true;
  }

  function nextTableCellCoord(el, curR, curC, dir = 1) {
    const roots = [];
    for (let r = 0; r < el.rows; r++) {
      for (let c = 0; c < el.cols; c++) {
        if (!el.cells[r][c].mergedInto) roots.push({ r, c });
      }
    }
    if (!roots.length) return { r: 0, c: 0 };
    const idx = roots.findIndex((item) => item.r === curR && item.c === curC);
    const nextIdx = idx < 0 ? 0 : (idx + dir + roots.length) % roots.length;
    return roots[nextIdx];
  }

  function cloneTableFieldNames(el, usedNames) {
    if (!el || el.type !== 'table' || !Array.isArray(el.cells)) return;
    const names = usedNames || collectFieldNames();
    for (let r = 0; r < el.rows; r++) {
      for (let c = 0; c < el.cols; c++) {
        const cell = el.cells[r]?.[c];
        if (cell && !cell.mergedInto && cell.editable) {
          cell.fieldName = nextFieldName(cell.fieldName || `tab_l${r + 1}_c${c + 1}`, names);
        }
      }
    }
  }

  // =========================================================================
  // 3.2. HELPERS DE CONECTORES INTELIGENTES (PONTAS E ÂNCORAS MAGNÉTICAS)
  // =========================================================================
  function sanitizeAnchor(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const elId = typeof raw.elId === 'string' && /^[a-zA-Z0-9_-]{2,64}$/.test(raw.elId) ? raw.elId : '';
    const side = ['n', 'e', 's', 'w'].includes(raw.side) ? raw.side : '';
    return elId && side ? { elId, side } : null;
  }

  function syncConnectorBounds(el) {
    if (!el || el.type !== 'connector') return;
    const x1 = Number.isFinite(Number(el.x1)) ? Number(el.x1) : (Number(el.x) || 40);
    const y1 = Number.isFinite(Number(el.y1)) ? Number(el.y1) : (Number(el.y) || 60);
    const x2 = Number.isFinite(Number(el.x2)) ? Number(el.x2) : x1 + (Number(el.w) || 140);
    const y2 = Number.isFinite(Number(el.y2)) ? Number(el.y2) : y1;
    el.x1 = x1;
    el.y1 = y1;
    el.x2 = x2;
    el.y2 = y2;
    el.x = Math.min(x1, x2);
    el.y = Math.min(y1, y2);
    el.w = Math.max(12, Math.abs(x2 - x1));
    el.h = Math.max(12, Math.abs(y2 - y1));
    el.rotation = 0;
  }

  function moveConnectorBy(el, dx, dy) {
    if (!el || el.type !== 'connector') return;
    el.x1 = (Number(el.x1) || 0) + dx;
    el.y1 = (Number(el.y1) || 0) + dy;
    el.x2 = (Number(el.x2) || 0) + dx;
    el.y2 = (Number(el.y2) || 0) + dy;
    syncConnectorBounds(el);
  }

  /**
   * Atualiza todas as pontas de conectores ligados a elementos da página.
   * Retorna a lista de conectores cujas coordenadas mudaram para atualização rápida do DOM.
   */
  function syncAllConnectors(page) {
    const p = page || pg();
    if (!p || !Array.isArray(p.elements)) return [];
    const byId = new Map();
    for (const el of p.elements) byId.set(el.id, el);

    const updated = [];
    for (const el of p.elements) {
      if (el.type !== 'connector') continue;
      let changed = false;

      if (el.startAnchor) {
        const target = byId.get(el.startAnchor.elId);
        if (!target || target.type === 'connector') {
          el.startAnchor = null;
          changed = true;
        } else if (App.geom?.getAnchorPoint) {
          const pt = App.geom.getAnchorPoint(target, el.startAnchor.side);
          if (pt && (Math.abs(el.x1 - pt.x) > 0.05 || Math.abs(el.y1 - pt.y) > 0.05)) {
            el.x1 = pt.x;
            el.y1 = pt.y;
            changed = true;
          }
        }
      }

      if (el.endAnchor) {
        const target = byId.get(el.endAnchor.elId);
        if (!target || target.type === 'connector') {
          el.endAnchor = null;
          changed = true;
        } else if (App.geom?.getAnchorPoint) {
          const pt = App.geom.getAnchorPoint(target, el.endAnchor.side);
          if (pt && (Math.abs(el.x2 - pt.x) > 0.05 || Math.abs(el.y2 - pt.y) > 0.05)) {
            el.x2 = pt.x;
            el.y2 = pt.y;
            changed = true;
          }
        }
      }

      if (changed) {
        syncConnectorBounds(el);
        updated.push(el);
      }
    }
    return updated;
  }

  function remapConnectorAnchors(elements, idMap) {
    for (const el of elements || []) {
      if (el.type !== 'connector') continue;
      if (el.startAnchor) {
        if (idMap && idMap[el.startAnchor.elId]) {
          el.startAnchor = { elId: idMap[el.startAnchor.elId], side: el.startAnchor.side };
        } else {
          el.startAnchor = null;
        }
      }
      if (el.endAnchor) {
        if (idMap && idMap[el.endAnchor.elId]) {
          el.endAnchor = { elId: idMap[el.endAnchor.elId], side: el.endAnchor.side };
        } else {
          el.endAnchor = null;
        }
      }
    }
  }

  function createEl(type, ov = {}) {
    const mode = S.prefs.defaultFieldMode || 'auto';
    const base = {
      id: uid(type),
      type,
      name: '',
      x: 40,
      y: 40,
      w: 140,
      h: 36,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      groupId: '',
      lockRatio: false,
      repeatAllPages: false,
      linkType: 'none',
      linkUrl: '',
      linkPage: 1,
      flipX: false,
      flipY: false,
      fill: '#ffffff',
      fillTransparent: false,
      fillMode: 'solid',
      gradType: 'linear',
      gradColor2: '#6366f1',
      gradAngle: 135,
      stroke: '#1e293b',
      strokeTransparent: false,
      strokeWidth: 1,
      borderStyle: 'solid',
      shadowOn: false,
      shadowAboveHighlight: false,
      shadowColor: '#0f172a',
      shadowBlur: 8,
      shadowX: 2,
      shadowY: 4,
      lineStartX: 0,
      lineStartY: 0.5,
      lineEndX: 1,
      lineEndY: 0.5,
      themeFill: 'none',
      themeText: 'none',
      themeFont: 'none',
    };

    const txtBase = {
      text: 'Texto',
      runs: null,
      isPdfCover: false,
      fontFamily: 'Jost',
      fontSize: 14,
      bold: false,
      italic: false,
      underline: false,
      strike: false,
      color: '#0f172a',
      align: 'left',
      vAlign: 'top',
      textCase: 'none',
      listType: 'none',
      letterSpacing: 0,
      lineHeight: 1.25,
      paragraphSpacingBefore: 0,
      highlight: 'transparent',
      textStrokeOn: false,
      textStrokeColor: '#000000',
      textStrokeWidth: 0.75,
    };

    const fldBase = {
      fieldName: `campo_${Math.floor(100 + Math.random() * 899)}`,
      placeholder: '',
      fieldFont: 'Jost',
      fieldSizeMode: mode,
      fieldFontSize: 12,
      multiline: mode === 'autoMax',
      fieldAlign: 'left',
      fieldColor: '#0f172a',
      bold: false,
      italic: false,
      maxLength: 0,
      comb: false,
      readOnly: false,
      tabOrder: 0,
      formula: '',
      numDecimals: -1,
    };

    if (type === 'text') {
      return { ...base, ...txtBase, w: 180, h: 34, fillTransparent: true, strokeTransparent: true, strokeWidth: 0, ...ov };
    }
    if (type === 'textfield') {
      return { ...base, ...fldBase, w: 160, h: 28, stroke: '#3b82f6', ...ov };
    }
    if (type === 'checkbox') {
      return {
        ...base,
        w: 18,
        h: 18,
        fieldName: `check_${Math.floor(100 + Math.random() * 899)}`,
        checked: false,
        readOnly: false,
        tabOrder: 0,
        strokeWidth: 1.2,
        ...ov,
      };
    }
    if (type === 'radio') {
      return {
        ...base,
        w: 18,
        h: 18,
        fieldName: 'grupo_radio_1',
        radioValue: nextRadioValue('grupo_radio_1', 'opcao_1'),
        checked: false,
        readOnly: false,
        tabOrder: 0,
        strokeWidth: 1.4,
        ...ov,
      };
    }
    if (type === 'dropdown') {
      return {
        ...base, ...fldBase, w: 150, h: 26, stroke: '#3b82f6',
        fieldName: `lista_${Math.floor(100 + Math.random() * 899)}`,
        options: ['Opção 1', 'Opção 2', 'Opção 3'],
        placeholder: 'Opção 1',
        multiline: false,
        comb: false,
        formula: '',
        ...ov,
      };
    }
    if (type === 'button') {
      return {
        ...base,
        w: 130,
        h: 30,
        fill: '#2563eb',
        stroke: '#1d4ed8',
        strokeWidth: 1,
        fieldName: `botao_${Math.floor(100 + Math.random() * 899)}`,
        buttonLabel: 'Limpar Formulário',
        buttonAction: 'reset',
        fieldFont: 'Jost',
        fieldFontSize: 12,
        fieldColor: '#ffffff',
        bold: true,
        italic: false,
        readOnly: false,
        tabOrder: 0,
        ...ov,
      };
    }
    if (type === 'shape') {
      const sh = ov.shape || 'rect';
      const isLine = sh === 'line';
      return {
        ...base, ...txtBase, ...fldBase,
        text: '', align: 'center', vAlign: 'middle',
        w: isLine ? 140 : 100, h: isLine ? 16 : 60,
        shape: sh, borderRadius: 10, sides: 6,
        fillTransparent: isLine, strokeWidth: isLine ? 2 : 1.5,
        editableField: false, padH: 0, padV: 0,
        ...ov,
      };
    }
    if (type === 'connector') {
      const x1 = Number.isFinite(Number(ov.x1)) ? Number(ov.x1) : (Number(ov.x) || 40);
      const y1 = Number.isFinite(Number(ov.y1)) ? Number(ov.y1) : (Number(ov.y) || 60);
      const x2 = Number.isFinite(Number(ov.x2)) ? Number(ov.x2) : x1 + 140;
      const y2 = Number.isFinite(Number(ov.y2)) ? Number(ov.y2) : y1;
      const conn = {
        ...base,
        x1,
        y1,
        x2,
        y2,
        rotation: 0,
        fillTransparent: true,
        stroke: '#1e293b',
        strokeTransparent: false,
        strokeWidth: 1.8,
        borderStyle: 'solid',
        connStyle: 'straight',
        startHead: 'none',
        endHead: 'arrow',
        headSize: 8,
        startAnchor: null,
        endAnchor: null,
        ...ov,
      };
      syncConnectorBounds(conn);
      return conn;
    }
    if (type === 'table') {
      const rows = clamp(Math.round(Number(ov.rows) || 4), 1, 40);
      const cols = clamp(Math.round(Number(ov.cols) || 3), 1, 20);
      const headerRow = ov.headerRow !== undefined ? !!ov.headerRow : true;
      return {
        ...base,
        w: 360,
        h: 120,
        rows,
        cols,
        colWidths: normalizeRatios(ov.colWidths, cols),
        rowHeights: normalizeRatios(ov.rowHeights, rows),
        fill: '#ffffff',
        fillTransparent: false,
        stroke: '#94a3b8',
        strokeTransparent: false,
        strokeWidth: 0.75,
        borderStyle: 'solid',
        gridBorderMode: 'all',
        cellPadX: 5,
        cellPadY: 3,
        headerRow,
        headerBg: '#1e293b',
        headerColor: '#ffffff',
        zebraOn: true,
        zebraColor: '#f8fafc',
        fontFamily: 'Jost',
        fontSize: 10,
        color: '#0f172a',
        bold: false,
        italic: false,
        align: 'left',
        vAlign: 'middle',
        cells: Array.isArray(ov.cells) ? normalizeTableCells(ov.cells, rows, cols) : buildDefaultTableCells(rows, cols, headerRow),
        ...ov,
      };
    }
    if (type === 'image') {
      return {
        ...base,
        w: 140,
        h: 100,
        lockRatio: true,
        natW: 0,
        natH: 0,
        fillTransparent: true,
        strokeTransparent: true,
        strokeWidth: 0,
        assetId: '',
        imgMask: 'none',
        imgRadius: 0,
        cropT: 0,
        cropR: 0,
        cropB: 0,
        cropL: 0,
        brightness: 100,
        contrast: 100,
        saturate: 100,
        ...ov,
      };
    }
    return { ...base, ...ov };
  }

  function normalizeElement(raw, scale = 1) {
    const f = { ...(raw?.style || {}), ...(raw || {}) };
    const type = f.type === 'text-field' ? 'textfield' : (f.type || 'shape');
    const b = createEl(type, { shape: f.shape || f.shapeType || 'rect' });
    const num = (v, fb) => (Number.isFinite(Number(v)) ? Number(v) : fb);

    const fillR = f.fill ?? f.bg ?? f.backgroundColor;
    const strR = f.stroke ?? f.borderColor;
    let mode = f.fieldSizeMode || b.fieldSizeMode || 'auto';
    if (mode === 'auto12') mode = 'autoMax';

    let assetId = '';
    if (type === 'image') {
      if (f.assetId && S.assets[f.assetId]) assetId = f.assetId;
      else if (f.src) assetId = registerAsset(f.src, f.assetId || '');
    }

    const validBorderStyles = ['solid', 'dashed', 'dotted'];
    const validShapes = SHAPES.map((s) => s[0]);
    const isFieldLike = isAcroField({ type, editableField: !!f.editableField, shape: f.shape || f.shapeType });

    return {
      ...b,
      id: typeof f.id === 'string' && /^[a-zA-Z0-9_-]{2,64}$/.test(f.id) ? f.id : uid(type),
      type,
      name: String(f.name || '').trim().slice(0, 60),
      x: num(f.x, b.x) * scale,
      y: num(f.y, b.y) * scale,
      w: Math.max(4, num(f.w ?? f.width, b.w) * scale),
      h: Math.max(4, num(f.h ?? f.height, b.h) * scale),
      rotation: num(f.rotation, 0),
      opacity: clamp(num(f.opacity, 1), 0, 1),
      locked: !!f.locked,
      visible: f.visible !== false,
      groupId: typeof f.groupId === 'string' ? f.groupId.slice(0, 64) : '',
      lockRatio: f.lockRatio !== undefined ? !!f.lockRatio : type === 'image',
      natW: Math.max(0, Number(f.natW) || 0),
      natH: Math.max(0, Number(f.natH) || 0),
      repeatAllPages: !isFieldLike && !!f.repeatAllPages,
      linkType: ['none', 'url', 'page'].includes(f.linkType) ? f.linkType : 'none',
      linkUrl: String(f.linkUrl || '').trim().slice(0, 500),
      linkPage: Math.max(1, Math.round(num(f.linkPage, 1))),
      buttonLabel: String(f.buttonLabel ?? b.buttonLabel ?? 'Botão').slice(0, 80),
      buttonAction: ['reset', 'print', 'url', 'page'].includes(f.buttonAction) ? f.buttonAction : (b.buttonAction || 'reset'),
      flipX: !!f.flipX,
      flipY: !!f.flipY,
      fill: (fillR && fillR !== 'transparent' && fillR !== 'none') ? normalizeHex(fillR, b.fill) : b.fill,
      fillTransparent: !!(f.fillTransparent ?? (fillR === 'transparent' || fillR === 'none')),
      fillMode: f.fillMode === 'gradient' ? 'gradient' : 'solid',
      gradType: f.gradType === 'radial' ? 'radial' : 'linear',
      gradColor2: normalizeHex(f.gradColor2 || '#6366f1', '#6366f1'),
      gradAngle: ((Math.round(num(f.gradAngle, 135)) % 360) + 360) % 360,
      stroke: (strR && strR !== 'transparent' && strR !== 'none') ? normalizeHex(strR, b.stroke) : b.stroke,
      strokeTransparent: !!(f.strokeTransparent ?? (strR === 'transparent' || strR === 'none')),
      strokeWidth: clamp(num(f.strokeWidth ?? f.borderWidth, b.strokeWidth), 0, 40),
      borderStyle: validBorderStyles.includes(f.borderStyle) ? f.borderStyle : 'solid',
      shadowOn: !!f.shadowOn,
      shadowAboveHighlight: !!f.shadowAboveHighlight,
      shadowColor: normalizeHex(f.shadowColor || '#0f172a', '#0f172a'),
      shadowBlur: clamp(num(f.shadowBlur, 8), 0, 40),
      shadowX: clamp(num(f.shadowX, 2), -30, 30),
      shadowY: clamp(num(f.shadowY, 4), -30, 30),
      themeFill: ['none', 'primary', 'accent'].includes(f.themeFill) ? f.themeFill : 'none',
      themeText: ['none', 'primary', 'accent'].includes(f.themeText) ? f.themeText : 'none',
      themeFont: ['none', 'title', 'body'].includes(f.themeFont) ? f.themeFont : 'none',
      shape: validShapes.includes(f.shape || f.shapeType) ? (f.shape || f.shapeType) : (b.shape || 'rect'),
      lineStartX: clamp(num(f.lineStartX, b.lineStartX), 0, 1),
      lineStartY: clamp(num(f.lineStartY, b.lineStartY), 0, 1),
      lineEndX: clamp(num(f.lineEndX, b.lineEndX), 0, 1),
      lineEndY: clamp(num(f.lineEndY, b.lineEndY), 0, 1),
      borderRadius: clamp(num(f.borderRadius ?? f.radius, b.borderRadius ?? 10), 0, 200),
      sides: clamp(Math.round(num(f.sides, 6)), 3, 12),
      text: Array.isArray(f.runs) && f.runs.length && App.richText
        ? App.richText.runsToPlainText(App.richText.normalizeRuns(f.runs))
        : String(f.text ?? b.text ?? ''),
      runs: Array.isArray(f.runs) && f.runs.length && App.richText
        ? App.richText.normalizeRuns(f.runs)
        : null,
      isPdfCover: !!f.isPdfCover,
      fontFamily: sanitizeFontName(f.fontFamily || b.fontFamily || 'Jost', 'Jost'),
      fontSize: clamp(num(f.fontSize, b.fontSize || 14), 4, 200),
      bold: !!(f.bold || f.fontWeight === 'bold' || Number(f.fontWeight) >= 600),
      italic: !!(f.italic || f.fontStyle === 'italic'),
      underline: !!f.underline,
      strike: !!(f.strike || f.strikethrough),
      color: normalizeHex(f.color || b.color || '#0f172a', '#0f172a'),
      align: ['left', 'center', 'right', 'justify'].includes(f.align) ? f.align : (b.align || 'left'),
      vAlign: ['top', 'middle', 'bottom'].includes(f.vAlign) ? f.vAlign : (b.vAlign || 'top'),
      textCase: ['none', 'uppercase', 'lowercase', 'capitalize'].includes(f.textCase) ? f.textCase : 'none',
      listType: ['none', 'bullet', 'number'].includes(f.listType) ? f.listType : 'none',
      letterSpacing: clamp(num(f.letterSpacing, 0), -10, 50),
      lineHeight: clamp(num(f.lineHeight, 1.25), 0.5, 4),
      paragraphSpacingBefore: clamp(num(f.paragraphSpacingBefore, 0), 0, 80),
      highlight: sanitizeColor(f.highlight || f.highlightColor, 'transparent', true),
      textStrokeOn: !!(f.textStrokeOn || f.textStroke),
      textStrokeColor: normalizeHex(f.textStrokeColor || '#000000', '#000000'),
      textStrokeWidth: clamp(num(f.textStrokeWidth, 0.75), 0, 15),
      editableField: !!f.editableField,
      padH: clamp(num(f.padH, 0), -10, 40),
      padV: clamp(num(f.padV, 0), -10, 40),
      fieldName: String(f.fieldName || b.fieldName || uid('campo')).slice(0, 80),
      radioValue: String(f.radioValue ?? b.radioValue ?? 'opcao_1').slice(0, 80),
      placeholder: String(f.placeholder ?? f.defaultValue ?? ''),
      fieldFont: sanitizeFontName(f.fieldFont || f.fontFamily || 'Jost', 'Jost'),
      fieldSizeMode: ['auto', 'autoMax', 'fixed'].includes(mode) ? mode : 'auto',
      fieldFontSize: clamp(num(f.fieldFontSize, 12), 4, 200),
      multiline: type === 'dropdown' ? false : (f.multiline !== undefined ? !!f.multiline : mode === 'autoMax'),
      fieldAlign: ['left', 'center', 'right'].includes(f.fieldAlign || f.align) ? (f.fieldAlign || f.align) : 'left',
      fieldColor: normalizeHex(f.fieldColor || f.color || '#0f172a', '#0f172a'),
      maxLength: clamp(Math.round(num(f.maxLength, 0)), 0, 500),
      comb: type === 'dropdown' ? false : !!f.comb,
      readOnly: !!f.readOnly,
      tabOrder: Math.max(0, Math.round(num(f.tabOrder, 0))),
      formula: type === 'dropdown' ? '' : String(f.formula || '').trim().slice(0, 240),
      numDecimals: [-1, 0, 2, 3].includes(Number(f.numDecimals)) ? Number(f.numDecimals) : -1,
      checked: !!f.checked,
      options: Array.isArray(f.options) ? f.options.map((o) => String(o ?? '')) : (b.options || ['Opção 1', 'Opção 2']),
      assetId,
      imgMask: ['none', 'rounded', 'ellipse', 'diamond', 'hexagon', 'triangle', 'star'].includes(f.imgMask) ? f.imgMask : 'none',
      imgRadius: clamp(num(f.imgRadius, 0), 0, 200),
      cropT: clamp(num(f.cropT, 0), 0, 45),
      cropR: clamp(num(f.cropR, 0), 0, 45),
      cropB: clamp(num(f.cropB, 0), 0, 45),
      cropL: clamp(num(f.cropL, 0), 0, 45),
      brightness: clamp(num(f.brightness, 100), 20, 200),
      contrast: clamp(num(f.contrast, 100), 20, 200),
      saturate: clamp(num(f.saturate, 100), 0, 200),
      ...(type === 'connector'
        ? (() => {
            const x1 = num(f.x1, num(f.x, b.x1)) * scale;
            const y1 = num(f.y1, num(f.y, b.y1)) * scale;
            const x2 = num(f.x2, x1 + num(f.w ?? f.width, 140) * scale);
            const y2 = num(f.y2, y1);
            const validHeads = ['none', 'arrow', 'open', 'dot', 'diamond'];
            return {
              x1,
              y1,
              x2,
              y2,
              x: Math.min(x1, x2),
              y: Math.min(y1, y2),
              w: Math.max(12, Math.abs(x2 - x1)),
              h: Math.max(12, Math.abs(y2 - y1)),
              rotation: 0,
              fillTransparent: true,
              connStyle: ['straight', 'elbow', 'curved'].includes(f.connStyle) ? f.connStyle : 'straight',
              startHead: validHeads.includes(f.startHead) ? f.startHead : 'none',
              endHead: validHeads.includes(f.endHead) ? f.endHead : 'arrow',
              headSize: clamp(Math.round(num(f.headSize, 8)), 4, 24),
              startAnchor: sanitizeAnchor(f.startAnchor),
              endAnchor: sanitizeAnchor(f.endAnchor),
            };
          })()
        : {}),
            ...(type === 'table'
        ? (() => {
            const rows = clamp(Math.round(num(f.rows, 4)), 1, 40);
            const cols = clamp(Math.round(num(f.cols, 3)), 1, 20);
            const headerRow = f.headerRow !== undefined ? !!f.headerRow : true;
            return {
              rows,
              cols,
              colWidths: normalizeRatios(f.colWidths, cols),
              rowHeights: normalizeRatios(f.rowHeights, rows),
              gridBorderMode: ['all', 'horizontal', 'outer', 'none'].includes(f.gridBorderMode) ? f.gridBorderMode : 'all',
              cellPadX: clamp(num(f.cellPadX, 5), 0, 24),
              cellPadY: clamp(num(f.cellPadY, 3), 0, 24),
              headerRow,
              headerBg: normalizeHex(f.headerBg || '#1e293b', '#1e293b'),
              headerColor: normalizeHex(f.headerColor || '#ffffff', '#ffffff'),
              zebraOn: f.zebraOn !== undefined ? !!f.zebraOn : true,
              zebraColor: normalizeHex(f.zebraColor || '#f8fafc', '#f8fafc'),
              cells: Array.isArray(f.cells)
                ? normalizeTableCells(f.cells, rows, cols)
                : buildDefaultTableCells(rows, cols, headerRow),
            };
          })()
        : {}),
    };
  }

  function normalizeDoc(raw) {
    if (!raw || typeof raw !== 'object') return blankDoc();

    const importedAssets = raw.assets && typeof raw.assets === 'object' ? raw.assets : null;
    if (importedAssets) {
      for (const [id, dataUrl] of Object.entries(importedAssets)) {
        registerAsset(dataUrl, id);
      }
    }

    const importedPdfs = raw.pdfAssets && typeof raw.pdfAssets === 'object' ? raw.pdfAssets : null;
    if (importedPdfs) {
      for (const [id, b64] of Object.entries(importedPdfs)) {
        const bytes = base64ToBytes(b64);
        if (bytes) registerPdfAsset(bytes, id);
      }
    }

    const src = Array.isArray(raw)
      ? { pages: raw }
      : (raw.doc?.pages ? raw.doc : raw.project?.pages ? raw.project : raw);

    const unit = raw.unit || src.unit;
    const scale = unit === 'mm' ? MM_TO_PT : unit === 'px96' ? (72 / 96) : 1;
    const pages = Array.isArray(src.pages) && src.pages.length ? src.pages : [blankPage()];
    const rawMeta = src.meta || raw.meta || {};
    const rawTheme = src.theme || raw.theme || {};

    return {
      title: String(src.title || raw.title || 'Documento sem título').slice(0, 120),
      meta: {
        author: String(rawMeta.author || '').slice(0, 120),
        subject: String(rawMeta.subject || '').slice(0, 200),
        keywords: String(rawMeta.keywords || '').slice(0, 240),
        pageLayout: ['SinglePage', 'OneColumn', 'TwoPageLeft'].includes(rawMeta.pageLayout) ? rawMeta.pageLayout : 'SinglePage',
        pageMode: ['UseNone', 'UseOutlines', 'FullScreen'].includes(rawMeta.pageMode) ? rawMeta.pageMode : 'UseNone',
      },
      theme: {
        primary: normalizeHex(rawTheme.primary || '#2563eb', '#2563eb'),
        accent: normalizeHex(rawTheme.accent || '#10b981', '#10b981'),
        titleFont: sanitizeFontName(rawTheme.titleFont || 'Jost', 'Jost'),
        bodyFont: sanitizeFontName(rawTheme.bodyFont || 'Inter', 'Inter'),
      },
      pages: pages.map((p) => {
        const w = Math.max(100, Number(p.w ?? p.width ?? PRESETS.A4.w) * scale);
        const h = Math.max(100, Number(p.h ?? p.height ?? PRESETS.A4.h) * scale);
        let bgAssetId = '';
        if (p.bgAssetId && S.assets[p.bgAssetId]) bgAssetId = p.bgAssetId;
        else if (p.bgImg) bgAssetId = registerAsset(p.bgImg, p.bgAssetId || '');

        return {
          id: typeof p.id === 'string' && /^[a-zA-Z0-9_-]{2,64}$/.test(p.id) ? p.id : uid('pg'),
          preset: PRESETS[p.preset] || p.preset === 'CUSTOM' ? p.preset : 'CUSTOM',
          orientation: w > h ? 'landscape' : 'portrait',
          w,
          h,
          bg: normalizeHex(p.bg || p.backgroundColor || '#ffffff', '#ffffff'),
          bgAssetId,
          bgOp: Number.isFinite(Number(p.bgOp)) ? clamp(Number(p.bgOp), 0.05, 1) : 1,
          bgPdfId: typeof p.bgPdfId === 'string' && S.pdfAssets[p.bgPdfId] ? p.bgPdfId : '',
          bgPdfPageIdx: Math.max(0, Math.round(Number(p.bgPdfPageIdx) || 0)),
          bgPdfRotate: ((Math.round(Number(p.bgPdfRotate) || 0) % 360) + 360) % 360,
          bookmarkTitle: String(p.bookmarkTitle || '').trim().slice(0, 120),
          notes: String(p.notes || '').slice(0, 8000),
          guides: {
            v: Array.isArray(p.guides?.v)
              ? p.guides.v.map(Number).filter((n) => Number.isFinite(n))
              : [],
            h: Array.isArray(p.guides?.h)
              ? p.guides.h.map(Number).filter((n) => Number.isFinite(n))
              : [],
          },
          elements: Array.isArray(p.elements) ? p.elements.map((e) => normalizeElement(e, scale)) : [],
        };
      }),
    };
  }

  // =========================================================================
  // 4. HELPERS DE CAMPOS ACROFORM, CORES, PDF BASE, FÓRMULAS E TEMA GLOBAL
  // =========================================================================
  function collectFieldNames(excludeIds = new Set()) {
    const used = new Set();
    for (const page of S.doc.pages || []) {
      for (const el of page.elements || []) {
        if (el.type === 'table' && Array.isArray(el.cells)) {
          for (let r = 0; r < el.rows; r++) {
            for (let c = 0; c < el.cols; c++) {
              const cell = el.cells[r]?.[c];
              if (cell && !cell.mergedInto && cell.editable && cell.fieldName) {
                if (!excludeIds.has(`${el.id}:${r}:${c}`)) used.add(String(cell.fieldName));
              }
            }
          }
        } else if (!excludeIds.has(el.id) && isAcroField(el) && el.fieldName) {
          used.add(String(el.fieldName));
        }
      }
    }
    return used;
  }

  function hasTableCellNameConflict(tableEl, r, c) {
    const cell = tableEl?.cells?.[r]?.[c];
    if (!cell || !cell.editable || !cell.fieldName) return false;
    const used = collectFieldNames(new Set([`${tableEl.id}:${r}:${c}`]));
    return used.has(String(cell.fieldName));
  }

  function hasFieldNameConflict(targetEl) {
    if (!targetEl || !isAcroField(targetEl) || !targetEl.fieldName) return false;
    const name = String(targetEl.fieldName);
    for (const page of S.doc.pages || []) {
      for (const el of page.elements || []) {
        if (el.type === 'table' && Array.isArray(el.cells)) {
          for (let r = 0; r < el.rows; r++) {
            for (let c = 0; c < el.cols; c++) {
              const cell = el.cells[r]?.[c];
              if (cell && !cell.mergedInto && cell.editable && String(cell.fieldName) === name) return true;
            }
          }
          continue;
        }
        if (el.id === targetEl.id || !isAcroField(el)) continue;
        if (String(el.fieldName) !== name) continue;
        if (targetEl.type === 'radio' && el.type === 'radio') continue;
        return true;
      }
    }
    return false;
  }

  function hasRadioValueConflict(targetEl) {
    if (!targetEl || targetEl.type !== 'radio') return false;
    const group = String(targetEl.fieldName || '');
    const val = String(targetEl.radioValue || '');
    if (!group || !val) return false;
    for (const page of S.doc.pages || []) {
      for (const el of page.elements || []) {
        if (el.id === targetEl.id || el.type !== 'radio') continue;
        if (String(el.fieldName) === group && String(el.radioValue) === val) return true;
      }
    }
    return false;
  }

  function nextRadioValue(groupName, rawValue = 'opcao_1', extraUsed = null) {
    const used = extraUsed || new Set();
    if (!extraUsed) {
      for (const page of S.doc.pages || []) {
        for (const el of page.elements || []) {
          if (el.type === 'radio' && String(el.fieldName) === String(groupName) && el.radioValue) {
            used.add(String(el.radioValue));
          }
        }
      }
    }

    const base = String(rawValue || 'opcao_1').trim();
    if (!used.has(base)) {
      used.add(base);
      return base;
    }

    const match = base.match(/^(.*?)_(\d+)$/);
    const root = match && match[1] ? match[1] : base;
    let seq = match ? Number(match[2]) + 1 : 2;
    let candidate = `${root}_${seq}`;
    while (used.has(candidate)) {
      seq++;
      candidate = `${root}_${seq}`;
    }
    used.add(candidate);
    return candidate;
  }

  function nextFieldName(rawName, extraUsed = null) {
    const used = extraUsed || collectFieldNames();
    const cleaned = String(rawName || 'campo')
      .trim()
      .replace(/(?:_copia|_copy)+$/i, '') || 'campo';

    const match = cleaned.match(/^(.*?)_(\d+)$/);
    const root = match && match[1] ? match[1] : cleaned;
    let seq = match ? Number(match[2]) + 1 : 2;

    let candidate = `${root}_${seq}`;
    while (used.has(candidate)) {
      seq++;
      candidate = `${root}_${seq}`;
    }
    used.add(candidate);
    return candidate;
  }

  function getOrderedAcroFields(page) {
    const indexed = [];
    (page?.elements || []).forEach((el, idx) => {
      if (el.visible === false || !isAcroField(el)) return;
      indexed.push({ el, idx });
    });

    indexed.sort((a, b) => {
      const ta = a.el.tabOrder > 0 ? a.el.tabOrder : Number.MAX_SAFE_INTEGER;
      const tb = b.el.tabOrder > 0 ? b.el.tabOrder : Number.MAX_SAFE_INTEGER;
      if (ta !== tb) return ta - tb;
      return a.idx - b.idx;
    });

    return indexed.map((item) => item.el);
  }

  function collectDocumentColors() {
    const colors = new Set();
    const addIfValid = (raw, isTransparent = false) => {
      if (isTransparent || !raw || raw === 'transparent' || raw === 'none') return;
      const hex = normalizeHex(raw, '');
      if (hex) colors.add(hex);
    };

    for (const page of S.doc.pages || []) {
      addIfValid(page.bg);
      for (const el of page.elements || []) {
        addIfValid(el.fill, el.fillTransparent);
        if (!el.fillTransparent && el.fillMode === 'gradient') addIfValid(el.gradColor2);
        addIfValid(el.stroke, el.strokeTransparent || !el.strokeWidth);
        if (el.type === 'text' || (el.type === 'shape' && !el.editableField && el.text && el.text.trim())) {
          addIfValid(el.color);
          addIfValid(el.highlight);
          if (el.textStrokeOn) addIfValid(el.textStrokeColor);
        }
        if (el.type === 'table') {
          if (el.headerRow) { addIfValid(el.headerBg); addIfValid(el.headerColor); }
          if (el.zebraOn) addIfValid(el.zebraColor);
          addIfValid(el.color);
          for (let r = 0; r < el.rows; r++) {
            for (let c = 0; c < el.cols; c++) {
              const cell = el.cells?.[r]?.[c];
              if (cell && !cell.mergedInto) { addIfValid(cell.bg); addIfValid(cell.color); }
            }
          }
        }
        if (isFieldEl(el) || el.type === 'button') {
          addIfValid(el.fieldColor);
        }
      }
    }

    return Array.from(colors).slice(0, 18);
  }

  function bytesToBase64(bytes) {
    if (!bytes || !bytes.length) return '';
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    if (typeof b64 !== 'string' || !b64.trim()) return null;
    try {
      const bin = atob(b64.trim());
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch {
      return null;
    }
  }

  function registerPdfAsset(rawBytes, preferredId = '') {
    const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes || 0);
    if (!bytes.byteLength) return '';
    const id = preferredId && /^[a-zA-Z0-9_-]+$/.test(preferredId) ? preferredId : uid('pdf');
    S.pdfAssets[id] = bytes;
    App.storage?.savePdfAsset?.(id, bytes);
    return id;
  }

  function resolvePdfAsset(pdfId) {
    return pdfId && S.pdfAssets[pdfId] ? S.pdfAssets[pdfId] : null;
  }

  function getActiveMergeContext(mergeRowOverride = undefined, rowInfoOverride = null) {
    if (mergeRowOverride !== undefined) {
      return { row: mergeRowOverride, info: rowInfoOverride };
    }
    const mm = S.csvMerge;
    if (mm && mm.previewRowIdx >= 0 && mm.rows[mm.previewRowIdx]) {
      return {
        row: mm.rows[mm.previewRowIdx],
        info: { rowNum: mm.previewRowIdx + 1, totalRows: mm.rows.length },
      };
    }
    return { row: null, info: null };
  }

  function lookupRowValue(row, key) {
    if (!row || !key) return undefined;
    const k = String(key).trim();
    if (Object.prototype.hasOwnProperty.call(row, k)) return row[k];
    const lower = k.toLowerCase();
    for (const rk of Object.keys(row)) {
      if (rk.toLowerCase() === lower) return row[rk];
    }
    return undefined;
  }

  function isTruthyCsv(val) {
    const s = String(val ?? '').trim().toLowerCase();
    return ['1', 'true', 'sim', 's', 'yes', 'y', 'x', 'ok', 'marcado', 'checked'].includes(s);
  }

  function resolveTemplateVars(text, pageIdx = S.pageIdx, mergeRowOverride = undefined, rowInfoOverride = null) {
    const total = S.doc.pages?.length || 1;
    const today = new Date().toLocaleDateString('pt-BR');
    const { row, info } = App.csv?.getActiveMergeContext?.(mergeRowOverride, rowInfoOverride) || { row: null, info: null };

    let out = String(text ?? '')
      .replace(/\{\{\s*page\s*\}\}/gi, String(pageIdx + 1))
      .replace(/\{\{\s*totalPages\s*\}\}/gi, String(total))
      .replace(/\{\{\s*title\s*\}\}/gi, S.doc.title || 'Documento sem título')
      .replace(/\{\{\s*date\s*\}\}/gi, today);

    if (info) {
      out = out
        .replace(/\{\{\s*row\s*\}\}/gi, String(info.rowNum))
        .replace(/\{\{\s*totalRows\s*\}\}/gi, String(info.totalRows));
    }

    if (row) {
      out = out.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (full, colName) => {
        const val = App.csv?.lookupRowValue?.(row, colName);
        return val !== undefined ? String(val) : full;
      });
    }

    return out;
  }

  function getMasterElementsForPage(targetPageIdx) {
    const masters = [];
    (S.doc.pages || []).forEach((page, idx) => {
      if (idx === targetPageIdx) return;
      for (const el of page.elements || []) {
        if (el.visible !== false && el.repeatAllPages && !isAcroField(el)) {
          masters.push({ el, sourcePageIdx: idx });
        }
      }
    });
    return masters;
  }

  function tokenizeFormula(rawFormula) {
    const cleaned = String(rawFormula || '').trim().replace(/^=\s*/, '');
    if (!cleaned) return { ok: true, empty: true, tokens: [] };

    const tokens = [];
    let i = 0;
    while (i < cleaned.length) {
      const ch = cleaned[i];
      if (/\s/.test(ch)) { i++; continue; }

      if (/\d/.test(ch) || (ch === '.' && /\d/.test(cleaned[i + 1] || ''))) {
        let numStr = '';
        let dots = 0;
        while (i < cleaned.length && /[\d.]/.test(cleaned[i])) {
          if (cleaned[i] === '.') dots++;
          if (dots > 1) return { ok: false, error: 'Número decimal inválido.' };
          numStr += cleaned[i++];
        }
        tokens.push({ type: 'num', value: Number(numStr) });
        continue;
      }

      if ('+-*/'.includes(ch)) { tokens.push({ type: 'op', value: ch }); i++; continue; }
      if (ch === '(' || ch === ')') { tokens.push({ type: 'paren', value: ch }); i++; continue; }
      if (ch === ',') { tokens.push({ type: 'comma', value: ',' }); i++; continue; }

      if (/[a-zA-Z_]/.test(ch)) {
        let id = '';
        while (i < cleaned.length && /[a-zA-Z0-9_-]/.test(cleaned[i])) id += cleaned[i++];
        tokens.push({ type: 'id', value: id });
        continue;
      }

      return { ok: false, error: `Caractere não suportado na fórmula: "${ch}"` };
    }

    return { ok: true, empty: false, tokens };
  }

  function parseAndEvalTokens(tokens, getFieldValue) {
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];

    const FUNC_MAP = {
      SUM: (args) => args.reduce((a, b) => a + b, 0),
      SOMA: (args) => args.reduce((a, b) => a + b, 0),
      AVG: (args) => (args.length ? args.reduce((a, b) => a + b, 0) / args.length : 0),
      MEDIA: (args) => (args.length ? args.reduce((a, b) => a + b, 0) / args.length : 0),
      MIN: (args) => (args.length ? Math.min(...args) : 0),
      MAX: (args) => (args.length ? Math.max(...args) : 0),
    };

    function parseExpr() {
      let left = parseTerm();
      while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = next().value;
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }

    function parseTerm() {
      let left = parseUnary();
      while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
        const op = next().value;
        const right = parseUnary();
        left = op === '*' ? left * right : (right === 0 ? 0 : left / right);
      }
      return left;
    }

    function parseUnary() {
      if (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = next().value;
        const val = parseUnary();
        return op === '-' ? -val : val;
      }
      return parsePrimary();
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) throw new Error('Expressão incompleta.');

      if (tok.type === 'num') { next(); return tok.value; }
      if (tok.type === 'paren' && tok.value === '(') {
        next();
        const val = parseExpr();
        if (peek()?.type !== 'paren' || peek()?.value !== ')') throw new Error('Parêntese ")" ausente.');
        next();
        return val;
      }
      if (tok.type === 'id') {
        next();
        const upper = tok.value.toUpperCase();
        if (peek()?.type === 'paren' && peek()?.value === '(') {
          if (!FUNC_MAP[upper]) throw new Error(`Função desconhecida: ${tok.value}`);
          next();
          const args = [];
          if (!(peek()?.type === 'paren' && peek()?.value === ')')) {
            args.push(parseExpr());
            while (peek()?.type === 'comma') { next(); args.push(parseExpr()); }
          }
          if (peek()?.type !== 'paren' || peek()?.value !== ')') throw new Error(`Parêntese ")" ausente em ${tok.value}().`);
          next();
          return FUNC_MAP[upper](args);
        }
        return getFieldValue(tok.value);
      }
      throw new Error(`Token inesperado: "${tok.value}"`);
    }

    const result = parseExpr();
    if (pos < tokens.length) throw new Error(`Token extra inesperado: "${tokens[pos].value}"`);
    return Number.isFinite(result) ? result : 0;
  }

  function formatCalculatedNumber(num, decimals = -1) {
    const safe = Number.isFinite(num) ? num : 0;
    const dec = Number(decimals);
    if (dec >= 0) return safe.toFixed(dec);
    return String(Math.round(safe * 10000) / 10000);
  }

  function compileFormulaToAcroJS(rawFormula, decimals = -1, resolvePdfName = (n) => n) {
    const tokRes = tokenizeFormula(rawFormula);
    if (!tokRes.ok) return { ok: false, error: tokRes.error, js: '' };
    if (tokRes.empty) return { ok: true, empty: true, js: '' };

    try {
      parseAndEvalTokens(tokRes.tokens, () => 1);
    } catch (err) {
      return { ok: false, error: err.message, js: '' };
    }

    const FN_JS = { SUM: '__sum', SOMA: '__sum', AVG: '__avg', MEDIA: '__avg', MIN: '__min', MAX: '__max' };
    const exprParts = tokRes.tokens.map((t, idx) => {
      if (t.type === 'num') return String(t.value);
      if (t.type === 'op' || t.type === 'paren' || t.type === 'comma') return t.value;
      if (t.type === 'id') {
        const nextTok = tokRes.tokens[idx + 1];
        if (nextTok?.type === 'paren' && nextTok.value === '(') {
          return FN_JS[t.value.toUpperCase()] || '__sum';
        }
        const pdfFieldName = String(resolvePdfName(t.value)).replace(/["\\]/g, '');
        return `__val("${pdfFieldName}")`;
      }
      return '';
    });

    const dec = Number(decimals);
    const fmtLine = dec >= 0
      ? `event.value=__r.toFixed(${dec});`
      : 'event.value=String(Math.round(__r*10000)/10000);';

    const js =
      `(function(doc){` +
      `function __val(n){var f=doc.getField(n);if(!f)return 0;var s=String(f.valueAsString||f.value||"").replace(/\\s+/g,"").replace(",",".");var v=parseFloat(s);return isNaN(v)?0:v;}` +
      `function __sum(){var t=0;for(var i=0;i<arguments.length;i++)t+=(Number(arguments[i])||0);return t;}` +
      `function __avg(){return arguments.length?__sum.apply(null,arguments)/arguments.length:0;}` +
      `function __min(){return arguments.length?Math.min.apply(null,arguments):0;}` +
      `function __max(){return arguments.length?Math.max.apply(null,arguments):0;}` +
      `var __r=(${exprParts.join(' ')});` +
      `if(!isFinite(__r)||isNaN(__r))__r=0;` +
      `${fmtLine}` +
      `})(this);`;

    return { ok: true, empty: false, js };
  }

  function evaluateFormulaPreview(el, visited = new Set(), mergeRowOverride = undefined) {
    if (!el || !el.formula || !el.formula.trim()) return { ok: true, value: '' };
    const tokRes = tokenizeFormula(el.formula);
    if (!tokRes.ok) return { ok: false, error: tokRes.error, value: '' };
    if (tokRes.empty) return { ok: true, value: '' };

    const { row } = App.csv?.getActiveMergeContext?.(mergeRowOverride) || { row: null, info: null };

    const lookupValue = (fieldName) => {
      if (visited.has(fieldName)) return 0;
      const csvDirect = App.csv?.lookupRowValue?.(row, fieldName);

      for (const page of S.doc.pages || []) {
        for (const item of page.elements || []) {
          if (item.visible === false || !isAcroField(item)) continue;
          if (String(item.fieldName) !== String(fieldName)) continue;

          if (item.formula && item.formula.trim()) {
            const nextVisited = new Set(visited);
            nextVisited.add(fieldName);
            const sub = evaluateFormulaPreview(item, nextVisited, mergeRowOverride);
            const n = parseFloat(String(sub.value).replace(',', '.'));
            return Number.isFinite(n) ? n : 0;
          }

          const srcVal = csvDirect !== undefined ? csvDirect : (item.placeholder || '');
          const raw = String(srcVal).replace(/\s+/g, '').replace(',', '.');
          const n = parseFloat(raw);
          return Number.isFinite(n) ? n : 0;
        }
      }

      if (csvDirect !== undefined) {
        const raw = String(csvDirect).replace(/\s+/g, '').replace(',', '.');
        const n = parseFloat(raw);
        return Number.isFinite(n) ? n : 0;
      }
      return 0;
    };

    try {
      const nextVisited = new Set(visited);
      if (el.fieldName) nextVisited.add(el.fieldName);
      const val = parseAndEvalTokens(tokRes.tokens, lookupValue);
      return { ok: true, value: formatCalculatedNumber(val, el.numDecimals) };
    } catch (err) {
      return { ok: false, error: err.message, value: '' };
    }
  }

  function applyThemeToDoc() {
    const th = S.doc.theme;
    if (!th) return;

    for (const page of S.doc.pages || []) {
      for (const el of page.elements || []) {
        if (el.themeFill === 'primary' || el.themeFill === 'accent') {
          if (el.type === 'table') el.headerBg = th[el.themeFill];
          else if (el.type === 'connector') { el.stroke = th[el.themeFill]; el.strokeTransparent = false; }
          else { el.fill = th[el.themeFill]; el.fillTransparent = false; }
        }
        if (el.themeText === 'primary' || el.themeText === 'accent') {
          const col = th[el.themeText];
          if (isFieldEl(el) || el.type === 'button') el.fieldColor = col;
          else el.color = col;
        }
        if (el.themeFont === 'title' || el.themeFont === 'body') {
          const fm = el.themeFont === 'title' ? th.titleFont : th.bodyFont;
          if (isFieldEl(el) || el.type === 'button') el.fieldFont = fm;
          else el.fontFamily = fm;
        }
      }
    }
  }

  function extractPaintStyle(el) {
    if (!el) return null;
    const isF = isFieldEl(el) || el.type === 'button';
    return {
      opacity: el.opacity,
      fill: el.fill,
      fillTransparent: el.fillTransparent,
      fillMode: el.fillMode,
      gradType: el.gradType,
      gradColor2: el.gradColor2,
      gradAngle: el.gradAngle,
      stroke: el.stroke,
      strokeTransparent: el.strokeTransparent,
      strokeWidth: el.strokeWidth,
      borderStyle: el.borderStyle,
      borderRadius: el.borderRadius,
      shadowOn: el.shadowOn,
      shadowAboveHighlight: el.shadowAboveHighlight,
      shadowColor: el.shadowColor,
      shadowBlur: el.shadowBlur,
      shadowX: el.shadowX,
      shadowY: el.shadowY,
      fontFamily: isF ? el.fieldFont : el.fontFamily,
      fontSize: isF ? el.fieldFontSize : el.fontSize,
      color: isF ? el.fieldColor : el.color,
      align: isF ? el.fieldAlign : el.align,
      bold: el.bold,
      italic: el.italic,
      underline: el.underline,
      strike: el.strike,
      vAlign: el.vAlign,
      lineHeight: el.lineHeight,
      paragraphSpacingBefore: el.paragraphSpacingBefore,
      letterSpacing: el.letterSpacing,
      highlight: el.highlight,
      textStrokeOn: el.textStrokeOn,
      textStrokeColor: el.textStrokeColor,
      textStrokeWidth: el.textStrokeWidth,
      themeFill: el.themeFill,
      themeText: el.themeText,
      themeFont: el.themeFont,
    };
  }

  function applyPaintStyle(target, style) {
    if (!target || !style || target.locked) return;
    Object.assign(target, {
      opacity: style.opacity,
      fill: style.fill,
      fillTransparent: style.fillTransparent,
      fillMode: style.fillMode,
      gradType: style.gradType,
      gradColor2: style.gradColor2,
      gradAngle: style.gradAngle,
      stroke: style.stroke,
      strokeTransparent: style.strokeTransparent,
      strokeWidth: style.strokeWidth,
      borderStyle: style.borderStyle,
      shadowOn: style.shadowOn,
      shadowAboveHighlight: style.shadowAboveHighlight,
      shadowColor: style.shadowColor,
      shadowBlur: style.shadowBlur,
      shadowX: style.shadowX,
      shadowY: style.shadowY,
      themeFill: style.themeFill,
      themeText: style.themeText,
      themeFont: style.themeFont,
    });

    if (target.type === 'shape' && target.shape === 'rounded-rect') {
      target.borderRadius = style.borderRadius;
    }

    const isF = isFieldEl(target) || target.type === 'button';
    if (isF) {
      target.fieldFont = style.fontFamily;
      target.fieldColor = style.color;
      target.fieldAlign = style.align;
      if (target.type === 'button' || target.fieldSizeMode !== 'auto') {
        target.fieldFontSize = style.fontSize;
      }
      target.bold = style.bold;
      target.italic = style.italic;
    } else if (target.type === 'text' || (target.type === 'shape' && !target.editableField)) {
      App.richText?.clearRuns?.(target);
      target.fontFamily = style.fontFamily;
      target.fontSize = style.fontSize;
      target.color = style.color;
      target.align = style.align;
      target.bold = style.bold;
      target.italic = style.italic;
      target.underline = style.underline;
      target.strike = style.strike;
      target.vAlign = style.vAlign;
      target.lineHeight = style.lineHeight;
      target.paragraphSpacingBefore = style.paragraphSpacingBefore;
      target.letterSpacing = style.letterSpacing;
      target.highlight = style.highlight;
      target.textStrokeOn = style.textStrokeOn;
      target.textStrokeColor = style.textStrokeColor;
      target.textStrokeWidth = style.textStrokeWidth;
    }
  }

  // =========================================================================
  // 5. FORMATAÇÃO MISTA NO MESMO TEXTO (RICH TEXT RUNS)
  // =========================================================================
  const RUN_STYLE_KEYS = ['bold', 'italic', 'underline', 'strike', 'color', 'fontSize', 'highlight'];

  function cleanRunStyle(raw) {
    const out = {};
    if (typeof raw?.bold === 'boolean') out.bold = raw.bold;
    if (typeof raw?.italic === 'boolean') out.italic = raw.italic;
    if (typeof raw?.underline === 'boolean') out.underline = raw.underline;
    if (typeof raw?.strike === 'boolean') out.strike = raw.strike;
    if (typeof raw?.color === 'string' && raw.color.trim()) {
      const hex = normalizeHex(raw.color, '');
      if (hex) out.color = hex;
    }
    if (Number.isFinite(Number(raw?.fontSize)) && Number(raw.fontSize) > 0) {
      out.fontSize = clamp(Number(raw.fontSize), 4, 200);
    }
    if (typeof raw?.highlight === 'string' && raw.highlight.trim()) {
      out.highlight = sanitizeColor(raw.highlight, 'transparent', true);
    }
    return out;
  }

  function runsHaveSameStyle(a, b) {
    for (const k of RUN_STYLE_KEYS) {
      if (a[k] !== b[k]) return false;
    }
    return true;
  }

  function normalizeRuns(rawRuns) {
    if (!Array.isArray(rawRuns) || !rawRuns.length) return null;
    const merged = [];
    for (const raw of rawRuns) {
      const text = String(raw?.text ?? '');
      if (!text) continue;
      const run = { text, ...cleanRunStyle(raw) };
      const prev = merged[merged.length - 1];
      if (prev && runsHaveSameStyle(prev, run)) {
        prev.text += run.text;
      } else {
        merged.push(run);
      }
    }
    return merged.length ? merged : null;
  }

  function runsToPlainText(runs) {
    if (!Array.isArray(runs)) return '';
    return runs.map((r) => String(r?.text ?? '')).join('');
  }

  function hasMeaningfulRichRuns(runs) {
    if (!Array.isArray(runs) || !runs.length) return false;
    return runs.some((r) => RUN_STYLE_KEYS.some((k) => r[k] !== undefined));
  }

  function getBaseRunsForEl(el) {
    if (Array.isArray(el?.runs) && el.runs.length) {
      return el.runs.map((r) => ({ ...r }));
    }
    const txt = String(el?.text ?? '');
    return txt ? [{ text: txt }] : [];
  }

  /**
   * Aplica um estilo parcial apenas ao intervalo de caracteres [start, end) do texto.
   */
  function applyStyleToRange(el, start, end, stylePatch) {
    if (!el) return false;
    const text = String(el.text ?? '');
    const s = clamp(Math.min(start, end), 0, text.length);
    const e = clamp(Math.max(start, end), 0, text.length);
    if (s >= e) return false;

    const runs = getBaseRunsForEl(el);
    const out = [];
    let offset = 0;

    for (const run of runs) {
      const rStart = offset;
      const rEnd = offset + run.text.length;
      offset = rEnd;

      if (rEnd <= s || rStart >= e) {
        out.push({ ...run });
        continue;
      }

      if (rStart < s) {
        out.push({ ...run, text: run.text.slice(0, s - rStart) });
      }

      const midStart = Math.max(rStart, s) - rStart;
      const midEnd = Math.min(rEnd, e) - rStart;
      const midRun = { ...run, text: run.text.slice(midStart, midEnd), ...stylePatch };
      for (const k of RUN_STYLE_KEYS) {
        if (midRun[k] === undefined) delete midRun[k];
      }
      out.push(midRun);

      if (rEnd > e) {
        out.push({ ...run, text: run.text.slice(e - rStart) });
      }
    }

    const normalized = normalizeRuns(out);
    el.runs = hasMeaningfulRichRuns(normalized) ? normalized : null;
    el.text = normalized ? runsToPlainText(normalized) : text;
    return true;
  }

  /**
   * Lê o estilo efetivo (combinando estilo base do elemento + overrides dos runs)
   * no trecho selecionado [start, end).
   */
  function getRangeStyle(el, start, end) {
    const base = {
      bold: !!el.bold,
      italic: !!el.italic,
      underline: !!el.underline,
      strike: !!el.strike,
      color: normalizeHex(el.color, '#0f172a'),
      fontSize: Number(el.fontSize) || 14,
      highlight: sanitizeColor(el.highlight, 'transparent', true),
    };
    const text = String(el.text ?? '');
    const s = clamp(Math.min(start, end), 0, text.length);
    const e = clamp(Math.max(start, end), 0, text.length);
    if (s >= e || !Array.isArray(el.runs) || !el.runs.length) return base;

    const touched = [];
    let offset = 0;
    for (const run of el.runs) {
      const rStart = offset;
      const rEnd = offset + run.text.length;
      offset = rEnd;
      if (rEnd > s && rStart < e) {
        touched.push({
          bold: run.bold !== undefined ? run.bold : base.bold,
          italic: run.italic !== undefined ? run.italic : base.italic,
          underline: run.underline !== undefined ? run.underline : base.underline,
          strike: run.strike !== undefined ? run.strike : base.strike,
          color: run.color !== undefined ? run.color : base.color,
          fontSize: run.fontSize !== undefined ? run.fontSize : base.fontSize,
          highlight: run.highlight !== undefined ? run.highlight : base.highlight,
        });
      }
    }
    if (!touched.length) return base;

    return {
      bold: touched.every((t) => t.bold),
      italic: touched.every((t) => t.italic),
      underline: touched.every((t) => t.underline),
      strike: touched.every((t) => t.strike),
      color: touched[0].color,
      fontSize: touched[0].fontSize,
      highlight: touched[0].highlight,
    };
  }

  /**
   * Preserva a formatação mista existente quando o usuário digita, apaga ou cola texto
   * usando um diff rápido de prefixo e sufixo comum.
   */
  function syncPlainTextToRuns(el, newText) {
    const next = String(newText ?? '');
    const prev = String(el.text ?? '');
    el.text = next;

    if (!Array.isArray(el.runs) || !el.runs.length) return;
    if (!next) {
      el.runs = null;
      return;
    }
    if (next === prev) return;

    let prefix = 0;
    const minLen = Math.min(prev.length, next.length);
    while (prefix < minLen && prev[prefix] === next[prefix]) prefix++;

    let suffix = 0;
    while (
      suffix < minLen - prefix &&
      prev[prev.length - 1 - suffix] === next[next.length - 1 - suffix]
    ) {
      suffix++;
    }

    const oldDelEnd = prev.length - suffix;
    const inserted = next.slice(prefix, next.length - suffix);

    const out = [];
    let offset = 0;
    let insertedDone = false;

    const findStyleAt = (pos) => {
      let cur = 0;
      for (const r of el.runs) {
        const end = cur + r.text.length;
        if (pos <= end) return cleanRunStyle(r);
        cur = end;
      }
      return cleanRunStyle(el.runs[el.runs.length - 1]);
    };

    const insertStyle = findStyleAt(Math.max(0, prefix - 1));

    for (const run of el.runs) {
      const rStart = offset;
      const rEnd = offset + run.text.length;
      offset = rEnd;

      if (rEnd <= prefix) {
        out.push({ ...run });
        continue;
      }

      if (!insertedDone && rStart >= prefix) {
        if (inserted) out.push({ text: inserted, ...insertStyle });
        insertedDone = true;
      }

      if (rStart < prefix) {
        out.push({ ...run, text: run.text.slice(0, prefix - rStart) });
        if (!insertedDone) {
          if (inserted) out.push({ text: inserted, ...cleanRunStyle(run) });
          insertedDone = true;
        }
      }

      if (rEnd > oldDelEnd) {
        const keepFrom = Math.max(0, oldDelEnd - rStart);
        out.push({ ...run, text: run.text.slice(keepFrom) });
      }
    }

    if (!insertedDone && inserted) {
      out.push({ text: inserted, ...insertStyle });
    }

    const normalized = normalizeRuns(out);
    el.runs = hasMeaningfulRichRuns(normalized) ? normalized : null;
  }

  function clearRuns(el) {
    if (!el) return;
    if (Array.isArray(el.runs) && el.runs.length) {
      el.text = runsToPlainText(el.runs);
    }
    el.runs = null;
  }

  function applyTextCaseStr(str, textCase) {
    let t = String(str ?? '');
    if (textCase === 'uppercase') return t.toUpperCase();
    if (textCase === 'lowercase') return t.toLowerCase();
    if (textCase === 'capitalize') {
      return t.toLowerCase().replace(/(^|[\s([{"'—-])(\p{L})/gu, (_, s, c) => s + c.toUpperCase());
    }
    return t;
  }

  /**
   * Resolve os runs com estilo completo (herança do elemento + override do run),
   * variáveis dinâmicas/CSV, caixa (textCase) e marcadores de lista (listType).
   */
  function resolveRunsForDisplay(el, pageIdx = S.pageIdx, mergeRowOverride = undefined, rowInfoOverride = null) {
    const baseStyle = {
      bold: !!el.bold,
      italic: !!el.italic,
      underline: !!el.underline,
      strike: !!el.strike,
      color: normalizeHex(el.color, '#0f172a'),
      fontSize: Number(el.fontSize) || 14,
      highlight: sanitizeColor(el.highlight, 'transparent', true),
    };

    const rawRuns = getBaseRunsForEl(el);
    const resolved = rawRuns.map((r) => {
      const withVars = resolveTemplateVars(r.text, pageIdx, mergeRowOverride, rowInfoOverride);
      const cased = applyTextCaseStr(withVars, el.textCase || 'none');
      return {
        text: cased,
        bold: r.bold !== undefined ? r.bold : baseStyle.bold,
        italic: r.italic !== undefined ? r.italic : baseStyle.italic,
        underline: r.underline !== undefined ? r.underline : baseStyle.underline,
        strike: r.strike !== undefined ? r.strike : baseStyle.strike,
        color: r.color !== undefined ? r.color : baseStyle.color,
        fontSize: r.fontSize !== undefined ? r.fontSize : baseStyle.fontSize,
        highlight: r.highlight !== undefined ? r.highlight : baseStyle.highlight,
      };
    });

    // Divide em parágrafos (linhas por \n) e aplica prefixo de lista se necessário
    const paragraphs = [[]];
    for (const run of resolved) {
      const parts = run.text.split('\n');
      parts.forEach((part, idx) => {
        if (idx > 0) paragraphs.push([]);
        if (part.length) paragraphs[paragraphs.length - 1].push({ ...run, text: part });
      });
    }

    if (el.listType === 'bullet' || el.listType === 'number') {
      let num = 1;
      for (const para of paragraphs) {
        const plain = para.map((p) => p.text).join('');
        if (!plain.trim()) continue;
        const prefix = el.listType === 'bullet' ? '• ' : `${num++}. `;
        if (para.length) para[0] = { ...para[0], text: prefix + para[0].text };
        else para.push({ ...baseStyle, text: prefix });
      }
    }

    return paragraphs;
  }

  // =========================================================================
  // 6. PARSER DE CSV E GERADOR DE PLANILHA MODELO (MALA DIRETA)
  // =========================================================================
  function detectCsvDelimiter(text) {
    const firstLine = String(text || '').split(/\r?\n/).find((l) => l.trim()) || '';
    let commas = 0;
    let semis = 0;
    let inQuotes = false;
    for (const ch of firstLine) {
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes) {
        if (ch === ',') commas++;
        else if (ch === ';') semis++;
      }
    }
    return semis > commas ? ';' : ',';
  }

  /**
   * Parser RFC-4180 em JS puro: suporta UTF-8 BOM, delimitador `,` ou `;`,
   * campos entre aspas e quebras de linha internas em células.
   */
  function parseCSV(rawText) {
    const clean = String(rawText || '').replace(/^\uFEFF/, '');
    const delimiter = detectCsvDelimiter(clean);
    const matrix = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const nxt = clean[i + 1];

      if (inQuotes) {
        if (ch === '"' && nxt === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field);
        field = '';
      } else if (ch === '\r' && nxt === '\n') {
        row.push(field);
        matrix.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field);
        matrix.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field);
      matrix.push(row);
    }

    const nonEmpty = matrix.filter((r) => r.some((cell) => String(cell).trim() !== ''));
    if (!nonEmpty.length) return { headers: [], rows: [], delimiter };

    const rawHeaders = nonEmpty[0].map((h, idx) => String(h || '').trim() || `coluna_${idx + 1}`);
    // Garante cabeçalhos únicos
    const seen = new Set();
    const headers = rawHeaders.map((h) => {
      let cand = h;
      let k = 2;
      while (seen.has(cand)) cand = `${h}_${k++}`;
      seen.add(cand);
      return cand;
    });

    const rows = nonEmpty.slice(1).map((cols) => {
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = String(cols[idx] ?? '').trim();
      });
      return obj;
    });

    return { headers, rows, delimiter };
  }

  /**
   * Coleta todos os IDs de campos AcroForm e variáveis {{coluna}} usados no documento
   * para gerar um CSV modelo pronto para o usuário preencher.
   */
  function collectDocumentMergeKeys() {
    const fieldIds = new Set();
    const templateVars = new Set();
    const reserved = new Set(['page', 'totalpages', 'title', 'date', 'row', 'totalrows']);

    const scanVars = (txt) => {
      const s = String(txt || '');
      let m;
      const re = /\{\{\s*([^{}]+?)\s*\}\}/g;
      while ((m = re.exec(s)) !== null) {
        const key = m[1].trim();
        if (key && !reserved.has(key.toLowerCase())) templateVars.add(key);
      }
    };

    for (const page of S.doc.pages || []) {
      for (const el of page.elements || []) {
        if (el.visible === false) continue;
        if (el.type === 'text' || (el.type === 'shape' && !el.editableField)) {
          scanVars(el.text);
        } else if (el.type === 'table' && Array.isArray(el.cells)) {
          for (let r = 0; r < el.rows; r++) {
            for (let c = 0; c < el.cols; c++) {
              const cell = el.cells[r]?.[c];
              if (!cell || cell.mergedInto) continue;
              if (cell.editable && cell.fieldName) fieldIds.add(cell.fieldName);
              else scanVars(cell.text);
            }
          }
        } else if (isAcroField(el) && el.type !== 'button' && el.fieldName) {
          fieldIds.add(el.fieldName);
        }
      }
    }

    return {
      fieldIds: Array.from(fieldIds),
      templateVars: Array.from(templateVars),
      allKeys: Array.from(new Set([...fieldIds, ...templateVars])),
    };
  }

  function buildTemplateCSV() {
    const { allKeys } = collectDocumentMergeKeys();
    const cols = allKeys.length ? allKeys : ['nome', 'cargo', 'data', 'valor'];
    const escCell = (v) => {
      const s = String(v ?? '');
      return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headerLine = cols.map(escCell).join(';');
    const row1 = cols.map((c) => escCell(`Exemplo ${c} 1`)).join(';');
    const row2 = cols.map((c) => escCell(`Exemplo ${c} 2`)).join(';');
    return `\uFEFF${headerLine}\r\n${row1}\r\n${row2}\r\n`;
  }

  // Exporta no namespace global
  App.CONST = {
    MM_TO_PT, PT_TO_MM, TEXT_PAD_X, TEXT_PAD_Y,
    STORAGE_DOC, STORAGE_DOC_LEGACY, STORAGE_PREFS, STORAGE_PREFS_LEGACY,
    IDB_NAME, IDB_VERSION, MAX_HISTORY,
    PRESETS, ZOOM_LEVELS, STD_FONTS, POPULAR_GF, COMM_ALTS, SHAPES, PALETTE, DEFAULT_PREFS,
  };

  App.S = S;
  App.P = P;
  App.pg = pg;
  App.selEls = selEls;

  App.utils = {
    $, on, esc, clamp, uid, r1, isFieldEl, isAcroField,
    normalizeHex, sanitizeColor, sanitizeFontName, sanitizeImageSrc, sanitizeUrl, parsePageRange,
    toast, confirmDialog,
  };

  App.model = {
    blankPage, blankDoc, createEl, normalizeElement, normalizeDoc,
    registerAsset, resolveAsset,
    bytesToBase64, base64ToBytes, registerPdfAsset, resolvePdfAsset,
    resolveTemplateVars, getMasterElementsForPage,
    compileFormulaToAcroJS, evaluateFormulaPreview,
    applyThemeToDoc, extractPaintStyle, applyPaintStyle,
    collectFieldNames, hasFieldNameConflict, hasRadioValueConflict,
    nextRadioValue, nextFieldName, getOrderedAcroFields, collectDocumentColors,
    hasTableCellNameConflict,
  };

  App.connector = {
    syncBounds: syncConnectorBounds,
    moveBy: moveConnectorBy,
    syncAll: syncAllConnectors,
    remapAnchors: remapConnectorAnchors,
  };

  App.richText = {
    normalizeRuns,
    runsToPlainText,
    hasMeaningfulRichRuns,
    applyStyleToRange,
    getRangeStyle,
    syncPlainTextToRuns,
    clearRuns,
    resolveRunsForDisplay,
  };

  App.csv = {
    parseCSV,
    lookupRowValue,
    isTruthyCsv,
    getActiveMergeContext,
    collectDocumentMergeKeys,
    buildTemplateCSV,
  };

  App.table = {
    createCell: createTableCell,
    normalizeRatios,
    getRootCoord: getTableRootCoord,
    getSelectionRange: getTableSelectionRange,
    getSelectedRootCells: getSelectedTableRootCells,
    mergeCells: mergeTableCells,
    unmergeCells: unmergeTableCells,
    addRow: addTableRow,
    removeRow: removeTableRow,
    addCol: addTableCol,
    removeCol: removeTableCol,
    nextCellCoord: nextTableCellCoord,
    cloneTableFieldNames,
  };
})();
