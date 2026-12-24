(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { CONST, S, P, utils, model } = App;
  const { $, clamp, sanitizeImageSrc } = utils;

  // =========================================================================
  // 1. INDEXEDDB (FONTES, IMAGENS, PDFS BASE E BACKUP DO DOCUMENTO)
  // =========================================================================
  let idbPromise = null;

  function openIDB() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      try {
        const req = indexedDB.open(CONST.IDB_NAME, CONST.IDB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('local')) db.createObjectStore('local', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('gf')) db.createObjectStore('gf', { keyPath: 'key' });
          if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
          if (!db.objectStoreNames.contains('pdfs')) db.createObjectStore('pdfs', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { idbPromise = null; resolve(null); };
      } catch {
        idbPromise = null;
        resolve(null);
      }
    });
    return idbPromise;
  }

  async function idbOp(storeName, mode, fn) {
    const db = await openIDB();
    if (!db) return mode === 'readonly' ? [] : undefined;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, mode);
        const req = fn(tx.objectStore(storeName));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(mode === 'readonly' ? [] : undefined);
      } catch {
        resolve(mode === 'readonly' ? [] : undefined);
      }
    });
  }

  async function idbDeleteMany(storeName, keys) {
    if (!Array.isArray(keys) || !keys.length) return;
    const db = await openIDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        for (const k of keys) store.delete(k);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async function saveAsset(id, dataUrl) {
    if (!id || !dataUrl) return;
    await idbOp('assets', 'readwrite', (st) => st.put({ id, dataUrl }));
  }

  async function savePdfAsset(id, bytes) {
    if (!id || !bytes) return;
    await idbOp('pdfs', 'readwrite', (st) => st.put({ id, bytes }));
  }

  function collectDocAssetIds(rawDoc) {
    const imgIds = new Set();
    const pdfIds = new Set();
    const src = Array.isArray(rawDoc)
      ? { pages: rawDoc }
      : (rawDoc?.doc?.pages ? rawDoc.doc : rawDoc?.project?.pages ? rawDoc.project : rawDoc);

    for (const page of src?.pages || []) {
      if (page?.bgAssetId && typeof page.bgAssetId === 'string') imgIds.add(page.bgAssetId);
      if (page?.bgPdfId && typeof page.bgPdfId === 'string') pdfIds.add(page.bgPdfId);
      for (const el of page?.elements || []) {
        if (el?.assetId && typeof el.assetId === 'string') imgIds.add(el.assetId);
      }
    }
    return { imgIds, pdfIds };
  }

  async function loadAssetsForDoc(rawDoc) {
    if (!rawDoc) return;
    const { imgIds, pdfIds } = collectDocAssetIds(rawDoc);

    const missingImgs = Array.from(imgIds).filter((id) => !S.assets[id]);
    const missingPdfs = Array.from(pdfIds).filter((id) => !S.pdfAssets[id]);

    if (missingImgs.length) {
      await Promise.all(
        missingImgs.map(async (id) => {
          try {
            const it = await idbOp('assets', 'readonly', (st) => st.get(id));
            const safe = sanitizeImageSrc(it?.dataUrl);
            if (it?.id && safe) S.assets[it.id] = safe;
          } catch {}
        })
      );
    }

    if (missingPdfs.length) {
      await Promise.all(
        missingPdfs.map(async (id) => {
          try {
            const it = await idbOp('pdfs', 'readonly', (st) => st.get(id));
            if (it?.id && it.bytes) {
              S.pdfAssets[it.id] = it.bytes instanceof Uint8Array ? it.bytes : new Uint8Array(it.bytes);
            }
          } catch {}
        })
      );
    }
  }

  function pruneUnusedRamAssets(doc = S.doc) {
    const { imgIds, pdfIds } = collectDocAssetIds(doc);
    for (const item of S.clipboard || []) {
      if (item?.assetId) imgIds.add(item.assetId);
    }
    const historySnaps = [...(S.past || []), ...(S.future || [])];
    if (S.pendingSnap) historySnaps.push(S.pendingSnap);

    for (const id of Object.keys(S.assets)) {
      if (!imgIds.has(id) && !historySnaps.some((snap) => snap.includes(id))) {
        delete S.assets[id];
      }
    }
    for (const id of Object.keys(S.pdfAssets)) {
      if (!pdfIds.has(id) && !historySnaps.some((snap) => snap.includes(id))) {
        delete S.pdfAssets[id];
      }
    }
  }

  async function loadAllAssets() {
    try {
      const items = await idbOp('assets', 'readonly', (st) => st.getAll());
      for (const it of items || []) {
        const safe = sanitizeImageSrc(it.dataUrl);
        if (it.id && safe) S.assets[it.id] = safe;
      }
    } catch {}

    try {
      const pdfItems = await idbOp('pdfs', 'readonly', (st) => st.getAll());
      for (const it of pdfItems || []) {
        if (it.id && it.bytes) {
          S.pdfAssets[it.id] = it.bytes instanceof Uint8Array ? it.bytes : new Uint8Array(it.bytes);
        }
      }
    } catch {}
  }

  function collectReferencedAssets(doc = S.doc) {
    const out = {};
    for (const page of doc.pages || []) {
      if (page.bgAssetId && S.assets[page.bgAssetId]) {
        out[page.bgAssetId] = S.assets[page.bgAssetId];
      }
      for (const el of page.elements || []) {
        if (el.assetId && S.assets[el.assetId]) {
          out[el.assetId] = S.assets[el.assetId];
        }
      }
    }
    return out;
  }

  function collectReferencedPdfAssets(doc = S.doc) {
    const out = {};
    for (const page of doc.pages || []) {
      if (page.bgPdfId && S.pdfAssets[page.bgPdfId]) {
        out[page.bgPdfId] = model.bytesToBase64(S.pdfAssets[page.bgPdfId]);
      }
    }
    return out;
  }

  async function garbageCollectAssets() {
    const historySnaps = [...(S.past || []), ...(S.future || [])];
    if (S.pendingSnap) historySnaps.push(S.pendingSnap);

    // Coleta também todos os assets referenciados por outros documentos salvos na biblioteca local
    const savedDocs = (await idbOp('docs', 'readonly', (st) => st.getAll())) || [];
    const liveImgs = new Set(Object.keys(collectReferencedAssets(S.doc)));
    const livePdfs = new Set((S.doc.pages || []).map((p) => p.bgPdfId).filter(Boolean));

    for (const item of S.clipboard || []) {
      if (item?.assetId) liveImgs.add(item.assetId);
    }

    for (const rec of savedDocs) {
      const pages = rec?.doc?.pages || [];
      for (const p of pages) {
        if (p.bgAssetId) liveImgs.add(p.bgAssetId);
        if (p.bgPdfId) livePdfs.add(p.bgPdfId);
        for (const el of p.elements || []) {
          if (el.assetId) liveImgs.add(el.assetId);
        }
      }
    }

    const idbImgKeys = (await idbOp('assets', 'readonly', (st) => st.getAllKeys())) || [];
    const allImgIds = Array.from(new Set([...Object.keys(S.assets), ...idbImgKeys]));
    if (allImgIds.length) {
      const orphanImgs = allImgIds.filter(
        (id) => !liveImgs.has(id) && !historySnaps.some((snap) => snap.includes(id))
      );
      for (const id of orphanImgs) delete S.assets[id];
      if (orphanImgs.length) await idbDeleteMany('assets', orphanImgs);
    }

    const idbPdfKeys = (await idbOp('pdfs', 'readonly', (st) => st.getAllKeys())) || [];
    const allPdfIds = Array.from(new Set([...Object.keys(S.pdfAssets), ...idbPdfKeys]));
    if (allPdfIds.length) {
      const orphanPdfs = allPdfIds.filter(
        (id) => !livePdfs.has(id) && !historySnaps.some((snap) => snap.includes(id))
      );
      for (const id of orphanPdfs) delete S.pdfAssets[id];
      if (orphanPdfs.length) await idbDeleteMany('pdfs', orphanPdfs);
    }
  }

  const emptyPdfTextEdit = () => ({
    active: false,
    pageIdx: -1,
    source: 'pdf',
    blocks: [],
    fullText: '',
  });

  let gcTimer = null;
  let lastGcAt = 0;

  function scheduleIdleGC(force = false) {
    const hasAssets = force || Object.keys(S.assets).length > 0 || Object.keys(S.pdfAssets).length > 0;
    if (!hasAssets) return;
    if (gcTimer) return;

    const now = Date.now();
    const waitMs = Math.max(4000, 45000 - (now - lastGcAt));
    gcTimer = setTimeout(() => {
      gcTimer = null;
      const run = () => {
        lastGcAt = Date.now();
        garbageCollectAssets().catch(() => {});
      };
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(run, { timeout: 5000 });
      } else {
        run();
      }
    }, waitMs);
  }

  function buildExportPayload() {
    return {
      app: 'SlidePDFStudio',
      schemaVersion: 19,
      unit: 'pt',
      title: S.doc.title,
      meta: S.doc.meta,
      theme: S.doc.theme,
      pages: S.doc.pages,
      assets: collectReferencedAssets(S.doc),
      pdfAssets: collectReferencedPdfAssets(S.doc),
      googleFonts: S.prefs.googleFonts,
    };
  }

  function buildDocStoragePayload() {
    if (!S.currentDocId) S.currentDocId = utils.uid('doc');
    return {
      app: 'SlidePDFStudio',
      schemaVersion: 19,
      unit: 'pt',
      docId: S.currentDocId,
      updatedAt: Date.now(),
      title: S.doc.title,
      meta: S.doc.meta,
      theme: S.doc.theme,
      pages: S.doc.pages,
    };
  }

  function buildLibraryRecord(payload) {
    return {
      id: payload.docId || S.currentDocId || utils.uid('doc'),
      title: payload.title || 'Documento sem título',
      pageCount: Array.isArray(payload.pages) ? payload.pages.length : 1,
      updatedAt: payload.updatedAt || Date.now(),
      localFileName: S.localFileName || '',
      doc: payload,
    };
  }

  function flushSaveSync() {
    if (S.saveTimer) {
      clearTimeout(S.saveTimer);
      S.saveTimer = null;
    }
    flushPendingSnap();
    const payload = buildDocStoragePayload();
    try {
      localStorage.setItem(CONST.STORAGE_DOC, JSON.stringify(payload));
      localStorage.setItem(CONST.STORAGE_PREFS, JSON.stringify(S.prefs));
    } catch {
      // Mantém o último backup válido no localStorage caso o IndexedDB seja interrompido no fechamento
    }
    idbOp('meta', 'readwrite', (st) => st.put({ key: 'current_doc', value: payload }));
    idbOp('docs', 'readwrite', (st) => st.put(buildLibraryRecord(payload)));
  }

  function scheduleSave() {
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(async () => {
      S.saveTimer = null;
      const payload = buildDocStoragePayload();

      let savedOk = false;
      try {
        localStorage.setItem(CONST.STORAGE_DOC, JSON.stringify(payload));
        localStorage.setItem(CONST.STORAGE_PREFS, JSON.stringify(S.prefs));
        savedOk = true;
      } catch {
        try { localStorage.removeItem(CONST.STORAGE_DOC); } catch {}
      }

      try {
        await idbOp('meta', 'readwrite', (st) => st.put({ key: 'current_doc', value: payload }));
        await idbOp('docs', 'readwrite', (st) => st.put(buildLibraryRecord(payload)));
        savedOk = true;
      } catch {}

      scheduleIdleGC();

      const tag = $('saveTag');
      if (tag && S.syncMode === 'browser') {
        if (savedOk) {
          const d = new Date();
          tag.textContent = `Salvo às ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        } else {
          tag.textContent = 'Falha ao salvar';
        }
      }

      App.docsManager?.notifyDocumentChanged?.();
    }, 350);
  }

  async function loadSavedState() {
    try {
      const rawPrefs = localStorage.getItem(CONST.STORAGE_PREFS) || localStorage.getItem(CONST.STORAGE_PREFS_LEGACY);
      if (rawPrefs) {
        S.prefs = { ...CONST.DEFAULT_PREFS, ...JSON.parse(rawPrefs) };
        if (S.prefs.defaultFieldMode === 'auto12') S.prefs.defaultFieldMode = 'auto';
        if (S.prefs.ocrEngine === 'gemini') S.prefs.ocrEngine = 'local';
        delete S.prefs.geminiApiKey;
      }
    } catch {}

    let lsDoc = null;
    try {
      const lsV12 = localStorage.getItem(CONST.STORAGE_DOC);
      if (lsV12) lsDoc = JSON.parse(lsV12);
    } catch {}

    let idbDoc = null;
    try {
      const rec = await idbOp('meta', 'readonly', (st) => st.get('current_doc'));
      if (rec && rec.value) idbDoc = rec.value;
    } catch {}

    let rawDoc = null;
    if (lsDoc && idbDoc) {
      const lsTs = Number(lsDoc.updatedAt) || 0;
      const idbTs = Number(idbDoc.updatedAt) || 0;
      rawDoc = idbTs >= lsTs ? idbDoc : lsDoc;
    } else {
      rawDoc = idbDoc || lsDoc;
    }

    if (!rawDoc) {
      try {
        const lsLegacy = localStorage.getItem(CONST.STORAGE_DOC_LEGACY);
        if (lsLegacy) rawDoc = JSON.parse(lsLegacy);
      } catch {}
    }

    if (rawDoc) {
      await loadAssetsForDoc(rawDoc);
      S.currentDocId = rawDoc.docId || utils.uid('doc');
      S.doc = model.normalizeDoc(rawDoc);
    } else {
      S.currentDocId = utils.uid('doc');
    }

    // Garante que o documento atual já aparece na biblioteca "Meus Documentos"
    try {
      const existing = await idbOp('docs', 'readonly', (st) => st.get(S.currentDocId));
      if (!existing) {
        const initPayload = buildDocStoragePayload();
        await idbOp('docs', 'readwrite', (st) => st.put(buildLibraryRecord(initPayload)));
      }
    } catch {}

    scheduleIdleGC(true);
  }

  async function clearAllCache() {
    clearTimeout(S.saveTimer);
    S.saveTimer = null;
    clearTimeout(S.histTimer);
    clearTimeout(gcTimer);
    gcTimer = null;
    S.pendingSnap = null;

    try {
      localStorage.removeItem(CONST.STORAGE_DOC);
      localStorage.removeItem(CONST.STORAGE_DOC_LEGACY);
      localStorage.removeItem(CONST.STORAGE_PREFS);
      localStorage.removeItem(CONST.STORAGE_PREFS_LEGACY);
    } catch {}

    for (const storeName of ['local', 'gf', 'assets', 'meta', 'pdfs', 'docs']) {
      await idbOp(storeName, 'readwrite', (st) => st.clear());
    }

    S.assets = {};
    S.pdfAssets = {};
    S.localFonts = {};
    S.gfCache = {};
    S.gfMeta = {};
    S.gfCssLoaded.clear();
    App.fonts?.clearBrowserFonts?.();
    App.pdfOcr?.clearCanvasCache?.();
    App.fontSymbols?.clearCache?.();
    S.past = [];
    S.future = [];
    S.clipboard = [];
    S.doc = model.blankDoc();
    S.currentDocId = utils.uid('doc');
    S.syncMode = 'browser';
    S.localFileHandle = null;
    S.localFileName = '';
    S.prefs = { ...CONST.DEFAULT_PREFS };
    S.pageIdx = 0;
    S.sel = [];
    S.tableSel = null;
    S.editCell = null;
    S.cropId = null;
    S.pdfTextEdit = emptyPdfTextEdit();
    P.snapDoc = null;
  }

  // =========================================================================
  // 2. HISTÓRICO (UNDO / REDO)
  // =========================================================================
  function syncUndoBtns() {
    const u = $('btnUndo');
    const r = $('btnRedo');
    if (u) u.disabled = !S.past.length && !S.pendingSnap;
    if (r) r.disabled = !S.future.length;
  }

  function pushPast(serialized) {
    if (!serialized) return;
    if (S.past.length && S.past[S.past.length - 1] === serialized) return;
    S.past.push(serialized);
    if (S.past.length > CONST.MAX_HISTORY) S.past.shift();
    S.future = [];
    syncUndoBtns();
  }

  function flushPendingSnap() {
    if (!S.pendingSnap) return;
    const snap = S.pendingSnap;
    S.pendingSnap = null;
    clearTimeout(S.histTimer);
    pushPast(snap);
  }

  function snapshot() {
    flushPendingSnap();
    pushPast(JSON.stringify(S.doc));
    scheduleSave();
  }

  function snapshotDebounced() {
    if (!S.pendingSnap) S.pendingSnap = JSON.stringify(S.doc);
    clearTimeout(S.histTimer);
    S.histTimer = setTimeout(flushPendingSnap, 450);
    syncUndoBtns();
    scheduleSave();
  }

  function commitSnapDoc(snapDoc) {
    if (!snapDoc) return;
    flushPendingSnap();
    pushPast(snapDoc);
    scheduleSave();
  }

  function restoreHistorySnapshot(rawParsed) {
    const { imgIds, pdfIds } = collectDocAssetIds(rawParsed);
    const needsIdb =
      Array.from(imgIds).some((id) => !S.assets[id]) ||
      Array.from(pdfIds).some((id) => !S.pdfAssets[id]);

    const applyNow = () => {
      S.doc = model.normalizeDoc(rawParsed);
      S.pageIdx = clamp(S.pageIdx, 0, S.doc.pages.length - 1);
      S.sel = [];
      S.tableSel = null;
      S.cropId = null;
      S.pdfTextEdit = emptyPdfTextEdit();
      App.render?.closeInline?.(true);
      App.render?.renderAll?.();
      scheduleSave();
    };

    if (needsIdb) {
      loadAssetsForDoc(rawParsed).then(applyNow).catch(applyNow);
    } else {
      applyNow();
    }
  }

  function undo() {
    flushPendingSnap();
    if (!S.past.length) return;
    S.future.push(JSON.stringify(S.doc));
    restoreHistorySnapshot(JSON.parse(S.past.pop()));
  }

  function redo() {
    flushPendingSnap();
    if (!S.future.length) return;
    S.past.push(JSON.stringify(S.doc));
    if (S.past.length > CONST.MAX_HISTORY) S.past.shift();
    restoreHistorySnapshot(JSON.parse(S.future.pop()));
  }

  App.storage = {
    openIDB,
    idbOp,
    saveAsset,
    savePdfAsset,
    loadAssetsForDoc,
    pruneUnusedRamAssets,
    loadAllAssets,
    collectReferencedAssets,
    collectReferencedPdfAssets,
    garbageCollectAssets,
    buildExportPayload,
    buildDocStoragePayload,
    buildLibraryRecord,
    flushSaveSync,
    scheduleSave,
    loadSavedState,
    clearAllCache,
    syncUndoBtns,
    flushPendingSnap,
    snapshot,
    snapshotDebounced,
    commitSnapDoc,
    undo,
    redo,
  };
})();
