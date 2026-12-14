(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  const { CONST, S, P, pg, selEls, utils, model, storage, fonts, geom, render, pointer, pdfExporter } = App;
  const { $, clamp, uid, r1, isFieldEl, toast, confirmDialog } = utils;
  let mountAbort = null;

  const listen = (el, ev, fn, opts) => {
    if (!el || typeof el.addEventListener !== 'function') return;
    const sig = mountAbort?.signal;
    if (sig) {
      el.addEventListener(
        ev,
        fn,
        typeof opts === 'object' ? { ...opts, signal: sig } : opts === true ? { capture: true, signal: sig } : { signal: sig }
      );
    } else {
      el.addEventListener(ev, fn, opts);
    }
  };

  const on = (id, ev, fn, opts) => {
    listen($(id), ev, fn, opts);
  };

  let preferInternalPaste = false;
  let previewPdfUrl = null;
  let previewPdfBytes = null;
  let copiedPaintStyle = null;
  let frMatches = [];
  let frIndex = -1;
  let presBarTimer = null;
  let mergePdfQueue = [];

  // Controle de ciclo de vida para montagem/desmontagem limpa no Next.js
  let mountResizeObserver = null;
  let fitZoomTimer = null;
  let dataLoadedOnce = false;

  function syncSiteThemeStorage() {
    try {
      localStorage.setItem('ak_theme', S.prefs.darkMode ? 'dark' : 'light');
    } catch {}
  }

  // =========================================================================
  // 1. AÇÕES PRINCIPAIS (FERRAMENTAS, ZOOM, PAINÉIS, ARQUIVOS E ELEMENTOS)
  // =========================================================================
  function setTool(toolName) {
    S.tool = toolName;
    ['Select', 'Text', 'TextField', 'Checkbox', 'Radio', 'Dropdown', 'Button', 'Table', 'Connector', 'OcrArea'].forEach((n) =>
      $(`tool${n}`)?.classList.toggle('active', toolName === n.toLowerCase())
    );
    const isPdfFieldTool = ['textfield', 'checkbox', 'radio', 'dropdown', 'button'].includes(toolName);
    $('btnFieldsPop')?.classList.toggle('active', isPdfFieldTool);
    $('btnShapesPop')?.classList.toggle('active', toolName === 'shape');
    if (toolName !== 'connector') render.renderAnchors?.(null, null);
    $('viewport')?.classList.toggle('ocr-mode', toolName === 'ocrarea');
    render.syncActiveModeBanner?.();
  }

  function setZoom(z, anchor = null) {
    const vp = $('viewport');
    const st = $('stage');
    const oldZ = S.zoom;
    const newZ = clamp(Math.round(z * 100) / 100, 0.25, 4);

    let pt = null;
    let vpRect = null;
    if (anchor && vp && st) {
      const sr = st.getBoundingClientRect();
      vpRect = vp.getBoundingClientRect();
      pt = { x: (anchor.clientX - sr.left) / oldZ, y: (anchor.clientY - sr.top) / oldZ };
    }

    S.zoom = newZ;
    const sz = $('selZoom');
    if (sz) {
      let customOpt = sz.querySelector('option[data-custom]');
      const match = Array.from(sz.options).find((o) => !o.dataset.custom && Math.abs(Number(o.value) - newZ) < 0.01);
      if (match) {
        if (customOpt) customOpt.remove();
        sz.value = match.value;
      } else {
        if (!customOpt) {
          customOpt = document.createElement('option');
          customOpt.dataset.custom = '1';
          sz.appendChild(customOpt);
        }
        customOpt.value = String(newZ);
        customOpt.textContent = `${Math.round(newZ * 100)}%`;
        sz.value = customOpt.value;
      }
    }

    render.renderStage();

    if (anchor && pt && vp && st) {
      const sr2 = st.getBoundingClientRect();
      vp.scrollLeft += sr2.left - vpRect.left + pt.x * newZ - (anchor.clientX - vpRect.left);
      vp.scrollTop += sr2.top - vpRect.top + pt.y * newZ - (anchor.clientY - vpRect.top);
      render.renderRulers();
    }
  }

  function stepZoom(dir) {
    const lvls = CONST.ZOOM_LEVELS;
    if (dir > 0) {
      const next = lvls.find((v) => v > S.zoom + 0.01);
      setZoom(next ?? lvls[lvls.length - 1]);
    } else {
      const prev = [...lvls].reverse().find((v) => v < S.zoom - 0.01);
      setZoom(prev ?? lvls[0]);
    }
  }

  function fitZoom() {
    const vp = $('viewport');
    if (!vp) return;
    setZoom(Math.min((vp.clientWidth - 96) / pg().w, (vp.clientHeight - 96) / pg().h, 1.5));
    vp.scrollLeft = Math.max(0, (vp.scrollWidth - vp.clientWidth) / 2);
    vp.scrollTop = Math.max(0, (vp.scrollHeight - vp.clientHeight) / 2);
    render.renderRulers();
  }

  function toggleSidebar(panelId, btnId, forceOpen = null) {
    const panel = $(panelId);
    const btn = $(btnId);
    if (!panel) return;
    const willCollapse = forceOpen !== null ? !forceOpen : !panel.classList.contains('collapsed');
    panel.classList.toggle('collapsed', willCollapse);
    btn?.classList.toggle('active', !willCollapse);
    if (panelId === 'inspectorSidebar') {
      $('btnFormatDrawer')?.classList.toggle('active', !willCollapse);
    }
    requestAnimationFrame(() => render.renderRulers());
  }

  function toggleFocusPanels() {
    const leftCollapsed = $('pagesSidebar')?.classList.contains('collapsed');
    const rightCollapsed = $('inspectorSidebar')?.classList.contains('collapsed');
    const shouldOpenBoth = Boolean(leftCollapsed && rightCollapsed);
    toggleSidebar('pagesSidebar', 'btnTogglePages', shouldOpenBoth);
    toggleSidebar('inspectorSidebar', 'btnToggleInspector', shouldOpenBoth);
  }

  function openInspectorTab(tabName = 'props') {
    if (tabName === 'layers') {
      $('layersModal')?.classList.remove('hidden');
      render.renderLayers();
      return;
    }
    if (tabName === 'page' && S.sel.length) {
      S.sel = [];
      S.tableSel = null;
      render.renderSelection();
      render.syncInspector(true);
    }
    toggleSidebar('inspectorSidebar', 'btnToggleInspector', true);
  }

  function cloneElementsWithOffset(sourceList, offsetX = 12, offsetY = 12, usedNames = null, radioUsedByGroup = null) {
    const gMap = {};
    const idMap = {};
    const names = usedNames || model.collectFieldNames();
    const rMap = radioUsedByGroup || new Map();

    const copies = sourceList.map((c) => {
      const n = JSON.parse(JSON.stringify(c));
      n.id = uid(n.type);
      idMap[c.id] = n.id;
      if (n.type === 'connector') {
        App.connector.moveBy(n, offsetX, offsetY);
      } else {
        n.x += offsetX;
        n.y += offsetY;
      }
      n.locked = false;

      if (n.type === 'table') {
        App.table?.cloneTableFieldNames?.(n, names);
      } else if (n.type === 'radio') {
        n.checked = false;
        let usedVals = rMap.get(n.fieldName);
        if (!usedVals) {
          usedVals = new Set();
          S.doc.pages.forEach((p) =>
            p.elements.forEach((x) => {
              if (x.type === 'radio' && x.fieldName === n.fieldName && x.radioValue) {
                usedVals.add(String(x.radioValue));
              }
            })
          );
          rMap.set(n.fieldName, usedVals);
        }
        n.radioValue = model.nextRadioValue(n.fieldName, n.radioValue, usedVals);
      } else if (n.fieldName) {
        n.fieldName = model.nextFieldName(n.fieldName, names);
      }

      if (n.groupId) n.groupId = gMap[n.groupId] || (gMap[n.groupId] = uid('grp'));
      return n;
    });
    App.connector?.remapAnchors?.(copies, idMap);
    return copies;
  }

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
      fonts.refreshFontSelects();
    renderThemePresetsUI();
    App.docsManager?.syncHeaderUI?.();
      if (window.innerWidth <= 820) {
      $('pagesSidebar')?.classList.add('collapsed');
      $('btnTogglePages')?.classList.remove('active');
      $('inspectorSidebar')?.classList.add('collapsed');
    }
    const inspClosed = Boolean($('inspectorSidebar')?.classList.contains('collapsed'));
    $('btnFormatDrawer')?.classList.toggle('active', !inspClosed);
    $('btnToggleInspector')?.classList.toggle('active', !inspClosed);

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
    if (!window.PDFLib) return toast('Biblioteca pdf-lib não carregada.', true);

    toast('Importando PDF como base vetorial...');

    try {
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
      const pdfjs = await loadPdfJs();

      let pdfJsDoc = null;
      if (pdfjs) {
        try {
          pdfJsDoc = await pdfjs.getDocument({ data: bytes.slice(0), disableWorker: true }).promise;
        } catch {
          pdfJsDoc = null;
        }
      }

      const importedPages = [];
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

    const totalFiles = mergePdfQueue.length;
    const totalPages = mergePdfQueue.reduce((sum, item) => sum + (item.pageCount || 0), 0);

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

    list.innerHTML = mergePdfQueue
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
          mergePdfQueue.push({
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
    if (!mergePdfQueue.length) return;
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

      const res = await pdfExporter.mergePdfFiles(mergePdfQueue, {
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
        $('docsModal')?.classList.add('hidden');
        $('exportImagesModal')?.classList.add('hidden');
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
      if (dlBtn) dlBtn.disabled = mergePdfQueue.length === 0;
      if (impBtn) impBtn.disabled = mergePdfQueue.length === 0;
    }
  }

  function copySel() {
    const els = selEls();
    if (!els.length) return;
    S.clipboard = JSON.parse(JSON.stringify(els));
    preferInternalPaste = true;
    toast(`${els.length} copiado(s).`);
  }

  function pasteSel() {
    if (!S.clipboard.length) return;
    render.closeInline();
    storage.snapshot();
    const pasted = cloneElementsWithOffset(S.clipboard, 12, 12);
    pg().elements.push(...pasted);
    S.sel = pasted.map((p) => p.id);
    render.renderAll();
  }

  function dupSel() {
    const els = selEls();
    if (!els.length) return;
    render.closeInline();
    storage.snapshot();
    const duped = cloneElementsWithOffset(els, 12, 12);
    pg().elements.push(...duped);
    S.sel = duped.map((d) => d.id);
    render.renderAll();
  }

  function delSel() {
    if (!S.sel.length) return;
    const removable = selEls().filter((e) => !e.locked);
    if (!removable.length) return toast('Elementos bloqueados não podem ser excluídos.', true);

    const remIds = new Set(removable.map((e) => e.id));
    if (S.cropId && remIds.has(S.cropId)) S.cropId = null;
    if (S.tableSel && remIds.has(S.tableSel.elId)) S.tableSel = null;
    render.closeInline();
    storage.snapshot();
    pg().elements = pg().elements.filter((e) => !remIds.has(e.id));
    S.sel = S.sel.filter((id) => !remIds.has(id));
    App.connector?.syncAll?.(pg());
    render.renderAll();
  }

  function groupSel() {
    const els = selEls().filter((e) => !e.locked);
    if (els.length < 2) return toast('Selecione ao menos 2 elementos desbloqueados para agrupar.', true);
    storage.snapshot();
    const gid = uid('grp');
    els.forEach((e) => { e.groupId = gid; });
    render.renderAll();
    toast('Agrupado!');
  }

  function ungroupSel() {
    const els = selEls().filter((e) => !e.locked && e.groupId);
    if (!els.length) return;
    storage.snapshot();
    els.forEach((e) => { e.groupId = ''; });
    render.renderAll();
    toast('Desagrupado!');
  }

  function reorderSel(dir) {
    if (!S.sel.length) return;
    storage.snapshot();
    const list = pg().elements;
    const mv = list.filter((e) => S.sel.includes(e.id));
    const rest = list.filter((e) => !S.sel.includes(e.id));
    if (dir === 'front') pg().elements = [...rest, ...mv];
    else if (dir === 'back') pg().elements = [...mv, ...rest];
    else if (dir === 'up') {
      for (let i = list.length - 2; i >= 0; i--) {
        if (S.sel.includes(list[i].id) && !S.sel.includes(list[i + 1].id)) {
          [list[i], list[i + 1]] = [list[i + 1], list[i]];
        }
      }
    } else if (dir === 'down') {
      for (let i = 1; i < list.length; i++) {
        if (S.sel.includes(list[i].id) && !S.sel.includes(list[i - 1].id)) {
          [list[i], list[i - 1]] = [list[i - 1], list[i]];
        }
      }
    }
    render.renderAll();
  }

  // =========================================================================
  // 2. PRODUTIVIDADE, ACROFORM, IMAGENS PRO E MODO APRESENTAÇÃO
  // =========================================================================
  function distributeSel(axis) {
    const els = selEls().filter((e) => !e.locked);
    if (els.length < 3) return toast('Selecione ao menos 3 elementos desbloqueados para distribuir.', true);

    storage.snapshot();
    const posKey = axis === 'h' ? 'x' : 'y';
    const sizeKey = axis === 'h' ? 'w' : 'h';
    const sorted = [...els].sort((a, b) => a[posKey] - b[posKey]);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const innerSpan = last[posKey] - (first[posKey] + first[sizeKey]);
    const middleSizes = sorted.slice(1, -1).reduce((sum, el) => sum + el[sizeKey], 0);
    const gap = (innerSpan - middleSizes) / (sorted.length - 1);

    let cursor = first[posKey] + first[sizeKey] + gap;
    for (let i = 1; i < sorted.length - 1; i++) {
      const el = sorted[i];
      if (el.type === 'connector') {
        const delta = cursor - el[posKey];
        App.connector.moveBy(el, axis === 'h' ? delta : 0, axis === 'v' ? delta : 0);
      } else {
        el[posKey] = cursor;
      }
      cursor += el[sizeKey] + gap;
    }
    App.connector?.syncAll?.(pg());

    render.renderAll();
    toast(axis === 'h' ? 'Distribuído horizontalmente!' : 'Distribuído verticalmente!');
  }

  function matchSizeSel(sizeKey) {
    const els = selEls().filter((e) => !e.locked);
    if (els.length < 2) return toast('Selecione ao menos 2 elementos desbloqueados para igualar o tamanho.', true);

    const firstSelId = S.sel.find((id) => els.some((e) => e.id === id));
    const ref = els.find((e) => e.id === firstSelId) || els[0];

    storage.snapshot();
    els.forEach((el) => { el[sizeKey] = ref[sizeKey]; });
    render.renderAll();
    toast(sizeKey === 'w' ? 'Largura igualada ao 1º elemento!' : 'Altura igualada ao 1º elemento!');
  }

  function getSelectionBoundsPt(els) {
    const bds = els.map(geom.getElWorldBounds);
    const minX = Math.min(...bds.map((b) => b.minX));
    const minY = Math.min(...bds.map((b) => b.minY));
    const maxX = Math.max(...bds.map((b) => b.maxX));
    const maxY = Math.max(...bds.map((b) => b.maxY));
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  function updateGridRepeatPreview() {
    const els = selEls();
    if (!els.length) return;

    const cols = clamp(Math.round(Number($('grCols')?.value) || 1), 1, 30);
    const rows = clamp(Math.round(Number($('grRows')?.value) || 1), 1, 50);
    const gapXmm = Number($('grGapX')?.value) || 0;
    const gapYmm = Number($('grGapY')?.value) || 0;

    const box = getSelectionBoundsPt(els);
    const totalCells = cols * rows;
    const newCopies = Math.max(0, totalCells - 1);
    const totalWpt = box.w * cols + gapXmm * CONST.MM_TO_PT * (cols - 1);
    const totalHpt = box.h * rows + gapYmm * CONST.MM_TO_PT * (rows - 1);

    const summary = $('grSummary');
    if (summary) {
      summary.textContent =
        newCopies === 0
          ? 'Defina mais de 1 linha ou 1 coluna para gerar cópias.'
          : `Criará ${newCopies} nova(s) cópia(s) (${cols} × ${rows} = ${totalCells} células • ${r1(totalWpt * CONST.PT_TO_MM)} × ${r1(totalHpt * CONST.PT_TO_MM)} mm).`;
    }

    const p = pg();
    const overflows = box.x + totalWpt > p.w + 0.5 || box.y + totalHpt > p.h + 0.5 || box.x + totalWpt < 0 || box.y + totalHpt < 0;
    $('grWarn')?.classList.toggle('hidden', !overflows);
  }

  function openGridRepeatModal() {
    const els = selEls();
    if (!els.length) return toast('Selecione ao menos 1 elemento para repetir em grade.', true);
    render.commitActiveControl();
    render.closeInline();
    updateGridRepeatPreview();
    $('gridRepeatModal')?.classList.remove('hidden');
    $('grCols')?.focus();
    $('grCols')?.select();
  }

  function applyGridRepeat() {
    const sourceEls = selEls();
    if (!sourceEls.length) return;

    const cols = clamp(Math.round(Number($('grCols')?.value) || 1), 1, 30);
    const rows = clamp(Math.round(Number($('grRows')?.value) || 1), 1, 50);
    if (cols * rows <= 1) return toast('Escolha pelo menos 2 colunas ou 2 linhas.', true);

    const gapXpt = (Number($('grGapX')?.value) || 0) * CONST.MM_TO_PT;
    const gapYpt = (Number($('grGapY')?.value) || 0) * CONST.MM_TO_PT;
    const order = $('grOrder')?.value || 'row';

    const box = getSelectionBoundsPt(sourceEls);
    const stepX = box.w + gapXpt;
    const stepY = box.h + gapYpt;

    const coords = [];
    if (order === 'col') {
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) if (c !== 0 || r !== 0) coords.push({ c, r });
      }
    } else {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) if (c !== 0 || r !== 0) coords.push({ c, r });
      }
    }

    storage.snapshot();
    const usedNames = model.collectFieldNames();
    const radioUsedByGroup = new Map();
    const created = [];

    for (const { c, r } of coords) {
      created.push(...cloneElementsWithOffset(sourceEls, c * stepX, r * stepY, usedNames, radioUsedByGroup));
    }

    pg().elements.push(...created);
    S.sel = [...sourceEls.map((e) => e.id), ...created.map((e) => e.id)];
    $('gridRepeatModal')?.classList.add('hidden');
    render.renderAll();
    toast(`Grade ${cols} × ${rows} gerada (${coords.length} cópia(s))!`);
  }

  function autoOrderTabFields() {
    const fields = pg().elements.filter((el) => el.visible !== false && utils.isAcroField(el));
    if (!fields.length) return toast('Nenhum campo interativo nesta página.', true);

    const byY = [...fields].sort((a, b) => a.y - b.y);
    const rows = [];
    for (const el of byY) {
      const lastRow = rows[rows.length - 1];
      if (lastRow && Math.abs(el.y - lastRow.baseY) <= 10) lastRow.items.push(el);
      else rows.push({ baseY: el.y, items: [el] });
    }

    storage.snapshot();
    let seq = 1;
    for (const row of rows) {
      row.items.sort((a, b) => a.x - b.x);
      for (const el of row.items) el.tabOrder = seq++;
    }

    S.tabOrderNext = seq;
    render.renderSelection();
    render.syncInspector(true);
    toast(`Ordem Tab aplicada a ${seq - 1} campo(s)!`);
  }

  function rotateImageDataUrl90(dataUrl) {
    return new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = im.naturalHeight || im.height || 1;
        c.height = im.naturalWidth || im.width || 1;
        const ctx = c.getContext('2d');
        ctx.translate(c.width, 0);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(im, 0, 0);
        resolve(c.toDataURL('image/jpeg', 0.92));
      };
      im.onerror = () => resolve('');
      im.src = dataUrl;
    });
  }

  async function rotatePageByIndex90(pageIndex = S.pageIdx) {
    const p = S.doc.pages[pageIndex];
    if (!p) return;
    render.commitActiveControl();
    render.closeInline();
    storage.snapshot();
    const oldW = p.w;
    const oldH = p.h;
    p.w = oldH;
    p.h = oldW;
    p.orientation = p.w > p.h ? 'landscape' : 'portrait';

    for (const el of p.elements) {
      if (el.type === 'connector') {
        const nx1 = oldH - el.y1;
        const ny1 = el.x1;
        const nx2 = oldH - el.y2;
        const ny2 = el.x2;
        el.x1 = nx1; el.y1 = ny1; el.x2 = nx2; el.y2 = ny2;
        App.connector.syncBounds(el);
      } else {
        const cx = el.x + el.w / 2;
        const cy = el.y + el.h / 2;
        const newCx = oldH - cy;
        const newCy = cx;
        el.x = newCx - el.w / 2;
        el.y = newCy - el.h / 2;
        el.rotation = (((Number(el.rotation) || 0) + 90) % 360 + 360) % 360;
      }
    }
    App.connector?.syncAll?.(p);

    if (p.guides) {
      const prevV = p.guides.v || [];
      const prevH = p.guides.h || [];
      p.guides = { v: prevH.map((y) => oldH - y), h: [...prevV] };
    }

    if (p.bgPdfId) p.bgPdfRotate = ((Number(p.bgPdfRotate) || 0) + 90) % 360;
    if (p.bgAssetId) {
      const src = model.resolveAsset(p.bgAssetId);
      if (src) {
        const rotatedUrl = await rotateImageDataUrl90(src);
        if (rotatedUrl) p.bgAssetId = model.registerAsset(rotatedUrl);
      }
    }

    render.renderAll();
    fitZoom();
    toast('Página girada 90°!');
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
    if (previewPdfUrl) {
      URL.revokeObjectURL(previewPdfUrl);
      previewPdfUrl = null;
    }
    previewPdfBytes = null;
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
      if (previewPdfUrl) URL.revokeObjectURL(previewPdfUrl);

      previewPdfBytes = result.bytes;
      previewPdfUrl = URL.createObjectURL(new Blob([result.bytes], { type: 'application/pdf' }));
      frame.src = previewPdfUrl;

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

  function toggleBoolProp(prop, options = {}) {
    const { allowLocked = false } = options;
    const all = selEls();
    const targets = allowLocked ? all : all.filter((e) => !e.locked);
    if (!targets.length) {
      if (all.length) toast('Elemento bloqueado. Desbloqueie para editar.', true);
      return;
    }
    const nextVal = prop === 'visible'
      ? targets.every((e) => e.visible === false)
      : !targets.every((e) => !!e[prop]);

    render.mutateSel((el) => { el[prop] = nextVal; }, true, { allowLocked });
  }

  // =========================================================================
  // 2.0. FORMATAÇÃO MISTA (RICH TEXT RUNS) E MALA DIRETA CSV
  // =========================================================================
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
      if (off && off.end > off.start && (off.start > 0 || off.end < txtLen)) {
        S.textSelection = { elId: el.id, start: off.start, end: off.end, sourceId: 'inlineEditor' };
        return { el, start: off.start, end: off.end, srcEl: ed, isInline: true };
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
    }
    toggleBoolProp(prop);
    if (['bold', 'italic', 'underline', 'strike'].includes(prop)) {
      selEls().forEach((el) => {
        if (Array.isArray(el.runs)) {
          el.runs.forEach((r) => { delete r[prop]; });
          el.runs = App.richText.hasMeaningfulRichRuns(el.runs) ? App.richText.normalizeRuns(el.runs) : null;
          render.updateElDom(el, true);
        }
      });
      if (S.editId) render.syncInlineEditor(true);
    }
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
  function activateFormatPainter(locked = false) {
    const first = selEls()[0];
    if (!first) return toast('Selecione um objeto primeiro para copiar o estilo.', true);
    const style = model.extractPaintStyle(first);
    copiedPaintStyle = style;
    S.formatPainter = { style, locked };
    setTool('select');
    render.syncToolbarPrefs();
    toast(locked ? 'Pincel contínuo ativo (Esc para sair).' : 'Pincel ativo: clique no objeto de destino.');
  }

  function copyFormatStyle() {
    const first = selEls()[0];
    if (!first) return toast('Selecione um objeto para copiar o estilo.', true);
    copiedPaintStyle = model.extractPaintStyle(first);
    toast('Estilo copiado! Use Ctrl+Alt+V em outro objeto.');
  }

  function pasteFormatStyle() {
    if (!copiedPaintStyle) return toast('Copie um estilo primeiro (Ctrl+Alt+C).', true);
    render.mutateSel((el) => model.applyPaintStyle(el, copiedPaintStyle));
    toast('Estilo colado!');
  }

  function collectFindMatches() {
    const query = $('frFind')?.value || '';
    const matchCase = Boolean($('frCase')?.checked);
    const incFields = Boolean($('frIncludeFields')?.checked);
    frMatches = [];

    if (!query) {
      if ($('frStatus')) $('frStatus').textContent = '';
      return frMatches;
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
          if (hay.includes(needle)) frMatches.push({ pageIdx, elId: el.id, prop });
        }
        if (el.type === 'table' && Array.isArray(el.cells)) {
          for (let r = 0; r < el.rows; r++) {
            for (let c = 0; c < el.cols; c++) {
              const cell = el.cells[r]?.[c];
              if (!cell || cell.mergedInto) continue;
              if (cell.editable && !incFields) continue;
              const val = String(cell.text || '');
              const hay = matchCase ? val : val.toLowerCase();
              if (hay.includes(needle)) frMatches.push({ pageIdx, elId: el.id, prop: 'tableCell', r, c });
            }
          }
        }
      });
    });

    if ($('frStatus')) {
      $('frStatus').textContent = frMatches.length
        ? `${frMatches.length} ocorrência(s) encontrada(s).`
        : 'Nenhuma ocorrência encontrada.';
    }
    return frMatches;
  }

  function focusFindMatch(idx) {
    if (!frMatches.length) return;
    frIndex = ((idx % frMatches.length) + frMatches.length) % frMatches.length;
    const m = frMatches[frIndex];
    S.pageIdx = m.pageIdx;
    S.sel = [m.elId];
    render.renderAll();
    if ($('frStatus')) $('frStatus').textContent = `Ocorrência ${frIndex + 1} de ${frMatches.length} (Página ${m.pageIdx + 1}).`;
  }

  function openFindReplaceModal() {
    render.commitActiveControl();
    render.closeInline();
    frIndex = -1;
    $('findReplaceModal')?.classList.remove('hidden');
    collectFindMatches();
    $('frFind')?.focus();
    $('frFind')?.select();
  }

  function replaceStringMatch(source, findStr, repStr, matchCase) {
    const escaped = findStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return String(source || '').replace(new RegExp(escaped, matchCase ? 'g' : 'gi'), () => repStr);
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

  // =========================================================================
  // 2.1. GALERIA DE MODELOS, PALETAS DE TEMA EM 1 CLIQUE E GRADE DE PÁGINAS
  // =========================================================================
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
        $('mergePdfModal')?.classList.add('hidden');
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

  // Modo Apresentação em Tela Cheia (Slideshow)
  function renderPresentSlide(direction = 0) {
    const p = S.doc.pages[S.present.idx] || S.doc.pages[0];
    const vp = $('presentViewport');
    const wrap = $('presentStageWrap');
    const stage = $('presentStage');
    if (!p || !vp || !wrap || !stage) return;

    const availW = Math.max(120, vp.clientWidth - 40);
    const availH = Math.max(120, vp.clientHeight - 40);
    const scale = Math.min(availW / p.w, availH / p.h);

    wrap.style.width = `${p.w * scale}px`;
    wrap.style.height = `${p.h * scale}px`;
    stage.style.width = `${p.w}px`;
    stage.style.height = `${p.h}px`;
    stage.style.transform = `scale(${scale})`;
    stage.style.backgroundColor = utils.normalizeHex(p.bg, '#ffffff');

    const bgUrl = model.resolveAsset(p.bgAssetId);
    const bgHtml = bgUrl
      ? `<div style="position:absolute;inset:0;background:url('${utils.esc(bgUrl)}') center/100% 100%;opacity:${p.bgOp ?? 1}"></div>`
      : '';

    const masters = model.getMasterElementsForPage ? model.getMasterElementsForPage(S.present.idx).map((m) => m.el) : [];
    const allVis = [...masters, ...p.elements.filter((e) => e.visible !== false)];
    const elsHtml = allVis
      .map(
        (el) =>
          `<div style="position:absolute;left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;transform:rotate(${el.rotation || 0}deg);">${render.renderElInner(el, S.present.idx)}</div>`
      )
      .join('');

    stage.innerHTML = bgHtml + elsHtml;

    wrap.classList.remove('anim-fade', 'anim-slide-next', 'anim-slide-prev');
    if (direction !== 0 && S.present.transition !== 'none') {
      void wrap.offsetWidth;
      if (S.present.transition === 'fade') wrap.classList.add('anim-fade');
      else if (S.present.transition === 'slide') wrap.classList.add(direction > 0 ? 'anim-slide-next' : 'anim-slide-prev');
    }

    if ($('presCounter')) $('presCounter').textContent = `${S.present.idx + 1} / ${S.doc.pages.length}`;
    if ($('presentNotesText')) {
      const noteTxt = (p.notes || '').trim();
      $('presentNotesText').textContent = noteTxt || 'Nenhuma nota adicionada para este slide.';
    }
    if ($('presPrev')) $('presPrev').disabled = S.present.idx <= 0;
    if ($('presNext')) $('presNext').disabled = S.present.idx >= S.doc.pages.length - 1;
  }

  function renderPresentGrid() {
    const grid = $('presentGrid');
    if (!grid) return;
    grid.classList.toggle('hidden', !S.present.grid);
    $('presGridBtn')?.classList.toggle('active', S.present.grid);
    if (!S.present.grid) return;

    grid.innerHTML = '';
    S.doc.pages.forEach((p, idx) => {
      const sc = 204 / p.w;
      const bgUrl = model.resolveAsset(p.bgAssetId);
      const masters = model.getMasterElementsForPage ? model.getMasterElementsForPage(idx).map((m) => m.el) : [];
      const allVis = [...masters, ...p.elements.filter((e) => e.visible !== false)];

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `present-thumb-card${idx === S.present.idx ? ' active' : ''}`;
      card.innerHTML = `
        <div class="present-thumb-box" style="height:${p.h * sc}px;background:${utils.normalizeHex(p.bg, '#ffffff')}">
          ${bgUrl ? `<div style="position:absolute;inset:0;background:url('${utils.esc(bgUrl)}') center/100% 100%;opacity:${p.bgOp ?? 1}"></div>` : ''}
          <div style="width:${p.w}px;height:${p.h}px;transform:scale(${sc});transform-origin:top left;position:relative;pointer-events:none;">
            ${allVis
              .map(
                (el) =>
                  `<div style="position:absolute;left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;transform:rotate(${el.rotation || 0}deg);">${render.renderElInner(el, idx)}</div>`
              )
              .join('')}
          </div>
        </div>
        <span class="lbl">Slide ${idx + 1}${p.bookmarkTitle ? ` — ${utils.esc(p.bookmarkTitle)}` : ''}</span>`;

      card.addEventListener('click', () => {
        S.present.idx = idx;
        S.present.grid = false;
        renderPresentGrid();
        renderPresentSlide(0);
      });
      grid.appendChild(card);
    });
  }

  function syncPresentOverlays() {
    const ov = $('presentOverlay');
    const curtain = $('presentCurtain');
    const laser = $('presentLaser');
    ov?.classList.toggle('laser-active', S.present.laser && !S.present.grid);
    laser?.classList.toggle('hidden', !S.present.laser || S.present.grid);
    $('presLaserBtn')?.classList.toggle('active', S.present.laser);

    curtain?.classList.toggle('hidden', !S.present.curtain);
    curtain?.classList.toggle('white', S.present.curtain === 'white');
    $('presBlackBtn')?.classList.toggle('active', S.present.curtain === 'black');
    $('presentNotesPanel')?.classList.toggle('hidden', !S.present.notes || S.present.grid || Boolean(S.present.curtain));
    $('presNotesBtn')?.classList.toggle('active', Boolean(S.present.notes));
  }

  function goPresentSlide(delta) {
    const nextIdx = clamp(S.present.idx + delta, 0, S.doc.pages.length - 1);
    if (nextIdx === S.present.idx) return;
    S.present.idx = nextIdx;
    S.present.curtain = '';
    syncPresentOverlays();
    renderPresentSlide(delta);
  }

  function startPresentation() {
    render.commitActiveControl();
    render.closeInline();
    render.hidePopovers();
    S.cropId = null;

    S.present.active = true;
    S.present.idx = S.pageIdx;
    S.present.curtain = '';
    S.present.grid = false;
    S.present.notes = false;

    const ov = $('presentOverlay');
    if (!ov) return;
    ov.classList.remove('hidden');
    syncPresentOverlays();
    renderPresentGrid();
    requestAnimationFrame(() => renderPresentSlide(0));

    if (ov.requestFullscreen) ov.requestFullscreen().catch(() => {});
  }

  function exitPresentation(skipRender = false) {
    if (!S.present.active) return;
    S.present.active = false;
    S.present.laser = false;
    S.present.curtain = '';
    S.present.grid = false;
    S.present.notes = false;

    $('presentOverlay')?.classList.add('hidden');
    syncPresentOverlays();
    renderPresentGrid();

    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }

    S.pageIdx = clamp(S.present.idx, 0, S.doc.pages.length - 1);
    if (!skipRender) render.renderAll();
  }

  function onNum(id, fn) {
    let lastVal = null;
    const handler = (e) => {
      if (e.target.value === '') { lastVal = null; return; }
      const v = Number(e.target.value);
      if (!Number.isFinite(v)) return;
      if (e.type === 'change' && v === lastVal) return;
      lastVal = v;
      fn(v, e);
    };
    on(id, 'input', handler);
    on(id, 'change', handler);
  }

  function onSel(id, fn) {
    on(id, 'change', (e) => { if (e.target.value !== '__varied__') fn(e.target.value); });
  }

  // =========================================================================
  // 3. VÍNCULO DE EVENTOS SEPARADO POR ÁREA DA INTERFACE
  // =========================================================================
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

    on('btnPresent', 'click', startPresentation);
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

    on('menuFileBtn', 'click', () => toggleTopMenu('menuFileBtn', 'fileMenuPop'));
    on('menuEditBtn', 'click', () => toggleTopMenu('menuEditBtn', 'editMenuPop'));
    on('menuInsertBtn', 'click', () => toggleTopMenu('menuInsertBtn', 'insertMenuPop'));
    on('menuArrangeBtn', 'click', () => toggleTopMenu('menuArrangeBtn', 'arrangeMenuPop'));
    on('menuToolsBtn', 'click', () => toggleTopMenu('menuToolsBtn', 'toolsMenuPop'));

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
        $('templatesModal')?.classList.add('hidden');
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
        $('layersModal')?.classList.add('hidden');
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
      if (S.tool === 'ocrarea') {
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

    ['toolbar', 'inspectorSidebar'].forEach((id) =>
      listen($(id), 'mousedown', (e) => {
        if ((S.editId || S.editCell || document.activeElement?.id === 'pText') && e.target.closest('button')) e.preventDefault();
      })
    );

    ['Select', 'Text', 'TextField', 'Checkbox', 'Radio', 'Dropdown', 'Button', 'Table', 'Connector', 'OcrArea'].forEach((n) =>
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
        render.refreshFormulaFields();
      } else {
        if (App.richText && Array.isArray(el.runs)) App.richText.syncPlainTextToRuns(el, nextText);
        else el.text = nextText;
        render.syncInlineEditor(true, { start: nextCaret, end: nextCaret });
      }
      render.syncInspector();
    };

    on('inlineEditor', 'input', () => {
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
        render.refreshFormulaFields();
      } else {
        const hadRuns = Array.isArray(el.runs) && el.runs.length > 0;
        if (App.richText && hadRuns) App.richText.syncPlainTextToRuns(el, val);
        else el.text = val;

        if (hadRuns || ed.querySelector('div, p, font, b, i, u')) {
          render.syncInlineEditor(true, caret || { start: val.length, end: val.length });
        }
      }
      render.syncInspector();
    });

    on('inlineEditor', 'paste', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const raw = (e.clipboardData?.getData('text/plain') || '').replace(/\r\n?/g, '\n');
      if (!raw) return;
      const el = S.editId ? pg().elements.find((x) => x.id === S.editId) : null;
      const clean = el && isFieldEl(el) && !el.multiline ? raw.replace(/\n+/g, ' ') : raw;
      insertPlainIntoInline(clean);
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
        if (k === 'b') { e.preventDefault(); e.stopPropagation(); toggleRichOrBoolProp('bold'); return; }
        if (k === 'i') { e.preventDefault(); e.stopPropagation(); toggleRichOrBoolProp('italic'); return; }
        if (k === 'u') { e.preventDefault(); e.stopPropagation(); toggleRichOrBoolProp('underline'); return; }
      }

      const isSingleLineField = el && isFieldEl(el) && !el.multiline;
      if (e.key === 'Escape' || (e.key === 'Enter' && (isSingleLineField || e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        e.stopPropagation();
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
    on('tbStrokeOn', 'click', () => toggleBoolProp('textStrokeOn'));
    on('tbStrokeCol', 'input', (e) => render.mutateSel((el) => { el.textStrokeColor = e.target.value; el.textStrokeOn = true; }, false, { fast: true }));
    [['L', 'left'], ['C', 'center'], ['R', 'right']].forEach(([k, v]) =>
      on(`tbAlign${k}`, 'click', () => render.mutateSel((el) => { el.align = v; el.fieldAlign = v; }))
    );
    on('tbFill', 'input', (e) => render.mutateSel((el) => { el.fill = e.target.value; el.fillTransparent = false; }, false, { fast: true }));
    on('tbFillNone', 'click', () => render.mutateSel((el) => { el.fillTransparent = true; }));
    on('tbBorder', 'input', (e) => render.mutateSel((el) => { el.stroke = e.target.value; el.strokeTransparent = false; if (!el.strokeWidth) el.strokeWidth = 1; }, false, { fast: true }));
    on('tbBorderNone', 'click', () => render.mutateSel((el) => { el.strokeTransparent = true; el.strokeWidth = 0; }));

    // Mini Barra Flutuante de Formatação de Texto (Rich Text ao vivo)
    listen($('floatingTextBar'), 'mousedown', (e) => {
      if (e.target.closest('button')) e.preventDefault();
    });
    on('ftBold', 'click', () => toggleRichOrBoolProp('bold'));
    on('ftItalic', 'click', () => toggleRichOrBoolProp('italic'));
    on('ftUnder', 'click', () => toggleRichOrBoolProp('underline'));
    on('ftStrike', 'click', () => toggleRichOrBoolProp('strike'));
    on('ftColor', 'input', (e) => applyRichColorOrWhole(e.target.value, false));
    on('ftHighlight', 'input', (e) => applyRichColorOrWhole(e.target.value, true));
    on('ftHighlightNone', 'click', () => applyRichColorOrWhole('transparent', true));
    on('ftClear', 'click', () => {
      S.textSelection = null;
      render.mutateSel((el) => App.richText?.clearRuns?.(el));
      if (S.editId) render.syncInlineEditor(true);
      render.hideFloatingTextBar?.();
      toast('Formatação do texto unificada!');
    });

    $('viewport')?.addEventListener('scroll', () => {
      render.hideFloatingTextBar?.();
    }, evOpts);
  }

  function bindInspectorEvents() {
    document.querySelectorAll('.tab').forEach((tabBtn) =>
      listen(tabBtn, 'click', () => {
        document.querySelectorAll('.tab').forEach((x) => {
          const isActive = x === tabBtn;
          x.classList.toggle('active', isActive);
          x.setAttribute('aria-selected', String(isActive));
        });
        ['props', 'page', 'layers'].forEach((n) => $(`tab-${n}`)?.classList.toggle('hidden', tabBtn.dataset.tab !== n));
      })
    );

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
        formula: tf.formula,
        numDecimals: tf.numDecimals,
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
    on('pPlaceholder', 'input', (e) => {
      render.mutateSel((el) => { el.placeholder = e.target.value; }, false, { fast: true });
      render.refreshFormulaFields();
    });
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
    on('pFormula', 'input', (e) => {
      render.mutateSel((el) => { if (el.type !== 'dropdown') el.formula = e.target.value.trim(); }, false, { fast: true });
      render.refreshFormulaFields();
    });
    onSel('pNumDecimals', (v) => {
      render.mutateSel((el) => { el.numDecimals = Number(v); }, false, { fast: true });
      render.refreshFormulaFields();
    });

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
        if (k === 'b') { e.preventDefault(); toggleRichOrBoolProp('bold'); }
        else if (k === 'i') { e.preventDefault(); toggleRichOrBoolProp('italic'); }
        else if (k === 'u') { e.preventDefault(); toggleRichOrBoolProp('underline'); }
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
    on('btnDownloadPreviewPdf', 'click', () => { if (previewPdfBytes) pdfExporter.exportPDF(previewPdfBytes); });

    const closeFr = () => $('findReplaceModal')?.classList.add('hidden');
    on('closeFindReplace', 'click', closeFr);
    listen($('findReplaceModal'), 'click', (e) => { if (e.target === $('findReplaceModal')) closeFr(); });
    ['frFind', 'frCase', 'frIncludeFields'].forEach((id) => {
      on(id, 'input', () => { frIndex = -1; collectFindMatches(); });
      on(id, 'change', () => { frIndex = -1; collectFindMatches(); });
    });
    on('frBtnNext', 'click', () => { collectFindMatches(); if (frMatches.length) focusFindMatch(frIndex + 1); });
    on('frBtnReplace', 'click', () => {
      const findStr = $('frFind')?.value || '';
      const repStr = $('frReplace')?.value || '';
      if (!findStr) return;
      collectFindMatches();
      if (!frMatches.length) return;
      if (frIndex < 0 || frIndex >= frMatches.length) frIndex = 0;
      const m = frMatches[frIndex];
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
      if (frMatches.length) focusFindMatch(frIndex);
      toast('Substituído!');
    });
    on('frBtnReplaceAll', 'click', () => {
      const findStr = $('frFind')?.value || '';
      const repStr = $('frReplace')?.value || '';
      if (!findStr) return;
      collectFindMatches();
      if (!frMatches.length) return;

      storage.snapshot();
      const matchCase = Boolean($('frCase')?.checked);
      let count = 0;
      for (const m of frMatches) {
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
        if (i > 0) { [mergePdfQueue[i - 1], mergePdfQueue[i]] = [mergePdfQueue[i], mergePdfQueue[i - 1]]; renderMergePdfList(); }
        return;
      }
      const dn = e.target.closest('[data-mp-down]')?.dataset.mpDown;
      if (dn !== undefined) {
        const i = Number(dn);
        if (i < mergePdfQueue.length - 1) { [mergePdfQueue[i + 1], mergePdfQueue[i]] = [mergePdfQueue[i], mergePdfQueue[i + 1]]; renderMergePdfList(); }
        return;
      }
      const rm = e.target.closest('[data-mp-rm]')?.dataset.mpRm;
      if (rm !== undefined) {
        mergePdfQueue.splice(Number(rm), 1);
        renderMergePdfList();
      }
    });
    listen($('mergePdfList'), 'input', (e) => {
      const idx = e.target.dataset?.mpRange;
      if (idx !== undefined && mergePdfQueue[Number(idx)]) {
        mergePdfQueue[Number(idx)].range = e.target.value;
      }
    });
    on('btnMergePdfClear', 'click', () => {
      mergePdfQueue = [];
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
    App.docsManager?.cancelPendingTimers?.();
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

    on('presPrev', 'click', (e) => { e.stopPropagation(); goPresentSlide(-1); });
    on('presNext', 'click', (e) => { e.stopPropagation(); goPresentSlide(1); });
    on('presExit', 'click', (e) => { e.stopPropagation(); exitPresentation(); });
    on('presTransition', 'change', (e) => { S.present.transition = e.target.value; });
    on('presLaserBtn', 'click', (e) => { e.stopPropagation(); S.present.laser = !S.present.laser; syncPresentOverlays(); });
    on('presBlackBtn', 'click', (e) => { e.stopPropagation(); S.present.curtain = S.present.curtain === 'black' ? '' : 'black'; syncPresentOverlays(); });
    on('presNotesBtn', 'click', (e) => { e.stopPropagation(); S.present.notes = !S.present.notes; syncPresentOverlays(); });
    on('presGridBtn', 'click', (e) => { e.stopPropagation(); S.present.grid = !S.present.grid; syncPresentOverlays(); renderPresentGrid(); });
    listen($('presentViewport'), 'click', () => {
      if (S.present.curtain) { S.present.curtain = ''; syncPresentOverlays(); return; }
      goPresentSlide(1);
    });
    listen($('presentOverlay'), 'pointermove', (e) => {
      if (!S.present.active) return;
      const ov = $('presentOverlay');
      ov.classList.add('bar-visible');
      clearTimeout(presBarTimer);
      presBarTimer = setTimeout(() => ov.classList.remove('bar-visible'), 1800);
      if (S.present.laser && $('presentLaser')) {
        $('presentLaser').style.transform = `translate(${e.clientX - 7}px, ${e.clientY - 7}px)`;
      }
    });
    document.addEventListener('fullscreenchange', () => {
      if (S.present.active && !document.fullscreenElement) exitPresentation();
    }, evOpts);

    on('btnFonts', 'click', () => { render.commitActiveControl(); render.closeInline(); fonts.renderFontsModal(); $('fontsModal')?.classList.remove('hidden'); });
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

  function bindColorPopoverEvents(signal) {
    const evOpts = signal ? { signal } : undefined;
    $('colorPop')?.remove();

    const pop = document.createElement('div');
    pop.id = 'colorPop';
    pop.className = 'popover color-pop hidden';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Seletor de cor');
    pop.innerHTML = `
      <div class="cp-visor-wrap">
        <canvas id="cpVisor" class="cp-visor" width="226" height="124"></canvas>
      </div>
      <input id="cpHue" type="range" min="0" max="359" value="220" class="cp-hue" aria-label="Matiz da cor" />
      <div class="cp-hex-row">
        <div id="cpPreview" class="cp-preview"></div>
        <input id="cpHex" type="text" class="inp cp-hex-inp" maxlength="9" placeholder="#000000" aria-label="Código hexadecimal" />
        <button id="cpNone" type="button" class="btn btn-o hidden" title="Deixar transparente">Sem cor</button>
      </div>
      <div class="fld">
        <span class="lbl">Paleta padrão</span>
        <div id="cpStdPalette" class="palette"></div>
      </div>
      <div id="cpDocWrap" class="fld hidden">
        <span class="lbl">Cores no documento</span>
        <div id="cpDocPalette" class="palette"></div>
      </div>
    `;
    ($('slidepdfRoot') || document.body).appendChild(pop);

    const visor = $('cpVisor');
    const ctx = visor.getContext('2d');
    const hueInp = $('cpHue');
    const preview = $('cpPreview');
    const hexInp = $('cpHex');
    const noneBtn = $('cpNone');
    const stdPal = $('cpStdPalette');
    const docWrap = $('cpDocWrap');
    const docPal = $('cpDocPalette');

    const NONE_BUTTON_MAP = {
      tbFill: 'tbFillNone',
      tbBorder: 'tbBorderNone',
      pFill: 'pFillNone',
      pStroke: 'pStrokeNone',
      pHighlight: 'pHighlightNone',
      ftHighlight: 'ftHighlightNone',
      pCellBg: 'pCellBgClear',
      pCellColor: 'pCellColorClear',
    };

    let activeInput = null;
    let curH = 220;
    let curS = 0.8;
    let curV = 0.9;

    const hexToHsv = (hex) => {
      const clean = utils.normalizeHex(hex, '#000000').slice(1);
      const r = parseInt(clean.slice(0, 2), 16) / 255;
      const g = parseInt(clean.slice(2, 4), 16) / 255;
      const b = parseInt(clean.slice(4, 6), 16) / 255;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const d = max - min;
      let h = 0;
      if (d !== 0) {
        if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
        else if (max === g) h = ((b - r) / d + 2) * 60;
        else h = ((r - g) / d + 4) * 60;
      }
      return { h: Math.round(h) % 360, s: max === 0 ? 0 : d / max, v: max };
    };

    const hsvToHex = (h, s, v) => {
      const hh = ((h % 360) + 360) % 360;
      const c = v * s;
      const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
      const m = v - c;
      let r1c = 0, g1c = 0, b1c = 0;
      if (hh < 60) [r1c, g1c, b1c] = [c, x, 0];
      else if (hh < 120) [r1c, g1c, b1c] = [x, c, 0];
      else if (hh < 180) [r1c, g1c, b1c] = [0, c, x];
      else if (hh < 240) [r1c, g1c, b1c] = [0, x, c];
      else if (hh < 300) [r1c, g1c, b1c] = [x, 0, c];
      else [r1c, g1c, b1c] = [c, 0, x];
      const to2 = (n) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
      return `#${to2(r1c)}${to2(g1c)}${to2(b1c)}`;
    };

    const drawVisor = () => {
      const w = visor.width;
      const h = visor.height;
      ctx.fillStyle = `hsl(${curH}, 100%, 50%)`;
      ctx.fillRect(0, 0, w, h);

      const whiteGrad = ctx.createLinearGradient(0, 0, w, 0);
      whiteGrad.addColorStop(0, 'rgba(255,255,255,1)');
      whiteGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = whiteGrad;
      ctx.fillRect(0, 0, w, h);

      const blackGrad = ctx.createLinearGradient(0, 0, 0, h);
      blackGrad.addColorStop(0, 'rgba(0,0,0,0)');
      blackGrad.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.fillStyle = blackGrad;
      ctx.fillRect(0, 0, w, h);

      const px = clamp(curS * w, 0, w);
      const py = clamp((1 - curV) * h, 0, h);
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    };

    const refreshDocPalette = () => {
      const docColors = model.collectDocumentColors ? model.collectDocumentColors() : [];
      docWrap.classList.toggle('hidden', docColors.length === 0);
      docPal.innerHTML = docColors
        .map((c) => `<button type="button" class="swatch" style="background:${c}" data-cp-col="${c}" title="${c}" aria-label="Cor do documento ${c}"></button>`)
        .join('');
    };

    const applyColorToActive = (rawHex, syncHexText = true, syncHsv = true) => {
      if (!activeInput) return;
      const valid = utils.normalizeHex(rawHex, '');
      if (!valid) return;

      if (syncHsv) {
        const hsv = hexToHsv(valid);
        if (hsv.s > 0.001) curH = hsv.h;
        curS = hsv.s;
        curV = hsv.v;
        hueInp.value = String(curH);
        drawVisor();
      }

      preview.style.background = valid;
      if (syncHexText || document.activeElement !== hexInp) hexInp.value = valid.toUpperCase();
      activeInput.value = valid;
      activeInput.dispatchEvent(new Event('input', { bubbles: true }));
      refreshDocPalette();
    };

    const pickFromVisor = (clientX, clientY) => {
      const rect = visor.getBoundingClientRect();
      curS = clamp((clientX - rect.left) / rect.width, 0, 1);
      curV = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
      drawVisor();
      applyColorToActive(hsvToHex(curH, curS, curV), true, false);
    };

    stdPal.innerHTML = CONST.PALETTE
      .map((c) => `<button type="button" class="swatch" style="background:${c}" data-cp-col="${c}" title="${c}" aria-label="Cor ${c}"></button>`)
      .join('');

    const openForInput = (targetInput) => {
      const wasSameOpen = !pop.classList.contains('hidden') && activeInput === targetInput;
      render.hidePopovers();
      if (wasSameOpen) { activeInput = null; return; }

      activeInput = targetInput;
      const curHex = utils.normalizeHex(targetInput.value, '#000000');
      const hsv = hexToHsv(curHex);
      curH = hsv.s > 0.001 ? hsv.h : curH;
      curS = hsv.s;
      curV = hsv.v;

      hueInp.value = String(curH);
      preview.style.background = curHex;
      hexInp.value = curHex.toUpperCase();
      drawVisor();

      noneBtn.classList.toggle('hidden', !NONE_BUTTON_MAP[targetInput.id]);
      refreshDocPalette();

      pop.classList.remove('hidden');
      const r = targetInput.getBoundingClientRect();
      const popW = pop.offsetWidth || 244;
      const popH = pop.offsetHeight || 290;
      const left = clamp(r.left, 8, window.innerWidth - popW - 8);
      const top = r.bottom + 6 + popH <= window.innerHeight ? r.bottom + 6 : Math.max(8, r.top - popH - 6);
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    };

    pop.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.addEventListener('pointerdown', (e) => {
      if (pop.classList.contains('hidden')) return;
      if (e.target.closest?.('#colorPop, input[type="color"].col-btn')) return;
      pop.classList.add('hidden');
      activeInput = null;
    }, evOpts);

    document.addEventListener(
      'click',
      (e) => {
        const colInput = e.target.closest?.('input[type="color"].col-btn');
        if (!colInput) return;
        e.preventDefault();
        e.stopPropagation();
        openForInput(colInput);
      },
      signal ? { capture: true, signal } : true
    );

    visor.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { visor.setPointerCapture?.(e.pointerId); } catch {}
      pickFromVisor(e.clientX, e.clientY);
      const onMove = (mv) => {
        if (mv.pointerId === e.pointerId) pickFromVisor(mv.clientX, mv.clientY);
      };
      const onUp = (up) => {
        if (up.pointerId !== e.pointerId) return;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });

    hueInp.addEventListener('input', (e) => {
      curH = Number(e.target.value) || 0;
      drawVisor();
      applyColorToActive(hsvToHex(curH, curS, curV), true, false);
    });

    hexInp.addEventListener('input', (e) => {
      const raw = e.target.value.trim();
      const withHash = raw.startsWith('#') ? raw : `#${raw}`;
      if (/^#[0-9a-f]{6}$/i.test(withHash)) applyColorToActive(withHash, false, true);
    });

    hexInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const raw = hexInp.value.trim();
        const withHash = raw.startsWith('#') ? raw : `#${raw}`;
        const normalized = utils.normalizeHex(withHash, '');
        if (normalized) applyColorToActive(normalized, true, true);
        pop.classList.add('hidden');
        activeInput = null;
      } else if (e.key === 'Escape') {
        e.preventDefault();
        pop.classList.add('hidden');
        activeInput = null;
      }
      e.stopPropagation();
    });

    pop.addEventListener('click', (e) => {
      const swatch = e.target.closest('[data-cp-col]');
      if (!swatch) return;
      applyColorToActive(swatch.dataset.cpCol, true, true);
    });

    noneBtn.addEventListener('click', () => {
      if (!activeInput) return;
      const mappedId = NONE_BUTTON_MAP[activeInput.id];
      if (mappedId) $(mappedId)?.click();
      pop.classList.add('hidden');
      activeInput = null;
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
      preferInternalPaste = false;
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

      if (!preferInternalPaste && imageFiles.length) { e.preventDefault(); insertImageFiles(imageFiles); }
      else if (S.clipboard.length) { e.preventDefault(); pasteSel(); }
      else if (imageFiles.length) { e.preventDefault(); insertImageFiles(imageFiles); }
    }, evOpts);
  }

  function bindKeyboardAndResizeEvents(signal) {
    const evOpts = signal ? { signal } : undefined;

    window.addEventListener('keydown', (e) => {
      if (S.present.active) {
        const key = e.key;
        if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(key)) {
          e.preventDefault();
          if (!S.present.grid) goPresentSlide(1);
        } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(key)) {
          e.preventDefault();
          if (!S.present.grid) goPresentSlide(-1);
        } else if (key === 'Home') {
          e.preventDefault();
          S.present.idx = 0;
          renderPresentSlide(-1);
        } else if (key === 'End') {
          e.preventDefault();
          S.present.idx = S.doc.pages.length - 1;
          renderPresentSlide(1);
        } else if (key.toLowerCase() === 'l') {
          S.present.laser = !S.present.laser;
          syncPresentOverlays();
        } else if (key.toLowerCase() === 'b') {
          S.present.curtain = S.present.curtain === 'black' ? '' : 'black';
          syncPresentOverlays();
        } else if (key.toLowerCase() === 'w') {
          S.present.curtain = S.present.curtain === 'white' ? '' : 'white';
          syncPresentOverlays();
        } else if (key.toLowerCase() === 'n') {
          S.present.notes = !S.present.notes;
          syncPresentOverlays();
        } else if (key.toLowerCase() === 'g') {
          S.present.grid = !S.present.grid;
          syncPresentOverlays();
          renderPresentGrid();
        } else if (key === 'Escape') {
          e.preventDefault();
          if (S.present.grid) { S.present.grid = false; syncPresentOverlays(); renderPresentGrid(); }
          else if (S.present.curtain) { S.present.curtain = ''; syncPresentOverlays(); }
          else exitPresentation();
        }
        return;
      }

      if (e.key === 'F5') {
        e.preventDefault();
        startPresentation();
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
        $('ocrScanBox')?.classList.add('hidden');
        S.textSelection = null;
        closePdfPreview();
        render.syncToolbarPrefs();
        render.renderSelection();
        render.syncInspector(true);
        render.renderLayers();
      } else if (k === 'v') {
        setTool('select');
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
        $('viewport')?.classList.remove('pan-mode');
      }
      if (e.key === 'Alt') {
        S.altDown = false;
        render.renderMeasures?.(null);
      }
    }, evOpts);

    window.addEventListener('resize', () => {
      render.renderRulers();
      if (S.present.active) renderPresentSlide(0);
    }, evOpts);

    if (window.ResizeObserver && $('viewport')?.parentElement) {
      mountResizeObserver = new ResizeObserver(render.renderRulers);
      mountResizeObserver.observe($('viewport').parentElement);
    }
  }

  // =========================================================================
  // 4. CICLO DE VIDA (MOUNT / UNMOUNT) PARA NEXT.JS SPA E RETROCOMPATIBILIDADE
  // =========================================================================
  /**
   * Gerenciador de Acessibilidade (Focus Trap + Restauração de Foco) para todos os modais.
   * Mantém a navegação por Tab / Shift+Tab contida dentro do modal aberto e devolve o foco
   * ao controle original assim que o diálogo é fechado.
   */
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

  function unmount() {
    clearTimeout(fitZoomTimer);
    clearTimeout(presBarTimer);
    fitZoomTimer = null;

    if (mountAbort) {
      mountAbort.abort();
      mountAbort = null;
    }
    if (mountResizeObserver) {
      mountResizeObserver.disconnect();
      mountResizeObserver = null;
    }

    if (S.present.active) exitPresentation(true);
    closePdfPreview();
    render.hideFloatingTextBar?.();
    render.closeInline?.(true);
    App.pdfOcr?.cancelOcr?.();
    storage.flushSaveSync?.();
    $('colorPop')?.remove();

    S.spaceDown = false;
    S.altDown = false;
    S.hoverId = null;
    S.formatPainter = null;
  }

  async function mount() {
    unmount();

    const controller = new AbortController();
    mountAbort = controller;
    const { signal } = controller;

    if (!dataLoadedOnce) {
      await storage.loadSavedState();
      await fonts.loadSavedFontsFromIDB();
      dataLoadedOnce = true;
    }
    if (signal.aborted) return;

    // Sincroniza tema inicial com o site (ak_theme), adotando modo claro Google por padrão
    try {
      const siteTheme = localStorage.getItem('ak_theme');
      if (siteTheme === 'light' || siteTheme === 'dark') {
        S.prefs.darkMode = siteTheme === 'dark';
      } else if (!localStorage.getItem(CONST.STORAGE_PREFS)) {
        S.prefs.darkMode = false;
      }
    } catch {}

    const fams = new Set(S.prefs.googleFonts || []);
    if (S.doc.theme?.titleFont && !CONST.STD_FONTS.includes(S.doc.theme.titleFont)) fams.add(S.doc.theme.titleFont);
    if (S.doc.theme?.bodyFont && !CONST.STD_FONTS.includes(S.doc.theme.bodyFont)) fams.add(S.doc.theme.bodyFont);
    S.doc.pages.forEach((p) =>
      p.elements.forEach((el) =>
        [el.fontFamily, el.fieldFont].forEach((f) => {
          if (f && !CONST.STD_FONTS.includes(f) && !S.localFonts[f]) fams.add(f);
        })
      )
    );
    fams.forEach(fonts.loadGoogleFontCss);

    if (document.fonts) {
      document.fonts.addEventListener('loadingdone', () => {
        if (!$('stage')) return;
        render.renderStage();
        render.scheduleThumbRender();
      }, { signal });
      document.fonts.ready.then(() => {
        if (signal.aborted || !$('stage')) return;
        render.renderStage();
        render.scheduleThumbRender();
      });
    }

    fonts.refreshFontSelects();
    bindTopbarAndStatusEvents();
    bindToolRailAndToolbarEvents(signal);
    bindInspectorEvents();
    bindPageAndLayersTabEvents();
    bindModalsAndContextEvents(signal);
    bindColorPopoverEvents(signal);
    bindFileDropAndPasteEvents(signal);
    bindKeyboardAndResizeEvents(signal);
    pointer.initPointerEngine(signal);
    initModalFocusTrap(signal);

    // Garante dimensões DPR nítidas nos <canvas> das réguas recém-montados pelo React
    const dpr = window.devicePixelRatio || 1;
    const rH = $('rulerH');
    const rV = $('rulerV');
    if (rH) {
      rH.width = Math.max(1, Math.round(rH.getBoundingClientRect().width * dpr));
      rH.height = Math.round(22 * dpr);
    }
    if (rV) {
      rV.width = Math.round(22 * dpr);
      rV.height = Math.max(1, Math.round(rV.getBoundingClientRect().height * dpr));
    }

    render.renderAll();
    fitZoomTimer = setTimeout(() => {
      if (!signal.aborted && $('viewport')) fitZoom();
    }, 60);
  }

  App.actions = {
    setTool,
    setZoom,
    stepZoom,
    fitZoom,
    toggleSidebar,
    toggleFocusPanels,
    openInspectorTab,
    copySel,
    pasteSel,
    dupSel,
    delSel,
    groupSel,
    ungroupSel,
    reorderSel,
    distributeSel,
    matchSizeSel,
    openGridRepeatModal,
    rotatePageByIndex90,
    openTemplatesModal,
    openMergePdfModal,
    togglePageGridView,
    toggleSpeakerNotes,
    startPresentation,
    exitPresentation,
  };

  App.mount = mount;
  App.unmount = unmount;

  // Retrocompatibilidade caso seja aberto fora do Next.js
  if (!window.__SLIDEPDF_NEXT_HOST__) {
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', () => {
        mount().catch((err) => {
          console.error(err);
          toast('Erro na inicialização da aplicação.', true);
        });
      });
    } else {
      mount().catch((err) => {
        console.error(err);
        toast('Erro na inicialização da aplicação.', true);
      });
    }
  }
})();
