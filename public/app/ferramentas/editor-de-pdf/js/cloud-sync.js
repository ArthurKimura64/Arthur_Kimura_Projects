(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  const { CONST, S, utils, model, storage, fonts, render } = App;
  const { $, esc, uid, toast, confirmDialog } = utils;

  const DRIVE_FOLDER_NAME = 'SlidePDF Studio';
  const DRIVE_SCOPES =
    'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email';

  let gisLoaderPromise = null;
  let tokenClient = null;
  let tokenClientId = '';
  let driveFolderId = '';
  let localSyncTimer = null;
  let driveSyncTimer = null;
  let localWriteInFlight = false;
  let localWriteQueued = false;
  let driveWriteInFlight = false;
  let driveWriteQueued = false;
  let cachedDriveFiles = [];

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

  function getGoogleClientId() {
    const envId = String(window.__SLIDEPDF_GOOGLE_CLIENT_ID__ || '').trim();
    const prefId = String(S.prefs.googleClientId || '').trim();
    return envId || prefId;
  }

  function isFileSystemSupported() {
    return typeof window.showSaveFilePicker === 'function' && typeof window.showOpenFilePicker === 'function';
  }

  // =========================================================================
  // 1. SINCRONIZAÇÃO DE UI (TOPBAR + MODAL MEUS DOCUMENTOS)
  // =========================================================================
  function syncHeaderUI() {
    const btn = $('btnGoogleAuth');
    const statusPill = $('docsSyncStatusPill');
    const localCardStatus = $('localSyncStatusText');
    const btnUnlink = $('btnUnlinkLocalFile');

    if (btn) {
      if (S.googleAuth?.signedIn && S.googleAuth.user) {
        const u = S.googleAuth.user;
        const firstName = String(u.given_name || u.name || u.email || 'Google').split(' ')[0];
        const avatarHtml = u.picture
          ? `<img src="${esc(u.picture)}" alt="" class="gs-user-avatar" referrerpolicy="no-referrer" />`
          : `<span class="gs-user-initial">${esc(firstName.charAt(0).toUpperCase())}</span>`;
        btn.classList.add('is-signed-in');
        btn.title = `${u.name || firstName} (${u.email || ''}) — Clique para gerenciar Google Drive`;
        btn.innerHTML = `${avatarHtml}<span class="hide-sm">${esc(firstName)}</span><span class="gs-drive-dot" aria-hidden="true"></span>`;
      } else {
        btn.classList.remove('is-signed-in');
        btn.title = 'Entrar com sua conta Google para salvar diretamente no seu Google Drive';
        btn.innerHTML = `<span class="gs-g-badge" aria-hidden="true">G</span><span class="hide-sm">Entrar com Google</span>`;
      }
    }

    if (statusPill) {
      if (S.syncMode === 'google-drive' && S.driveFileId) {
        statusPill.textContent = `Google Drive: ${S.driveFileName || S.doc.title}`;
        statusPill.style.color = 'var(--ok)';
        statusPill.style.borderColor = 'var(--ok)';
      } else if (S.syncMode === 'local-file' && S.localFileHandle) {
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
  // 2. BIBLIOTECA LOCAL ("MEUS DOCUMENTOS" NO INDEXEDDB DO USUÁRIO)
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

  function applyLoadedDocIntoEditor(rawDoc, { docId = '', syncMode = 'browser', localHandle = null, localName = '', driveId = '', driveName = '' } = {}) {
    render.commitActiveControl();
    render.closeInline(true);
    storage.flushPendingSnap();

    S.past = [];
    S.future = [];
    S.doc = model.normalizeDoc(rawDoc);
    S.currentDocId = docId || rawDoc?.docId || uid('doc');
    S.syncMode = syncMode;
    S.localFileHandle = localHandle;
    S.localFileName = localName;
    S.driveFileId = driveId;
    S.driveFileName = driveName;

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
        driveFileId: '',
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
          isCurrent && S.syncMode === 'google-drive'
            ? '<span class="doc-tag is-drive">Google Drive</span>'
            : isCurrent && S.syncMode === 'local-file'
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
      S.driveFileId = '';
      S.driveFileName = '';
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
    if (S.syncMode === 'local-file') S.syncMode = 'browser';
    syncHeaderUI();
    setSaveTagText(`Salvo no navegador às ${fmtTimeHHMM()}`);
    renderLocalDocsList();
    toast('Arquivo do PC desvinculado. O salvamento continua no navegador.');
  }

  // =========================================================================
  // 4. LOGIN COM CONTA GOOGLE + GOOGLE DRIVE DIRETO DO USUÁRIO (GIS + DRIVE v3)
  // =========================================================================
  function loadGoogleIdentityScript() {
    if (window.google?.accounts?.oauth2) return Promise.resolve(window.google);
    if (gisLoaderPromise) return gisLoaderPromise;

    gisLoaderPromise = new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = 'https://accounts.google.com/gsi/client';
      sc.async = true;
      sc.defer = true;
      sc.onload = () => {
        if (window.google?.accounts?.oauth2) resolve(window.google);
        else reject(new Error('Google Identity Services não inicializou corretamente.'));
      };
      sc.onerror = () => {
        gisLoaderPromise = null;
        reject(new Error('Não foi possível carregar o script de login do Google. Verifique sua conexão.'));
      };
      document.head.appendChild(sc);
    });
    return gisLoaderPromise;
  }

  function isTokenValid() {
    return Boolean(
      S.googleAuth?.signedIn &&
      S.googleAuth.accessToken &&
      Date.now() < (S.googleAuth.expiresAt || 0) - 30000
    );
  }

  async function requestGoogleToken(promptMode = 'consent') {
    const clientId = getGoogleClientId();
    if (!clientId) {
      openDocsModal('drive');
      const cfgDetails = $('driveClientIdDetails');
      if (cfgDetails) cfgDetails.open = true;
      toast('Configure o NEXT_PUBLIC_GOOGLE_CLIENT_ID para ativar o login Google.', true);
      return null;
    }

    await loadGoogleIdentityScript();

    return new Promise((resolve, reject) => {
      if (!tokenClient || tokenClientId !== clientId) {
        tokenClientId = clientId;
        tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: DRIVE_SCOPES,
          callback: () => {},
        });
      }

      tokenClient.callback = (resp) => {
        if (resp?.error) {
          reject(new Error(resp.error_description || resp.error));
          return;
        }
        const expiresInSec = Number(resp.expires_in) || 3500;
        S.googleAuth.accessToken = resp.access_token;
        S.googleAuth.expiresAt = Date.now() + expiresInSec * 1000;
        S.googleAuth.signedIn = true;
        resolve(resp.access_token);
      };

      tokenClient.error_callback = (err) => {
        reject(new Error(err?.message || 'Login com Google cancelado.'));
      };

      tokenClient.requestAccessToken({ prompt: promptMode });
    });
  }

  async function ensureDriveAccessToken(interactive = false) {
    if (isTokenValid()) return S.googleAuth.accessToken;
    if (!interactive) return null;
    return requestGoogleToken('');
  }

  async function driveFetch(url, options = {}, retryOn401 = true) {
    const token = await ensureDriveAccessToken(false);
    if (!token) throw new Error('Sessão do Google expirada. Faça login novamente.');

    const res = await fetch(url, {
      ...options,
      headers: {
        ...(options.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });

    if (res.status === 401 && retryOn401) {
      await requestGoogleToken('');
      return driveFetch(url, options, false);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Google Drive (${res.status}): ${errText.slice(0, 140) || res.statusText}`);
    }
    return res;
  }

  async function fetchGoogleUserProfile() {
    const res = await driveFetch('https://www.googleapis.com/oauth2/v3/userinfo');
    const data = await res.json();
    S.googleAuth.user = {
      name: data.name || data.email || 'Conta Google',
      given_name: data.given_name || '',
      email: data.email || '',
      picture: data.picture || '',
    };
  }

  async function ensureDriveFolder() {
    if (driveFolderId) return driveFolderId;

    const q = encodeURIComponent(
      `mimeType='application/vnd.google-apps.folder' and name='${DRIVE_FOLDER_NAME}' and trashed=false`
    );
    const searchRes = await driveFetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&spaces=drive`
    );
    const searchJson = await searchRes.json();
    if (searchJson.files?.length) {
      driveFolderId = searchJson.files[0].id;
      return driveFolderId;
    }

    const createRes = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DRIVE_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });
    const created = await createRes.json();
    driveFolderId = created.id;
    return driveFolderId;
  }

  async function listDriveDocs() {
    if (!S.googleAuth?.signedIn) return [];
    const folderId = await ensureDriveFolder();
    const q = encodeURIComponent(`'${folderId}' in parents and trashed=false and mimeType='application/json'`);
    const res = await driveFetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&pageSize=40&fields=files(id,name,modifiedTime,size)`
    );
    const data = await res.json();
    cachedDriveFiles = Array.isArray(data.files) ? data.files : [];
    return cachedDriveFiles;
  }

  async function renderDrivePanel(refreshList = false) {
    const signedOut = $('driveSignedOutBox');
    const signedIn = $('driveSignedInBox');
    const list = $('driveDocsList');
    const cfgInp = $('inpGoogleClientId');

    if (cfgInp && document.activeElement !== cfgInp) {
      cfgInp.value = S.prefs.googleClientId || '';
    }

    const hasEnvClientId = Boolean(String(window.__SLIDEPDF_GOOGLE_CLIENT_ID__ || '').trim());
    $('driveClientIdDetails')?.classList.toggle('hidden', hasEnvClientId);

    const logged = Boolean(S.googleAuth?.signedIn && S.googleAuth.user);
    signedOut?.classList.toggle('hidden', logged);
    signedIn?.classList.toggle('hidden', !logged);
    syncHeaderUI();

    if (!logged) return;

    const u = S.googleAuth.user;
    if ($('driveUserName')) $('driveUserName').textContent = u.name || 'Conta Google';
    if ($('driveUserEmail')) $('driveUserEmail').textContent = u.email || '';
    const av = $('driveUserAvatar');
    if (av) {
      if (u.picture) {
        av.innerHTML = `<img src="${esc(u.picture)}" alt="" class="gs-user-avatar-lg" referrerpolicy="no-referrer" />`;
      } else {
        av.textContent = String(u.name || 'G').charAt(0).toUpperCase();
      }
    }

    if (!list) return;
    if (refreshList) {
      list.innerHTML = '<div class="lbl" style="text-align:center;padding:18px">Buscando arquivos na pasta "SlidePDF Studio" do seu Drive...</div>';
      try {
        await listDriveDocs();
      } catch (err) {
        console.error(err);
        list.innerHTML = `<div class="hint-warn" style="text-align:center;padding:14px">${esc(err.message)}</div>`;
        return;
      }
    }

    if (!cachedDriveFiles.length) {
      list.innerHTML =
        '<div class="lbl" style="text-align:center;padding:18px">Nenhum documento salvo no seu Google Drive ainda. Clique em <b>Salvar documento atual no Drive</b> acima!</div>';
      return;
    }

    list.innerHTML = cachedDriveFiles
      .map((f) => {
        const cleanName = String(f.name || 'Documento').replace(/\.slidepdf\.json$/i, '').replace(/\.json$/i, '');
        const isLinked = S.syncMode === 'google-drive' && S.driveFileId === f.id;
        const kb = Math.max(1, Math.round((Number(f.size) || 1024) / 1024));
        const modTxt = fmtRelativeDate(f.modifiedTime ? Date.parse(f.modifiedTime) : 0);
        return `
          <div class="doc-row${isLinked ? ' is-current' : ''}">
            <div class="doc-row-main" data-drive-open="${esc(f.id)}" data-drive-name="${esc(f.name)}" role="button" tabindex="0">
              <div class="doc-row-title-line">
                <strong class="doc-row-title">${esc(cleanName)}</strong>
                ${isLinked ? '<span class="doc-tag is-drive">Sincronizando</span>' : ''}
              </div>
              <span class="lbl">${kb} KB • ${esc(modTxt)}</span>
            </div>
            <div class="group">
              ${isLinked ? '' : `<button type="button" class="btn btn-p gs-mini-btn" data-drive-open="${esc(f.id)}" data-drive-name="${esc(f.name)}">Abrir</button>`}
              <button type="button" class="btn btn-o btn-d gs-mini-btn" data-drive-del="${esc(f.id)}" data-drive-name="${esc(cleanName)}">Excluir</button>
            </div>
          </div>`;
      })
      .join('');
  }

  async function signInGoogle() {
    try {
      await requestGoogleToken('consent');
      await fetchGoogleUserProfile();
      driveFolderId = '';
      syncHeaderUI();
      toast(`Conectado como ${S.googleAuth.user?.name || 'Google'}!`);
      await renderDrivePanel(true);
      return true;
    } catch (err) {
      console.error(err);
      if (err?.message && !/cancel/i.test(err.message)) {
        toast(`Login Google: ${err.message}`, true);
      }
      return false;
    }
  }

  function signOutGoogle() {
    const token = S.googleAuth?.accessToken;
    if (token && window.google?.accounts?.oauth2?.revoke) {
      try { window.google.accounts.oauth2.revoke(token, () => {}); } catch {}
    }
    S.googleAuth = { signedIn: false, accessToken: '', expiresAt: 0, user: null };
    driveFolderId = '';
    cachedDriveFiles = [];
    if (S.syncMode === 'google-drive') {
      S.syncMode = 'browser';
      S.driveFileId = '';
      S.driveFileName = '';
    }
    syncHeaderUI();
    renderDrivePanel(false);
    setSaveTagText(`Salvo no navegador às ${fmtTimeHHMM()}`);
    toast('Desconectado da conta Google.');
  }

  async function saveCurrentToDrive({ forceNew = false, silent = false } = {}) {
    if (!S.googleAuth?.signedIn) {
      const ok = await signInGoogle();
      if (!ok) return false;
    }

    if (driveWriteInFlight) {
      driveWriteQueued = true;
      return true;
    }

    driveWriteInFlight = true;
    setSaveTagText('Salvando no Drive...');

    try {
      const folderId = await ensureDriveFolder();
      const safeTitle = (S.doc.title || 'Documento_sem_titulo').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Documento';
      const fileName = `${safeTitle}.slidepdf.json`;
      const payloadStr = JSON.stringify(storage.buildExportPayload());

      const isUpdate = Boolean(!forceNew && S.driveFileId);
      const metadata = isUpdate
        ? { name: fileName, mimeType: 'application/json' }
        : { name: fileName, mimeType: 'application/json', parents: [folderId] };

      const boundary = 'slidepdf_boundary_' + Date.now().toString(36);
      const body =
        `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${payloadStr}\r\n` +
        `--${boundary}--`;

      const endpoint = isUpdate
        ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(S.driveFileId)}?uploadType=multipart&fields=id,name,modifiedTime,size`
        : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size`;

      const res = await driveFetch(endpoint, {
        method: isUpdate ? 'PATCH' : 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      });

      const saved = await res.json();
      S.driveFileId = saved.id;
      S.driveFileName = saved.name || fileName;
      S.syncMode = 'google-drive';
      S.localFileHandle = null;
      S.localFileName = '';

      setSaveTagText(`Salvo no Drive às ${fmtTimeHHMM()}`);
      syncHeaderUI();

      if (!silent) {
        toast(isUpdate ? 'Alterações salvas no Google Drive!' : `Salvo no seu Google Drive (pasta "${DRIVE_FOLDER_NAME}")!`);
        if (!$('docsModal')?.classList.contains('hidden')) {
          await renderDrivePanel(true);
        }
      }
      return true;
    } catch (err) {
      console.error(err);
      setSaveTagText('Erro ao salvar no Drive', true);
      if (!silent) toast(`Erro no Google Drive: ${err.message}`, true);
      return false;
    } finally {
      driveWriteInFlight = false;
      if (driveWriteQueued) {
        driveWriteQueued = false;
        saveCurrentToDrive({ forceNew: false, silent: true });
      }
    }
  }

  async function openDriveDoc(fileId, fileName = '') {
    if (!fileId) return;
    toast('Baixando documento do seu Google Drive...');
    try {
      const res = await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`);
      const text = await res.text();
      const parsed = JSON.parse(text);

      await saveCurrentToLocalLibrary();
      applyLoadedDocIntoEditor(parsed, {
        docId: uid('doc'),
        syncMode: 'google-drive',
        driveId: fileId,
        driveName: fileName || parsed.title || 'Documento',
      });
      await saveCurrentToLocalLibrary();
      setSaveTagText(`Drive conectado • ${fmtTimeHHMM()}`);
      $('docsModal')?.classList.add('hidden');
      toast(`"${S.doc.title}" aberto do Google Drive (salvamento automático ativo)!`);
    } catch (err) {
      console.error(err);
      toast(`Não foi possível abrir do Drive: ${err.message}`, true);
    }
  }

  async function deleteDriveDoc(fileId, label = 'este arquivo') {
    const ok = await confirmDialog({
      title: 'Mover arquivo para a lixeira do Drive?',
      message: `Deseja mover "${label}" para a lixeira do seu Google Drive?`,
      okText: 'Mover para lixeira',
      danger: true,
    });
    if (!ok) return;

    try {
      await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true }),
      });
      if (S.driveFileId === fileId) {
        S.driveFileId = '';
        S.driveFileName = '';
        if (S.syncMode === 'google-drive') S.syncMode = 'browser';
        syncHeaderUI();
      }
      await renderDrivePanel(true);
      toast('Arquivo movido para a lixeira do Google Drive.');
    } catch (err) {
      console.error(err);
      toast(`Erro ao excluir no Drive: ${err.message}`, true);
    }
  }

  // =========================================================================
  // 5. HOOK DE SALVAMENTO CONTÍNUO + MODAL "MEUS DOCUMENTOS"
  // =========================================================================
  function notifyDocumentChanged() {
    if (S.syncMode === 'local-file' && S.localFileHandle) {
      clearTimeout(localSyncTimer);
      setSaveTagText('Salvando no PC...');
      localSyncTimer = setTimeout(() => {
        localSyncTimer = null;
        writeToLinkedLocalFile(true);
      }, 650);
    } else if (S.syncMode === 'google-drive' && S.driveFileId && S.googleAuth?.signedIn) {
      clearTimeout(driveSyncTimer);
      setSaveTagText('Sincronizando Drive...');
      driveSyncTimer = setTimeout(() => {
        driveSyncTimer = null;
        saveCurrentToDrive({ forceNew: false, silent: true });
      }, 2200);
    }
  }

  async function saveNowActiveTarget() {
    if (S.syncMode === 'google-drive' && S.driveFileId && S.googleAuth?.signedIn) {
      clearTimeout(driveSyncTimer);
      return saveCurrentToDrive({ forceNew: false, silent: false });
    }
    if (S.syncMode === 'local-file' && S.localFileHandle) {
      clearTimeout(localSyncTimer);
      const ok = await writeToLinkedLocalFile(false);
      if (ok) toast(`Alterações gravadas em "${S.localFileName}"!`);
      return ok;
    }
    return false;
  }

  function switchDocsTab(tabName = 'local') {
    document.querySelectorAll('[data-docs-tab]').forEach((b) => {
      const act = b.dataset.docsTab === tabName;
      b.classList.toggle('active', act);
      b.setAttribute('aria-selected', String(act));
    });
    $('docsTabLocal')?.classList.toggle('hidden', tabName !== 'local');
    $('docsTabDrive')?.classList.toggle('hidden', tabName !== 'drive');
    if (tabName === 'local') renderLocalDocsList();
    else renderDrivePanel(Boolean(S.googleAuth?.signedIn));
  }

  async function openDocsModal(initialTab = 'local') {
    render.commitActiveControl();
    render.closeInline();
    render.hidePopovers();
    await saveCurrentToLocalLibrary();
    syncHeaderUI();
    $('docsModal')?.classList.remove('hidden');
    switchDocsTab(initialTab);
  }

  function cancelPendingTimers() {
    clearTimeout(localSyncTimer);
    clearTimeout(driveSyncTimer);
    localSyncTimer = null;
    driveSyncTimer = null;
  }

  App.cloudSync = {
    isFileSystemSupported,
    syncHeaderUI,
    openDocsModal,
    switchDocsTab,
    renderLocalDocsList,
    openLocalDoc,
    createNewDocInLibrary,
    duplicateLocalDoc,
    deleteLocalDoc,
    linkSaveLocalFile,
    openLinkedLocalFile,
    unlinkLocalFile,
    signInGoogle,
    signOutGoogle,
    saveCurrentToDrive,
    openDriveDoc,
    deleteDriveDoc,
    renderDrivePanel,
    notifyDocumentChanged,
    saveNowActiveTarget,
    cancelPendingTimers,
  };
})();
