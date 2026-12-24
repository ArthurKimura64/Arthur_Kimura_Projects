import { getTypeKind } from './decompiler/CSharpEmitter.js';
import { scanFolderFiles, selectAutoLoadPlan } from './core/FolderScanner.js';
import { highlightCSharp, escapeHtml } from './core/SyntaxHighlighter.js';

const scanFolderLabel = document.getElementById('scanFolderLabel');
const addFolderLabel = document.getElementById('addFolderLabel');
const folderInput = document.getElementById('folderInput');
const addFolderInput = document.getElementById('addFolderInput');
const toggleManualBtn = document.getElementById('toggleManualBtn');
const manualBar = document.getElementById('manualBar');

const modeDotNetBtn = document.getElementById('modeDotNetBtn');
const modeIl2CppBtn = document.getElementById('modeIl2CppBtn');
const dotnetControls = document.getElementById('dotnetControls');
const il2cppControls = document.getElementById('il2cppControls');
const dotnetInput = document.getElementById('dotnetInput');
const dotnetLabel = document.getElementById('dotnetLabel');
const analyzeDotNetBtn = document.getElementById('analyzeDotNetBtn');

const metadataInput = document.getElementById('metadataInput');
const binaryInput = document.getElementById('binaryInput');
const metaLabel = document.getElementById('metaLabel');
const binLabel = document.getElementById('binLabel');
const analyzeBtn = document.getElementById('analyzeBtn');

const copyCodeBtn = document.getElementById('copyCodeBtn');
const exportClassBtn = document.getElementById('exportClassBtn');
const exportZipBtn = document.getElementById('exportZipBtn');
const exportAllBtn = document.getElementById('exportAllBtn');
const assemblyFilter = document.getElementById('assemblyFilter');
const searchInput = document.getElementById('searchInput');
const hideCompilerGenToggle = document.getElementById('hideCompilerGenToggle');
const statusBar = document.getElementById('statusBar');
const statsPanel = document.getElementById('statsPanel');
const typeTree = document.getElementById('typeTree');
const treeFooter = document.getElementById('treeFooter');
const codeOutput = document.getElementById('codeOutput');
const richOutput = document.getElementById('richOutput');

const csharpSubbar = document.getElementById('csharpSubbar');
const deepSearchSubbar = document.getElementById('deepSearchSubbar');
const methodSubbar = document.getElementById('methodSubbar');
const stringsSubbar = document.getElementById('stringsSubbar');
const findInCodeInput = document.getElementById('findInCodeInput');
const currentSymbolHint = document.getElementById('currentSymbolHint');

const deepSearchInput = document.getElementById('deepSearchInput');
const deepSearchCategory = document.getElementById('deepSearchCategory');
const deepSearchBtn = document.getElementById('deepSearchBtn');

const methodSelect = document.getElementById('methodSelect');
const decompileToggle = document.getElementById('decompileToggle');
const showAsmCommentsToggle = document.getElementById('showAsmCommentsToggle');
const showRawHexToggle = document.getElementById('showRawHexToggle');
const rawHexLabel = document.getElementById('rawHexLabel');
const stringSearchInput = document.getElementById('stringSearchInput');
const onlyInterestingStringsToggle = document.getElementById('onlyInterestingStringsToggle');
const disasmTabBtn = document.getElementById('disasmTabBtn');
const tabs = document.querySelectorAll('.tab');

const MAX_RENDERED_ITEMS = 250;
const PREFS_KEY = 'il2cpp_studio_prefs_v7';
const CLUE_REGEX = /(\.dll|\.bytes|\.ab|\.bundle|\.json|\.zip|\.zst|hybrid|hotfix|hotupdate|streamingassets|persistentdata|assetbundle|http:\/\/|https:\/\/|gameassets)/i;

const state = {
  isBusy: false,
  loadedMode: null,
  scannedFilesAccum: [],
  scanReport: null,
  lastAutoPlan: null,
  dotnetFiles: [],
  metadataFile: null,
  binaryFile: null,
  metadata: null,
  peSummary: null,
  finderSummary: null,
  strings: [],
  logs: [],
  selectedType: null,
  activeView: 'csharp',
  currentTypeCode: '',
  currentMethodDisasm: '',
  deepSearchResult: null,
  findMatchCursor: 0
};

const worker = new Worker(new URL('./workers/analyzer.worker.js', import.meta.url), {
  type: 'module'
});

function handleWorkerFatalError(err) {
  console.error('[IL2CPP Worker Error]', err);
  setBusyState(false);
  const hasProject = Boolean(state.metadata);
  copyCodeBtn.disabled = !state.currentTypeCode;
  exportClassBtn.disabled = !state.selectedType;
  exportZipBtn.disabled = !hasProject;
  exportAllBtn.disabled = !hasProject;
  deepSearchBtn.disabled = !hasProject;

  const detail =
    err?.message ||
    'O processo em segundo plano falhou (verifique se o arquivo é válido ou muito grande para a memória do navegador).';
  statusBar.textContent = `Erro no analisador: ${detail}`;
  state.logs.push(`[ERRO WORKER] ${detail}`);
  if (state.activeView === 'logs') renderActiveView();
}

worker.onerror = (event) => {
  event.preventDefault?.();
  handleWorkerFatalError(event);
};

worker.onmessageerror = () => {
  handleWorkerFatalError(new Error('Falha ao transferir dados entre o Worker e a interface.'));
};

function debounce(fn, delayMs = 120) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
}

// --- Preferências persistidas no localStorage ---
function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (typeof p.hideCompilerGen === 'boolean') hideCompilerGenToggle.checked = p.hideCompilerGen;
    if (typeof p.decompile === 'boolean') decompileToggle.checked = p.decompile;
    if (typeof p.showAsmComments === 'boolean') showAsmCommentsToggle.checked = p.showAsmComments;
    if (typeof p.showRawHex === 'boolean') showRawHexToggle.checked = p.showRawHex;
  } catch {
    // Ignora caso localStorage esteja indisponível
  }
}

function savePrefs() {
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        hideCompilerGen: hideCompilerGenToggle.checked,
        decompile: decompileToggle.checked,
        showAsmComments: showAsmCommentsToggle.checked,
        showRawHex: showRawHexToggle.checked
      })
    );
  } catch {
    // Ignora
  }
}

loadPrefs();

// --- Trava contra cliques duplos durante análise ---
function setBusyState(busy) {
  state.isBusy = busy;
  scanFolderLabel.classList.toggle('busy', busy);
  addFolderLabel.classList.toggle('busy', busy);
  folderInput.disabled = busy;
  addFolderInput.disabled = busy;
  analyzeDotNetBtn.disabled = busy || state.dotnetFiles.length === 0;
  analyzeBtn.disabled = busy || !state.metadataFile;
  if (busy) {
    copyCodeBtn.disabled = true;
    exportClassBtn.disabled = true;
    exportZipBtn.disabled = true;
    exportAllBtn.disabled = true;
    deepSearchBtn.disabled = true;
  }
}

// --- Modo Manual (recolhível) ---
toggleManualBtn.addEventListener('click', () => {
  manualBar.classList.toggle('hidden');
});

function setManualMode(mode) {
  modeDotNetBtn.classList.toggle('active', mode === 'dotnet');
  modeIl2CppBtn.classList.toggle('active', mode === 'il2cpp');
  dotnetControls.classList.toggle('hidden', mode !== 'dotnet');
  il2cppControls.classList.toggle('hidden', mode !== 'il2cpp');
}

modeDotNetBtn.addEventListener('click', () => setManualMode('dotnet'));
modeIl2CppBtn.addEventListener('click', () => setManualMode('il2cpp'));

// --- AUTO-SCANNER DE PASTA ---
async function handleFolderSelection(fileList, append = false) {
  if (state.isBusy) return;
  const incoming = Array.from(fileList || []);
  if (incoming.length === 0) return;

  setBusyState(true);
  if (append) {
    const merged = new Map();
    for (const f of [...state.scannedFilesAccum, ...incoming]) {
      const key = `${f.webkitRelativePath || f.name}|${f.size}|${f.lastModified || 0}`;
      if (!merged.has(key)) merged.set(key, f);
    }
    state.scannedFilesAccum = Array.from(merged.values());
  } else {
    state.scannedFilesAccum = incoming;
  }
  statusBar.textContent = `Escaneando ${state.scannedFilesAccum.length} arquivos...`;

  const report = await scanFolderFiles(state.scannedFilesAccum, (txt) => {
    statusBar.textContent = txt;
  });
  state.scanReport = report;

  const plan = selectAutoLoadPlan(report);
  state.lastAutoPlan = plan;

  if (plan.mode === 'dotnet' && plan.files.length > 0) {
    statusBar.textContent = `Auto-Scanner encontrou ${plan.files.length} DLL(s) de gameplay. Decompilando automaticamente...`;
    await runDotNetAnalysis(plan.files.map((item) => item.file));
    if (plan.needsLocalLowHint) {
      switchTab('scanner');
    }
  } else if (plan.mode === 'il2cpp') {
    statusBar.textContent = 'Auto-Scanner encontrou projeto IL2CPP. Analisando automaticamente...';
    await runIl2CppAnalysis(plan.metadataItem.file, plan.binaryItem ? plan.binaryItem.file : null);
  } else {
    setBusyState(false);
    statusBar.textContent = `Varredura concluída (${report.totalFilesSeen} arquivos). Veja detalhes na aba Auto-Scanner.`;
    switchTab('scanner');
  }
}

folderInput.addEventListener('change', (e) => {
  handleFolderSelection(e.target.files, false);
  e.target.value = '';
});

addFolderInput.addEventListener('change', (e) => {
  handleFolderSelection(e.target.files, true);
  e.target.value = '';
});

// --- Execução .NET / IL2CPP ---
async function runDotNetAnalysis(fileArray) {
  setBusyState(true);
  const payloadFiles = [];
  const transferables = [];
  for (const f of fileArray) {
    const buf = await f.arrayBuffer();
    payloadFiles.push({ name: f.name, buffer: buf });
    transferables.push(buf);
  }
  worker.postMessage({ action: 'analyzeDotNet', files: payloadFiles }, transferables);
}

async function runIl2CppAnalysis(metaFile, binFile) {
  setBusyState(true);
  const metadataBuffer = await metaFile.arrayBuffer();
  const binaryBuffer = binFile ? await binFile.arrayBuffer() : null;
  const transferables = binaryBuffer ? [metadataBuffer, binaryBuffer] : [metadataBuffer];
  worker.postMessage({ action: 'analyzeIl2Cpp', metadataBuffer, binaryBuffer }, transferables);
}

// --- Inputs Manuais ---
dotnetInput.addEventListener('change', (e) => {
  state.dotnetFiles = Array.from(e.target.files || []);
  analyzeDotNetBtn.disabled = state.isBusy || state.dotnetFiles.length === 0;
  dotnetLabel.classList.toggle('loaded', state.dotnetFiles.length > 0);
});

analyzeDotNetBtn.addEventListener('click', () => {
  if (!state.isBusy && state.dotnetFiles.length > 0) runDotNetAnalysis(state.dotnetFiles);
});

metadataInput.addEventListener('change', (e) => {
  state.metadataFile = e.target.files[0] || null;
  analyzeBtn.disabled = state.isBusy || !state.metadataFile;
  metaLabel.classList.toggle('loaded', Boolean(state.metadataFile));
});

binaryInput.addEventListener('change', (e) => {
  state.binaryFile = e.target.files[0] || null;
  binLabel.classList.toggle('loaded', Boolean(state.binaryFile));
});

analyzeBtn.addEventListener('click', () => {
  if (!state.isBusy && state.metadataFile) runIl2CppAnalysis(state.metadataFile, state.binaryFile);
});

// --- Mensagens do Worker ---
worker.onmessage = (event) => {
  const msg = event.data;

  if (msg.type === 'status') {
    statusBar.textContent = msg.text;
    return;
  }

  if (msg.type === 'error') {
    setBusyState(false);
    statusBar.textContent = `Erro: ${msg.message}`;
    state.logs = msg.logs || [msg.message];
    if (state.activeView === 'logs') renderActiveView();
    return;
  }

  if (msg.type === 'typeCode') {
    if (state.selectedType && state.selectedType.index === msg.typeIndex) {
      state.currentTypeCode = msg.code;
      state.findMatchCursor = 0;
      copyCodeBtn.disabled = false;
      findInCodeInput.disabled = false;
      if (state.activeView === 'csharp') {
        renderCSharpCodeView();
        if (msg.scrollToMember) {
          scrollCodeToMember(msg.scrollToMember);
        }
      }
    }
    return;
  }

  if (msg.type === 'methodDisasm') {
    state.currentMethodDisasm = msg.text;
    if (state.activeView === 'disasm') codeOutput.textContent = msg.text;
    return;
  }

  if (msg.type === 'deepSearchResult') {
    state.deepSearchResult = msg;
    renderDeepSearchResults();
    return;
  }

  if (msg.type === 'zipReady') {
    const sizeKb = (msg.buffer.byteLength / 1024).toFixed(1);
    triggerDownload(msg.filename, new Blob([msg.buffer], { type: 'application/zip' }));
    statusBar.textContent = `ZIP comprimido exportado: ${msg.filename} (${msg.fileCount} arquivos .cs · ${sizeKb} KB).`;
    exportZipBtn.disabled = false;
    return;
  }

  if (msg.type === 'dumpReady') {
    const sizeMb = (msg.buffer.byteLength / (1024 * 1024)).toFixed(2);
    triggerDownload(msg.filename, new Blob([msg.buffer], { type: 'text/plain;charset=utf-8' }));
    statusBar.textContent = `dump.cs exportado em segundo plano (${msg.typeCount} tipos · ${sizeMb} MB).`;
    exportAllBtn.disabled = false;
    return;
  }

  if (msg.type === 'done') {
    setBusyState(false);
    state.loadedMode = msg.mode;
    state.metadata = msg.metadata;
    state.peSummary = msg.peSummary;
    state.finderSummary = msg.finderSummary;
    state.strings = msg.strings || [];
    state.logs = msg.logs || [];
    state.selectedType = null;
    state.currentTypeCode = '';
    state.currentMethodDisasm = '';
    state.deepSearchResult = null;
    findInCodeInput.value = '';
    findInCodeInput.disabled = true;

    searchInput.disabled = false;
    assemblyFilter.disabled = false;
    exportZipBtn.disabled = false;
    exportAllBtn.disabled = false;
    deepSearchBtn.disabled = false;

    disasmTabBtn.textContent = msg.mode === 'dotnet' ? 'Bytecode CIL (.NET)' : 'Disassembly x86-64';
    rawHexLabel.classList.toggle('hidden', msg.mode === 'dotnet');

    populateAssemblyFilter();
    updateStatsPanel();
    renderTypeList();
    renderActiveView();

    statusBar.textContent = `Pronto — ${state.metadata.schemaLabel}. Selecione uma classe ou use a aba "Busca Profunda".`;
  }
};

function populateAssemblyFilter() {
  assemblyFilter.innerHTML = '<option value="">Todos os Assemblies</option>';
  const sorted = [...state.metadata.images].sort((a, b) => b.typeCount - a.typeCount);
  for (const img of sorted) {
    const opt = document.createElement('option');
    opt.value = img.name;
    opt.textContent = `${img.name} (${img.typeCount})`;
    assemblyFilter.appendChild(opt);
  }
  const hot = sorted.find((img) => /\.bytes$/i.test(img.name) || /hotupdate/i.test(img.name));
  if (hot) {
    assemblyFilter.value = hot.name;
  } else if (state.loadedMode === 'il2cpp' && sorted.some((img) => img.name === 'Assembly-CSharp.dll')) {
    assemblyFilter.value = 'Assembly-CSharp.dll';
  }
  updateZipButtonLabel();
}

function updateZipButtonLabel() {
  const asm = assemblyFilter.value;
  exportZipBtn.textContent = asm ? `Exportar ${asm.replace(/\.(dll|bytes).*$/i, '')} (.zip)` : 'Exportar (.zip)';
}

function updateStatsPanel() {
  const s = state.metadata.stats;
  const line1 = `Assemblies: ${s.images} | Tipos: ${s.types} | Métodos: ${s.methods}`;
  let line2 = `Campos: ${s.fields} | Strings: ${s.strings ?? state.strings.length}`;
  if (s.deepIndexed) line2 += ` | Indexados: ${s.deepIndexed}`;
  if (state.finderSummary) {
    line2 = `RVAs: ${state.finderSummary.methodsLinked} (.pdata: ${state.finderSummary.pdataMatched})`;
  }
  statsPanel.innerHTML = `${line1}<br>${line2}`;
}

function renderTypeList() {
  if (!state.metadata) return;

  const selectedAssembly = assemblyFilter.value;
  const hideGen = hideCompilerGenToggle.checked;
  const q = searchInput.value.trim().toLowerCase();

  const matches = [];
  for (const t of state.metadata.types) {
    if (!t.name || t.name === '<Module>') continue;
    if (hideGen && t.isCompilerGenerated) continue;
    if (selectedAssembly && t.assemblyName !== selectedAssembly) continue;

    const label = t.fullDisplayName || t.displayName || t.name;
    if (q) {
      const hitType =
        label.toLowerCase().includes(q) ||
        t.namespace.toLowerCase().includes(q) ||
        t.assemblyName.toLowerCase().includes(q);
      const hitMethod = !hitType && t.methods.some((m) => m.name.toLowerCase().includes(q));
      const hitField = !hitType && !hitMethod && t.fields.some((f) => f.name.toLowerCase().includes(q));
      if (!hitType && !hitMethod && !hitField) continue;
    }

    matches.push(t);
  }

  typeTree.innerHTML = '';
  const visible = matches.slice(0, MAX_RENDERED_ITEMS);
  const frag = document.createDocumentFragment();

  for (const t of visible) {
    const li = document.createElement('li');
    li.className = 'tree-item' + (state.selectedType === t ? ' selected' : '');
    const kind = getTypeKind(t);
    const label = t.fullDisplayName || t.displayName || t.name;

    li.innerHTML = `
      <span class="type-title">
        <span class="kind-pill">${kind}</span>
        <span>${escapeHtml(label)}</span>
      </span>
      <small>${escapeHtml(t.namespace || '(global)')} · ${escapeHtml(t.assemblyName)}</small>
    `;

    li.addEventListener('click', () => selectType(t));
    frag.appendChild(li);
  }
  typeTree.appendChild(frag);

  treeFooter.textContent =
    matches.length > MAX_RENDERED_ITEMS
      ? `Mostrando ${MAX_RENDERED_ITEMS} de ${matches.length} tipos (refine a busca).`
      : `${matches.length} tipo(s) encontrado(s).`;
}

function selectType(typeDef, scrollToMember = null) {
  state.selectedType = typeDef;
  exportClassBtn.disabled = false;
  currentSymbolHint.textContent = scrollToMember ? `Foco: ${scrollToMember}` : '';
  requestTypeDecompilation(scrollToMember);
  populateMethodSelector(typeDef);
  renderTypeList();
  renderActiveView();
}

function requestTypeDecompilation(scrollToMember = null) {
  if (!state.selectedType) return;
  state.currentTypeCode = '// Reconstruindo código C#...';
  if (state.activeView === 'csharp') codeOutput.textContent = state.currentTypeCode;

  worker.postMessage({
    action: 'decompileType',
    typeIndex: state.selectedType.index,
    shouldDecompile: decompileToggle.checked,
    showComments: showAsmCommentsToggle.checked,
    scrollToMember
  });
}

function renderCSharpCodeView() {
  if (!state.selectedType) {
    codeOutput.textContent = '// Selecione uma classe à esquerda ou use a aba "Busca Profunda" para achar qualquer mecânica.';
    return;
  }
  const q = findInCodeInput.value.trim();
  codeOutput.innerHTML = highlightCSharp(state.currentTypeCode || '// Carregando...', q);

  if (q.length >= 2) {
    const hits = codeOutput.querySelectorAll('mark.find-hit');
    currentSymbolHint.textContent = hits.length > 0 ? `${hits.length} ocorrência(s)` : '0 ocorrências';
  }
}

function jumpToNextCodeMatch() {
  const hits = codeOutput.querySelectorAll('mark.find-hit');
  if (hits.length === 0) return;
  const idx = state.findMatchCursor % hits.length;
  hits[idx].scrollIntoView({ block: 'center' });
  currentSymbolHint.textContent = `${idx + 1}/${hits.length}`;
  state.findMatchCursor = idx + 1;
}

function scrollCodeToMember(memberName) {
  const lines = (state.currentTypeCode || '').split('\n');
  const idx = lines.findIndex((l) => l.includes(` ${memberName}(`) || l.includes(` ${memberName} `) || l.includes(` ${memberName};`));
  if (idx >= 0) {
    const ratio = idx / Math.max(lines.length, 1);
    codeOutput.scrollTop = Math.max(0, codeOutput.scrollHeight * ratio - 120);
  }
}

function populateMethodSelector(typeDef) {
  methodSelect.innerHTML = '';
  if (!typeDef || typeDef.methods.length === 0) {
    const opt = document.createElement('option');
    opt.textContent = '(Nenhum método)';
    methodSelect.appendChild(opt);
    state.currentMethodDisasm = '// Esta classe não possui métodos.';
    return;
  }

  typeDef.methods.forEach((m) => {
    const opt = document.createElement('option');
    opt.value = String(m.index);
    const rvaTag = m.rva !== null ? ` [RVA 0x${m.rva.toString(16).toUpperCase()}]` : '';
    opt.textContent = `${m.name}(${m.parameters.length})${rvaTag}`;
    methodSelect.appendChild(opt);
  });

  requestMethodDisasm();
}

function requestMethodDisasm() {
  if (!state.selectedType || !methodSelect.value) return;
  const methodIndex = Number(methodSelect.value);
  if (Number.isNaN(methodIndex)) return;

  worker.postMessage({
    action: 'inspectMethodDisasm',
    typeIndex: state.selectedType.index,
    methodIndex,
    showRawHex: showRawHexToggle.checked
  });
}

// --- BUSCA PROFUNDA ---
function runDeepSearch() {
  const term = deepSearchInput.value.trim();
  if (!term || !state.metadata) return;
  richOutput.innerHTML = '<p style="color:#94a3b8">Buscando em todos os métodos...</p>';
  worker.postMessage({
    action: 'deepSearch',
    term,
    category: deepSearchCategory.value
  });
}

deepSearchBtn.addEventListener('click', runDeepSearch);
deepSearchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runDeepSearch();
});
deepSearchCategory.addEventListener('change', () => {
  if (deepSearchInput.value.trim()) runDeepSearch();
});

function renderDeepSearchResults() {
  if (state.activeView !== 'deepsearch') return;
  if (!state.metadata) {
    richOutput.innerHTML = '<div class="banner">Carregue uma pasta ou DLL primeiro para habilitar a Busca Profunda em todos os métodos.</div>';
    return;
  }
  if (!state.deepSearchResult) {
    richOutput.innerHTML =
      '<div class="banner">Digite qualquer termo acima — por exemplo: <code>burn</code>, <code>stagger</code>, <code>crit</code>, <code>VisitParameter</code> ou <code>RollDice</code> — e pressione <strong>Enter</strong>.<br><br>O programa procura automaticamente dentro de <strong>todos os métodos decompiláveis</strong> por strings/traits, chamadas de função (quem chama quem), acessos a campos e declarações.</div>';
    return;
  }

  const { term, result } = state.deepSearchResult;
  const kindLabels = {
    string: 'String / Trait',
    call: 'Chamada',
    'field-ref': 'Campo',
    decl: 'Declaração'
  };

  const html = `<div class="banner ok">Encontradas <strong>${result.total}</strong> ocorrência(s) para <code>${escapeHtml(term)}</code>` +
    (result.total > result.items.length ? ` (exibindo as ${result.items.length} primeiras).` : '.') +
    ' Clique em qualquer linha para abrir o código C# direto no método.</div>';

  if (result.items.length === 0) {
    richOutput.innerHTML = html + '<p style="color:#94a3b8">Nenhuma ocorrência encontrada com este filtro.</p>';
    return;
  }

  richOutput.innerHTML = html;
  const ul = document.createElement('ul');
  ul.className = 'result-list';

  for (const item of result.items) {
    const li = document.createElement('li');
    li.className = 'result-row';
    const where = item.methodName ? `${item.typeName}.${item.methodName}()` : item.typeName;

    li.innerHTML = `
      <div class="result-main">
        <span class="result-code">${escapeHtml(item.label)}</span>
        <span class="result-meta">Em: <strong>${escapeHtml(where)}</strong> · ${escapeHtml(item.assemblyName)}</span>
      </div>
      <span class="tag ${item.kind}">${kindLabels[item.kind] || item.kind}</span>
    `;

    li.addEventListener('click', () => {
      if (item.typeIndex >= 0 && state.metadata.types[item.typeIndex]) {
        switchTab('csharp');
        selectType(state.metadata.types[item.typeIndex], item.methodName || null);
      }
    });

    ul.appendChild(li);
  }

  richOutput.appendChild(ul);
}

// --- PAINEL AUTO-SCANNER & BUNDLES ---
function renderScannerPanel() {
  if (!state.scanReport) {
    richOutput.innerHTML =
      '<div class="banner">Clique em <strong>Escanear Pasta (Automático)</strong> no topo para selecionar a pasta do jogo (ex.: <code>D:\\SteamLibrary\\steamapps\\common\\...</code>) ou a pasta <code>AppData\\LocalLow</code>.<br><br>O scanner lê apenas o cabeçalho de cada arquivo e classifica automaticamente DLLs HybridCLR (<code>.dll</code> / <code>.bytes</code>), <code>Managed</code>, <code>IL2CPP</code> e <code>AssetBundles</code>.</div>';
    return;
  }

  const r = state.scanReport;
  const plan = state.lastAutoPlan;
  let html = '';

  if (plan?.needsLocalLowHint) {
    const hotClues = state.strings
      .map((s) => s.value)
      .filter((v) => /hotupdate|\.dll\.bytes|gameassets/i.test(v))
      .slice(0, 6);

    html += `<div class="banner warn">
      <strong>HybridCLR detectado, mas a DLL de hot-update não estava nesta pasta!</strong><br>
      O <code>Assembly-CSharp.dll</code> encontrado é apenas o carregador inicial.
      ${hotClues.length ? `<br>Pistas encontradas no código: <code>${hotClues.map(escapeHtml).join('</code>, <code>')}</code>` : ''}<br><br>
      Clique em <strong>+ Somar Pasta</strong> no topo e selecione sua pasta <code>C:\\Users\\SeuUsuario\\AppData\\LocalLow</code> (ou a subpasta do estúdio) para abrir a DLL real de gameplay automaticamente.
    </div>`;
  } else {
    html += `<div class="banner ok">
      Varredura concluída: <strong>${r.totalFilesSeen}</strong> arquivos vistos (${r.inspectedCount} cabeçalhos inspecionados) ·
      <strong>${r.dotnetHotUpdate.length}</strong> DLL(s) principais/Hot-Update ·
      <strong>${r.dotnetStudio.length}</strong> DLL(s) de estúdio ·
      <strong>${r.assetBundles.length}</strong> AssetBundle(s) UnityFS ·
      <strong>${r.il2cppMetadata.length}</strong> IL2CPP metadata.
    </div>`;
  }

  richOutput.innerHTML = html;

  if (r.dotnetHotUpdate.length > 0) appendScannerSection('DLLs Principais & Hot-Update (.NET / HybridCLR)', r.dotnetHotUpdate, true);
  if (r.dotnetStudio.length > 0) appendScannerSection('DLLs Próprias do Estúdio / Jogo', r.dotnetStudio, true);
  if (r.il2cppMetadata.length > 0 || r.il2cppBinaries.length > 0) {
    appendScannerSection('Arquivos IL2CPP Detectados', [...r.il2cppMetadata, ...r.il2cppBinaries], false);
  }
  if (r.assetBundles.length > 0) {
    appendScannerSection(`AssetBundles UnityFS Detectados (top 40 de ${r.assetBundles.length})`, r.assetBundles.slice(0, 40), false);
  }
  if (r.zstdFiles.length > 0) {
    appendScannerSection(`Arquivos Comprimidos Zstd (${r.zstdFiles.length})`, r.zstdFiles.slice(0, 30), false);
  }
}

function appendScannerSection(title, items, allowOpenDotNet) {
  const h = document.createElement('div');
  h.className = 'section-title';
  h.textContent = title;
  richOutput.appendChild(h);

  const table = document.createElement('table');
  table.className = 'scanner-table';
  table.innerHTML = '<thead><tr><th>Arquivo</th><th>Caminho Relativo</th><th>Tamanho</th><th>Ação</th></tr></thead><tbody></tbody>';
  const tbody = table.querySelector('tbody');

  for (const item of items) {
    const tr = document.createElement('tr');
    const sizeText = item.size > 1048576 ? `${(item.size / 1048576).toFixed(2)} MB` : `${(item.size / 1024).toFixed(1)} KB`;
    tr.innerHTML = `
      <td><strong>${escapeHtml(item.file.name)}</strong></td>
      <td style="color:#94a3b8">${escapeHtml(item.relPath)}</td>
      <td>${sizeText}</td>
      <td></td>
    `;
    const tdAct = tr.lastElementChild;
    if (allowOpenDotNet) {
      const btn = document.createElement('button');
      btn.className = 'secondary-btn';
      btn.textContent = 'Abrir esta DLL';
      btn.addEventListener('click', () => {
        if (state.isBusy) return;
        switchTab('csharp');
        runDotNetAnalysis([item.file]);
      });
      tdAct.appendChild(btn);
    } else {
      tdAct.textContent = item.signature || 'Detectado';
    }
    tbody.appendChild(tr);
  }

  richOutput.appendChild(table);
}

// --- Strings ---
function renderStringsView() {
  if (!state.metadata) {
    codeOutput.textContent = '// Carregue uma pasta ou DLL para inspecionar strings literais.';
    return;
  }

  const q = stringSearchInput.value.trim().toLowerCase();
  const onlyClues = onlyInterestingStringsToggle.checked;
  const filtered = [];

  for (const s of state.strings) {
    if (onlyClues && !CLUE_REGEX.test(s.value)) continue;
    if (q && !s.value.toLowerCase().includes(q) && !s.assemblyName.toLowerCase().includes(q)) continue;
    filtered.push(s);
    if (filtered.length >= 600) break;
  }

  const header = [`// Total de strings: ${state.strings.length} | Exibindo: ${filtered.length}`, ''];
  codeOutput.textContent = [...header, ...filtered.map((s) => `[${s.assemblyName}] ${JSON.stringify(s.value)}`)].join('\n');
}

// --- Navegação de Abas ---
function switchTab(viewName) {
  state.activeView = viewName;
  tabs.forEach((t) => t.classList.toggle('active', t.dataset.view === viewName));
  renderActiveView();
}

tabs.forEach((tab) => {
  tab.addEventListener('click', () => switchTab(tab.dataset.view));
});

function renderActiveView() {
  const isRich = state.activeView === 'deepsearch' || state.activeView === 'scanner';
  codeOutput.classList.toggle('hidden', isRich);
  richOutput.classList.toggle('hidden', !isRich);

  csharpSubbar.classList.toggle('hidden', state.activeView !== 'csharp');
  deepSearchSubbar.classList.toggle('hidden', state.activeView !== 'deepsearch');
  methodSubbar.classList.toggle('hidden', state.activeView !== 'disasm');
  stringsSubbar.classList.toggle('hidden', state.activeView !== 'strings');

  if (state.activeView === 'csharp') {
    renderCSharpCodeView();
    return;
  }

  if (state.activeView === 'deepsearch') {
    renderDeepSearchResults();
    return;
  }

  if (state.activeView === 'scanner') {
    renderScannerPanel();
    return;
  }

  if (state.activeView === 'disasm') {
    codeOutput.textContent = state.selectedType
      ? (state.currentMethodDisasm || '// Carregando...')
      : '// Selecione uma classe à esquerda e escolha um método acima.';
    return;
  }

  if (state.activeView === 'strings') {
    renderStringsView();
    return;
  }

  if (state.activeView === 'logs') {
    codeOutput.textContent = state.logs.length > 0 ? state.logs.join('\n') : '// Nenhum log registrado.';
  }
}

// --- Listeners com Debounce e Persistência ---
methodSelect.addEventListener('change', requestMethodDisasm);
showRawHexToggle.addEventListener('change', () => { savePrefs(); requestMethodDisasm(); });
decompileToggle.addEventListener('change', () => { savePrefs(); requestTypeDecompilation(); });
showAsmCommentsToggle.addEventListener('change', () => { savePrefs(); requestTypeDecompilation(); });
hideCompilerGenToggle.addEventListener('change', () => { savePrefs(); renderTypeList(); });

searchInput.addEventListener('input', debounce(renderTypeList, 120));
stringSearchInput.addEventListener('input', debounce(renderStringsView, 120));
onlyInterestingStringsToggle.addEventListener('change', renderStringsView);

findInCodeInput.addEventListener('input', debounce(() => {
  state.findMatchCursor = 0;
  renderCSharpCodeView();
}, 120));
findInCodeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    jumpToNextCodeMatch();
  }
});

assemblyFilter.addEventListener('change', () => {
  updateZipButtonLabel();
  renderTypeList();
});

// --- Copiar e Exportações (tudo pesado no Worker!) ---
copyCodeBtn.addEventListener('click', async () => {
  if (!state.currentTypeCode) return;
  try {
    await navigator.clipboard.writeText(state.currentTypeCode);
    const old = copyCodeBtn.textContent;
    copyCodeBtn.textContent = 'Copiado!';
    setTimeout(() => { copyCodeBtn.textContent = old; }, 1200);
  } catch {
    statusBar.textContent = 'Não foi possível copiar automaticamente (permissão do navegador).';
  }
});

exportClassBtn.addEventListener('click', () => {
  if (!state.selectedType || !state.currentTypeCode) return;
  const safeName = (state.selectedType.fullDisplayName || state.selectedType.name).replace(/[^a-zA-Z0-9._-]/g, '_');
  triggerDownload(`${safeName}.cs`, new Blob([state.currentTypeCode], { type: 'text/plain;charset=utf-8' }));
});

exportZipBtn.addEventListener('click', () => {
  if (!state.metadata) return;
  const asm = assemblyFilter.value;
  if (!asm && state.metadata.stats.types > 3000) {
    if (!confirm(`Exportar todos os ${state.metadata.stats.types} tipos? Selecione um assembly no filtro para ser mais rápido.`)) return;
  }
  exportZipBtn.disabled = true;
  worker.postMessage({
    action: 'exportProjectZip',
    assemblyName: asm,
    shouldDecompile: decompileToggle.checked,
    showComments: showAsmCommentsToggle.checked,
    hideCompilerGen: hideCompilerGenToggle.checked
  });
});

exportAllBtn.addEventListener('click', () => {
  if (!state.metadata) return;
  exportAllBtn.disabled = true;
  worker.postMessage({
    action: 'exportDumpCs',
    showComments: showAsmCommentsToggle.checked,
    hideCompilerGen: hideCompilerGenToggle.checked
  });
});

function triggerDownload(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}