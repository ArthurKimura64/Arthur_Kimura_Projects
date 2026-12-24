(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { ctrlState } = App._mod['controllers/ctrl-state'];
  const { fitZoom, setTool, toggleBoolProp } = App._mod['controllers/selection-actions'];
  const { CONST, S, pg, selEls, utils, model, storage, fonts, render } = App;
  const { $, clamp, isFieldEl, toast, confirmDialog } = utils;

  function isRichTextCapable(el) {
    return Boolean(el && (el.type === 'text' || (el.type === 'shape' && !el.editableField && el.shape !== 'line')));
  }

  function captureTextSelectionFrom(srcEl, elId) {
    if (!srcEl || !elId) return;
    let start = 0;
    let end = 0;
    if (srcEl.id === 'inlineEditor') {
      const off = render.getInlineSelectionOffsets(srcEl);
      if (!off) return;
      start = off.start;
      end = off.end;
    } else {
      start = srcEl.selectionStart ?? 0;
      end = srcEl.selectionEnd ?? 0;
    }

    if (end > start) {
      S.textSelection = { elId, start, end, sourceId: srcEl.id };
      const target = pg().elements.find((x) => x.id === elId);
      if (target && isRichTextCapable(target)) {
        render.syncRichSelectionToolbar(target, start, end);
      }
    } else {
      if (S.textSelection && S.textSelection.sourceId === srcEl.id) {
        S.textSelection = null;
      }
      if (srcEl.id === 'inlineEditor') render.hideFloatingTextBar?.();
    }
  }

  function getActiveRichRange() {
    const els = selEls();
    if (els.length !== 1 || !isRichTextCapable(els[0]) || els[0].locked) return null;
    const el = els[0];
    const txtLen = String(el.text || '').length;

    const ed = $('inlineEditor');
    if (ed && !ed.classList.contains('hidden') && S.editId === el.id) {
      const off = render.getInlineSelectionOffsets(ed);
      if (off) {
        if (off.end > off.start && (off.start > 0 || off.end < txtLen)) {
          S.textSelection = { elId: el.id, start: off.start, end: off.end, sourceId: 'inlineEditor' };
          return { el, start: off.start, end: off.end, srcEl: ed, isInline: true };
        }
        if ((off.start === 0 && off.end >= txtLen) || document.activeElement === ed) {
          S.textSelection = null;
          return null;
        }
      }
    }

    const pTa = $('pText');
    if (pTa && !pTa.classList.contains('hidden') && document.activeElement === pTa) {
      const s = pTa.selectionStart ?? 0;
      const e = pTa.selectionEnd ?? 0;
      if (e > s && (s > 0 || e < pTa.value.length)) {
        S.textSelection = { elId: el.id, start: s, end: e, sourceId: 'pText' };
        return { el, start: s, end: e, srcEl: pTa, isInline: false };
      }
      S.textSelection = null;
      return null;
    }

    if (S.textSelection && S.textSelection.elId === el.id) {
      const srcEl = $(S.textSelection.sourceId);
      const s = clamp(S.textSelection.start, 0, txtLen);
      const e = clamp(S.textSelection.end, 0, txtLen);
      if (e > s && (s > 0 || e < txtLen)) {
        return { el, start: s, end: e, srcEl, isInline: S.textSelection.sourceId === 'inlineEditor' };
      }
    }
    return null;
  }

  function applyRichPartialStyle(range, patch, record = true) {
    if (!range || !App.richText) return false;
    if (record) storage.snapshot();
    else storage.snapshotDebounced();

    App.richText.applyStyleToRange(range.el, range.start, range.end, patch);
    render.updateElDom(range.el, true);

    if (S.editId === range.el.id) {
      render.syncInlineEditor(true, { start: range.start, end: range.end });
    }

    render.syncInspector();
    render.syncRichSelectionToolbar(range.el, range.start, range.end);
    render.scheduleThumbRender();

    if (!range.isInline && range.srcEl && !range.srcEl.classList.contains('hidden') && document.activeElement === range.srcEl) {
      range.srcEl.setSelectionRange(range.start, range.end);
    }
    return true;
  }

  function toggleRichOrBoolProp(prop) {
    if (['bold', 'italic', 'underline', 'strike'].includes(prop)) {
      const range = getActiveRichRange();
      if (range && App.richText) {
        const curStyle = App.richText.getRangeStyle(range.el, range.start, range.end);
        applyRichPartialStyle(range, { [prop]: !curStyle[prop] }, true);
        return;
      }

      const targets = selEls().filter((el) => !el.locked);
      if (!targets.length) {
        if (selEls().length) toast('Elemento bloqueado. Desbloqueie para editar.', true);
        return;
      }

      const allCurrentlyOn = targets.every((el) => {
        if (Array.isArray(el.runs) && el.runs.length && App.richText) {
          const len = String(el.text || '').length;
          return len > 0 ? App.richText.getRangeStyle(el, 0, len)[prop] : !!el[prop];
        }
        return !!el[prop];
      });
      const nextVal = !allCurrentlyOn;

      render.mutateSel((el) => {
        el[prop] = nextVal;
        if (Array.isArray(el.runs) && App.richText) {
          el.runs.forEach((r) => { delete r[prop]; });
          el.runs = App.richText.hasMeaningfulRichRuns(el.runs) ? App.richText.normalizeRuns(el.runs) : null;
        }
      });
      return;
    }
    toggleBoolProp(prop);
  }

  function applyRichColorOrWhole(hexColor, isHighlight = false) {
    const prop = isHighlight ? 'highlight' : 'color';
    const range = getActiveRichRange();
    if (range && App.richText) {
      applyRichPartialStyle(range, { [prop]: hexColor }, false);
      return true;
    }
    render.mutateSel(
      (el) => {
        if (isHighlight) {
          el.highlight = hexColor;
        } else if (isFieldEl(el) || el.type === 'button') {
          el.fieldColor = hexColor;
        } else {
          el.color = hexColor;
        }
        if (Array.isArray(el.runs)) {
          el.runs.forEach((r) => { delete r[prop]; });
          el.runs = App.richText.hasMeaningfulRichRuns(el.runs) ? App.richText.normalizeRuns(el.runs) : null;
        }
      },
      false,
      { fast: true }
    );
    if (S.editId) render.syncInlineEditor(true);
    return false;
  }

  function applyRichFontSizeOrWhole(sizePt) {
    const sz = clamp(sizePt, 4, 200);
    const range = getActiveRichRange();
    if (range && App.richText) {
      applyRichPartialStyle(range, { fontSize: sz }, false);
      return true;
    }
    render.mutateSel(
      (el) => {
        if (isFieldEl(el) || el.type === 'button') {
          el.fieldFontSize = sz;
          if (isFieldEl(el) && el.fieldSizeMode === 'auto') el.fieldSizeMode = 'autoMax';
        } else {
          el.fontSize = sz;
          if (Array.isArray(el.runs)) {
            el.runs.forEach((r) => { delete r.fontSize; });
            el.runs = App.richText.hasMeaningfulRichRuns(el.runs) ? App.richText.normalizeRuns(el.runs) : null;
          }
        }
      },
      false,
      { fast: true }
    );
    if (S.editId) render.syncInlineEditor(true);
    return false;
  }

  // =========================================================================
  // COPIAR & COLAGEM ESPECIAL DENTRO DOS BLOCOS DE TEXTO (RICH TEXT)
  // =========================================================================
  function getCopiedTextFormat() {
    if (ctrlState.copiedTextFormat) return { ...ctrlState.copiedTextFormat };
    if (ctrlState.copiedRichText?.style) return { ...ctrlState.copiedRichText.style };
    if (ctrlState.copiedPaintStyle) {
      const s = ctrlState.copiedPaintStyle;
      return {
        bold: !!s.bold,
        italic: !!s.italic,
        underline: !!s.underline,
        strike: !!s.strike,
        color: utils.normalizeHex(s.color, '#0f172a'),
        fontSize: clamp(Number(s.fontSize) || 14, 4, 200),
        highlight: utils.sanitizeColor(s.highlight, 'transparent', true),
      };
    }
    return null;
  }

  function getInlineEditTarget(useMenuRange = false) {
    const ed = $('inlineEditor');
    if (S.editId && ed && !ed.classList.contains('hidden')) {
      const el = pg().elements.find((x) => x.id === S.editId);
      if (!el || el.locked) return null;
      const isRich = isRichTextCapable(el);
      const curText = isFieldEl(el) ? String(el.placeholder || '') : String(el.text || '');
      let off = render.getInlineSelectionOffsets(ed);
      if ((!off || (off.start === off.end && useMenuRange)) && ctrlState.inlineMenuRange?.elId === el.id) {
        off = {
          start: clamp(ctrlState.inlineMenuRange.start, 0, curText.length),
          end: clamp(ctrlState.inlineMenuRange.end, 0, curText.length),
        };
      } else if (!off && S.textSelection?.elId === el.id && S.textSelection.sourceId === 'inlineEditor') {
        off = {
          start: clamp(S.textSelection.start, 0, curText.length),
          end: clamp(S.textSelection.end, 0, curText.length),
        };
      }
      if (!off) off = { start: curText.length, end: curText.length };
      return {
        el,
        srcEl: ed,
        isInline: true,
        isRich,
        start: clamp(off.start, 0, curText.length),
        end: clamp(off.end, 0, curText.length),
        txtLen: curText.length,
      };
    }

    const pTa = $('pText');
    const els = selEls();
    if (els.length === 1 && !els[0].locked && isRichTextCapable(els[0]) && pTa && !pTa.classList.contains('hidden') && document.activeElement === pTa) {
      const el = els[0];
      const txt = String(el.text || '');
      const s = clamp(pTa.selectionStart ?? 0, 0, txt.length);
      const e = clamp(pTa.selectionEnd ?? 0, 0, txt.length);
      return { el, srcEl: pTa, isInline: false, isRich: true, start: s, end: e, txtLen: txt.length };
    }
    return null;
  }

  function syncFloatingFormatState() {
    const fmt = getCopiedTextFormat();
    const pasteBtn = $('ftPasteFmt');
    const pasteDot = $('ftPasteFmtDot');
    if (pasteBtn) {
      pasteBtn.classList.toggle('has-fmt', Boolean(fmt));
      pasteBtn.title = fmt
        ? `Colar formatação copiada (${fmt.color.toUpperCase()}, ${fmt.fontSize}pt) — Ctrl+Alt+V`
        : 'Colar formatação no trecho selecionado (Ctrl+Alt+V)';
    }
    if (pasteDot) {
      pasteDot.classList.toggle('hidden', !fmt);
      if (fmt) pasteDot.style.background = fmt.color;
    }
  }

  function copyInlineRichSelection(cut = false, clipboardEvent = null, useMenuRange = false) {
    if (S.editCell) {
      const ed = $('inlineEditor');
      const el = pg().elements.find((x) => x.id === S.editCell.elId);
      const cell = el?.cells?.[S.editCell.r]?.[S.editCell.c];
      if (!el || !cell || !ed) return false;
      const curText = String(cell.text || '');
      const off = render.getInlineSelectionOffsets(ed);
      if (!off || off.end <= off.start) return false;
      const slice = curText.slice(off.start, off.end);
      if (clipboardEvent?.clipboardData) {
        clipboardEvent.preventDefault();
        clipboardEvent.stopPropagation();
        clipboardEvent.clipboardData.setData('text/plain', slice);
      } else {
        navigator.clipboard?.writeText?.(slice).catch(() => {});
      }
      if (cut) {
        storage.snapshot();
        cell.text = curText.slice(0, off.start) + curText.slice(off.end);
        render.syncInlineEditor(true, { start: off.start, end: off.start });
        render.scheduleThumbRender();
      }
      return true;
    }

    const target = getInlineEditTarget(useMenuRange);
    if (!target || target.end <= target.start) {
      if (!clipboardEvent) toast('Selecione um trecho de texto primeiro.', true);
      return false;
    }

    const { el, srcEl, isInline, isRich, start, end } = target;
    let plainText = '';
    let richPayload = null;

    if (isRich && App.richText) {
      const slice = App.richText.extractRunsSlice(el, start, end);
      plainText = slice.plainText;
      richPayload = { plainText: slice.plainText, runs: slice.runs, style: slice.style };
      ctrlState.copiedRichText = richPayload;
      ctrlState.copiedTextFormat = { ...slice.style };
    } else {
      const full = isFieldEl(el) ? String(el.placeholder || '') : String(el.text || '');
      plainText = full.slice(start, end);
    }

    if (clipboardEvent?.clipboardData) {
      clipboardEvent.preventDefault();
      clipboardEvent.stopPropagation();
      clipboardEvent.clipboardData.setData('text/plain', plainText);
      if (richPayload) {
        try {
          clipboardEvent.clipboardData.setData('application/x-slidepdf-richtext', JSON.stringify(richPayload));
        } catch {}
      }
    } else {
      navigator.clipboard?.writeText?.(plainText).catch(() => {});
    }

    if (cut) {
      storage.snapshot();
      if (isFieldEl(el)) {
        const cur = String(el.placeholder || '');
        el.placeholder = cur.slice(0, start) + cur.slice(end);
      } else if (isRich && App.richText) {
        App.richText.replaceRangeWithPlainText(el, start, end, '');
      } else {
        const cur = String(el.text || '');
        el.text = cur.slice(0, start) + cur.slice(end);
      }
      render.updateElDom(el, true);
      if (isInline) {
        render.syncInlineEditor(true, { start, end: start });
        srcEl?.focus?.();
      } else if (srcEl) {
        srcEl.value = el.text;
        srcEl.setSelectionRange(start, start);
      }
      S.textSelection = null;
      render.hideFloatingTextBar?.();
      render.syncInspector();
      render.scheduleThumbRender();
    } else if (!clipboardEvent) {
      toast(isRich ? 'Trecho copiado (texto + formatação)!' : 'Texto copiado!');
    }

    syncFloatingFormatState();
    return true;
  }

  function copyInlineTextFormat(useMenuRange = false) {
    const target = getInlineEditTarget(useMenuRange);
    if (!target || !target.isRich || !App.richText) {
      copyFormatStyle();
      return true;
    }

    const st = App.richText.getStyleAtCaretOrRange(target.el, target.start, target.end);
    ctrlState.copiedTextFormat = { ...st };
    syncFloatingFormatState();
    toast('Formatação copiada! Selecione outro texto e use Ctrl+Alt+V ou Colar Especial.');
    return true;
  }

  function pasteInlineTextFormat(mode = 'all', useMenuRange = false) {
    const fmt = getCopiedTextFormat();
    if (!fmt) {
      toast('Copie uma formatação primeiro (Ctrl+Alt+C ou Ctrl+C em um trecho).', true);
      return false;
    }

    let patch;
    let msg;
    if (mode === 'color') {
      patch = { color: fmt.color };
      msg = 'Cor do texto colada!';
    } else if (mode === 'highlight') {
      patch = { highlight: fmt.highlight };
      msg = fmt.highlight === 'transparent' ? 'Marca-texto removido!' : 'Marca-texto colado!';
    } else if (mode === 'decor') {
      patch = { bold: fmt.bold, italic: fmt.italic, underline: fmt.underline, strike: fmt.strike };
      msg = 'Estilo (B / I / U / S) colado!';
    } else if (mode === 'size') {
      patch = { fontSize: fmt.fontSize };
      msg = `Tamanho da fonte (${fmt.fontSize}pt) colado!`;
    } else {
      patch = {
        bold: fmt.bold,
        italic: fmt.italic,
        underline: fmt.underline,
        strike: fmt.strike,
        color: fmt.color,
        fontSize: fmt.fontSize,
        highlight: fmt.highlight,
      };
      msg = 'Formatação colada no trecho!';
    }

    const target = getInlineEditTarget(useMenuRange);
    if (!target) {
      const els = selEls().filter((el) => !el.locked && isRichTextCapable(el));
      if (!els.length) {
        pasteFormatStyle();
        return true;
      }
      render.mutateSel((el) => {
        if (!isRichTextCapable(el)) return;
        Object.assign(el, patch);
        if (Array.isArray(el.runs) && App.richText) {
          Object.keys(patch).forEach((k) => { el.runs.forEach((r) => { delete r[k]; }); });
          el.runs = App.richText.hasMeaningfulRichRuns(el.runs) ? App.richText.normalizeRuns(el.runs) : null;
        }
      });
      toast(msg);
      return true;
    }

    if (!target.isRich || !App.richText) {
      toast('Colar formatação parcial funciona em caixas de texto e formas com texto.', true);
      return false;
    }

    const { el, srcEl, isInline, start, end, txtLen } = target;
    if (end <= start) {
      toast('Selecione um trecho de texto para aplicar a formatação.', true);
      return false;
    }

    if (start === 0 && end >= txtLen) {
      storage.snapshot();
      Object.assign(el, patch);
      if (Array.isArray(el.runs)) {
        Object.keys(patch).forEach((k) => { el.runs.forEach((r) => { delete r[k]; }); });
        el.runs = App.richText.hasMeaningfulRichRuns(el.runs) ? App.richText.normalizeRuns(el.runs) : null;
      }
      render.updateElDom(el, true);
      if (isInline) {
        srcEl?.focus?.();
        render.syncInlineEditor(true, { start, end });
      }
      render.syncInspector();
      render.syncRichSelectionToolbar(el, start, end);
      render.scheduleThumbRender();
      if (!isInline && srcEl) srcEl.setSelectionRange(start, end);
    } else {
      if (isInline) srcEl?.focus?.();
      applyRichPartialStyle({ el, start, end, srcEl, isInline }, patch, true);
    }

    toast(msg);
    return true;
  }

  async function pasteInlineContent({ plainOnly = false, clipboardEvent = null, useMenuRange = false } = {}) {
    let rawPlain = '';
    let richPayload = null;

    if (clipboardEvent?.clipboardData) {
      clipboardEvent.preventDefault();
      clipboardEvent.stopPropagation();
      rawPlain = (clipboardEvent.clipboardData.getData('text/plain') || '').replace(/\r?\n/g, '\n');
      if (!plainOnly) {
        const customJson = clipboardEvent.clipboardData.getData('application/x-slidepdf-richtext');
        if (customJson) {
          try {
            const parsed = JSON.parse(customJson);
            if (Array.isArray(parsed?.runs) && parsed.runs.length) richPayload = parsed;
          } catch {}
        }
        if (!richPayload && ctrlState.copiedRichText && ctrlState.copiedRichText.plainText === rawPlain) {
          richPayload = ctrlState.copiedRichText;
        }
      }
    } else {
      try {
        if (navigator.clipboard?.readText) {
          rawPlain = (await navigator.clipboard.readText() || '').replace(/\r?\n/g, '\n');
        }
      } catch {}
      if (!rawPlain && ctrlState.copiedRichText?.plainText) {
        rawPlain = ctrlState.copiedRichText.plainText;
      }
      if (!plainOnly && ctrlState.copiedRichText && (!rawPlain || ctrlState.copiedRichText.plainText === rawPlain)) {
        richPayload = ctrlState.copiedRichText;
        rawPlain = ctrlState.copiedRichText.plainText;
      }
    }

    if (!rawPlain && !richPayload?.runs?.length) {
      if (!clipboardEvent) toast('Nada para colar na área de transferência.', true);
      return false;
    }

    if (S.editCell) {
      const ed = $('inlineEditor');
      const el = pg().elements.find((x) => x.id === S.editCell.elId);
      const cell = el?.cells?.[S.editCell.r]?.[S.editCell.c];
      if (!el || !cell || !ed) return false;
      const curText = String(cell.text || '');
      const off = render.getInlineSelectionOffsets(ed) || { start: curText.length, end: curText.length };
      storage.snapshot();
      cell.text = curText.slice(0, off.start) + rawPlain + curText.slice(off.end);
      const nextCaret = off.start + rawPlain.length;
      ed.focus();
      render.syncInlineEditor(true, { start: nextCaret, end: nextCaret });
      render.scheduleThumbRender();
      return true;
    }

    const target = getInlineEditTarget(useMenuRange);
    if (!target) return false;
    const { el, srcEl, isInline, isRich, start, end } = target;

    storage.snapshot();
    let nextCaret = start;

    if (isFieldEl(el)) {
      const cleanVal = !el.multiline ? rawPlain.replace(/\s*\r?\n\s*/g, ' ') : rawPlain;
      const cur = String(el.placeholder || '');
      el.placeholder = cur.slice(0, start) + cleanVal + cur.slice(end);
      nextCaret = start + cleanVal.length;
    } else if (!plainOnly && isRich && richPayload?.runs?.length && App.richText) {
      const res = App.richText.replaceRangeWithRuns(el, start, end, richPayload.runs);
      nextCaret = res.end;
    } else if (isRich && App.richText) {
      const res = App.richText.replaceRangeWithPlainText(el, start, end, rawPlain);
      nextCaret = res.end;
    } else {
      const cur = String(el.text || '');
      el.text = cur.slice(0, start) + rawPlain + cur.slice(end);
      nextCaret = start + rawPlain.length;
    }

    render.updateElDom(el, true);
    if (isInline) {
      srcEl?.focus?.();
      render.syncInlineEditor(true, { start: nextCaret, end: nextCaret });
    } else if (srcEl) {
      srcEl.value = el.text;
      srcEl.setSelectionRange(nextCaret, nextCaret);
    }
    S.textSelection = null;
    render.hideFloatingTextBar?.();
    render.syncInspector();
    render.scheduleThumbRender();

    if (!clipboardEvent && plainOnly) toast('Texto colado sem formatação!');
    return true;
  }

  function clearInlineSelectionFormat(useMenuRange = false) {
    const target = getInlineEditTarget(useMenuRange);
    if (!target || !target.isRich || !App.richText) return false;
    const { el, srcEl, isInline, start, end, txtLen } = target;
    if (end <= start) {
      toast('Selecione um trecho de texto para limpar a formatação.', true);
      return false;
    }

    storage.snapshot();
    if (start === 0 && end >= txtLen) {
      App.richText.clearRuns(el);
    } else {
      App.richText.clearRangeStyle(el, start, end);
    }
    render.updateElDom(el, true);
    if (isInline) {
      srcEl?.focus?.();
      render.syncInlineEditor(true, { start, end });
    }
    render.syncInspector();
    render.syncRichSelectionToolbar(el, start, end);
    render.scheduleThumbRender();
    toast('Formatação do trecho limpa!');
    return true;
  }

  function openInlineContextMenu(clientX, clientY, el, anchorRect = null) {
    const menu = $('inlineCtxMenu');
    const ed = $('inlineEditor');
    if (!menu || !ed || !el) return;

    const curText = isFieldEl(el) ? String(el.placeholder || '') : String(el.text || '');
    const off = render.getInlineSelectionOffsets(ed) || { start: curText.length, end: curText.length };
    ctrlState.inlineMenuRange = { elId: el.id, start: off.start, end: off.end };

    const hasSel = off.end > off.start;
    const isRich = isRichTextCapable(el);
    const fmt = getCopiedTextFormat();
    const hasRichCopy = Boolean(ctrlState.copiedRichText?.runs?.length);

    const setDisabled = (act, dis) => {
      const btn = menu.querySelector(`[data-ictx="${act}"]`);
      if (btn) btn.disabled = Boolean(dis);
    };

    setDisabled('cut', !hasSel);
    setDisabled('copy', !hasSel);
    setDisabled('copyFmt', !isRich);
    setDisabled('pasteRich', !isRich && !hasRichCopy);
    setDisabled('pasteFmtAll', !isRich || !hasSel || !fmt);
    setDisabled('pasteFmtColor', !isRich || !hasSel || !fmt);
    setDisabled('pasteFmtHighlight', !isRich || !hasSel || !fmt);
    setDisabled('pasteFmtDecor', !isRich || !hasSel || !fmt);
    setDisabled('pasteFmtSize', !isRich || !hasSel || !fmt);
    setDisabled('clearRange', !isRich || !hasSel);

    const colDot = $('icmColorDot');
    if (colDot) {
      colDot.classList.toggle('hidden', !fmt);
      if (fmt) colDot.style.background = fmt.color;
    }

    const hlDot = $('icmHlDot');
    if (hlDot) {
      const hasHl = Boolean(fmt && fmt.highlight && fmt.highlight !== 'transparent');
      hlDot.classList.toggle('hidden', !fmt);
      hlDot.classList.toggle('is-none', !hasHl);
      if (hasHl) hlDot.style.background = fmt.highlight;
    }

    const szTag = $('icmSizeTag');
    if (szTag) {
      szTag.textContent = fmt ? `${fmt.fontSize}pt` : '';
    }

    render.hidePopovers();
    menu.classList.remove('hidden');

    const mw = menu.offsetWidth || 256;
    const mh = menu.offsetHeight || 340;
    let left;
    let top;
    if (anchorRect) {
      left = clamp(anchorRect.left, 10, window.innerWidth - mw - 10);
      top = anchorRect.bottom + 6 + mh <= window.innerHeight
        ? anchorRect.bottom + 6
        : Math.max(10, anchorRect.top - mh - 6);
    } else {
      left = clamp(clientX, 10, window.innerWidth - mw - 10);
      top = clamp(clientY, 10, window.innerHeight - mh - 10);
    }
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  // Mala Direta CSV (Mail Merge)
  function renderMailMergeModal() {
    const mm = S.csvMerge;
    const hasCsv = mm.headers.length > 0 && mm.rows.length > 0;

    if ($('mmFileBadge')) {
      $('mmFileBadge').textContent = hasCsv
        ? `${mm.filename || 'planilha.csv'} • ${mm.rows.length} registro(s)`
        : 'Nenhum CSV carregado';
    }

    $('mmLoadedWrap')?.classList.toggle('hidden', !hasCsv);
    $('mmClearBtn')?.classList.toggle('hidden', !hasCsv);
    if ($('mmGenerateBtn')) $('mmGenerateBtn').disabled = !hasCsv;

    if (!hasCsv) return;

    const docKeys = App.csv.collectDocumentMergeKeys();
    const docKeyLower = new Set(docKeys.allKeys.map((k) => k.toLowerCase()));
    const matchedCols = mm.headers.filter((h) => docKeyLower.has(h.toLowerCase()));

    if ($('mmMatchSummary')) {
      $('mmMatchSummary').textContent = matchedCols.length
        ? `${matchedCols.length} de ${mm.headers.length} coluna(s) vinculadas`
        : 'Use {{coluna}} nos textos ou nos IDs dos campos';
    }

    const chips = $('mmColsChips');
    if (chips) {
      chips.innerHTML = mm.headers
        .map((h) => {
          const isMatched = docKeyLower.has(h.toLowerCase());
          return `<button type="button" class="chip${isMatched ? ' active' : ''}" data-mm-col="${utils.esc(h)}" title="Clique para copiar {{${utils.esc(h)}}}">${utils.esc(h)}${isMatched ? ' ✓' : ''}</button>`;
        })
        .join('');
    }

    const liveOn = mm.previewRowIdx >= 0;
    if ($('mmLivePreview')) $('mmLivePreview').checked = liveOn;
    const curRow = liveOn ? mm.previewRowIdx : 0;
    if ($('mmRowCounter')) $('mmRowCounter').textContent = `${curRow + 1} / ${mm.rows.length}`;
    if ($('mmPrevRow')) $('mmPrevRow').disabled = curRow <= 0;
    if ($('mmNextRow')) $('mmNextRow').disabled = curRow >= mm.rows.length - 1;

    const tblWrap = $('mmTableWrap');
    if (tblWrap) {
      const previewRows = mm.rows.slice(0, 6);
      const ths = `<th>#</th>${mm.headers.map((h) => `<th>${utils.esc(h)}</th>`).join('')}`;
      const trs = previewRows
        .map((row, idx) => {
          const act = liveOn && idx === mm.previewRowIdx ? ' class="is-active"' : '';
          const tds = mm.headers.map((h) => `<td title="${utils.esc(row[h])}">${utils.esc(row[h])}</td>`).join('');
          return `<tr${act} data-mm-row="${idx}"><td>${idx + 1}</td>${tds}</tr>`;
        })
        .join('');
      tblWrap.innerHTML = `<table class="mm-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
    }

    const mode = $('mmOutputMode')?.value || 'single';
    $('mmFilenameWrap')?.classList.toggle('hidden', mode !== 'individual');
  }

  function openMailMergeModal() {
    render.commitActiveControl();
    render.closeInline();
    $('mmProgressWrap')?.classList.add('hidden');
    renderMailMergeModal();
    $('mailMergeModal')?.classList.remove('hidden');
  }

  function loadCsvFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = App.csv.parseCSV(reader.result);
      if (!parsed.headers.length || !parsed.rows.length) {
        return toast('Planilha CSV vazia ou sem linhas de dados.', true);
      }
      S.csvMerge = {
        filename: file.name,
        headers: parsed.headers,
        rows: parsed.rows,
        delimiter: parsed.delimiter,
        previewRowIdx: 0,
      };
      if ($('mmNamePattern') && parsed.headers[0]) {
        $('mmNamePattern').value = `{{title}}_{{${parsed.headers[0]}}}`;
      }
      render.renderAll();
      openMailMergeModal();
      toast(`CSV carregado: ${parsed.rows.length} registro(s) e ${parsed.headers.length} coluna(s)!`);
    };
    reader.readAsText(file, 'utf-8');
  }

  function stepMailMergePreview(delta) {
    const mm = S.csvMerge;
    if (!mm.rows.length) return;
    const base = mm.previewRowIdx >= 0 ? mm.previewRowIdx : 0;
    mm.previewRowIdx = clamp(base + delta, 0, mm.rows.length - 1);
    render.renderAll();
    renderMailMergeModal();
  }

  // Modal Texto PDF & OCR Avançado (Estilo Google Lens)
  function syncOcrEngineUI() {
    const rawEng = $('ocrEngine')?.value || S.prefs.ocrEngine || 'local';
    const eng = rawEng === 'native' ? 'native' : 'local';
    const nativeOk = Boolean(App.pdfOcr?.hasNativeTextDetector?.());
    const nativeOpt = $('ocrEngine')?.querySelector('option[value="native"]');
    if (nativeOpt) {
      nativeOpt.textContent = nativeOk
        ? 'Nativo do Navegador (Chrome TextDetector — Disponível ✓)'
        : 'Nativo do Navegador (TextDetector — Indisponível neste navegador)';
    }

    $('wrapOcrPreprocess')?.classList.toggle('hidden', eng !== 'local');

    const tag = $('ocrEngineTag');
    if (tag) {
      tag.textContent = eng === 'native' ? 'Nativo' : 'Local Avançado';
      tag.style.color = eng === 'native' && nativeOk ? 'var(--ok)' : 'var(--ac)';
    }

    const hint = $('ocrEngineHint');
    if (hint) {
      if (eng === 'native') {
        hint.textContent = nativeOk
          ? 'API nativa TextDetector detectada! Leitura ultra-rápida direto pelo motor do sistema/navegador.'
          : 'A API nativa TextDetector não está ativa neste navegador. Use o motor "Local Avançado", que é 100% gratuito e sem limite de uso.';
      } else {
        hint.textContent = '100% gratuito, sem limites e rodando localmente com upscaling, auto-inversão em modo escuro, contraste e nitidez.';
      }
    }
  }

  function syncPdfOcrModalState(preferredTarget = null) {
    const p = pg();
    const hasPdf = Boolean(p?.bgPdfId);
    const hasSelectedImg = selEls().some((e) => e.type === 'image');

    const statusTag = $('pdfNativeStatus');
    if (statusTag) {
      statusTag.textContent = hasPdf ? 'PDF vetorial pronto' : 'Sem PDF nesta página';
      statusTag.style.color = hasPdf ? 'var(--ok)' : 'var(--muted)';
    }

    ['btnPdfInteractiveEdit', 'btnPdfConvertPage'].forEach((id) => {
      if ($(id)) $(id).disabled = !hasPdf;
    });
    const anyPdfPage = S.doc.pages.some((page) => Boolean(page.bgPdfId));
    if ($('btnPdfConvertAllPages')) $('btnPdfConvertAllPages').disabled = !anyPdfPage;

    const safeEng = S.prefs.ocrEngine === 'native' ? 'native' : 'local';
    if ($('ocrEngine')) $('ocrEngine').value = safeEng;
    if ($('ocrLang')) $('ocrLang').value = S.prefs.ocrLang || 'por';
    if ($('ocrPreprocess')) $('ocrPreprocess').value = S.prefs.ocrPreprocess || 'auto';

    const targetSel = $('ocrTarget');
    if (targetSel) {
      if (preferredTarget === 'image' && hasSelectedImg) targetSel.value = 'image';
      else if (preferredTarget === 'page') targetSel.value = 'page';
      else if (!hasPdf && !p.bgAssetId && hasSelectedImg) targetSel.value = 'image';
      else targetSel.value = 'page';
    }

    const curTarget = targetSel?.value || 'page';
    $('wrapOcrBatchRange')?.classList.toggle('hidden', curTarget !== 'batch');
    if ($('ocrTargetBadge')) {
      $('ocrTargetBadge').textContent =
        curTarget === 'image'
          ? 'Imagem selecionada'
          : curTarget === 'batch'
            ? `Lote (${S.doc.pages.length} pág.)`
            : `Página ${S.pageIdx + 1}`;
    }

    syncOcrEngineUI();
  }

  function openPdfOcrModal(preferredTarget = null) {
    render.commitActiveControl();
    render.closeInline();
    $('ocrProgressWrap')?.classList.add('hidden');
    syncPdfOcrModalState(preferredTarget);
    $('pdfOcrModal')?.classList.remove('hidden');
  }

  // Pincel de Formatação + Localizar & Substituir
  function syncTextFmtFromPaintStyle(style) {
    if (!style) return;
    ctrlState.copiedTextFormat = {
      bold: !!style.bold,
      italic: !!style.italic,
      underline: !!style.underline,
      strike: !!style.strike,
      color: utils.normalizeHex(style.color, '#0f172a'),
      fontSize: clamp(Number(style.fontSize) || 14, 4, 200),
      highlight: utils.sanitizeColor(style.highlight, 'transparent', true),
    };
    syncFloatingFormatState();
  }

  function activateFormatPainter(locked = false) {
    const first = selEls()[0];
    if (!first) return toast('Selecione um objeto primeiro para copiar o estilo.', true);
    const style = model.extractPaintStyle(first);
    ctrlState.copiedPaintStyle = style;
    syncTextFmtFromPaintStyle(style);
    S.formatPainter = { style, locked };
    setTool('select');
    render.syncToolbarPrefs();
    toast(locked ? 'Pincel contínuo ativo (Esc para sair).' : 'Pincel ativo: clique no objeto de destino.');
  }

  function copyFormatStyle() {
    const first = selEls()[0];
    if (!first) return toast('Selecione um objeto para copiar o estilo.', true);
    const style = model.extractPaintStyle(first);
    ctrlState.copiedPaintStyle = style;
    syncTextFmtFromPaintStyle(style);
    toast('Estilo copiado! Use Ctrl+Alt+V em outro objeto ou trecho de texto.');
  }

  function pasteFormatStyle() {
    if (!ctrlState.copiedPaintStyle) return toast('Copie um estilo primeiro (Ctrl+Alt+C).', true);
    render.mutateSel((el) => model.applyPaintStyle(el, ctrlState.copiedPaintStyle));
    toast('Estilo colado!');
  }

  function collectFindMatches() {
    const query = $('frFind')?.value || '';
    const matchCase = Boolean($('frCase')?.checked);
    const incFields = Boolean($('frIncludeFields')?.checked);
    ctrlState.frMatches = [];

    if (!query) {
      if ($('frStatus')) $('frStatus').textContent = '';
      return ctrlState.frMatches;
    }

    const needle = matchCase ? query : query.toLowerCase();
    S.doc.pages.forEach((p, pageIdx) => {
      p.elements.forEach((el) => {
        const props = [];
        if (el.type === 'text' || (el.type === 'shape' && !el.editableField)) props.push('text');
        if (incFields && isFieldEl(el)) props.push('placeholder');
        if (incFields && el.type === 'button') props.push('buttonLabel');

        for (const prop of props) {
          const val = String(el[prop] || '');
          const hay = matchCase ? val : val.toLowerCase();
          if (hay.includes(needle)) ctrlState.frMatches.push({ pageIdx, elId: el.id, prop });
        }
        if (el.type === 'table' && Array.isArray(el.cells)) {
          for (let r = 0; r < el.rows; r++) {
            for (let c = 0; c < el.cols; c++) {
              const cell = el.cells[r]?.[c];
              if (!cell || cell.mergedInto) continue;
              if (cell.editable && !incFields) continue;
              const val = String(cell.text || '');
              const hay = matchCase ? val : val.toLowerCase();
              if (hay.includes(needle)) ctrlState.frMatches.push({ pageIdx, elId: el.id, prop: 'tableCell', r, c });
            }
          }
        }
      });
    });

    if ($('frStatus')) {
      $('frStatus').textContent = ctrlState.frMatches.length
        ? `${ctrlState.frMatches.length} ocorrência(s) encontrada(s).`
        : 'Nenhuma ocorrência encontrada.';
    }
    return ctrlState.frMatches;
  }

  function focusFindMatch(idx) {
    if (!ctrlState.frMatches.length) return;
    ctrlState.frIndex = ((idx % ctrlState.frMatches.length) + ctrlState.frMatches.length) % ctrlState.frMatches.length;
    const m = ctrlState.frMatches[ctrlState.frIndex];
    S.pageIdx = m.pageIdx;
    S.sel = [m.elId];
    render.renderAll();
    if ($('frStatus')) $('frStatus').textContent = `Ocorrência ${ctrlState.frIndex + 1} de ${ctrlState.frMatches.length} (Página ${m.pageIdx + 1}).`;
  }

  function openFindReplaceModal() {
    render.commitActiveControl();
    render.closeInline();
    ctrlState.frIndex = -1;
    $('findReplaceModal')?.classList.remove('hidden');
    collectFindMatches();
    $('frFind')?.focus();
    $('frFind')?.select();
  }

  function replaceStringMatch(source, findStr, repStr, matchCase) {
    const escaped = findStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return String(source || '').replace(new RegExp(escaped, matchCase ? 'g' : 'gi'), () => repStr);
  }

  function buildThemePresetChipsHtml() {
    const presets = App.templates?.THEME_PRESETS || [];
    const curPrimary = utils.normalizeHex(S.doc.theme?.primary, '#1a73e8');
    return presets
      .map((tp) => {
        const isAct = curPrimary === utils.normalizeHex(tp.primary, '') ? ' active' : '';
        return `<button type="button" class="theme-preset-btn${isAct}" data-theme-preset="${utils.esc(tp.id)}" title="${utils.esc(tp.name)} (${utils.esc(tp.titleFont)} / ${utils.esc(tp.bodyFont)})">
          <span class="tp-dots">
            <span class="tp-dot" style="background:${tp.primary}"></span>
            <span class="tp-dot" style="background:${tp.accent}"></span>
            <span class="tp-dot" style="background:${tp.pageBg}"></span>
          </span>
          <span class="tp-name">${utils.esc(tp.name)}</span>
        </button>`;
      })
      .join('');
  }

  function renderThemePresetsUI() {
    const html = buildThemePresetChipsHtml();
    if ($('themePresetsList')) $('themePresetsList').innerHTML = html;
    if ($('modalThemePresets')) $('modalThemePresets').innerHTML = html;
  }

  function applyThemePresetById(presetId) {
    const tp = (App.templates?.THEME_PRESETS || []).find((x) => x.id === presetId);
    if (!tp) return;
    storage.snapshot();
    S.doc.theme = {
      primary: tp.primary,
      accent: tp.accent,
      titleFont: tp.titleFont,
      bodyFont: tp.bodyFont,
    };
    [tp.titleFont, tp.bodyFont].forEach((fm) => {
      if (fm && !CONST.STD_FONTS.includes(fm) && !S.localFonts[fm]) {
        if (!S.prefs.googleFonts.includes(fm)) S.prefs.googleFonts.push(fm);
        fonts.loadGoogleFontCss(fm);
      }
    });
    fonts.refreshFontSelects();
    model.applyThemeToDoc();
    renderThemePresetsUI();
    render.renderAll();
    storage.scheduleSave();
    toast(`Tema "${tp.name}" aplicado!`);
  }

  function openTemplatesModal() {
    render.commitActiveControl();
    render.closeInline();
    render.hidePopovers();

    const grid = $('templatesGrid');
    if (grid && App.templates?.DOC_TEMPLATES) {
      grid.innerHTML = App.templates.DOC_TEMPLATES.map(
        (tpl) => `
          <button type="button" class="tpl-card" data-tpl-id="${utils.esc(tpl.id)}">
            <div class="tpl-card-art" style="--tpl-ac:${tpl.accent}">
              <span class="tpl-badge">${utils.esc(tpl.badge)}</span>
              <div class="tpl-mock">
                <span class="tpl-mock-bar" style="background:${tpl.accent}"></span>
                <span class="tpl-mock-line w-3/4"></span>
                <span class="tpl-mock-line w-1/2"></span>
                <span class="tpl-mock-box"></span>
              </div>
            </div>
            <div class="tpl-card-body">
              <strong>${utils.esc(tpl.name)}</strong>
              <p>${utils.esc(tpl.desc)}</p>
            </div>
          </button>`
      ).join('');
    }
    renderThemePresetsUI();
    $('templatesModal')?.classList.remove('hidden');
  }

  async function applyTemplateById(tplId) {
    const tpl = (App.templates?.DOC_TEMPLATES || []).find((t) => t.id === tplId);
    if (!tpl) return;

    const hasContent =
      S.doc.pages.length > 1 ||
      S.doc.pages.some((p) => p.elements.length > 0 || p.bgAssetId || p.bgPdfId);

    if (hasContent) {
      const ok = await confirmDialog({
        title: `Usar modelo "${tpl.name}"?`,
        message: 'Isso substituirá o documento atual pelo modelo escolhido. Você ainda poderá desfazer com Ctrl+Z nesta sessão.',
        okText: 'Aplicar modelo',
        danger: false,
      });
      if (!ok) return;
    }

    storage.snapshot();
    S.doc = model.normalizeDoc(tpl.build());
    S.pageIdx = 0;
    S.sel = [];
    S.cropId = null;
    S.tableSel = null;
    S.pageGridView = false;

    [S.doc.theme?.titleFont, S.doc.theme?.bodyFont].forEach((fm) => {
      if (fm && !CONST.STD_FONTS.includes(fm) && !S.localFonts[fm]) {
        if (!S.prefs.googleFonts.includes(fm)) S.prefs.googleFonts.push(fm);
        fonts.loadGoogleFontCss(fm);
      }
    });

    $('templatesModal')?.classList.add('hidden');
    fonts.refreshFontSelects();
    renderThemePresetsUI();
    render.renderAll();
    fitZoom();
    storage.scheduleSave();
    toast(`Modelo "${tpl.name}" carregado!`);
  }

  function togglePageGridView(forceVal = null) {
    render.commitActiveControl();
    render.closeInline();
    S.pageGridView = forceVal !== null ? Boolean(forceVal) : !S.pageGridView;
    render.renderPageGrid?.();
    render.syncSpeakerNotes?.();
    if (!S.pageGridView) {
      requestAnimationFrame(() => render.renderRulers());
    }
  }

  function toggleSpeakerNotes(forceVal = null) {
    S.showNotes = forceVal !== null ? Boolean(forceVal) : !S.showNotes;
    if (S.showNotes && S.pageGridView) S.pageGridView = false;
    render.renderPageGrid?.();
    render.syncSpeakerNotes?.();
    requestAnimationFrame(() => render.renderRulers());
    if (S.showNotes) $('speakerNotesInput')?.focus();
  }

  const textAndToolsApi = {
    isRichTextCapable,
    captureTextSelectionFrom,
    getActiveRichRange,
    applyRichPartialStyle,
    toggleRichOrBoolProp,
    applyRichColorOrWhole,
    applyRichFontSizeOrWhole,
    getCopiedTextFormat,
    syncFloatingFormatState,
    copyInlineRichSelection,
    copyInlineTextFormat,
    pasteInlineTextFormat,
    pasteInlineContent,
    clearInlineSelectionFormat,
    openInlineContextMenu,
    renderMailMergeModal,
    openMailMergeModal,
    loadCsvFile,
    stepMailMergePreview,
    syncOcrEngineUI,
    syncPdfOcrModalState,
    openPdfOcrModal,
    activateFormatPainter,
    copyFormatStyle,
    pasteFormatStyle,
    collectFindMatches,
    focusFindMatch,
    openFindReplaceModal,
    replaceStringMatch,
    buildThemePresetChipsHtml,
    renderThemePresetsUI,
    applyThemePresetById,
    openTemplatesModal,
    applyTemplateById,
    togglePageGridView,
    toggleSpeakerNotes,
  };

  App._mod['controllers/text-and-tools'] = textAndToolsApi;
  App.textTools = textAndToolsApi;
})();
