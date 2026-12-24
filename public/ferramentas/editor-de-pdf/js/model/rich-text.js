(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { S, utils, model } = App;
  const { clamp, normalizeHex, sanitizeColor } = utils;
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
    return RUN_STYLE_KEYS.every((k) => a[k] === b[k]);
  }

  function normalizeRuns(rawRuns) {
    if (!Array.isArray(rawRuns) || !rawRuns.length) return null;
    const merged = [];
    for (const raw of rawRuns) {
      const text = String(raw?.text ?? '');
      if (!text) continue;
      const run = { text, ...cleanRunStyle(raw) };
      const prev = merged[merged.length - 1];
      if (prev && runsHaveSameStyle(prev, run)) prev.text += run.text;
      else merged.push(run);
    }
    return merged.length ? merged : null;
  }

  function runsToPlainText(runs) {
    return Array.isArray(runs) ? runs.map((r) => String(r?.text ?? '')).join('') : '';
  }

  function hasMeaningfulRichRuns(runs) {
    return Array.isArray(runs) && runs.some((r) => RUN_STYLE_KEYS.some((k) => r[k] !== undefined));
  }

  function getBaseRunsForEl(el) {
    if (Array.isArray(el?.runs) && el.runs.length) return el.runs.map((r) => ({ ...r }));
    const txt = String(el?.text ?? '');
    return txt ? [{ text: txt }] : [];
  }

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
      if (rStart < s) out.push({ ...run, text: run.text.slice(0, s - rStart) });
      const midStart = Math.max(rStart, s) - rStart;
      const midEnd = Math.min(rEnd, e) - rStart;
      const midRun = { ...run, text: run.text.slice(midStart, midEnd), ...stylePatch };
      RUN_STYLE_KEYS.forEach((k) => { if (midRun[k] === undefined) delete midRun[k]; });
      out.push(midRun);
      if (rEnd > e) out.push({ ...run, text: run.text.slice(e - rStart) });
    }
    const normalized = normalizeRuns(out);
    el.runs = hasMeaningfulRichRuns(normalized) ? normalized : null;
    el.text = normalized ? runsToPlainText(normalized) : text;
    return true;
  }

  function getBaseStyle(el) {
    return {
      bold: !!el?.bold,
      italic: !!el?.italic,
      underline: !!el?.underline,
      strike: !!el?.strike,
      color: normalizeHex(el?.color, '#0f172a'),
      fontSize: clamp(Number(el?.fontSize) || 14, 4, 200),
      highlight: sanitizeColor(el?.highlight, 'transparent', true),
    };
  }

  function getRangeStyle(el, start, end) {
    const base = getBaseStyle(el);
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
      if (rEnd > s && rStart < e) touched.push({
        bold: run.bold !== undefined ? run.bold : base.bold,
        italic: run.italic !== undefined ? run.italic : base.italic,
        underline: run.underline !== undefined ? run.underline : base.underline,
        strike: run.strike !== undefined ? run.strike : base.strike,
        color: run.color !== undefined ? run.color : base.color,
        fontSize: run.fontSize !== undefined ? run.fontSize : base.fontSize,
        highlight: run.highlight !== undefined ? run.highlight : base.highlight,
      });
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

  function getStyleAtCaretOrRange(el, start, end) {
    const text = String(el?.text ?? '');
    const s = clamp(Math.min(start, end), 0, text.length);
    const e = clamp(Math.max(start, end), 0, text.length);
    if (e > s) return getRangeStyle(el, s, e);
    if (!text.length) return getBaseStyle(el);
    const probe = s > 0 ? s - 1 : 0;
    return getRangeStyle(el, probe, probe + 1);
  }

  function extractRunsSlice(el, start, end) {
    const base = getBaseStyle(el);
    const text = String(el?.text ?? '');
    const s = clamp(Math.min(start, end), 0, text.length);
    const e = clamp(Math.max(start, end), 0, text.length);
    if (s >= e) return { plainText: '', runs: [], style: getStyleAtCaretOrRange(el, s, e) };

    const out = [];
    let offset = 0;
    for (const run of getBaseRunsForEl(el)) {
      const rStart = offset;
      const rEnd = offset + run.text.length;
      offset = rEnd;
      if (rEnd <= s || rStart >= e) continue;
      const segText = run.text.slice(Math.max(rStart, s) - rStart, Math.min(rEnd, e) - rStart);
      if (!segText) continue;
      out.push({
        text: segText,
        bold: run.bold !== undefined ? run.bold : base.bold,
        italic: run.italic !== undefined ? run.italic : base.italic,
        underline: run.underline !== undefined ? run.underline : base.underline,
        strike: run.strike !== undefined ? run.strike : base.strike,
        color: run.color !== undefined ? run.color : base.color,
        fontSize: run.fontSize !== undefined ? run.fontSize : base.fontSize,
        highlight: run.highlight !== undefined ? run.highlight : base.highlight,
      });
    }
    const runs = normalizeRuns(out) || [];
    return {
      plainText: runsToPlainText(runs),
      runs,
      style: getRangeStyle(el, s, e),
    };
  }

  function replaceRangeWithRuns(el, start, end, rawIncomingRuns) {
    const text = String(el?.text ?? '');
    const s = clamp(Math.min(start, end), 0, text.length);
    const e = clamp(Math.max(start, end), 0, text.length);
    const base = getBaseStyle(el);

    const beforeRuns = [];
    const afterRuns = [];
    let offset = 0;
    for (const run of getBaseRunsForEl(el)) {
      const rStart = offset;
      const rEnd = offset + run.text.length;
      offset = rEnd;
      if (rEnd <= s) {
        beforeRuns.push({ ...run });
      } else if (rStart >= e) {
        afterRuns.push({ ...run });
      } else {
        if (rStart < s) beforeRuns.push({ ...run, text: run.text.slice(0, s - rStart) });
        if (rEnd > e) afterRuns.push({ ...run, text: run.text.slice(e - rStart) });
      }
    }

    const incoming = [];
    let insertedLen = 0;
    for (const raw of Array.isArray(rawIncomingRuns) ? rawIncomingRuns : []) {
      const seg = String(raw?.text ?? '');
      if (!seg) continue;
      insertedLen += seg.length;
      const cleaned = cleanRunStyle(raw);
      RUN_STYLE_KEYS.forEach((k) => {
        if (cleaned[k] === base[k]) delete cleaned[k];
      });
      incoming.push({ text: seg, ...cleaned });
    }

    const normalized = normalizeRuns([...beforeRuns, ...incoming, ...afterRuns]);
    el.runs = hasMeaningfulRichRuns(normalized) ? normalized : null;
    el.text = normalized ? runsToPlainText(normalized) : '';
    return { start: s, end: s + insertedLen };
  }

  function replaceRangeWithPlainText(el, start, end, plainText) {
    const text = String(el?.text ?? '');
    const s = clamp(Math.min(start, end), 0, text.length);
    const e = clamp(Math.max(start, end), 0, text.length);
    const ins = String(plainText ?? '');

    if (!Array.isArray(el?.runs) || !el.runs.length) {
      el.text = text.slice(0, s) + ins + text.slice(e);
      return { start: s, end: s + ins.length };
    }

    const findRunStyleAt = (pos) => {
      let cur = 0;
      for (const r of el.runs) {
        cur += r.text.length;
        if (pos < cur) return cleanRunStyle(r);
      }
      return cleanRunStyle(el.runs[el.runs.length - 1]);
    };
    const inheritStyle = findRunStyleAt(s > 0 ? s - 1 : 0);

    const beforeRuns = [];
    const afterRuns = [];
    let offset = 0;
    for (const run of el.runs) {
      const rStart = offset;
      const rEnd = offset + run.text.length;
      offset = rEnd;
      if (rEnd <= s) {
        beforeRuns.push({ ...run });
      } else if (rStart >= e) {
        afterRuns.push({ ...run });
      } else {
        if (rStart < s) beforeRuns.push({ ...run, text: run.text.slice(0, s - rStart) });
        if (rEnd > e) afterRuns.push({ ...run, text: run.text.slice(e - rStart) });
      }
    }

    const mid = ins ? [{ text: ins, ...inheritStyle }] : [];
    const normalized = normalizeRuns([...beforeRuns, ...mid, ...afterRuns]);
    el.runs = hasMeaningfulRichRuns(normalized) ? normalized : null;
    el.text = normalized ? runsToPlainText(normalized) : '';
    return { start: s, end: s + ins.length };
  }

  function clearRangeStyle(el, start, end) {
    return applyStyleToRange(el, start, end, {
      bold: undefined,
      italic: undefined,
      underline: undefined,
      strike: undefined,
      color: undefined,
      fontSize: undefined,
      highlight: undefined,
    });
  }

  function clearRuns(el) {
    if (!el) return;
    if (Array.isArray(el.runs) && el.runs.length) el.text = runsToPlainText(el.runs);
    el.runs = null;
  }

  function syncPlainTextToRuns(el, newText) {
    const next = String(newText ?? '');
    const prev = String(el.text ?? '');
    el.text = next;
    if (!Array.isArray(el.runs) || !el.runs.length) return;
    if (!next) { el.runs = null; return; }
    if (next === prev) return;

    let prefix = 0;
    const minLen = Math.min(prev.length, next.length);
    while (prefix < minLen && prev[prefix] === next[prefix]) prefix++;
    let suffix = 0;
    while (suffix < minLen - prefix && prev[prev.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++;
    const oldDelEnd = prev.length - suffix;
    const inserted = next.slice(prefix, next.length - suffix);
    const out = [];
    let offset = 0;
    let insertedDone = false;
    const findStyleAt = (pos) => {
      let cur = 0;
      for (const r of el.runs) {
        cur += r.text.length;
        if (pos <= cur) return cleanRunStyle(r);
      }
      return cleanRunStyle(el.runs[el.runs.length - 1]);
    };
    const insertStyle = findStyleAt(Math.max(0, prefix - 1));
    for (const run of el.runs) {
      const rStart = offset;
      const rEnd = offset + run.text.length;
      offset = rEnd;
      if (rEnd <= prefix) { out.push({ ...run }); continue; }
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
    if (!insertedDone && inserted) out.push({ text: inserted, ...insertStyle });
    const normalized = normalizeRuns(out);
    el.runs = hasMeaningfulRichRuns(normalized) ? normalized : null;
  }

  function resolveRunsForDisplay(el, pageIdx = S.pageIdx, mergeRowOverride = undefined, rowInfoOverride = null) {
    const baseStyle = {
      bold: !!el.bold, italic: !!el.italic, underline: !!el.underline, strike: !!el.strike,
      color: normalizeHex(el.color, '#0f172a'), fontSize: Number(el.fontSize) || 14,
      highlight: sanitizeColor(el.highlight, 'transparent', true),
    };
    const resolved = getBaseRunsForEl(el).map((r) => {
      let text = model.resolveTemplateVars(r.text, pageIdx, mergeRowOverride, rowInfoOverride);
      if (el.textCase === 'uppercase') text = text.toUpperCase();
      else if (el.textCase === 'lowercase') text = text.toLowerCase();
      else if (el.textCase === 'capitalize') text = text.toLowerCase().replace(/(^|[\s([{"'—-])(\p{L})/gu, (_, s, c) => s + c.toUpperCase());
      return {
        text,
        bold: r.bold !== undefined ? r.bold : baseStyle.bold,
        italic: r.italic !== undefined ? r.italic : baseStyle.italic,
        underline: r.underline !== undefined ? r.underline : baseStyle.underline,
        strike: r.strike !== undefined ? r.strike : baseStyle.strike,
        color: r.color !== undefined ? r.color : baseStyle.color,
        fontSize: r.fontSize !== undefined ? r.fontSize : baseStyle.fontSize,
        highlight: r.highlight !== undefined ? r.highlight : baseStyle.highlight,
      };
    });
    const paragraphs = [[]];
    resolved.forEach((run) => {
      const parts = run.text.split('\n');
      parts.forEach((part, idx) => {
        if (idx > 0) paragraphs.push([]);
        if (part.length) paragraphs[paragraphs.length - 1].push({ ...run, text: part });
      });
    });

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

  App.richText = {
    RUN_STYLE_KEYS,
    getBaseStyle,
    normalizeRuns, runsToPlainText, hasMeaningfulRichRuns,
    applyStyleToRange, getRangeStyle, getStyleAtCaretOrRange,
    extractRunsSlice, replaceRangeWithRuns, replaceRangeWithPlainText,
    clearRangeStyle, syncPlainTextToRuns, clearRuns, resolveRunsForDisplay,
  };
})();
