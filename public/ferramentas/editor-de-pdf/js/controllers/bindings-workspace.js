(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { ctrlState, listen, on, onNum, onSel, syncSiteThemeStorage } = App._mod['controllers/ctrl-state'];
  const { autoOrderTabFields, copySel, delSel, distributeSel, dupSel, fitZoom, groupSel, matchSizeSel, openGridRepeatModal, openInspectorTab, pasteSel, reorderSel, rotatePageByIndex90, setTool, setZoom, stepZoom, toggleBoolProp, toggleSidebar, ungroupSel } = App._mod['controllers/selection-actions'];
  const { addFilesToMergeQueue, importPdfFile, insertImageFiles, loadProjectJsonText, openExportImagesModal, openMergePdfModal, openPdfPreview, replaceSelectedImage, resetSelectedImagesRatio, saveProjectJson } = App._mod['controllers/file-actions'];
  const { activateFormatPainter, applyRichColorOrWhole, applyRichFontSizeOrWhole, applyTemplateById, applyThemePresetById, captureTextSelectionFrom, clearInlineSelectionFormat, copyInlineRichSelection, copyInlineTextFormat, isRichTextCapable, loadCsvFile, openFindReplaceModal, openInlineContextMenu, openMailMergeModal, openPdfOcrModal, openTemplatesModal, pasteInlineContent, pasteInlineTextFormat, togglePageGridView, toggleRichOrBoolProp, toggleSpeakerNotes } = App._mod['controllers/text-and-tools'];
  const { CONST, S, P, pg, selEls, utils, model, storage, fonts, geom, render, pdfExporter } = App;
  const { $, clamp, uid, r1, isFieldEl, toast } = utils;

  function bindTopbarAndStatusEvents() {
    on('docTitle', 'input', (e) => { S.doc.title = e.target.value; storage.scheduleSave(); });

    on('btnNew', 'click', async () => {
      if (App.docsManager?.createNewDocInLibrary) {
        await App.docsManager.createNewDocInLibrary();
        return;
      }
      render.commitActiveControl();
      render.closeInline();
      storage.snapshot();
      S.doc = model.blankDoc();
      S.pageIdx = 0;
      S.sel = [];
      S.cropId = null;
      S.tableSel = null;
      render.renderAll();
      fitZoom();
      toast('Novo documento criado!');
    });

    on('btnOpen', 'click', () => { render.commitActiveControl(); render.closeInline(); $('inJson')?.click(); });
    on('inJson', 'change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => loadProjectJsonText(r.result);
      r.readAsText(f);
      e.target.value = '';
    });

    on('btnSave', 'click', saveProjectJson);
    on('btnImportPdf', 'click', () => { render.commitActiveControl(); render.closeInline(); $('inPdf')?.click(); });
    on('btnMailMerge', 'click', openMailMergeModal);
    on('btnPdfOcr', 'click', () => openPdfOcrModal());
    on('statusMergePill', 'click', openMailMergeModal);
    on('inCsv', 'change', (e) => { const f = e.target.files?.[0]; if (f) loadCsvFile(f); e.target.value = ''; });
    on('inPdf', 'change', async (e) => {
      const list = Array.from(e.target.files || []);
      e.target.value = '';
      for (const f of list) await importPdfFile(f);
    });
    on('btnMergePdfs', 'click', openMergePdfModal);
    on('inMergePdfs', 'change', (e) => {
      if (e.target.files?.length) addFilesToMergeQueue(e.target.files);
      e.target.value = '';
    });
    on('inReplaceImg', 'change', (e) => { const f = e.target.files?.[0]; if (f) replaceSelectedImage(f); e.target.value = ''; });

    on('btnUndo', 'click', () => { render.commitActiveControl(); render.closeInline(); storage.undo(); });
    on('btnRedo', 'click', () => { render.commitActiveControl(); render.closeInline(); storage.redo(); });
    on('btnFindReplace', 'click', openFindReplaceModal);

    on('btnTheme', 'click', () => {
      S.prefs.darkMode = !S.prefs.darkMode;
      syncSiteThemeStorage();
      render.syncToolbarPrefs();
      render.renderRulers();
      storage.scheduleSave();
    });

    on('btnPresent', 'click', () => App.presentation?.start?.());
    on('btnPreviewPdf', 'click', () => openPdfPreview(true));
    on('btnExport', 'click', () => { render.commitActiveControl(); render.closeInline(); pdfExporter.exportPDF(); });

    on('btnAddPage', 'click', () => {
      render.commitActiveControl();
      render.closeInline();
      storage.snapshot();
      S.doc.pages.push(model.blankPage());
      S.pageIdx = S.doc.pages.length - 1;
      S.sel = [];
      S.cropId = null;
      S.tableSel = null;
      render.renderAll();
    });

    on('btnZoomOut', 'click', () => stepZoom(-1));
    on('btnZoomIn', 'click', () => stepZoom(1));
    on('selZoom', 'change', (e) => setZoom(Number(e.target.value)));
    on('btnZoomFit', 'click', fitZoom);
    on('btnToolbarAddPage', 'click', () => $('btnAddPage')?.click());
    on('btnTogglePages', 'click', () => toggleSidebar('pagesSidebar', 'btnTogglePages'));
    on('btnToggleInspector', 'click', () => toggleSidebar('inspectorSidebar', 'btnToggleInspector'));
    on('btnFormatDrawer', 'click', () => toggleSidebar('inspectorSidebar', 'btnToggleInspector'));
    on('btnCloseInspector', 'click', () => toggleSidebar('inspectorSidebar', 'btnToggleInspector', false));

    // Galeria de Modelos, Modo Grade de Páginas e Notas do Apresentador
    on('btnOpenTemplates', 'click', openTemplatesModal);
    on('btnOpenTemplatesQuick', 'click', openTemplatesModal);
    const closeTplModal = () => $('templatesModal')?.classList.add('hidden');
    on('closeTemplatesModal', 'click', closeTplModal);
    on('btnCloseTemplatesFt', 'click', closeTplModal);
    listen($('templatesModal'), 'click', (e) => {
      if (e.target === $('templatesModal')) closeTplModal();
    });
    listen($('templatesGrid'), 'click', (e) => {
      const card = e.target.closest('[data-tpl-id]');
      if (card) applyTemplateById(card.dataset.tplId);
    });
    ['themePresetsList', 'modalThemePresets'].forEach((id) =>
      listen($(id), 'click', (e) => {
        const btn = e.target.closest('[data-theme-preset]');
        if (btn) applyThemePresetById(btn.dataset.themePreset);
      })
    );

    on('btnPageGridView', 'click', () => togglePageGridView());
    on('btnClosePageGrid', 'click', () => togglePageGridView(false));
    on('btnGridAddPage', 'click', () => $('btnAddPage')?.click());
    on('selGridCols', 'change', (e) => {
      S.pageGridCols = clamp(Number(e.target.value) || 4, 3, 5);
      render.renderPageGrid?.();
    });

    on('btnToggleNotes', 'click', () => toggleSpeakerNotes());
    on('btnCloseNotes', 'click', () => toggleSpeakerNotes(false));
    on('speakerNotesInput', 'input', (e) => {
      storage.snapshotDebounced();
      pg().notes = e.target.value;
    });

    const toggleTopMenu = (btnId, popId) => {
      const btn = $(btnId);
      const pop = $(popId);
      if (!btn || !pop) return;
      const wasOpen = !pop.classList.contains('hidden');
      render.hidePopovers();
      if (!wasOpen) {
        const r = btn.getBoundingClientRect();
        pop.style.left = `${clamp(r.left, 8, window.innerWidth - 248)}px`;
        pop.style.top = `${r.bottom + 6}px`;
        pop.classList.remove('hidden');
        btn.setAttribute('aria-expanded', 'true');
      }
    };

    const TOP_MENUS = [
      ['menuFileBtn', 'fileMenuPop'],
      ['menuEditBtn', 'editMenuPop'],
      ['menuInsertBtn', 'insertMenuPop'],
      ['menuArrangeBtn', 'arrangeMenuPop'],
      ['menuToolsBtn', 'toolsMenuPop'],
    ];

    TOP_MENUS.forEach(([btnId, popId]) => {
      on(btnId, 'click', () => toggleTopMenu(btnId, popId));
      on(btnId, 'pointerenter', (e) => {
        if (e.pointerType !== 'mouse') return;
        const anyOpen = TOP_MENUS.some(([, pId]) => !$(pId)?.classList.contains('hidden'));
        if (anyOpen && $(popId)?.classList.contains('hidden')) {
          toggleTopMenu(btnId, popId);
        }
      });
    });

    const runMenuAction = (act) => {
      ({
        'open-docs': () => App.docsManager?.openDocsModal?.(),
        'link-pc': () => App.docsManager?.linkSaveLocalFile?.(),
        'export-images': openExportImagesModal,
        'page-settings': () => openInspectorTab('page'),
        preview: () => openPdfPreview(true),
        export: () => { render.commitActiveControl(); render.closeInline(); pdfExporter.exportPDF(); },
        undo: () => { render.commitActiveControl(); render.closeInline(); storage.undo(); },
        redo: () => { render.commitActiveControl(); render.closeInline(); storage.redo(); },
        copy: copySel,
        paste: pasteSel,
        dup: dupSel,
        del: delSel,
        find: openFindReplaceModal,
        'tool-text': () => setTool('text'),
        'insert-img': () => $('inImg')?.click(),
        'tool-shape': () => { S.drawShape = S.drawShape || 'rect'; setTool('shape'); },
        'tool-connector': () => setTool('connector'),
        'tool-table': () => setTool('table'),
        'tool-textfield': () => setTool('textfield'),
        'tool-checkbox': () => setTool('checkbox'),
        'tool-dropdown': () => setTool('dropdown'),
        'add-page': () => $('btnAddPage')?.click(),
        'tab-order': () => $('tbTabOrder')?.click(),
        'merge-pdfs': openMergePdfModal,
        front: () => reorderSel('front'),
        up: () => reorderSel('up'),
        down: () => reorderSel('down'),
        back: () => reorderSel('back'),
        group: groupSel,
        ungroup: ungroupSel,
        'flip-h': () => $('pFlipH')?.click(),
        'flip-v': () => $('pFlipV')?.click(),
        'toggle-lock': () => toggleBoolProp('locked', { allowLocked: true }),
        'toggle-vis': () => toggleBoolProp('visible', { allowLocked: true }),
        'open-layers': () => openInspectorTab('layers'),
      }[act]?.());
    };

    ['fileMenuPop', 'editMenuPop', 'insertMenuPop', 'arrangeMenuPop', 'toolsMenuPop'].forEach((id) =>
      listen($(id), 'click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        const act = btn.dataset.menuAct;
        render.hidePopovers();
        if (act) runMenuAction(act);
      })
    );

    const closeLayersModal = () => $('layersModal')?.classList.add('hidden');
    on('closeLayersModal', 'click', closeLayersModal);
    on('btnCloseLayersFt', 'click', closeLayersModal);
    listen($('layersModal'), 'click', (e) => {
      if (e.target === $('layersModal')) closeLayersModal();
    });

    on('btnShortcuts', 'click', () => {
      render.hidePopovers();
      $('shortcutsModal')?.classList.remove('hidden');
    });
    const closeShortcuts = () => $('shortcutsModal')?.classList.add('hidden');
    on('closeShortcuts', 'click', closeShortcuts);
    on('btnCloseShortcutsFt', 'click', closeShortcuts);
    listen($('shortcutsModal'), 'click', (e) => {
      if (e.target === $('shortcutsModal')) closeShortcuts();
    });

    on('quickAddText', 'click', () => {
      setTool('text');
      toast('Clique ou arraste na folha para inserir um texto.');
    });
    on('quickAddField', 'click', () => {
      setTool('textfield');
      toast('Clique ou arraste na folha para criar um Campo de Texto PDF.');
    });
    on('quickImportPdf', 'click', () => $('inPdf')?.click());
    on('quickLensOcr', 'click', () => {
      setTool('ocrarea');
      toast('Lens OCR ativo: arraste um retângulo sobre o texto na folha.');
    });

    // Cartão inicial guiado (Empty State na folha em branco)
    on('emptyBtnText', 'click', () => {
      S.emptyGuideDismissed = true;
      setTool('text');
      toast('Clique ou arraste na folha para inserir um texto.');
    });
    on('emptyBtnPdf', 'click', () => $('inPdf')?.click());
    on('emptyBtnTemplates', 'click', openTemplatesModal);
    on('emptyBtnImg', 'click', () => $('inImg')?.click());
    on('emptyBtnDismiss', 'click', () => {
      S.emptyGuideDismissed = true;
      render.syncEmptyCanvasGuide?.();
    });

    // Banner persistente de modo ativo (Crop, Pincel, Ordem Tab e Lens OCR)
    on('btnExitActiveMode', 'click', () => {
      if (S.cropId) {
        S.cropId = null;
        render.renderStage();
        render.syncInspector(true);
        return;
      }
      if (S.formatPainter) {
        S.formatPainter = null;
        render.syncToolbarPrefs();
        return;
      }
      if (S.showTabOrder) {
        S.showTabOrder = false;
        render.syncToolbarPrefs();
        render.renderSelection();
        return;
      }
      if (S.tool === 'ocrarea' || S.tool === 'pan') {
        setTool('select');
      }
    });

    on('btnActiveModeSecondary', 'click', () => {
      if (S.cropId) {
        $('pImgCropReset')?.click();
      } else if (S.showTabOrder) {
        autoOrderTabFields();
      }
    });
  }

  function bindToolRailAndToolbarEvents(signal) {
    const evOpts = signal ? { signal } : undefined;

    ['toolbar', 'inspectorSidebar', 'alignPop'].forEach((id) =>
      listen($(id), 'mousedown', (e) => {
        if ((S.editId || S.editCell || document.activeElement?.id === 'pText') && e.target.closest('button, input[type="color"].col-btn, .gs-color-btn')) {
          e.preventDefault();
        }
      })
    );

    ['Select', 'Pan', 'Text', 'TextField', 'Checkbox', 'Radio', 'Dropdown', 'Button', 'Table', 'Connector', 'OcrArea'].forEach((n) =>
      on(`tool${n}`, 'click', () => {
        setTool(n.toLowerCase());
        render.hidePopovers();
      })
    );

    on('btnFieldsPop', 'click', (e) => {
      const pop = $('fieldsPop');
      if (!pop) return;
      const wasOpen = !pop.classList.contains('hidden');
      render.hidePopovers();
      if (!wasOpen) {
        const r = e.currentTarget.getBoundingClientRect();
        pop.style.left = `${clamp(r.left, 8, window.innerWidth - 280)}px`;
        pop.style.top = `${clamp(r.bottom + 8, 52, window.innerHeight - 290)}px`;
        pop.classList.remove('hidden');
      }
    });
    on('btnAddImg', 'click', () => $('inImg')?.click());
    on('btnEditTxt', 'click', () => { if (S.sel.length === 1) render.openInline(S.sel[0]); });

    on('btnFormatPainter', 'click', () => {
      if (S.formatPainter) {
        S.formatPainter = null;
        render.syncToolbarPrefs();
        toast('Pincel desativado.');
      } else {
        activateFormatPainter(false);
      }
    });
    on('btnFormatPainter', 'dblclick', () => activateFormatPainter(true));

    on('inImg', 'change', (e) => { if (e.target.files?.length) insertImageFiles(e.target.files); e.target.value = ''; });

    if ($('shapesGrid')) {
      $('shapesGrid').innerHTML = CONST.SHAPES.map(
        ([id, label]) =>
          `<button type="button" class="shape-btn" data-sh="${id}"><svg width="24" height="24" viewBox="-2 -2 28 28"><path d="${geom.buildShapePath({ shape: id, borderRadius: 4, sides: 7 }, 24, 24)}" fill="${id === 'line' ? 'none' : 'currentColor'}" fill-opacity=".2" stroke="currentColor" stroke-width="1.8"/></svg><span>${label}</span></button>`
      ).join('');
      listen($('shapesGrid'), 'click', (e) => {
        const b = e.target.closest('[data-sh]');
        if (!b) return;
        S.drawShape = b.dataset.sh;
        setTool('shape');
        render.hidePopovers();
      });
    }

    on('chkInsertEditable', 'change', (e) => { S.insertEditable = e.target.checked; });

    on('btnShapesPop', 'click', (e) => {
      const pop = $('shapesPop');
      const wasOpen = !pop.classList.contains('hidden');
      render.hidePopovers();
      if (!wasOpen) {
        const r = e.currentTarget.getBoundingClientRect();
        pop.style.left = `${clamp(r.left, 8, window.innerWidth - 290)}px`;
        pop.style.top = `${clamp(r.bottom + 8, 52, window.innerHeight - 340)}px`;
        pop.classList.remove('hidden');
      }
    });

    on('tbTabOrder', 'click', () => {
      S.showTabOrder = !S.showTabOrder;
      S.tabOrderNext = 1;
      render.syncToolbarPrefs();
      render.renderSelection();
      if (S.showTabOrder) toast('Ordem Tab ativa: clique nos números sobre os campos ou use "Auto Tab".');
    });
    on('btnAutoTabOrder', 'click', autoOrderTabFields);
    on('btnLensCopy', 'click', () => App.pdfOcr?.copyOverlayText?.());
    on('btnLensSingleBox', 'click', () => App.pdfOcr?.insertOverlayAsSingleBox?.());
    on('btnPdfConvertAll', 'click', () => App.pdfOcr?.convertNativePageInteractiveOrDirect?.(false));
    on('btnLensNewArea', 'click', () => {
      App.pdfOcr?.stopInteractivePdfTextEdit?.(true);
      setTool('ocrarea');
      toast('Lens OCR: arraste um retângulo sobre a nova área que deseja ler.');
    });
    on('btnPdfEditDone', 'click', () => App.pdfOcr?.stopInteractivePdfTextEdit?.(false));

    on('tbGrid', 'click', () => { S.prefs.showGrid = !S.prefs.showGrid; render.syncToolbarPrefs(); render.renderStage(); storage.scheduleSave(); });
    on('tbSnap', 'click', () => { S.prefs.snapGrid = !S.prefs.snapGrid; render.syncToolbarPrefs(); storage.scheduleSave(); });
    on('tbGridStep', 'change', (e) => {
      S.prefs.gridStepMm = Number(e.target.value);
      if ($('snapCustomStep')) $('snapCustomStep').value = S.prefs.gridStepMm;
      render.renderStage();
      storage.scheduleSave();
    });

    on('btnSnapPop', 'click', (e) => {
      const pop = $('snapPop');
      const wasOpen = !pop.classList.contains('hidden');
      render.hidePopovers();
      if (!wasOpen) {
        const r = e.currentTarget.getBoundingClientRect();
        const popW = 228;
        pop.style.left = `${clamp(r.right - popW, 8, window.innerWidth - popW - 8)}px`;
        pop.style.top = `${r.bottom + 4}px`;
        $('snapRadRange').value = Math.min(3, S.prefs.snapRadiusMm);
        $('snapRadVal').textContent = S.prefs.snapRadiusMm >= 50 ? 'Rígido' : `${S.prefs.snapRadiusMm} mm`;
        $('snapCustomStep').value = S.prefs.gridStepMm;
        pop.classList.remove('hidden');
      }
    });

    listen($('snapPop'), 'click', (e) => {
      if (!e.target.dataset.snapPreset) return;
      S.prefs.snapRadiusMm = Number(e.target.dataset.snapPreset);
      $('snapRadVal').textContent = S.prefs.snapRadiusMm >= 50 ? 'Rígido' : `${S.prefs.snapRadiusMm} mm`;
      if (S.prefs.snapRadiusMm < 50) $('snapRadRange').value = S.prefs.snapRadiusMm;
      storage.scheduleSave();
    });

    on('snapRadRange', 'input', (e) => {
      S.prefs.snapRadiusMm = Number(e.target.value);
      $('snapRadVal').textContent = `${S.prefs.snapRadiusMm} mm`;
      storage.scheduleSave();
    });

    onNum('snapCustomStep', (v) => {
      if (v >= 0.25) { S.prefs.gridStepMm = v; render.renderStage(); storage.scheduleSave(); }
    });

    const insertPlainIntoInline = (insertStr) => {
      const ed = $('inlineEditor');
      if (!ed) return;
      const curText = render.getInlinePlainText(ed);
      const off = render.getInlineSelectionOffsets(ed) || { start: curText.length, end: curText.length };
      const nextText = curText.slice(0, off.start) + insertStr + curText.slice(off.end);
      const nextCaret = off.start + insertStr.length;

      storage.snapshotDebounced();

      if (S.editCell) {
        const el = pg().elements.find((x) => x.id === S.editCell.elId);
        const cell = el?.cells?.[S.editCell.r]?.[S.editCell.c];
        if (!el || !cell) return;
        cell.text = nextText;
        render.syncInlineEditor(true, { start: nextCaret, end: nextCaret });
        render.scheduleThumbRender();
        return;
      }

      const el = pg().elements.find((x) => x.id === S.editId);
      if (!el) return;
      if (isFieldEl(el)) {
        const cleanVal = !el.multiline ? nextText.replace(/[\r\n]+/g, ' ') : nextText;
        el.placeholder = cleanVal;
        render.syncInlineEditor(true, { start: Math.min(nextCaret, cleanVal.length), end: Math.min(nextCaret, cleanVal.length) });
      } else {
        if (App.richText && Array.isArray(el.runs)) App.richText.syncPlainTextToRuns(el, nextText);
        else el.text = nextText;
        render.syncInlineEditor(true, { start: nextCaret, end: nextCaret });
      }
      render.syncInspector();
    };

    on('inlineEditor', 'input', (e) => {
      const ed = $('inlineEditor');
      if (!ed) return;
      const val = render.getInlinePlainText(ed);
      const caret = render.getInlineSelectionOffsets(ed);

      if (S.editCell) {
        const el = pg().elements.find((x) => x.id === S.editCell.elId);
        const cell = el?.cells?.[S.editCell.r]?.[S.editCell.c];
        if (!el || !cell) return;
        storage.snapshotDebounced();
        cell.text = val;
        if (ed.querySelector('div, p')) {
          render.syncInlineEditor(true, caret || { start: val.length, end: val.length });
        }
        render.scheduleThumbRender();
        return;
      }

      const el = pg().elements.find((x) => x.id === S.editId);
      if (!el) return;
      storage.snapshotDebounced();

      if (isFieldEl(el)) {
        const cleanVal = !el.multiline ? val.replace(/[\r\n]+/g, ' ') : val;
        el.placeholder = cleanVal;
        if (cleanVal !== val || ed.querySelector('div, p')) {
          const pos = Math.min(caret ? caret.end : cleanVal.length, cleanVal.length);
          render.syncInlineEditor(true, { start: pos, end: pos });
        } else {
          render.syncInlineEditor(false);
        }
      } else {
        const hadRuns = Array.isArray(el.runs) && el.runs.length > 0;
        if (App.richText && hadRuns) App.richText.syncPlainTextToRuns(el, val);
        else el.text = val;

        if (!e.isComposing && (hadRuns || ed.querySelector('p, font, b, i, u'))) {
          render.syncInlineEditor(true, caret || { start: val.length, end: val.length });
        } else {
          render.syncInlineEditor(false);
        }
      }
      render.syncInspector();
    });

    on('inlineEditor', 'copy', (e) => {
      if (S.editId || S.editCell) copyInlineRichSelection(false, e);
    });

    on('inlineEditor', 'cut', (e) => {
      if (S.editId || S.editCell) copyInlineRichSelection(true, e);
    });

    on('inlineEditor', 'paste', (e) => {
      const plainOnly = ctrlState.forcePlainPasteUntil > Date.now();
      ctrlState.forcePlainPasteUntil = 0;
      pasteInlineContent({ plainOnly, clipboardEvent: e });
    });

    on('inlineEditor', 'keydown', (e) => {
      if (S.editCell) {
        const el = pg().elements.find((x) => x.id === S.editCell.elId);
        if (e.key === 'Tab' && el && App.table) {
          e.preventDefault();
          e.stopPropagation();
          storage.flushPendingSnap();
          const nxt = App.table.nextCellCoord(el, S.editCell.r, S.editCell.c, e.shiftKey ? -1 : 1);
          render.openTableCellInline(el.id, nxt.r, nxt.c);
          return;
        }
        if (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          e.stopPropagation();
          insertPlainIntoInline('\n');
          return;
        }
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          render.closeInline();
          return;
        }
        e.stopPropagation();
        return;
      }

      const el = pg().elements.find((x) => x.id === S.editId);
      if ((e.ctrlKey || e.metaKey) && isRichTextCapable(el)) {
        const k = e.key.toLowerCase();
        if (e.altKey && k === 'c') { e.preventDefault(); e.stopPropagation(); copyInlineTextFormat(); return; }
        if (e.altKey && k === 'v') { e.preventDefault(); e.stopPropagation(); pasteInlineTextFormat('all'); return; }
        if (e.shiftKey && !e.altKey && k === 'v') {
          ctrlState.forcePlainPasteUntil = Date.now() + 600;
          return;
        }
        if (!e.altKey && k === 'b') { e.preventDefault(); e.stopPropagation(); toggleRichOrBoolProp('bold'); return; }
        if (!e.altKey && k === 'i') { e.preventDefault(); e.stopPropagation(); toggleRichOrBoolProp('italic'); return; }
        if (!e.altKey && k === 'u') { e.preventDefault(); e.stopPropagation(); toggleRichOrBoolProp('underline'); return; }
      }

      const isSingleLineField = el && isFieldEl(el) && !el.multiline;
      if (e.key === 'Escape' || (e.key === 'Enter' && (isSingleLineField || e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape' && !$('inlineCtxMenu')?.classList.contains('hidden')) {
          $('inlineCtxMenu').classList.add('hidden');
          return;
        }
        S.textSelection = null;
        render.closeInline();
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        insertPlainIntoInline('\n');
        return;
      }

      e.stopPropagation();
    });

    ['keyup', 'mouseup'].forEach((evName) =>
      on('inlineEditor', evName, (e) => {
        if (S.editId) captureTextSelectionFrom(e.currentTarget, S.editId);
      })
    );

    document.addEventListener('selectionchange', () => {
      const ed = $('inlineEditor');
      if (S.editId && ed && document.activeElement === ed) {
        captureTextSelectionFrom(ed, S.editId);
      }
    }, evOpts);

    on('tbFont', 'change', (e) => {
      const f = e.target.value;
      fonts.loadGoogleFontCss(f);
      render.mutateSel((el) => { if (isFieldEl(el) || el.type === 'button') el.fieldFont = f; else el.fontFamily = f; });
      if (S.editId) { render.syncInlineEditor(true); $('inlineEditor')?.focus(); }
    });

    onNum('tbSize', (v) => { if (v > 0) applyRichFontSizeOrWhole(v); });
    const stepFontSize = (delta) => {
      const els = selEls();
      if (!els.length) return;
      const cur = Number($('tbSize')?.value) || (isFieldEl(els[0]) || els[0].type === 'button' ? (els[0].fieldFontSize || 12) : (els[0].fontSize || 14));
      const next = clamp(Math.round(cur + delta), 4, 200);
      if ($('tbSize')) $('tbSize').value = String(next);
      applyRichFontSizeOrWhole(next);
    };
    on('tbSizeDec', 'click', () => stepFontSize(-1));
    on('tbSizeInc', 'click', () => stepFontSize(1));
    on('tbBold', 'click', () => toggleRichOrBoolProp('bold'));
    on('tbItalic', 'click', () => toggleRichOrBoolProp('italic'));
    on('tbUnder', 'click', () => toggleRichOrBoolProp('underline'));
    on('tbStrike', 'click', () => toggleRichOrBoolProp('strike'));
    on('tbColor', 'input', (e) => applyRichColorOrWhole(e.target.value, false));
    on('tbHighlight', 'input', (e) => applyRichColorOrWhole(e.target.value, true));
    on('tbHighlightNone', 'click', () => applyRichColorOrWhole('transparent', true));

    on('btnAlignPop', 'click', (e) => {
      const pop = $('alignPop');
      if (!pop) return;
      const wasOpen = !pop.classList.contains('hidden');
      render.hidePopovers();
      if (!wasOpen) {
        const r = e.currentTarget.getBoundingClientRect();
        pop.style.left = `${clamp(r.left, 8, window.innerWidth - 156)}px`;
        pop.style.top = `${r.bottom + 6}px`;
        pop.classList.remove('hidden');
      }
    });

    [['L', 'left'], ['C', 'center'], ['R', 'right']].forEach(([k, v]) =>
      on(`tbAlign${k}`, 'click', () => render.mutateSel((el) => { el.align = v; el.fieldAlign = v; }))
    );
    on('tbAlignJ', 'click', () => render.mutateSel((el) => { el.align = 'justify'; }));
    [['Top', 'top'], ['Mid', 'middle'], ['Bot', 'bottom']].forEach(([k, v]) =>
      on(`tbVAlign${k}`, 'click', () => render.mutateSel((el) => { el.vAlign = v; }))
    );
    on('tbFill', 'input', (e) => render.mutateSel((el) => { el.fill = e.target.value; el.fillTransparent = false; }, false, { fast: true }));
    on('tbFillNone', 'click', () => render.mutateSel((el) => { el.fillTransparent = true; }));
    on('tbBorder', 'input', (e) => render.mutateSel((el) => { el.stroke = e.target.value; el.strokeTransparent = false; if (!el.strokeWidth) el.strokeWidth = 1; }, false, { fast: true }));
    on('tbBorderNone', 'click', () => render.mutateSel((el) => { el.strokeTransparent = true; el.strokeWidth = 0; }));

    // Mini Barra Flutuante de Formatação de Texto (Rich Text ao vivo)
    listen($('floatingTextBar'), 'mousedown', (e) => {
      if (e.target.closest('button, input[type="color"].col-btn')) e.preventDefault();
    });
    on('ftBold', 'click', () => toggleRichOrBoolProp('bold'));
    on('ftItalic', 'click', () => toggleRichOrBoolProp('italic'));
    on('ftUnder', 'click', () => toggleRichOrBoolProp('underline'));
    on('ftStrike', 'click', () => toggleRichOrBoolProp('strike'));
    on('ftColor', 'input', (e) => applyRichColorOrWhole(e.target.value, false));
    on('ftHighlight', 'input', (e) => applyRichColorOrWhole(e.target.value, true));
    on('ftHighlightNone', 'click', () => applyRichColorOrWhole('transparent', true));
    on('ftCopyFmt', 'click', () => copyInlineTextFormat());
    on('ftPasteFmt', 'click', () => pasteInlineTextFormat('all'));
    on('ftSpecialMenuBtn', 'click', (e) => {
      const menu = $('inlineCtxMenu');
      const el = S.editId ? pg().elements.find((x) => x.id === S.editId) : null;
      if (!menu || !el) return;
      const wasOpen = !menu.classList.contains('hidden');
      render.hidePopovers();
      if (!wasOpen) {
        openInlineContextMenu(0, 0, el, e.currentTarget.getBoundingClientRect());
      }
    });
    on('ftClear', 'click', () => {
      S.textSelection = null;
      render.mutateSel((el) => App.richText?.clearRuns?.(el));
      if (S.editId) render.syncInlineEditor(true);
      render.hideFloatingTextBar?.();
      toast('Formatação do texto unificada!');
    });

    listen($('inlineCtxMenu'), 'mousedown', (e) => e.preventDefault());
    listen($('inlineCtxMenu'), 'pointerdown', (e) => e.stopPropagation());
    listen($('inlineCtxMenu'), 'click', (e) => {
      const btn = e.target.closest('[data-ictx]');
      if (!btn || btn.disabled) return;
      const act = btn.dataset.ictx;
      $('inlineCtxMenu')?.classList.add('hidden');
      ({
        cut: () => copyInlineRichSelection(true, null, true),
        copy: () => copyInlineRichSelection(false, null, true),
        copyFmt: () => copyInlineTextFormat(true),
        pasteRich: () => pasteInlineContent({ plainOnly: false, useMenuRange: true }),
        pastePlain: () => pasteInlineContent({ plainOnly: true, useMenuRange: true }),
        pasteFmtAll: () => pasteInlineTextFormat('all', true),
        pasteFmtColor: () => pasteInlineTextFormat('color', true),
        pasteFmtHighlight: () => pasteInlineTextFormat('highlight', true),
        pasteFmtDecor: () => pasteInlineTextFormat('decor', true),
        pasteFmtSize: () => pasteInlineTextFormat('size', true),
        clearRange: () => clearInlineSelectionFormat(true),
      }[act]?.());
      ctrlState.inlineMenuRange = null;
    });

    $('viewport')?.addEventListener('scroll', () => {
      render.hideFloatingTextBar?.();
    }, evOpts);

    // Setas de rolagem horizontal da barra de ferramentas (telas médias/notebooks)
    on('tbScrollLeft', 'click', () => {
      const tb = $('toolbar');
      if (tb) tb.scrollLeft = Math.max(0, tb.scrollLeft - 220);
    });
    on('tbScrollRight', 'click', () => {
      const tb = $('toolbar');
      if (tb) tb.scrollLeft += 220;
    });
    $('toolbar')?.addEventListener('scroll', () => render.syncToolbarScrollButtons?.(), evOpts);
  }

  function bindInspectorEvents() {
    on('pLock', 'click', () => toggleBoolProp('locked', { allowLocked: true }));
    on('pDup', 'click', dupSel);
    on('pDel', 'click', delSel);
    on('pGroupBtn', 'click', groupSel);
    on('pUngroupBtn', 'click', ungroupSel);
    on('pFlipH', 'click', () => {
      if (selEls().every((e) => e.type === 'connector')) {
        render.mutateSel((el) => {
          [el.x1, el.x2] = [el.x2, el.x1];
          el.startAnchor = null;
          el.endAnchor = null;
          App.connector.syncBounds(el);
        });
      } else {
        toggleBoolProp('flipX');
      }
    });
    on('pFlipV', 'click', () => {
      if (selEls().every((e) => e.type === 'connector')) {
        render.mutateSel((el) => {
          [el.y1, el.y2] = [el.y2, el.y1];
          el.startAnchor = null;
          el.endAnchor = null;
          App.connector.syncBounds(el);
        });
      } else {
        toggleBoolProp('flipY');
      }
    });
    on('pGridRepeatBtn', 'click', openGridRepeatModal);
    on('pLockRatio', 'change', (e) => render.mutateSel((el) => { el.lockRatio = e.target.checked; }));
    on('pRepeatAll', 'change', (e) => {
      const onMaster = e.target.checked;
      render.mutateSel((el) => { if (!utils.isAcroField(el)) el.repeatAllPages = onMaster; });
      render.renderPagesSidebar();
    });

    onNum('pX', (v) => {
      render.mutateSel((el) => {
        const nx = v * CONST.MM_TO_PT;
        if (el.type === 'connector') { App.connector.moveBy(el, nx - el.x, 0); el.startAnchor = null; el.endAnchor = null; }
        else el.x = nx;
      }, false, { fast: true });
      App.connector?.syncAll?.(pg()).forEach((c) => render.updateElDom(c, true));
    });
    onNum('pY', (v) => {
      render.mutateSel((el) => {
        const ny = v * CONST.MM_TO_PT;
        if (el.type === 'connector') { App.connector.moveBy(el, 0, ny - el.y); el.startAnchor = null; el.endAnchor = null; }
        else el.y = ny;
      }, false, { fast: true });
      App.connector?.syncAll?.(pg()).forEach((c) => render.updateElDom(c, true));
    });
    onNum('pW', (v) => {
      if (v > 0) {
        render.mutateSel((el) => {
          const nw = Math.max(4, v * CONST.MM_TO_PT);
          if (el.type === 'connector') {
            const sign = el.x2 >= el.x1 ? 1 : -1;
            const cx = (el.x1 + el.x2) / 2;
            el.x1 = cx - (sign * nw) / 2;
            el.x2 = cx + (sign * nw) / 2;
            el.startAnchor = null;
            el.endAnchor = null;
            App.connector.syncBounds(el);
            return;
          }
          if (el.lockRatio && el.w > 0 && el.h > 0) el.h = Math.max(4, nw / (el.w / el.h));
          el.w = nw;
        }, false, { fast: true });
        App.connector?.syncAll?.(pg()).forEach((c) => render.updateElDom(c, true));
      }
    });
    onNum('pH', (v) => {
      if (v > 0) {
        render.mutateSel((el) => {
          const nh = Math.max(4, v * CONST.MM_TO_PT);
          if (el.type === 'connector') {
            const sign = el.y2 >= el.y1 ? 1 : -1;
            const cy = (el.y1 + el.y2) / 2;
            el.y1 = cy - (sign * nh) / 2;
            el.y2 = cy + (sign * nh) / 2;
            el.startAnchor = null;
            el.endAnchor = null;
            App.connector.syncBounds(el);
            return;
          }
          if (el.lockRatio && el.w > 0 && el.h > 0) el.w = Math.max(4, nh * (el.w / el.h));
          el.h = nh;
        }, false, { fast: true });
        App.connector?.syncAll?.(pg()).forEach((c) => render.updateElDom(c, true));
      }
    });
    onNum('pRot', (v) => { render.mutateSel((el) => { if (el.type !== 'connector') el.rotation = v; }, false, { fast: true }); App.connector?.syncAll?.(pg()).forEach((c) => render.updateElDom(c, true)); });
    onNum('pOp', (v) => render.mutateSel((el) => { el.opacity = clamp(v / 100, 0, 1); }, false, { fast: true }));

    document.querySelectorAll('[data-scrub]').forEach((lbl) =>
      listen(lbl, 'pointerdown', (e) => {
        const targets = selEls().filter((x) => !x.locked);
        if (!targets.length) return;
        e.preventDefault();
        render.commitActiveControl();
        storage.flushPendingSnap();
        const prop = lbl.dataset.scrub;
        const f = targets[0];
        P.mode = 'scrub';
        P.pointerId = e.pointerId;
        P.prop = prop;
        P.sx = e.clientX;
        P.moved = false;
        P.lastSteps = 0;
        P.snapDoc = null;
        P.needsSnap = true;
        P.startVal = ['x', 'y', 'w', 'h'].includes(prop)
          ? r1((f[prop] || 0) * CONST.PT_TO_MM)
          : prop === 'opacity'
            ? Math.round((f.opacity ?? 1) * 100)
            : (f[prop] || 0);
        P.step = prop === 'lineHeight' ? 0.05 : prop === 'textStrokeWidth' ? 0.25 : ['gradAngle', 'shadowBlur', 'shadowX', 'shadowY', 'imgRadius', 'cellPadX', 'cellPadY', 'headSize'].includes(prop) ? 1 : 0.5;
        document.body.style.cursor = 'ew-resize';
      })
    );

    document.querySelectorAll('[data-align]').forEach((b) =>
      listen(b, 'click', () => {
        const els = selEls().filter((e) => !e.locked);
        if (!els.length) return;
        storage.snapshot();
        const d = b.dataset.align;
        const minX = els.length === 1 ? 0 : Math.min(...els.map((e) => e.x));
        const maxX = els.length === 1 ? pg().w : Math.max(...els.map((e) => e.x + e.w));
        const minY = els.length === 1 ? 0 : Math.min(...els.map((e) => e.y));
        const maxY = els.length === 1 ? pg().h : Math.max(...els.map((e) => e.y + e.h));
        els.forEach((e) => {
          let nx = e.x;
          let ny = e.y;
          if (d === 'left') nx = minX;
          else if (d === 'centerH') nx = (minX + maxX - e.w) / 2;
          else if (d === 'right') nx = maxX - e.w;
          if (d === 'top') ny = minY;
          else if (d === 'centerV') ny = (minY + maxY - e.h) / 2;
          else if (d === 'bottom') ny = maxY - e.h;
          if (e.type === 'connector') {
            App.connector.moveBy(e, nx - e.x, ny - e.y);
            e.startAnchor = null;
            e.endAnchor = null;
          } else {
            e.x = nx;
            e.y = ny;
          }
        });
        App.connector?.syncAll?.(pg());
        render.renderAll();
      })
    );

    document.querySelectorAll('[data-distribute]').forEach((b) => listen(b, 'click', () => distributeSel(b.dataset.distribute)));
    document.querySelectorAll('[data-match]').forEach((b) => listen(b, 'click', () => matchSizeSel(b.dataset.match)));

    on('btnFuseShapeField', 'click', () => {
      const els = selEls();
      const sh = els.find((e) => e.type === 'shape');
      const tf = els.find((e) => e.type === 'textfield');
      if (!sh || !tf) return;
      if (sh.locked || tf.locked) return toast('Desbloqueie a forma e o campo antes de fundir.', true);
      storage.snapshot();
      Object.assign(sh, {
        editableField: true,
        fieldName: tf.fieldName,
        placeholder: tf.placeholder,
        fieldFont: tf.fieldFont,
        fieldSizeMode: tf.fieldSizeMode,
        fieldFontSize: tf.fieldFontSize,
        multiline: tf.multiline,
        fieldAlign: tf.fieldAlign,
        fieldColor: tf.fieldColor,
        bold: tf.bold,
        italic: tf.italic,
        maxLength: tf.maxLength,
        comb: tf.comb,
        readOnly: tf.readOnly,
        tabOrder: tf.tabOrder,
      });
      pg().elements = pg().elements.filter((e) => e.id !== tf.id);
      S.sel = [sh.id];
      render.renderAll();
      toast('Forma fundida com campo editável!');
    });

    on('btnFitGroup', 'click', () => {
      const els = selEls();
      const sh = els.find((e) => e.type === 'shape');
      const tf = els.find((e) => e.type === 'textfield');
      if (!sh || !tf) return;
      if (sh.locked || tf.locked) return toast('Desbloqueie a forma e o campo antes de encaixar e agrupar.', true);
      storage.snapshot();
      const sf = geom.getSafeRectPt(sh);
      Object.assign(tf, { x: sh.x + sf.ix, y: sh.y + sf.iy, w: sf.iw, h: sf.ih, fillTransparent: true, strokeTransparent: true, strokeWidth: 0 });
      const gid = uid('grp');
      sh.groupId = gid;
      tf.groupId = gid;
      render.renderAll();
      toast('Encaixado e agrupado!');
    });

    onNum('pRadius', (v) => render.mutateSel((el) => { el.borderRadius = Math.max(0, v); }, false, { fast: true }));
    onNum('pSides', (v) => render.mutateSel((el) => { el.sides = clamp(Math.round(v), 3, 12); }, false, { fast: true }));
    on('pEditableField', 'change', (e) => render.mutateSel((el) => { el.editableField = e.target.checked; }));
    onNum('pPadH', (v) => render.mutateSel((el) => { el.padH = v; }, false, { fast: true }));
    onNum('pPadV', (v) => render.mutateSel((el) => { el.padV = v; }, false, { fast: true }));

    on('pImgReplace', 'click', () => $('inReplaceImg')?.click());
    on('pImgResetRatio', 'click', resetSelectedImagesRatio);
    on('pImgOcrBtn', 'click', () => openPdfOcrModal('image'));
    onSel('pImgMask', (v) => render.mutateSel((el) => { el.imgMask = v; if (v === 'rounded' && !el.imgRadius) el.imgRadius = 14; }));
    onNum('pImgRadius', (v) => render.mutateSel((el) => { el.imgRadius = clamp(Math.round(v), 0, 200); if (el.imgRadius > 0 && el.imgMask === 'none') el.imgMask = 'rounded'; }, false, { fast: true }));
    on('pImgCropToggle', 'click', () => {
      const target = selEls()[0];
      if (!target || target.type !== 'image' || target.locked) return;
      S.cropId = S.cropId === target.id ? null : target.id;
      render.renderStage();
      render.syncInspector(true);
    });
    on('pImgCropReset', 'click', () => {
      S.cropId = null;
      render.mutateSel((el) => { el.cropT = 0; el.cropR = 0; el.cropB = 0; el.cropL = 0; });
      toast('Recorte restaurado!');
    });
    [['pCropT', 'cropT'], ['pCropB', 'cropB'], ['pCropL', 'cropL'], ['pCropR', 'cropR']].forEach(([id, prop]) =>
      onNum(id, (v) => render.mutateSel((el) => { el[prop] = clamp(r1(v), 0, 45); }, false, { fast: true }))
    );
    [['pImgBright', 'brightness', 'valImgBright'], ['pImgContrast', 'contrast', 'valImgContrast'], ['pImgSat', 'saturate', 'valImgSat']].forEach(
      ([id, prop, valId]) =>
        on(id, 'input', (e) => {
          const val = Number(e.target.value);
          if ($(valId)) $(valId).textContent = `${val}%`;
          render.mutateSel((el) => { el[prop] = val; }, false, { fast: true });
        })
    );
    on('pImgGrayBtn', 'click', () => {
      const allGray = selEls().every((e) => (e.saturate ?? 100) === 0);
      render.mutateSel((el) => { el.saturate = allGray ? 100 : 0; });
    });
    on('pImgResetAdj', 'click', () => {
      render.mutateSel((el) => { el.brightness = 100; el.contrast = 100; el.saturate = 100; });
      toast('Ajustes de foto restaurados!');
    });

    const getActiveTable = () => {
      const els = selEls();
      return els.length === 1 && els[0].type === 'table' && !els[0].locked ? els[0] : null;
    };

    const mutateSelectedCells = (fn, record = true, fast = false) => {
      const tbl = getActiveTable();
      if (!tbl || !App.table) return;
      const sel = S.tableSel && S.tableSel.elId === tbl.id ? S.tableSel : { elId: tbl.id, r1: 0, c1: 0, r2: 0, c2: 0 };
      const roots = App.table.getSelectedRootCells(tbl, sel);
      if (!roots.length) return;
      if (record) storage.snapshot();
      else storage.snapshotDebounced();
      roots.forEach(({ r, c, cell }) => fn(cell, r, c, tbl, roots));
      if (fast) {
        render.updateElDom(tbl, true);
        if (S.editCell && S.editCell.elId === tbl.id) render.syncInlineEditor();
        render.syncInspector();
        render.scheduleThumbRender();
      } else {
        render.renderAll();
      }
    };

    on('pTblAddRow', 'click', () => {
      const tbl = getActiveTable();
      if (!tbl) return;
      storage.snapshot();
      const after = S.tableSel?.elId === tbl.id ? Math.max(S.tableSel.r1, S.tableSel.r2) : tbl.rows - 1;
      const inserted = App.table.addRow(tbl, after);
      if (inserted === false) return toast('Limite máximo de 40 linhas atingido.', true);
      S.tableSel = { elId: tbl.id, r1: inserted, c1: 0, r2: inserted, c2: 0 };
      render.renderAll();
    });

    on('pTblDelRow', 'click', () => {
      const tbl = getActiveTable();
      if (!tbl || tbl.rows <= 1) return;
      storage.snapshot();
      const idx = S.tableSel?.elId === tbl.id ? S.tableSel.r1 : tbl.rows - 1;
      App.table.removeRow(tbl, idx);
      const nextR = clamp(idx, 0, tbl.rows - 1);
      S.tableSel = { elId: tbl.id, r1: nextR, c1: 0, r2: nextR, c2: 0 };
      render.renderAll();
    });

    on('pTblAddCol', 'click', () => {
      const tbl = getActiveTable();
      if (!tbl) return;
      storage.snapshot();
      const after = S.tableSel?.elId === tbl.id ? Math.max(S.tableSel.c1, S.tableSel.c2) : tbl.cols - 1;
      const inserted = App.table.addCol(tbl, after);
      if (inserted === false) return toast('Limite máximo de 20 colunas atingido.', true);
      S.tableSel = { elId: tbl.id, r1: 0, c1: inserted, r2: 0, c2: inserted };
      render.renderAll();
    });

    on('pTblDelCol', 'click', () => {
      const tbl = getActiveTable();
      if (!tbl || tbl.cols <= 1) return;
      storage.snapshot();
      const idx = S.tableSel?.elId === tbl.id ? S.tableSel.c1 : tbl.cols - 1;
      App.table.removeCol(tbl, idx);
      const nextC = clamp(idx, 0, tbl.cols - 1);
      S.tableSel = { elId: tbl.id, r1: 0, c1: nextC, r2: 0, c2: nextC };
      render.renderAll();
    });

    on('pTblEqCols', 'click', () => {
      render.mutateSel((el) => {
        if (el.type === 'table') el.colWidths = App.table.normalizeRatios(null, el.cols);
      });
      toast('Largura das colunas igualada!');
    });

    on('pTblEqRows', 'click', () => {
      render.mutateSel((el) => {
        if (el.type === 'table') el.rowHeights = App.table.normalizeRatios(null, el.rows);
      });
      toast('Altura das linhas igualada!');
    });

    on('pTblMerge', 'click', () => {
      const tbl = getActiveTable();
      if (!tbl || !S.tableSel || S.tableSel.elId !== tbl.id) return;
      storage.snapshot();
      const res = App.table.mergeCells(tbl, S.tableSel);
      if (!res) return toast('Selecione 2 ou mais células (Shift+Clique) para mesclar.', true);
      S.tableSel = { elId: tbl.id, r1: res.rMin, c1: res.cMin, r2: res.rMin, c2: res.cMin };
      render.renderAll();
      toast('Células mescladas!');
    });

    on('pTblUnmerge', 'click', () => {
      const tbl = getActiveTable();
      if (!tbl || !S.tableSel || S.tableSel.elId !== tbl.id) return;
      storage.snapshot();
      const ok = App.table.unmergeCells(tbl, S.tableSel);
      if (!ok) return toast('Nenhuma célula mesclada na seleção.', true);
      render.renderAll();
      toast('Célula dividida!');
    });

    on('pCellBg', 'input', (e) => mutateSelectedCells((c) => { c.bg = e.target.value; }, false, true));
    on('pCellBgClear', 'click', () => mutateSelectedCells((c) => { c.bg = ''; }, true, false));
    on('pCellColor', 'input', (e) => mutateSelectedCells((c) => { c.color = e.target.value; }, false, true));
    on('pCellColorClear', 'click', () => mutateSelectedCells((c) => { c.color = ''; }, true, false));
    on('pCellBold', 'click', () => {
      const tbl = getActiveTable();
      if (!tbl) return;
      const roots = App.table.getSelectedRootCells(tbl, S.tableSel);
      const next = !roots.every((x) => x.cell.bold === true);
      mutateSelectedCells((c) => { c.bold = next; }, true, false);
    });
    on('pCellItalic', 'click', () => {
      const tbl = getActiveTable();
      if (!tbl) return;
      const roots = App.table.getSelectedRootCells(tbl, S.tableSel);
      const next = !roots.every((x) => x.cell.italic === true);
      mutateSelectedCells((c) => { c.italic = next; }, true, false);
    });
    onSel('pCellAlign', (v) => mutateSelectedCells((c) => { c.align = v; }, true, false));
    onSel('pCellVAlign', (v) => mutateSelectedCells((c) => { c.vAlign = v; }, true, false));

    on('pCellEditable', 'change', (e) => {
      const makeEd = e.target.checked;
      const usedNames = model.collectFieldNames();
      mutateSelectedCells((cell, r, c) => {
        cell.editable = makeEd;
        if (makeEd && !cell.fieldName) {
          cell.fieldName = model.nextFieldName(`tab_l${r + 1}_c${c + 1}`, usedNames);
        }
      }, true, false);
    });
    on('pCellFieldName', 'input', (e) => mutateSelectedCells((c) => { c.fieldName = e.target.value; }, false, true));
    onSel('pCellSizeMode', (v) => mutateSelectedCells((c) => { c.fieldSizeMode = v; }, true, false));
    onNum('pCellFontSize', (v) => { if (v > 0) mutateSelectedCells((c) => { c.fieldFontSize = clamp(v, 4, 72); }, false, true); });
    on('pCellMultiline', 'change', (e) => mutateSelectedCells((c) => { c.multiline = e.target.checked; }, true, false));

    on('pTblHeader', 'change', (e) => render.mutateSel((el) => { el.headerRow = e.target.checked; }));
    on('pTblHeaderBg', 'input', (e) => render.mutateSel((el) => { el.headerBg = e.target.value; }, false, { fast: true }));
    on('pTblHeaderColor', 'input', (e) => render.mutateSel((el) => { el.headerColor = e.target.value; }, false, { fast: true }));
    on('pTblZebra', 'change', (e) => render.mutateSel((el) => { el.zebraOn = e.target.checked; }));
    on('pTblZebraColor', 'input', (e) => render.mutateSel((el) => { el.zebraColor = e.target.value; }, false, { fast: true }));
    onSel('pTblBorders', (v) => render.mutateSel((el) => { el.gridBorderMode = v; }));
    onNum('pTblPadX', (v) => render.mutateSel((el) => { el.cellPadX = clamp(Math.round(v), 0, 24); }, false, { fast: true }));
    onNum('pTblPadY', (v) => render.mutateSel((el) => { el.cellPadY = clamp(Math.round(v), 0, 24); }, false, { fast: true }));
    onSel('pTblFont', (v) => { fonts.loadGoogleFontCss(v); render.mutateSel((el) => { el.fontFamily = v; }); });
    onNum('pTblFontSize', (v) => { if (v > 0) render.mutateSel((el) => { el.fontSize = clamp(v, 5, 72); }, false, { fast: true }); });
    on('pTblColor', 'input', (e) => render.mutateSel((el) => { el.color = e.target.value; }, false, { fast: true }));
    onSel('pTblAlign', (v) => render.mutateSel((el) => { el.align = v; }));
    onSel('pTblVAlign', (v) => render.mutateSel((el) => { el.vAlign = v; }));

    onSel('pConnStyle', (v) => render.mutateSel((el) => { if (el.type === 'connector') el.connStyle = v; }));
    onSel('pConnStartHead', (v) => render.mutateSel((el) => { if (el.type === 'connector') el.startHead = v; }));
    onSel('pConnEndHead', (v) => render.mutateSel((el) => { if (el.type === 'connector') el.endHead = v; }));
    onNum('pConnHeadSize', (v) => {
      if (v > 0) render.mutateSel((el) => { if (el.type === 'connector') el.headSize = clamp(Math.round(v), 4, 24); }, false, { fast: true });
    });
    on('pConnSwap', 'click', () => {
      render.mutateSel((el) => {
        if (el.type !== 'connector') return;
        [el.startHead, el.endHead] = [el.endHead, el.startHead];
      });
      toast('Pontas invertidas!');
    });
    on('pConnDetach', 'click', () => {
      render.mutateSel((el) => {
        if (el.type !== 'connector') return;
        el.startAnchor = null;
        el.endAnchor = null;
      });
      toast('Âncoras soltas!');
    });

    on('pFieldName', 'input', (e) => render.mutateSel((el) => { el.fieldName = e.target.value; }, false, { fast: true }));
    on('pPlaceholder', 'input', (e) => render.mutateSel((el) => { el.placeholder = e.target.value; }, false, { fast: true }));
    onSel('pFieldFont', (v) => { fonts.loadGoogleFontCss(v); render.mutateSel((el) => { el.fieldFont = v; }); });
    onSel('pFieldSizeMode', (v) =>
      render.mutateSel((el) => {
        el.fieldSizeMode = v;
        if (v === 'auto') el.multiline = false;
        else if (v === 'autoMax' && el.type !== 'dropdown') el.multiline = true;
      })
    );
    on('btnFixMultiline', 'click', () => render.mutateSel((el) => { el.multiline = false; }));
    onNum('pFieldFontSize', (v) => { if (v > 0) render.mutateSel((el) => { el.fieldFontSize = clamp(v, 4, 200); }, false, { fast: true }); });
    onSel('pFieldAlign', (v) => render.mutateSel((el) => { el.fieldAlign = v; }));
    on('pFieldBold', 'click', () => toggleBoolProp('bold'));
    on('pFieldItalic', 'click', () => toggleBoolProp('italic'));
    on('pFieldColor', 'input', (e) => render.mutateSel((el) => { el.fieldColor = e.target.value; }, false, { fast: true }));
    on('pMultiline', 'change', (e) =>
      render.mutateSel((el) => {
        if (el.type !== 'dropdown') {
          el.multiline = e.target.checked;
          if (e.target.checked) el.comb = false;
        }
      })
    );
    on('pChecked', 'change', (e) => render.mutateSel((el) => { el.checked = e.target.checked; }));
    on('pOptions', 'input', (e) => render.mutateSel((el) => { el.options = e.target.value.split('\n'); }, false, { fast: true }));
    on('pRadioValue', 'input', (e) => render.mutateSel((el) => { el.radioValue = e.target.value; }, false, { fast: true }));
    on('pRadioChecked', 'change', (e) => {
      const checked = e.target.checked;
      render.mutateSel((el) => {
        if (checked && el.type === 'radio' && el.fieldName) {
          S.doc.pages.forEach((p) =>
            p.elements.forEach((other) => {
              if (other.type === 'radio' && other.id !== el.id && other.fieldName === el.fieldName) other.checked = false;
            })
          );
        }
        el.checked = checked;
      });
    });
    on('pMaxLen', 'input', (e) => {
      const val = e.target.value === '' ? 0 : clamp(Math.round(Number(e.target.value) || 0), 0, 500);
      render.mutateSel((el) => { el.maxLength = val; if (val === 0) el.comb = false; }, false, { fast: true });
    });
    on('pComb', 'change', (e) => {
      const onComb = e.target.checked;
      render.mutateSel((el) => {
        if (el.type === 'dropdown') return;
        el.comb = onComb;
        if (onComb) { el.multiline = false; if (!el.maxLength || el.maxLength < 1) el.maxLength = 10; }
      });
    });
    on('pTabOrder', 'input', (e) => {
      const val = e.target.value === '' ? 0 : Math.max(0, Math.round(Number(e.target.value) || 0));
      render.mutateSel((el) => { el.tabOrder = val; }, false, { fast: true });
    });
    on('pReadOnly', 'change', (e) => render.mutateSel((el) => { el.readOnly = e.target.checked; }));

    on('pBtnLabel', 'input', (e) => render.mutateSel((el) => { el.buttonLabel = e.target.value; }, false, { fast: true }));
    onSel('pBtnAction', (v) => render.mutateSel((el) => { el.buttonAction = v; }));
    on('pBtnUrl', 'input', (e) => render.mutateSel((el) => { el.linkUrl = e.target.value; }, false, { fast: true }));
    onNum('pBtnPage', (v) => render.mutateSel((el) => { el.linkPage = Math.max(1, Math.round(v)); }, false, { fast: true }));
    onSel('pBtnFont', (v) => { fonts.loadGoogleFontCss(v); render.mutateSel((el) => { el.fieldFont = v; }); });
    onNum('pBtnFontSize', (v) => { if (v > 0) render.mutateSel((el) => { el.fieldFontSize = clamp(v, 6, 72); }, false, { fast: true }); });
    on('pBtnBold', 'click', () => toggleBoolProp('bold'));
    on('pBtnItalic', 'click', () => toggleBoolProp('italic'));
    on('pBtnColor', 'input', (e) => render.mutateSel((el) => { el.fieldColor = e.target.value; }, false, { fast: true }));

    onSel('pLinkType', (v) => render.mutateSel((el) => { el.linkType = v; }));
    on('pLinkUrl', 'input', (e) => render.mutateSel((el) => { el.linkUrl = e.target.value; }, false, { fast: true }));
    onNum('pLinkPage', (v) => render.mutateSel((el) => { el.linkPage = Math.max(1, Math.round(v)); }, false, { fast: true }));

    on('pText', 'input', (e) => {
      render.mutateSel((el) => {
        if (App.richText && Array.isArray(el.runs)) App.richText.syncPlainTextToRuns(el, e.target.value);
        else el.text = e.target.value;
      }, false, { fast: true });
    });
    ['select', 'keyup', 'mouseup'].forEach((evName) =>
      on('pText', evName, (e) => {
        const els = selEls();
        if (els.length === 1 && isRichTextCapable(els[0])) captureTextSelectionFrom(e.target, els[0].id);
      })
    );
    on('pText', 'keydown', (e) => {
      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        if (e.altKey && k === 'c') { e.preventDefault(); copyInlineTextFormat(); return; }
        if (e.altKey && k === 'v') { e.preventDefault(); pasteInlineTextFormat('all'); return; }
        if (!e.altKey && k === 'b') { e.preventDefault(); toggleRichOrBoolProp('bold'); }
        else if (!e.altKey && k === 'i') { e.preventDefault(); toggleRichOrBoolProp('italic'); }
        else if (!e.altKey && k === 'u') { e.preventDefault(); toggleRichOrBoolProp('underline'); }
      }
    });
    on('btnResampleCover', 'click', () => App.pdfOcr?.resampleCoverColorForSelection?.());

    on('btnClearRichText', 'click', () => {
      S.textSelection = null;
      render.mutateSel((el) => App.richText?.clearRuns?.(el));
      if (S.editId) render.syncInlineEditor(true);
      toast('Formatação do texto unificada!');
    });

    document.querySelectorAll('[data-insert-var]').forEach((btn) =>
      listen(btn, 'click', () => {
        const token = btn.dataset.insertVar;
        const ta = $('pText');
        if (!token || !ta) return;
        const start = ta.selectionStart ?? ta.value.length;
        const end = ta.selectionEnd ?? ta.value.length;
        const nextVal = ta.value.slice(0, start) + token + ta.value.slice(end);
        ta.value = nextVal;
        render.mutateSel((el) => {
          if (App.richText && Array.isArray(el.runs)) App.richText.syncPlainTextToRuns(el, nextVal);
          else el.text = nextVal;
        });
        ta.focus();
        ta.setSelectionRange(start + token.length, start + token.length);
      })
    );
    onSel('pFont', (v) => { fonts.loadGoogleFontCss(v); render.mutateSel((el) => { el.fontFamily = v; }); });
    onNum('pFontSize', (v) => { if (v > 0) applyRichFontSizeOrWhole(v); });
    on('pBold', 'click', () => toggleRichOrBoolProp('bold'));
    on('pItalic', 'click', () => toggleRichOrBoolProp('italic'));
    on('pUnder', 'click', () => toggleRichOrBoolProp('underline'));
    on('pStrike', 'click', () => toggleRichOrBoolProp('strike'));
    on('pColor', 'input', (e) => applyRichColorOrWhole(e.target.value, false));
    onSel('pCase', (v) => render.mutateSel((el) => { el.textCase = v; }));
    onSel('pListType', (v) => render.mutateSel((el) => { el.listType = v; }));
    onSel('pVAlign', (v) => render.mutateSel((el) => { el.vAlign = v; }));
    onNum('pLineHeight', (v) => { if (v > 0) render.mutateSel((el) => { el.lineHeight = clamp(v, 0.5, 4); }, false, { fast: true }); });
    onNum('pParagraphSpacingBefore', (v) => render.mutateSel((el) => { el.paragraphSpacingBefore = clamp(v, 0, 80); }, false, { fast: true }));
    onNum('pLetterSpacing', (v) => render.mutateSel((el) => { el.letterSpacing = clamp(v, -10, 50); }, false, { fast: true }));
    on('pHighlight', 'input', (e) => applyRichColorOrWhole(e.target.value, true));
    on('pHighlightNone', 'click', () => applyRichColorOrWhole('transparent', true));
    on('pTextStrokeOn', 'change', (e) => render.mutateSel((el) => { el.textStrokeOn = e.target.checked; }));
    on('pTextStrokeColor', 'input', (e) => render.mutateSel((el) => { el.textStrokeColor = e.target.value; el.textStrokeOn = true; }, false, { fast: true }));
    onNum('pTextStrokeWidth', (v) => { if (v >= 0) render.mutateSel((el) => { el.textStrokeWidth = clamp(v, 0, 15); }, false, { fast: true }); });

    onSel('pFillMode', (v) => render.mutateSel((el) => { el.fillMode = v; if (v === 'gradient') el.fillTransparent = false; }));
    on('pFill', 'input', (e) => render.mutateSel((el) => { el.fill = e.target.value; el.fillTransparent = false; }, false, { fast: true }));
    on('pFillNone', 'click', () => render.mutateSel((el) => { el.fillTransparent = true; }));
    on('pGradColor2', 'input', (e) => render.mutateSel((el) => { el.gradColor2 = e.target.value; }, false, { fast: true }));
    onSel('pGradType', (v) => render.mutateSel((el) => { el.gradType = v; }));
    onNum('pGradAngle', (v) => render.mutateSel((el) => { el.gradAngle = ((Math.round(v) % 360) + 360) % 360; }, false, { fast: true }));

    on('pStroke', 'input', (e) => render.mutateSel((el) => { el.stroke = e.target.value; el.strokeTransparent = false; if (!el.strokeWidth) el.strokeWidth = 1; }, false, { fast: true }));
    on('pStrokeNone', 'click', () => render.mutateSel((el) => { el.strokeTransparent = true; el.strokeWidth = 0; }));
    onNum('pStrokeW', (v) => render.mutateSel((el) => { el.strokeWidth = clamp(v, 0, 40); if (el.strokeWidth > 0) el.strokeTransparent = false; }, false, { fast: true }));
    onSel('pBorderStyle', (v) => render.mutateSel((el) => { el.borderStyle = v; }));

    on('pShadowOn', 'change', (e) => render.mutateSel((el) => { el.shadowOn = e.target.checked; }));
    on('pShadowAboveHighlight', 'change', (e) => render.mutateSel((el) => { el.shadowAboveHighlight = e.target.checked; }));
    on('pShadowColor', 'input', (e) => render.mutateSel((el) => { el.shadowColor = e.target.value; el.shadowOn = true; }, false, { fast: true }));
    onNum('pShadowBlur', (v) => render.mutateSel((el) => { el.shadowBlur = clamp(v, 0, 40); }, false, { fast: true }));
    onNum('pShadowX', (v) => render.mutateSel((el) => { el.shadowX = clamp(v, -30, 30); }, false, { fast: true }));
    onNum('pShadowY', (v) => render.mutateSel((el) => { el.shadowY = clamp(v, -30, 30); }, false, { fast: true }));

    onSel('pThemeFill', (v) =>
      render.mutateSel((el) => {
        el.themeFill = v;
        if (v === 'primary' || v === 'accent') {
          if (el.type === 'table') el.headerBg = S.doc.theme?.[v] || el.headerBg;
          else if (el.type === 'connector') { el.stroke = S.doc.theme?.[v] || el.stroke; el.strokeTransparent = false; }
          else { el.fill = S.doc.theme?.[v] || el.fill; el.fillTransparent = false; }
        }
      })
    );
    onSel('pThemeText', (v) =>
      render.mutateSel((el) => {
        el.themeText = v;
        if (v === 'primary' || v === 'accent') {
          const col = S.doc.theme?.[v];
          if (col) { if (isFieldEl(el) || el.type === 'button') el.fieldColor = col; else el.color = col; }
        }
      })
    );
    onSel('pThemeFont', (v) =>
      render.mutateSel((el) => {
        el.themeFont = v;
        if (v === 'title' || v === 'body') {
          const fm = v === 'title' ? S.doc.theme?.titleFont : S.doc.theme?.bodyFont;
          if (fm) {
            fonts.loadGoogleFontCss(fm);
            if (isFieldEl(el) || el.type === 'button') el.fieldFont = fm;
            else el.fontFamily = fm;
          }
        }
      })
    );
  }

  function bindPageAndLayersTabEvents() {
    if ($('pgPalette')) {
      $('pgPalette').innerHTML = CONST.PALETTE.map((c) => `<button type="button" class="swatch" style="background:${c}" data-pgc="${c}" title="${c}" aria-label="Cor ${c}"></button>`).join('');
      listen($('pgPalette'), 'click', (e) => {
        if (e.target.dataset.pgc) { storage.snapshot(); pg().bg = e.target.dataset.pgc; render.renderAll(); }
      });
    }

    on('pgBg', 'input', (e) => { storage.snapshotDebounced(); pg().bg = e.target.value; render.renderStage(); render.scheduleThumbRender(); });
    on('pgApplyAllBg', 'click', () => {
      storage.snapshot();
      const c = pg().bg;
      S.doc.pages.forEach((p) => { p.bg = c; });
      render.renderAll();
      toast('Cor de fundo aplicada a todas as páginas!');
    });

    on('pgPreset', 'change', (e) => {
      storage.snapshot();
      const k = e.target.value;
      const p = pg();
      p.preset = k;
      if (CONST.PRESETS[k]) {
        const pr = CONST.PRESETS[k];
        if (k === 'SLIDE169') { p.w = pr.w; p.h = pr.h; p.orientation = 'landscape'; }
        else {
          const land = p.orientation === 'landscape';
          p.w = land ? Math.max(pr.w, pr.h) : Math.min(pr.w, pr.h);
          p.h = land ? Math.min(pr.w, pr.h) : Math.max(pr.w, pr.h);
          p.orientation = p.w > p.h ? 'landscape' : 'portrait';
        }
      }
      render.renderAll();
    });

    onNum('pgWmm', (v) => {
      if (v >= 50) {
        storage.snapshotDebounced();
        const p = pg();
        p.w = v * CONST.MM_TO_PT;
        p.orientation = p.w > p.h ? 'landscape' : 'portrait';
        render.renderStage();
        render.syncInspector();
        render.scheduleThumbRender();
      }
    });

    onNum('pgHmm', (v) => {
      if (v >= 50) {
        storage.snapshotDebounced();
        const p = pg();
        p.h = v * CONST.MM_TO_PT;
        p.orientation = p.w > p.h ? 'landscape' : 'portrait';
        render.renderStage();
        render.syncInspector();
        render.scheduleThumbRender();
      }
    });

    on('pgPortrait', 'click', () => {
      const p = pg();
      if (p.w > p.h || p.orientation !== 'portrait') {
        storage.snapshot();
        p.orientation = 'portrait';
        [p.w, p.h] = [Math.min(p.w, p.h), Math.max(p.w, p.h)];
        render.renderAll();
      }
    });

    on('pgLandscape', 'click', () => {
      const p = pg();
      if (p.h > p.w || p.orientation !== 'landscape') {
        storage.snapshot();
        p.orientation = 'landscape';
        [p.w, p.h] = [Math.max(p.w, p.h), Math.min(p.w, p.h)];
        render.renderAll();
      }
    });

    on('pgRotate90', 'click', () => rotatePageByIndex90(S.pageIdx));
    on('pgBookmark', 'input', (e) => { storage.snapshotDebounced(); pg().bookmarkTitle = e.target.value; });

    on('pgPdfEditTextsBtn', 'click', () => App.pdfOcr?.startInteractivePdfTextEdit?.());
    on('pgPdfOcrBtn', 'click', () => openPdfOcrModal('page'));

    on('pgPdfBaseClear', 'click', () => {
      storage.snapshot();
      const p = pg();
      p.bgPdfId = '';
      p.bgPdfPageIdx = 0;
      p.bgPdfRotate = 0;
      p.bgAssetId = '';
      render.renderAll();
      toast('Base vetorial PDF desvinculada desta página.');
    });

    on('pgBgImgBtn', 'click', () => $('inBgImg')?.click());
    on('inBgImg', 'change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        const assetId = model.registerAsset(r.result);
        if (!assetId) return toast('Formato de imagem inválido.', true);
        storage.snapshot();
        pg().bgAssetId = assetId;
        render.renderAll();
      };
      r.readAsDataURL(f);
      e.target.value = '';
    });
    on('pgBgImgClear', 'click', () => { storage.snapshot(); pg().bgAssetId = ''; render.renderAll(); });
    on('pgBgOp', 'input', (e) => { storage.snapshotDebounced(); pg().bgOp = clamp(Number(e.target.value) / 100, 0.05, 1); render.renderStage(); render.scheduleThumbRender(); });

    on('pgShowGuides', 'change', (e) => { S.prefs.showManualGuides = e.target.checked; render.renderManualGuides(); storage.scheduleSave(); });
    on('pgClearGuides', 'click', () => {
      const g = pg().guides;
      const total = (g?.v?.length || 0) + (g?.h?.length || 0);
      if (!total) return toast('Esta página não possui guias manuais.');
      storage.snapshot();
      pg().guides = { v: [], h: [] };
      render.renderManualGuides();
      toast('Guias manuais removidas!');
    });

    const updateMeta = (key, val) => {
      S.doc.meta = S.doc.meta || {};
      S.doc.meta[key] = val;
      storage.scheduleSave();
    };
    on('docAuthor', 'input', (e) => updateMeta('author', e.target.value));
    on('docSubject', 'input', (e) => updateMeta('subject', e.target.value));
    on('docKeywords', 'input', (e) => updateMeta('keywords', e.target.value));
    on('docPageLayout', 'change', (e) => updateMeta('pageLayout', e.target.value));
    on('docPageMode', 'change', (e) => updateMeta('pageMode', e.target.value));

    const updateGlobalTheme = (key, val, record = false) => {
      if (record) storage.snapshot();
      else storage.snapshotDebounced();
      S.doc.theme = S.doc.theme || {};
      S.doc.theme[key] = val;
      if (key === 'titleFont' || key === 'bodyFont') fonts.loadGoogleFontCss(val);
      model.applyThemeToDoc();
      render.renderAll();
    };
    on('themePrimary', 'input', (e) => updateGlobalTheme('primary', e.target.value, false));
    on('themeAccent', 'input', (e) => updateGlobalTheme('accent', e.target.value, false));
    on('themeTitleFont', 'change', (e) => updateGlobalTheme('titleFont', e.target.value, true));
    on('themeBodyFont', 'change', (e) => updateGlobalTheme('bodyFont', e.target.value, true));

    on('laySearch', 'input', () => render.renderLayers());
    on('laySelAll', 'click', () => { render.commitActiveControl(); S.sel = pg().elements.map((e) => e.id); render.renderSelection(); render.syncInspector(true); render.renderLayers(); });
    on('laySelNone', 'click', () => { render.commitActiveControl(); S.sel = []; render.renderSelection(); render.syncInspector(true); render.renderLayers(); });
    [['Front', 'front'], ['Up', 'up'], ['Down', 'down'], ['Back', 'back']].forEach(([k, d]) => on(`lay${k}`, 'click', () => reorderSel(d)));
    on('layVis', 'click', () => toggleBoolProp('visible', { allowLocked: true }));
    on('layLock', 'click', () => toggleBoolProp('locked', { allowLocked: true }));
    on('layGroup', 'click', groupSel);
    on('layDel', 'click', delSel);

    on('layMovePage', 'change', (e) => {
      const idx = Number(e.target.value);
      if (!Number.isFinite(idx) || idx === S.pageIdx || !S.sel.length) { e.target.value = ''; return; }
      const movable = pg().elements.filter((x) => S.sel.includes(x.id) && !x.locked);
      if (!movable.length) { e.target.value = ''; return toast('Desbloqueie os elementos antes de mover para outra página.', true); }
      const moveIds = new Set(movable.map((x) => x.id));
      storage.snapshot();
      pg().elements = pg().elements.filter((x) => !moveIds.has(x.id));
      S.doc.pages[idx].elements.push(...movable);
      S.sel = S.sel.filter((id) => !moveIds.has(id));
      e.target.value = '';
      render.renderAll();
      toast(`${movable.length} elemento(s) movido(s) para a Página ${idx + 1}!`);
    });
  }

  App._mod['controllers/bindings-workspace'] = {
    bindTopbarAndStatusEvents,
    bindToolRailAndToolbarEvents,
    bindInspectorEvents,
    bindPageAndLayersTabEvents,
  };
})();
