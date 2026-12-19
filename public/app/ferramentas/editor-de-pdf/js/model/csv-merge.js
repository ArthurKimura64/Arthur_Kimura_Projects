(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { S, utils } = App;
  const { isAcroField } = utils;

  function getActiveMergeContext(mergeRowOverride = undefined, rowInfoOverride = null) {
    if (mergeRowOverride !== undefined) return { row: mergeRowOverride, info: rowInfoOverride };
    const mm = S.csvMerge;
    if (mm?.previewRowIdx >= 0 && mm.rows[mm.previewRowIdx]) {
      return { row: mm.rows[mm.previewRowIdx], info: { rowNum: mm.previewRowIdx + 1, totalRows: mm.rows.length } };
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
  }

  function isTruthyCsv(val) {
    return ['1', 'true', 'sim', 's', 'yes', 'y', 'x', 'ok', 'marcado', 'checked'].includes(String(val ?? '').trim().toLowerCase());
  }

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
        if (ch === '"' && nxt === '"') { field += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else field += ch;
      } else if (ch === '"') inQuotes = true;
      else if (ch === delimiter) { row.push(field); field = ''; }
      else if (ch === '\r' && nxt === '\n') { row.push(field); matrix.push(row); row = []; field = ''; i++; }
      else if (ch === '\n' || ch === '\r') { row.push(field); matrix.push(row); row = []; field = ''; }
      else field += ch;
    }
    if (field.length || row.length) { row.push(field); matrix.push(row); }
    const nonEmpty = matrix.filter((r) => r.some((cell) => String(cell).trim() !== ''));
    if (!nonEmpty.length) return { headers: [], rows: [], delimiter };
    const rawHeaders = nonEmpty[0].map((h, idx) => String(h || '').trim() || `coluna_${idx + 1}`);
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
      headers.forEach((h, idx) => { obj[h] = String(cols[idx] ?? '').trim(); });
      return obj;
    });
    return { headers, rows, delimiter };
  }

  function collectDocumentMergeKeys() {
    const fieldIds = new Set();
    const templateVars = new Set();
    const reserved = new Set(['page', 'totalpages', 'title', 'date', 'row', 'totalrows']);
    const scanVars = (txt) => {
      const re = /\{\{\s*([^{}]+?)\s*\}\}/g;
      let m;
      while ((m = re.exec(String(txt || ''))) !== null) {
        const key = m[1].trim();
        if (key && !reserved.has(key.toLowerCase())) templateVars.add(key);
      }
    };
    for (const page of S.doc.pages || []) {
      for (const el of page.elements || []) {
        if (el.visible === false) continue;
        if (el.type === 'text' || (el.type === 'shape' && !el.editableField)) scanVars(el.text);
        else if (el.type === 'table' && Array.isArray(el.cells)) {
          for (let r = 0; r < el.rows; r++) for (let c = 0; c < el.cols; c++) {
            const cell = el.cells[r]?.[c];
            if (!cell || cell.mergedInto) continue;
            if (cell.editable && cell.fieldName) fieldIds.add(cell.fieldName);
            else scanVars(cell.text);
          }
        } else if (isAcroField(el) && el.type !== 'button' && el.fieldName) fieldIds.add(el.fieldName);
      }
    }
    return { fieldIds: [...fieldIds], templateVars: [...templateVars], allKeys: [...new Set([...fieldIds, ...templateVars])] };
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

  App.csv = { parseCSV, lookupRowValue, isTruthyCsv, getActiveMergeContext, collectDocumentMergeKeys, buildTemplateCSV };
})();
