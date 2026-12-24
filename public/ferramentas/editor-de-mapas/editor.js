/**
 * ============================================================================
 * EDITOR INTERATIVO DE MAPA SVG — VERSÃO ENXUTA (editor.js)
 * ============================================================================
 * Depende de `topology.js` (`window.KodMapTopology`).
 * 4 elementos simples:
 *   1. Casas (P.C. ou Casa Normal)
 *   2. Caminhos (Retas e Curvas Bézier)
 *   3. Portais (ligação entre duas casas: entradas, saídas, teletransporte)
 *   4. Objetos (marcadores interativos vinculados a uma casa)
 * ============================================================================
 */
(() => {
  'use strict';

  const T = window.KodMapTopology;
  if (!T) {
    console.error('KodMapTopology não foi carregado. Verifique se topology.js está antes de editor.js.');
    return;
  }
  const SvgExp = window.KodMapSvgExporter || null;

  const {
    NORMALIZED_MAX_DIM,
    RING_NODE_IDS,
    RING_PATH_IDS,
    REGIONS_CATALOG,
    OBJECT_KINDS,
    DEFAULT_SVG_STYLE,
    normalizeSvgStyle,
    getRegionColor,
    getObjectKindInfo,
    roundPt,
    normalizeAngleDeg,
    getUnitScale,
    buildNodeMap,
    escapeXml,
    createInitialTopology,
    makeDefaultControlPoints,
    normalizeTopology,
    evalPathCurve,
    findNearestTOnPath,
    buildPathSvgD,
    sampleUniformStepDots,
    removePathFromStraightPairs,
    hasStraightPair,
    splitPathAtStepInPlace,
    mergePathsAtNodeInPlace,
    generateCentralBaseRingInPlace,
    rotateCentralBaseRingInPlace,
    detectStraightPairsForNode,
    buildCompiledTileGraph,
    computeReachableFromPos,
    computeLineOfSightFromPos,
    computeAreaFromPos,
    validateTopology,
    generateCleanOverlaySvg
  } = T;

  // ==========================================================================
  // CONSTANTES DA UI
  // ==========================================================================
  const DRAFT_STORAGE_KEY = 'kod_bezier_map_editor_lean_v1';
  const MAX_HISTORY = 45;
  const PAIR_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SNAP_THRESHOLD_SCREEN_PX = 14;
  const PREVIEW_IMAGE_MAX_DIM = 2400;

  const TOOLS = [
    { id: 'edit', key: '1', icon: '✋', label: 'Editar' },
    { id: 'node', key: '2', icon: '⭕', label: 'Casa' },
    { id: 'connect', key: '3', icon: '〰️', label: 'Caminho' },
    { id: 'portal', key: '4', icon: '🌀', label: 'Portal' },
    { id: 'object', key: '5', icon: '📦', label: 'Objeto' },
    { id: 'test', key: '6', icon: '🎯', label: 'Testar' }
  ];

  // ==========================================================================
  // ESTADO DA APLICAÇÃO
  // ==========================================================================
  let initialTopo = createInitialTopology(2000, 1515);
  try {
    const saved =
      localStorage.getItem(DRAFT_STORAGE_KEY) ||
      localStorage.getItem('kod_bezier_map_editor_draft_v6') ||
      localStorage.getItem('kod_bezier_map_editor_draft_v5');
    if (saved) initialTopo = normalizeTopology(JSON.parse(saved));
  } catch (_) { }

  const state = {
    topology: initialTopo,
    history: [],
    lastSavedAt: null,
    tool: 'edit',
    activeRegionId: 'city',
    defaultSteps: 5,
    defaultCurveType: 'straight',
    defaultNewNodeIsPC: true,
    defaultPortalBidirectional: true,
    defaultPortalCost: 1,
    defaultPortalRequiresItem: false,
    defaultPortalInteriorStyle: 'auto',
    defaultObjectKind: 'item',
    defaultObjectArt: 'auto',
    selected: null, // { kind: 'node'|'path'|'portal'|'object', id, highlightMeter?: number }
    connectFromNodeId: null,
    portalFromNodeId: null,
    ringStepsPerArc: 4,
    ringRadiusRatio: (initialTopo.centralRing && initialTopo.centralRing.radius) || 165,
    ringRotationDeg: normalizeAngleDeg((initialTopo.centralRing && initialTopo.centralRing.rotationDeg) || 0),
    cursorMapPos: null,
    snapGuides: { x: null, y: null },
    smartSnap: true,
    bgOpacity: 65,
    svgScale: 1.0,
    showSvgLayer: true,
    showMeterDots: true,
    showPortals: true,
    showLabels: true,
    svgStudioOpen: false,
    svgStudioZoomActual: false,
    camera: { tx: 0, ty: 0, scale: 0.45 },
    testOrigin: null, // { type: 'node', id } | { type: 'dot', pathId, meter }
    testMode: 'move',
    testMoveMeters: 8,
    testAttackMin: 0,
    testAttackMax: 12,
    testIgnorePC: false,
    testAreaDepth: 1
  };

  let panState = null;
  let dragState = null;
  let spacePressed = false;
  let saveTimer = null;
  let toastTimer = null;
  let rafRenderId = null;
  let lastDotClick = { key: null, time: 0 };
  let currentBoardObjectUrl = null;
  let zoomRenderTimer = null;

  function revokeBoardObjectUrl() {
    if (currentBoardObjectUrl) {
      URL.revokeObjectURL(currentBoardObjectUrl);
      currentBoardObjectUrl = null;
    }
  }

  window.addEventListener('beforeunload', revokeBoardObjectUrl);

  // ==========================================================================
  // REFERÊNCIAS DE DOM
  // ==========================================================================
  const elHeaderStats = document.getElementById('header-stats');
  const elToolsNav = document.getElementById('tools-nav');
  const elRegionsBar = document.getElementById('regions-bar');
  const elBtnUndo = document.getElementById('btn-undo');
  const elInputImage = document.getElementById('input-image-file');
  const elInputJson = document.getElementById('input-json-file');
  const elRangeOpacity = document.getElementById('range-opacity');
  const elOpacityVal = document.getElementById('opacity-val');
  const elRangeSvgScale = document.getElementById('range-svg-scale');
  const elSvgScaleVal = document.getElementById('svg-scale-val');
  const elChkSmartSnap = document.getElementById('chk-smart-snap');
  const elChkSvgLayer = document.getElementById('chk-svg-layer');
  const elChkMeterDots = document.getElementById('chk-meter-dots');
  const elChkPortals = document.getElementById('chk-portals');
  const elChkLabels = document.getElementById('chk-labels');
  const elViewport = document.getElementById('canvas-viewport');
  const elStage = document.getElementById('canvas-stage');
  const elBoardImg = document.getElementById('board-image');
  const elEmptyOverlay = document.getElementById('empty-image-overlay');
  const elSvg = document.getElementById('map-svg');
  const elFloatingDock = document.getElementById('floating-path-dock');
  const elSidebar = document.getElementById('sidebar');
  const elToolHint = document.getElementById('tool-hint');
  const elStatusToast = document.getElementById('status-toast');
  const elBtnSvgStudio = document.getElementById('btn-svg-studio');
  const elSvgStudioModal = document.getElementById('svg-studio-modal');
  const elSvgStudioStage = document.getElementById('svg-studio-stage');
  const elSvgStudioPreview = document.getElementById('svg-studio-preview');
  const elSvgStudioPanel = document.getElementById('svg-studio-panel');
  const elSvgStudioMeta = document.getElementById('svg-studio-meta');
  const elBtnStudioZoom = document.getElementById('btn-studio-zoom');
  const elBtnStudioCopy = document.getElementById('btn-studio-copy');
  const elBtnStudioDownload = document.getElementById('btn-studio-download');
  const elBtnStudioClose = document.getElementById('btn-studio-close');

  // ==========================================================================
  // HELPERS DE ESTILO SVG PERSONALIZADO & CATÁLOGO DE ARTES
  // ==========================================================================
  const FALLBACK_BACKDROP_THEMES = [
    { id: 'space', label: '🌌 Espaço Cósmico' },
    { id: 'dark', label: '🌑 Escuro Limpo' },
    { id: 'transparent', label: '🏁 Transparente' }
  ];
  const FALLBACK_INTERIOR_STYLES = [
    { id: 'auto', label: '✨ Automático' },
    { id: 'corridor', label: '🏥 Corredor Metálico' },
    { id: 'airplane', label: '✈️ Avião de Transporte' },
    { id: 'cave', label: '🪨 Caverna Rochosa' },
    { id: 'lab', label: '🧪 Laboratório Sci-Fi' },
    { id: 'bunker', label: '🛡️ Bunker Geométrico' },
    { id: 'none', label: '🚫 Sem Moldura' }
  ];

  function getBackdropThemes() {
    return (SvgExp && SvgExp.BACKDROP_THEMES) || FALLBACK_BACKDROP_THEMES;
  }

  function getInteriorStyles() {
    return (SvgExp && SvgExp.INTERIOR_STYLES) || FALLBACK_INTERIOR_STYLES;
  }

  function getObjectArtCatalog() {
    return (SvgExp && SvgExp.OBJECT_ART_CATALOG) || [
      { id: 'auto', label: 'Automático (pelo nome/tipo)', group: 'Padrão' },
      { id: 'badge', label: 'Ícone Simples do Tipo', group: 'Padrão' }
    ];
  }

  function getArtLabel(artId) {
    const map = SvgExp && SvgExp.ART_CATALOG_MAP;
    if (map && map[artId]) return map[artId].label;
    return artId === 'badge' ? 'Ícone Simples do Tipo' : 'Automático';
  }

  function getFriendlyArtShortName(artId) {
    const raw = getArtLabel(artId);
    return raw.replace(/\s*\([^)]*\)\s*/g, '').trim() || raw;
  }

  function buildArtSelectOptionsHtml(selectedArt) {
    const catalog = getObjectArtCatalog();
    const groups = new Map();
    catalog.forEach((item) => {
      const grp = item.group || 'Outros';
      if (!groups.has(grp)) groups.set(grp, []);
      groups.get(grp).push(item);
    });
    let html = '';
    groups.forEach((items, grpName) => {
      html += `<optgroup label="${escapeXml(grpName)}">`;
      items.forEach((item) => {
        const sel = (selectedArt || 'auto') === item.id ? ' selected' : '';
        html += `<option value="${escapeXml(item.id)}"${sel}>${escapeXml(item.label)}</option>`;
      });
      html += '</optgroup>';
    });
    return html;
  }

  function renderArtThumbHtml(artId, kind) {
    if (SvgExp && typeof SvgExp.renderArtThumbnailSvg === 'function') {
      return SvgExp.renderArtThumbnailSvg(artId, kind);
    }
    const kInfo = getObjectKindInfo(kind);
    return `<span>${escapeXml(kInfo.icon)}</span>`;
  }

  function getSvgStyle() {
    state.topology.svgStyle = normalizeSvgStyle(state.topology.svgStyle);
    return state.topology.svgStyle;
  }

  function patchSvgStyle(patch) {
    state.topology.svgStyle = normalizeSvgStyle({ ...getSvgStyle(), ...patch });
    scheduleAutoSave();
    if (state.svgStudioOpen) renderSvgStudio();
    renderSidebar();
  }

  function buildExportedSvgString() {
    const style = getSvgStyle();
    const useStyled = Boolean(style.enabled) && SvgExp && typeof SvgExp.generateStyledMapSvg === 'function';
    if (useStyled) {
      return SvgExp.generateStyledMapSvg(state.topology, {
        ...style,
        includeAccessLinks: style.showAccessLinks,
        includePortals: style.showPortalLines,
        includeMeterDots: state.showMeterDots,
        svgScale: state.svgScale
      });
    }
    return generateCleanOverlaySvg(state.topology, {
      includeMeterDots: state.showMeterDots,
      includePortals: style.showPortalLines,
      svgScale: state.svgScale
    });
  }

  // ==========================================================================
  // HELPERS DE ESTADO, HISTÓRICO E CÂMERA
  // ==========================================================================
  function flashStatus(msg) {
    elStatusToast.textContent = msg;
    elStatusToast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elStatusToast.classList.add('hidden'), 3200);
  }

  function scheduleAutoSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(state.topology));
        state.lastSavedAt = new Date();
        updateHeaderStats();
      } catch (_) { }
    }, 400);
  }

  function scheduleSvgRender() {
    if (rafRenderId !== null) return;
    rafRenderId = requestAnimationFrame(() => {
      rafRenderId = null;
      renderSvg();
    });
  }

  function cloneTopology(topo) {
    return JSON.parse(JSON.stringify(topo));
  }

  function pushUndoSnapshot(snapshot) {
    state.history.push(snapshot);
    if (state.history.length > MAX_HISTORY) state.history.shift();
    elBtnUndo.disabled = false;
  }

  function commitTopology(mutatorFn) {
    pushUndoSnapshot(cloneTopology(state.topology));
    const ret = mutatorFn(state.topology);
    scheduleAutoSave();
    renderAll();
    return ret;
  }

  function syncRingStateFromTopology() {
    const cr = state.topology.centralRing;
    if (cr) {
      state.ringRotationDeg = normalizeAngleDeg(cr.rotationDeg || 0);
      state.ringRadiusRatio = Math.round((cr.radius || 165) / getUnitScale(state.topology));
    }
  }

  function undo() {
    if (!state.history.length) return;
    state.topology = state.history.pop();
    state.connectFromNodeId = null;
    state.portalFromNodeId = null;
    syncRingStateFromTopology();

    if (state.selected) {
      const { kind, id } = state.selected;
      const exists =
        (kind === 'node' && state.topology.connectionPoints.some((n) => n.id === id)) ||
        (kind === 'path' && state.topology.paths.some((p) => p.id === id)) ||
        (kind === 'portal' && state.topology.portals.some((ptl) => ptl.id === id)) ||
        (kind === 'object' && state.topology.objects.some((o) => o.id === id));
      if (!exists) state.selected = null;
    }
    scheduleAutoSave();
    renderAll();
  }

  function applyCameraTransform() {
    const { width, height } = state.topology.coordinateSpace;
    elStage.style.width = `${width}px`;
    elStage.style.height = `${height}px`;
    elStage.style.transform = `translate(${state.camera.tx}px, ${state.camera.ty}px) scale(${state.camera.scale})`;
  }

  function fitToViewport() {
    const { width, height } = state.topology.coordinateSpace;
    const pad = 32;
    const scale = Math.min(
      Math.max((elViewport.clientWidth - pad) / width, 0.08),
      Math.max((elViewport.clientHeight - pad) / height, 0.08),
      1.5
    );
    state.camera = {
      scale,
      tx: (elViewport.clientWidth - width * scale) / 2,
      ty: (elViewport.clientHeight - height * scale) / 2
    };
    applyCameraTransform();
    renderSvg();
  }

  function screenToMap(clientX, clientY) {
    const rect = elViewport.getBoundingClientRect();
    return {
      x: Math.round((clientX - rect.left - state.camera.tx) / state.camera.scale),
      y: Math.round((clientY - rect.top - state.camera.ty) / state.camera.scale)
    };
  }

  function getViewportCenterInMap() {
    const rect = elViewport.getBoundingClientRect();
    const pt = screenToMap(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const { width, height } = state.topology.coordinateSpace;
    return {
      x: Math.max(80, Math.min(width - 80, pt.x)),
      y: Math.max(80, Math.min(height - 80, pt.y))
    };
  }

  function applySmartSnap(pt, ignoreNodeId = null) {
    if (!state.smartSnap) {
      state.snapGuides = { x: null, y: null };
      return pt;
    }
    const tol = SNAP_THRESHOLD_SCREEN_PX / Math.max(state.camera.scale, 0.15);
    let snapX = null;
    let snapY = null;
    let bestDx = tol;
    let bestDy = tol;

    state.topology.connectionPoints.forEach((n) => {
      if (n.id === ignoreNodeId) return;
      const dx = Math.abs(n.visualPos.x - pt.x);
      const dy = Math.abs(n.visualPos.y - pt.y);
      if (dx < bestDx) { bestDx = dx; snapX = n.visualPos.x; }
      if (dy < bestDy) { bestDy = dy; snapY = n.visualPos.y; }
    });

    state.snapGuides = { x: snapX, y: snapY };
    return { x: snapX !== null ? snapX : pt.x, y: snapY !== null ? snapY : pt.y };
  }

  function downloadTextFile(filename, text, mime) {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function loadImageFromFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const rawUrl = URL.createObjectURL(file);
    const tmpImg = new Image();
    tmpImg.onload = () => {
      const nw = tmpImg.naturalWidth;
      const nh = tmpImg.naturalHeight;
      const maxSide = Math.max(nw, nh);

      if (state.topology.connectionPoints.length === 0 && state.topology.objects.length === 0) {
        const k = maxSide > NORMALIZED_MAX_DIM ? NORMALIZED_MAX_DIM / maxSide : 1;
        state.topology.coordinateSpace = {
          width: Math.round(nw * k),
          height: Math.round(nh * k)
        };
      }

      if (maxSide > PREVIEW_IMAGE_MAX_DIM) {
        const ratio = PREVIEW_IMAGE_MAX_DIM / maxSide;
        const pw = Math.round(nw * ratio);
        const ph = Math.round(nh * ratio);
        const off = document.createElement('canvas');
        off.width = pw;
        off.height = ph;
        const ctx = off.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(tmpImg, 0, 0, pw, ph);
        URL.revokeObjectURL(rawUrl);
        revokeBoardObjectUrl();
        elBoardImg.src = off.toDataURL('image/webp', 0.9);
        flashStatus(`Imagem otimizada (${nw}×${nh} → ${pw}×${ph}) para navegação fluida!`);
      } else {
        revokeBoardObjectUrl();
        currentBoardObjectUrl = rawUrl;
        elBoardImg.src = rawUrl;
        flashStatus(`Imagem "${file.name}" carregada (${nw}×${nh})!`);
      }

      elBoardImg.classList.remove('hidden');
      elEmptyOverlay.classList.add('hidden');
      applyCameraTransform();
      fitToViewport();
    };
    tmpImg.onerror = () => {
      URL.revokeObjectURL(rawUrl);
      flashStatus('❌ Não foi possível abrir esta imagem.');
    };
    tmpImg.src = rawUrl;
  }

  // ==========================================================================
  // AÇÕES DE EDIÇÃO (CASAS, CAMINHOS, PORTAIS E OBJETOS)
  // ==========================================================================
  function getNextAvailableSpawnNumber() {
    const used = new Set(
      state.topology.connectionPoints
        .map((n) => n.spawnNumber)
        .filter((v) => v !== null && v !== undefined)
    );
    for (let i = 1; i <= 20; i++) {
      if (!used.has(i)) return i;
    }
    return 1;
  }

  function findNearestNode(pt, maxDist) {
    let nearest = null;
    let bestD = Infinity;
    state.topology.connectionPoints.forEach((n) => {
      const d = Math.hypot(n.visualPos.x - pt.x, n.visualPos.y - pt.y);
      if (d < bestD) { bestD = d; nearest = n; }
    });
    return bestD <= maxDist ? nearest : null;
  }

  function addNodeAt(rawPt) {
    const pt = applySmartSnap(rawPt);
    state.snapGuides = { x: null, y: null };
    const isPC = state.activeRegionId === 'central_base' ? false : state.defaultNewNodeIsPC;
    const prefix = isPC ? 'pc' : 'casa';
    const nm = buildNodeMap(state.topology.connectionPoints);
    let num = state.topology.connectionPoints.length + 1;
    let id = `${prefix}_${state.activeRegionId}_${String(num).padStart(2, '0')}`;
    while (nm.has(id)) {
      num++;
      id = `${prefix}_${state.activeRegionId}_${String(num).padStart(2, '0')}`;
    }

    commitTopology((topo) => {
      topo.connectionPoints.push({
        id,
        label: '',
        regionId: state.activeRegionId,
        isConnectionPoint: isPC,
        spawnNumber: null,
        isSpawnPoint: false,
        visualPos: { x: pt.x, y: pt.y },
        straightThroughPairs: []
      });
    });
    state.selected = { kind: 'node', id };
    renderAll();
  }

  function setNodeIsConnectionPoint(nodeId, isPC) {
    const nextIsPC = Boolean(isPC);
    let changed = false;
    commitTopology((topo) => {
      const n = topo.connectionPoints.find((item) => item.id === nodeId);
      if (!n || (n.isConnectionPoint !== false) === nextIsPC) return;
      changed = true;
      n.isConnectionPoint = nextIsPC;

      const incident = topo.paths.filter((p) => p.fromNodeId === nodeId || p.toNodeId === nodeId);
      if (!nextIsPC) {
        if (incident.length === 2) {
          n.straightThroughPairs = [[incident[0].id, incident[1].id]];
        }
      } else {
        const nm = buildNodeMap(topo.connectionPoints);
        n.straightThroughPairs = detectStraightPairsForNode(n.id, topo.paths, nm, 18);
      }
    });
    if (changed) {
      flashStatus(
        nextIsPC
          ? '⭕ Convertido em Ponto de Conexão (P.C.)!'
          : '🔵 Convertido em Casa Normal (não conta como P.C.)!'
      );
    }
  }

  function createPathBetween(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;

    const dup = state.topology.paths.find(
      (p) => (p.fromNodeId === fromId && p.toNodeId === toId) || (p.fromNodeId === toId && p.toNodeId === fromId)
    );
    if (dup) {
      flashStatus('Já existe um caminho ligando essas duas casas — selecionado para edição.');
      state.selected = { kind: 'path', id: dup.id, highlightMeter: null };
      renderAll();
      return;
    }

    const nm = buildNodeMap(state.topology.connectionPoints);
    const a = nm.get(fromId);
    const b = nm.get(toId);
    if (!a || !b) return;

    const existingIds = new Set(state.topology.paths.map((p) => p.id));
    let num = state.topology.paths.length + 1;
    let id = `path_${state.activeRegionId}_${String(num).padStart(2, '0')}`;
    while (existingIds.has(id)) {
      num++;
      id = `path_${state.activeRegionId}_${String(num).padStart(2, '0')}`;
    }

    const curveType = state.defaultCurveType;
    const cps = makeDefaultControlPoints(a.visualPos, b.visualPos, curveType);
    const steps = Math.max(0, Math.round(Number(state.defaultSteps) || 0));
    const isStraight = curveType === 'straight';

    commitTopology((topo) => {
      topo.paths.push({
        id,
        regionId: state.activeRegionId,
        fromNodeId: fromId,
        toNodeId: toId,
        intermediateSteps: steps,
        lengthMeters: steps + 1,
        curveType,
        isStraight,
        blocksLineOfSight: state.activeRegionId === 'central_base' ? false : !isStraight,
        controlPoints: cps
      });
    });
    state.selected = { kind: 'path', id, highlightMeter: null };
    renderAll();
  }

  /**
   * Cria um Portal ligando duas casas (`fromNodeId` -> `toNodeId`).
   */
  function createPortalBetween(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;

    const dup = state.topology.portals.find(
      (ptl) =>
        (ptl.fromNodeId === fromId && ptl.toNodeId === toId) ||
        (ptl.fromNodeId === toId && ptl.toNodeId === fromId)
    );
    if (dup) {
      flashStatus('Já existe um portal ligando essas duas casas — selecionado para edição.');
      state.selected = { kind: 'portal', id: dup.id };
      renderAll();
      return;
    }

    const existingIds = new Set(state.topology.portals.map((ptl) => ptl.id));
    let num = state.topology.portals.length + 1;
    let id = `portal_${String(num).padStart(2, '0')}`;
    while (existingIds.has(id)) {
      num++;
      id = `portal_${String(num).padStart(2, '0')}`;
    }

    commitTopology((topo) => {
      topo.portals.push({
        id,
        label: '',
        fromNodeId: fromId,
        toNodeId: toId,
        bidirectional: state.defaultPortalBidirectional,
        costMeters: Math.max(0, Math.round(Number(state.defaultPortalCost) || 0)),
        requiresExplorationItem: Boolean(state.defaultPortalRequiresItem),
        canBeLocked: false,
        interiorStyle: state.defaultPortalInteriorStyle || 'auto',
        accessCode: ''
      });
    });
    state.selected = { kind: 'portal', id };
    flashStatus('🌀 Portal criado entre as duas casas!');
    renderAll();
  }

  /**
   * Promove uma bolinha (casa intermediária) em Casa Normal e inicia ou conclui um Portal nela.
   */
  function promoteDotForPortal(pathId, meterIndex, { startPortal = false, portalFromId = null } = {}) {
    let createdNodeId = null;
    commitTopology((topo) => {
      createdNodeId = splitPathAtStepInPlace(topo, pathId, meterIndex, { markAsConnectionPoint: false });
      if (createdNodeId && portalFromId && portalFromId !== createdNodeId) {
        const existingIds = new Set(topo.portals.map((ptl) => ptl.id));
        let num = topo.portals.length + 1;
        let id = `portal_${String(num).padStart(2, '0')}`;
        while (existingIds.has(id)) {
          num++;
          id = `portal_${String(num).padStart(2, '0')}`;
        }
        topo.portals.push({
          id,
          label: '',
          fromNodeId: portalFromId,
          toNodeId: createdNodeId,
          bidirectional: state.defaultPortalBidirectional,
          costMeters: Math.max(0, Math.round(Number(state.defaultPortalCost) || 0)),
          requiresExplorationItem: Boolean(state.defaultPortalRequiresItem),
          canBeLocked: false,
          interiorStyle: state.defaultPortalInteriorStyle || 'auto',
          accessCode: ''
        });
        state.selected = { kind: 'portal', id };
      }
    });

    if (!createdNodeId) return;

    if (startPortal) {
      state.portalFromNodeId = createdNodeId;
      const node = buildNodeMap(state.topology.connectionPoints).get(createdNodeId);
      state.cursorMapPos = node ? node.visualPos : null;
      flashStatus('🌀 Casa de origem do Portal marcada — clique na casa de destino!');
      renderAll();
    } else if (portalFromId) {
      state.portalFromNodeId = null;
      flashStatus('🌀 Portal criado diretamente na casa!');
      renderAll();
    }
  }

  /**
   * Cria um Objeto no mapa, vinculando automaticamente à casa mais próxima (ou a `explicitNodeId`).
   */
  function addObjectAt(pt, explicitNodeId = null) {
    const kindInfo = getObjectKindInfo(state.defaultObjectKind);
    const scale = getUnitScale(state.topology);
    const targetNode = explicitNodeId
      ? buildNodeMap(state.topology.connectionPoints).get(explicitNodeId)
      : findNearestNode(pt, 180 * scale);

    const existingIds = new Set(state.topology.objects.map((o) => o.id));
    let num = state.topology.objects.length + 1;
    let id = `obj_${String(num).padStart(2, '0')}`;
    while (existingIds.has(id)) {
      num++;
      id = `obj_${String(num).padStart(2, '0')}`;
    }

    const pos = explicitNodeId && targetNode ? { ...targetNode.visualPos } : roundPt(pt);
    const chosenArt = state.defaultObjectArt || 'auto';
    const defaultName =
      chosenArt !== 'auto' && chosenArt !== 'badge'
        ? getFriendlyArtShortName(chosenArt)
        : `${kindInfo.label.split(' ')[0]} ${num}`;

    commitTopology((topo) => {
      topo.objects.push({
        id,
        name: defaultName,
        icon: kindInfo.icon,
        kind: kindInfo.id,
        art: chosenArt,
        artScale: 1,
        artRotation: 0,
        regionId: targetNode ? targetNode.regionId : state.activeRegionId,
        nodeId: targetNode ? targetNode.id : null,
        canBeDestroyed: false,
        visualPos: pos
      });
    });
    state.selected = { kind: 'object', id };
    flashStatus(
      targetNode
        ? `${kindInfo.icon} Objeto criado e vinculado à casa "${targetNode.id}"!`
        : `${kindInfo.icon} Objeto criado (selecione uma casa para vinculá-lo no painel).`
    );
    renderAll();
  }

  /**
   * Promove uma bolinha (casa intermediária) em Casa Normal e cria um Objeto nela em 1 clique.
   */
  function addObjectOnDot(pathId, meterIndex) {
    const kindInfo = getObjectKindInfo(state.defaultObjectKind);
    let createdObjId = null;

    commitTopology((topo) => {
      const nodeId = splitPathAtStepInPlace(topo, pathId, meterIndex, { markAsConnectionPoint: false });
      if (!nodeId) return;
      const node = buildNodeMap(topo.connectionPoints).get(nodeId);
      const existingIds = new Set(topo.objects.map((o) => o.id));
      let num = topo.objects.length + 1;
      let id = `obj_${String(num).padStart(2, '0')}`;
      while (existingIds.has(id)) {
        num++;
        id = `obj_${String(num).padStart(2, '0')}`;
      }
      createdObjId = id;
      const chosenArt = state.defaultObjectArt || 'auto';
      const defaultName =
        chosenArt !== 'auto' && chosenArt !== 'badge'
          ? getFriendlyArtShortName(chosenArt)
          : `${kindInfo.label.split(' ')[0]} ${num}`;
      topo.objects.push({
        id,
        name: defaultName,
        icon: kindInfo.icon,
        kind: kindInfo.id,
        art: chosenArt,
        artScale: 1,
        artRotation: 0,
        regionId: node ? node.regionId : state.activeRegionId,
        nodeId,
        canBeDestroyed: false,
        visualPos: node ? { ...node.visualPos } : { x: 0, y: 0 }
      });
    });

    if (createdObjId) {
      state.selected = { kind: 'object', id: createdObjId };
      flashStatus(`${kindInfo.icon} Objeto colocado na casa #${meterIndex}!`);
      renderAll();
    }
  }

  function promoteDotAsSpawn(pathId, meterIndex, spawnNumber) {
    const safeSpawn = Math.max(1, Math.min(20, Math.round(Number(spawnNumber) || getNextAvailableSpawnNumber())));
    let createdNodeId = null;
    commitTopology((topo) => {
      createdNodeId = splitPathAtStepInPlace(topo, pathId, meterIndex, {
        markAsConnectionPoint: false,
        spawnNumber: safeSpawn
      });
    });
    if (createdNodeId) {
      state.selected = { kind: 'node', id: createdNodeId };
      flashStatus(`🎯 Casa #${meterIndex} marcada como Ponto de Queda #${safeSpawn}!`);
      renderAll();
    }
  }

  function promoteDotToNode(pathId, meterIndex, { startConnecting = false, connectFromId = null, markAsPC = true } = {}) {
    let createdNodeId = null;
    commitTopology((topo) => {
      createdNodeId = splitPathAtStepInPlace(topo, pathId, meterIndex, { markAsConnectionPoint: markAsPC });
      if (createdNodeId && connectFromId && connectFromId !== createdNodeId) {
        const nm = buildNodeMap(topo.connectionPoints);
        const a = nm.get(connectFromId);
        const b = nm.get(createdNodeId);
        if (a && b) {
          const existingIds = new Set(topo.paths.map((p) => p.id));
          let num = topo.paths.length + 1;
          let newPathId = `path_${state.activeRegionId}_${String(num).padStart(2, '0')}`;
          while (existingIds.has(newPathId)) {
            num++;
            newPathId = `path_${state.activeRegionId}_${String(num).padStart(2, '0')}`;
          }
          const curveType = state.defaultCurveType;
          const cps = makeDefaultControlPoints(a.visualPos, b.visualPos, curveType);
          const steps = Math.max(0, Math.round(Number(state.defaultSteps) || 0));
          const isStraight = curveType === 'straight';
          topo.paths.push({
            id: newPathId,
            regionId: state.activeRegionId,
            fromNodeId: connectFromId,
            toNodeId: createdNodeId,
            intermediateSteps: steps,
            lengthMeters: steps + 1,
            curveType,
            isStraight,
            blocksLineOfSight: state.activeRegionId === 'central_base' ? false : !isStraight,
            controlPoints: cps
          });
          state.selected = { kind: 'path', id: newPathId, highlightMeter: null };
        }
      }
    });

    if (!createdNodeId) return null;

    if (startConnecting) {
      state.connectFromNodeId = createdNodeId;
      const node = buildNodeMap(state.topology.connectionPoints).get(createdNodeId);
      state.cursorMapPos = node ? node.visualPos : null;
      flashStatus('⭕ Casa convertida em junção — clique na casa de destino!');
      renderAll();
    } else if (connectFromId) {
      state.connectFromNodeId = null;
      flashStatus('〰️ Caminho interligado na casa!');
      renderAll();
    } else {
      state.selected = { kind: 'node', id: createdNodeId };
      flashStatus(markAsPC ? '⭕ Casa promovida a P.C.!' : '🔵 Casa convertida em nó normal!');
      renderAll();
    }
    return createdNodeId;
  }

  function setPathCurveType(pathId, nextType) {
    commitTopology((topo) => {
      const p = topo.paths.find((item) => item.id === pathId);
      if (!p || p.curveType === nextType) return;
      const nm = buildNodeMap(topo.connectionPoints);
      const a = nm.get(p.fromNodeId);
      const b = nm.get(p.toNodeId);
      if (!a || !b) return;

      if (nextType === 'straight') {
        p.curveType = 'straight';
        p.isStraight = true;
        p.blocksLineOfSight = false;
        p.controlPoints = [];
      } else if (nextType === 'quadratic') {
        if (p.curveType === 'cubic' && p.controlPoints.length >= 2) {
          p.controlPoints = [
            roundPt({
              x: (p.controlPoints[0].x + p.controlPoints[1].x) / 2,
              y: (p.controlPoints[0].y + p.controlPoints[1].y) / 2
            })
          ];
        } else {
          p.controlPoints = makeDefaultControlPoints(a.visualPos, b.visualPos, 'quadratic');
        }
        p.curveType = 'quadratic';
        p.isStraight = false;
        if (p.regionId !== 'central_base') p.blocksLineOfSight = true;
        removePathFromStraightPairs(topo, p.id);
      } else if (nextType === 'cubic') {
        if (p.curveType === 'quadratic' && p.controlPoints.length >= 1) {
          const q = p.controlPoints[0];
          p.controlPoints = [
            roundPt({ x: a.visualPos.x + (2 / 3) * (q.x - a.visualPos.x), y: a.visualPos.y + (2 / 3) * (q.y - a.visualPos.y) }),
            roundPt({ x: b.visualPos.x + (2 / 3) * (q.x - b.visualPos.x), y: b.visualPos.y + (2 / 3) * (q.y - b.visualPos.y) })
          ];
        } else {
          p.controlPoints = makeDefaultControlPoints(a.visualPos, b.visualPos, 'cubic');
        }
        p.curveType = 'cubic';
        p.isStraight = false;
        if (p.regionId !== 'central_base') p.blocksLineOfSight = true;
        removePathFromStraightPairs(topo, p.id);
      }
    });
  }

  function flipPathCurve(pathId) {
    commitTopology((topo) => {
      const p = topo.paths.find((item) => item.id === pathId);
      if (!p || p.curveType === 'straight' || !p.controlPoints.length) return;
      const nm = buildNodeMap(topo.connectionPoints);
      const a = nm.get(p.fromNodeId);
      const b = nm.get(p.toNodeId);
      if (!a || !b) return;

      const dx = b.visualPos.x - a.visualPos.x;
      const dy = b.visualPos.y - a.visualPos.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1) return;

      p.controlPoints = p.controlPoints.map((cp) => {
        const proj = ((cp.x - a.visualPos.x) * dx + (cp.y - a.visualPos.y) * dy) / lenSq;
        const fx = a.visualPos.x + proj * dx;
        const fy = a.visualPos.y + proj * dy;
        return roundPt({ x: 2 * fx - cp.x, y: 2 * fy - cp.y });
      });
    });
  }

  function setPathIntermediateSteps(pathId, nextSteps, { skipRenderAll = false } = {}) {
    const clamped = Math.max(0, Math.min(60, Math.round(Number(nextSteps) || 0)));
    const mut = (topo) => {
      const p = topo.paths.find((item) => item.id === pathId);
      if (!p) return;
      p.intermediateSteps = clamped;
      p.lengthMeters = clamped + 1;
      if (state.selected && state.selected.kind === 'path' && state.selected.id === pathId) {
        if (state.selected.highlightMeter && state.selected.highlightMeter > clamped) {
          state.selected.highlightMeter = null;
        }
      }
    };

    if (skipRenderAll) {
      mut(state.topology);
      scheduleAutoSave();
      updateHeaderStats();
      renderSvg();
    } else {
      commitTopology(mut);
    }
  }

  function handleGenerateCentralBaseRing({ useExistingCenter = false } = {}) {
    const scale = getUnitScale(state.topology);
    const existingCr = state.topology.centralRing;
    const center = useExistingCenter && existingCr ? { x: existingCr.cx, y: existingCr.cy } : getViewportCenterInMap();
    const ringR = Math.round(state.ringRadiusRatio * scale);

    commitTopology((topo) => {
      generateCentralBaseRingInPlace(topo, {
        cx: center.x,
        cy: center.y,
        ringRadius: ringR,
        stepsPerArc: state.ringStepsPerArc,
        rotationDeg: state.ringRotationDeg
      });
    });
    state.tool = 'edit';
    state.selected = { kind: 'node', id: 'ring_bc_norte' };
    flashStatus(`⭕ Anel da Base Central atualizado (${state.ringRotationDeg}°)!`);
    renderAll();
  }

  function applyLiveCentralRingRotation(nextDeg, { commit = false } = {}) {
    const norm = normalizeAngleDeg(nextDeg);
    state.ringRotationDeg = norm;

    const run = (topo) => {
      rotateCentralBaseRingInPlace(topo, norm);
    };

    if (commit) {
      commitTopology(run);
    } else {
      run(state.topology);
      scheduleAutoSave();
      scheduleSvgRender();
    }

    const lbl = document.getElementById('lbl-bc-rot');
    if (lbl) lbl.textContent = `${norm}°`;
    const rng = document.getElementById('rng-bc-rot');
    if (rng && Number(rng.value) !== norm) rng.value = norm;
  }

  function deleteSelected() {
    if (!state.selected) return;
    const { kind, id } = state.selected;
    state.selected = null;

    commitTopology((topo) => {
      if (kind === 'node') {
        const removedPaths = new Set(
          topo.paths.filter((p) => p.fromNodeId === id || p.toNodeId === id).map((p) => p.id)
        );
        topo.connectionPoints = topo.connectionPoints
          .filter((n) => n.id !== id)
          .map((n) => ({
            ...n,
            straightThroughPairs: n.straightThroughPairs.filter(
              ([a, b]) => !removedPaths.has(a) && !removedPaths.has(b)
            )
          }));
        topo.paths = topo.paths.filter((p) => !removedPaths.has(p.id));
        topo.portals = topo.portals.filter((ptl) => ptl.fromNodeId !== id && ptl.toNodeId !== id);
        topo.objects.forEach((o) => { if (o.nodeId === id) o.nodeId = null; });
        if (!topo.connectionPoints.some((n) => n.regionId === 'central_base')) {
          topo.centralRing = null;
        }
      } else if (kind === 'path') {
        topo.paths = topo.paths.filter((p) => p.id !== id);
        removePathFromStraightPairs(topo, id);
      } else if (kind === 'portal') {
        topo.portals = topo.portals.filter((ptl) => ptl.id !== id);
      } else if (kind === 'object') {
        topo.objects = topo.objects.filter((o) => o.id !== id);
      }
    });
  }

  // ==========================================================================
  // RENDERIZAÇÃO (HEADER, BARRAS, SVG, DOCK E SIDEBAR)
  // ==========================================================================
  function updateHeaderStats() {
    const t = state.topology;
    const totalCasas =
      t.connectionPoints.length +
      t.paths.reduce((acc, p) => acc + Math.max(0, Number(p.intermediateSteps) || 0), 0);
    const savedText = state.lastSavedAt ? ` • Salvo às ${state.lastSavedAt.toLocaleTimeString('pt-BR')}` : '';
    const pcCount = t.connectionPoints.filter((n) => n.isConnectionPoint !== false).length;
    const normalCount = t.connectionPoints.length - pcCount;
    elHeaderStats.textContent = `${pcCount} P.C. • ${normalCount} normais • ${t.paths.length} caminhos (${totalCasas} casas) • ${t.portals.length} portais • ${t.objects.length} objetos${savedText}`;
    elBtnUndo.disabled = state.history.length === 0;
  }

  function updateHint() {
    elToolHint.className = 'hint-pill';
    const hints = {
      edit: '✋ Clique em qualquer casa, caminho, portal ou objeto para editar. Tecla [P] alterna P.C. ↔ Casa Normal.',
      node: state.defaultNewNodeIsPC && state.activeRegionId !== 'central_base'
        ? '⭕ Clique no tabuleiro para criar um Ponto de Conexão (P.C.) — ou mude para "Casa Normal" no painel.'
        : '🔵 Clique no tabuleiro para criar uma Casa Normal (usada em curvas, Spawns ou áreas internas).',
      connect: state.connectFromNodeId
        ? '〰️ Agora clique na casa de destino para fechar o caminho (Esc cancela).'
        : '〰️ Clique na casa de origem e depois na casa de destino para ligar um caminho.',
      portal: state.portalFromNodeId
        ? '🌀 Agora clique na casa de destino (dentro de um local ou outro ponto do mapa) para criar o Portal!'
        : '🌀 Clique em uma casa (ou bolinha do caminho) e depois em outra casa para ligá-las por um Portal.',
      object: '📦 Clique sobre qualquer casa (ou bolinha do caminho) para colocar um Objeto interativo nela.',
      test: '🎯 Clique em qualquer casa para simular Movimento (incluindo Portais!), Linha de Visão ou Área 1/2.'
    };
    elToolHint.textContent = hints[state.tool] || '';
    elViewport.style.cursor =
      state.tool === 'node' || state.tool === 'connect' || state.tool === 'portal' || state.tool === 'object'
        ? 'crosshair'
        : 'default';
  }

  function renderToolbar() {
    elToolsNav.innerHTML = '';
    TOOLS.forEach((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn btn-tool ${state.tool === t.id ? 'active' : ''}`;
      btn.title = `${t.label} (tecla ${t.key})`;
      btn.innerHTML = `<span>${t.icon}</span><span>${t.label}</span><span class="shortcut-tag">[${t.key}]</span>`;
      btn.addEventListener('click', () => {
        state.tool = t.id;
        state.connectFromNodeId = null;
        state.portalFromNodeId = null;
        state.snapGuides = { x: null, y: null };
        renderAll();
      });
      elToolsNav.appendChild(btn);
    });

    elRegionsBar.innerHTML = '';
    REGIONS_CATALOG.forEach((r) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `region-pill ${state.activeRegionId === r.id ? 'active' : ''}`;
      btn.textContent = r.label;
      if (state.activeRegionId === r.id) btn.style.backgroundColor = r.color;
      btn.addEventListener('click', () => {
        state.activeRegionId = r.id;
        renderToolbar();
      });
      elRegionsBar.appendChild(btn);
    });
  }

  function svgEl(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) node.setAttribute(k, String(v));
    }
    return node;
  }

  function getActiveTestResult() {
    if (state.tool !== 'test' || !state.testOrigin) return null;
    if (state.testMode === 'move') {
      return { mode: 'move', ...computeReachableFromPos(state.topology, state.testOrigin, state.testMoveMeters) };
    }
    if (state.testMode === 'attack') {
      return {
        mode: 'attack',
        ...computeLineOfSightFromPos(
          state.topology,
          state.testOrigin,
          state.testAttackMin,
          state.testAttackMax,
          state.testIgnorePC
        )
      };
    }
    return { mode: 'area', ...computeAreaFromPos(state.topology, state.testOrigin, state.testAreaDepth) };
  }

  // ==========================================================================
  // BARRA FLUTUANTE CONTEXTUAL (DOCK INFERIOR)
  // ==========================================================================
  function renderFloatingPathDock() {
    if (!state.selected || state.tool === 'test') {
      elFloatingDock.classList.add('hidden');
      elFloatingDock.innerHTML = '';
      return;
    }

    // 1. Dock para Casa selecionada
    if (state.selected.kind === 'node') {
      const cp = state.topology.connectionPoints.find((n) => n.id === state.selected.id);
      if (!cp) { elFloatingDock.classList.add('hidden'); return; }

      const isPC = cp.isConnectionPoint !== false;
      const hasSpawn = cp.spawnNumber !== null && cp.spawnNumber !== undefined;
      const incidentCount = state.topology.paths.filter((item) => item.fromNodeId === cp.id || item.toNodeId === cp.id).length;
      const suggestedSpawn = getNextAvailableSpawnNumber();

      elFloatingDock.classList.remove('hidden');
      elFloatingDock.innerHTML = `
        <div class="seg-group" role="group" aria-label="Tipo da casa">
          <button type="button" class="seg-btn ${isPC ? 'active' : ''}" id="dock-node-pc" title="Conta como Ponto de Conexão (tecla P)">⭕ Ponto de Conexão</button>
          <button type="button" class="seg-btn ${!isPC ? 'active' : ''}" id="dock-node-normal" title="Casa normal de caminho (tecla P)">🔵 Casa Normal</button>
        </div>
        <span class="dock-sep"></span>
        <button type="button" class="btn btn-xs ${hasSpawn ? 'btn-amber' : 'btn-purple'}" id="dock-node-spawn">
          ${hasSpawn ? `🎯 Spawn #${cp.spawnNumber} ×` : `🎯 Spawn #${suggestedSpawn}`}
        </button>
        <button type="button" class="btn btn-xs btn-cyan" id="dock-node-portal" title="Abrir um Portal saindo desta casa">🌀 Portal daqui</button>
        <button type="button" class="btn btn-xs btn-emerald" id="dock-node-obj" title="Colocar um Objeto nesta casa">📦 + Objeto</button>
        ${incidentCount === 2
          ? '<button type="button" class="btn btn-xs btn-sky" id="dock-node-merge" title="Unir os 2 caminhos ligados a esta casa">🔗 Fundir</button>'
          : ''
        }
        <span class="dock-sep"></span>
        <button type="button" class="btn btn-xs btn-danger" id="dock-node-delete" title="Excluir (Delete)">🗑️</button>
      `;

      elFloatingDock.querySelector('#dock-node-pc').addEventListener('click', () => setNodeIsConnectionPoint(cp.id, true));
      elFloatingDock.querySelector('#dock-node-normal').addEventListener('click', () => setNodeIsConnectionPoint(cp.id, false));
      elFloatingDock.querySelector('#dock-node-spawn').addEventListener('click', () => {
        commitTopology((topo) => {
          const n = topo.connectionPoints.find((item) => item.id === cp.id);
          if (!n) return;
          if (n.spawnNumber !== null && n.spawnNumber !== undefined) {
            n.spawnNumber = null;
            n.isSpawnPoint = false;
          } else {
            n.spawnNumber = suggestedSpawn;
            n.isSpawnPoint = true;
          }
        });
      });
      elFloatingDock.querySelector('#dock-node-portal').addEventListener('click', () => {
        state.tool = 'portal';
        state.portalFromNodeId = cp.id;
        state.cursorMapPos = { ...cp.visualPos };
        renderAll();
      });
      elFloatingDock.querySelector('#dock-node-obj').addEventListener('click', () => {
        addObjectAt(cp.visualPos, cp.id);
      });
      const btnMerge = elFloatingDock.querySelector('#dock-node-merge');
      if (btnMerge) {
        btnMerge.addEventListener('click', () => {
          let mergedId = null;
          commitTopology((topo) => { mergedId = mergePathsAtNodeInPlace(topo, cp.id); });
          if (mergedId) {
            state.selected = { kind: 'path', id: mergedId, highlightMeter: null };
            flashStatus('🔗 Os 2 caminhos foram unidos em 1!');
            renderAll();
          } else {
            flashStatus('⚠️ Não foi possível fundir (os extremos já possuem ligação direta).');
          }
        });
      }
      elFloatingDock.querySelector('#dock-node-delete').addEventListener('click', deleteSelected);
      return;
    }

    // 2. Dock para Portal selecionado
    if (state.selected.kind === 'portal') {
      const ptl = state.topology.portals.find((item) => item.id === state.selected.id);
      if (!ptl) { elFloatingDock.classList.add('hidden'); return; }

      elFloatingDock.classList.remove('hidden');
      elFloatingDock.innerHTML = `
        <div class="seg-group" role="group" aria-label="Direção do portal">
          <button type="button" class="seg-btn ${ptl.bidirectional ? 'active' : ''}" id="dock-ptl-bi">↔ Ida e Volta</button>
          <button type="button" class="seg-btn ${!ptl.bidirectional ? 'active' : ''}" id="dock-ptl-one">→ Mão Única</button>
        </div>
        ${!ptl.bidirectional
          ? '<button type="button" class="btn btn-xs btn-sky" id="dock-ptl-swap" title="Inverter origem e destino">⇄ Inverter</button>'
          : ''
        }
        <span class="dock-sep"></span>
        <button type="button" class="btn btn-xs ${ptl.requiresExplorationItem ? 'btn-amber' : 'btn-sky'}" id="dock-ptl-item">
          ${ptl.requiresExplorationItem ? '🎒 Exige Item Expl.' : '🆓 Acesso Livre'}
        </button>
        <span class="dock-sep"></span>
        <button type="button" class="btn btn-xs btn-danger" id="dock-ptl-del" title="Excluir portal (Delete)">🗑️</button>
      `;

      elFloatingDock.querySelector('#dock-ptl-bi').addEventListener('click', () => {
        commitTopology((topo) => {
          const target = topo.portals.find((item) => item.id === ptl.id);
          if (target) target.bidirectional = true;
        });
      });
      elFloatingDock.querySelector('#dock-ptl-one').addEventListener('click', () => {
        commitTopology((topo) => {
          const target = topo.portals.find((item) => item.id === ptl.id);
          if (target) target.bidirectional = false;
        });
      });
      const btnSwap = elFloatingDock.querySelector('#dock-ptl-swap');
      if (btnSwap) {
        btnSwap.addEventListener('click', () => {
          commitTopology((topo) => {
            const target = topo.portals.find((item) => item.id === ptl.id);
            if (!target) return;
            const tmp = target.fromNodeId;
            target.fromNodeId = target.toNodeId;
            target.toNodeId = tmp;
          });
        });
      }
      elFloatingDock.querySelector('#dock-ptl-item').addEventListener('click', () => {
        commitTopology((topo) => {
          const target = topo.portals.find((item) => item.id === ptl.id);
          if (target) target.requiresExplorationItem = !target.requiresExplorationItem;
        });
      });
      elFloatingDock.querySelector('#dock-ptl-del').addEventListener('click', deleteSelected);
      return;
    }

    // 3. Dock para Objeto selecionado
    if (state.selected.kind === 'object') {
      const obj = state.topology.objects.find((item) => item.id === state.selected.id);
      if (!obj) { elFloatingDock.classList.add('hidden'); return; }

      elFloatingDock.classList.remove('hidden');
      elFloatingDock.innerHTML = `
        <div class="seg-group" role="group" aria-label="Tipo do objeto">
          ${OBJECT_KINDS.map((k) => `
            <button type="button" class="seg-btn ${obj.kind === k.id ? 'active' : ''}" data-dock-obj-kind="${k.id}" title="${k.label}">${k.icon} ${k.label.split(' ')[0]}</button>
          `).join('')}
        </div>
        <span class="dock-sep"></span>
        <button type="button" class="btn btn-xs btn-danger" id="dock-obj-del" title="Excluir objeto (Delete)">🗑️</button>
      `;

      elFloatingDock.querySelectorAll('[data-dock-obj-kind]').forEach((b) => {
        b.addEventListener('click', () => {
          const nextKind = b.dataset.dockObjKind;
          const kInfo = getObjectKindInfo(nextKind);
          commitTopology((topo) => {
            const target = topo.objects.find((item) => item.id === obj.id);
            if (!target) return;
            target.kind = nextKind;
            target.icon = kInfo.icon;
          });
        });
      });
      elFloatingDock.querySelector('#dock-obj-del').addEventListener('click', deleteSelected);
      return;
    }

    // 4. Dock para Caminho selecionado
    const p =
      state.selected.kind === 'path'
        ? state.topology.paths.find((item) => item.id === state.selected.id)
        : null;

    if (!p) {
      elFloatingDock.classList.add('hidden');
      elFloatingDock.innerHTML = '';
      return;
    }

    const hlMeter = state.selected.highlightMeter && state.selected.highlightMeter <= p.intermediateSteps
      ? state.selected.highlightMeter
      : null;
    const suggestedSpawn = getNextAvailableSpawnNumber();

    elFloatingDock.classList.remove('hidden');
    elFloatingDock.innerHTML = `
      <div class="seg-group" role="group" aria-label="Tipo de caminho">
        <button type="button" class="seg-btn ${p.curveType === 'straight' ? 'active' : ''}" data-ctype="straight">📏 Reta</button>
        <button type="button" class="seg-btn ${p.curveType === 'quadratic' ? 'active' : ''}" data-ctype="quadratic">⤴️ Curva</button>
        <button type="button" class="seg-btn ${p.curveType === 'cubic' ? 'active' : ''}" data-ctype="cubic">〰️ Curva S</button>
      </div>
      ${p.curveType !== 'straight'
        ? '<button type="button" class="btn btn-xs btn-sky" id="dock-flip" title="Espelhar curva para o outro lado">⇅ Inverter</button>'
        : ''
      }
      <span class="dock-sep"></span>
      <div class="stepper" aria-label="Quantidade de casas no caminho">
        <span class="muted label-strong">Casas:</span>
        <button type="button" class="btn btn-icon btn-sky" id="dock-step-minus" title="Diminuir 1 casa (tecla [)">−</button>
        <span class="stepper-val" id="dock-step-label">${p.intermediateSteps} casa(s) <span class="muted">(${p.lengthMeters}m)</span></span>
        <button type="button" class="btn btn-icon btn-sky" id="dock-step-plus" title="Aumentar 1 casa (tecla ])">+</button>
        <input type="range" id="dock-step-range" class="range-dock" min="0" max="30" value="${Math.min(30, p.intermediateSteps)}" />
      </div>
      ${hlMeter
        ? `<span class="dock-sep"></span>
           <button type="button" class="btn btn-xs btn-cyan" id="dock-portal-dot" title="Criar Portal a partir da Casa #${hlMeter}">🌀 Portal</button>
           <button type="button" class="btn btn-xs btn-emerald" id="dock-obj-dot" title="Colocar Objeto na Casa #${hlMeter}">📦 Objeto</button>
           <button type="button" class="btn btn-xs btn-purple" id="dock-spawn-dot" title="Marcar Casa #${hlMeter} como Spawn #${suggestedSpawn}">🎯 Spawn #${suggestedSpawn}</button>
           <button type="button" class="btn btn-xs btn-amber" id="dock-promote-dot" title="Transformar Casa #${hlMeter} em P.C.">⭕ P.C.</button>`
        : ''
      }
      <span class="dock-sep"></span>
      <button type="button" class="btn btn-xs btn-danger" id="dock-delete" title="Excluir caminho (Delete)">🗑️</button>
    `;

    elFloatingDock.querySelectorAll('[data-ctype]').forEach((btn) => {
      btn.addEventListener('click', () => setPathCurveType(p.id, btn.dataset.ctype));
    });
    const btnFlip = elFloatingDock.querySelector('#dock-flip');
    if (btnFlip) btnFlip.addEventListener('click', () => flipPathCurve(p.id));

    elFloatingDock.querySelector('#dock-step-minus').addEventListener('click', () =>
      setPathIntermediateSteps(p.id, p.intermediateSteps - 1)
    );
    elFloatingDock.querySelector('#dock-step-plus').addEventListener('click', () =>
      setPathIntermediateSteps(p.id, p.intermediateSteps + 1)
    );

    const rng = elFloatingDock.querySelector('#dock-step-range');
    let sliderSnapshot = null;
    rng.addEventListener('pointerdown', () => { sliderSnapshot = cloneTopology(state.topology); });
    rng.addEventListener('input', (e) => {
      const val = Math.max(0, Number(e.target.value) || 0);
      setPathIntermediateSteps(p.id, val, { skipRenderAll: true });
      const lbl = document.getElementById('dock-step-label');
      if (lbl) lbl.innerHTML = `${val} casa(s) <span class="muted">(${val + 1}m)</span>`;
      const sbInp = document.getElementById('inp-path-steps');
      if (sbInp) sbInp.value = val;
      const sbDist = document.getElementById('sb-path-dist');
      if (sbDist) sbDist.innerHTML = `Distância: <strong>${val + 1}m</strong> (${val} casa(s) intermediária(s)).`;
    });
    rng.addEventListener('change', () => {
      if (sliderSnapshot) {
        pushUndoSnapshot(sliderSnapshot);
        sliderSnapshot = null;
      }
      renderFloatingPathDock();
      renderSidebar();
    });

    if (hlMeter) {
      elFloatingDock.querySelector('#dock-portal-dot').addEventListener('click', () => {
        state.tool = 'portal';
        promoteDotForPortal(p.id, hlMeter, { startPortal: true });
      });
      elFloatingDock.querySelector('#dock-obj-dot').addEventListener('click', () => addObjectOnDot(p.id, hlMeter));
      elFloatingDock.querySelector('#dock-spawn-dot').addEventListener('click', () => promoteDotAsSpawn(p.id, hlMeter, suggestedSpawn));
      elFloatingDock.querySelector('#dock-promote-dot').addEventListener('click', () => promoteDotToNode(p.id, hlMeter, { startConnecting: false, markAsPC: true }));
    }
    elFloatingDock.querySelector('#dock-delete').addEventListener('click', deleteSelected);
  }

  // ==========================================================================
  // RENDERIZAÇÃO DO SVG
  // ==========================================================================
  function renderSvg() {
    const { width, height } = state.topology.coordinateSpace;
    elSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    elSvg.setAttribute('width', width);
    elSvg.setAttribute('height', height);
    elSvg.classList.toggle('hidden', !state.showSvgLayer);
    elSvg.innerHTML = '';
    if (!state.showSvgLayer) return;

    const nodeMap = buildNodeMap(state.topology.connectionPoints);
    const testRes = getActiveTestResult();

    const vs = getUnitScale(state.topology) * state.svgScale;
    const invZoom = 1 / Math.max(state.camera.scale, 0.12);
    const handleScale = Math.max(vs, Math.min(invZoom * 0.9, vs * 3.2));

    // 0. PORTAIS (ligação entre duas casas)
    if (state.showPortals) {
      state.topology.portals.forEach((ptl) => {
        const a = nodeMap.get(ptl.fromNodeId);
        const b = nodeMap.get(ptl.toNodeId);
        if (!a || !b) return;

        const isSel = state.selected && state.selected.kind === 'portal' && state.selected.id === ptl.id;
        const pColor = ptl.requiresExplorationItem ? '#fbbf24' : '#c084fc';
        const pg = svgEl('g', { style: 'cursor:pointer;' });

        // Hitbox confortável
        const hitLine = svgEl('line', {
          x1: a.visualPos.x,
          y1: a.visualPos.y,
          x2: b.visualPos.x,
          y2: b.visualPos.y,
          stroke: 'transparent',
          'stroke-width': Math.max(24 * vs, 20 * invZoom).toFixed(1)
        });
        hitLine.addEventListener('pointerdown', (e) => {
          if (e.button !== 0 || spacePressed) return;
          e.stopPropagation();
          state.selected = { kind: 'portal', id: ptl.id };
          renderAll();
        });
        pg.appendChild(hitLine);

        // Contorno escuro + linha tracejada do portal
        pg.appendChild(
          svgEl('line', {
            x1: a.visualPos.x,
            y1: a.visualPos.y,
            x2: b.visualPos.x,
            y2: b.visualPos.y,
            stroke: '#090c12',
            'stroke-opacity': 0.88,
            'stroke-width': ((isSel ? 13 : 9.5) * vs).toFixed(1),
            'stroke-linecap': 'round',
            'pointer-events': 'none'
          })
        );
        pg.appendChild(
          svgEl('line', {
            x1: a.visualPos.x,
            y1: a.visualPos.y,
            x2: b.visualPos.x,
            y2: b.visualPos.y,
            stroke: isSel ? '#ffffff' : pColor,
            'stroke-width': ((isSel ? 6 : 4.5) * vs).toFixed(1),
            'stroke-dasharray': `${7 * vs} ${5 * vs}`,
            'stroke-linecap': 'round',
            'pointer-events': 'none'
          })
        );

        // Badge central do Portal (🌀)
        const mx = (a.visualPos.x + b.visualPos.x) / 2;
        const my = (a.visualPos.y + b.visualPos.y) / 2;
        const badgeR = 11 * handleScale;
        pg.appendChild(
          svgEl('circle', {
            cx: mx.toFixed(1),
            cy: my.toFixed(1),
            r: badgeR.toFixed(1),
            fill: '#0f172a',
            stroke: isSel ? '#ffffff' : pColor,
            'stroke-width': (2.2 * handleScale).toFixed(1),
            'pointer-events': 'none'
          })
        );
        const bTxt = svgEl('text', {
          x: mx.toFixed(1),
          y: (my + 4 * handleScale).toFixed(1),
          'text-anchor': 'middle',
          'font-size': (11 * handleScale).toFixed(1),
          'pointer-events': 'none'
        });
        bTxt.textContent = ptl.bidirectional ? '🌀' : '➡️';
        pg.appendChild(bTxt);

        if (state.showLabels && ptl.label) {
          const pLbl = svgEl('text', {
            x: mx.toFixed(1),
            y: (my - badgeR - 4 * handleScale).toFixed(1),
            'text-anchor': 'middle',
            fill: '#f3e8ff',
            stroke: '#090c12',
            'stroke-width': (2.6 * handleScale).toFixed(1),
            'paint-order': 'stroke',
            'font-size': (10 * handleScale).toFixed(1),
            'font-weight': 700,
            'pointer-events': 'none'
          });
          pLbl.textContent = ptl.label;
          pg.appendChild(pLbl);
        }

        elSvg.appendChild(pg);
      });
    }

    // Guias magnéticas
    if (state.snapGuides.x !== null) {
      elSvg.appendChild(
        svgEl('line', { x1: state.snapGuides.x, y1: 0, x2: state.snapGuides.x, y2: height, stroke: '#38bdf8', 'stroke-width': (1.6 * invZoom).toFixed(1), 'stroke-dasharray': `${8 * invZoom} ${6 * invZoom}`, opacity: 0.78, 'pointer-events': 'none' })
      );
    }
    if (state.snapGuides.y !== null) {
      elSvg.appendChild(
        svgEl('line', { x1: 0, y1: state.snapGuides.y, x2: width, y2: state.snapGuides.y, stroke: '#38bdf8', 'stroke-width': (1.6 * invZoom).toFixed(1), 'stroke-dasharray': `${8 * invZoom} ${6 * invZoom}`, opacity: 0.78, 'pointer-events': 'none' })
      );
    }

    const selectedNode =
      state.selected && state.selected.kind === 'node'
        ? state.topology.connectionPoints.find((n) => n.id === state.selected.id)
        : null;
    const incidentMap = new Map();
    if (selectedNode) {
      state.topology.paths
        .filter((p) => p.fromNodeId === selectedNode.id || p.toNodeId === selectedNode.id)
        .forEach((p, i) => incidentMap.set(p.id, PAIR_LETTERS[i % PAIR_LETTERS.length]));
    }

    // 1. CAMINHOS + CASAS INTERMEDIÁRIAS
    state.topology.paths.forEach((p) => {
      const d = buildPathSvgD(p, nodeMap);
      if (!d) return;
      const isSel = state.selected && state.selected.kind === 'path' && state.selected.id === p.id;
      const color = getRegionColor(p.regionId);
      const isAreaHit = testRes && testRes.mode === 'area' && testRes.areaPaths.has(p.id);
      const isAtkHit = testRes && testRes.mode === 'attack' && testRes.hitPathIds.has(p.id);

      const g = svgEl('g');

      const hitArea = svgEl('path', {
        d,
        fill: 'none',
        stroke: 'transparent',
        'stroke-width': Math.max(28 * vs, 24 * invZoom).toFixed(1),
        style: state.tool === 'edit' ? 'cursor:grab;' : 'cursor:pointer;'
      });

      hitArea.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || spacePressed) return;
        if (state.tool !== 'edit' && !e.shiftKey) return;
        e.stopPropagation();

        const clickMapPt = screenToMap(e.clientX, e.clientY);
        state.selected = { kind: 'path', id: p.id, highlightMeter: null };

        elViewport.setPointerCapture(e.pointerId);
        dragState = {
          pointerId: e.pointerId,
          kind: 'bend-path',
          pathId: p.id,
          grabT: findNearestTOnPath(p, nodeMap, clickMapPt),
          startClientX: e.clientX,
          startClientY: e.clientY,
          startMapPt: clickMapPt,
          origControlPoints: (p.controlPoints || []).map((c) => ({ ...c })),
          moved: false,
          snapshotBefore: cloneTopology(state.topology)
        };
        renderAll();
      });
      g.appendChild(hitArea);

      g.appendChild(
        svgEl('path', {
          d,
          fill: 'none',
          stroke: '#090c12',
          'stroke-opacity': 0.85,
          'stroke-width': ((isSel ? 19 : 14) * vs).toFixed(1),
          'stroke-linecap': 'round',
          'pointer-events': 'none'
        })
      );

      g.appendChild(
        svgEl('path', {
          d,
          fill: 'none',
          stroke: isSel ? '#ffffff' : isAreaHit ? '#fbbf24' : isAtkHit ? '#f87171' : color,
          'stroke-opacity': 0.94,
          'stroke-width': ((isSel ? 11 : 8.5) * vs).toFixed(1),
          'stroke-dasharray': p.blocksLineOfSight ? `${18 * vs} ${7 * vs}` : null,
          'stroke-linecap': 'round',
          'pointer-events': 'none'
        })
      );

      if (state.showMeterDots) {
        sampleUniformStepDots(p, nodeMap).forEach((dot) => {
          const key = `${p.id}:${dot.meter}`;
          const isHighlightedDot = isSel && state.selected.highlightMeter === dot.meter;
          const isTestDotOrigin =
            state.tool === 'test' &&
            state.testOrigin &&
            state.testOrigin.type === 'dot' &&
            state.testOrigin.pathId === p.id &&
            state.testOrigin.meter === dot.meter;
          const isMove = testRes && testRes.mode === 'move' && testRes.reachableDots.has(key);
          const isAtk = testRes && testRes.mode === 'attack' && testRes.hitDots.has(key);

          let fill = color;
          let stroke = '#090c12';
          let radius = 6.5 * vs;

          if (isTestDotOrigin) { fill = '#fbbf24'; stroke = '#ffffff'; radius = 10.5 * vs; }
          else if (isHighlightedDot) { fill = '#fbbf24'; stroke = '#ffffff'; radius = 9.5 * vs; }
          else if (isMove) { fill = '#38bdf8'; stroke = '#e0f2fe'; radius = 8.5 * vs; }
          else if (isAtk) { fill = '#ef4444'; stroke = '#fecaca'; radius = 8.5 * vs; }

          const dg = svgEl('g', { class: 'casa-dot-group' });
          const dotHitR = Math.max(radius + 5 * vs, 11 * invZoom);

          dg.appendChild(svgEl('circle', { cx: dot.x.toFixed(1), cy: dot.y.toFixed(1), r: dotHitR.toFixed(1), fill: 'transparent' }));
          dg.appendChild(
            svgEl('circle', {
              class: 'casa-dot-ring',
              cx: dot.x.toFixed(1),
              cy: dot.y.toFixed(1),
              r: (radius + 4 * vs).toFixed(1),
              fill: 'none',
              stroke: state.tool === 'portal' ? '#c084fc' : state.tool === 'object' ? '#34d399' : '#38bdf8',
              'stroke-width': (2.5 * vs).toFixed(1),
              'pointer-events': 'none'
            })
          );
          dg.appendChild(
            svgEl('circle', {
              cx: dot.x.toFixed(1),
              cy: dot.y.toFixed(1),
              r: radius.toFixed(1),
              fill,
              stroke,
              'stroke-width': (2.2 * vs).toFixed(1),
              'pointer-events': 'none'
            })
          );

          dg.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 || spacePressed) return;
            e.stopPropagation();

            // Ferramenta Portal [4]: promove casa do caminho e inicia/fecha portal
            if (state.tool === 'portal') {
              if (!state.portalFromNodeId) {
                promoteDotForPortal(p.id, dot.meter, { startPortal: true });
              } else {
                promoteDotForPortal(p.id, dot.meter, { portalFromId: state.portalFromNodeId });
              }
              return;
            }

            // Ferramenta Objeto [5]: promove casa do caminho e cria objeto nela
            if (state.tool === 'object') {
              addObjectOnDot(p.id, dot.meter);
              return;
            }

            // Ferramenta Caminho [3]
            if (state.tool === 'connect') {
              if (!state.connectFromNodeId) {
                promoteDotToNode(p.id, dot.meter, { startConnecting: true, markAsPC: true });
              } else {
                promoteDotToNode(p.id, dot.meter, { connectFromId: state.connectFromNodeId, markAsPC: true });
              }
              return;
            }

            // Ferramenta Testar [6]
            if (state.tool === 'test') {
              state.testOrigin = { type: 'dot', pathId: p.id, meter: dot.meter };
              renderAll();
              return;
            }

            // Ferramenta Casa [2]
            if (state.tool === 'node') {
              const markAsPC = state.activeRegionId === 'central_base' ? false : state.defaultNewNodeIsPC;
              promoteDotToNode(p.id, dot.meter, { startConnecting: false, markAsPC });
              return;
            }

            // Ferramenta Editar [1]
            if (state.tool === 'edit') {
              const now = Date.now();
              if (lastDotClick.key === key && now - lastDotClick.time < 340) {
                lastDotClick = { key: null, time: 0 };
                promoteDotToNode(p.id, dot.meter, { startConnecting: false, markAsPC: false });
                return;
              }
              lastDotClick = { key, time: now };

              const clickMapPt = screenToMap(e.clientX, e.clientY);
              state.selected = { kind: 'path', id: p.id, highlightMeter: dot.meter };
              elViewport.setPointerCapture(e.pointerId);
              dragState = {
                pointerId: e.pointerId,
                kind: 'bend-path',
                pathId: p.id,
                grabT: Math.max(0.22, Math.min(0.78, dot.t)),
                startClientX: e.clientX,
                startClientY: e.clientY,
                startMapPt: clickMapPt,
                origControlPoints: (p.controlPoints || []).map((c) => ({ ...c })),
                moved: false,
                snapshotBefore: cloneTopology(state.topology)
              };
              renderAll();
            }
          });

          g.appendChild(dg);
        });
      }

      if (incidentMap.has(p.id)) {
        const letter = incidentMap.get(p.id);
        const midPt = evalPathCurve(p, nodeMap, 0.5);
        g.appendChild(svgEl('circle', { cx: midPt.x, cy: midPt.y, r: (14 * handleScale).toFixed(1), fill: '#0284c7', stroke: '#fff', 'stroke-width': (2.5 * handleScale).toFixed(1), 'pointer-events': 'none' }));
        const txt = svgEl('text', { x: midPt.x, y: (midPt.y + 4.5 * handleScale).toFixed(1), 'text-anchor': 'middle', fill: '#fff', 'font-size': (13 * handleScale).toFixed(1), 'font-weight': 800, 'pointer-events': 'none' });
        txt.textContent = letter;
        g.appendChild(txt);
      }

      elSvg.appendChild(g);
    });

    // 2. Prévia de conexão (Caminho ou Portal)
    if (state.cursorMapPos) {
      let startPos = null;
      let lineColor = '#38bdf8';
      if (state.tool === 'connect' && state.connectFromNodeId) {
        const n = nodeMap.get(state.connectFromNodeId);
        if (n) startPos = n.visualPos;
      } else if (state.tool === 'portal' && state.portalFromNodeId) {
        const n = nodeMap.get(state.portalFromNodeId);
        if (n) { startPos = n.visualPos; lineColor = '#c084fc'; }
      }
      if (startPos) {
        elSvg.appendChild(
          svgEl('line', {
            x1: startPos.x,
            y1: startPos.y,
            x2: state.cursorMapPos.x,
            y2: state.cursorMapPos.y,
            stroke: lineColor,
            'stroke-width': (4.5 * vs).toFixed(1),
            'stroke-dasharray': `${10 * vs} ${8 * vs}`,
            opacity: 0.85,
            'pointer-events': 'none'
          })
        );
      }
    }

    // 3. OBJETOS (marcadores ligados às casas)
    state.topology.objects.forEach((obj) => {
      const isSel = state.selected && state.selected.kind === 'object' && state.selected.id === obj.id;
      const kInfo = getObjectKindInfo(obj.kind);
      const linkedNode = obj.nodeId ? nodeMap.get(obj.nodeId) : null;

      // Linha de vínculo caso o ícone do objeto tenha sido arrastado um pouco para o lado da casa
      if (linkedNode) {
        const dist = Math.hypot(linkedNode.visualPos.x - obj.visualPos.x, linkedNode.visualPos.y - obj.visualPos.y);
        if (dist > 6 * vs) {
          elSvg.appendChild(
            svgEl('line', {
              x1: obj.visualPos.x,
              y1: obj.visualPos.y,
              x2: linkedNode.visualPos.x,
              y2: linkedNode.visualPos.y,
              stroke: kInfo.color,
              'stroke-width': (2.5 * vs).toFixed(1),
              'stroke-dasharray': `${5 * vs} ${4 * vs}`,
              opacity: 0.85,
              'pointer-events': 'none'
            })
          );
        }
      }

      const boxHalf = 15 * handleScale;
      const g = svgEl('g', { style: 'cursor:pointer;' });
      g.appendChild(
        svgEl('rect', {
          x: obj.visualPos.x - boxHalf,
          y: obj.visualPos.y - boxHalf,
          width: boxHalf * 2,
          height: boxHalf * 2,
          rx: 7 * handleScale,
          fill: '#0f172a',
          stroke: isSel ? '#ffffff' : kInfo.color,
          'stroke-width': (isSel ? 3.5 : 2.3) * handleScale
        })
      );

      const ico = svgEl('text', {
        x: obj.visualPos.x,
        y: obj.visualPos.y + 5.5 * handleScale,
        'text-anchor': 'middle',
        'font-size': 15 * handleScale,
        'pointer-events': 'none'
      });
      ico.textContent = obj.icon || kInfo.icon;
      g.appendChild(ico);

      if (state.showLabels) {
        const lbl = svgEl('text', {
          x: obj.visualPos.x,
          y: obj.visualPos.y + 28 * handleScale,
          'text-anchor': 'middle',
          fill: '#ffffff',
          stroke: '#090c12',
          'stroke-width': 2.8 * handleScale,
          'paint-order': 'stroke',
          'font-size': 11 * handleScale,
          'font-weight': 700,
          'pointer-events': 'none'
        });
        lbl.textContent = obj.name;
        g.appendChild(lbl);
      }

      g.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || spacePressed) return;
        e.stopPropagation();

        // Se clicar em um Objeto no modo Testar/Caminho/Portal e ele estiver vinculado a uma casa, repassa a ação para a casa!
        if ((state.tool === 'test' || state.tool === 'connect' || state.tool === 'portal') && obj.nodeId) {
          handleNodeClickForActiveTool(obj.nodeId);
          return;
        }

        state.selected = { kind: 'object', id: obj.id };
        if (state.tool === 'edit') {
          elViewport.setPointerCapture(e.pointerId);
          dragState = {
            pointerId: e.pointerId,
            kind: 'object',
            id: obj.id,
            moved: false,
            snapshotBefore: cloneTopology(state.topology)
          };
        }
        renderAll();
      });

      elSvg.appendChild(g);
    });

    // 4. CASAS (Pontos de Conexão, Casas Normais e Spawns)
    const portalNodeIds = new Set();
    state.topology.portals.forEach((ptl) => {
      portalNodeIds.add(ptl.fromNodeId);
      portalNodeIds.add(ptl.toNodeId);
    });

    state.topology.connectionPoints.forEach((cp) => {
      const isSel = state.selected && state.selected.kind === 'node' && state.selected.id === cp.id;
      const isConnectStart = state.tool === 'connect' && state.connectFromNodeId === cp.id;
      const isPortalStart = state.tool === 'portal' && state.portalFromNodeId === cp.id;
      const isOrigin =
        state.tool === 'test' && state.testOrigin && state.testOrigin.type === 'node' && state.testOrigin.id === cp.id;
      const isMove = testRes && testRes.mode === 'move' && testRes.reachableNodes.has(cp.id);
      const isAtk = testRes && testRes.mode === 'attack' && testRes.hitNodes.has(cp.id);
      const isArea = testRes && testRes.mode === 'area' && testRes.areaNodes.has(cp.id);
      const color = getRegionColor(cp.regionId);
      const isPC = cp.isConnectionPoint !== false;
      const hasSpawn = cp.spawnNumber !== null && cp.spawnNumber !== undefined;

      let fill = isPC || hasSpawn ? '#0f172a' : color;
      let stroke = isPC || hasSpawn ? color : '#090c12';
      let r = (isPC ? 12 : hasSpawn ? 10 : 6.5) * vs;

      if (isOrigin) { fill = '#fbbf24'; stroke = '#ffffff'; r = 16 * vs; }
      else if (isMove) { fill = '#0284c7'; stroke = '#e0f2fe'; r = (isPC ? 14 : 9.5) * vs; }
      else if (isAtk) { fill = '#dc2626'; stroke = '#fecaca'; r = (isPC ? 14 : 9.5) * vs; }
      else if (isArea) { fill = '#d97706'; stroke = '#fef3c7'; r = (isPC ? 14 : 9.5) * vs; }
      else if (isSel || isConnectStart || isPortalStart) { stroke = '#ffffff'; r = (isPC ? 15 : 11.5) * vs; }

      const g = svgEl('g', { class: !isPC ? 'casa-dot-group' : null, style: 'cursor:pointer;' });
      const nodeHitR = Math.max(r + 8 * vs, 18 * invZoom);
      g.appendChild(svgEl('circle', { cx: cp.visualPos.x, cy: cp.visualPos.y, r: nodeHitR.toFixed(1), fill: 'transparent' }));

      if (!isPC && !isSel) {
        g.appendChild(
          svgEl('circle', {
            class: 'casa-dot-ring',
            cx: cp.visualPos.x,
            cy: cp.visualPos.y,
            r: (r + 4.5 * vs).toFixed(1),
            fill: 'none',
            stroke: '#38bdf8',
            'stroke-width': (2.2 * vs).toFixed(1),
            'pointer-events': 'none'
          })
        );
      }

      if (isPC && cp.straightThroughPairs.length > 0) {
        g.appendChild(
          svgEl('circle', { cx: cp.visualPos.x, cy: cp.visualPos.y, r: (r + 5 * vs).toFixed(1), fill: 'none', stroke: '#34d399', 'stroke-width': (2.2 * vs).toFixed(1), 'stroke-dasharray': `${4 * vs} ${3 * vs}`, 'pointer-events': 'none' })
        );
      }

      if (portalNodeIds.has(cp.id)) {
        g.appendChild(
          svgEl('circle', { cx: cp.visualPos.x, cy: cp.visualPos.y, r: (r + 3.5 * vs).toFixed(1), fill: 'none', stroke: '#c084fc', 'stroke-width': (1.8 * vs).toFixed(1), opacity: 0.85, 'pointer-events': 'none' })
        );
      }

      g.appendChild(
        svgEl('circle', {
          cx: cp.visualPos.x,
          cy: cp.visualPos.y,
          r: r.toFixed(1),
          fill,
          stroke,
          'stroke-width': ((isPC ? 3.5 : hasSpawn ? 2.8 : 2.5) * vs).toFixed(1),
          'stroke-dasharray': !isPC && hasSpawn ? `${3.5 * vs} ${2 * vs}` : null,
          'pointer-events': 'none'
        })
      );

      if (hasSpawn) {
        const numTxt = svgEl('text', {
          x: cp.visualPos.x,
          y: (cp.visualPos.y + 4 * vs).toFixed(1),
          'text-anchor': 'middle',
          fill: '#ffffff',
          stroke: '#090c12',
          'stroke-width': (2 * vs).toFixed(1),
          'paint-order': 'stroke',
          'font-size': ((isPC ? 12 : 11) * vs).toFixed(1),
          'font-weight': 800,
          'pointer-events': 'none'
        });
        numTxt.textContent = cp.spawnNumber;
        g.appendChild(numTxt);
      } else if (state.showLabels && isPC) {
        const lbl = svgEl('text', { x: cp.visualPos.x, y: (cp.visualPos.y - r - 6 * handleScale).toFixed(1), 'text-anchor': 'middle', fill: '#e2e8f0', stroke: '#090c12', 'stroke-width': (3 * handleScale).toFixed(1), 'paint-order': 'stroke', 'font-size': (10.5 * handleScale).toFixed(1), 'font-weight': 700, 'pointer-events': 'none' });
        lbl.textContent = cp.label || cp.id;
        g.appendChild(lbl);
      }

      g.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || spacePressed) return;
        e.stopPropagation();

        if (state.tool === 'test' || state.tool === 'connect' || state.tool === 'portal' || state.tool === 'object') {
          handleNodeClickForActiveTool(cp.id);
          return;
        }

        state.selected = { kind: 'node', id: cp.id };
        if (state.tool === 'edit') {
          elViewport.setPointerCapture(e.pointerId);
          dragState = {
            pointerId: e.pointerId,
            kind: 'node',
            id: cp.id,
            startNodePos: { ...cp.visualPos },
            connectedOrigCps: state.topology.paths
              .filter((path) => path.fromNodeId === cp.id || path.toNodeId === cp.id)
              .map((path) => ({
                pathId: path.id,
                isFrom: path.fromNodeId === cp.id,
                cps: (path.controlPoints || []).map((c) => ({ ...c }))
              })),
            linkedObjectsOrig: state.topology.objects
              .filter((o) => o.nodeId === cp.id)
              .map((o) => ({ id: o.id, pos: { ...o.visualPos } })),
            moved: false,
            snapshotBefore: cloneTopology(state.topology)
          };
        }
        renderAll();
      });

      elSvg.appendChild(g);
    });

    // 5. ALÇA DE ROTAÇÃO DA BASE CENTRAL (↻) quando um nó do anel está selecionado no modo Editar
    if (
      state.tool === 'edit' &&
      state.selected &&
      state.selected.kind === 'node' &&
      RING_NODE_IDS.includes(state.selected.id) &&
      state.topology.centralRing
    ) {
      const cr = state.topology.centralRing;
      const rotDeg = normalizeAngleDeg(cr.rotationDeg || 0);
      const rad = ((rotDeg - 90) * Math.PI) / 180;
      const handleDist = cr.radius + 30 * handleScale;
      const hx = cr.cx + handleDist * Math.cos(rad);
      const hy = cr.cy + handleDist * Math.sin(rad);
      const startX = cr.cx + cr.radius * Math.cos(rad);
      const startY = cr.cy + cr.radius * Math.sin(rad);

      elSvg.appendChild(
        svgEl('line', {
          x1: startX.toFixed(1),
          y1: startY.toFixed(1),
          x2: hx.toFixed(1),
          y2: hy.toFixed(1),
          stroke: '#22d3ee',
          'stroke-width': (2.2 * handleScale).toFixed(1),
          'stroke-dasharray': `${4 * handleScale} ${3 * handleScale}`,
          'pointer-events': 'none'
        })
      );

      const rotG = svgEl('g', { style: 'cursor:grab;' });
      rotG.appendChild(svgEl('circle', { cx: hx.toFixed(1), cy: hy.toFixed(1), r: Math.max(20 * handleScale, 20 * invZoom), fill: 'transparent' }));
      rotG.appendChild(svgEl('circle', { cx: hx.toFixed(1), cy: hy.toFixed(1), r: (11 * handleScale).toFixed(1), fill: '#06b6d4', stroke: '#ffffff', 'stroke-width': (2.5 * handleScale).toFixed(1) }));
      const rotTxt = svgEl('text', { x: hx.toFixed(1), y: (hy + 4 * handleScale).toFixed(1), 'text-anchor': 'middle', fill: '#041c2c', 'font-size': (12 * handleScale).toFixed(1), 'font-weight': 900, 'pointer-events': 'none' });
      rotTxt.textContent = '↻';
      rotG.appendChild(rotTxt);

      rotG.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || spacePressed) return;
        e.stopPropagation();
        elViewport.setPointerCapture(e.pointerId);
        dragState = {
          pointerId: e.pointerId,
          kind: 'rotate-central-ring',
          cx: cr.cx,
          cy: cr.cy,
          moved: false,
          snapshotBefore: cloneTopology(state.topology)
        };
      });
      elSvg.appendChild(rotG);
    }

    // 6. ALÇAS DE CURVA BÉZIER
    if (state.selected && state.selected.kind === 'path' && state.tool !== 'test') {
      const selPath = state.topology.paths.find((item) => item.id === state.selected.id);
      if (selPath && selPath.curveType !== 'straight' && selPath.controlPoints.length > 0) {
        const a = nodeMap.get(selPath.fromNodeId);
        const b = nodeMap.get(selPath.toNodeId);
        if (a && b) {
          const cps = selPath.controlPoints;
          const lineW = (2 * handleScale).toFixed(1);
          const dash = `${5 * handleScale} ${4 * handleScale}`;

          if (selPath.curveType === 'quadratic') {
            elSvg.appendChild(svgEl('line', { x1: a.visualPos.x, y1: a.visualPos.y, x2: cps[0].x, y2: cps[0].y, stroke: '#fbbf24', 'stroke-width': lineW, 'stroke-dasharray': dash, opacity: 0.85, 'pointer-events': 'none' }));
            elSvg.appendChild(svgEl('line', { x1: b.visualPos.x, y1: b.visualPos.y, x2: cps[0].x, y2: cps[0].y, stroke: '#fbbf24', 'stroke-width': lineW, 'stroke-dasharray': dash, opacity: 0.85, 'pointer-events': 'none' }));
          } else if (selPath.curveType === 'cubic' && cps.length >= 2) {
            elSvg.appendChild(svgEl('line', { x1: a.visualPos.x, y1: a.visualPos.y, x2: cps[0].x, y2: cps[0].y, stroke: '#fbbf24', 'stroke-width': lineW, 'stroke-dasharray': dash, opacity: 0.88, 'pointer-events': 'none' }));
            elSvg.appendChild(svgEl('line', { x1: b.visualPos.x, y1: b.visualPos.y, x2: cps[1].x, y2: cps[1].y, stroke: '#fbbf24', 'stroke-width': lineW, 'stroke-dasharray': dash, opacity: 0.88, 'pointer-events': 'none' }));
          }

          const hr = 11 * handleScale;
          const hHitR = Math.max(hr + 10 * handleScale, 20 * invZoom);

          cps.forEach((pt, idx) => {
            const hg = svgEl('g', { style: 'cursor:grab;' });
            hg.appendChild(svgEl('circle', { cx: pt.x, cy: pt.y, r: hHitR.toFixed(1), fill: 'transparent' }));
            hg.appendChild(svgEl('circle', { cx: pt.x, cy: pt.y, r: hr.toFixed(1), fill: '#fbbf24', stroke: '#090c12', 'stroke-width': (3 * handleScale).toFixed(1) }));
            const hLbl = svgEl('text', { x: pt.x, y: (pt.y + 4 * handleScale).toFixed(1), 'text-anchor': 'middle', fill: '#090c12', 'font-size': (11 * handleScale).toFixed(1), 'font-weight': 900, 'pointer-events': 'none' });
            hLbl.textContent = selPath.curveType === 'cubic' ? String(idx + 1) : '✥';
            hg.appendChild(hLbl);

            hg.addEventListener('pointerdown', (e) => {
              if (e.button !== 0 || spacePressed) return;
              e.stopPropagation();
              elViewport.setPointerCapture(e.pointerId);
              dragState = {
                pointerId: e.pointerId,
                kind: 'control-point',
                pathId: selPath.id,
                cpIndex: idx,
                moved: false,
                snapshotBefore: cloneTopology(state.topology)
              };
            });

            elSvg.appendChild(hg);
          });
        }
      }
    }
  }

  function handleNodeClickForActiveTool(nodeId) {
    const nm = buildNodeMap(state.topology.connectionPoints);
    const cp = nm.get(nodeId);
    if (!cp) return;

    if (state.tool === 'test') {
      state.testOrigin = { type: 'node', id: nodeId };
      renderAll();
      return;
    }

    if (state.tool === 'connect') {
      if (!state.connectFromNodeId) {
        state.connectFromNodeId = nodeId;
        state.cursorMapPos = { ...cp.visualPos };
        renderAll();
      } else {
        const fromId = state.connectFromNodeId;
        state.connectFromNodeId = null;
        createPathBetween(fromId, nodeId);
      }
      return;
    }

    if (state.tool === 'portal') {
      if (!state.portalFromNodeId) {
        state.portalFromNodeId = nodeId;
        state.cursorMapPos = { ...cp.visualPos };
        renderAll();
      } else {
        const fromId = state.portalFromNodeId;
        state.portalFromNodeId = null;
        createPortalBetween(fromId, nodeId);
      }
      return;
    }

    if (state.tool === 'object') {
      addObjectAt(cp.visualPos, nodeId);
    }
  }

  // ==========================================================================
  // PAINEL LATERAL (SIDEBAR ENXUTA E DIRETA)
  // ==========================================================================
  function renderSidebar() {
    elSidebar.innerHTML = '';

    // 0. Opções da ferramenta ativa
    if (state.tool === 'node') {
      const isCentral = state.activeRegionId === 'central_base';
      const effectivePC = !isCentral && state.defaultNewNodeIsPC;
      const card = document.createElement('section');
      card.className = 'card card-sky';
      card.innerHTML = `
        <h2 class="card-title title-sky">⭕ Nova Casa</h2>
        <div class="seg-group seg-group-2">
          <button type="button" class="seg-btn ${effectivePC ? 'active' : ''}" data-newnode-pc="true" ${isCentral ? 'disabled' : ''}>⭕ P.C.</button>
          <button type="button" class="seg-btn ${!effectivePC ? 'active' : ''}" data-newnode-pc="false">🔵 Casa Normal</button>
        </div>
        <div class="info-box">
          ${effectivePC
            ? '⭕ <strong>P.C.:</strong> cruzamento oficial (delimita Área 1/2 e trava ataques em curvas).'
            : '🔵 <strong>Casa Normal:</strong> casa comum (ideal para curvas, Spawns ou áreas internas acessadas por Portal).'
          }
        </div>
      `;
      elSidebar.appendChild(card);

      card.querySelectorAll('[data-newnode-pc]').forEach((b) => {
        b.addEventListener('click', () => {
          state.defaultNewNodeIsPC = b.dataset.newnodePc === 'true';
          updateHint();
          renderSidebar();
        });
      });
    }

    if (state.tool === 'connect') {
      const card = document.createElement('section');
      card.className = 'card card-sky';
      card.innerHTML = `
        <h2 class="card-title title-sky">〰️ Novo Caminho</h2>
        <div>
          <label class="field-label">Formato inicial</label>
          <div class="seg-group seg-group-3">
            <button type="button" class="seg-btn ${state.defaultCurveType === 'straight' ? 'active' : ''}" data-dctype="straight">📏 Reta</button>
            <button type="button" class="seg-btn ${state.defaultCurveType === 'quadratic' ? 'active' : ''}" data-dctype="quadratic">⤴️ Curva</button>
            <button type="button" class="seg-btn ${state.defaultCurveType === 'cubic' ? 'active' : ''}" data-dctype="cubic">〰️ Curva S</button>
          </div>
        </div>
        <div>
          <label class="field-label" id="lbl-dstep-summary">Casas no meio: <strong>${state.defaultSteps}</strong> (distância: <strong>${state.defaultSteps + 1}m</strong>)</label>
          <div class="row">
            <button type="button" id="btn-dstep-m" class="btn btn-icon btn-sky">−</button>
            <input type="range" id="rng-dstep" class="range-flex" min="0" max="25" value="${Math.min(25, state.defaultSteps)}" />
            <button type="button" id="btn-dstep-p" class="btn btn-icon btn-sky">+</button>
          </div>
        </div>
        ${state.connectFromNodeId ? '<button type="button" id="btn-cancel-conn" class="btn btn-xs btn-danger w-full">✕ Cancelar origem</button>' : ''}
      `;
      elSidebar.appendChild(card);

      card.querySelectorAll('[data-dctype]').forEach((b) =>
        b.addEventListener('click', () => { state.defaultCurveType = b.dataset.dctype; renderSidebar(); })
      );
      card.querySelector('#btn-dstep-m').addEventListener('click', () => { state.defaultSteps = Math.max(0, state.defaultSteps - 1); renderSidebar(); });
      card.querySelector('#btn-dstep-p').addEventListener('click', () => { state.defaultSteps = Math.min(60, state.defaultSteps + 1); renderSidebar(); });
      card.querySelector('#rng-dstep').addEventListener('input', (e) => {
        state.defaultSteps = Math.max(0, Number(e.target.value) || 0);
        const lbl = card.querySelector('#lbl-dstep-summary');
        if (lbl) lbl.innerHTML = `Casas no meio: <strong>${state.defaultSteps}</strong> (distância: <strong>${state.defaultSteps + 1}m</strong>)`;
      });
      const btnCancel = card.querySelector('#btn-cancel-conn');
      if (btnCancel) btnCancel.addEventListener('click', () => { state.connectFromNodeId = null; renderAll(); });
    }

    if (state.tool === 'portal') {
      const interiorStyles = getInteriorStyles();
      const card = document.createElement('section');
      card.className = 'card card-purple';
      card.innerHTML = `
        <h2 class="card-title title-purple">🌀 Novo Portal</h2>
        <div class="info-box">
          Ligue <strong>qualquer casa</strong> a outra casa (entrada de prédio, interior separado, Base Central ou teletransporte).
        </div>
        <div class="seg-group seg-group-2">
          <button type="button" class="seg-btn ${state.defaultPortalBidirectional ? 'active' : ''}" data-dptl-bi="true">↔ Ida e Volta</button>
          <button type="button" class="seg-btn ${!state.defaultPortalBidirectional ? 'active' : ''}" data-dptl-bi="false">→ Mão Única</button>
        </div>
        <div class="grid-2">
          <div>
            <label class="field-label">Custo (metros)</label>
            <input type="number" id="inp-dptl-cost" class="input" min="0" max="10" value="${state.defaultPortalCost}" />
          </div>
          <label class="check-row check-row-sm" style="align-self:end; padding-bottom:6px;">
            <input type="checkbox" id="chk-dptl-item" ${state.defaultPortalRequiresItem ? 'checked' : ''} />
            <span>Exige Item Expl.</span>
          </label>
        </div>
        <div>
          <label class="field-label">Moldura do Interior no SVG</label>
          <select id="sel-dptl-istyle" class="select">
            ${interiorStyles.map((st) => `<option value="${st.id}" ${(state.defaultPortalInteriorStyle || 'auto') === st.id ? 'selected' : ''}>${escapeXml(st.label)}</option>`).join('')}
          </select>
        </div>
        ${state.portalFromNodeId ? '<button type="button" id="btn-cancel-ptl" class="btn btn-xs btn-danger w-full">✕ Cancelar origem</button>' : ''}
      `;
      elSidebar.appendChild(card);

      card.querySelectorAll('[data-dptl-bi]').forEach((b) =>
        b.addEventListener('click', () => { state.defaultPortalBidirectional = b.dataset.dptlBi === 'true'; renderSidebar(); })
      );
      card.querySelector('#inp-dptl-cost').addEventListener('change', (e) => {
        state.defaultPortalCost = Math.max(0, Math.min(10, Number(e.target.value) || 0));
      });
      card.querySelector('#chk-dptl-item').addEventListener('change', (e) => {
        state.defaultPortalRequiresItem = e.target.checked;
      });
      card.querySelector('#sel-dptl-istyle').addEventListener('change', (e) => {
        state.defaultPortalInteriorStyle = e.target.value || 'auto';
      });
      const btnCancelPtl = card.querySelector('#btn-cancel-ptl');
      if (btnCancelPtl) btnCancelPtl.addEventListener('click', () => { state.portalFromNodeId = null; renderAll(); });
    }

    if (state.tool === 'object') {
      const card = document.createElement('section');
      card.className = 'card card-sky';
      card.innerHTML = `
        <h2 class="card-title title-sky">📦 Novo Objeto</h2>
        <div>
          <label class="field-label">Tipo do Objeto</label>
          <select id="sel-dobj-kind" class="select">
            ${OBJECT_KINDS.map((k) => `<option value="${k.id}" ${state.defaultObjectKind === k.id ? 'selected' : ''}>${k.icon} ${k.label}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="field-label">Arte Vetorial no SVG</label>
          <div class="art-picker-row">
            <div class="art-thumb-box" id="dobj-art-thumb">${renderArtThumbHtml(state.defaultObjectArt || 'auto', state.defaultObjectKind)}</div>
            <select id="sel-dobj-art" class="select">
              ${buildArtSelectOptionsHtml(state.defaultObjectArt || 'auto')}
            </select>
          </div>
        </div>
        <div class="info-box">
          Clique em qualquer casa (ou bolinha do caminho) para colocar o objeto lá — você pode arrastá-lo depois para o lado da casa.
        </div>
      `;
      elSidebar.appendChild(card);

      const updateThumb = () => {
        const box = card.querySelector('#dobj-art-thumb');
        if (box) box.innerHTML = renderArtThumbHtml(state.defaultObjectArt || 'auto', state.defaultObjectKind);
      };
      card.querySelector('#sel-dobj-kind').addEventListener('change', (e) => {
        state.defaultObjectKind = e.target.value;
        updateThumb();
      });
      card.querySelector('#sel-dobj-art').addEventListener('change', (e) => {
        state.defaultObjectArt = e.target.value || 'auto';
        updateThumb();
      });
    }

    if (state.tool === 'test') {
      const testRes = getActiveTestResult();
      const originLabel = !state.testOrigin
        ? null
        : state.testOrigin.type === 'node'
          ? state.testOrigin.id
          : `${state.testOrigin.pathId} (Casa #${state.testOrigin.meter})`;

      const card = document.createElement('section');
      card.className = 'card card-sky';
      card.innerHTML = `
        <h2 class="card-title title-sky">🎯 Simulador ao Vivo</h2>
        <div class="muted">Clique em qualquer casa do mapa (atravessa Portais no modo Mov.).</div>
        <div class="grid-3">
          <button type="button" class="btn btn-xs ${state.testMode === 'move' ? 'btn-primary' : ''}" data-tmode="move">🏃 Mov.</button>
          <button type="button" class="btn btn-xs ${state.testMode === 'attack' ? 'btn-primary' : ''}" data-tmode="attack">⚔️ Ataque</button>
          <button type="button" class="btn btn-xs ${state.testMode === 'area' ? 'btn-primary' : ''}" data-tmode="area">🌐 Área</button>
        </div>
        ${state.testMode === 'move'
          ? `<div>
                <label class="field-label">Dado de movimentação: <strong id="lbl-test-move">${state.testMoveMeters}m</strong></label>
                <input type="range" id="rng-test-move" class="range-full" min="1" max="25" value="${state.testMoveMeters}" />
              </div>`
          : state.testMode === 'attack'
            ? `<div class="grid-2">
                <div>
                  <label class="field-label">Alcance Mín (m)</label>
                  <input type="number" id="inp-test-min" class="input" min="0" max="100" value="${state.testAttackMin}" />
                </div>
                <div>
                  <label class="field-label">Alcance Máx (m)</label>
                  <input type="number" id="inp-test-max" class="input" min="0" max="200" value="${state.testAttackMax}" />
                </div>
              </div>
              <label class="check-row">
                <input type="checkbox" id="chk-test-ignorepc" ${state.testIgnorePC ? 'checked' : ''} />
                <span>Ignorar Pontos de Conexão</span>
              </label>`
            : `<div class="grid-2">
                <button type="button" class="btn btn-xs ${state.testAreaDepth === 1 ? 'btn-primary' : ''}" data-adepth="1">Área 1</button>
                <button type="button" class="btn btn-xs ${state.testAreaDepth === 2 ? 'btn-primary' : ''}" data-adepth="2">Área 2</button>
              </div>`
        }
        ${testRes
          ? `<div class="info-box">
                <div>Origem: <strong class="text-amber">${escapeXml(originLabel)}</strong></div>
                ${testRes.mode === 'move'
            ? `<div>Alcança <strong>${testRes.reachableNodes.size}</strong> casas principais e <strong>${testRes.reachableDots.size}</strong> casas de caminho.</div>`
            : testRes.mode === 'attack'
              ? `<div>Atinge <strong>${testRes.hitNodes.size}</strong> casas principais e <strong>${testRes.hitDots.size}</strong> casas de caminho.</div>`
              : `<div>Cobre <strong>${testRes.areaPaths.size}</strong> caminhos.</div>`
          }
              </div>`
          : ''
        }
      `;
      elSidebar.appendChild(card);

      card.querySelectorAll('[data-tmode]').forEach((b) =>
        b.addEventListener('click', () => { state.testMode = b.dataset.tmode; renderAll(); })
      );
      card.querySelectorAll('[data-adepth]').forEach((b) =>
        b.addEventListener('click', () => { state.testAreaDepth = Number(b.dataset.adepth); renderAll(); })
      );
      const rngMove = card.querySelector('#rng-test-move');
      if (rngMove) {
        rngMove.addEventListener('input', (e) => {
          state.testMoveMeters = Number(e.target.value);
          const lbl = card.querySelector('#lbl-test-move');
          if (lbl) lbl.textContent = `${state.testMoveMeters}m`;
          scheduleSvgRender();
        });
        rngMove.addEventListener('change', () => renderAll());
      }
      const inpMin = card.querySelector('#inp-test-min');
      if (inpMin) inpMin.addEventListener('change', (e) => { state.testAttackMin = Math.max(0, Number(e.target.value) || 0); renderAll(); });
      const inpMax = card.querySelector('#inp-test-max');
      if (inpMax) inpMax.addEventListener('change', (e) => { state.testAttackMax = Math.max(0, Number(e.target.value) || 0); renderAll(); });
      const chkIgn = card.querySelector('#chk-test-ignorepc');
      if (chkIgn) chkIgn.addEventListener('change', (e) => { state.testIgnorePC = e.target.checked; renderAll(); });
    }

    // 1. INSPETOR: CASA (P.C. ou Casa Normal)
    if (state.selected && state.selected.kind === 'node') {
      const cp = state.topology.connectionPoints.find((n) => n.id === state.selected.id);
      if (cp) {
        const incident = state.topology.paths
          .filter((p) => p.fromNodeId === cp.id || p.toNodeId === cp.id)
          .map((p, idx) => ({ path: p, letter: PAIR_LETTERS[idx % PAIR_LETTERS.length] }));
        const nodePortals = state.topology.portals.filter((ptl) => ptl.fromNodeId === cp.id || ptl.toNodeId === cp.id);
        const nodeObjects = state.topology.objects.filter((o) => o.nodeId === cp.id);
        const isPC = cp.isConnectionPoint !== false;
        const showStraightPairsSection = isPC || incident.length > 2;

        const card = document.createElement('section');
        card.className = `card ${isPC ? 'card-sky' : ''}`;
        card.innerHTML = `
          <div class="card-header">
            <h2 class="card-title">${isPC ? '⭕ Ponto de Conexão (P.C.)' : cp.spawnNumber ? `🎯 Casa Normal (Spawn #${cp.spawnNumber})` : '🔵 Casa Normal'}</h2>
            <button type="button" id="btn-del-sel" class="btn btn-xs btn-danger">🗑️ Excluir</button>
          </div>
          <div>
            <label class="field-label">Tipo da casa <span class="muted">(tecla P)</span></label>
            <div class="seg-group seg-group-2">
              <button type="button" class="seg-btn ${isPC ? 'active' : ''}" data-node-role="pc">⭕ P.C.</button>
              <button type="button" class="seg-btn ${!isPC ? 'active' : ''}" data-node-role="normal">🔵 Casa Normal</button>
            </div>
          </div>
          <div>
            <label class="field-label">ID da Casa</label>
            <input type="text" id="inp-node-id" class="input mono" value="${escapeXml(cp.id)}" />
          </div>
          <div class="grid-2">
            <div>
              <label class="field-label">Região</label>
              <select id="sel-node-reg" class="select">
                ${REGIONS_CATALOG.map((r) => `<option value="${r.id}" ${cp.regionId === r.id ? 'selected' : ''}>${r.label}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="field-label">Spawn (1–20)</label>
              <input type="number" id="inp-node-spawn" class="input" min="1" max="20" placeholder="Nenhum" value="${cp.spawnNumber ?? ''}" />
            </div>
          </div>

          <div class="grid-2">
            <button type="button" id="sb-node-portal" class="btn btn-xs btn-purple">🌀 Portal daqui</button>
            <button type="button" id="sb-node-obj" class="btn btn-xs btn-emerald">📦 + Objeto aqui</button>
          </div>

          ${nodePortals.length > 0
            ? `<div class="stack-xs">
                 <strong class="title-purple-sm">🌀 Portais nesta casa (${nodePortals.length})</strong>
                 <div id="node-portals-list" class="stack-xs"></div>
               </div>`
            : ''
          }

          ${nodeObjects.length > 0
            ? `<div class="stack-xs">
                 <strong class="title-emerald-sm">📦 Objetos nesta casa (${nodeObjects.length})</strong>
                 <div id="node-objects-list" class="stack-xs"></div>
               </div>`
            : ''
          }

          ${incident.length === 2
            ? '<button type="button" id="btn-merge-node" class="btn btn-xs btn-amber w-full">🔗 Fundir os 2 caminhos de volta em 1</button>'
            : ''
          }

          ${showStraightPairsSection
            ? `<hr class="divider" />
               <div class="card-header">
                 <strong class="title-emerald-sm">📏 Passagem em Linha Reta</strong>
                 <span class="muted">${cp.straightThroughPairs.length} par(es)</span>
               </div>
               <div id="pairs-container" class="stack-xs"></div>`
            : ''
          }
        `;
        elSidebar.appendChild(card);

        card.querySelector('#btn-del-sel').addEventListener('click', deleteSelected);
        card.querySelectorAll('[data-node-role]').forEach((b) => {
          b.addEventListener('click', () => setNodeIsConnectionPoint(cp.id, b.dataset.nodeRole === 'pc'));
        });
        card.querySelector('#sb-node-portal').addEventListener('click', () => {
          state.tool = 'portal';
          state.portalFromNodeId = cp.id;
          state.cursorMapPos = { ...cp.visualPos };
          renderAll();
        });
        card.querySelector('#sb-node-obj').addEventListener('click', () => addObjectAt(cp.visualPos, cp.id));

        const ptlListEl = card.querySelector('#node-portals-list');
        if (ptlListEl) {
          nodePortals.forEach((ptl) => {
            const otherId = ptl.fromNodeId === cp.id ? ptl.toNodeId : ptl.fromNodeId;
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'list-item-btn';
            row.innerHTML = `<span class="mono truncate">🌀 ${ptl.bidirectional ? '↔' : '→'} ${escapeXml(otherId)}</span><span class="muted">${ptl.costMeters}m</span>`;
            row.addEventListener('click', () => { state.selected = { kind: 'portal', id: ptl.id }; renderAll(); });
            ptlListEl.appendChild(row);
          });
        }

        const objListEl = card.querySelector('#node-objects-list');
        if (objListEl) {
          nodeObjects.forEach((o) => {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'list-item-btn';
            row.innerHTML = `<span class="truncate">${escapeXml(o.icon)} ${escapeXml(o.name)}</span><span class="muted">Editar</span>`;
            row.addEventListener('click', () => { state.selected = { kind: 'object', id: o.id }; renderAll(); });
            objListEl.appendChild(row);
          });
        }

        const btnMerge = card.querySelector('#btn-merge-node');
        if (btnMerge) {
          btnMerge.addEventListener('click', () => {
            let mergedId = null;
            commitTopology((topo) => { mergedId = mergePathsAtNodeInPlace(topo, cp.id); });
            if (mergedId) {
              state.selected = { kind: 'path', id: mergedId, highlightMeter: null };
              flashStatus('🔗 Os 2 caminhos foram unidos em 1!');
              renderAll();
            } else {
              flashStatus('⚠️ Não foi possível fundir (os extremos já possuem ligação direta).');
            }
          });
        }

        card.querySelector('#inp-node-id').addEventListener('change', (e) => {
          const nextId = e.target.value.trim();
          if (RING_NODE_IDS.includes(cp.id)) {
            e.target.value = cp.id;
            flashStatus('⚠️ Os 4 IDs do Anel da Base Central são reservados para a rotação automática.');
            return;
          }
          if (!nextId || nextId === cp.id || buildNodeMap(state.topology.connectionPoints).has(nextId)) {
            e.target.value = cp.id;
            return;
          }
          const oldId = cp.id;
          commitTopology((topo) => {
            topo.connectionPoints.forEach((n) => { if (n.id === oldId) n.id = nextId; });
            topo.paths.forEach((p) => {
              if (p.fromNodeId === oldId) p.fromNodeId = nextId;
              if (p.toNodeId === oldId) p.toNodeId = nextId;
            });
            topo.portals.forEach((ptl) => {
              if (ptl.fromNodeId === oldId) ptl.fromNodeId = nextId;
              if (ptl.toNodeId === oldId) ptl.toNodeId = nextId;
            });
            topo.objects.forEach((o) => { if (o.nodeId === oldId) o.nodeId = nextId; });
          });
          state.selected = { kind: 'node', id: nextId };
          if (state.testOrigin && state.testOrigin.type === 'node' && state.testOrigin.id === oldId) {
            state.testOrigin = { type: 'node', id: nextId };
          }
          if (state.connectFromNodeId === oldId) state.connectFromNodeId = nextId;
          if (state.portalFromNodeId === oldId) state.portalFromNodeId = nextId;
          renderAll();
        });
        card.querySelector('#sel-node-reg').addEventListener('change', (e) => {
          commitTopology((topo) => {
            const n = topo.connectionPoints.find((item) => item.id === cp.id);
            if (n) n.regionId = e.target.value;
          });
        });
        card.querySelector('#inp-node-spawn').addEventListener('change', (e) => {
          const v = e.target.value === '' ? null : Math.max(1, Math.min(20, Number(e.target.value)));
          commitTopology((topo) => {
            const n = topo.connectionPoints.find((item) => item.id === cp.id);
            if (n) { n.spawnNumber = v; n.isSpawnPoint = v !== null; }
          });
        });

        const pairsBox = card.querySelector('#pairs-container');
        if (pairsBox) {
          if (incident.length < 2) {
            pairsBox.innerHTML = '<div class="muted italic">Ligue pelo menos 2 caminhos a este ponto.</div>';
          } else {
            for (let i = 0; i < incident.length; i++) {
              for (let j = i + 1; j < incident.length; j++) {
                const a = incident[i];
                const b = incident[j];
                const checked = hasStraightPair(cp, a.path.id, b.path.id);
                const bothStraight = a.path.isStraight && b.path.isStraight;
                const lbl = document.createElement('label');
                lbl.className = `pair-item ${checked ? 'checked' : ''}`;
                lbl.innerHTML = `
                  <span class="check-row">
                    <input type="checkbox" ${checked ? 'checked' : ''} />
                    <strong>${a.letter} ↔ ${b.letter}</strong>
                    ${!bothStraight ? '<span class="tag-curved">(curvo)</span>' : ''}
                  </span>
                  <span class="muted">${a.path.lengthMeters}m / ${b.path.lengthMeters}m</span>
                `;
                lbl.querySelector('input').addEventListener('change', () => {
                  commitTopology((topo) => {
                    const n = topo.connectionPoints.find((item) => item.id === cp.id);
                    if (!n) return;
                    if (hasStraightPair(n, a.path.id, b.path.id)) {
                      n.straightThroughPairs = n.straightThroughPairs.filter(
                        ([x, y]) => !((x === a.path.id && y === b.path.id) || (x === b.path.id && y === a.path.id))
                      );
                    } else {
                      n.straightThroughPairs.push([a.path.id, b.path.id]);
                    }
                  });
                });
                pairsBox.appendChild(lbl);
              }
            }
          }
        }
      }
    }

    // 2. INSPETOR: CAMINHO
    else if (state.selected && state.selected.kind === 'path') {
      const p = state.topology.paths.find((item) => item.id === state.selected.id);
      if (p) {
        const hlMeter = state.selected.highlightMeter && state.selected.highlightMeter <= p.intermediateSteps
          ? state.selected.highlightMeter
          : null;
        const suggestedSpawn = getNextAvailableSpawnNumber();

        const card = document.createElement('section');
        card.className = 'card card-sky';
        card.innerHTML = `
          <div class="card-header">
            <h2 class="card-title title-sky">〰️ Caminho</h2>
            <button type="button" id="btn-del-sel" class="btn btn-xs btn-danger">🗑️ Excluir</button>
          </div>
          <div class="mono muted">${escapeXml(p.fromNodeId)} ↔ ${escapeXml(p.toNodeId)}</div>
          <div class="seg-group seg-group-3">
            <button type="button" class="seg-btn ${p.curveType === 'straight' ? 'active' : ''}" data-sb-ctype="straight">📏 Reta</button>
            <button type="button" class="seg-btn ${p.curveType === 'quadratic' ? 'active' : ''}" data-sb-ctype="quadratic">⤴️ Curva</button>
            <button type="button" class="seg-btn ${p.curveType === 'cubic' ? 'active' : ''}" data-sb-ctype="cubic">〰️ Curva S</button>
          </div>
          ${p.curveType !== 'straight'
            ? '<button type="button" id="sb-flip-curve" class="btn btn-xs btn-sky w-full">⇅ Inverter lado da curva</button>'
            : ''
          }
          <div class="grid-2">
            <div>
              <label class="field-label">Casas no meio</label>
              <input type="number" id="inp-path-steps" class="input input-bold" min="0" max="60" value="${p.intermediateSteps}" />
            </div>
            <div>
              <label class="field-label">Região</label>
              <select id="sel-path-reg" class="select">
                ${REGIONS_CATALOG.map((r) => `<option value="${r.id}" ${p.regionId === r.id ? 'selected' : ''}>${r.label}</option>`).join('')}
              </select>
            </div>
          </div>
          <label class="pair-item ${!p.blocksLineOfSight ? 'checked' : ''}">
            <span class="check-row">
              <input type="checkbox" id="chk-path-los" ${!p.blocksLineOfSight ? 'checked' : ''} />
              <span><strong>Linha de visão livre</strong></span>
            </span>
          </label>
          <div class="info-box" id="sb-path-dist">
            Distância: <strong>${p.lengthMeters}m</strong> (${p.intermediateSteps} casa(s) no meio).
          </div>

          ${hlMeter
            ? `<hr class="divider" />
               <strong class="title-amber-sm">🟡 Casa #${hlMeter} selecionada</strong>
               <div class="grid-2">
                 <button type="button" id="sb-portal-dot" class="btn btn-xs btn-purple">🌀 Portal daqui</button>
                 <button type="button" id="sb-obj-dot" class="btn btn-xs btn-emerald">📦 Objeto aqui</button>
               </div>
               <div class="grid-2">
                 <button type="button" id="sb-spawn-dot" class="btn btn-xs btn-sky">🎯 Spawn #${suggestedSpawn}</button>
                 <button type="button" id="sb-promote-dot" class="btn btn-xs btn-amber">⭕ Virar P.C.</button>
               </div>`
            : '<div class="muted">💡 Clique em uma bolinha do caminho para abrir um Portal, colocar um Objeto ou marcar Spawn.</div>'
          }
        `;
        elSidebar.appendChild(card);

        card.querySelector('#btn-del-sel').addEventListener('click', deleteSelected);
        card.querySelectorAll('[data-sb-ctype]').forEach((b) =>
          b.addEventListener('click', () => setPathCurveType(p.id, b.dataset.sbCtype))
        );
        const sbFlip = card.querySelector('#sb-flip-curve');
        if (sbFlip) sbFlip.addEventListener('click', () => flipPathCurve(p.id));

        card.querySelector('#chk-path-los').addEventListener('change', (e) => {
          commitTopology((topo) => {
            const target = topo.paths.find((item) => item.id === p.id);
            if (target) target.blocksLineOfSight = !e.target.checked;
          });
        });

        const inpSteps = card.querySelector('#inp-path-steps');
        let inpSnapshot = null;
        inpSteps.addEventListener('focus', () => { inpSnapshot = cloneTopology(state.topology); });
        inpSteps.addEventListener('input', (e) => {
          if (e.target.value === '') return;
          const val = Math.max(0, Math.min(60, Math.round(Number(e.target.value) || 0)));
          setPathIntermediateSteps(p.id, val, { skipRenderAll: true });
          const distBox = document.getElementById('sb-path-dist');
          if (distBox) distBox.innerHTML = `Distância: <strong>${val + 1}m</strong> (${val} casa(s) no meio).`;
          const dockLbl = document.getElementById('dock-step-label');
          if (dockLbl) dockLbl.innerHTML = `${val} casa(s) <span class="muted">(${val + 1}m)</span>`;
          const dockRng = document.getElementById('dock-step-range');
          if (dockRng) dockRng.value = Math.min(30, val);
        });
        inpSteps.addEventListener('blur', () => {
          if (inpSnapshot) { pushUndoSnapshot(inpSnapshot); inpSnapshot = null; }
          renderFloatingPathDock();
        });

        card.querySelector('#sel-path-reg').addEventListener('change', (e) => {
          commitTopology((topo) => {
            const target = topo.paths.find((item) => item.id === p.id);
            if (target) target.regionId = e.target.value;
          });
        });

        if (hlMeter) {
          card.querySelector('#sb-portal-dot').addEventListener('click', () => {
            state.tool = 'portal';
            promoteDotForPortal(p.id, hlMeter, { startPortal: true });
          });
          card.querySelector('#sb-obj-dot').addEventListener('click', () => addObjectOnDot(p.id, hlMeter));
          card.querySelector('#sb-spawn-dot').addEventListener('click', () => promoteDotAsSpawn(p.id, hlMeter, suggestedSpawn));
          card.querySelector('#sb-promote-dot').addEventListener('click', () => promoteDotToNode(p.id, hlMeter, { startConnecting: false, markAsPC: true }));
        }
      }
    }

    // 3. INSPETOR: PORTAL
    else if (state.selected && state.selected.kind === 'portal') {
      const ptl = state.topology.portals.find((item) => item.id === state.selected.id);
      if (ptl) {
        const interiorStyles = getInteriorStyles();
        const card = document.createElement('section');
        card.className = 'card card-purple';
        card.innerHTML = `
          <div class="card-header">
            <h2 class="card-title title-purple">🌀 Portal</h2>
            <button type="button" id="btn-del-sel" class="btn btn-xs btn-danger">🗑️ Excluir</button>
          </div>
          <div class="mono muted">${escapeXml(ptl.fromNodeId)} ${ptl.bidirectional ? '↔' : '→'} ${escapeXml(ptl.toNodeId)}</div>
          <div>
            <label class="field-label">Nome / Rótulo (opcional)</label>
            <input type="text" id="inp-ptl-label" class="input" placeholder="Ex: Entrada Laboratório, Avião, Caverna..." value="${escapeXml(ptl.label)}" />
          </div>
          <div class="seg-group seg-group-2">
            <button type="button" class="seg-btn ${ptl.bidirectional ? 'active' : ''}" id="sb-ptl-bi">↔ Ida e Volta</button>
            <button type="button" class="seg-btn ${!ptl.bidirectional ? 'active' : ''}" id="sb-ptl-one">→ Mão Única</button>
          </div>
          <div class="grid-2">
            <div>
              <label class="field-label">Custo (metros)</label>
              <input type="number" id="inp-ptl-cost" class="input" min="0" max="10" value="${ptl.costMeters}" />
            </div>
            <div style="display:flex; flex-direction:column; gap:5px; justify-content:end;">
              <label class="check-row check-row-sm">
                <input type="checkbox" id="chk-ptl-item" ${ptl.requiresExplorationItem ? 'checked' : ''} />
                <span>Exige Item Expl.</span>
              </label>
              <label class="check-row check-row-sm">
                <input type="checkbox" id="chk-ptl-lock" ${ptl.canBeLocked ? 'checked' : ''} />
                <span>Trancável</span>
              </label>
            </div>
          </div>
          <hr class="divider" />
          <div class="grid-2">
            <div>
              <label class="field-label">Moldura do Interior (SVG)</label>
              <select id="sel-ptl-istyle" class="select">
                ${interiorStyles.map((st) => `<option value="${st.id}" ${(ptl.interiorStyle || 'auto') === st.id ? 'selected' : ''}>${escapeXml(st.label)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="field-label">Badge de Acesso</label>
              <input type="text" id="inp-ptl-code" class="input input-center mono" maxlength="3" placeholder="Auto (A..Z)" value="${escapeXml(ptl.accessCode || '')}" />
            </div>
          </div>
        `;
        elSidebar.appendChild(card);

        card.querySelector('#btn-del-sel').addEventListener('click', deleteSelected);
        card.querySelector('#inp-ptl-label').addEventListener('change', (e) => {
          commitTopology((topo) => {
            const t = topo.portals.find((item) => item.id === ptl.id);
            if (t) t.label = e.target.value.trim();
          });
        });
        card.querySelector('#sb-ptl-bi').addEventListener('click', () => {
          commitTopology((topo) => {
            const t = topo.portals.find((item) => item.id === ptl.id);
            if (t) t.bidirectional = true;
          });
        });
        card.querySelector('#sb-ptl-one').addEventListener('click', () => {
          commitTopology((topo) => {
            const t = topo.portals.find((item) => item.id === ptl.id);
            if (t) t.bidirectional = false;
          });
        });
        card.querySelector('#inp-ptl-cost').addEventListener('change', (e) => {
          commitTopology((topo) => {
            const t = topo.portals.find((item) => item.id === ptl.id);
            if (t) t.costMeters = Math.max(0, Math.min(10, Number(e.target.value) || 0));
          });
        });
        card.querySelector('#chk-ptl-item').addEventListener('change', (e) => {
          commitTopology((topo) => {
            const t = topo.portals.find((item) => item.id === ptl.id);
            if (t) t.requiresExplorationItem = e.target.checked;
          });
        });
        card.querySelector('#chk-ptl-lock').addEventListener('change', (e) => {
          commitTopology((topo) => {
            const t = topo.portals.find((item) => item.id === ptl.id);
            if (t) t.canBeLocked = e.target.checked;
          });
        });
        card.querySelector('#sel-ptl-istyle').addEventListener('change', (e) => {
          commitTopology((topo) => {
            const t = topo.portals.find((item) => item.id === ptl.id);
            if (t) t.interiorStyle = e.target.value || 'auto';
          });
        });
        card.querySelector('#inp-ptl-code').addEventListener('change', (e) => {
          commitTopology((topo) => {
            const t = topo.portals.find((item) => item.id === ptl.id);
            if (t) t.accessCode = e.target.value.trim().toUpperCase().slice(0, 3);
          });
        });
      }
    }

    // 4. INSPETOR: OBJETO
    else if (state.selected && state.selected.kind === 'object') {
      const obj = state.topology.objects.find((item) => item.id === state.selected.id);
      if (obj) {
        const resolvedArtId = SvgExp && typeof SvgExp.resolveObjectArtId === 'function'
          ? SvgExp.resolveObjectArtId(obj)
          : 'badge';
        const objArtScale = Math.max(0.5, Math.min(2.2, Number(obj.artScale) || 1));
        const objArtRot = Math.max(-180, Math.min(180, Math.round(Number(obj.artRotation) || 0)));

        const card = document.createElement('section');
        card.className = 'card card-sky';
        card.innerHTML = `
          <div class="card-header">
            <h2 class="card-title title-sky">${escapeXml(obj.icon)} Objeto Interativo</h2>
            <button type="button" id="btn-del-sel" class="btn btn-xs btn-danger">🗑️ Excluir</button>
          </div>
          <div class="grid-4">
            <div>
              <label class="field-label">Ícone</label>
              <input type="text" id="inp-obj-icon" class="input input-center" maxlength="4" value="${escapeXml(obj.icon)}" />
            </div>
            <div>
              <label class="field-label">Nome</label>
              <input type="text" id="inp-obj-name" class="input" value="${escapeXml(obj.name)}" />
            </div>
          </div>
          <div>
            <label class="field-label">Tipo</label>
            <select id="sel-obj-kind" class="select">
              ${OBJECT_KINDS.map((k) => `<option value="${k.id}" ${obj.kind === k.id ? 'selected' : ''}>${k.icon} ${k.label}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Casa onde este objeto está</label>
            <select id="sel-obj-node" class="select">
              <option value="">— Nenhuma (arraste perto de uma casa) —</option>
              ${state.topology.connectionPoints.map((n) => `<option value="${escapeXml(n.id)}" ${obj.nodeId === n.id ? 'selected' : ''}>${escapeXml(n.id)}${n.spawnNumber ? ` (Spawn #${escapeXml(n.spawnNumber)})` : ''}</option>`).join('')}
            </select>
          </div>
          <hr class="divider" />
          <div>
            <label class="field-label">Arte Vetorial no SVG</label>
            <div class="art-picker-row">
              <div class="art-thumb-box" id="obj-art-thumb">${renderArtThumbHtml(resolvedArtId, obj.kind)}</div>
              <select id="sel-obj-art" class="select">
                ${buildArtSelectOptionsHtml(obj.art || 'auto')}
              </select>
            </div>
            ${(obj.art || 'auto') === 'auto'
              ? `<div class="muted" style="margin-top:4px;">Detectado automaticamente: <strong>${escapeXml(getArtLabel(resolvedArtId))}</strong></div>`
              : ''
            }
          </div>
          <div class="grid-2">
            <div>
              <label class="field-label">Escala: <strong id="lbl-obj-scale">${objArtScale.toFixed(1)}x</strong></label>
              <input type="range" id="rng-obj-scale" class="range-full" min="0.5" max="2.0" step="0.1" value="${objArtScale.toFixed(1)}" />
            </div>
            <div>
              <label class="field-label">Rotação: <strong id="lbl-obj-rot">${objArtRot}°</strong></label>
              <input type="range" id="rng-obj-rot" class="range-full" min="-180" max="180" step="5" value="${objArtRot}" />
            </div>
          </div>
          <label class="check-row check-row-sm">
            <input type="checkbox" id="chk-obj-dest" ${obj.canBeDestroyed ? 'checked' : ''} />
            <span>Destrutível</span>
          </label>
        `;
        elSidebar.appendChild(card);

        card.querySelector('#btn-del-sel').addEventListener('click', deleteSelected);
        card.querySelector('#inp-obj-icon').addEventListener('change', (e) => {
          commitTopology((topo) => {
            const t = topo.objects.find((item) => item.id === obj.id);
            if (t) t.icon = e.target.value;
          });
        });
        card.querySelector('#inp-obj-name').addEventListener('change', (e) => {
          commitTopology((topo) => {
            const t = topo.objects.find((item) => item.id === obj.id);
            if (t) t.name = e.target.value;
          });
        });
        card.querySelector('#sel-obj-kind').addEventListener('change', (e) => {
          const kInfo = getObjectKindInfo(e.target.value);
          commitTopology((topo) => {
            const t = topo.objects.find((item) => item.id === obj.id);
            if (!t) return;
            t.kind = e.target.value;
            t.icon = kInfo.icon;
          });
        });
        card.querySelector('#sel-obj-node').addEventListener('change', (e) => {
          const nid = e.target.value || null;
          commitTopology((topo) => {
            const t = topo.objects.find((item) => item.id === obj.id);
            if (!t) return;
            t.nodeId = nid;
            const n = nid ? buildNodeMap(topo.connectionPoints).get(nid) : null;
            if (n) {
              t.regionId = n.regionId;
              t.visualPos = { ...n.visualPos };
            }
          });
        });
        card.querySelector('#sel-obj-art').addEventListener('change', (e) => {
          const nextArt = e.target.value || 'auto';
          commitTopology((topo) => {
            const t = topo.objects.find((item) => item.id === obj.id);
            if (t) t.art = nextArt;
          });
        });

        const rngScale = card.querySelector('#rng-obj-scale');
        let scaleSnap = null;
        rngScale.addEventListener('pointerdown', () => { scaleSnap = cloneTopology(state.topology); });
        rngScale.addEventListener('input', (e) => {
          const v = Math.max(0.5, Math.min(2.2, Number(e.target.value) || 1));
          const target = state.topology.objects.find((item) => item.id === obj.id);
          if (target) target.artScale = Number(v.toFixed(2));
          const lbl = card.querySelector('#lbl-obj-scale');
          if (lbl) lbl.textContent = `${v.toFixed(1)}x`;
          scheduleAutoSave();
          if (state.svgStudioOpen) renderSvgStudio();
        });
        rngScale.addEventListener('change', () => {
          if (scaleSnap) { pushUndoSnapshot(scaleSnap); scaleSnap = null; }
        });

        const rngRot = card.querySelector('#rng-obj-rot');
        let rotObjSnap = null;
        rngRot.addEventListener('pointerdown', () => { rotObjSnap = cloneTopology(state.topology); });
        rngRot.addEventListener('input', (e) => {
          const v = Math.max(-180, Math.min(180, Math.round(Number(e.target.value) || 0)));
          const target = state.topology.objects.find((item) => item.id === obj.id);
          if (target) target.artRotation = v;
          const lbl = card.querySelector('#lbl-obj-rot');
          if (lbl) lbl.textContent = `${v}°`;
          scheduleAutoSave();
          if (state.svgStudioOpen) renderSvgStudio();
        });
        rngRot.addEventListener('change', () => {
          if (rotObjSnap) { pushUndoSnapshot(rotObjSnap); rotObjSnap = null; }
        });

        card.querySelector('#chk-obj-dest').addEventListener('change', (e) => {
          commitTopology((topo) => {
            const t = topo.objects.find((item) => item.id === obj.id);
            if (t) t.canBeDestroyed = e.target.checked;
          });
        });
      }
    }

    // 5. ANEL DA BASE CENTRAL (com rotação livre 0°–359°)
    if (state.tool !== 'test') {
      const hasRing = state.topology.paths.some((p) => p.id === RING_PATH_IDS[0]);
      const bcCard = document.createElement('section');
      bcCard.className = 'card card-cyan';
      bcCard.innerHTML = `
        <h2 class="card-title title-cyan">⭕ Anel da Base Central</h2>
        <div class="muted">Círculo com 4 casas normais (sem P.C.) e rotação livre.</div>
        <div class="grid-2">
          <div>
            <label class="field-label">Raio: <strong id="lbl-bc-radius">${state.ringRadiusRatio}</strong></label>
            <input type="range" id="rng-bc-radius" class="range-full range-cyan" min="80" max="320" step="5" value="${state.ringRadiusRatio}" />
          </div>
          <div>
            <label class="field-label">Casas / arco: <strong id="lbl-bc-steps">${state.ringStepsPerArc}</strong></label>
            <input type="range" id="rng-bc-steps" class="range-full range-cyan" min="1" max="10" step="1" value="${state.ringStepsPerArc}" />
          </div>
        </div>
        <div>
          <label class="field-label">↻ Rotação: <strong id="lbl-bc-rot">${state.ringRotationDeg}°</strong></label>
          <input type="range" id="rng-bc-rot" class="range-full range-cyan" min="0" max="359" step="1" value="${state.ringRotationDeg}" />
          <div class="grid-4-equal">
            <button type="button" class="btn btn-xs btn-cyan" data-bc-rot-delta="-15">−15°</button>
            <button type="button" class="btn btn-xs btn-cyan" data-bc-rot-delta="15">+15°</button>
            <button type="button" class="btn btn-xs btn-sky" data-bc-rot-abs="0">0°</button>
            <button type="button" class="btn btn-xs btn-sky" data-bc-rot-abs="45">45°</button>
          </div>
        </div>
        <button type="button" id="btn-gen-bc-ring" class="btn btn-xs btn-cyan w-full">
          ${hasRing ? '🔄 Atualizar Raio / Casas do Anel' : '⭕ Gerar Anel no Centro da Tela'}
        </button>
      `;
      elSidebar.appendChild(bcCard);

      bcCard.querySelector('#rng-bc-radius').addEventListener('input', (e) => {
        state.ringRadiusRatio = Number(e.target.value);
        const lbl = bcCard.querySelector('#lbl-bc-radius');
        if (lbl) lbl.textContent = String(state.ringRadiusRatio);
      });
      bcCard.querySelector('#rng-bc-steps').addEventListener('input', (e) => {
        state.ringStepsPerArc = Number(e.target.value);
        const lbl = bcCard.querySelector('#lbl-bc-steps');
        if (lbl) lbl.textContent = String(state.ringStepsPerArc);
      });

      const rngRot = bcCard.querySelector('#rng-bc-rot');
      let rotSnap = null;
      rngRot.addEventListener('pointerdown', () => {
        if (hasRing) rotSnap = cloneTopology(state.topology);
      });
      rngRot.addEventListener('input', (e) => {
        const val = Number(e.target.value);
        if (hasRing) {
          applyLiveCentralRingRotation(val);
        } else {
          state.ringRotationDeg = normalizeAngleDeg(val);
          const lbl = bcCard.querySelector('#lbl-bc-rot');
          if (lbl) lbl.textContent = `${state.ringRotationDeg}°`;
        }
      });
      rngRot.addEventListener('change', () => {
        if (rotSnap) { pushUndoSnapshot(rotSnap); rotSnap = null; }
      });

      bcCard.querySelectorAll('[data-bc-rot-delta]').forEach((b) =>
        b.addEventListener('click', () => {
          const next = normalizeAngleDeg(state.ringRotationDeg + Number(b.dataset.bcRotDelta));
          if (hasRing) applyLiveCentralRingRotation(next, { commit: true });
          else { state.ringRotationDeg = next; renderSidebar(); }
        })
      );
      bcCard.querySelectorAll('[data-bc-rot-abs]').forEach((b) =>
        b.addEventListener('click', () => {
          const next = normalizeAngleDeg(Number(b.dataset.bcRotAbs));
          if (hasRing) applyLiveCentralRingRotation(next, { commit: true });
          else { state.ringRotationDeg = next; renderSidebar(); }
        })
      );

      bcCard.querySelector('#btn-gen-bc-ring').addEventListener('click', () => {
        handleGenerateCentralBaseRing({ useExistingCenter: hasRing });
      });
    }

    // 6. ASSISTENTES & EXPORTAÇÃO
    const warnings = validateTopology(state.topology);
    const svgStyle = getSvgStyle();
    const toolsCard = document.createElement('section');
    toolsCard.className = 'card';
    toolsCard.innerHTML = `
      <h2 class="card-title">⚙️ Assistentes &amp; Exportação</h2>
      <button type="button" id="btn-open-studio-sb" class="btn btn-xs btn-purple w-full">
        🎨 Abrir Estúdio / Prévia SVG
      </button>
      <button type="button" id="btn-load-preset-mom" class="btn btn-xs btn-sky w-full">
        🗺️ Carregar Mapa Matar ou Morrer
      </button>
      <button type="button" id="btn-autodetect" class="btn btn-xs btn-emerald w-full">
        📏 Auto-detectar Ruas Retas nos P.C.s
      </button>
      <label class="check-row check-row-sm" title="Inclui fundo espacial, territórios dinâmicos, Base Central, interiores e artes vetoriais no SVG">
        <input type="checkbox" id="chk-svg-styled" ${svgStyle.enabled ? 'checked' : ''} />
        <span>🎨 SVG estilizado (terrenos e artes)</span>
      </label>
      <label class="check-row check-row-sm" title="Mostra halos brancos, setas curtas objeto ↔ casa e badges pareados [A..Z] nas entradas dos interiores">
        <input type="checkbox" id="chk-svg-access" ${svgStyle.showAccessLinks ? 'checked' : ''} ${svgStyle.enabled ? '' : 'disabled'} />
        <span>🔗 Destacar acessos (casas ↔ locais)</span>
      </label>
      <label class="check-row check-row-sm" title="Desenha linhas tracejadas longas ligando os portais no SVG">
        <input type="checkbox" id="chk-svg-portals" ${svgStyle.showPortalLines ? 'checked' : ''} />
        <span>🌀 Incluir linhas de portais no SVG</span>
      </label>
      <div class="info-box muted">
        <strong>Atalhos:</strong><br/>
        <code>P</code> alterna P.C. ↔ Casa Normal.<br/>
        <code>[</code> / <code>]</code> muda casas do caminho.<br/>
        <code>Ctrl+Z</code> desfaz • <code>Del</code> exclui • Botão direito move.
      </div>
      ${warnings.length > 0
        ? `<div class="warning-box"><strong>⚠️ Avisos (${warnings.length}):</strong>${warnings
          .slice(0, 4)
          .map((w) => `<div>• ${escapeXml(w)}</div>`)
          .join('')}</div>`
        : ''
      }
      <button type="button" id="btn-clear-draft" class="btn btn-xs btn-danger w-full">
        🧹 Limpar Rascunho
      </button>
    `;
    elSidebar.appendChild(toolsCard);

    toolsCard.querySelector('#btn-open-studio-sb').addEventListener('click', openSvgStudio);

    toolsCard.querySelector('#btn-load-preset-mom').addEventListener('click', async () => {
      try {
        const res = await fetch('./maps/matar-ou-morrer/MapTopology.json', { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const parsed = await res.json();
        state.selected = null;
        state.connectFromNodeId = null;
        state.portalFromNodeId = null;
        state.testOrigin = null;
        commitTopology((topo) => { Object.assign(topo, normalizeTopology(parsed)); });
        syncRingStateFromTopology();
        fitToViewport();
        renderSidebar();
        flashStatus('🗺️ Mapa "Matar ou Morrer" carregado com sucesso!');
      } catch (_) {
        flashStatus('❌ Não foi possível carregar o preset Matar ou Morrer.');
      }
    });

    toolsCard.querySelector('#btn-autodetect').addEventListener('click', () => {
      let total = 0;
      commitTopology((topo) => {
        const nm = buildNodeMap(topo.connectionPoints);
        topo.connectionPoints.forEach((n) => {
          if (n.isConnectionPoint === false) return;
          const detected = detectStraightPairsForNode(n.id, topo.paths, nm, 18);
          total += detected.length;
          n.straightThroughPairs = detected;
        });
      });
      flashStatus(`📏 ${total} passagem(ns) em linha reta detectada(s)!`);
    });

    toolsCard.querySelector('#chk-svg-styled').addEventListener('change', (e) => {
      patchSvgStyle({ enabled: e.target.checked });
    });

    toolsCard.querySelector('#chk-svg-access').addEventListener('change', (e) => {
      patchSvgStyle({ showAccessLinks: e.target.checked });
    });

    toolsCard.querySelector('#chk-svg-portals').addEventListener('change', (e) => {
      patchSvgStyle({ showPortalLines: e.target.checked });
    });

    toolsCard.querySelector('#btn-clear-draft').addEventListener('click', () => {
      if (!window.confirm('Apagar tudo do rascunho atual?')) return;
      const { width, height } = state.topology.coordinateSpace;
      state.selected = null;
      state.connectFromNodeId = null;
      state.portalFromNodeId = null;
      state.testOrigin = null;
      state.ringRotationDeg = 0;
      commitTopology((topo) => { Object.assign(topo, createInitialTopology(width, height)); });
    });
  }

  // ==========================================================================
  // ESTÚDIO DE EXPORTAÇÃO SVG PERSONALIZADO (PRÉVIA AO VIVO)
  // ==========================================================================
  function openSvgStudio() {
    if (!elSvgStudioModal) return;
    state.svgStudioOpen = true;
    elSvgStudioModal.classList.remove('hidden');
    renderSvgStudio();
  }

  function closeSvgStudio() {
    if (!elSvgStudioModal) return;
    state.svgStudioOpen = false;
    elSvgStudioModal.classList.add('hidden');
  }

  function renderSvgStudio() {
    if (!state.svgStudioOpen || !elSvgStudioModal) return;
    const style = getSvgStyle();
    const svgText = buildExportedSvgString();
    const { width, height } = state.topology.coordinateSpace;
    const kb = (svgText.length / 1024).toFixed(1);

    if (elSvgStudioMeta) {
      elSvgStudioMeta.textContent = `${width}×${height} px • ${kb} KB • ${style.enabled ? 'Estilizado (Personalizado)' : 'Camada Limpa'}`;
    }
    if (elSvgStudioPreview) {
      elSvgStudioPreview.innerHTML = svgText;
    }
    if (elSvgStudioStage) {
      elSvgStudioStage.classList.toggle('is-transparent', !style.enabled || style.backdrop === 'transparent');
      elSvgStudioStage.classList.toggle('zoom-actual', state.svgStudioZoomActual);
    }
    if (elBtnStudioZoom) {
      elBtnStudioZoom.textContent = state.svgStudioZoomActual ? '🔍 Ajustar à Tela' : '🔍 Zoom 100%';
    }

    if (!elSvgStudioPanel) return;
    const themes = getBackdropThemes();
    const disabledStyled = style.enabled ? '' : 'disabled';

    elSvgStudioPanel.innerHTML = `
      <section class="card card-purple">
        <h3 class="card-title title-purple">Modo do SVG</h3>
        <div class="seg-group seg-group-2">
          <button type="button" class="seg-btn ${style.enabled ? 'active' : ''}" data-studio-mode="styled">🎨 Estilizado</button>
          <button type="button" class="seg-btn ${!style.enabled ? 'active' : ''}" data-studio-mode="clean">📐 Camada Limpa</button>
        </div>
      </section>

      <section class="card">
        <h3 class="card-title">🌌 Fundo (Backdrop)</h3>
        <div class="grid-3">
          ${themes.map((th) => `
            <button type="button" class="btn btn-xs ${style.backdrop === th.id && style.enabled ? 'btn-primary' : ''}" data-studio-bg="${th.id}" ${disabledStyled}>${escapeXml(th.label.split(' ').slice(0, 2).join(' '))}</button>
          `).join('')}
        </div>
      </section>

      <section class="card">
        <h3 class="card-title">🧩 Camadas Visuais</h3>
        <label class="check-row check-row-sm">
          <input type="checkbox" data-studio-toggle="showTerrains" ${style.showTerrains ? 'checked' : ''} ${disabledStyled} />
          <span>🗺️ Territórios &amp; Texturas das Regiões</span>
        </label>
        <label class="check-row check-row-sm">
          <input type="checkbox" data-studio-toggle="showRegionTitles" ${style.showRegionTitles ? 'checked' : ''} ${disabledStyled} />
          <span>🏷️ Títulos das Regiões</span>
        </label>
        <label class="check-row check-row-sm">
          <input type="checkbox" data-studio-toggle="showCentralBase" ${style.showCentralBase ? 'checked' : ''} ${disabledStyled} />
          <span>🏰 Base Central Octogonal</span>
        </label>
        <label class="check-row check-row-sm">
          <input type="checkbox" data-studio-toggle="showInteriorFrames" ${style.showInteriorFrames ? 'checked' : ''} ${disabledStyled} />
          <span>✈️ Molduras dos Interiores</span>
        </label>
        <label class="check-row check-row-sm">
          <input type="checkbox" data-studio-toggle="showObjectArt" ${style.showObjectArt ? 'checked' : ''} ${disabledStyled} />
          <span>🎨 Artes Vetoriais dos Objetos</span>
        </label>
        <label class="check-row check-row-sm">
          <input type="checkbox" data-studio-toggle="showAccessLinks" ${style.showAccessLinks ? 'checked' : ''} ${disabledStyled} />
          <span>🔗 Acessos (Halos, Setas &amp; Badges)</span>
        </label>
        <label class="check-row check-row-sm">
          <input type="checkbox" id="studio-chk-dots" ${state.showMeterDots ? 'checked' : ''} />
          <span>⚪ Casas Intermediárias nos Caminhos</span>
        </label>
        <label class="check-row check-row-sm">
          <input type="checkbox" data-studio-toggle="showPortalLines" ${style.showPortalLines ? 'checked' : ''} />
          <span>🌀 Linhas Tracejadas de Portais</span>
        </label>
      </section>

      <section class="card">
        <h3 class="card-title">📏 Traço &amp; Escala</h3>
        <div>
          <label class="field-label">Escala global: <strong id="studio-scale-val">${state.svgScale.toFixed(1)}x</strong></label>
          <input type="range" id="studio-rng-scale" class="range-full" min="0.5" max="2.0" step="0.1" value="${state.svgScale.toFixed(1)}" />
        </div>
        <button type="button" id="studio-btn-reset" class="btn btn-xs btn-sky w-full">↺ Restaurar Estilo Padrão</button>
      </section>

      <div class="info-box muted">
        <strong>💡 Dica de Personalização:</strong><br/>
        • Selecione qualquer <strong>Objeto</strong> no editor para escolher entre <strong>28 artes vetoriais</strong>, ajustar escala e rotação.<br/>
        • Selecione qualquer <strong>Portal</strong> que entra em um local para escolher a <strong>Moldura do Interior</strong> (Avião, Caverna, Corredor, Laboratório ou Bunker) e o badge <code>[A..Z]</code>.<br/>
        • Tudo fica salvo automaticamente ao exportar <code>MapTopology.json</code>!
      </div>
    `;

    elSvgStudioPanel.querySelectorAll('[data-studio-mode]').forEach((b) => {
      b.addEventListener('click', () => {
        patchSvgStyle({ enabled: b.dataset.studioMode === 'styled' });
      });
    });

    elSvgStudioPanel.querySelectorAll('[data-studio-bg]').forEach((b) => {
      b.addEventListener('click', () => {
        patchSvgStyle({ backdrop: b.dataset.studioBg });
      });
    });

    elSvgStudioPanel.querySelectorAll('[data-studio-toggle]').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        patchSvgStyle({ [chk.dataset.studioToggle]: e.target.checked });
      });
    });

    const chkDots = elSvgStudioPanel.querySelector('#studio-chk-dots');
    if (chkDots) {
      chkDots.addEventListener('change', (e) => {
        state.showMeterDots = e.target.checked;
        elChkMeterDots.checked = state.showMeterDots;
        renderSvg();
        renderSvgStudio();
      });
    }

    const rngScale = elSvgStudioPanel.querySelector('#studio-rng-scale');
    if (rngScale) {
      rngScale.addEventListener('input', (e) => {
        state.svgScale = Number(e.target.value);
        elRangeSvgScale.value = state.svgScale;
        elSvgScaleVal.textContent = `${state.svgScale.toFixed(1)}x`;
        const lbl = elSvgStudioPanel.querySelector('#studio-scale-val');
        if (lbl) lbl.textContent = `${state.svgScale.toFixed(1)}x`;
        scheduleSvgRender();
        const nextSvg = buildExportedSvgString();
        if (elSvgStudioPreview) elSvgStudioPreview.innerHTML = nextSvg;
        if (elSvgStudioMeta) {
          elSvgStudioMeta.textContent = `${width}×${height} px • ${(nextSvg.length / 1024).toFixed(1)} KB • ${style.enabled ? 'Estilizado (Personalizado)' : 'Camada Limpa'}`;
        }
      });
    }

    const btnReset = elSvgStudioPanel.querySelector('#studio-btn-reset');
    if (btnReset) {
      btnReset.addEventListener('click', () => {
        state.svgScale = 1.0;
        elRangeSvgScale.value = 1.0;
        elSvgScaleVal.textContent = '1.0x';
        patchSvgStyle({ ...DEFAULT_SVG_STYLE });
        scheduleSvgRender();
      });
    }
  }

  function renderAll() {
    updateHeaderStats();
    updateHint();
    renderToolbar();
    applyCameraTransform();
    renderSvg();
    renderFloatingPathDock();
    renderSidebar();
    if (state.svgStudioOpen) renderSvgStudio();
  }

  // ==========================================================================
  // EVENTOS GLOBAIS & INTERAÇÃO DO CANVAS
  // ==========================================================================
  elBtnUndo.addEventListener('click', undo);

  document.getElementById('btn-load-image').addEventListener('click', () => elInputImage.click());
  document.getElementById('btn-empty-load-image').addEventListener('click', () => elInputImage.click());
  elInputImage.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) loadImageFromFile(e.target.files[0]);
    e.target.value = '';
  });

  elViewport.addEventListener('dragover', (e) => e.preventDefault());
  elViewport.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) loadImageFromFile(file);
  });

  document.getElementById('btn-import-json').addEventListener('click', () => elInputJson.click());
  elInputJson.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        state.selected = null;
        state.connectFromNodeId = null;
        state.portalFromNodeId = null;
        state.testOrigin = null;
        commitTopology((topo) => { Object.assign(topo, normalizeTopology(parsed)); });
        syncRingStateFromTopology();
        fitToViewport();
        renderSidebar();
        flashStatus(`📂 "${file.name}" importado!`);
      } catch (_) {
        flashStatus('❌ Arquivo JSON inválido.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  document.getElementById('btn-export-json').addEventListener('click', () => {
    const compiledGraph = buildCompiledTileGraph(state.topology);
    const payload = { ...state.topology, compiledGraph };
    downloadTextFile('MapTopology.json', JSON.stringify(payload, null, 2), 'application/json');
    flashStatus(`✅ MapTopology.json exportado (${compiledGraph.tiles.length} casas, ${compiledGraph.portals.length} portais, ${compiledGraph.objects.length} objetos)!`);
  });

  document.getElementById('btn-export-svg').addEventListener('click', () => {
    const style = getSvgStyle();
    const svgText = buildExportedSvgString();
    downloadTextFile('MapOverlay.svg', svgText, 'image/svg+xml');
    flashStatus(style.enabled ? '✨ MapOverlay.svg personalizado exportado!' : '✅ MapOverlay.svg (camada limpa) exportado!');
  });

  if (elBtnSvgStudio) elBtnSvgStudio.addEventListener('click', openSvgStudio);
  if (elBtnStudioClose) elBtnStudioClose.addEventListener('click', closeSvgStudio);
  if (elSvgStudioModal) {
    elSvgStudioModal.addEventListener('click', (e) => {
      if (e.target === elSvgStudioModal) closeSvgStudio();
    });
  }
  if (elBtnStudioZoom) {
    elBtnStudioZoom.addEventListener('click', () => {
      state.svgStudioZoomActual = !state.svgStudioZoomActual;
      renderSvgStudio();
    });
  }
  if (elBtnStudioCopy) {
    elBtnStudioCopy.addEventListener('click', async () => {
      const svgText = buildExportedSvgString();
      try {
        await navigator.clipboard.writeText(svgText);
        flashStatus('📋 Código SVG copiado para a área de transferência!');
      } catch (_) {
        const ta = document.createElement('textarea');
        ta.value = svgText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); flashStatus('📋 Código SVG copiado!'); }
        catch (__) { flashStatus('❌ Não foi possível copiar — use o botão Baixar.'); }
        document.body.removeChild(ta);
      }
    });
  }
  if (elBtnStudioDownload) {
    elBtnStudioDownload.addEventListener('click', () => {
      const style = getSvgStyle();
      const svgText = buildExportedSvgString();
      downloadTextFile('MapOverlay.svg', svgText, 'image/svg+xml');
      flashStatus(style.enabled ? '✨ MapOverlay.svg personalizado baixado!' : '✅ MapOverlay.svg baixado!');
    });
  }

  elRangeOpacity.addEventListener('input', (e) => {
    state.bgOpacity = Number(e.target.value);
    elOpacityVal.textContent = `${state.bgOpacity}%`;
    elBoardImg.style.opacity = state.bgOpacity / 100;
  });
  elBoardImg.style.opacity = state.bgOpacity / 100;

  elRangeSvgScale.addEventListener('input', (e) => {
    state.svgScale = Number(e.target.value);
    elSvgScaleVal.textContent = `${state.svgScale.toFixed(1)}x`;
    scheduleSvgRender();
  });

  elChkSmartSnap.addEventListener('change', (e) => {
    state.smartSnap = e.target.checked;
    if (!state.smartSnap) { state.snapGuides = { x: null, y: null }; scheduleSvgRender(); }
  });
  elChkSvgLayer.addEventListener('change', (e) => { state.showSvgLayer = e.target.checked; renderSvg(); });
  elChkMeterDots.addEventListener('change', (e) => { state.showMeterDots = e.target.checked; renderSvg(); });
  elChkPortals.addEventListener('change', (e) => { state.showPortals = e.target.checked; renderSvg(); });
  elChkLabels.addEventListener('change', (e) => { state.showLabels = e.target.checked; renderSvg(); });
  document.getElementById('btn-fit').addEventListener('click', fitToViewport);

  // Zoom no cursor
  elViewport.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const rect = elViewport.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.16 : 0.86;
      const nextScale = Math.min(Math.max(state.camera.scale * factor, 0.1), 5.0);
      const ratio = nextScale / state.camera.scale;
      state.camera = {
        scale: nextScale,
        tx: mx - (mx - state.camera.tx) * ratio,
        ty: my - (my - state.camera.ty) * ratio
      };
      applyCameraTransform();
      clearTimeout(zoomRenderTimer);
      zoomRenderTimer = setTimeout(() => {
        zoomRenderTimer = null;
        scheduleSvgRender();
      }, 120);
    },
    { passive: false }
  );

  elViewport.addEventListener('contextmenu', (e) => e.preventDefault());

  elViewport.addEventListener('pointerdown', (e) => {
    if (elFloatingDock.contains(e.target) || elToolHint.contains(e.target)) return;

    if (e.button === 1 || e.button === 2 || spacePressed) {
      e.preventDefault();
      elViewport.setPointerCapture(e.pointerId);
      panState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        tx: state.camera.tx,
        ty: state.camera.ty
      };
      return;
    }

    if (e.button !== 0) return;
    const pt = screenToMap(e.clientX, e.clientY);
    const { width, height } = state.topology.coordinateSpace;
    if (pt.x < 0 || pt.y < 0 || pt.x > width || pt.y > height) return;

    if (state.tool === 'node') {
      addNodeAt(pt);
    } else if (state.tool === 'object') {
      addObjectAt(pt);
    } else if (state.tool === 'edit') {
      state.selected = null;
      renderAll();
    }
  });

  elViewport.addEventListener('pointermove', (e) => {
    if (panState && panState.pointerId === e.pointerId) {
      state.camera.tx = panState.tx + (e.clientX - panState.startX);
      state.camera.ty = panState.ty + (e.clientY - panState.startY);
      applyCameraTransform();
      return;
    }

    const rawPt = screenToMap(e.clientX, e.clientY);

    if (state.tool === 'node' && !dragState) {
      const prevX = state.snapGuides.x;
      const prevY = state.snapGuides.y;
      applySmartSnap(rawPt);
      if (state.snapGuides.x !== prevX || state.snapGuides.y !== prevY) {
        scheduleSvgRender();
      }
    }

    if ((state.tool === 'connect' && state.connectFromNodeId) || (state.tool === 'portal' && state.portalFromNodeId)) {
      state.cursorMapPos = rawPt;
      scheduleSvgRender();
    }

    if (dragState && dragState.pointerId === e.pointerId) {
      const { width, height } = state.topology.coordinateSpace;
      const clamped = {
        x: Math.max(0, Math.min(width, rawPt.x)),
        y: Math.max(0, Math.min(height, rawPt.y))
      };

      if (dragState.kind === 'node') {
        dragState.moved = true;
        const snapped = applySmartSnap(clamped, dragState.id);
        const n = state.topology.connectionPoints.find((item) => item.id === dragState.id);
        if (n) {
          const dx = snapped.x - dragState.startNodePos.x;
          const dy = snapped.y - dragState.startNodePos.y;
          n.visualPos = snapped;
          (dragState.linkedObjectsOrig || []).forEach(({ id, pos }) => {
            const obj = state.topology.objects.find((item) => item.id === id);
            if (obj) obj.visualPos = roundPt({ x: pos.x + dx, y: pos.y + dy });
          });
          (dragState.connectedOrigCps || []).forEach(({ pathId, isFrom, cps }) => {
            const path = state.topology.paths.find((p) => p.id === pathId);
            if (!path || path.curveType === 'straight') return;
            if (path.curveType === 'quadratic' && cps.length >= 1) {
              path.controlPoints[0] = roundPt({ x: cps[0].x + dx * 0.5, y: cps[0].y + dy * 0.5 });
            } else if (path.curveType === 'cubic' && cps.length >= 2) {
              const idx = isFrom ? 0 : 1;
              path.controlPoints[idx] = roundPt({ x: cps[idx].x + dx, y: cps[idx].y + dy });
            }
          });
        }
        scheduleSvgRender();
      } else if (dragState.kind === 'object') {
        dragState.moved = true;
        const obj = state.topology.objects.find((item) => item.id === dragState.id);
        if (obj) {
          obj.visualPos = clamped;
          const near = findNearestNode(clamped, 140 * getUnitScale(state.topology));
          if (near) obj.nodeId = near.id;
        }
        scheduleSvgRender();
      } else if (dragState.kind === 'rotate-central-ring') {
        dragState.moved = true;
        const angleRad = Math.atan2(clamped.y - dragState.cy, clamped.x - dragState.cx);
        let deg = normalizeAngleDeg((angleRad * 180) / Math.PI + 90);
        if (e.shiftKey) deg = normalizeAngleDeg(Math.round(deg / 15) * 15);
        applyLiveCentralRingRotation(deg);
      } else if (dragState.kind === 'control-point') {
        dragState.moved = true;
        const p = state.topology.paths.find((item) => item.id === dragState.pathId);
        if (p && p.controlPoints[dragState.cpIndex]) {
          p.controlPoints[dragState.cpIndex] = clamped;
          scheduleSvgRender();
        }
      } else if (dragState.kind === 'bend-path') {
        if (!dragState.moved && Math.hypot(e.clientX - dragState.startClientX, e.clientY - dragState.startClientY) < 6) {
          return;
        }
        dragState.moved = true;
        const p = state.topology.paths.find((item) => item.id === dragState.pathId);
        if (!p) return;
        const nm = buildNodeMap(state.topology.connectionPoints);
        const a = nm.get(p.fromNodeId);
        const b = nm.get(p.toNodeId);
        if (!a || !b) return;

        if (p.curveType === 'straight') {
          p.curveType = 'quadratic';
          p.isStraight = false;
          if (p.regionId !== 'central_base') p.blocksLineOfSight = true;
          p.controlPoints = [{ x: clamped.x, y: clamped.y }];
          removePathFromStraightPairs(state.topology, p.id);
        }

        if (p.curveType === 'quadratic') {
          const t = dragState.grabT || 0.5;
          const u = 1 - t;
          const denom = 2 * u * t;
          p.controlPoints[0] = roundPt({
            x: (clamped.x - u * u * a.visualPos.x - t * t * b.visualPos.x) / denom,
            y: (clamped.y - u * u * a.visualPos.y - t * t * b.visualPos.y) / denom
          });
        } else if (p.curveType === 'cubic' && p.controlPoints.length >= 2) {
          const dx = clamped.x - dragState.startMapPt.x;
          const dy = clamped.y - dragState.startMapPt.y;
          const origCps = dragState.origControlPoints;
          if (origCps && origCps.length >= 2) {
            const t = dragState.grabT || 0.5;
            const w0 = 1 - t;
            const w1 = t;
            p.controlPoints[0] = roundPt({ x: origCps[0].x + dx * w0 * 1.4, y: origCps[0].y + dy * w0 * 1.4 });
            p.controlPoints[1] = roundPt({ x: origCps[1].x + dx * w1 * 1.4, y: origCps[1].y + dy * w1 * 1.4 });
          }
        }
        scheduleSvgRender();
      }
    }
  });

  function endPointer(e) {
    if (panState && panState.pointerId === e.pointerId) panState = null;

    if (dragState && dragState.pointerId === e.pointerId) {
      const wasMoved = dragState.moved;
      const snapBefore = dragState.snapshotBefore;
      dragState = null;
      state.snapGuides = { x: null, y: null };
      if (wasMoved && snapBefore) {
        pushUndoSnapshot(snapBefore);
        scheduleAutoSave();
        renderAll();
      } else {
        renderSvg();
      }
    }
  }

  elViewport.addEventListener('pointerup', endPointer);
  elViewport.addEventListener('pointercancel', endPointer);

  // Atalhos de teclado
  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if (e.code === 'Space' && !typing) {
      e.preventDefault();
      spacePressed = true;
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      undo();
      return;
    }
    if (e.key === 'Escape') {
      if (state.svgStudioOpen) {
        closeSvgStudio();
        return;
      }
      if (state.connectFromNodeId || state.portalFromNodeId) {
        state.connectFromNodeId = null;
        state.portalFromNodeId = null;
      } else {
        state.selected = null;
      }
      state.snapGuides = { x: null, y: null };
      renderAll();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && state.selected) {
      e.preventDefault();
      deleteSelected();
      return;
    }
    if (typing) return;

    if (e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey && !e.altKey && state.selected && state.selected.kind === 'node') {
      const cp = state.topology.connectionPoints.find((n) => n.id === state.selected.id);
      if (cp) {
        e.preventDefault();
        setNodeIsConnectionPoint(cp.id, !(cp.isConnectionPoint !== false));
        return;
      }
    }

    if ((e.key === '[' || e.key === ']') && state.selected && state.selected.kind === 'path') {
      const p = state.topology.paths.find((item) => item.id === state.selected.id);
      if (p) {
        e.preventDefault();
        setPathIntermediateSteps(p.id, p.intermediateSteps + (e.key === ']' ? 1 : -1));
        return;
      }
    }

    const found = TOOLS.find((t) => t.key === e.key);
    if (found) {
      state.tool = found.id;
      state.connectFromNodeId = null;
      state.portalFromNodeId = null;
      state.snapGuides = { x: null, y: null };
      renderAll();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') spacePressed = false;
  });

  window.addEventListener('resize', () => applyCameraTransform());

  renderAll();
  requestAnimationFrame(fitToViewport);
})();
