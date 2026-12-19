(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { CONST, S, utils, model, storage, fonts, render } = App;
  const { $, esc, uid, toast, confirmDialog } = utils;

  let localSyncTimer = null;
  let localWriteInFlight = false;
  let localWriteQueued = false;

  function fmtTimeHHMM(ts = Date.now()) {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function fmtRelativeDate(ts) {
    if (!ts) return 'Agora';
    const d = new Date(ts);
    const now = new Date();
    const sameDay =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (sameDay) return `Hoje às ${hhmm}`;
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} às ${hhmm}`;
  }

  function setSaveTagText(text, isError = false) {
    const tag = $('saveTag');
    if (!tag) return;
    tag.textContent = text;
    tag.style.color = isError ? 'var(--danger)' : '';
  }

  function isFileSystemSupported() {
    return typeof window.showSaveFilePicker === 'function' && typeof window.showOpenFilePicker === 'function';
  }

  // =========================================================================
  // 1. SINCRONIZAÇÃO DE STATUS NA INTERFACE
  // =========================================================================
  function syncHeaderUI() {
    const statusPill = $('docsSyncStatusPill');
    const localCardStatus = $('localSyncStatusText');
    const btnUnlink = $('btnUnlinkLocalFile');

    if (statusPill) {
      if (S.syncMode === 'local-file' && S.localFileHandle) {
        statusPill.textContent = `Salvamento contínuo: ${S.localFileName || 'arquivo local'}`;
        statusPill.style.color = 'var(--ac)';
        statusPill.style.borderColor = 'var(--ac)';
      } else {
        statusPill.textContent = 'Salvando neste navegador';
        statusPill.style.color = '';
        statusPill.style.borderColor = '';
      }
    }

    if (localCardStatus) {
      if (S.syncMode === 'local-file' && S.localFileHandle) {
        localCardStatus.innerHTML = `Conectado a <b>${esc(S.localFileName)}</b> — toda alteração é gravada automaticamente nesse arquivo do seu PC.`;
      } else if (!isFileSystemSupported()) {
        localCardStatus.textContent =
          'Seu navegador não suporta gravação contínua direta no disco (use Chrome ou Edge). Os documentos continuam salvos localmente no navegador e você pode baixar cópias .json.';
      } else {
        localCardStatus.textContent =
          'Escolha um arquivo .json em qualquer pasta do seu PC para salvar continuamente cada alteração direto no seu disco.';
      }
    }

    btnUnlink?.classList.toggle('hidden', !(S.syncMode === 'local-file' && S.localFileHandle));
  }

  // =========================================================================
  // 2. BIBLIOTECA "MEUS DOCUMENTOS" NO INDEXEDDB DO USUÁRIO
  // =========================================================================
  async function listLocalDocs() {
    const raw = (await storage.idbOp('docs', 'readonly', (st) => st.getAll())) || [];
    return raw.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
  }

  async function saveCurrentToLocalLibrary() {
    const payload = storage.buildDocStoragePayload();
    const rec = storage.buildLibraryRecord(payload);
    await storage.idbOp('meta', 'readwrite', (st) => st.put({ key: 'current_doc', value: payload }));
    await storage.idbOp('docs', 'readwrite', (st) => st.put(rec));
    return rec;
  }

  function applyLoadedDocIntoEditor(rawDoc, { docId = '', syncMode = 'browser', localHandle = null, localName = '' } = {}) {
    render.commitActiveControl();
    render.closeInline(true);
    storage.flushPendingSnap();

    S.past = [];
    S.future = [];
    S.doc = model.normalizeDoc(rawDoc);
    storage.pruneUnusedRamAssets?.(S.doc);
    App.pdfOcr?.clearCanvasCache?.();
    S.currentDocId = docId || rawDoc?.docId || uid('doc');
    S.syncMode = syncMode;
    S.localFileHandle = localHandle;
    S.localFileName = localName;

    if (Array.isArray(rawDoc?.googleFonts)) {
      S.prefs.googleFonts = Array.from(new Set([...(S.prefs.googleFonts || []), ...rawDoc.googleFonts]));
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
    S.tableSel = null;
    S.pageGridView = false;

    fonts.refreshFontSelects();
    render.renderAll();
    syncHeaderUI();
    App.actions?.fitZoom?.();
  }

  async function openLocalDoc(docId) {
    if (!docId) return;
    await saveCurrentToLocalLibrary();
    const rec = await storage.idbOp('docs', 'readonly', (st) => st.get(docId));
    if (!rec?.doc) return toast('Documento não encontrado no navegador.', true);

    await storage.loadAssetsForDoc?.(rec.doc);
    applyLoadedDocIntoEditor(rec.doc, { docId: rec.id, syncMode: 'browser' });
    storage.scheduleSave();
    $('docsModal')?.classList.add('hidden');
    toast(`Aberto: "${S.doc.title}"`);
  }

  async function createNewDocInLibrary() {
    await saveCurrentToLocalLibrary();
    const fresh = model.blankDoc();
    const newId = uid('doc');
    applyLoadedDocIntoEditor(fresh, { docId: newId, syncMode: 'browser' });
    await saveCurrentToLocalLibrary();
    $('docsModal')?.classList.add('hidden');
    toast('Novo documento criado!');
  }

  async function duplicateLocalDoc(docId) {
    const rec = await storage.idbOp('docs', 'readonly', (st) => st.get(docId));
    if (!rec?.doc) return;
    const copyDoc = JSON.parse(JSON.stringify(rec.doc));
    const newId = uid('doc');
    copyDoc.docId = newId;
    copyDoc.title = `${rec.title || 'Documento'} (cópia)`;
    copyDoc.updatedAt = Date.now();
    await storage.idbOp('docs', 'readwrite', (st) =>
      st.put({
        id: newId,
        title: copyDoc.title,
        pageCount: copyDoc.pages?.length || 1,
        updatedAt: copyDoc.updatedAt,
        localFileName: '',
        doc: copyDoc,
      })
    );
    await renderLocalDocsList();
    toast('Cópia criada em Meus Documentos!');
  }

  async function deleteLocalDoc(docId) {
    const all = await listLocalDocs();
    const target = all.find((d) => d.id === docId);
    if (!target) return;

    const ok = await confirmDialog({
      title: 'Excluir documento salvo?',
      message: `Tem certeza que deseja excluir "${target.title}" da lista deste navegador?`,
      okText: 'Excluir',
      danger: true,
    });
    if (!ok) return;

    await storage.idbOp('docs', 'readwrite', (st) => st.delete(docId));

    if (S.currentDocId === docId) {
      const remaining = all.filter((d) => d.id !== docId);
      if (remaining.length) {
        await openLocalDoc(remaining[0].id);
      } else {
        await createNewDocInLibrary();
      }
    }

    await storage.garbageCollectAssets();
    await renderLocalDocsList();
    toast('Documento excluído.');
  }

  async function renderLocalDocsList() {
    const list = $('localDocsList');
    if (!list) return;

    const query = ($('docsSearch')?.value || '').trim().toLowerCase();
    const docs = await listLocalDocs();
    const filtered = query
      ? docs.filter((d) => String(d.title || '').toLowerCase().includes(query))
      : docs;

    if (!filtered.length) {
      list.innerHTML = '<div class="lbl" style="text-align:center;padding:18px">Nenhum documento encontrado.</div>';
      return;
    }

    list.innerHTML = filtered
      .map((d) => {
        const isCurrent = d.id === S.currentDocId;
        const syncTag =
          isCurrent && S.syncMode === 'local-file'
            ? '<span class="doc-tag is-pc">PC Contínuo</span>'
            : isCurrent
              ? '<span class="doc-tag is-active">Aberto agora</span>'
              : '';

        return `
          <div class="doc-row${isCurrent ? ' is-current' : ''}" data-doc-id="${esc(d.id)}">
            <div class="doc-row-main" data-doc-open="${esc(d.id)}" role="button" tabindex="0">
              <div class="doc-row-title-line">
                <strong class="doc-row-title">${esc(d.title || 'Documento sem título')}</strong>
                ${syncTag}
              </div>
              <span class="lbl">${d.pageCount || 1} ${(d.pageCount || 1) === 1 ? 'página' : 'páginas'} • ${esc(fmtRelativeDate(d.updatedAt))}</span>
            </div>
            <div class="group">
              ${isCurrent ? '' : `<button type="button" class="btn btn-p gs-mini-btn" data-doc-open="${esc(d.id)}">Abrir</button>`}
              <button type="button" class="btn btn-o gs-mini-btn" data-doc-dup="${esc(d.id)}" title="Duplicar documento">Duplicar</button>
              <button type="button" class="btn btn-o btn-d gs-mini-btn" data-doc-del="${esc(d.id)}" title="Excluir documento">Excluir</button>
            </div>
          </div>`;
      })
      .join('');
  }

  // =========================================================================
  // 3. SALVAMENTO CONTÍNUO DIRETO EM ARQUIVO NO PC (FILE SYSTEM ACCESS API)
  // =========================================================================
  async function writeToLinkedLocalFile(silent = true) {
    if (!S.localFileHandle) return false;
    if (localWriteInFlight) {
      localWriteQueued = true;
      return true;
    }

    localWriteInFlight = true;
    if (!silent) setSaveTagText('Salvando no PC...');

    try {
      const payload = storage.buildExportPayload();
      const writable = await S.localFileHandle.createWritable();
      await writable.write(JSON.stringify(payload, null, 2));
      await writable.close();
      setSaveTagText(`Salvo no PC às ${fmtTimeHHMM()}`);
      return true;
    } catch (err) {
      console.error(err);
      if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') {
        S.syncMode = 'browser';
        S.localFileHandle = null;
        S.localFileName = '';
        syncHeaderUI();
        setSaveTagText('Permissão do arquivo revogada', true);
        toast('A permissão para gravar no arquivo do PC expirou. Vincule novamente se desejar.', true);
      } else {
        setSaveTagText('Erro ao salvar no PC', true);
      }
      return false;
    } finally {
      localWriteInFlight = false;
      if (localWriteQueued) {
        localWriteQueued = false;
        writeToLinkedLocalFile(true);
      }
    }
  }

  async function linkSaveLocalFile() {
    if (!isFileSystemSupported()) {
      toast('Seu navegador não suporta salvamento contínuo no disco. Baixando cópia .json...');
      $('btnSave')?.click();
      return false;
    }

    try {
      const suggested = `${(S.doc.title || 'documento').replace(/[^a-zA-Z0-9À-ÿ _-]/g, '_').replace(/\s+/g, '_')}.slidepdf.json`;
      const handle = await window.showSaveFilePicker({
        suggestedName: suggested,
        types: [
          {
            description: 'Projeto SlidePDF Studio (.json)',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });

      S.localFileHandle = handle;
      S.localFileName = handle.name || suggested;
      S.syncMode = 'local-file';
      syncHeaderUI();

      const ok = await writeToLinkedLocalFile(false);
      if (ok) {
        await renderLocalDocsList();
        toast(`Salvamento contínuo ativado em "${S.localFileName}"!`);
      }
      return ok;
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.error(err);
        toast('Não foi possível vincular o arquivo local.', true);
      }
      return false;
    }
  }

  async function openLinkedLocalFile() {
    if (!isFileSystemSupported()) {
      $('inJson')?.click();
      return false;
    }

    try {
      const [handle] = await window.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: 'Projeto SlidePDF Studio (.json)',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      if (!handle) return false;

      const file = await handle.getFile();
      const rawText = await file.text();
      const parsed = JSON.parse(rawText);

      await saveCurrentToLocalLibrary();
      applyLoadedDocIntoEditor(parsed, {
        docId: uid('doc'),
        syncMode: 'local-file',
        localHandle: handle,
        localName: handle.name || file.name,
      });
      await saveCurrentToLocalLibrary();
      setSaveTagText(`Conectado: ${S.localFileName}`);
      $('docsModal')?.classList.add('hidden');
      toast(`"${S.localFileName}" aberto com salvamento contínuo no PC!`);
      return true;
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.error(err);
        toast('Arquivo JSON inválido ou não pôde ser aberto.', true);
      }
      return false;
    }
  }

  function unlinkLocalFile() {
    S.localFileHandle = null;
    S.localFileName = '';
    S.syncMode = 'browser';
    syncHeaderUI();
    setSaveTagText(`Salvo no navegador às ${fmtTimeHHMM()}`);
    renderLocalDocsList();
    toast('Arquivo do PC desvinculado. O salvamento continua no navegador.');
  }

  // =========================================================================
  // 4. HOOK DE SALVAMENTO CONTÍNUO + MODAL "MEUS DOCUMENTOS"
  // =========================================================================
  function notifyDocumentChanged() {
    if (S.syncMode === 'local-file' && S.localFileHandle) {
      clearTimeout(localSyncTimer);
      setSaveTagText('Salvando no PC...');
      localSyncTimer = setTimeout(() => {
        localSyncTimer = null;
        writeToLinkedLocalFile(true);
      }, 650);
    }
  }

  async function saveNowActiveTarget() {
    if (S.syncMode === 'local-file' && S.localFileHandle) {
      clearTimeout(localSyncTimer);
      const ok = await writeToLinkedLocalFile(false);
      if (ok) toast(`Alterações gravadas em "${S.localFileName}"!`);
      return ok;
    }
    return false;
  }

  async function openDocsModal() {
    render.commitActiveControl();
    render.closeInline();
    render.hidePopovers();
    await saveCurrentToLocalLibrary();
    syncHeaderUI();
    $('docsModal')?.classList.remove('hidden');
    await renderLocalDocsList();
  }

  function cancelPendingTimers() {
    clearTimeout(localSyncTimer);
    localSyncTimer = null;
  }

  App.docsManager = {
    isFileSystemSupported,
    syncHeaderUI,
    openDocsModal,
    renderLocalDocsList,
    openLocalDoc,
    createNewDocInLibrary,
    duplicateLocalDoc,
    deleteLocalDoc,
    linkSaveLocalFile,
    openLinkedLocalFile,
    unlinkLocalFile,
    notifyDocumentChanged,
    saveNowActiveTarget,
    cancelPendingTimers,
  };
})();
