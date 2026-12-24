(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { ctrlState, listen, on, syncSiteThemeStorage } = App._mod['controllers/ctrl-state'];
  const { applyGridRepeat, copySel, delSel, dupSel, fitZoom, groupSel, openGridRepeatModal, openInspectorTab, pasteSel, reorderSel, setTool, stepZoom, toggleFocusPanels, toggleSidebar, ungroupSel, updateGridRepeatPreview } = App._mod['controllers/selection-actions'];
  const { addFilesToMergeQueue, closePdfPreview, getPreviewExportOptions, handleCtrlSave, importPdfFile, insertImageFiles, loadProjectJsonText, openExportImagesModal, openMergePdfModal, openPdfPreview, renderMergePdfList, runMergePdfs } = App._mod['controllers/file-actions'];
  const { activateFormatPainter, collectFindMatches, copyFormatStyle, focusFindMatch, loadCsvFile, openFindReplaceModal, pasteFormatStyle, renderMailMergeModal, replaceStringMatch, stepMailMergePreview, syncOcrEngineUI, togglePageGridView } = App._mod['controllers/text-and-tools'];
  const { CONST, S, pg, utils, model, storage, fonts, render, pointer, pdfExporter } = App;
  const { $, clamp, toast, confirmDialog } = utils;

  function bindModalsAndContextEvents(signal) {
    const evOpts = signal ? { signal } : undefined;

    listen($('ctxMenu'), 'click', (e) => {
      const a = e.target.closest('[data-ctx]')?.dataset.ctx;
      if (!a) return;
      render.hidePopovers();
      ({
        format: () => openInspectorTab('props'),
        edit: () => S.sel.length === 1 && render.openInline(S.sel[0]),
        copy: copySel,
        paste: pasteSel,
        dup: dupSel,
        paint: () => activateFormatPainter(false),
        pasteStyle: pasteFormatStyle,
        gridRepeat: openGridRepeatModal,
        front: () => reorderSel('front'),
        up: () => reorderSel('up'),
        down: () => reorderSel('down'),
        back: () => reorderSel('back'),
        group: groupSel,
        del: delSel,
      }[a]?.());
    });

    const closeGridModal = () => $('gridRepeatModal')?.classList.add('hidden');
    on('closeGridRepeat', 'click', closeGridModal);
    on('cancelGridRepeat', 'click', closeGridModal);
    listen($('gridRepeatModal'), 'click', (e) => { if (e.target === $('gridRepeatModal')) closeGridModal(); });
    ['grCols', 'grRows', 'grGapX', 'grGapY', 'grOrder'].forEach((id) => {
      on(id, 'input', updateGridRepeatPreview);
      on(id, 'change', updateGridRepeatPreview);
    });
    on('gridRepeatForm', 'submit', (e) => { e.preventDefault(); applyGridRepeat(); });

    on('closePdfPreview', 'click', closePdfPreview);
    listen($('pdfPreviewModal'), 'click', (e) => { if (e.target === $('pdfPreviewModal')) closePdfPreview(); });
    on('btnRefreshPdfPreview', 'click', () => openPdfPreview(false));
    on('expEmbedProject', 'change', () => openPdfPreview(false));
    on('expFlatten', 'change', () => openPdfPreview(false));
    on('expQuality', 'change', () => openPdfPreview(false));
    on('btnSplitPdf', 'click', () => pdfExporter.splitPDF(getPreviewExportOptions()));
    on('btnDownloadPreviewPdf', 'click', () => { if (ctrlState.previewPdfBytes) pdfExporter.exportPDF(ctrlState.previewPdfBytes); });

    const closeFr = () => $('findReplaceModal')?.classList.add('hidden');
    on('closeFindReplace', 'click', closeFr);
    listen($('findReplaceModal'), 'click', (e) => { if (e.target === $('findReplaceModal')) closeFr(); });
    ['frFind', 'frCase', 'frIncludeFields'].forEach((id) => {
      on(id, 'input', () => { ctrlState.frIndex = -1; collectFindMatches(); });
      on(id, 'change', () => { ctrlState.frIndex = -1; collectFindMatches(); });
    });
    on('frBtnNext', 'click', () => { collectFindMatches(); if (ctrlState.frMatches.length) focusFindMatch(ctrlState.frIndex + 1); });
    on('frBtnReplace', 'click', () => {
      const findStr = $('frFind')?.value || '';
      const repStr = $('frReplace')?.value || '';
      if (!findStr) return;
      collectFindMatches();
      if (!ctrlState.frMatches.length) return;
      if (ctrlState.frIndex < 0 || ctrlState.frIndex >= ctrlState.frMatches.length) ctrlState.frIndex = 0;
      const m = ctrlState.frMatches[ctrlState.frIndex];
      const target = S.doc.pages[m.pageIdx]?.elements.find((e) => e.id === m.elId);
      if (!target || target.locked) return toast('Elemento bloqueado.', true);

      storage.snapshot();
      if (m.prop === 'tableCell') {
        const cell = target.cells?.[m.r]?.[m.c];
        if (cell) cell.text = replaceStringMatch(cell.text, findStr, repStr, Boolean($('frCase')?.checked));
      } else {
        const nextVal = replaceStringMatch(target[m.prop], findStr, repStr, Boolean($('frCase')?.checked));
        if (m.prop === 'text' && Array.isArray(target.runs) && App.richText) {
          App.richText.syncPlainTextToRuns(target, nextVal);
        } else {
          target[m.prop] = nextVal;
        }
      }
      render.renderAll();
      collectFindMatches();
      if (ctrlState.frMatches.length) focusFindMatch(ctrlState.frIndex);
      toast('Substituído!');
    });
    on('frBtnReplaceAll', 'click', () => {
      const findStr = $('frFind')?.value || '';
      const repStr = $('frReplace')?.value || '';
      if (!findStr) return;
      collectFindMatches();
      if (!ctrlState.frMatches.length) return;

      storage.snapshot();
      const matchCase = Boolean($('frCase')?.checked);
      let count = 0;
      for (const m of ctrlState.frMatches) {
        const el = S.doc.pages[m.pageIdx]?.elements.find((e) => e.id === m.elId);
        if (!el || el.locked) continue;
        if (m.prop === 'tableCell') {
          const cell = el.cells?.[m.r]?.[m.c];
          if (cell) cell.text = replaceStringMatch(cell.text, findStr, repStr, matchCase);
        } else {
          const nextVal = replaceStringMatch(el[m.prop], findStr, repStr, matchCase);
          if (m.prop === 'text' && Array.isArray(el.runs) && App.richText) {
            App.richText.syncPlainTextToRuns(el, nextVal);
          } else {
            el[m.prop] = nextVal;
          }
        }
        count++;
      }
      render.renderAll();
      collectFindMatches();
      toast(`${count} elemento(s) atualizado(s)!`);
    });

    const closeMm = () => $('mailMergeModal')?.classList.add('hidden');
    on('closeMailMerge', 'click', closeMm);
    on('mmCancelBtn', 'click', closeMm);
    listen($('mailMergeModal'), 'click', (e) => { if (e.target === $('mailMergeModal')) closeMm(); });

    on('mmDrop', 'click', () => $('inCsv')?.click());
    on('mmDrop', 'keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('inCsv')?.click(); } });
    listen($('mmDrop'), 'dragover', (e) => { e.preventDefault(); $('mmDrop').classList.add('over'); });
    listen($('mmDrop'), 'dragleave', () => $('mmDrop').classList.remove('over'));
    listen($('mmDrop'), 'drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      $('mmDrop').classList.remove('over');
      $('fileDropOverlay')?.classList.add('hidden');
      const f = e.dataTransfer?.files?.[0];
      if (f) loadCsvFile(f);
    });

    on('mmDownloadTpl', 'click', () => {
      const csvText = App.csv.buildTemplateCSV();
      const url = URL.createObjectURL(new Blob([csvText], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(S.doc.title || 'modelo').replace(/[^a-zA-Z0-9_-]/g, '_')}_modelo.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast('Planilha CSV modelo baixada!');
    });

    listen($('mmColsChips'), 'click', (e) => {
      const col = e.target.closest('[data-mm-col]')?.dataset.mmCol;
      if (!col) return;
      const token = `{{${col}}}`;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(token).catch(() => {});
      }
      toast(`Copiado: ${token}`);
    });

    on('mmLivePreview', 'change', (e) => {
      if (!S.csvMerge.rows.length) return;
      S.csvMerge.previewRowIdx = e.target.checked ? Math.max(0, S.csvMerge.previewRowIdx) : -1;
      render.renderAll();
      renderMailMergeModal();
    });
    on('mmPrevRow', 'click', () => stepMailMergePreview(-1));
    on('mmNextRow', 'click', () => stepMailMergePreview(1));
    listen($('mmTableWrap'), 'click', (e) => {
      const tr = e.target.closest('tr[data-mm-row]');
      if (!tr) return;
      S.csvMerge.previewRowIdx = Number(tr.dataset.mmRow) || 0;
      render.renderAll();
      renderMailMergeModal();
    });

    on('mmOutputMode', 'change', () => renderMailMergeModal());

    on('mmClearBtn', 'click', () => {
      S.csvMerge = { filename: '', headers: [], rows: [], delimiter: ',', previewRowIdx: -1 };
      render.renderAll();
      renderMailMergeModal();
      toast('CSV removido.');
    });

    on('mmGenerateBtn', 'click', async () => {
      const mm = S.csvMerge;
      if (!mm.rows.length) return;

      const parsedRange = utils.parsePageRange($('mmRowRange')?.value || '', mm.rows.length);
      if (!parsedRange.ok) return toast(parsedRange.error, true);

      const targetRows = parsedRange.indices.map((i) => mm.rows[i]);
      const mode = $('mmOutputMode')?.value || 'single';
      const flatten = $('mmFlatten') ? $('mmFlatten').checked : true;
      const namePattern = $('mmNamePattern')?.value || '{{title}}_{{row}}';

      const progWrap = $('mmProgressWrap');
      const progBar = $('mmProgressBar');
      const progTxt = $('mmProgressText');
      const progPct = $('mmProgressPct');
      const genBtn = $('mmGenerateBtn');

      progWrap?.classList.remove('hidden');
      if (genBtn) genBtn.disabled = true;

      try {
        await pdfExporter.exportMailMerge(targetRows, {
          mode,
          flatten,
          namePattern,
          onProgress: (done, total) => {
            const pct = total ? Math.round((done / total) * 100) : 100;
            if (progBar) progBar.style.width = `${pct}%`;
            if (progPct) progPct.textContent = `${pct}%`;
            if (progTxt) progTxt.textContent = `Processando registro ${Math.min(done + 1, total)} de ${total}...`;
          },
        });
        if (progTxt) progTxt.textContent = `Concluído! ${targetRows.length} registro(s) exportado(s).`;
      } finally {
        if (genBtn) genBtn.disabled = false;
      }
    });



    // Topbar e Modal: Meus Documentos (Navegador + Salvamento Contínuo no PC)
    on('btnMyDocs', 'click', () => App.docsManager?.openDocsModal?.());
    on('btnSaveStatusOpenDocs', 'click', () => App.docsManager?.openDocsModal?.());

    const closeDocsModal = () => $('docsModal')?.classList.add('hidden');
    on('closeDocsModal', 'click', closeDocsModal);
    on('btnCloseDocsFt', 'click', closeDocsModal);
    listen($('docsModal'), 'click', (e) => { if (e.target === $('docsModal')) closeDocsModal(); });
    on('docsSearch', 'input', () => App.docsManager?.renderLocalDocsList?.());
    on('btnDocsNew', 'click', () => App.docsManager?.createNewDocInLibrary?.());
    on('btnLinkLocalFile', 'click', () => App.docsManager?.linkSaveLocalFile?.());
    on('btnOpenLocalFile', 'click', () => App.docsManager?.openLinkedLocalFile?.());
    on('btnUnlinkLocalFile', 'click', () => App.docsManager?.unlinkLocalFile?.());

    listen($('localDocsList'), 'click', (e) => {
      const dupId = e.target.closest('[data-doc-dup]')?.dataset.docDup;
      if (dupId) return App.docsManager?.duplicateLocalDoc?.(dupId);
      const delId = e.target.closest('[data-doc-del]')?.dataset.docDel;
      if (delId) return App.docsManager?.deleteLocalDoc?.(delId);
      const openId = e.target.closest('[data-doc-open]')?.dataset.docOpen;
      if (openId) App.docsManager?.openLocalDoc?.(openId);
    });

    // Modal: Exportar Páginas como Imagens (PNG / JPEG)
    const closeExportImages = () => $('exportImagesModal')?.classList.add('hidden');
    on('closeExportImages', 'click', closeExportImages);
    on('btnCancelExportImages', 'click', closeExportImages);
    listen($('exportImagesModal'), 'click', (e) => { if (e.target === $('exportImagesModal')) closeExportImages(); });
    on('btnOpenExportImagesFromPreview', 'click', () => {
      closePdfPreview();
      openExportImagesModal();
    });
    on('imgExpFormat', 'change', (e) => {
      $('wrapImgExpQuality')?.classList.toggle('hidden', e.target.value !== 'jpeg');
    });
    on('imgExpScope', 'change', (e) => {
      $('wrapImgExpRange')?.classList.toggle('hidden', e.target.value !== 'range');
    });
    on('imgExpQuality', 'input', (e) => {
      if ($('valImgExpQuality')) $('valImgExpQuality').textContent = `${e.target.value}%`;
    });
    on('btnRunExportImages', 'click', async () => {
      const format = $('imgExpFormat')?.value || 'png';
      const scale = Number($('imgExpScale')?.value) || 2;
      const scope = $('imgExpScope')?.value || 'current';
      const jpegQuality = (Number($('imgExpQuality')?.value) || 92) / 100;
      const pageRange =
        scope === 'current'
          ? String(S.pageIdx + 1)
          : scope === 'range'
            ? ($('imgExpRange')?.value || '')
            : '';

      const progWrap = $('imgExpProgressWrap');
      const progBar = $('imgExpProgressBar');
      const progTxt = $('imgExpProgressText');
      const progPct = $('imgExpProgressPct');
      const btn = $('btnRunExportImages');

      progWrap?.classList.remove('hidden');
      if (progBar) progBar.style.width = '5%';
      if (progPct) progPct.textContent = '5%';
      if (progTxt) progTxt.textContent = 'Iniciando exportação...';
      if (btn) btn.disabled = true;

      try {
        await pdfExporter.exportImages({
          format,
          scale,
          jpegQuality,
          pageRange,
          onProgress: (label, pct) => {
            if (progTxt) progTxt.textContent = label;
            if (progPct) progPct.textContent = `${pct}%`;
            if (progBar) progBar.style.width = `${pct}%`;
          },
        });
      } catch (err) {
        console.error(err);
        toast(`Erro ao exportar imagens: ${err.message}`, true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    // Modal: Mesclar Múltiplos PDFs (Adobe Acrobat)
    const closeMergePdfModal = () => $('mergePdfModal')?.classList.add('hidden');
    on('closeMergePdf', 'click', closeMergePdfModal);
    on('btnMergePdfClose', 'click', closeMergePdfModal);
    listen($('mergePdfModal'), 'click', (e) => { if (e.target === $('mergePdfModal')) closeMergePdfModal(); });
    on('mergePdfDrop', 'click', () => $('inMergePdfs')?.click());
    on('mergePdfDrop', 'keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('inMergePdfs')?.click(); } });
    listen($('mergePdfDrop'), 'dragover', (e) => { e.preventDefault(); $('mergePdfDrop').classList.add('over'); });
    listen($('mergePdfDrop'), 'dragleave', () => $('mergePdfDrop').classList.remove('over'));
    listen($('mergePdfDrop'), 'drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      $('mergePdfDrop').classList.remove('over');
      $('fileDropOverlay')?.classList.add('hidden');
      if (e.dataTransfer?.files?.length) addFilesToMergeQueue(e.dataTransfer.files);
    });
    listen($('mergePdfList'), 'click', (e) => {
      const up = e.target.closest('[data-mp-up]')?.dataset.mpUp;
      if (up !== undefined) {
        const i = Number(up);
        if (i > 0) { [ctrlState.mergePdfQueue[i - 1], ctrlState.mergePdfQueue[i]] = [ctrlState.mergePdfQueue[i], ctrlState.mergePdfQueue[i - 1]]; renderMergePdfList(); }
        return;
      }
      const dn = e.target.closest('[data-mp-down]')?.dataset.mpDown;
      if (dn !== undefined) {
        const i = Number(dn);
        if (i < ctrlState.mergePdfQueue.length - 1) { [ctrlState.mergePdfQueue[i + 1], ctrlState.mergePdfQueue[i]] = [ctrlState.mergePdfQueue[i], ctrlState.mergePdfQueue[i + 1]]; renderMergePdfList(); }
        return;
      }
      const rm = e.target.closest('[data-mp-rm]')?.dataset.mpRm;
      if (rm !== undefined) {
        ctrlState.mergePdfQueue.splice(Number(rm), 1);
        renderMergePdfList();
      }
    });
    listen($('mergePdfList'), 'input', (e) => {
      const idx = e.target.dataset?.mpRange;
      if (idx !== undefined && ctrlState.mergePdfQueue[Number(idx)]) {
        ctrlState.mergePdfQueue[Number(idx)].range = e.target.value;
      }
    });
    on('btnMergePdfClear', 'click', () => {
      ctrlState.mergePdfQueue = [];
      renderMergePdfList();
      toast('Fila de PDFs limpa.');
    });
    on('btnMergePdfDownload', 'click', () => runMergePdfs(false));
    on('btnMergePdfImport', 'click', () => runMergePdfs(true));

    const closeOcrModal = () => $('pdfOcrModal')?.classList.add('hidden');
    on('closePdfOcr', 'click', closeOcrModal);
    on('btnClosePdfOcrFt', 'click', closeOcrModal);
    listen($('pdfOcrModal'), 'click', (e) => { if (e.target === $('pdfOcrModal')) closeOcrModal(); });

    on('btnOcrLensArea', 'click', () => {
      closeOcrModal();
      setTool('ocrarea');
      toast('Lens OCR ativo: arraste um retângulo sobre o texto na folha!');
    });

    on('ocrEngine', 'change', (e) => {
      S.prefs.ocrEngine = e.target.value;
      syncOcrEngineUI();
      storage.scheduleSave();
    });

    on('ocrLang', 'change', (e) => {
      S.prefs.ocrLang = e.target.value;
      storage.scheduleSave();
    });

    on('ocrPreprocess', 'change', (e) => {
      S.prefs.ocrPreprocess = e.target.value;
      storage.scheduleSave();
    });

    on('ocrTarget', 'change', () => {
      const val = $('ocrTarget')?.value || 'page';
      $('wrapOcrBatchRange')?.classList.toggle('hidden', val !== 'batch');
      if (val === 'batch' && $('ocrInsertMode') && ($('ocrInsertMode').value === 'lens' || $('ocrInsertMode').value === 'single')) {
        $('ocrInsertMode').value = 'overlay';
      }
      if ($('ocrTargetBadge')) {
        $('ocrTargetBadge').textContent =
          val === 'image'
            ? 'Imagem selecionada'
            : val === 'batch'
              ? `Lote (${S.doc.pages.length} pág.)`
              : `Página ${S.pageIdx + 1}`;
      }
    });

    on('btnPdfInteractiveEdit', 'click', async () => {
      closeOcrModal();
      await App.pdfOcr?.startInteractivePdfTextEdit?.();
    });

    on('btnPdfConvertPage', 'click', async () => {
      closeOcrModal();
      await App.pdfOcr?.convertNativePageInteractiveOrDirect?.(false);
    });

    on('btnPdfConvertAllPages', 'click', async () => {
      closeOcrModal();
      await App.pdfOcr?.convertNativePageInteractiveOrDirect?.(true);
    });

    on('btnOcrCancel', 'click', () => {
      App.pdfOcr?.cancelOcr?.();
      toast('Cancelando OCR...');
    });

    on('btnOcrRun', 'click', async () => {
      const targetMode = $('ocrTarget')?.value || 'page';
      const engine = $('ocrEngine')?.value || S.prefs.ocrEngine || 'local';
      const lang = $('ocrLang')?.value || S.prefs.ocrLang || 'por';
      const preprocess = $('ocrPreprocess')?.value || S.prefs.ocrPreprocess || 'auto';
      const insertMode = $('ocrInsertMode')?.value || 'lens';

      const progWrap = $('ocrProgressWrap');
      const progBar = $('ocrProgressBar');
      const progTxt = $('ocrProgressText');
      const progPct = $('ocrProgressPct');
      const runBtn = $('btnOcrRun');
      const cancelBtn = $('btnOcrCancel');

      progWrap?.classList.remove('hidden');
      if (progBar) progBar.style.width = '5%';
      if (progPct) progPct.textContent = '5%';
      if (progTxt) progTxt.textContent = 'Preparando...';
      if (runBtn) runBtn.disabled = true;
      cancelBtn?.classList.remove('hidden');

      try {
        if (targetMode === 'batch') {
          const parsedRange = utils.parsePageRange($('ocrBatchRange')?.value || '', S.doc.pages.length);
          if (!parsedRange.ok) {
            toast(parsedRange.error, true);
            return;
          }
          const batchMode = insertMode === 'extract' ? 'extract' : 'overlay';
          const res = await App.pdfOcr.runBatchOcr({
            pageIndices: parsedRange.indices,
            engine,
            lang,
            preprocess,
            insertMode: batchMode,
            minConfidence: 30,
            onProgress: (label, pct) => {
              if (progTxt) progTxt.textContent = label;
              if (progPct) progPct.textContent = `${pct}%`;
              if (progBar) progBar.style.width = `${pct}%`;
            },
          });

          if (res.cancelled) {
            toast('OCR em lote cancelado.');
            return;
          }

          if ($('ocrResultText')) $('ocrResultText').value = res.text || '';
          $('ocrResultWrap')?.classList.toggle('hidden', !res.text);

          if (!res.text && !res.count) {
            toast('Nenhum texto legível encontrado nas páginas selecionadas.', true);
          } else if (batchMode === 'overlay') {
            toast(`OCR em lote concluído! ${res.count} caixa(s) editável(is) em ${res.pagesProcessed} página(s).`);
            if (res.count > 0) closeOcrModal();
          } else {
            toast(`OCR em lote concluído! Texto de ${res.pagesProcessed} página(s) pronto para copiar.`);
          }
          return;
        }

        const res = await App.pdfOcr.runOcr({
          targetMode,
          engine,
          lang,
          preprocess,
          insertMode,
          minConfidence: 30,
          onProgress: (label, pct) => {
            if (progTxt) progTxt.textContent = label;
            if (progPct) progPct.textContent = `${pct}%`;
            if (progBar) progBar.style.width = `${pct}%`;
          },
        });

        if (res.cancelled) {
          toast('OCR cancelado.');
          return;
        }

        if ($('ocrResultText')) $('ocrResultText').value = res.text || '';
        $('ocrResultWrap')?.classList.toggle('hidden', !res.text);

        if (!res.text) {
          toast('Nenhum texto legível foi reconhecido. Tente recortar só a área do texto (Lens OCR) ou trocar o filtro.', true);
        } else if (insertMode === 'lens') {
          toast(`OCR concluído! ${res.count} bloco(s) destacados na folha — clique em qualquer um para editar.`);
          if (res.count > 0) closeOcrModal();
        } else if (insertMode === 'overlay') {
          toast(`OCR concluído! ${res.count} caixa(s) editável(is) criada(s) sobre a imagem.`);
          if (res.count > 0) closeOcrModal();
        } else if (insertMode === 'single') {
          toast('OCR concluído! Caixa de texto inserida na folha.');
          closeOcrModal();
        } else {
          toast('OCR concluído! Texto pronto para copiar.');
        }
      } catch (err) {
        console.error(err);
        toast(`Erro no OCR: ${err.message}`, true);
      } finally {
        if (runBtn) runBtn.disabled = false;
        cancelBtn?.classList.add('hidden');
      }
    });

    on('btnOcrCopyText', 'click', () => {
      const txt = $('ocrResultText')?.value || '';
      if (!txt) return;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(txt).then(
          () => toast('Texto copiado!'),
          () => toast('Selecione e pressione Ctrl+C para copiar.')
        );
      } else {
        $('ocrResultText')?.select();
        toast('Selecione e pressione Ctrl+C para copiar.');
      }
    });

    on('btnOcrInsertBox', 'click', () => {
      const txt = ($('ocrResultText')?.value || '').trim();
      if (!txt) return;
      storage.snapshot();
      const p = pg();
      const w = Math.min(340, p.w - 40);
      const el = model.createEl('text', {
        x: Math.max(20, (p.w - w) / 2),
        y: 40,
        w,
        h: clamp(txt.split('\n').length * 16 + 20, 48, p.h - 80),
        text: txt,
        fontSize: 11,
        fill: '#ffffff',
        fillTransparent: false,
        stroke: '#cbd5e1',
        strokeTransparent: false,
        strokeWidth: 0.75,
      });
      p.elements.push(el);
      S.sel = [el.id];
      closeOcrModal();
      render.renderAll();
      toast('Texto OCR inserido na folha!');
    });

    on('btnFonts', 'click', () => { render.commitActiveControl(); render.closeInline(); fonts.renderFontsModal(); $('fontsModal')?.classList.remove('hidden'); });
    on('btnFontsToolbar', 'click', () => { render.commitActiveControl(); render.closeInline(); fonts.renderFontsModal(); $('fontsModal')?.classList.remove('hidden'); });
    on('closeFonts', 'click', () => $('fontsModal')?.classList.add('hidden'));
    listen($('fontsModal'), 'click', (e) => { if (e.target === $('fontsModal')) $('fontsModal').classList.add('hidden'); });
    on('fontDrop', 'click', () => $('inFont')?.click());
    on('fontDrop', 'keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('inFont')?.click(); } });
    on('inFont', 'change', (e) => { fonts.importLocalFonts(e.target.files); e.target.value = ''; });
    listen($('fontDrop'), 'dragover', (e) => { e.preventDefault(); $('fontDrop').classList.add('over'); });
    listen($('fontDrop'), 'dragleave', () => $('fontDrop').classList.remove('over'));
    listen($('fontDrop'), 'drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      $('fontDrop').classList.remove('over');
      $('fileDropOverlay')?.classList.add('hidden');
      fonts.importLocalFonts(e.dataTransfer.files);
    });
    on('gfAddBtn', 'click', () => { fonts.addGoogleFont($('gfInput').value); $('gfInput').value = ''; });
    on('gfInput', 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fonts.addGoogleFont($('gfInput').value); $('gfInput').value = ''; } });
    listen($('gfChips'), 'click', (e) => { if (e.target.dataset.gfChip) fonts.addGoogleFont(e.target.dataset.gfChip); });
    listen($('fontsList'), 'click', (e) => {
      const rmLocal = e.target.closest('[data-rm-local]')?.dataset.rmLocal;
      if (rmLocal) return fonts.removeLocalFont(rmLocal);
      const rmGf = e.target.closest('[data-rm-gf]')?.dataset.rmGf;
      if (rmGf) fonts.removeGoogleFont(rmGf);
    });
    on('btnReplaceFont', 'click', () => {
      const from = $('repFrom').value;
      const to = $('repTo').value;
      if (!from || !to || from === to) return;
      storage.snapshot();
      fonts.loadGoogleFontCss(to);
      S.doc.pages.forEach((p) =>
        p.elements.forEach((el) => {
          if (el.fontFamily === from) el.fontFamily = to;
          if (el.fieldFont === from) el.fieldFont = to;
        })
      );
      render.renderAll();
      toast(`Fonte "${from}" substituída por "${to}"!`);
    });

    const cfgMap = [
      ['cfgDark', 'darkMode'],
      ['cfgGrid', 'showGrid'],
      ['cfgSnap', 'snapGrid'],
      ['cfgGuides', 'smartGuides'],
      ['cfgRulers', 'showRulers'],
      ['cfgMargins', 'showMargins'],
      ['cfgBadges', 'showBadges'],
      ['cfgAdobeNoHl', 'adobeNoHighlight'],
      ['cfgEmbedEditable', 'embedEditableProject'],
    ];

    on('btnSettings', 'click', () => {
      render.commitActiveControl();
      render.closeInline();
      cfgMap.forEach(([id, k]) => { if ($(id)) $(id).checked = S.prefs[k]; });
      if ($('cfgDefaultFieldMode')) $('cfgDefaultFieldMode').value = S.prefs.defaultFieldMode || 'auto';
      $('settingsModal')?.classList.remove('hidden');
    });
    on('closeSettings', 'click', () => $('settingsModal')?.classList.add('hidden'));
    listen($('settingsModal'), 'click', (e) => { if (e.target === $('settingsModal')) $('settingsModal').classList.add('hidden'); });
    cfgMap.forEach(([id, k]) =>
      on(id, 'change', (e) => {
        S.prefs[k] = e.target.checked;
        if (k === 'darkMode') syncSiteThemeStorage();
        render.renderAll();
        storage.scheduleSave();
      })
    );
    on('cfgDefaultFieldMode', 'change', (e) => { S.prefs.defaultFieldMode = e.target.value; storage.scheduleSave(); });

    on('btnClearCache', 'click', async () => {
      const ok = await confirmDialog({
        title: 'Limpar todo o cache local?',
        message: 'Isso apagará o documento salvo automaticamente, todas as imagens/PDFs em cache e as fontes locais/Google Fonts armazenadas no navegador.',
        okText: 'Limpar tudo',
        danger: true,
      });
      if (!ok) return;

      await storage.clearAllCache();
      S.prefs.darkMode = document.documentElement.dataset.theme === 'dark';
      $('settingsModal')?.classList.add('hidden');
      fonts.refreshFontSelects();
      render.renderAll();
      fitZoom();
      toast('Cache local, imagens e fontes limpos!');
    });
  }

  function bindFileDropAndPasteEvents(signal) {
    const evOpts = signal ? { signal } : undefined;
    const overlay = $('fileDropOverlay');
    let dragDepth = 0;
    const isFileDrag = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');

    window.addEventListener('dragenter', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      dragDepth++;
      overlay?.classList.remove('hidden');
    }, evOpts);

    window.addEventListener('dragover', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    }, evOpts);

    window.addEventListener('dragleave', (e) => {
      if (!isFileDrag(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) overlay?.classList.add('hidden');
    }, evOpts);

    window.addEventListener('blur', () => {
      dragDepth = 0;
      overlay?.classList.add('hidden');
      ctrlState.preferInternalPaste = false;
    }, evOpts);

    window.addEventListener('drop', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      dragDepth = 0;
      overlay?.classList.add('hidden');

      const files = Array.from(e.dataTransfer?.files || []);
      if (!files.length) return;

      const pdfFiles = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
      const csvFile = files.find((f) => /\.csv$/i.test(f.name) || f.type === 'text/csv');
      const jsonFile = files.find((f) => /\.json$/i.test(f.name) || f.type === 'application/json');
      const fontFiles = files.filter((f) => /\.(ttf|otf|woff)$/i.test(f.name));
      const imgFiles = files.filter((f) => /^image\/(png|jpe?g|webp|gif)$/i.test(f.type) || /\.(png|jpe?g|webp|gif)$/i.test(f.name));

      if (pdfFiles.length > 1) {
        openMergePdfModal();
        addFilesToMergeQueue(pdfFiles);
      } else if (pdfFiles.length === 1) {
        importPdfFile(pdfFiles[0]);
      }
      if (csvFile) loadCsvFile(csvFile);
      if (jsonFile) {
        const reader = new FileReader();
        reader.onload = () => loadProjectJsonText(reader.result);
        reader.readAsText(jsonFile);
      }
      if (fontFiles.length) fonts.importLocalFonts(fontFiles);
      if (imgFiles.length) {
        const droppedOnStage = Boolean(e.target?.closest?.('#viewportWrap'));
        const dropPt = droppedOnStage ? pointer.clientToPt(e) : null;
        insertImageFiles(imgFiles, dropPt);
      }

      if (!pdfFiles.length && !csvFile && !jsonFile && !fontFiles.length && !imgFiles.length) {
        toast('Solte PDF (.pdf), imagens (.png/.jpg/.webp), projetos (.json) ou fontes (.ttf/.otf/.woff).', true);
      }
    }, evOpts);

    const isEditingField = () => Boolean(document.activeElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) || document.activeElement.isContentEditable));
    const hasOpenModal = () =>
      S.present.active ||
      !$('confirmModal')?.classList.contains('hidden') ||
      !$('fontsModal')?.classList.contains('hidden') ||
      !$('settingsModal')?.classList.contains('hidden') ||
      !$('gridRepeatModal')?.classList.contains('hidden') ||
      !$('pdfPreviewModal')?.classList.contains('hidden') ||
      !$('findReplaceModal')?.classList.contains('hidden') ||
      !$('mailMergeModal')?.classList.contains('hidden') ||
      !$('pdfOcrModal')?.classList.contains('hidden') ||
      !$('shortcutsModal')?.classList.contains('hidden') ||
      !$('layersModal')?.classList.contains('hidden') ||
      !$('templatesModal')?.classList.contains('hidden') ||
      !$('mergePdfModal')?.classList.contains('hidden') ||
      !$('docsModal')?.classList.contains('hidden') ||
      !$('exportImagesModal')?.classList.contains('hidden');

    window.addEventListener('copy', (e) => {
      if (isEditingField() || hasOpenModal() || !S.sel.length) return;
      e.preventDefault();
      try { e.clipboardData?.setData('text/plain', ''); } catch {}
      copySel();
    }, evOpts);

    window.addEventListener('cut', (e) => {
      if (isEditingField() || hasOpenModal() || !S.sel.length) return;
      e.preventDefault();
      try { e.clipboardData?.setData('text/plain', ''); } catch {}
      copySel();
      delSel();
    }, evOpts);

    window.addEventListener('paste', (e) => {
      if (isEditingField() || hasOpenModal()) return;

      const imageFiles = [];
      for (const item of Array.from(e.clipboardData?.items || [])) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }

      if (!ctrlState.preferInternalPaste && imageFiles.length) { e.preventDefault(); insertImageFiles(imageFiles); }
      else if (S.clipboard.length) { e.preventDefault(); pasteSel(); }
      else if (imageFiles.length) { e.preventDefault(); insertImageFiles(imageFiles); }
    }, evOpts);
  }

  function bindKeyboardAndResizeEvents(signal) {
    const evOpts = signal ? { signal } : undefined;

    window.addEventListener('keydown', (e) => {
      if (S.present.active) {
        App.presentation?.handleKeyDown?.(e);
        return;
      }

      if (e.key === 'F5') {
        e.preventDefault();
        App.presentation?.start?.();
        return;
      }

      if (!$('confirmModal')?.classList.contains('hidden')) return;

      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();

      if (ctrl && k === 's') { e.preventDefault(); handleCtrlSave(); return; }
      if (ctrl && k === 'h') { e.preventDefault(); openFindReplaceModal(); return; }

      if (document.activeElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) || document.activeElement.isContentEditable)) return;

      if (e.key === 'Alt' && !S.altDown) {
        S.altDown = true;
        render.renderMeasures?.(S.hoverId);
      }

      if (ctrl && e.altKey && k === 'c') { e.preventDefault(); copyFormatStyle(); return; }
      if (ctrl && e.altKey && k === 'v') { e.preventDefault(); pasteFormatStyle(); return; }
      if (!ctrl && e.altKey && k === 'f') { e.preventDefault(); toggleSidebar('inspectorSidebar', 'btnToggleInspector'); return; }

      if (e.code === 'Space') {
        e.preventDefault();
        S.spaceDown = true;
        $('viewport')?.classList.add('pan-mode');
        return;
      }

      const modalOpen =
        !$('fontsModal')?.classList.contains('hidden') ||
        !$('settingsModal')?.classList.contains('hidden') ||
        !$('gridRepeatModal')?.classList.contains('hidden') ||
        !$('pdfPreviewModal')?.classList.contains('hidden') ||
        !$('findReplaceModal')?.classList.contains('hidden') ||
        !$('mailMergeModal')?.classList.contains('hidden') ||
        !$('pdfOcrModal')?.classList.contains('hidden') ||
        !$('shortcutsModal')?.classList.contains('hidden') ||
      !$('layersModal')?.classList.contains('hidden') ||
      !$('templatesModal')?.classList.contains('hidden') ||
      !$('mergePdfModal')?.classList.contains('hidden') ||
      !$('docsModal')?.classList.contains('hidden') ||
      !$('exportImagesModal')?.classList.contains('hidden');

      if (e.key === 'Tab' && !ctrl && !e.altKey && !modalOpen) {
        e.preventDefault();
        toggleFocusPanels();
        return;
      }

      if (ctrl && k === 'o') { e.preventDefault(); render.commitActiveControl(); render.closeInline(); $('inJson')?.click(); }
      else if (ctrl && k === '0') { e.preventDefault(); fitZoom(); }
      else if (ctrl && (e.key === '+' || e.key === '=')) { e.preventDefault(); stepZoom(1); }
      else if (ctrl && e.key === '-') { e.preventDefault(); stepZoom(-1); }
      else if (ctrl && k === 'z') { e.preventDefault(); e.shiftKey ? storage.redo() : storage.undo(); }
      else if (ctrl && k === 'y') { e.preventDefault(); storage.redo(); }
      else if (ctrl && k === 'd') { e.preventDefault(); dupSel(); }
      else if (ctrl && k === 'g') { e.preventDefault(); e.shiftKey ? ungroupSel() : groupSel(); }
      else if (ctrl && k === 'a') {
        e.preventDefault();
        S.sel = pg().elements.filter((x) => !x.locked && x.visible !== false).map((x) => x.id);
        render.renderSelection();
        render.syncInspector(true);
        render.renderLayers();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (S.sel.length) { e.preventDefault(); delSel(); }
      } else if (e.key === 'Enter' || e.key === 'F2') {
        if (S.sel.length === 1 && !modalOpen) { e.preventDefault(); render.openInline(S.sel[0]); }
      } else if (e.key === 'Escape') {
        if (S.pageGridView) {
          togglePageGridView(false);
          return;
        }
        if (S.cropId) {
          S.cropId = null;
          render.renderStage();
          render.syncInspector(true);
          return;
        }
        if (S.pdfTextEdit?.active) {
          App.pdfOcr?.stopInteractivePdfTextEdit?.(false);
          return;
        }
        S.formatPainter = null;
        S.sel = [];
        S.tableSel = null;
        setTool('select');
        render.hidePopovers();
        $('fontsModal')?.classList.add('hidden');
        $('settingsModal')?.classList.add('hidden');
        $('gridRepeatModal')?.classList.add('hidden');
        $('findReplaceModal')?.classList.add('hidden');
        $('mailMergeModal')?.classList.add('hidden');
        $('pdfOcrModal')?.classList.add('hidden');
        $('shortcutsModal')?.classList.add('hidden');
        $('layersModal')?.classList.add('hidden');
        $('templatesModal')?.classList.add('hidden');
        $('mergePdfModal')?.classList.add('hidden');
        $('docsModal')?.classList.add('hidden');
        $('exportImagesModal')?.classList.add('hidden');
        $('ocrScanBox')?.classList.add('hidden');
        S.textSelection = null;
        closePdfPreview();
        render.syncToolbarPrefs();
        render.renderSelection();
        render.syncInspector(true);
        render.renderLayers();
      } else if (k === 'v') {
        setTool('select');
      } else if (k === 'h') {
        setTool('pan');
      } else if (k === 't') {
        setTool('text');
      } else if (k === 'l') {
        setTool('connector');
      } else if (k === 'o') {
        setTool('ocrarea');
        toast('Lens OCR: arraste um retângulo sobre qualquer texto na folha.');
      } else if (e.key === '?') {
        e.preventDefault();
        $('shortcutsModal')?.classList.toggle('hidden');
      } else if (ctrl && S.sel.length && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        if (e.key === 'ArrowUp') reorderSel(e.shiftKey ? 'front' : 'up');
        else reorderSel(e.shiftKey ? 'back' : 'down');
      } else if (S.sel.length && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const st = (e.shiftKey ? 5 : 0.5) * CONST.MM_TO_PT;
        const dx = e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0;
        const dy = e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0;
        render.mutateSel(
          (el) => {
            if (el.type === 'connector') {
              App.connector.moveBy(el, dx, dy);
              el.startAnchor = null;
              el.endAnchor = null;
            } else {
              el.x += dx;
              el.y += dy;
            }
          },
          false,
          { fast: true }
        );
        App.connector?.syncAll?.(pg()).forEach((c) => render.updateElDom(c, true));
      }
    }, evOpts);

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        S.spaceDown = false;
        $('viewport')?.classList.toggle('pan-mode', S.tool === 'pan');
      }
      if (e.key === 'Alt') {
        S.altDown = false;
        render.renderMeasures?.(null);
      }
    }, evOpts);

    window.addEventListener('resize', () => {
      render.renderRulers();
      render.syncToolbarScrollButtons?.();
      if (S.present.active) App.presentation?.renderSlide?.(0);
    }, evOpts);

    if (window.ResizeObserver && $('viewport')?.parentElement) {
      ctrlState.mountResizeObserver = new ResizeObserver(render.renderRulers);
      ctrlState.mountResizeObserver.observe($('viewport').parentElement);
    }
  }

  function initModalFocusTrap(signal) {
    const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const openStack = [];
    const openerByModal = new WeakMap();

    const getVisibleFocusables = (modalBg) =>
      Array.from(modalBg.querySelectorAll(FOCUSABLE)).filter((el) => {
        if (el.closest('.hidden')) return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 || rect.height > 0;
      });

    const handleModalToggle = (modalBg) => {
      const isOpen = !modalBg.classList.contains('hidden');
      const idx = openStack.indexOf(modalBg);

      if (isOpen && idx === -1) {
        const active = document.activeElement;
        if (active && active !== document.body && !modalBg.contains(active)) {
          openerByModal.set(modalBg, active);
        }
        openStack.push(modalBg);
        requestAnimationFrame(() => {
          if (modalBg.classList.contains('hidden')) return;
          if (!modalBg.contains(document.activeElement)) {
            const items = getVisibleFocusables(modalBg);
            items[0]?.focus?.();
          }
        });
      } else if (!isOpen && idx !== -1) {
        openStack.splice(idx, 1);
        const opener = openerByModal.get(modalBg);
        openerByModal.delete(modalBg);
        if (openStack.length === 0 && opener && document.contains(opener)) {
          requestAnimationFrame(() => opener.focus?.());
        }
      }
    };

    const modals = Array.from(document.querySelectorAll('#slidepdfRoot .modal-bg'));
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'attributes' && m.attributeName === 'class') {
          handleModalToggle(m.target);
        }
      }
    });

    modals.forEach((m) => observer.observe(m, { attributes: true, attributeFilter: ['class'] }));

    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || !openStack.length) return;
      const topModal = openStack[openStack.length - 1];
      if (!topModal || topModal.classList.contains('hidden')) return;

      const items = getVisibleFocusables(topModal);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first || !topModal.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !topModal.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    }, { capture: true, signal });

    signal.addEventListener('abort', () => {
      observer.disconnect();
      openStack.length = 0;
    });
  }

  App._mod['controllers/bindings-overlays'] = {
    bindModalsAndContextEvents,
    bindFileDropAndPasteEvents,
    bindKeyboardAndResizeEvents,
    initModalFocusTrap,
  };
})();
