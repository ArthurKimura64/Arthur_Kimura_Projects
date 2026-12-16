/**
 * ============================================================================
 * TOPOLOGIA, GEOMETRIA BÉZIER E MOTOR LÓGICO DO MAPA (topology.js)
 * ============================================================================
 * Módulo puro (sem DOM) exposto em `window.KodMapTopology`.
 * Modelo enxuto baseado em 4 conceitos simples:
 *   1. Casas (`connectionPoints`): P.C. oficial ou Casa Normal (inclui Spawn 1–20)
 *   2. Caminhos (`paths`): retas e curvas Bézier com casas intermediárias
 *   3. Portais (`portals`): ligação direta entre duas casas (entradas, saídas, teletransporte)
 *   4. Objetos (`objects`): marcadores interativos ligados a uma casa (itens, ações, NPCs)
 * ============================================================================
 */
(() => {
  'use strict';

  const NORMALIZED_MAX_DIM = 2000;
  const CIRCLE_KAPPA = 0.5522847498; // Constante exata para arcos de 90° em Bézier Cúbica

  const REGIONS_CATALOG = [
    { id: 'city', label: 'Cidade', nameKey: 'Terrain.City', terrainType: 'city', color: '#38bdf8', clockwiseNextRegionId: 'mountain', isDestructible: true },
    { id: 'mountain', label: 'Montanha', nameKey: 'Terrain.Mountain', terrainType: 'mountain', color: '#22c55e', clockwiseNextRegionId: 'landfill', isDestructible: true },
    { id: 'landfill', label: 'Lixão', nameKey: 'Terrain.Junkyard', terrainType: 'landfill', color: '#ef4444', clockwiseNextRegionId: 'desert', isDestructible: true },
    { id: 'desert', label: 'Deserto', nameKey: 'Terrain.Dessert', terrainType: 'desert', color: '#facc15', clockwiseNextRegionId: 'city', isDestructible: true },
    { id: 'central_base', label: 'Base Central', nameKey: 'Region.CentralBase', terrainType: 'central_base', color: '#06b6d4', clockwiseNextRegionId: null, isDestructible: false }
  ];

  const REGION_MAP = Object.fromEntries(REGIONS_CATALOG.map((r) => [r.id, r]));

  const OBJECT_KINDS = [
    { id: 'item', icon: '🎒', label: 'Item / Loot', color: '#fbbf24' },
    { id: 'action', icon: '⚡', label: 'Ação / Terminal', color: '#38bdf8' },
    { id: 'npc', icon: '🤖', label: 'NPC / Torreta / Robô', color: '#f87171' },
    { id: 'quest', icon: '📜', label: 'Contrato / Missão', color: '#34d399' },
    { id: 'other', icon: '📦', label: 'Outro Objeto', color: '#c084fc' }
  ];

  const OBJECT_KIND_MAP = Object.fromEntries(OBJECT_KINDS.map((k) => [k.id, k]));

  // ==========================================================================
  // UTILITÁRIOS GEOMÉTRICOS
  // ==========================================================================
  function getRegionColor(regionId) {
    return (REGION_MAP[regionId] && REGION_MAP[regionId].color) || '#94a3b8';
  }

  function getObjectKindInfo(kindId) {
    return OBJECT_KIND_MAP[kindId] || OBJECT_KINDS[0];
  }

  function lerpPt(a, b, t) {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  function roundPt(p) {
    return { x: Math.round(p.x), y: Math.round(p.y) };
  }

  function normalizeAngleDeg(deg) {
    const val = Number(deg) || 0;
    return ((Math.round(val) % 360) + 360) % 360;
  }

  function rotatePointAround(pt, cx, cy, deltaRad) {
    const cos = Math.cos(deltaRad);
    const sin = Math.sin(deltaRad);
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    return roundPt({
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos
    });
  }

  function getUnitScale(topology) {
    const w = (topology && topology.coordinateSpace && topology.coordinateSpace.width) || 2000;
    const h = (topology && topology.coordinateSpace && topology.coordinateSpace.height) || 1515;
    return Math.max(w, h) / 2000;
  }

  function buildNodeMap(cps) {
    return new Map(cps.map((n) => [n.id, n]));
  }

  function escapeXml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  const DEFAULT_SVG_STYLE = {
    enabled: true,
    backdrop: 'space', // 'space' | 'dark' | 'transparent'
    showTerrains: true,
    showRegionTitles: true,
    showCentralBase: true,
    showInteriorFrames: true,
    showObjectArt: true,
    showAccessLinks: true,
    showPortalLines: false
  };

  function normalizeSvgStyle(rawStyle) {
    const s = rawStyle && typeof rawStyle === 'object' ? rawStyle : {};
    const validBackdrops = new Set(['space', 'dark', 'transparent']);
    return {
      enabled: s.enabled !== undefined ? Boolean(s.enabled) : DEFAULT_SVG_STYLE.enabled,
      backdrop: validBackdrops.has(s.backdrop) ? s.backdrop : DEFAULT_SVG_STYLE.backdrop,
      showTerrains: s.showTerrains !== undefined ? Boolean(s.showTerrains) : DEFAULT_SVG_STYLE.showTerrains,
      showRegionTitles: s.showRegionTitles !== undefined ? Boolean(s.showRegionTitles) : DEFAULT_SVG_STYLE.showRegionTitles,
      showCentralBase: s.showCentralBase !== undefined ? Boolean(s.showCentralBase) : DEFAULT_SVG_STYLE.showCentralBase,
      showInteriorFrames: s.showInteriorFrames !== undefined ? Boolean(s.showInteriorFrames) : DEFAULT_SVG_STYLE.showInteriorFrames,
      showObjectArt: s.showObjectArt !== undefined ? Boolean(s.showObjectArt) : DEFAULT_SVG_STYLE.showObjectArt,
      showAccessLinks: s.showAccessLinks !== undefined ? Boolean(s.showAccessLinks) : DEFAULT_SVG_STYLE.showAccessLinks,
      showPortalLines: s.showPortalLines !== undefined ? Boolean(s.showPortalLines) : DEFAULT_SVG_STYLE.showPortalLines
    };
  }

  // ==========================================================================
  // CRIAÇÃO E NORMALIZAÇÃO DO SCHEMA (v3.0 + MIGRAÇÃO DE RASCUNHOS ANTIGOS)
  // ==========================================================================
  function createInitialTopology(width = 2000, height = 1515) {
    return {
      mapId: 'arena_padrao',
      version: '3.0',
      coordinateSpace: { width, height },
      svgStyle: normalizeSvgStyle(null),
      regions: REGIONS_CATALOG.map((r) => ({
        id: r.id,
        nameKey: r.nameKey,
        terrainType: r.terrainType,
        color: r.color,
        clockwiseNextRegionId: r.clockwiseNextRegionId,
        isDestructible: r.isDestructible
      })),
      centralRing: null, // { cx, cy, radius, rotationDeg } quando o anel da Base Central existir
      connectionPoints: [],
      paths: [],
      portals: [],
      objects: []
    };
  }

  function makeDefaultControlPoints(pA, pB, curveType) {
    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const offset = Math.max(len * 0.24, 24);

    if (curveType === 'quadratic') {
      return [roundPt({ x: (pA.x + pB.x) / 2 + nx * offset, y: (pA.y + pB.y) / 2 + ny * offset })];
    }
    if (curveType === 'cubic') {
      return [
        roundPt({ x: pA.x + dx * 0.33 + nx * offset, y: pA.y + dy * 0.33 + ny * offset }),
        roundPt({ x: pA.x + dx * 0.67 - nx * offset, y: pA.y + dy * 0.67 - ny * offset })
      ];
    }
    return [];
  }

  function normalizeTopology(raw) {
    const rawW = Number(raw && raw.coordinateSpace && raw.coordinateSpace.width) || 2000;
    const rawH = Number(raw && raw.coordinateSpace && raw.coordinateSpace.height) || 1515;
    const needsDownscale = Math.max(rawW, rawH) > 2600;
    const k = needsDownscale ? NORMALIZED_MAX_DIM / Math.max(rawW, rawH) : 1;
    const width = Math.round(rawW * k);
    const height = Math.round(rawH * k);
    const scalePt = (pt) => ({
      x: Math.round((Number(pt && pt.x) || 0) * k),
      y: Math.round((Number(pt && pt.y) || 0) * k)
    });

    const base = createInitialTopology(width, height);

    const cps = Array.isArray(raw && raw.connectionPoints)
      ? raw.connectionPoints.map((cp) => ({
        id: String(cp.id),
        label: cp.label || '',
        regionId: cp.regionId || 'city',
        isConnectionPoint: cp.isConnectionPoint !== false,
        spawnNumber:
          cp.spawnNumber !== undefined && cp.spawnNumber !== null && cp.spawnNumber !== ''
            ? Number(cp.spawnNumber)
            : null,
        isSpawnPoint: Boolean(
          cp.isSpawnPoint || (cp.spawnNumber !== undefined && cp.spawnNumber !== null && cp.spawnNumber !== '')
        ),
        visualPos: scalePt(cp.visualPos),
        straightThroughPairs: Array.isArray(cp.straightThroughPairs) ? cp.straightThroughPairs : []
      }))
      : [];

    const nm = buildNodeMap(cps);

    const paths = Array.isArray(raw && raw.paths)
      ? raw.paths.map((p) => {
        const steps =
          p.intermediateSteps !== undefined
            ? Math.max(0, Math.round(Number(p.intermediateSteps) || 0))
            : Math.max(0, Math.round((Number(p.lengthMeters) || 6) - 1));
        const lengthMeters = steps + 1;

        let curveType = p.curveType;
        let controlPoints = Array.isArray(p.controlPoints) ? p.controlPoints.map(scalePt) : null;

        if (!curveType) {
          const legacyWps = Array.isArray(p.waypoints) ? p.waypoints.map(scalePt) : [];
          if (p.isStraight === false || legacyWps.length > 0) {
            if (legacyWps.length >= 2) {
              curveType = 'cubic';
              controlPoints = [legacyWps[0], legacyWps[legacyWps.length - 1]];
            } else if (legacyWps.length === 1) {
              curveType = 'quadratic';
              controlPoints = [legacyWps[0]];
            } else {
              curveType = 'quadratic';
              const a = nm.get(String(p.fromNodeId));
              const b = nm.get(String(p.toNodeId));
              controlPoints = a && b ? makeDefaultControlPoints(a.visualPos, b.visualPos, 'quadratic') : [];
            }
          } else {
            curveType = 'straight';
            controlPoints = [];
          }
        }

        if (!controlPoints || curveType === 'straight') controlPoints = [];
        const isStraight = curveType === 'straight';

        return {
          id: String(p.id),
          regionId: p.regionId || 'city',
          fromNodeId: String(p.fromNodeId),
          toNodeId: String(p.toNodeId),
          intermediateSteps: steps,
          lengthMeters,
          curveType,
          isStraight,
          blocksLineOfSight: p.blocksLineOfSight !== undefined ? Boolean(p.blocksLineOfSight) : !isStraight,
          controlPoints
        };
      })
      : [];

    const portals = Array.isArray(raw && raw.portals)
      ? raw.portals
        .filter((ptl) => nm.has(String(ptl.fromNodeId)) && nm.has(String(ptl.toNodeId)))
        .map((ptl) => ({
          id: String(ptl.id),
          label: ptl.label || '',
          fromNodeId: String(ptl.fromNodeId),
          toNodeId: String(ptl.toNodeId),
          bidirectional: ptl.bidirectional !== false,
          costMeters: Math.max(0, Math.round(Number(ptl.costMeters !== undefined ? ptl.costMeters : 1))),
          requiresExplorationItem: Boolean(ptl.requiresExplorationItem),
          canBeLocked: Boolean(ptl.canBeLocked),
          interiorStyle: ptl.interiorStyle ? String(ptl.interiorStyle) : 'auto',
          accessCode: ptl.accessCode ? String(ptl.accessCode).slice(0, 3).toUpperCase() : ''
        }))
      : [];

    const objects = Array.isArray(raw && raw.objects)
      ? raw.objects.map((obj) => ({
        id: String(obj.id),
        name: obj.name || 'Objeto',
        icon: obj.icon || '🎒',
        kind: OBJECT_KIND_MAP[obj.kind] ? obj.kind : 'item',
        art: obj.art ? String(obj.art) : 'auto',
        artScale: Math.max(0.5, Math.min(2.2, Number(obj.artScale) || 1)),
        artRotation: Math.max(-180, Math.min(180, Math.round(Number(obj.artRotation) || 0))),
        regionId: obj.regionId || 'city',
        nodeId: obj.nodeId && nm.has(String(obj.nodeId)) ? String(obj.nodeId) : null,
        canBeDestroyed: Boolean(obj.canBeDestroyed),
        visualPos: scalePt(obj.visualPos)
      }))
      : [];

    // Reconstrução ou leitura de centralRing
    let centralRing = null;
    if (raw && raw.centralRing && typeof raw.centralRing === 'object') {
      centralRing = {
        cx: Math.round((Number(raw.centralRing.cx) || 0) * k),
        cy: Math.round((Number(raw.centralRing.cy) || 0) * k),
        radius: Math.max(40, Math.round((Number(raw.centralRing.radius) || 165) * k)),
        rotationDeg: normalizeAngleDeg(raw.centralRing.rotationDeg || 0)
      };
    }

    // Migração suave se o usuário importar um JSON antigo (v2.x) com `explorationSites`
    if (Array.isArray(raw && raw.explorationSites) && raw.explorationSites.length > 0 && objects.length === 0) {
      raw.explorationSites.forEach((s) => {
        const pos = scalePt(s.visualPos);
        if (s.id === 'base_central' && !centralRing) {
          const northNode = nm.get('ring_bc_norte');
          const inferredR = northNode
            ? Math.max(40, Math.round(Math.hypot(northNode.visualPos.x - pos.x, northNode.visualPos.y - pos.y)))
            : Math.round(165 * k);
          centralRing = {
            cx: pos.x,
            cy: pos.y,
            radius: inferredR,
            rotationDeg: normalizeAngleDeg(s.ringRotationDeg || 0)
          };
        }

        const entIds = Array.isArray(s.entranceNodeIds)
          ? s.entranceNodeIds.map(String).filter((id) => nm.has(id))
          : s.entranceNodeId && nm.has(String(s.entranceNodeId))
            ? [String(s.entranceNodeId)]
            : [];

        // Se tinha casas internas antigas (`interiorSpots`), converte-as em casas normais + portais!
        const oldSpots = Array.isArray(s.interiorSpots) ? s.interiorSpots : [];
        if (oldSpots.length > 0) {
          const createdSpotIds = [];
          oldSpots.forEach((sp, idx) => {
            const newId = String(sp.id || `${s.id}_casa_${idx + 1}`);
            if (!nm.has(newId)) {
              const newCp = {
                id: newId,
                label: sp.label || '',
                regionId: s.regionId || 'city',
                isConnectionPoint: false,
                spawnNumber: null,
                isSpawnPoint: false,
                visualPos: scalePt(sp.visualPos),
                straightThroughPairs: []
              };
              cps.push(newCp);
              nm.set(newId, newCp);
            }
            createdSpotIds.push(newId);

            if (sp.role && sp.role !== 'stand') {
              const kind = sp.role === 'item' ? 'item' : 'action';
              objects.push({
                id: `obj_${newId}`,
                name: sp.label || s.name || 'Objeto',
                icon: s.icon || (kind === 'item' ? '🎒' : '⚡'),
                kind,
                regionId: s.regionId || 'city',
                nodeId: newId,
                canBeDestroyed: Boolean(s.canBeDestroyed),
                visualPos: scalePt(sp.visualPos)
              });
            }
          });

          // Liga cada entrada antiga à primeira casa interna via Portal
          if (createdSpotIds.length > 0) {
            entIds.forEach((eid, idx) => {
              portals.push({
                id: `portal_${s.id}_${idx + 1}`,
                label: s.name || '',
                fromNodeId: eid,
                toNodeId: createdSpotIds[0],
                bidirectional: true,
                costMeters: 1,
                requiresExplorationItem: Boolean(s.requiresExplorationItem),
                canBeLocked: Boolean(s.canBeLocked)
              });
            });
          }
        } else {
          // Converte o marcador antigo em um Objeto simples ligado à casa de acesso
          objects.push({
            id: `obj_${String(s.id)}`,
            name: s.name || 'Objeto',
            icon: s.icon || '🏛️',
            kind: s.kind === 'special_point' ? 'npc' : 'action',
            regionId: s.regionId || 'city',
            nodeId: entIds[0] || null,
            canBeDestroyed: Boolean(s.canBeDestroyed),
            visualPos: pos
          });
        }
      });
    }

    return {
      ...base,
      mapId: (raw && raw.mapId) || base.mapId,
      version: '3.0',
      svgStyle: normalizeSvgStyle(raw && raw.svgStyle),
      regions: Array.isArray(raw && raw.regions) && raw.regions.length > 0 ? raw.regions : base.regions,
      centralRing,
      connectionPoints: cps,
      paths,
      portals,
      objects
    };
  }

  // ==========================================================================
  // CURVAS BÉZIER E AMOSTRAGEM UNIFORME DE CASAS
  // ==========================================================================
  function evalPathCurve(path, nodeMap, t) {
    const aNode = nodeMap.get(path.fromNodeId);
    const bNode = nodeMap.get(path.toNodeId);
    if (!aNode || !bNode) return { x: 0, y: 0 };
    const p0 = aNode.visualPos;
    const p3 = bNode.visualPos;
    const cps = path.controlPoints || [];

    if (path.curveType === 'quadratic' && cps.length >= 1) {
      const p1 = cps[0];
      const u = 1 - t;
      return {
        x: u * u * p0.x + 2 * u * t * p1.x + t * t * p3.x,
        y: u * u * p0.y + 2 * u * t * p1.y + t * t * p3.y
      };
    }
    if (path.curveType === 'cubic' && cps.length >= 2) {
      const p1 = cps[0];
      const p2 = cps[1];
      const u = 1 - t;
      const u2 = u * u;
      const t2 = t * t;
      return {
        x: u2 * u * p0.x + 3 * u2 * t * p1.x + 3 * u * t2 * p2.x + t2 * t * p3.x,
        y: u2 * u * p0.y + 3 * u2 * t * p1.y + 3 * u * t2 * p2.y + t2 * t * p3.y
      };
    }
    return lerpPt(p0, p3, t);
  }

  function findNearestTOnPath(path, nodeMap, targetPt) {
    let bestT = 0.5;
    let bestDist = Infinity;
    const SAMPLES = 40;
    for (let i = 1; i < SAMPLES; i++) {
      const t = i / SAMPLES;
      const pt = evalPathCurve(path, nodeMap, t);
      const d = Math.hypot(pt.x - targetPt.x, pt.y - targetPt.y);
      if (d < bestDist) { bestDist = d; bestT = t; }
    }
    return Math.max(0.22, Math.min(0.78, bestT));
  }

  function buildPathSvgD(path, nodeMap) {
    const aNode = nodeMap.get(path.fromNodeId);
    const bNode = nodeMap.get(path.toNodeId);
    if (!aNode || !bNode) return '';
    const p0 = aNode.visualPos;
    const p3 = bNode.visualPos;
    const cps = path.controlPoints || [];

    if (path.curveType === 'quadratic' && cps.length >= 1) {
      return `M ${p0.x} ${p0.y} Q ${cps[0].x} ${cps[0].y} ${p3.x} ${p3.y}`;
    }
    if (path.curveType === 'cubic' && cps.length >= 2) {
      return `M ${p0.x} ${p0.y} C ${cps[0].x} ${cps[0].y} ${cps[1].x} ${cps[1].y} ${p3.x} ${p3.y}`;
    }
    return `M ${p0.x} ${p0.y} L ${p3.x} ${p3.y}`;
  }

  function sampleUniformStepDots(path, nodeMap) {
    const steps = Math.max(0, Math.round(Number(path.intermediateSteps) || 0));
    if (steps <= 0) return [];
    const totalIntervals = steps + 1;

    if (path.curveType === 'straight' || !path.controlPoints || path.controlPoints.length === 0) {
      const dots = [];
      for (let m = 1; m <= steps; m++) {
        const t = m / totalIntervals;
        const pt = evalPathCurve(path, nodeMap, t);
        dots.push({ meter: m, t, x: pt.x, y: pt.y });
      }
      return dots;
    }

    const SAMPLES = 100;
    const lut = [{ t: 0, len: 0, pt: evalPathCurve(path, nodeMap, 0) }];
    let accLen = 0;
    for (let i = 1; i <= SAMPLES; i++) {
      const t = i / SAMPLES;
      const pt = evalPathCurve(path, nodeMap, t);
      const prev = lut[i - 1].pt;
      accLen += Math.hypot(pt.x - prev.x, pt.y - prev.y);
      lut.push({ t, len: accLen, pt });
    }
    if (accLen < 0.01) return [];

    const dots = [];
    for (let m = 1; m <= steps; m++) {
      const targetLen = (m / totalIntervals) * accLen;
      let lo = 0;
      let hi = SAMPLES;
      while (lo < hi - 1) {
        const mid = (lo + hi) >> 1;
        if (lut[mid].len < targetLen) lo = mid;
        else hi = mid;
      }
      const a = lut[lo];
      const b = lut[hi];
      const span = b.len - a.len;
      const f = span > 0 ? (targetLen - a.len) / span : 0;
      dots.push({
        meter: m,
        t: a.t + (b.t - a.t) * f,
        x: a.pt.x + (b.pt.x - a.pt.x) * f,
        y: a.pt.y + (b.pt.y - a.pt.y) * f
      });
    }
    return dots;
  }

  function removePathFromStraightPairs(topo, pathId) {
    topo.connectionPoints.forEach((n) => {
      if (!Array.isArray(n.straightThroughPairs)) return;
      n.straightThroughPairs = n.straightThroughPairs.filter(([a, b]) => a !== pathId && b !== pathId);
    });
  }

  function hasStraightPair(node, aId, bId) {
    if (!node || !Array.isArray(node.straightThroughPairs)) return false;
    return node.straightThroughPairs.some(([a, b]) => (a === aId && b === bId) || (a === bId && b === aId));
  }

  // ==========================================================================
  // SUBDIVISÃO DE CAMINHOS (DE CASTELJAU) E FUSÃO
  // ==========================================================================
  function splitPathAtStepInPlace(
    topo,
    pathId,
    meterIndex,
    { markAsConnectionPoint = true, spawnNumber = null } = {}
  ) {
    const pathIdx = topo.paths.findIndex((p) => p.id === pathId);
    if (pathIdx < 0) return null;
    const orig = topo.paths[pathIdx];
    const nm = buildNodeMap(topo.connectionPoints);
    const fromNode = nm.get(orig.fromNodeId);
    const toNode = nm.get(orig.toNodeId);
    if (!fromNode || !toNode) return null;

    const dots = sampleUniformStepDots(orig, nm);
    const dot = dots.find((d) => d.meter === meterIndex);
    if (!dot) return null;

    const t = dot.t;
    const p0 = fromNode.visualPos;
    const pEnd = toNode.visualPos;
    const cps = orig.controlPoints || [];

    let midPos = roundPt({ x: dot.x, y: dot.y });
    let leftCps = [];
    let rightCps = [];

    if (orig.curveType === 'quadratic' && cps.length >= 1) {
      const q0 = lerpPt(p0, cps[0], t);
      const q1 = lerpPt(cps[0], pEnd, t);
      midPos = roundPt(lerpPt(q0, q1, t));
      leftCps = [roundPt(q0)];
      rightCps = [roundPt(q1)];
    } else if (orig.curveType === 'cubic' && cps.length >= 2) {
      const q0 = lerpPt(p0, cps[0], t);
      const q1 = lerpPt(cps[0], cps[1], t);
      const q2 = lerpPt(cps[1], pEnd, t);
      const r0 = lerpPt(q0, q1, t);
      const r1 = lerpPt(q1, q2, t);
      midPos = roundPt(lerpPt(r0, r1, t));
      leftCps = [roundPt(q0), roundPt(r0)];
      rightCps = [roundPt(r1), roundPt(q2)];
    }

    const prefix = markAsConnectionPoint ? 'pc' : spawnNumber !== null ? 'spawn' : 'casa';
    let nodeNum = topo.connectionPoints.length + 1;
    let newNodeId = `${prefix}_${orig.regionId}_${String(nodeNum).padStart(2, '0')}`;
    while (nm.has(newNodeId)) {
      nodeNum++;
      newNodeId = `${prefix}_${orig.regionId}_${String(nodeNum).padStart(2, '0')}`;
    }

    const existingPathIds = new Set(topo.paths.map((p) => p.id));
    const makeUniquePathId = (baseName) => {
      let cand = baseName;
      let sfx = 2;
      while (existingPathIds.has(cand)) cand = `${baseName}_${sfx++}`;
      existingPathIds.add(cand);
      return cand;
    };

    const leftId = makeUniquePathId(`${orig.id}_a`);
    const rightId = makeUniquePathId(`${orig.id}_b`);
    const leftSteps = Math.max(0, meterIndex - 1);
    const rightSteps = Math.max(0, orig.intermediateSteps - meterIndex);
    const cleanSpawn = spawnNumber !== null && spawnNumber !== '' ? Number(spawnNumber) : null;

    const newNode = {
      id: newNodeId,
      label: '',
      regionId: orig.regionId,
      isConnectionPoint: markAsConnectionPoint,
      spawnNumber: cleanSpawn,
      isSpawnPoint: cleanSpawn !== null,
      visualPos: midPos,
      straightThroughPairs: orig.isStraight || !markAsConnectionPoint ? [[leftId, rightId]] : []
    };

    const leftPath = {
      id: leftId,
      regionId: orig.regionId,
      fromNodeId: orig.fromNodeId,
      toNodeId: newNodeId,
      intermediateSteps: leftSteps,
      lengthMeters: leftSteps + 1,
      curveType: orig.curveType,
      isStraight: orig.isStraight,
      blocksLineOfSight: orig.blocksLineOfSight,
      controlPoints: leftCps
    };

    const rightPath = {
      id: rightId,
      regionId: orig.regionId,
      fromNodeId: newNodeId,
      toNodeId: orig.toNodeId,
      intermediateSteps: rightSteps,
      lengthMeters: rightSteps + 1,
      curveType: orig.curveType,
      isStraight: orig.isStraight,
      blocksLineOfSight: orig.blocksLineOfSight,
      controlPoints: rightCps
    };

    fromNode.straightThroughPairs = fromNode.straightThroughPairs.map(([a, b]) => [
      a === orig.id ? leftId : a,
      b === orig.id ? leftId : b
    ]);
    toNode.straightThroughPairs = toNode.straightThroughPairs.map(([a, b]) => [
      a === orig.id ? rightId : a,
      b === orig.id ? rightId : b
    ]);

    topo.connectionPoints.push(newNode);
    topo.paths.splice(pathIdx, 1, leftPath, rightPath);
    return newNodeId;
  }

  function mergePathsAtNodeInPlace(topo, nodeId) {
    const incident = topo.paths.filter((p) => p.fromNodeId === nodeId || p.toNodeId === nodeId);
    if (incident.length !== 2) return null;
    const [p1, p2] = incident;
    const endA = p1.fromNodeId === nodeId ? p1.toNodeId : p1.fromNodeId;
    const endB = p2.fromNodeId === nodeId ? p2.toNodeId : p2.fromNodeId;
    if (endA === endB) return null;

    const dup = topo.paths.find(
      (p) => p.id !== p1.id && p.id !== p2.id &&
        ((p.fromNodeId === endA && p.toNodeId === endB) || (p.fromNodeId === endB && p.toNodeId === endA))
    );
    if (dup) return null;

    const nm = buildNodeMap(topo.connectionPoints);
    const midNode = nm.get(nodeId);
    const nodeA = nm.get(endA);
    const nodeB = nm.get(endB);
    if (!midNode || !nodeA || !nodeB) return null;

    const totalSteps = p1.intermediateSteps + p2.intermediateSteps + 1;
    const bothStraight = p1.isStraight && p2.isStraight && hasStraightPair(midNode, p1.id, p2.id);
    const mergedId = p1.id;

    const mergedPath = {
      id: mergedId,
      regionId: p1.regionId,
      fromNodeId: endA,
      toNodeId: endB,
      intermediateSteps: totalSteps,
      lengthMeters: totalSteps + 1,
      curveType: bothStraight ? 'straight' : 'quadratic',
      isStraight: bothStraight,
      blocksLineOfSight: p1.blocksLineOfSight && p2.blocksLineOfSight,
      controlPoints: bothStraight
        ? []
        : [roundPt({
          x: 2 * midNode.visualPos.x - 0.5 * (nodeA.visualPos.x + nodeB.visualPos.x),
          y: 2 * midNode.visualPos.y - 0.5 * (nodeA.visualPos.y + nodeB.visualPos.y)
        })]
    };

    nodeA.straightThroughPairs = nodeA.straightThroughPairs
      .map(([a, b]) => [a === p1.id || a === p2.id ? mergedId : a, b === p1.id || b === p2.id ? mergedId : b])
      .filter(([a, b]) => bothStraight || (a !== mergedId && b !== mergedId));
    nodeB.straightThroughPairs = nodeB.straightThroughPairs
      .map(([a, b]) => [a === p1.id || a === p2.id ? mergedId : a, b === p1.id || b === p2.id ? mergedId : b])
      .filter(([a, b]) => bothStraight || (a !== mergedId && b !== mergedId));

    topo.paths = topo.paths.filter((p) => p.id !== p1.id && p.id !== p2.id);
    topo.paths.push(mergedPath);
    topo.connectionPoints = topo.connectionPoints.filter((n) => n.id !== nodeId);
    topo.portals = topo.portals.filter((ptl) => ptl.fromNodeId !== nodeId && ptl.toNodeId !== nodeId);
    topo.objects.forEach((obj) => { if (obj.nodeId === nodeId) obj.nodeId = null; });
    return mergedId;
  }

  // ==========================================================================
  // ANEL DA BASE CENTRAL COM ROTAÇÃO LIVRE (0°–359°)
  // ==========================================================================
  const RING_NODE_IDS = ['ring_bc_norte', 'ring_bc_leste', 'ring_bc_sul', 'ring_bc_oeste'];
  const RING_PATH_IDS = ['path_bc_ne', 'path_bc_es', 'path_bc_sw', 'path_bc_wn'];

  function computeRotatedCircleRing(cx, cy, R, rotationDeg = 0) {
    const k = R * CIRCLE_KAPPA;
    const baseRad = ((normalizeAngleDeg(rotationDeg) - 90) * Math.PI) / 180;
    const angles = [0, 1, 2, 3].map((i) => baseRad + (i * Math.PI) / 2);

    const pts = angles.map((ang) =>
      roundPt({
        x: cx + R * Math.cos(ang),
        y: cy + R * Math.sin(ang)
      })
    );

    const arcs = angles.map((ang1, idx) => {
      const nextIdx = (idx + 1) % 4;
      const ang2 = angles[nextIdx];
      const p0 = pts[idx];
      const p3 = pts[nextIdx];
      const c1 = roundPt({
        x: p0.x - k * Math.sin(ang1),
        y: p0.y + k * Math.cos(ang1)
      });
      const c2 = roundPt({
        x: p3.x + k * Math.sin(ang2),
        y: p3.y - k * Math.cos(ang2)
      });
      return {
        id: RING_PATH_IDS[idx],
        fromNodeId: RING_NODE_IDS[idx],
        toNodeId: RING_NODE_IDS[nextIdx],
        controlPoints: [c1, c2]
      };
    });

    const positions = Object.fromEntries(RING_NODE_IDS.map((id, i) => [id, pts[i]]));
    return { positions, arcs };
  }

  function generateCentralBaseRingInPlace(topo, { cx, cy, ringRadius, stepsPerArc, rotationDeg = 0 }) {
    const R = Math.max(40, Math.round(ringRadius));
    const steps = Math.max(0, Math.min(20, Math.round(stepsPerArc)));
    const rot = normalizeAngleDeg(rotationDeg);
    const { positions, arcs } = computeRotatedCircleRing(cx, cy, R, rot);

    RING_NODE_IDS.forEach((nid) => {
      const existing = topo.connectionPoints.find((n) => n.id === nid);
      if (existing) {
        existing.visualPos = positions[nid];
        existing.regionId = 'central_base';
        existing.isConnectionPoint = false;
      } else {
        topo.connectionPoints.push({
          id: nid,
          label: '',
          regionId: 'central_base',
          isConnectionPoint: false,
          spawnNumber: null,
          isSpawnPoint: false,
          visualPos: positions[nid],
          straightThroughPairs: []
        });
      }
    });

    arcs.forEach((def) => {
      const existing = topo.paths.find((p) => p.id === def.id);
      const nextObj = {
        id: def.id,
        regionId: 'central_base',
        fromNodeId: def.fromNodeId,
        toNodeId: def.toNodeId,
        intermediateSteps: steps,
        lengthMeters: steps + 1,
        curveType: 'cubic',
        isStraight: false,
        blocksLineOfSight: false,
        controlPoints: def.controlPoints
      };
      if (existing) Object.assign(existing, nextObj);
      else topo.paths.push(nextObj);
    });

    topo.centralRing = { cx: Math.round(cx), cy: Math.round(cy), radius: R, rotationDeg: rot };
  }

  function rotateCentralBaseRingInPlace(topo, nextRotationDeg) {
    const hasAll4Nodes = RING_NODE_IDS.every((id) => topo.connectionPoints.some((n) => n.id === id));
    const hasAll4Arcs = RING_PATH_IDS.every((id) => topo.paths.some((p) => p.id === id));
    if (!hasAll4Nodes && !topo.centralRing) return false;

    const northNode = topo.connectionPoints.find((n) => n.id === 'ring_bc_norte');
    const southNode = topo.connectionPoints.find((n) => n.id === 'ring_bc_sul');

    let cx = topo.centralRing ? topo.centralRing.cx : 1000;
    let cy = topo.centralRing ? topo.centralRing.cy : 755;
    let R = topo.centralRing ? topo.centralRing.radius : 165;

    if (!topo.centralRing && northNode && southNode) {
      cx = Math.round((northNode.visualPos.x + southNode.visualPos.x) / 2);
      cy = Math.round((northNode.visualPos.y + southNode.visualPos.y) / 2);
      R = Math.max(40, Math.round(Math.hypot(northNode.visualPos.x - cx, northNode.visualPos.y - cy)));
    }

    const prevRot = topo.centralRing ? normalizeAngleDeg(topo.centralRing.rotationDeg) : 0;
    const nextRot = normalizeAngleDeg(nextRotationDeg);

    if (hasAll4Nodes && hasAll4Arcs) {
      const { positions, arcs } = computeRotatedCircleRing(cx, cy, R, nextRot);
      RING_NODE_IDS.forEach((nid) => {
        const n = topo.connectionPoints.find((item) => item.id === nid);
        if (n) n.visualPos = positions[nid];
      });
      arcs.forEach((def) => {
        const p = topo.paths.find((item) => item.id === def.id);
        if (p) {
          p.curveType = 'cubic';
          p.isStraight = false;
          p.controlPoints = def.controlPoints;
        }
      });
    } else {
      const deltaRad = ((nextRot - prevRot) * Math.PI) / 180;
      if (Math.abs(deltaRad) > 0.0001) {
        const centralIds = new Set();
        topo.connectionPoints.forEach((n) => {
          if (n.regionId === 'central_base') {
            n.visualPos = rotatePointAround(n.visualPos, cx, cy, deltaRad);
            centralIds.add(n.id);
          }
        });
        topo.paths.forEach((p) => {
          if (centralIds.has(p.fromNodeId) && centralIds.has(p.toNodeId) && Array.isArray(p.controlPoints)) {
            p.controlPoints = p.controlPoints.map((cp) => rotatePointAround(cp, cx, cy, deltaRad));
          }
        });
      }
    }

    topo.centralRing = { cx, cy, radius: R, rotationDeg: nextRot };
    return true;
  }

  // ==========================================================================
  // DETECÇÃO DE LINHAS RETAS E COMPILAÇÃO DO GRAFO DE CASAS
  // ==========================================================================
  function getStraightDirectionVector(path, nodeId, nodeMap) {
    if (!path.isStraight) return null;
    const a = nodeMap.get(path.fromNodeId);
    const b = nodeMap.get(path.toNodeId);
    if (!a || !b) return null;
    const from = path.fromNodeId === nodeId ? a.visualPos : b.visualPos;
    const to = path.fromNodeId === nodeId ? b.visualPos : a.visualPos;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    return len < 0.001 ? null : { x: dx / len, y: dy / len };
  }

  function detectStraightPairsForNode(nodeId, paths, nodeMap, maxAngleDeg = 18) {
    const incident = paths.filter((p) => p.isStraight && (p.fromNodeId === nodeId || p.toNodeId === nodeId));
    if (incident.length < 2) return [];
    const cosThreshold = -Math.cos((maxAngleDeg * Math.PI) / 180);
    const pairs = [];
    for (let i = 0; i < incident.length; i++) {
      const v1 = getStraightDirectionVector(incident[i], nodeId, nodeMap);
      if (!v1) continue;
      for (let j = i + 1; j < incident.length; j++) {
        const v2 = getStraightDirectionVector(incident[j], nodeId, nodeMap);
        if (!v2) continue;
        if (v1.x * v2.x + v1.y * v2.y <= cosThreshold) {
          pairs.push([incident[i].id, incident[j].id]);
        }
      }
    }
    return pairs;
  }

  function buildCompiledTileGraph(topology) {
    const nodeMap = buildNodeMap(topology.connectionPoints);
    const tiles = [];
    const tileById = new Map();
    const edges = [];

    const objectsByNodeId = new Map();
    topology.objects.forEach((obj) => {
      if (!obj.nodeId) return;
      if (!objectsByNodeId.has(obj.nodeId)) objectsByNodeId.set(obj.nodeId, []);
      objectsByNodeId.get(obj.nodeId).push(obj.id);
    });

    const addEdge = (a, b, meta) => {
      edges.push({ from: a, to: b, ...meta });
      if (!tileById.get(a).neighbors.includes(b)) tileById.get(a).neighbors.push(b);
      if (!tileById.get(b).neighbors.includes(a)) tileById.get(b).neighbors.push(a);
    };

    topology.connectionPoints.forEach((cp) => {
      const tile = {
        id: cp.id,
        x: cp.visualPos.x,
        y: cp.visualPos.y,
        regionId: cp.regionId,
        isConnectionPoint: cp.isConnectionPoint !== false,
        spawnNumber: cp.spawnNumber ?? null,
        isSpawnPoint: cp.spawnNumber !== null && cp.spawnNumber !== undefined,
        pathId: null,
        meterIndex: null,
        objectIds: objectsByNodeId.get(cp.id) || [],
        neighbors: []
      };
      tiles.push(tile);
      tileById.set(tile.id, tile);
    });

    topology.paths.forEach((p) => {
      if (!tileById.has(p.fromNodeId) || !tileById.has(p.toNodeId)) return;
      const dots = sampleUniformStepDots(p, nodeMap);
      let prevTileId = p.fromNodeId;
      const edgeMeta = {
        type: 'path',
        meters: 1,
        pathId: p.id,
        isStraight: p.isStraight,
        blocksLineOfSight: Boolean(p.blocksLineOfSight)
      };

      dots.forEach((dot) => {
        const tid = `${p.id}:m${dot.meter}`;
        const tile = {
          id: tid,
          x: Math.round(dot.x),
          y: Math.round(dot.y),
          regionId: p.regionId,
          isConnectionPoint: false,
          spawnNumber: null,
          isSpawnPoint: false,
          pathId: p.id,
          meterIndex: dot.meter,
          objectIds: [],
          neighbors: []
        };
        tiles.push(tile);
        tileById.set(tid, tile);
        addEdge(prevTileId, tid, edgeMeta);
        prevTileId = tid;
      });

      addEdge(prevTileId, p.toNodeId, edgeMeta);
    });

    // Portais (ligação direta entre duas casas)
    topology.portals.forEach((ptl) => {
      if (!tileById.has(ptl.fromNodeId) || !tileById.has(ptl.toNodeId)) return;
      const cost = Math.max(0, Number(ptl.costMeters) || 0);
      edges.push({
        from: ptl.fromNodeId,
        to: ptl.toNodeId,
        type: 'portal',
        portalId: ptl.id,
        label: ptl.label || '',
        meters: cost,
        bidirectional: ptl.bidirectional !== false,
        requiresExplorationItem: Boolean(ptl.requiresExplorationItem),
        canBeLocked: Boolean(ptl.canBeLocked)
      });
      if (!tileById.get(ptl.fromNodeId).neighbors.includes(ptl.toNodeId)) {
        tileById.get(ptl.fromNodeId).neighbors.push(ptl.toNodeId);
      }
      if (ptl.bidirectional !== false && !tileById.get(ptl.toNodeId).neighbors.includes(ptl.fromNodeId)) {
        tileById.get(ptl.toNodeId).neighbors.push(ptl.fromNodeId);
      }
    });

    return {
      tiles,
      edges,
      portals: topology.portals.map((p) => ({ ...p })),
      objects: topology.objects.map((o) => ({ ...o, visualPos: { ...o.visualPos } }))
    };
  }

  // ==========================================================================
  // MOTOR LÓGICO (MOVIMENTO COM PORTAIS, LINHA DE VISÃO E ÁREA 1/2)
  // ==========================================================================
  function computeShortestNodeDistancesFromPos(topology, origin) {
    const dist = new Map();
    const visited = new Set();
    const adj = new Map();
    topology.connectionPoints.forEach((n) => adj.set(n.id, []));

    topology.paths.forEach((p) => {
      const w = Math.max(1, Number(p.lengthMeters) || 1);
      if (adj.has(p.fromNodeId)) adj.get(p.fromNodeId).push({ to: p.toNodeId, weight: w });
      if (adj.has(p.toNodeId)) adj.get(p.toNodeId).push({ to: p.fromNodeId, weight: w });
    });

    // Portais também conectam casas no movimento!
    topology.portals.forEach((ptl) => {
      const w = Math.max(0, Number(ptl.costMeters) || 0);
      if (adj.has(ptl.fromNodeId)) adj.get(ptl.fromNodeId).push({ to: ptl.toNodeId, weight: w });
      if (ptl.bidirectional !== false && adj.has(ptl.toNodeId)) {
        adj.get(ptl.toNodeId).push({ to: ptl.fromNodeId, weight: w });
      }
    });

    if (origin.type === 'node') {
      if (!adj.has(origin.id)) return dist;
      dist.set(origin.id, 0);
    } else if (origin.type === 'dot') {
      const p = topology.paths.find((item) => item.id === origin.pathId);
      if (!p) return dist;
      dist.set(p.fromNodeId, origin.meter);
      dist.set(p.toNodeId, p.lengthMeters - origin.meter);
    }

    while (visited.size < adj.size) {
      let bestId = null;
      let bestD = Infinity;
      for (const [id, d] of dist.entries()) {
        if (!visited.has(id) && d < bestD) { bestD = d; bestId = id; }
      }
      if (bestId === null) break;
      visited.add(bestId);
      for (const edge of adj.get(bestId) || []) {
        const alt = bestD + edge.weight;
        if (alt < (dist.get(edge.to) ?? Infinity)) dist.set(edge.to, alt);
      }
    }
    return dist;
  }

  function computeReachableFromPos(topology, origin, maxMeters) {
    const nodeDists = computeShortestNodeDistancesFromPos(topology, origin);
    const reachableNodes = new Map();
    const reachableDots = new Map();

    for (const [id, d] of nodeDists.entries()) {
      if (d <= maxMeters) reachableNodes.set(id, d);
    }

    topology.paths.forEach((p) => {
      const dFrom = nodeDists.get(p.fromNodeId);
      const dTo = nodeDists.get(p.toNodeId);
      const L = Math.max(1, Number(p.lengthMeters) || 1);
      for (let m = 1; m < L; m++) {
        let best = Math.min(
          dFrom !== undefined ? dFrom + m : Infinity,
          dTo !== undefined ? dTo + (L - m) : Infinity
        );
        if (origin.type === 'dot' && origin.pathId === p.id) {
          best = Math.min(best, Math.abs(m - origin.meter));
        }
        if (best <= maxMeters) reachableDots.set(`${p.id}:${m}`, best);
      }
    });

    return { reachableNodes, reachableDots };
  }

  function computeLineOfSightFromPos(topology, origin, minM, maxM, ignorePC) {
    const hitNodes = new Map();
    const hitDots = new Map();
    const hitPathIds = new Set();

    if (ignorePC) {
      const { reachableNodes, reachableDots } = computeReachableFromPos(topology, origin, maxM);
      for (const [id, d] of reachableNodes.entries()) {
        if (d >= minM && d <= maxM) hitNodes.set(id, { distance: d });
      }
      for (const [k, d] of reachableDots.entries()) {
        if (d >= minM && d <= maxM) {
          hitDots.set(k, { distance: d });
          hitPathIds.add(k.split(':')[0]);
        }
      }
      return { hitNodes, hitDots, hitPathIds };
    }

    const nodeMap = buildNodeMap(topology.connectionPoints);

    const traceRayFromNode = (startPath, fromNodeId, initialDist, visitedPathSet) => {
      const queue = [{ currPath: startPath, currFrom: fromNodeId, distSoFar: initialDist, seen: new Set(visitedPathSet) }];

      while (queue.length > 0) {
        const { currPath, currFrom, distSoFar, seen } = queue.shift();
        if (!currPath || seen.has(currPath.id) || distSoFar >= maxM) continue;
        seen.add(currPath.id);

        const L = Math.max(1, Number(currPath.lengthMeters) || 1);
        const isFwd = currPath.fromNodeId === currFrom;
        const nextNodeId = isFwd ? currPath.toNodeId : currPath.fromNodeId;

        for (let step = 1; step < L; step++) {
          const d = distSoFar + step;
          if (d > maxM) break;
          if (d >= minM) {
            const meter = isFwd ? step : L - step;
            const key = `${currPath.id}:${meter}`;
            if (!hitDots.has(key) || d < hitDots.get(key).distance) hitDots.set(key, { distance: d });
            hitPathIds.add(currPath.id);
          }
        }

        const endDist = distSoFar + L;
        if (endDist <= maxM && endDist >= minM) {
          if (!hitNodes.has(nextNodeId) || endDist < hitNodes.get(nextNodeId).distance) {
            hitNodes.set(nextNodeId, { distance: endDist });
          }
          hitPathIds.add(currPath.id);
        }

        if (endDist >= maxM) continue;
        const nextNode = nodeMap.get(nextNodeId);
        if (!nextNode) continue;

        // Caso A: Casa Normal (não-P.C.)
        if (nextNode.isConnectionPoint === false) {
          const incidentAtNext = topology.paths.filter(
            (cand) => cand.fromNodeId === nextNodeId || cand.toNodeId === nextNodeId
          );
          const isPassThroughNormal = incidentAtNext.length === 2;
          const nextCandidates = incidentAtNext.filter((cand) => {
            if (cand.id === currPath.id || seen.has(cand.id)) return false;
            if (isPassThroughNormal) return true;
            if (hasStraightPair(nextNode, currPath.id, cand.id)) return true;
            return !currPath.blocksLineOfSight && !cand.blocksLineOfSight && cand.regionId === currPath.regionId;
          });
          nextCandidates.forEach((cand) => {
            queue.push({ currPath: cand, currFrom: nextNodeId, distSoFar: endDist, seen: new Set(seen) });
          });
          continue;
        }

        // Caso B: Ponto de Conexão (P.C.) — exige rua reta + par cadastrado em straightThroughPairs
        if (!currPath.isStraight || currPath.blocksLineOfSight) continue;
        const straightNext = topology.paths.find(
          (cand) =>
            cand.id !== currPath.id &&
            !seen.has(cand.id) &&
            cand.isStraight &&
            !cand.blocksLineOfSight &&
            (cand.fromNodeId === nextNodeId || cand.toNodeId === nextNodeId) &&
            hasStraightPair(nextNode, currPath.id, cand.id)
        );
        if (straightNext) {
          queue.push({ currPath: straightNext, currFrom: nextNodeId, distSoFar: endDist, seen: new Set(seen) });
        }
      }
    };

    if (origin.type === 'node') {
      if (!nodeMap.has(origin.id)) return { hitNodes, hitDots, hitPathIds };
      if (minM <= 0 && maxM >= 0) hitNodes.set(origin.id, { distance: 0 });
      topology.paths
        .filter((p) => p.fromNodeId === origin.id || p.toNodeId === origin.id)
        .forEach((p) => traceRayFromNode(p, origin.id, 0, []));
    } else if (origin.type === 'dot') {
      const p = topology.paths.find((item) => item.id === origin.pathId);
      if (!p) return { hitNodes, hitDots, hitPathIds };
      const L = p.lengthMeters;

      for (let m = 1; m < L; m++) {
        const d = Math.abs(m - origin.meter);
        if (d >= minM && d <= maxM) {
          hitDots.set(`${p.id}:${m}`, { distance: d });
          hitPathIds.add(p.id);
        }
      }

      const distToFrom = origin.meter;
      const distToTo = L - origin.meter;

      if (distToFrom >= minM && distToFrom <= maxM) {
        hitNodes.set(p.fromNodeId, { distance: distToFrom });
        hitPathIds.add(p.id);
      }
      if (distToTo >= minM && distToTo <= maxM) {
        hitNodes.set(p.toNodeId, { distance: distToTo });
        hitPathIds.add(p.id);
      }

      [
        { endNodeId: p.fromNodeId, dist: distToFrom },
        { endNodeId: p.toNodeId, dist: distToTo }
      ].forEach(({ endNodeId, dist }) => {
        if (dist >= maxM) return;
        const endNode = nodeMap.get(endNodeId);
        if (!endNode) return;

        if (endNode.isConnectionPoint === false) {
          const incidentAtEnd = topology.paths.filter(
            (cand) => cand.fromNodeId === endNodeId || cand.toNodeId === endNodeId
          );
          const isPassThroughNormal = incidentAtEnd.length === 2;
          incidentAtEnd
            .filter((cand) => {
              if (cand.id === p.id) return false;
              if (isPassThroughNormal) return true;
              if (hasStraightPair(endNode, p.id, cand.id)) return true;
              return !p.blocksLineOfSight && !cand.blocksLineOfSight && cand.regionId === p.regionId;
            })
            .forEach((cand) => traceRayFromNode(cand, endNodeId, dist, [p.id]));
        } else if (p.isStraight && !p.blocksLineOfSight) {
          const nextStraight = topology.paths.find(
            (cand) =>
              cand.id !== p.id &&
              cand.isStraight &&
              !cand.blocksLineOfSight &&
              (cand.fromNodeId === endNodeId || cand.toNodeId === endNodeId) &&
              hasStraightPair(endNode, p.id, cand.id)
          );
          if (nextStraight) traceRayFromNode(nextStraight, endNodeId, dist, [p.id]);
        }
      });
    }

    return { hitNodes, hitDots, hitPathIds };
  }

  function computeAreaFromPos(topology, origin, maxDepth = 1) {
    const nodeMap = buildNodeMap(topology.connectionPoints);
    const areaNodes = new Map();
    const areaPaths = new Set();
    const queue = [];

    const pushNode = (id, depth) => {
      const prev = areaNodes.get(id);
      if (prev !== undefined && prev <= depth) return;
      areaNodes.set(id, depth);
      queue.push(id);
    };

    if (origin.type === 'node') {
      pushNode(origin.id, 0);
    } else if (origin.type === 'dot') {
      const p = topology.paths.find((item) => item.id === origin.pathId);
      if (!p) return { areaNodes, areaPaths };
      areaPaths.add(p.id);
      const nA = nodeMap.get(p.fromNodeId);
      const nB = nodeMap.get(p.toNodeId);
      pushNode(p.fromNodeId, nA && nA.isConnectionPoint === false ? 0 : 1);
      pushNode(p.toNodeId, nB && nB.isConnectionPoint === false ? 0 : 1);
    }

    while (queue.length) {
      const curr = queue.shift();
      const d = areaNodes.get(curr);
      if (d >= maxDepth) continue;
      for (const p of topology.paths) {
        const nb = p.fromNodeId === curr ? p.toNodeId : p.toNodeId === curr ? p.fromNodeId : null;
        if (!nb) continue;
        areaPaths.add(p.id);
        const nbNode = nodeMap.get(nb);
        const stepCost = nbNode && nbNode.isConnectionPoint === false ? 0 : 1;
        const nextDepth = d + stepCost;
        if (nextDepth <= maxDepth) pushNode(nb, nextDepth);
      }
    }
    return { areaNodes, areaPaths };
  }

  function validateTopology(topology) {
    const warnings = [];
    const nodeMap = buildNodeMap(topology.connectionPoints);
    const connectedCount = new Map(topology.connectionPoints.map((n) => [n.id, 0]));
    const spawnSeen = new Map();

    topology.connectionPoints.forEach((n) => {
      if (n.spawnNumber !== null && n.spawnNumber !== undefined) {
        if (spawnSeen.has(n.spawnNumber)) {
          warnings.push(`Spawn #${n.spawnNumber} duplicado (${spawnSeen.get(n.spawnNumber)} e ${n.id}).`);
        } else {
          spawnSeen.set(n.spawnNumber, n.id);
        }
      }
    });

    topology.paths.forEach((p) => {
      if (!nodeMap.has(p.fromNodeId) || !nodeMap.has(p.toNodeId)) {
        warnings.push(`Caminho "${p.id}" ligado a casa inexistente.`);
        return;
      }
      connectedCount.set(p.fromNodeId, (connectedCount.get(p.fromNodeId) || 0) + 1);
      connectedCount.set(p.toNodeId, (connectedCount.get(p.toNodeId) || 0) + 1);
    });

    topology.portals.forEach((ptl) => {
      if (!nodeMap.has(ptl.fromNodeId) || !nodeMap.has(ptl.toNodeId)) {
        warnings.push(`Portal "${ptl.id}" ligado a casa inexistente.`);
        return;
      }
      connectedCount.set(ptl.fromNodeId, (connectedCount.get(ptl.fromNodeId) || 0) + 1);
      connectedCount.set(ptl.toNodeId, (connectedCount.get(ptl.toNodeId) || 0) + 1);
    });

    // Note: uma casa isolada (sem caminho) pode estar ligada apenas por um Portal (ex.: sala interna de 1 casa) — e tudo bem!
    const orphans = topology.connectionPoints.filter((n) => (connectedCount.get(n.id) || 0) === 0);
    if (orphans.length > 0) warnings.push(`${orphans.length} casa(s) isolada(s) sem caminho nem portal.`);

    const unlinkedObjs = topology.objects.filter((o) => !o.nodeId || !nodeMap.has(o.nodeId));
    if (unlinkedObjs.length > 0) warnings.push(`${unlinkedObjs.length} objeto(s) sem casa vinculada.`);

    return warnings;
  }

  // ==========================================================================
  // EXPORTAÇÃO DA CAMADA SVG LIMPA (MapOverlay.svg)
  // ==========================================================================
  function generateCleanOverlaySvg(topology, { includeMeterDots = true, includePortals = true, svgScale = 1 } = {}) {
    const { width, height } = topology.coordinateSpace;
    const s = getUnitScale(topology) * svgScale;
    const nodeMap = buildNodeMap(topology.connectionPoints);
    const lines = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
      '  <!-- Camada SVG limpa (Casas, Caminhos, Portais & Objetos) -->'
    ];

    // 1. Portais
    if (includePortals && topology.portals.length > 0) {
      lines.push('  <g id="portals-layer" fill="none" stroke-linecap="round">');
      topology.portals.forEach((ptl) => {
        const a = nodeMap.get(ptl.fromNodeId);
        const b = nodeMap.get(ptl.toNodeId);
        if (!a || !b) return;
        const pColor = ptl.requiresExplorationItem ? '#fbbf24' : '#c084fc';
        lines.push(`    <line x1="${a.visualPos.x}" y1="${a.visualPos.y}" x2="${b.visualPos.x}" y2="${b.visualPos.y}" stroke="#090c12" stroke-opacity="0.85" stroke-width="${(10 * s).toFixed(1)}" />`);
        lines.push(`    <line id="${escapeXml(ptl.id)}" data-from="${escapeXml(ptl.fromNodeId)}" data-to="${escapeXml(ptl.toNodeId)}" data-bidirectional="${ptl.bidirectional}" data-cost="${ptl.costMeters}" x1="${a.visualPos.x}" y1="${a.visualPos.y}" x2="${b.visualPos.x}" y2="${b.visualPos.y}" stroke="${pColor}" stroke-width="${(4.5 * s).toFixed(1)}" stroke-dasharray="7 5" />`);
      });
      lines.push('  </g>');
    }

    // 2. Caminhos
    lines.push('  <g id="paths-layer" fill="none" stroke-linecap="round" stroke-linejoin="round">');
    topology.paths.forEach((p) => {
      const d = buildPathSvgD(p, nodeMap);
      if (!d) return;
      const color = getRegionColor(p.regionId);
      lines.push(`    <path id="casing-${escapeXml(p.id)}" d="${d}" stroke="#090c12" stroke-opacity="0.82" stroke-width="${(15 * s).toFixed(1)}" />`);
      lines.push(`    <path id="${escapeXml(p.id)}" data-region="${escapeXml(p.regionId)}" data-curve="${escapeXml(p.curveType)}" data-steps="${p.intermediateSteps}" data-meters="${p.lengthMeters}" d="${d}" stroke="${color}" stroke-opacity="0.94" stroke-width="${(10 * s).toFixed(1)}" />`);
    });
    lines.push('  </g>');

    // 3. Casas intermediárias
    if (includeMeterDots) {
      lines.push('  <g id="casas-layer">');
      topology.paths.forEach((p) => {
        const color = getRegionColor(p.regionId);
        sampleUniformStepDots(p, nodeMap).forEach((dot) => {
          lines.push(`    <circle id="${escapeXml(p.id)}-m${dot.meter}" cx="${dot.x.toFixed(1)}" cy="${dot.y.toFixed(1)}" r="${(6 * s).toFixed(1)}" fill="${color}" stroke="#090c12" stroke-width="${(2 * s).toFixed(1)}" />`);
        });
      });
      lines.push('  </g>');
    }

    // 4. Casas principais (P.C.s, Casas Normais e Spawns)
    lines.push('  <g id="connection-points-layer">');
    topology.connectionPoints.forEach((cp) => {
      const color = getRegionColor(cp.regionId);
      const { x, y } = cp.visualPos;
      const isPC = cp.isConnectionPoint !== false;
      const hasSpawn = cp.spawnNumber !== null && cp.spawnNumber !== undefined;
      const r = (isPC ? 9.5 : hasSpawn ? 8.5 : 6.0) * s;
      const fill = isPC || hasSpawn ? '#0f172a' : color;
      const stroke = isPC || hasSpawn ? color : '#090c12';
      const sw = (isPC ? 3.5 : hasSpawn ? 2.8 : 2) * s;

      lines.push(`    <circle id="${escapeXml(cp.id)}" data-is-pc="${isPC}"${hasSpawn ? ` data-spawn="${escapeXml(cp.spawnNumber)}"` : ''} cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw.toFixed(1)}" />`);
      if (hasSpawn) {
        lines.push(`    <text x="${x}" y="${(y + 4 * s).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="${(10.5 * s).toFixed(1)}" font-weight="800">${escapeXml(cp.spawnNumber)}</text>`);
      }
    });
    lines.push('  </g>');

    // 5. Objetos
    if (topology.objects.length > 0) {
      lines.push('  <g id="objects-layer">');
      topology.objects.forEach((obj) => {
        const kInfo = getObjectKindInfo(obj.kind);
        const { x, y } = obj.visualPos;
        const half = 12 * s;
        lines.push(`    <rect id="${escapeXml(obj.id)}" data-kind="${escapeXml(obj.kind)}" data-node="${escapeXml(obj.nodeId || '')}" x="${(x - half).toFixed(1)}" y="${(y - half).toFixed(1)}" width="${(half * 2).toFixed(1)}" height="${(half * 2).toFixed(1)}" rx="${(6 * s).toFixed(1)}" fill="#0f172a" stroke="${kInfo.color}" stroke-width="${(2.4 * s).toFixed(1)}" />`);
        lines.push(`    <text x="${x}" y="${(y + 24 * s).toFixed(1)}" text-anchor="middle" fill="#f8fafc" stroke="#090c12" stroke-width="${(2.6 * s).toFixed(1)}" paint-order="stroke" font-family="system-ui, sans-serif" font-size="${(11 * s).toFixed(1)}" font-weight="700">${escapeXml(obj.name)}</text>`);
      });
      lines.push('  </g>');
    }

    lines.push('</svg>');
    return lines.join('\n');
  }

  window.KodMapTopology = {
    NORMALIZED_MAX_DIM,
    CIRCLE_KAPPA,
    RING_NODE_IDS,
    RING_PATH_IDS,
    REGIONS_CATALOG,
    REGION_MAP,
    OBJECT_KINDS,
    OBJECT_KIND_MAP,
    DEFAULT_SVG_STYLE,
    normalizeSvgStyle,
    getRegionColor,
    getObjectKindInfo,
    lerpPt,
    roundPt,
    normalizeAngleDeg,
    rotatePointAround,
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
    computeRotatedCircleRing,
    generateCentralBaseRingInPlace,
    rotateCentralBaseRingInPlace,
    detectStraightPairsForNode,
    buildCompiledTileGraph,
    computeReachableFromPos,
    computeLineOfSightFromPos,
    computeAreaFromPos,
    validateTopology,
    generateCleanOverlaySvg
  };
})();
