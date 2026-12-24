(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { ctrlState } = App._mod['controllers/ctrl-state'];
  const { fitZoom, setTool } = App._mod['controllers/selection-actions'];
  const { renderThemePresetsUI } = App._mod['controllers/text-and-tools'];
  const { CONST, S, pg, selEls, utils, model, storage, fonts, render, pdfExporter } = App;
  const { $, clamp, uid, toast, confirmDialog } = utils;

  function openExportImagesModal() {
    render.commitActiveControl();
    render.closeInline();
    render.hidePopovers();
    $('imgExpProgressWrap')?.classList.add('hidden');
    const fmt = $('imgExpFormat')?.value || 'png';
    $('wrapImgExpQuality')?.classList.toggle('hidden', fmt !== 'jpeg');
    const scope = $('imgExpScope')?.value || 'current';
    $('wrapImgExpRange')?.classList.toggle('hidden', scope !== 'range');
    $('exportImagesModal')?.classList.remove('hidden');
  }

  async function handleCtrlSave() {
    render.commitActiveControl();
    render.closeInline();
    if (S.syncMode === 'local-file') {
      const handled = await App.docsManager?.saveNowActiveTarget?.();
      if (handled) return;
    }
    saveProjectJson();
  }

  function saveProjectJson() {
    render.commitActiveControl();
    render.closeInline();
    const payload = storage.buildExportPayload();
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(S.doc.title || 'projeto').replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('Projeto salvo!');
  }

  function loadProjectJsonText(rawText) {
    try {
      const parsed = JSON.parse(rawText);
      storage.snapshot();
      S.doc = model.normalizeDoc(parsed);

      if (Array.isArray(parsed.googleFonts)) {
        S.prefs.googleFonts = Array.from(new Set([...(S.prefs.googleFonts || []), ...parsed.googleFonts]));
      }

      const loadIfCustom = (fm) => {
        if (fm && !CONST.STD_FONTS.includes(fm) && !S.localFonts[fm] && !CONST.COMM_ALTS[fm.toLowerCase()]) {
          if (!S.prefs.googleFonts.includes(fm)) S.prefs.googleFonts.push(fm);
          fonts.loadGoogleFontCss(fm);
        }
      };

      loadIfCustom(S.doc.theme?.titleFont);
      loadIfCustom(S.doc.theme?.bodyFont);
      S.doc.pages.forEach((p) =>
        p.elements.forEach((el) => [el.fontFamily, el.fieldFont].forEach(loadIfCustom))
      );

      S.pageIdx = 0;
      S.sel = [];
      S.cropId = null;
      storage.pruneUnusedRamAssets?.(S.doc);
      App.pdfOcr?.clearCanvasCache?.();
      fonts.refreshFontSelects();
      renderThemePresetsUI();
      App.docsManager?.syncHeaderUI?.();
      render.renderAll();
      fitZoom();
      storage.scheduleSave();
      toast('Projeto carregado!');
    } catch {
      toast('Arquivo JSON inválido ou corrompido.', true);
    }
  }

  function readImageFile(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const assetId = model.registerAsset(reader.result);
        if (!assetId) return resolve(null);

        const im = new Image();
        im.onload = () => resolve({
          assetId,
          natW: im.naturalWidth || im.width || 140,
          natH: im.naturalHeight || im.height || 100,
        });
        im.onerror = () => resolve(null);
        im.src = model.resolveAsset(assetId);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  }

  async function insertImageFiles(files, dropPoint = null) {
    const loaded = [];
    for (const file of Array.from(files || [])) {
      const item = await readImageFile(file);
      if (item) loaded.push(item);
    }

    if (!loaded.length) return toast('Formato de imagem não suportado (use PNG, JPG ou WEBP).', true);

    render.commitActiveControl();
    render.closeInline();
    storage.snapshot();

    const p = pg();
    const createdIds = [];

    loaded.forEach((item, index) => {
      const maxW = Math.min(220, p.w * 0.65);
      const w = Math.max(24, Math.min(maxW, item.natW));
      const h = Math.max(24, Math.round(w * (item.natH / item.natW)));

      const baseX = dropPoint ? dropPoint.x - w / 2 : (p.w - w) / 2;
      const baseY = dropPoint ? dropPoint.y - h / 2 : (p.h - h) / 2;
      const offset = index * 16;

      const x = clamp(baseX + offset, 0, Math.max(0, p.w - w));
      const y = clamp(baseY + offset, 0, Math.max(0, p.h - h));

      const el = model.createEl('image', {
        assetId: item.assetId,
        natW: item.natW,
        natH: item.natH,
        x,
        y,
        w,
        h,
      });
      p.elements.push(el);
      createdIds.push(el.id);
    });

    S.sel = createdIds;
    setTool('select');
    render.renderAll();
    toast(loaded.length === 1 ? 'Imagem inserida!' : `${loaded.length} imagens inseridas!`);
  }

  // =========================================================================
  // 1.1. IMPORTAÇÃO DE PDF EXISTENTE (VETORIAL + AUTOEDITÁVEL + PDF.JS)
  // =========================================================================
  function loadPdfJs() {
    return App.pdfOcr?.loadPdfJs ? App.pdfOcr.loadPdfJs() : Promise.resolve(window.pdfjsLib || null);
  }

  async function importPdfFile(file) {
    if (!file) return;
    toast('Importando PDF como base vetorial...');

    try {
      await window.__SLIDEPDF_LOAD_VENDOR_LIBS__?.();
      if (!window.PDFLib) return toast('Biblioteca pdf-lib não carregada.', true);

      const bytes = new Uint8Array(await file.arrayBuffer());
      const srcPdf = await window.PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });

      const embeddedProject = pdfExporter.extractEmbeddedProject?.(srcPdf);
      if (embeddedProject) {
        const openEditable = await confirmDialog({
          title: 'PDF Autoeditável detectado',
          message: 'Este PDF contém o projeto original do SlidePDF Studio embutido. Deseja reabrir com todas as camadas, textos e campos editáveis?',
          okText: 'Abrir editável',
          danger: false,
        });
        if (openEditable) {
          loadProjectJsonText(JSON.stringify(embeddedProject));
          return;
        }
      }

      const srcPages = srcPdf.getPages();
      if (!srcPages.length) return toast('O arquivo PDF não contém páginas.', true);

      const pdfId = model.registerPdfAsset(bytes);

      let pdfJsDoc = null;
      try {
        pdfJsDoc = await App.pdfOcr?.openPdfDocument?.(bytes);
      } catch {
        pdfJsDoc = null;
      }

      const importedPages = [];
      try {
        for (let i = 0; i < srcPages.length; i++) {
          const { width, height } = srcPages[i].getSize();
          let bgAssetId = '';

          if (pdfJsDoc) {
            try {
              const pView = await pdfJsDoc.getPage(i + 1);
              const baseVp = pView.getViewport({ scale: 1 });
              const scale = clamp(1400 / Math.max(baseVp.width, baseVp.height, 1), 1.2, 2.2);
              const vp = pView.getViewport({ scale });
              const canvas = document.createElement('canvas');
              canvas.width = Math.round(vp.width);
              canvas.height = Math.round(vp.height);
              await pView.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
              bgAssetId = model.registerAsset(canvas.toDataURL('image/jpeg', 0.9));
            } catch {}
          }

          const np = model.blankPage();
          np.preset = 'CUSTOM';
          np.w = Math.max(100, width);
          np.h = Math.max(100, height);
          np.orientation = np.w > np.h ? 'landscape' : 'portrait';
          np.bg = '#ffffff';
          np.bgAssetId = bgAssetId;
          np.bgPdfId = pdfId;
          np.bgPdfPageIdx = i;
          importedPages.push(np);
        }
      } finally {
        try { pdfJsDoc?.destroy?.(); } catch {}
      }

      render.commitActiveControl();
      render.closeInline();
      storage.snapshot();

      const isFreshBlank =
        S.doc.pages.length === 1 &&
        S.doc.pages[0].elements.length === 0 &&
        !S.doc.pages[0].bgAssetId &&
        !S.doc.pages[0].bgPdfId;

      if (isFreshBlank) {
        S.doc.pages = importedPages;
        if (!S.doc.title || S.doc.title === 'Documento sem título') {
          S.doc.title = file.name.replace(/\.pdf$/i, '');
        }
        S.pageIdx = 0;
      } else {
        const startIdx = S.doc.pages.length;
        S.doc.pages.push(...importedPages);
        S.pageIdx = startIdx;
      }

      S.sel = [];
      S.cropId = null;
      S.tableSel = null;
      render.renderAll();
      fitZoom();
      storage.scheduleSave();

      toast(
        pdfJsDoc
          ? `${importedPages.length} página(s) importada(s) como base vetorial!`
          : `${importedPages.length} página(s) importada(s) (sem prévia visual offline, mas exportação vetorial ativa).`,
        !pdfJsDoc
      );
    } catch (err) {
      console.error(err);
      toast(`Não foi possível importar o PDF: ${err.message}`, true);
    }
  }


  // =========================================================================
  // 1.2. MESCLAR MÚLTIPLOS PDFS (ESTILO ADOBE ACROBAT)
  // =========================================================================
  function renderMergePdfList() {
    const list = $('mergePdfList');
    const badge = $('mergePdfBadge');
    const clearBtn = $('btnMergePdfClear');
    const dlBtn = $('btnMergePdfDownload');
    const impBtn = $('btnMergePdfImport');
    if (!list) return;

    const totalFiles = ctrlState.mergePdfQueue.length;
    const totalPages = ctrlState.mergePdfQueue.reduce((sum, item) => sum + (item.pageCount || 0), 0);

    if (badge) {
      badge.textContent = totalFiles
        ? `${totalFiles} ${totalFiles === 1 ? 'arquivo' : 'arquivos'} • ${totalPages} pág.`
        : '0 arquivos';
    }
    clearBtn?.classList.toggle('hidden', totalFiles === 0);
    if (dlBtn) dlBtn.disabled = totalFiles === 0;
    if (impBtn) impBtn.disabled = totalFiles === 0;

    if (!totalFiles) {
      list.innerHTML = '<div class="lbl" style="text-align:center;padding:8px">Nenhum PDF adicionado ainda.</div>';
      return;
    }

    list.innerHTML = ctrlState.mergePdfQueue
      .map(
        (item, idx) => `
          <div class="merge-pdf-row" data-mp-idx="${idx}">
            <span class="merge-pdf-num">${idx + 1}</span>
            <div class="merge-pdf-info">
              <strong class="merge-pdf-name" title="${utils.esc(item.name)}">${utils.esc(item.name)}</strong>
              <span class="lbl">${item.pageCount} pág. • ${Math.max(1, Math.round(item.size / 1024))} KB</span>
            </div>
            <input
              type="text"
              class="inp status-mono merge-pdf-range"
              data-mp-range="${idx}"
              value="${utils.esc(item.range || '')}"
              placeholder="1-${item.pageCount}"
              title="Intervalo de páginas (ex.: 1-3, 5). Vazio = todas."
              aria-label="Intervalo de páginas de ${utils.esc(item.name)}"
            />
            <div class="group">
              <button type="button" class="btn btn-ic btn-o" style="width:24px;height:24px" data-mp-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="Mover para cima" aria-label="Mover para cima">↑</button>
              <button type="button" class="btn btn-ic btn-o" style="width:24px;height:24px" data-mp-down="${idx}" ${idx === totalFiles - 1 ? 'disabled' : ''} title="Mover para baixo" aria-label="Mover para baixo">↓</button>
              <button type="button" class="btn btn-ic btn-o btn-d" style="width:24px;height:24px" data-mp-rm="${idx}" title="Remover arquivo" aria-label="Remover">✕</button>
            </div>
          </div>`
      )
      .join('');
  }

  function openMergePdfModal() {
    render.commitActiveControl();
    render.closeInline();
    render.hidePopovers();
    $('mergePdfProgressWrap')?.classList.add('hidden');
    renderMergePdfList();
    $('mergePdfModal')?.classList.remove('hidden');
  }

  async function addFilesToMergeQueue(fileList) {
    try {
      await window.__SLIDEPDF_LOAD_VENDOR_LIBS__?.();
    } catch {}
    if (!window.PDFLib) return toast('Biblioteca pdf-lib não carregada.', true);
    const pdfs = Array.from(fileList || []).filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (!pdfs.length) return toast('Selecione arquivos no formato PDF (.pdf).', true);

    let added = 0;
    for (const file of pdfs) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const doc = await window.PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
        const pageCount = doc.getPageCount();
        if (pageCount > 0) {
          ctrlState.mergePdfQueue.push({
            id: uid('mp'),
            name: file.name,
            size: bytes.byteLength,
            bytes,
            pageCount,
            range: '',
          });
          added++;
        }
      } catch (err) {
        console.error(err);
        toast(`Não foi possível ler "${file.name}".`, true);
      }
    }

    if (added > 0) {
      renderMergePdfList();
      toast(`${added} PDF(s) adicionado(s) à fila de mesclagem!`);
    }
  }

  async function runMergePdfs(openInEditor = false) {
    if (!ctrlState.mergePdfQueue.length) return;
    const progWrap = $('mergePdfProgressWrap');
    const progBar = $('mergePdfProgressBar');
    const progTxt = $('mergePdfProgressText');
    const progPct = $('mergePdfProgressPct');
    const dlBtn = $('btnMergePdfDownload');
    const impBtn = $('btnMergePdfImport');

    progWrap?.classList.remove('hidden');
    if (progBar) progBar.style.width = '10%';
    if (progPct) progPct.textContent = '10%';
    if (progTxt) progTxt.textContent = 'Combinando páginas vetoriais...';
    if (dlBtn) dlBtn.disabled = true;
    if (impBtn) impBtn.disabled = true;

    try {
      const rawName = ($('mergePdfOutputName')?.value || 'Documento_Mesclado').trim();
      const safeName = rawName.replace(/[^a-zA-Z0-9À-ÿ _-]/g, '_').replace(/\s+/g, '_') || 'Documento_Mesclado';

      const res = await pdfExporter.mergePdfFiles(ctrlState.mergePdfQueue, {
        title: rawName,
        onProgress: (done, total) => {
          const pct = Math.max(15, Math.round((done / total) * 100));
          if (progBar) progBar.style.width = `${pct}%`;
          if (progPct) progPct.textContent = `${pct}%`;
          if (progTxt) progTxt.textContent = `Processando arquivo ${done} de ${total}...`;
        },
      });

      if (openInEditor) {
        const mergedFile = new File([res.bytes], `${safeName}.pdf`, { type: 'application/pdf' });
        $('mergePdfModal')?.classList.add('hidden');
        await importPdfFile(mergedFile);
      } else {
        const url = URL.createObjectURL(new Blob([res.bytes], { type: 'application/pdf' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeName}.pdf`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        if (progTxt) progTxt.textContent = `Concluído! ${res.totalPages} página(s) combinadas.`;
        toast(`PDF mesclado baixado (${res.totalPages} páginas)!`);
      }
    } catch (err) {
      console.error(err);
      toast(`Erro ao mesclar PDFs: ${err.message}`, true);
    } finally {
      if (dlBtn) dlBtn.disabled = ctrlState.mergePdfQueue.length === 0;
      if (impBtn) impBtn.disabled = ctrlState.mergePdfQueue.length === 0;
    }
  }

  function getPreviewExportOptions() {
    return {
      embedProject: $('expEmbedProject') ? $('expEmbedProject').checked : S.prefs.embedEditableProject !== false,
      flatten: $('expFlatten') ? $('expFlatten').checked : false,
      imageQuality: $('expQuality')?.value || 'high',
      pageRange: $('expPageRange')?.value || '',
    };
  }

  function closePdfPreview() {
    $('pdfPreviewModal')?.classList.add('hidden');
    if ($('pdfPreviewFrame')) $('pdfPreviewFrame').src = 'about:blank';
    if (ctrlState.previewPdfUrl) {
      URL.revokeObjectURL(ctrlState.previewPdfUrl);
      ctrlState.previewPdfUrl = null;
    }
    ctrlState.previewPdfBytes = null;
  }

  async function openPdfPreview(syncDefaults = false) {
    render.commitActiveControl();
    render.closeInline();

    const modal = $('pdfPreviewModal');
    const frame = $('pdfPreviewFrame');
    const list = $('preflightList');
    const meta = $('pdfMetaTag');
    if (!modal || !frame || !list) return;

    if (syncDefaults && $('expEmbedProject')) {
      $('expEmbedProject').checked = S.prefs.embedEditableProject !== false;
    }

    modal.classList.remove('hidden');
    if (meta) meta.textContent = 'Gerando PDF...';
    list.innerHTML = '<div class="preflight-item">Analisando páginas, fontes e campos...</div>';

    try {
      const result = await pdfExporter.buildPdf(getPreviewExportOptions());
      if (ctrlState.previewPdfUrl) URL.revokeObjectURL(ctrlState.previewPdfUrl);

      ctrlState.previewPdfBytes = result.bytes;
      ctrlState.previewPdfUrl = URL.createObjectURL(new Blob([result.bytes], { type: 'application/pdf' }));
      frame.src = ctrlState.previewPdfUrl;

      const sizeKb = Math.max(1, Math.round(result.bytes.byteLength / 1024));
      if (meta) {
        meta.textContent = `${result.preflight.pageCount} pág. • ${result.preflight.totalFields} campo(s) • ${sizeKb} KB`;
      }

      list.innerHTML = result.preflight.items
        .map((it) => `<div class="preflight-item ${it.level}">${utils.esc(it.text)}</div>`)
        .join('');
    } catch (err) {
      console.error(err);
      if (meta) meta.textContent = 'Erro';
      list.innerHTML = `<div class="preflight-item err">Falha ao gerar pré-visualização: ${utils.esc(err.message)}</div>`;
    }
  }

  // Imagens Pro (Substituir + Proporção Original)
  async function replaceSelectedImage(file) {
    const target = selEls().find((e) => e.type === 'image' && !e.locked);
    if (!target || !file) return;
    const item = await readImageFile(file);
    if (!item) return toast('Formato de imagem não suportado.', true);

    storage.snapshot();
    target.assetId = item.assetId;
    target.natW = item.natW;
    target.natH = item.natH;
    render.renderAll();
    toast('Imagem substituída!');
  }

  async function resetSelectedImagesRatio() {
    const imgs = selEls().filter((e) => e.type === 'image' && !e.locked);
    if (!imgs.length) return;

    const dims = [];
    for (const el of imgs) {
      let nw = el.natW;
      let nh = el.natH;
      if (!nw || !nh) {
        const src = model.resolveAsset(el.assetId);
        if (src) {
          const loaded = await new Promise((res) => {
            const im = new Image();
            im.onload = () => res({ w: im.naturalWidth || im.width, h: im.naturalHeight || im.height });
            im.onerror = () => res(null);
            im.src = src;
          });
          if (loaded) { nw = loaded.w; nh = loaded.h; }
        }
      }
      dims.push({ el, nw, nh });
    }

    storage.snapshot();
    dims.forEach(({ el, nw, nh }) => {
      if (!nw || !nh) return;
      el.natW = nw;
      el.natH = nh;
      const visW = Math.max(0.1, (100 - (el.cropL || 0) - (el.cropR || 0)) / 100);
      const visH = Math.max(0.1, (100 - (el.cropT || 0) - (el.cropB || 0)) / 100);
      const effRatio = (nw * visW) / (nh * visH);
      el.h = Math.max(8, el.w / effRatio);
    });

    render.renderAll();
    toast('Proporção original restaurada!');
  }

  App._mod['controllers/file-actions'] = {
    openExportImagesModal,
    handleCtrlSave,
    saveProjectJson,
    loadProjectJsonText,
    readImageFile,
    insertImageFiles,
    loadPdfJs,
    importPdfFile,
    renderMergePdfList,
    openMergePdfModal,
    addFilesToMergeQueue,
    runMergePdfs,
    getPreviewExportOptions,
    closePdfPreview,
    openPdfPreview,
    replaceSelectedImage,
    resetSelectedImagesRatio,
  };
})();
