(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { emitUiState } = App._mod['core/context'];
  const { elLabel, hasTypography, updateElDom } = App._mod['render/element-renderer'];
  const { syncInlineEditor } = App._mod['render/inline-editor'];
  const { renderSelection, renderStage } = App._mod['render/stage-renderer'];
  const { renderLayers, renderPagesSidebar, scheduleThumbRender, syncSpeakerNotes, updateActivePageThumb } = App._mod['render/sidebar-renderer'];
  const { CONST, S, pg, selEls, utils, model, storage } = App;
  const { $, clamp, r1, isFieldEl, isAcroField, normalizeHex, toast } = utils;

  function commitActiveControl() {
    const ae = document.activeElement;
    if (ae && ae !== document.body && ae.id !== 'inlineEditor' && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName)) {
      ae.blur();
    }
  }

  const commonVal = (arr, fn) => {
    const v = fn(arr[0]);
    return arr.every((x) => fn(x) === v) ? { varied: false, val: v } : { varied: true, val: '' };
  };

  const setInp = (id, cv, rnd = false, force = false) => {
    const el = $(id);
    if (!el || (!force && document.activeElement === el)) return;
    el.placeholder = cv.varied ? 'Variado' : '';
    el.value = cv.varied ? '' : (rnd ? r1(cv.val) : (cv.val ?? ''));
  };

  const setSel = (id, cv, force = false) => {
    const el = $(id);
    if (!el || (!force && document.activeElement === el)) return;
    let opt = el.querySelector('option[value="__varied__"]');
    if (cv.varied) {
      if (!opt) {
        opt = document.createElement('option');
        opt.value = '__varied__';
        opt.textContent = '— Variado —';
        el.prepend(opt);
      }
      el.value = '__varied__';
    } else {
      if (opt) opt.remove();
      el.value = cv.val ?? '';
    }
  };

  const setChk = (id, cv) => {
    const el = $(id);
    if (!el) return;
    el.indeterminate = cv.varied;
    el.checked = !cv.varied && !!cv.val;
  };

  const setCol = (id, cv) => {
    const el = $(id);
    if (el && !cv.varied && cv.val) el.value = normalizeHex(cv.val, '#000000');
  };

  function syncContextualToolbar(els, force = false) {
    const hasSel = els.length > 0;
    const showTextTools = hasSel && els.some(hasTypography);

    const pdfEditOn = Boolean(S.pdfTextEdit?.active && S.pdfTextEdit.pageIdx === S.pageIdx);
    $('tbEmptyHint')?.classList.toggle('hidden', hasSel || pdfEditOn);
    $('tbGroupText')?.classList.toggle('hidden', !showTextTools);
    $('tbGroupStyle')?.classList.toggle('hidden', !hasSel);

    if (!hasSel) {
      requestAnimationFrame(syncToolbarScrollButtons);
      return;
    }

    const first = els[0];
    const isF = isFieldEl(first) || first.type === 'button';

    if ($('tbFont')) $('tbFont').value = isF ? (first.fieldFont || 'Jost') : (first.fontFamily || 'Jost');
    if ($('tbSize') && (force || document.activeElement !== $('tbSize'))) {
      if (isFieldEl(first) && first.fieldSizeMode === 'auto') {
        $('tbSize').value = '';
        $('tbSize').placeholder = 'Auto';
      } else {
        $('tbSize').placeholder = '';
        $('tbSize').value = isF ? (first.fieldFontSize || 12) : (first.fontSize || 14);
      }
    }

    $('tbBold')?.classList.toggle('active', els.every((e) => !!e.bold));
    $('tbItalic')?.classList.toggle('active', els.every((e) => !!e.italic));
    $('tbUnder')?.classList.toggle('active', els.every((e) => !!e.underline));
    $('tbStrike')?.classList.toggle('active', els.every((e) => !!e.strike));

    const curAl = isF ? (first.fieldAlign || 'left') : (first.align || 'left');
    $('tbAlignL')?.classList.toggle('active', curAl === 'left');
    $('tbAlignC')?.classList.toggle('active', curAl === 'center');
    $('tbAlignR')?.classList.toggle('active', curAl === 'right');
    $('tbAlignJ')?.classList.toggle('active', curAl === 'justify');
    if ($('tbAlignJ')) {
      $('tbAlignJ').disabled = !els.every((el) => el.type === 'text' || (el.type === 'shape' && !el.editableField));
    }
    const verticals = new Set(els.map((e) => e.vAlign || 'top'));
    const curV = verticals.size === 1 ? verticals.values().next().value : '';
    $('tbVAlignTop')?.classList.toggle('active', curV === 'top');
    $('tbVAlignMid')?.classList.toggle('active', curV === 'middle');
    $('tbVAlignBot')?.classList.toggle('active', curV === 'bottom');

    const textCol = normalizeHex(isF ? first.fieldColor : first.color, '#0f172a');
    if ($('tbColor')) $('tbColor').value = textCol;
    if ($('tbColorBar')) $('tbColorBar').style.background = textCol;

    const canHighlight = els.some((e) => e.type === 'text' || (e.type === 'shape' && !e.editableField && e.shape !== 'line'));
    $('wrapTbHighlight')?.classList.toggle('hidden', !canHighlight);
    const hlCol = first.highlight && first.highlight !== 'transparent' ? normalizeHex(first.highlight, '#fef08a') : '';
    if ($('tbHighlight')) $('tbHighlight').value = hlCol || '#fef08a';
    if ($('tbHighlightBar')) {
      $('tbHighlightBar').classList.toggle('is-none', !hlCol);
      if (hlCol) $('tbHighlightBar').style.background = hlCol;
    }

    const canFill = els.some((e) => e.type !== 'image' && e.type !== 'connector' && !(e.type === 'shape' && e.shape === 'line'));
    $('wrapTbFill')?.classList.toggle('hidden', !canFill);
    const fillNone = Boolean(first.fillTransparent || first.fill === 'transparent');
    const fillCol = normalizeHex(first.fill, '#ffffff');
    if ($('tbFill')) $('tbFill').value = fillCol;
    if ($('tbFillBar')) {
      $('tbFillBar').classList.toggle('is-none', fillNone);
      if (!fillNone) $('tbFillBar').style.background = fillCol;
    }

    const borderNone = Boolean(first.strokeTransparent || !first.strokeWidth);
    const borderCol = normalizeHex(first.stroke, '#1e293b');
    if ($('tbBorder')) $('tbBorder').value = borderCol;
    if ($('tbBorderBar')) {
      $('tbBorderBar').classList.toggle('is-none', borderNone);
      if (!borderNone) $('tbBorderBar').style.background = borderCol;
    }

    requestAnimationFrame(syncToolbarScrollButtons);
  }

  function syncInspector(force = false) {
    const els = selEls();
    $('propsEmpty')?.classList.toggle('hidden', els.length > 0);
    $('propsPanel')?.classList.toggle('hidden', els.length === 0);
    if ($('inspectorTitle')) {
      $('inspectorTitle').textContent = els.length > 0 ? 'Opções de formatação' : 'Opções da página';
    }
    if ($('inspectorSub')) {
      $('inspectorSub').textContent =
        els.length === 0
          ? 'Clique em um objeto na folha para formatá-lo'
          : els.length === 1
            ? elLabel(els[0])
            : `${els.length} objetos selecionados`;
    }

    syncContextualToolbar(els, force);

    if (!els.length) emitUiState({ selectionLocked: false });
    if (els.length) {
      $('selBadge').textContent = els.length === 1 ? elLabel(els[0]) : `${els.length} selecionados`;
      const allLocked = els.every((e) => e.locked);
      emitUiState({ selectionLocked: allLocked });

      $('smartCombineCard')?.classList.toggle(
        'hidden',
        !(els.length === 2 && els.some((e) => e.type === 'shape' && e.shape !== 'line') && els.some((e) => e.type === 'textfield'))
      );

      setInp('pX', commonVal(els, (e) => e.x * CONST.PT_TO_MM), true, force);
      setInp('pY', commonVal(els, (e) => e.y * CONST.PT_TO_MM), true, force);
      setInp('pW', commonVal(els, (e) => e.w * CONST.PT_TO_MM), true, force);
      setInp('pH', commonVal(els, (e) => e.h * CONST.PT_TO_MM), true, force);
      const canRotate = els.some((e) => e.type !== 'connector');
      $('wrapRot')?.classList.toggle('hidden', !canRotate);
      setInp('pRot', commonVal(els, (e) => e.rotation || 0), true, force);
      setInp('pOp', commonVal(els, (e) => Math.round((e.opacity ?? 1) * 100)), false, force);
      setChk('pLockRatio', commonVal(els, (e) => !!e.lockRatio));
      $('pFlipH')?.classList.toggle('active', els.every((e) => !!e.flipX));
      $('pFlipV')?.classList.toggle('active', els.every((e) => !!e.flipY));

      const canMaster = els.every((e) => !isAcroField(e));
      $('wrapRepeatAll')?.classList.toggle('hidden', !canMaster);
      if (canMaster) setChk('pRepeatAll', commonVal(els, (e) => !!e.repeatAllPages));

      const allShape = els.every((e) => e.type === 'shape');
      $('secShape').classList.toggle('hidden', !allShape);
      if (allShape) {
        $('wrapRadius').classList.toggle('hidden', !els.some((e) => e.shape === 'rounded-rect'));
        $('wrapSides').classList.toggle('hidden', !els.some((e) => e.shape === 'polygon'));
        setInp('pRadius', commonVal(els, (e) => e.borderRadius ?? 10), false, force);
        setInp('pSides', commonVal(els, (e) => e.sides ?? 6), false, force);
        setChk('pEditableField', commonVal(els, (e) => !!e.editableField));
        $('wrapSafePad').classList.toggle('hidden', !els.some((e) => e.editableField));
        setInp('pPadH', commonVal(els, (e) => e.padH ?? 0), false, force);
        setInp('pPadV', commonVal(els, (e) => e.padV ?? 0), false, force);
      }

      const allImage = els.every((e) => e.type === 'image');
      $('secImage')?.classList.toggle('hidden', !allImage);
      if (allImage) {
        const maskCv = commonVal(els, (e) => e.imgMask || 'none');
        setSel('pImgMask', maskCv, force);
        const showRadius = maskCv.varied || maskCv.val === 'none' || maskCv.val === 'rounded';
        $('wrapImgRadius')?.classList.toggle('hidden', !showRadius);
        setInp('pImgRadius', commonVal(els, (e) => e.imgRadius ?? 0), false, force);

        const isCropOn = els.length === 1 && S.cropId === els[0].id;
        $('pImgCropToggle')?.classList.toggle('active', isCropOn);
        if ($('pImgCropToggle')) $('pImgCropToggle').textContent = isCropOn ? 'Concluir' : 'Recortar';

        setInp('pCropT', commonVal(els, (e) => e.cropT ?? 0), true, force);
        setInp('pCropB', commonVal(els, (e) => e.cropB ?? 0), true, force);
        setInp('pCropL', commonVal(els, (e) => e.cropL ?? 0), true, force);
        setInp('pCropR', commonVal(els, (e) => e.cropR ?? 0), true, force);

        const brCv = commonVal(els, (e) => e.brightness ?? 100);
        const ctCv = commonVal(els, (e) => e.contrast ?? 100);
        const stCv = commonVal(els, (e) => e.saturate ?? 100);
        if ($('pImgBright') && !brCv.varied) $('pImgBright').value = brCv.val;
        if ($('valImgBright')) $('valImgBright').textContent = brCv.varied ? '—' : `${brCv.val}%`;
        if ($('pImgContrast') && !ctCv.varied) $('pImgContrast').value = ctCv.val;
        if ($('valImgContrast')) $('valImgContrast').textContent = ctCv.varied ? '—' : `${ctCv.val}%`;
        if ($('pImgSat') && !stCv.varied) $('pImgSat').value = stCv.val;
        if ($('valImgSat')) $('valImgSat').textContent = stCv.varied ? '—' : `${stCv.val}%`;
        $('pImgGrayBtn')?.classList.toggle('active', els.every((e) => (e.saturate ?? 100) === 0));
      }

      const allTable = els.every((e) => e.type === 'table');
      $('secTable')?.classList.toggle('hidden', !allTable);
      if (allTable) {
        const singleTbl = els.length === 1 ? els[0] : null;
        $('wrapTblCell')?.classList.toggle('hidden', !singleTbl);

        if (singleTbl && App.table) {
          if (!S.tableSel || S.tableSel.elId !== singleTbl.id) {
            S.tableSel = { elId: singleTbl.id, r1: 0, c1: 0, r2: 0, c2: 0 };
          }
          const rng = App.table.getSelectionRange(singleTbl, S.tableSel);
          const roots = App.table.getSelectedRootCells(singleTbl, S.tableSel);
          const cellsArr = roots.map((x) => x.cell);

          if ($('lblTblCellSel')) {
            const spanR = rng.rMax - rng.rMin + 1;
            const spanC = rng.cMax - rng.cMin + 1;
            $('lblTblCellSel').textContent =
              roots.length === 1
                ? `Célula L${roots[0].r + 1} C${roots[0].c + 1}${cellsArr[0].rowSpan > 1 || cellsArr[0].colSpan > 1 ? ` (${cellsArr[0].rowSpan}×${cellsArr[0].colSpan})` : ''}`
                : `${roots.length} células (${spanR}×${spanC})`;
          }

          if ($('pTblMerge')) $('pTblMerge').disabled = rng.rMin === rng.rMax && rng.cMin === rng.cMax;
          if ($('pTblUnmerge')) $('pTblUnmerge').disabled = !cellsArr.some((c) => (c.rowSpan || 1) > 1 || (c.colSpan || 1) > 1);
          if ($('pTblDelRow')) $('pTblDelRow').disabled = singleTbl.rows <= 1;
          if ($('pTblDelCol')) $('pTblDelCol').disabled = singleTbl.cols <= 1;

          if (cellsArr.length) {
            setCol('pCellBg', commonVal(cellsArr, (c) => c.bg || singleTbl.fill || '#ffffff'));
            setCol('pCellColor', commonVal(cellsArr, (c) => c.color || singleTbl.color || '#0f172a'));
            $('pCellBold')?.classList.toggle('active', cellsArr.every((c) => c.bold === true));
            $('pCellItalic')?.classList.toggle('active', cellsArr.every((c) => c.italic === true));
            setSel('pCellAlign', commonVal(cellsArr, (c) => c.align || ''), force);
            setSel('pCellVAlign', commonVal(cellsArr, (c) => c.vAlign || ''), force);

            const edCv = commonVal(cellsArr, (c) => !!c.editable);
            setChk('pCellEditable', edCv);
            const anyEd = cellsArr.some((c) => c.editable);
            $('wrapCellPdfOpts')?.classList.toggle('hidden', !anyEd);
            if (anyEd) {
              const edCells = cellsArr.filter((c) => c.editable);
              setInp('pCellFieldName', commonVal(edCells, (c) => c.fieldName || ''), false, force);
              const dupCell = $('dupCellFieldHint');
              if (dupCell) {
                const hasDup = roots.length === 1 && model.hasTableCellNameConflict(singleTbl, roots[0].r, roots[0].c);
                dupCell.classList.toggle('hidden', !hasDup);
              }
              const smCv = commonVal(edCells, (c) => c.fieldSizeMode || 'autoMax');
              setSel('pCellSizeMode', smCv, force);
              $('wrapCellFontSize')?.classList.toggle('hidden', !smCv.varied && smCv.val === 'auto');
              setInp('pCellFontSize', commonVal(edCells, (c) => c.fieldFontSize || singleTbl.fontSize || 10), false, force);
              setChk('pCellMultiline', commonVal(edCells, (c) => !!c.multiline));
            }
          }
        }

        setChk('pTblHeader', commonVal(els, (e) => !!e.headerRow));
        $('wrapTblHeaderCols')?.classList.toggle('hidden', !els.some((e) => e.headerRow));
        setCol('pTblHeaderBg', commonVal(els, (e) => e.headerBg || '#1e293b'));
        setCol('pTblHeaderColor', commonVal(els, (e) => e.headerColor || '#ffffff'));

        setChk('pTblZebra', commonVal(els, (e) => !!e.zebraOn));
        $('wrapTblZebraCol')?.classList.toggle('hidden', !els.some((e) => e.zebraOn));
        setCol('pTblZebraColor', commonVal(els, (e) => e.zebraColor || '#f8fafc'));

        setSel('pTblBorders', commonVal(els, (e) => e.gridBorderMode || 'all'), force);
        setInp('pTblPadX', commonVal(els, (e) => e.cellPadX ?? 5), false, force);
        setInp('pTblPadY', commonVal(els, (e) => e.cellPadY ?? 3), false, force);
        setSel('pTblFont', commonVal(els, (e) => e.fontFamily || 'Jost'), force);
        setInp('pTblFontSize', commonVal(els, (e) => e.fontSize || 10), false, force);
        setCol('pTblColor', commonVal(els, (e) => e.color || '#0f172a'));
        setSel('pTblAlign', commonVal(els, (e) => e.align || 'left'), force);
        setSel('pTblVAlign', commonVal(els, (e) => e.vAlign || 'middle'), force);
      }

      const allConn = els.every((e) => e.type === 'connector');
      $('secConnector')?.classList.toggle('hidden', !allConn);
      if (allConn) {
        setSel('pConnStyle', commonVal(els, (e) => e.connStyle || 'straight'), force);
        setSel('pConnStartHead', commonVal(els, (e) => e.startHead || 'none'), force);
        setSel('pConnEndHead', commonVal(els, (e) => e.endHead || 'arrow'), force);
        setInp('pConnHeadSize', commonVal(els, (e) => e.headSize ?? 8), false, force);

        const anyAnchored = els.some((e) => e.startAnchor || e.endAnchor);
        if ($('pConnDetach')) $('pConnDetach').disabled = !anyAnchored;

        if ($('pConnAnchorInfo')) {
          if (els.length === 1) {
            const cEl = els[0];
            const fmtAnc = (anc) => {
              if (!anc) return 'Livre';
              const target = pg().elements.find((o) => o.id === anc.elId);
              const sideLbl = { n: 'Topo', e: 'Direita', s: 'Base', w: 'Esquerda' }[anc.side] || anc.side;
              return target ? `${elLabel(target)} (${sideLbl})` : 'Livre';
            };
            $('pConnAnchorInfo').textContent = `Início: ${fmtAnc(cEl.startAnchor)} • Fim: ${fmtAnc(cEl.endAnchor)}`;
          } else {
            $('pConnAnchorInfo').textContent = anyAnchored ? 'Alguns conectores estão ancorados.' : 'Todos livres.';
          }
        }
      }

      const allField = els.every((e) => isAcroField(e) && e.type !== 'button');
      $('secField').classList.toggle('hidden', !allField);
      if (allField) {
        const allRadio = els.every((e) => e.type === 'radio');
        const allCheckOrRadio = els.every((e) => e.type === 'checkbox' || e.type === 'radio');

        if ($('lblFieldName')) $('lblFieldName').textContent = allRadio ? 'Nome do Grupo (ID)' : 'Nome do Campo (ID)';
        setInp('pFieldName', commonVal(els, (e) => e.fieldName || ''), false, force);

        const dupHint = $('dupFieldNameHint');
        if (dupHint) {
          const hasDup = els.length === 1 && model.hasFieldNameConflict(els[0]);
          dupHint.classList.toggle('hidden', !hasDup);
        }

        $('wrapRadio')?.classList.toggle('hidden', !allRadio);
        if (allRadio) {
          setInp('pRadioValue', commonVal(els, (e) => e.radioValue || ''), false, force);
          setChk('pRadioChecked', commonVal(els, (e) => !!e.checked));
          const dupRadioHint = $('dupRadioValHint');
          if (dupRadioHint) dupRadioHint.classList.toggle('hidden', !(els.length === 1 && model.hasRadioValueConflict(els[0])));
        }

        $('wrapPlaceholder')?.classList.toggle('hidden', allCheckOrRadio);
        if (!allCheckOrRadio) setInp('pPlaceholder', commonVal(els, (e) => e.placeholder || ''), false, force);

        const hasTxtF = els.some(isFieldEl);
        const hasNonDropdownTxtF = els.some((e) => isFieldEl(e) && e.type !== 'dropdown');
        $('wrapFieldText').classList.toggle('hidden', !hasTxtF);
        $('wrapCheckbox').classList.toggle('hidden', !els.every((e) => e.type === 'checkbox'));
        $('wrapDropdown').classList.toggle('hidden', !els.every((e) => e.type === 'dropdown'));

        if (hasTxtF) {
          setSel('pFieldFont', commonVal(els, (e) => e.fieldFont || 'Jost'), force);
          const mCv = commonVal(els, (e) => e.fieldSizeMode || 'auto');
          setSel('pFieldSizeMode', mCv, force);
          $('wrapFieldFontSize').classList.toggle('hidden', !mCv.varied && mCv.val === 'auto');
          $('lblFieldFontSize').textContent = mCv.val === 'autoMax' ? 'Tam. Máx (pt)' : 'Tamanho (pt)';
          setInp('pFieldFontSize', commonVal(els, (e) => e.fieldFontSize || 12), false, force);
          setSel('pFieldAlign', commonVal(els, (e) => e.fieldAlign || 'left'), force);
          $('pFieldBold')?.classList.toggle('active', els.every((e) => !!e.bold));
          $('pFieldItalic')?.classList.toggle('active', els.every((e) => !!e.italic));
          setCol('pFieldColor', commonVal(els, (e) => e.fieldColor || '#0f172a'));

          $('wrapMultiline')?.classList.toggle('hidden', !hasNonDropdownTxtF);
          $('wrapTextAdvanced')?.classList.toggle('hidden', !hasNonDropdownTxtF);
          if (hasNonDropdownTxtF) {
            const textFieldsOnly = els.filter((e) => isFieldEl(e) && e.type !== 'dropdown');
            setChk('pMultiline', commonVal(textFieldsOnly, (e) => !!e.multiline));
            setInp('pMaxLen', commonVal(textFieldsOnly, (e) => (e.maxLength > 0 ? e.maxLength : '')), false, force);
            setChk('pComb', commonVal(textFieldsOnly, (e) => !!e.comb));
          }

          const warnMulti = els.some((e) => e.type !== 'dropdown' && (e.fieldSizeMode || 'auto') === 'auto' && e.multiline);
          $('multilineHint')?.classList.toggle('hidden', !warnMulti);

          const showAutoMaxHint = els.some((e) => (e.fieldSizeMode || 'auto') === 'autoMax');
          $('autoMaxHint')?.classList.toggle('hidden', !showAutoMaxHint);
        }

        if (els.every((e) => e.type === 'checkbox')) setChk('pChecked', commonVal(els, (e) => !!e.checked));
        if (els.every((e) => e.type === 'dropdown')) setInp('pOptions', commonVal(els, (e) => (e.options || []).join('\n')), false, force);

        setInp('pTabOrder', commonVal(els, (e) => (e.tabOrder > 0 ? e.tabOrder : '')), false, force);
        setChk('pReadOnly', commonVal(els, (e) => !!e.readOnly));
      }

      const allButton = els.every((e) => e.type === 'button');
      $('secButton')?.classList.toggle('hidden', !allButton);
      if (allButton) {
        setInp('pBtnLabel', commonVal(els, (e) => e.buttonLabel || ''), false, force);
        const actCv = commonVal(els, (e) => e.buttonAction || 'reset');
        setSel('pBtnAction', actCv, force);
        $('wrapBtnUrl')?.classList.toggle('hidden', actCv.varied || actCv.val !== 'url');
        $('wrapBtnPage')?.classList.toggle('hidden', actCv.varied || actCv.val !== 'page');
        setInp('pBtnUrl', commonVal(els, (e) => e.linkUrl || ''), false, force);
        setInp('pBtnPage', commonVal(els, (e) => e.linkPage || 1), false, force);
        setSel('pBtnFont', commonVal(els, (e) => e.fieldFont || 'Jost'), force);
        setInp('pBtnFontSize', commonVal(els, (e) => e.fieldFontSize || 12), false, force);
        $('pBtnBold')?.classList.toggle('active', els.every((e) => !!e.bold));
        $('pBtnItalic')?.classList.toggle('active', els.every((e) => !!e.italic));
        setCol('pBtnColor', commonVal(els, (e) => e.fieldColor || '#ffffff'));
      }

      const canLink = els.every((e) => ['text', 'image', 'table'].includes(e.type) || (e.type === 'shape' && !e.editableField));
      $('secLink')?.classList.toggle('hidden', !canLink);
      if (canLink) {
        const ltCv = commonVal(els, (e) => e.linkType || 'none');
        setSel('pLinkType', ltCv, force);
        $('wrapLinkUrl')?.classList.toggle('hidden', ltCv.varied || ltCv.val !== 'url');
        $('wrapLinkPage')?.classList.toggle('hidden', ltCv.varied || ltCv.val !== 'page');
        setInp('pLinkUrl', commonVal(els, (e) => e.linkUrl || ''), false, force);
        setInp('pLinkPage', commonVal(els, (e) => e.linkPage || 1), false, force);
      }

      const allTextCap = els.every((e) => e.type === 'text' || (e.type === 'shape' && !e.editableField && e.shape !== 'line'));
      $('secText').classList.toggle('hidden', !allTextCap);
      if (allTextCap) {
        setInp('pText', commonVal(els, (e) => e.text || ''), false, force);
        const hasRich = els.some((e) => Array.isArray(e.runs) && e.runs.length > 0);
        $('richTextBar')?.classList.toggle('has-rich', hasRich);
        $('btnClearRichText')?.classList.toggle('hidden', !hasRich);
        const hasCover = els.some((e) => !!e.isPdfCover);
        $('wrapPdfCover')?.classList.toggle('hidden', !hasCover);
        if ($('richTextStatus')) {
          $('richTextStatus').textContent = hasRich
            ? 'Formatação mista ativa neste texto. Selecione trechos para ajustar.'
            : 'Selecione qualquer palavra no editor da folha (ou acima) para estilizar ao vivo (Ctrl+B/I/U).';
        }
        setSel('pFont', commonVal(els, (e) => e.fontFamily || 'Jost'), force);
        setInp('pFontSize', commonVal(els, (e) => e.fontSize || 14), false, force);
        ['Bold', 'Italic', 'Under', 'Strike'].forEach((k) =>
          $(`p${k}`)?.classList.toggle('active', els.every((e) => !!e[k === 'Under' ? 'underline' : k.toLowerCase()]))
        );
        setCol('pColor', commonVal(els, (e) => e.color || '#0f172a'));
        setSel('pCase', commonVal(els, (e) => e.textCase || 'none'), force);
        setSel('pListType', commonVal(els, (e) => e.listType || 'none'), force);
        setSel('pVAlign', commonVal(els, (e) => e.vAlign || 'top'), force);
        setInp('pLineHeight', commonVal(els, (e) => e.lineHeight || 1.25), false, force);
        setInp('pParagraphSpacingBefore', commonVal(els, (e) => e.paragraphSpacingBefore || 0), false, force);
        setInp('pLetterSpacing', commonVal(els, (e) => e.letterSpacing || 0), false, force);
        setCol('pHighlight', commonVal(els, (e) => (e.highlight && e.highlight !== 'transparent' ? e.highlight : '#fef08a')));
        setChk('pTextStrokeOn', commonVal(els, (e) => !!e.textStrokeOn));
        setCol('pTextStrokeColor', commonVal(els, (e) => e.textStrokeColor || '#000000'));
        setInp('pTextStrokeWidth', commonVal(els, (e) => e.textStrokeWidth ?? 0.75), false, force);
      }

      const canFill = els.some((e) => e.type !== 'image' && e.type !== 'connector' && !(e.type === 'shape' && e.shape === 'line'));
      const canGradient = els.some((e) => (e.type === 'shape' && e.shape !== 'line' && !e.editableField) || e.type === 'text' || e.type === 'button');
      $('wrapFillColor')?.classList.toggle('hidden', !canFill);
      $('wrapFillMode')?.classList.toggle('hidden', !canGradient);

      setCol('pFill', commonVal(els, (e) => e.fill || '#ffffff'));
      setCol('pStroke', commonVal(els, (e) => e.stroke || '#1e293b'));
      setInp('pStrokeW', commonVal(els, (e) => e.strokeWidth ?? 1), false, force);
      setSel('pBorderStyle', commonVal(els, (e) => e.borderStyle || 'solid'), force);

      const fmCv = commonVal(els, (e) => e.fillMode || 'solid');
      setSel('pFillMode', fmCv, force);
      const isGrad = canGradient && !fmCv.varied && fmCv.val === 'gradient';
      $('wrapGradient')?.classList.toggle('hidden', !isGrad);
      if ($('lblFillColor')) $('lblFillColor').textContent = isGrad ? '1ª Cor' : 'Preenchimento';
      if (isGrad) {
        setCol('pGradColor2', commonVal(els, (e) => e.gradColor2 || '#6366f1'));
        const gtCv = commonVal(els, (e) => e.gradType || 'linear');
        setSel('pGradType', gtCv, force);
        $('wrapGradAngle')?.classList.toggle('hidden', !gtCv.varied && gtCv.val === 'radial');
        setInp('pGradAngle', commonVal(els, (e) => e.gradAngle ?? 135), false, force);
      }

      const canHighlightShadow = els.some((e) => e.type === 'text' || (e.type === 'shape' && !e.editableField && e.shape !== 'line'));
      setChk('pShadowOn', commonVal(els, (e) => !!e.shadowOn));
      setChk('pShadowAboveHighlight', commonVal(els, (e) => !!e.shadowAboveHighlight));
      $('wrapShadowAboveHighlight')?.classList.toggle('hidden', !canHighlightShadow);
      $('wrapShadowOpts')?.classList.toggle('hidden', !els.some((e) => e.shadowOn));
      if (els.some((e) => e.shadowOn)) {
        setCol('pShadowColor', commonVal(els, (e) => e.shadowColor || '#0f172a'));
        setInp('pShadowBlur', commonVal(els, (e) => e.shadowBlur ?? 8), false, force);
        setInp('pShadowX', commonVal(els, (e) => e.shadowX ?? 2), false, force);
        setInp('pShadowY', commonVal(els, (e) => e.shadowY ?? 4), false, force);
      }

      const canThemeFill = els.some((e) => e.type !== 'image');
      const canThemeText = els.some(hasTypography);
      $('secThemeLink')?.classList.toggle('hidden', !canThemeFill && !canThemeText);
      $('wrapThemeFill')?.classList.toggle('hidden', !canThemeFill);
      $('wrapThemeText')?.classList.toggle('hidden', !canThemeText);
      $('wrapThemeFont')?.classList.toggle('hidden', !canThemeText);
      setSel('pThemeFill', commonVal(els, (e) => e.themeFill || 'none'), force);
      setSel('pThemeText', commonVal(els, (e) => e.themeText || 'none'), force);
      setSel('pThemeFont', commonVal(els, (e) => e.themeFont || 'none'), force);
    }

    const p = pg();
    if ($('pgPreset')) $('pgPreset').value = p.preset || 'A4';
    $('pgCustomWrap')?.classList.toggle('hidden', p.preset !== 'CUSTOM');
    setInp('pgWmm', { varied: false, val: p.w * CONST.PT_TO_MM }, true, force);
    setInp('pgHmm', { varied: false, val: p.h * CONST.PT_TO_MM }, true, force);
    $('pgPortrait')?.classList.toggle('active', p.orientation === 'portrait');
    $('pgLandscape')?.classList.toggle('active', p.orientation === 'landscape');
    if ($('pgBg')) $('pgBg').value = normalizeHex(p.bg, '#ffffff');
    if ($('pgBgOp')) $('pgBgOp').value = Math.round((p.bgOp ?? 1) * 100);
    if ($('pgShowGuides')) $('pgShowGuides').checked = S.prefs.showManualGuides !== false;

    const hasPdfBase = Boolean(p.bgPdfId);
    $('pgPdfBaseCard')?.classList.toggle('hidden', !hasPdfBase);
    if (hasPdfBase && $('pgPdfBaseInfo')) {
      $('pgPdfBaseInfo').textContent = `Página ${(p.bgPdfPageIdx || 0) + 1} do PDF importado (exportada como vetor nítido).`;
    }

    setInp('pgBookmark', { varied: false, val: p.bookmarkTitle || '' }, false, force);
    const meta = S.doc.meta || {};
    setInp('docAuthor', { varied: false, val: meta.author || '' }, false, force);
    setInp('docSubject', { varied: false, val: meta.subject || '' }, false, force);
    setInp('docKeywords', { varied: false, val: meta.keywords || '' }, false, force);
    if ($('docPageLayout')) $('docPageLayout').value = meta.pageLayout || 'SinglePage';
    if ($('docPageMode')) $('docPageMode').value = meta.pageMode || 'UseNone';

    const th = S.doc.theme || {};
    if ($('themePrimary')) $('themePrimary').value = normalizeHex(th.primary, '#2563eb');
    if ($('themeAccent')) $('themeAccent').value = normalizeHex(th.accent, '#10b981');
    if ($('themeTitleFont') && th.titleFont) $('themeTitleFont').value = th.titleFont;
    if ($('themeBodyFont') && th.bodyFont) $('themeBodyFont').value = th.bodyFont;
    syncActiveModeBanner();
  }

  /**
   * Exibe um banner persistente no topo do palco para modos especiais
   * (Recorte de Imagem, Pincel de Formatação, Ordem Tab e Lens OCR).
   */
  function syncActiveModeBanner() {
    const banner = $('activeModeBanner');
    if (!banner) return;

    const titleEl = $('activeModeTitle');
    const descEl = $('activeModeDesc');
    const secBtn = $('btnActiveModeSecondary');

    let mode = null;
    if (S.cropId) {
      mode = {
        cls: 'is-crop',
        title: 'Modo Recorte',
        desc: 'Arraste as alças laranja para recortar a imagem',
        secLabel: 'Resetar',
      };
    } else if (S.formatPainter) {
      mode = {
        cls: 'is-paint',
        title: S.formatPainter.locked ? 'Pincel Contínuo' : 'Pincel de Formatação',
        desc: S.formatPainter.locked
          ? 'Clique em quantos objetos quiser para aplicar o estilo'
          : 'Clique no objeto de destino para aplicar o estilo copiado',
        secLabel: '',
      };
    } else if (S.showTabOrder) {
      mode = {
        cls: 'is-tab',
        title: 'Ordem da Tecla Tab',
        desc: `Clique nos campos em sequência (próximo: #${S.tabOrderNext || 1})`,
        secLabel: 'Auto Tab',
      };
    } else if (S.tool === 'ocrarea') {
      mode = {
        cls: 'is-ocr',
        title: 'Lens OCR',
        desc: 'Arraste um retângulo sobre o texto que deseja ler na folha',
        secLabel: '',
      };
    } else if (S.tool === 'pan') {
      mode = {
        cls: 'is-pan',
        title: 'Modo Mover Folha',
        desc: 'Arraste para navegar pela folha sem mover objetos',
        secLabel: '',
      };
    }

    banner.classList.remove('is-crop', 'is-paint', 'is-tab', 'is-ocr', 'is-pan');
    if (!mode) {
      banner.classList.add('hidden');
      return;
    }

    banner.classList.add(mode.cls);
    banner.classList.remove('hidden');
    if (titleEl) titleEl.textContent = mode.title;
    if (descEl) descEl.textContent = mode.desc;
    if (secBtn) {
      secBtn.classList.toggle('hidden', !mode.secLabel);
      if (mode.secLabel) secBtn.textContent = mode.secLabel;
    }
  }

  function syncEmptyCanvasGuide() {
    const guide = $('emptyCanvasGuide');
    if (!guide) return;
    const p = pg();
    const isBlankDoc = Boolean(
      S.doc.pages.length === 1 &&
      p &&
      p.elements.length === 0 &&
      !p.bgAssetId &&
      !p.bgPdfId &&
      !S.emptyGuideDismissed &&
      !S.pageGridView &&
      S.tool === 'select'
    );
    guide.classList.toggle('hidden', !isBlankDoc);
  }

  function syncToolbarScrollButtons() {
    const tb = $('toolbar');
    const btnL = $('tbScrollLeft');
    const btnR = $('tbScrollRight');
    if (!tb || !btnL || !btnR) return;
    const maxScroll = tb.scrollWidth - tb.clientWidth;
    if (maxScroll <= 6) {
      btnL.classList.add('hidden');
      btnR.classList.add('hidden');
      return;
    }
    btnL.classList.toggle('hidden', tb.scrollLeft <= 4);
    btnR.classList.toggle('hidden', tb.scrollLeft >= maxScroll - 4);
  }

  function hideFloatingTextBar() {
    $('floatingTextBar')?.classList.add('hidden');
  }

  function updateFloatingTextBar(el, start, end) {
    const bar = $('floatingTextBar');
    const ed = $('inlineEditor');
    if (!bar || !ed || !el || S.editId !== el.id || end <= start || !App.richText) {
      hideFloatingTextBar();
      return;
    }

    const sel = window.getSelection?.();
    if (!sel || !sel.rangeCount || sel.isCollapsed) {
      hideFloatingTextBar();
      return;
    }

    const range = sel.getRangeAt(0);
    if (!ed.contains(range.startContainer) || !ed.contains(range.endContainer)) {
      hideFloatingTextBar();
      return;
    }

    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      hideFloatingTextBar();
      return;
    }

    const st = App.richText.getRangeStyle(el, start, end);
    $('ftBold')?.classList.toggle('active', st.bold);
    $('ftItalic')?.classList.toggle('active', st.italic);
    $('ftUnder')?.classList.toggle('active', st.underline);
    $('ftStrike')?.classList.toggle('active', st.strike);
    if ($('ftColor')) $('ftColor').value = st.color;
    if ($('ftHighlight')) $('ftHighlight').value = st.highlight !== 'transparent' ? st.highlight : '#fef08a';
    App.textTools?.syncFloatingFormatState?.();

    bar.classList.remove('hidden');
    const barW = bar.offsetWidth || 248;
    const barH = bar.offsetHeight || 36;
    const left = clamp(rect.left + rect.width / 2 - barW / 2, 10, window.innerWidth - barW - 10);
    const top = rect.top - barH - 10 >= 56 ? rect.top - barH - 10 : Math.min(window.innerHeight - barH - 10, rect.bottom + 10);
    bar.style.left = `${Math.round(left)}px`;
    bar.style.top = `${Math.round(top)}px`;
  }

  function syncToolbarPrefs() {
    $('tbGrid')?.classList.toggle('active', S.prefs.showGrid);
    $('tbSnap')?.classList.toggle('active', S.prefs.snapGrid);
    $('tbTabOrder')?.classList.toggle('active', !!S.showTabOrder);
    const pdfEditOn = Boolean(S.pdfTextEdit?.active && S.pdfTextEdit.pageIdx === S.pageIdx);
    $('tbPdfEditBanner')?.classList.toggle('hidden', !pdfEditOn);
    if (pdfEditOn && $('pdfEditCount')) {
      const n = S.pdfTextEdit.blocks.length;
      const prefix = S.pdfTextEdit.source === 'ocr' ? 'OCR' : 'PDF';
      $('pdfEditCount').textContent = `${prefix}: ${n} ${n === 1 ? 'bloco' : 'blocos'}`;
      $('pdfEditCount').style.color = S.pdfTextEdit.source === 'ocr' ? 'var(--ok)' : 'var(--ac)';
      $('pdfEditCount').style.borderColor = S.pdfTextEdit.source === 'ocr' ? 'var(--ok)' : 'var(--ac)';
    }
    $('viewport')?.classList.toggle('ocr-mode', S.tool === 'ocrarea');
    $('btnAutoTabOrder')?.classList.toggle('hidden', !S.showTabOrder);

    const fpBtn = $('btnFormatPainter');
    if (fpBtn) {
      fpBtn.classList.toggle('active', Boolean(S.formatPainter && !S.formatPainter.locked));
      fpBtn.classList.toggle('paint-locked', Boolean(S.formatPainter && S.formatPainter.locked));
    }
    $('viewport')?.classList.toggle('paint-mode', Boolean(S.formatPainter));

    if ($('tbGridStep') && Array.from($('tbGridStep').options).some((o) => o.value === String(S.prefs.gridStepMm))) {
      $('tbGridStep').value = String(S.prefs.gridStepMm);
    }
    document.documentElement.dataset.theme = S.prefs.darkMode ? 'dark' : 'light';
    emitUiState({ darkMode: !!S.prefs.darkMode });
    if ($('docTitle') && document.activeElement !== $('docTitle')) $('docTitle').value = S.doc.title;
    syncActiveModeBanner();
  }

  function renderAll() {
    syncToolbarPrefs();
    renderStage();
    renderPagesSidebar();
    renderLayers();
    syncInspector(true);
    syncSpeakerNotes();
    storage.syncUndoBtns();
  }

  function mutateSel(fn, record = true, options = {}) {
    const { allowLocked = false, skipHistory = false, fast = false } = options;
    const allSelected = selEls();
    if (!allSelected.length) return;

    const targets = allowLocked ? allSelected : allSelected.filter((el) => !el.locked);
    if (!targets.length) {
      if (record) toast('Elemento bloqueado. Desbloqueie para editar.', true);
      return;
    }

    if (!skipHistory) {
      if (record) storage.snapshot();
      else storage.snapshotDebounced();
    }

    targets.forEach((el) => fn(el, targets));

    const editedChanged = Boolean(S.editId && targets.some((el) => el.id === S.editId));

    if (fast) {
      targets.forEach((el) => updateElDom(el, true));
      if (editedChanged) syncInlineEditor(true);
      renderSelection();
      syncInspector();
      scheduleThumbRender();
    } else {
      renderStage();
      if (editedChanged) syncInlineEditor(true);
      syncInspector();
      if (record) {
        if (targets.some((el) => el.repeatAllPages)) renderPagesSidebar();
        else updateActivePageThumb();
        renderLayers();
      } else {
        scheduleThumbRender();
      }
    }
  }

  App._mod['render/inspector-sync'] = {
    commitActiveControl,
    syncContextualToolbar,
    syncInspector,
    syncActiveModeBanner,
    syncEmptyCanvasGuide,
    syncToolbarScrollButtons,
    hideFloatingTextBar,
    updateFloatingTextBar,
    syncToolbarPrefs,
    renderAll,
    mutateSel,
  };
})();
