(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { cssFillStyle, elHasHighlight, updateElDom } = App._mod['render/element-renderer'];
  const { CONST, S, pg, utils, storage, fonts, geom } = App;
  const { $, esc, clamp, isFieldEl, normalizeHex, sanitizeColor } = utils;

  function isBlockEl(node) {
    return Boolean(node && node.nodeType === Node.ELEMENT_NODE && /^(DIV|P|LI)$/.test(node.nodeName));
  }

  function isPlaceholderBr(br) {
    if (!br || br.nodeName !== 'BR') return false;
    if (br.dataset?.sentinel) return true;
    const parent = br.parentNode;
    if (!isBlockEl(parent)) return false;
    const children = Array.from(parent.childNodes).filter(
      (n) => !(n.nodeType === Node.TEXT_NODE && !n.nodeValue)
    );
    return children.length === 1 && children[0] === br;
  }

  function getInlineBgEl() {
    let bg = $('inlineEditorBg');
    const ed = $('inlineEditor');
    if (!bg && ed && ed.parentNode) {
      bg = document.createElement('div');
      bg.id = 'inlineEditorBg';
      bg.className = 'hidden';
      bg.setAttribute('aria-hidden', 'true');
      ed.parentNode.insertBefore(bg, ed);
    }
    return bg;
  }

  function getInlinePlainText(ed = $('inlineEditor')) {
    if (!ed) return '';
    let out = '';

    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        out += node.nodeValue.replace(/\r/g, '');
        return;
      }
      if (node.nodeName === 'BR') {
        if (!isPlaceholderBr(node)) out += '\n';
        return;
      }
      if (node.nodeType === Node.ELEMENT_NODE) {
        const children = node.childNodes;
        for (let i = 0; i < children.length; i++) {
          const child = children[i];
          if (isBlockEl(child) && i > 0) out += '\n';
          walk(child);
        }
      }
    };

    walk(ed);
    return out;
  }

  function offsetFromDomPoint(root, targetNode, targetOffset) {
    let count = 0;
    let found = false;

    const walkChild = (parent, idx) => {
      const child = parent.childNodes[idx];
      if (!child) return;
      if (isBlockEl(child) && idx > 0) count += 1;
      walk(child);
    };

    const walk = (node) => {
      if (found) return;
      if (node === targetNode) {
        if (node.nodeType === Node.TEXT_NODE) {
          count += Math.min(targetOffset, node.nodeValue.replace(/\r/g, '').length);
          found = true;
          return;
        }
        const limit = Math.min(targetOffset, node.childNodes.length);
        for (let i = 0; i < limit; i++) {
          walkChild(node, i);
          if (found) return;
        }
        found = true;
        return;
      }

      if (node.nodeType === Node.TEXT_NODE) {
        count += node.nodeValue.replace(/\r/g, '').length;
      } else if (node.nodeName === 'BR') {
        if (!isPlaceholderBr(node)) count += 1;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        for (let i = 0; i < node.childNodes.length; i++) {
          walkChild(node, i);
          if (found) return;
        }
      }
    };

    walk(root);
    return count;
  }

  function getInlineSelectionOffsets(ed = $('inlineEditor')) {
    if (!ed || !window.getSelection) return null;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!ed.contains(range.startContainer) || !ed.contains(range.endContainer)) return null;
    const a = offsetFromDomPoint(ed, range.startContainer, range.startOffset);
    const b = offsetFromDomPoint(ed, range.endContainer, range.endOffset);
    return { start: Math.min(a, b), end: Math.max(a, b) };
  }

  function findDomPointAtOffset(root, targetOffset) {
    let remaining = Math.max(0, targetOffset);
    let lastPoint = null;

    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const len = node.nodeValue.length;
        lastPoint = { node, offset: len };
        if (remaining <= len) return { node, offset: remaining };
        remaining -= len;
        return null;
      }
      if (node.nodeName === 'BR') {
        const parent = node.parentNode;
        const idx = Array.prototype.indexOf.call(parent.childNodes, node);
        if (isPlaceholderBr(node)) {
          lastPoint = { node: parent, offset: idx };
          if (remaining === 0) return { node: parent, offset: idx };
          return null;
        }
        if (remaining === 0) return { node: parent, offset: idx };
        remaining -= 1;
        lastPoint = { node: parent, offset: idx + 1 };
        return null;
      }
      if (node.nodeType === Node.ELEMENT_NODE) {
        for (let i = 0; i < node.childNodes.length; i++) {
          const child = node.childNodes[i];
          if (isBlockEl(child) && i > 0) {
            if (remaining === 0) return lastPoint || { node, offset: i };
            remaining -= 1;
          }
          const res = walk(child);
          if (res) return res;
        }
      }
      return null;
    };

    const found = walk(root);
    if (found) return found;
    if (lastPoint) return lastPoint;
    return { node: root, offset: 0 };
  }

  function restoreInlineSelectionOffsets(ed, start, end = start) {
    if (!ed || !window.getSelection) return;
    const sPt = findDomPointAtOffset(ed, start);
    const ePt = findDomPointAtOffset(ed, end);
    const range = document.createRange();
    try {
      range.setStart(sPt.node, sPt.offset);
      range.setEnd(ePt.node, ePt.offset);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch {}
  }

  function selectAllInline(ed = $('inlineEditor')) {
    if (!ed || !window.getSelection) return;
    const txt = getInlinePlainText(ed);
    if (!txt.length) {
      restoreInlineSelectionOffsets(ed, 0, 0);
      return;
    }
    restoreInlineSelectionOffsets(ed, 0, txt.length);
  }

  /**
   * Gera o HTML rico ao vivo (usando o texto/runs crus, sem resolver {{variáveis}}).
   * mode === 'bg': desenha só o marca-texto (camada de trás).
   * mode === 'fg': desenha só as letras, contornos e sombras (camada da frente).
   */
  function buildInlineRichHtml(el, mode = 'fg') {
    const baseBold = !!el.bold;
    const baseItalic = !!el.italic;
    const baseUnder = !!el.underline;
    const baseStrike = !!el.strike;
    const baseCol = normalizeHex(el.color, '#0f172a');
    const baseSz = Number(el.fontSize) || 14;
    const baseHl = sanitizeColor(el.highlight, 'transparent', true);

    const rawRuns =
      Array.isArray(el.runs) && el.runs.length
        ? el.runs
        : String(el.text ?? '')
          ? [{ text: String(el.text ?? '') }]
          : [];

    if (!rawRuns.length) return '';

    const fullTxt = rawRuns.map((r) => r.text).join('');
    if (!fullTxt) return '';

    const paragraphs = [[]];
    const shadowColor = normalizeHex(el.shadowColor, '#0f172a');
    const shadowCss = el.shadowOn && el.shadowAboveHighlight
      ? `text-shadow:${Number(el.shadowX) || 0}px ${Number(el.shadowY) || 0}px ${Math.max(0, Number(el.shadowBlur) || 0)}px ${shadowColor};`
      : '';

    rawRuns.forEach((r) => {
      const b = r.bold !== undefined ? r.bold : baseBold;
      const it = r.italic !== undefined ? r.italic : baseItalic;
      const u = r.underline !== undefined ? r.underline : baseUnder;
      const st = r.strike !== undefined ? r.strike : baseStrike;
      const col = r.color !== undefined ? normalizeHex(r.color, baseCol) : baseCol;
      const sz = r.fontSize !== undefined ? Number(r.fontSize) : baseSz;
      const hl = r.highlight !== undefined ? sanitizeColor(r.highlight, 'transparent', true) : baseHl;
      const deco = [u ? 'underline' : '', st ? 'line-through' : ''].filter(Boolean).join(' ') || 'none';
      const hasHl = hl !== 'transparent';

      const parts = String(r.text || '').split('\n');
      parts.forEach((part, index) => {
        if (index > 0) paragraphs.push([]);
        if (!part) return;
        if (mode === 'bg') {
          const hlCss = hasHl
            ? `background-color:${hl};box-shadow:0.24em 0 0 ${hl},-0.24em 0 0 ${hl};padding:0.04em 0;box-decoration-break:clone;-webkit-box-decoration-break:clone;border-radius:2px;`
            : '';
          paragraphs[paragraphs.length - 1].push(
            `<span style="font-size:${sz}px;font-weight:${b ? '700' : '400'};font-style:${it ? 'italic' : 'normal'};color:transparent;-webkit-text-stroke:0 transparent;text-decoration:none;${hlCss}">${esc(part)}</span>`
          );
        } else {
          const shCss = hasHl && el.shadowOn && el.shadowAboveHighlight ? shadowCss : '';
          paragraphs[paragraphs.length - 1].push(
            `<span style="font-size:${sz}px;font-weight:${b ? '700' : '400'};font-style:${it ? 'italic' : 'normal'};text-decoration:${deco};color:${col};${shCss}">${esc(part)}</span>`
          );
        }
      });
    });

    const trailingNewline = fullTxt.endsWith('\n');
    const paragraphGap = Math.max(0, Number(el.paragraphSpacingBefore) || 0);
    return paragraphs.map((parts, index) => {
      const emptyContent = trailingNewline && index === paragraphs.length - 1
        ? '<br data-sentinel="1" />'
        : '<br />';
      return `<div style="${index ? `margin-top:${paragraphGap}px;` : ''}">${parts.join('') || emptyContent}</div>`;
    }).join('');
  }

  /**
   * Sincroniza os botões da barra superior e do inspetor com o estilo do trecho selecionado.
   */
  function syncRichSelectionToolbar(el, start, end) {
    if (!el || !App.richText || end <= start) return;
    const st = App.richText.getRangeStyle(el, start, end);
    $('tbBold')?.classList.toggle('active', st.bold);
    $('tbItalic')?.classList.toggle('active', st.italic);
    $('tbUnder')?.classList.toggle('active', st.underline);
    $('tbStrike')?.classList.toggle('active', st.strike);
    $('pBold')?.classList.toggle('active', st.bold);
    $('pItalic')?.classList.toggle('active', st.italic);
    $('pUnder')?.classList.toggle('active', st.underline);
    $('pStrike')?.classList.toggle('active', st.strike);

    if ($('tbColor')) $('tbColor').value = st.color;
    if ($('tbColorBar')) $('tbColorBar').style.background = st.color;
    if ($('pColor')) $('pColor').value = st.color;
    if ($('tbSize') && document.activeElement !== $('tbSize')) $('tbSize').value = st.fontSize;
    if ($('pFontSize') && document.activeElement !== $('pFontSize')) $('pFontSize').value = st.fontSize;
    const hasHl = Boolean(st.highlight && st.highlight !== 'transparent');
    if ($('tbHighlight') && hasHl) $('tbHighlight').value = st.highlight;
    if ($('tbHighlightBar')) {
      $('tbHighlightBar').classList.toggle('is-none', !hasHl);
      if (hasHl) $('tbHighlightBar').style.background = st.highlight;
    }
    if ($('pHighlight') && hasHl) $('pHighlight').value = st.highlight;
    App.render.updateFloatingTextBar(el, start, end);
  }

  function openTableCellInline(elId, r, c) {
    const el = pg().elements.find((e) => e.id === elId);
    if (!el || el.type !== 'table' || el.locked) return;
    const root = App.table ? App.table.getRootCoord(el, r, c) : { r, c };
    const cell = el.cells?.[root.r]?.[root.c];
    if (!cell) return;

    S.editId = null;
    S.textSelection = null;
    S.editCell = { elId, r: root.r, c: root.c };
    S.tableSel = { elId, r1: root.r, c1: root.c, r2: root.r, c2: root.c };

    const ed = $('inlineEditor');
    if (!ed) return;
    ed.classList.remove('hidden');

    updateElDom(el, true);
    App.render.renderSelection();
    syncInlineEditor(true);
    App.render.syncInspector(true);

    ed.focus();
    selectAllInline(ed);
  }

  function openInline(id) {
    const el = pg().elements.find((e) => e.id === id);
    if (!el || el.locked) return;
    if (el.type === 'table') {
      const r = S.tableSel?.elId === id ? S.tableSel.r1 : 0;
      const c = S.tableSel?.elId === id ? S.tableSel.c1 : 0;
      openTableCellInline(id, r, c);
      return;
    }
    if (!['text', 'textfield', 'shape'].includes(el.type) || (el.type === 'shape' && el.shape === 'line')) {
      return;
    }
    S.editCell = null;
    S.textSelection = null;
    S.editId = id;

    const ed = $('inlineEditor');
    if (!ed) return;
    ed.classList.remove('hidden');
    App.render.renderStage();
    syncInlineEditor(true);
    ed.focus();
    selectAllInline(ed);
  }

  function syncInlineEditor(forceContent = false, explicitSel = null) {
    const ed = $('inlineEditor');
    const bg = getInlineBgEl();
    if (!ed) return;

    // 1) Edição inline de célula de tabela
    if (S.editCell) {
      if (bg) { bg.classList.add('hidden'); bg.innerHTML = ''; }
      const el = pg().elements.find((e) => e.id === S.editCell.elId);
      const cell = el?.type === 'table' ? el.cells?.[S.editCell.r]?.[S.editCell.c] : null;
      if (!el || !cell || cell.mergedInto) {
        S.editCell = null;
        ed.classList.add('hidden');
        return;
      }

      const box = geom.getTableCellBox(el, S.editCell.r, S.editCell.c);
      const isHeader = el.headerRow && S.editCell.r === 0;
      const isZebra = el.zebraOn && (el.headerRow ? (S.editCell.r > 0 && S.editCell.r % 2 === 0) : (S.editCell.r % 2 === 1));
      const bgCol = cell.bg
        ? normalizeHex(cell.bg, '#ffffff')
        : isHeader
          ? normalizeHex(el.headerBg, '#1e293b')
          : isZebra
            ? normalizeHex(el.zebraColor, '#f8fafc')
            : (el.fillTransparent ? normalizeHex(pg().bg, '#ffffff') : normalizeHex(el.fill, '#ffffff'));
      const txtCol = cell.color
        ? normalizeHex(cell.color, '#0f172a')
        : (isHeader ? normalizeHex(el.headerColor, '#ffffff') : normalizeHex(el.color, '#0f172a'));
      const isBold = cell.bold !== null && cell.bold !== undefined ? cell.bold : (isHeader ? true : !!el.bold);
      const isItalic = cell.italic !== null && cell.italic !== undefined ? cell.italic : !!el.italic;
      const fz = cell.editable ? (Number(cell.fieldFontSize) || Number(el.fontSize) || 10) : (Number(el.fontSize) || 10);
      const padX = clamp(Number(el.cellPadX ?? 5), 0, 24);
      const padY = clamp(Number(el.cellPadY ?? 3), 0, 24);

      const rot = Number(el.rotation) || 0;
      const rad = (rot * Math.PI) / 180;
      const ox = box.x + box.w / 2 - el.w / 2;
      const oy = box.y + box.h / 2 - el.h / 2;
      const cx = el.x + el.w / 2 + ox * Math.cos(rad) - oy * Math.sin(rad);
      const cy = el.y + el.h / 2 + ox * Math.sin(rad) + oy * Math.cos(rad);

      ed.style.cssText = `left:${cx - box.w / 2}px;top:${cy - box.h / 2}px;width:${box.w}px;height:${box.h}px;transform:rotate(${rot}deg);padding:${padY}px ${padX}px;overflow:auto;background:${bgCol};font-family:${fonts.cssFontFamily(el.fontFamily || 'Jost')};font-size:${fz}px;font-weight:${isBold ? '700' : '400'};font-style:${isItalic ? 'italic' : 'normal'};text-align:${cell.align || el.align || 'left'};line-height:1.2;color:${txtCol};`;

      if (forceContent || document.activeElement !== ed) {
        const saved = explicitSel || (document.activeElement === ed ? getInlineSelectionOffsets(ed) : null);
        const rawTxt = String(cell.text || '');
        ed.innerHTML = rawTxt ? `${esc(rawTxt)}${rawTxt.endsWith('\n') ? '<br data-sentinel="1" />' : ''}` : '';
        if (saved && document.activeElement === ed) restoreInlineSelectionOffsets(ed, saved.start, saved.end);
      }
      return;
    }

    // 2) Sem elemento em edição
    if (!S.editId) {
      ed.classList.add('hidden');
      if (bg) { bg.classList.add('hidden'); bg.innerHTML = ''; }
      return;
    }
    const el = pg().elements.find((e) => e.id === S.editId);
    if (!el) {
      S.editId = null;
      ed.classList.add('hidden');
      if (bg) { bg.classList.add('hidden'); bg.innerHTML = ''; }
      return;
    }

    const isF = isFieldEl(el);
    const sf = el.type === 'shape' && el.editableField ? geom.getSafeRectPt(el) : { ix: 0, iy: 0, iw: el.w, ih: el.h };
    const fz = isF ? geom.getEffectiveFieldFontSize(el, sf.iw, sf.ih, el.placeholder || '00') : (Number(el.fontSize) || 14);
    const sw = !isF && el.textStrokeOn ? (Number(el.textStrokeWidth) || 0.75) * 2 : 0;
    const padTop = isF && !el.multiline ? Math.max(CONST.TEXT_PAD_Y, Math.round((sf.ih - fz * 1.18) / 2)) : CONST.TEXT_PAD_Y;
    const bgCol = el.fillTransparent ? normalizeHex(pg().bg, '#ffffff') : cssFillStyle(el, normalizeHex(pg().bg, '#ffffff'));
    const txtCol = normalizeHex(isF ? el.fieldColor : el.color, '#0f172a');
    const stCol = normalizeHex(el.textStrokeColor, '#000000');

    const sharedBoxCss = `left:${el.x + sf.ix}px;top:${el.y + sf.iy}px;width:${sf.iw}px;height:${sf.ih}px;transform:rotate(${el.rotation || 0}deg);padding:${padTop}px ${CONST.TEXT_PAD_X}px ${CONST.TEXT_PAD_Y}px;font-family:${fonts.cssFontFamily(isF ? el.fieldFont : el.fontFamily)};font-size:${fz}px;font-weight:${el.bold ? '700' : '400'};font-style:${el.italic ? 'italic' : 'normal'};text-transform:${isF ? 'none' : (el.textCase || 'none')};text-align:${isF ? (el.fieldAlign || 'left') : (el.align || 'left')};line-height:${isF ? 1.18 : (Number(el.lineHeight) || 1.25)};letter-spacing:${isF ? 0 : (Number(el.letterSpacing) || 0)}px;--paragraph-spacing-before:${Number(el.paragraphSpacingBefore) || 0}px;`;

    const outerDeco = isF ? ([el.underline && 'underline', el.strike && 'line-through'].filter(Boolean).join(' ') || 'none') : 'none';
    ed.style.cssText = `${sharedBoxCss}overflow:${isF ? 'auto' : 'visible'};background:${isF ? bgCol : 'transparent'};text-decoration:${outerDeco};color:${txtCol};-webkit-text-stroke:${sw > 0 ? `${sw}px ${stCol}` : '0px transparent'};paint-order:stroke fill;`;

    if (bg) {
      if (!isF && elHasHighlight(el)) {
        bg.classList.remove('hidden');
        bg.style.cssText = `${sharedBoxCss}background:transparent;color:transparent;-webkit-text-stroke:0px transparent;text-decoration:none;opacity:${clamp(Number(el.opacity ?? 1), 0, 1)};`;
        bg.innerHTML = buildInlineRichHtml(el, 'bg');
      } else {
        bg.classList.add('hidden');
        bg.innerHTML = '';
      }
    }

    if (forceContent || document.activeElement !== ed) {
      const wasFocused = document.activeElement === ed;
      const saved = explicitSel || (wasFocused ? getInlineSelectionOffsets(ed) : null);
      if (isF) {
        const rawTxt = String(el.placeholder || '');
        ed.innerHTML = rawTxt ? `${esc(rawTxt)}${rawTxt.endsWith('\n') ? '<br data-sentinel="1" />' : ''}` : '';
      } else {
        ed.innerHTML = buildInlineRichHtml(el, 'fg');
      }
      if (saved && wasFocused) {
        restoreInlineSelectionOffsets(ed, saved.start, saved.end);
      }
    }
  }

  function closeInline(silent = false) {
    App.render.hideFloatingTextBar();
    $('inlineCtxMenu')?.classList.add('hidden');
    if (!S.editId && !S.editCell) return;
    storage.flushPendingSnap();

    const editedId = S.editId;
    const editedEl = editedId ? pg().elements.find((e) => e.id === editedId) : null;
    const isMaster = Boolean(editedEl?.repeatAllPages);

    S.editId = null;
    S.editCell = null;
    S.textSelection = null;
    const ed = $('inlineEditor');
    if (ed) {
      ed.classList.add('hidden');
      ed.innerHTML = '';
    }
    const bg = $('inlineEditorBg');
    if (bg) {
      bg.classList.add('hidden');
      bg.innerHTML = '';
    }
    if (!silent) {
      App.render.renderStage();
      if (isMaster) App.render.renderPagesSidebar();
      else App.render.updateActivePageThumb();
      App.render.renderLayers();
    }
  }

  App._mod['render/inline-editor'] = {
    isBlockEl,
    isPlaceholderBr,
    getInlineBgEl,
    getInlinePlainText,
    offsetFromDomPoint,
    getInlineSelectionOffsets,
    findDomPointAtOffset,
    restoreInlineSelectionOffsets,
    selectAllInline,
    buildInlineRichHtml,
    syncRichSelectionToolbar,
    openTableCellInline,
    openInline,
    syncInlineEditor,
    closeInline,
  };
})();
