(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { clamp, normalizeHex } = App._mod['core/utils'];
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
    const names = usedNames || App.model.collectFieldNames();
    for (let r = 0; r < el.rows; r++) {
      for (let c = 0; c < el.cols; c++) {
        const cell = el.cells[r]?.[c];
        if (cell && !cell.mergedInto && cell.editable) {
          cell.fieldName = App.model.nextFieldName(cell.fieldName || `tab_l${r + 1}_c${c + 1}`, names);
        }
      }
    }
  }

  const tableModel = {
    createCell: createTableCell,
    normalizeRatios,
    buildDefaultCells: buildDefaultTableCells,
    normalizeCells: normalizeTableCells,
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

  App.table = tableModel;

  App._mod['model/table-model'] = {
    tableModel,
    createTableCell,
    normalizeRatios,
    buildDefaultTableCells,
    normalizeTableCells,
    getTableRootCoord,
    getTableSelectionRange,
    getSelectedTableRootCells,
    mergeTableCells,
    unmergeTableCells,
    addTableRow,
    removeTableRow,
    addTableCol,
    removeTableCol,
    nextTableCellCoord,
    cloneTableFieldNames,
  };
})();
