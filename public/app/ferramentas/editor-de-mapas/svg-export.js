/**
 * ============================================================================
 * EXPORTADOR SVG ESTILIZADO & PERSONALIZÁVEL DO MAPA (svg-export.js)
 * ============================================================================
 * Módulo puro (sem DOM) exposto em `window.KodMapSvgExporter`.
 * Depende de `window.KodMapTopology` (topology.js).
 *
 * Funciona tanto no mapa "Matar ou Morrer" quanto em QUALQUER mapa customizado
 * criado do zero no editor:
 *   - Catálogo completo com 28 artes vetoriais (locais, veículos, NPCs e itens)
 *   - Territórios dinâmicos + texturas procedurais (grade urbana, relevo
 *     topográfico, chapas industriais, dunas de areia) e títulos automáticos
 *   - Base Central octogonal escalada dinamicamente por `centralRing`
 *   - Molduras arquitetônicas procedurais para interiores (Corredor Metálico,
 *     Avião, Caverna, Laboratório, Bunker)
 *   - Halos de acesso + setas curtas objeto <-> casa + badges pareados [A..Z]
 * ============================================================================
 */
(() => {
  'use strict';

  const T = window.KodMapTopology;
  if (!T) {
    console.error('KodMapTopology precisa ser carregado antes de svg-export.js.');
    return;
  }

  const {
    normalizeSvgStyle,
    getRegionColor,
    getObjectKindInfo,
    getUnitScale,
    buildNodeMap,
    escapeXml,
    buildPathSvgD,
    sampleUniformStepDots
  } = T;

  // ==========================================================================
  // CATÁLOGOS PÚBLICOS PARA A UI DO EDITOR
  // ==========================================================================
  const BACKDROP_THEMES = [
    { id: 'space', label: '🌌 Espaço Cósmico' },
    { id: 'dark', label: '🌑 Escuro Limpo' },
    { id: 'transparent', label: '🏁 Transparente' }
  ];

  const INTERIOR_STYLES = [
    { id: 'auto', label: '✨ Automático' },
    { id: 'corridor', label: '🏥 Corredor Metálico' },
    { id: 'airplane', label: '✈️ Avião de Transporte' },
    { id: 'cave', label: '🪨 Caverna Rochosa' },
    { id: 'lab', label: '🧪 Laboratório Sci-Fi' },
    { id: 'bunker', label: '🛡️ Bunker Geométrico' },
    { id: 'none', label: '🚫 Sem Moldura' }
  ];

  const OBJECT_ART_CATALOG = [
    { id: 'auto', label: 'Automático (pelo nome/tipo)', group: 'Padrão', trim: 18 },
    { id: 'badge', label: 'Ícone Simples do Tipo', group: 'Padrão', trim: 16 },

    // Estruturas & Locais
    { id: 'four_towers', label: '4 Torres (Arranha-céus)', group: 'Estruturas & Locais', trim: 24 },
    { id: 'observation_tower', label: 'Centro de Observação', group: 'Estruturas & Locais', trim: 26 },
    { id: 'health_post', label: 'Posto de Saúde', group: 'Estruturas & Locais', trim: 26 },
    { id: 'nuclear_plant', label: 'Usina Nuclear', group: 'Estruturas & Locais', trim: 26 },
    { id: 'laser_tower', label: 'Torre Laser', group: 'Estruturas & Locais', trim: 24 },
    { id: 'laboratory', label: 'Laboratório', group: 'Estruturas & Locais', trim: 26 },
    { id: 'turret_rast', label: 'Torreta RAST 87', group: 'Estruturas & Locais', trim: 22 },
    { id: 'secret_bunker', label: 'Instalação Secreta (Bunker)', group: 'Estruturas & Locais', trim: 28 },
    { id: 'sacred_cave', label: 'Caverna Sagrada (Rocha)', group: 'Estruturas & Locais', trim: 26 },
    { id: 'central_core', label: 'Núcleo Base Central', group: 'Estruturas & Locais', trim: 18 },

    // Veículos & Máquinas
    { id: 'teleporter', label: 'Máquina de Teletransporte', group: 'Veículos & Máquinas', trim: 20 },
    { id: 'space_shuttle', label: 'Ônibus Espacial', group: 'Veículos & Máquinas', trim: 24 },
    { id: 'airplane', label: 'Avião de Transporte', group: 'Veículos & Máquinas', trim: 26 },
    { id: 'computer', label: 'Computador / Terminal', group: 'Veículos & Máquinas', trim: 18 },

    // Itens & Relíquias
    { id: 'medkit', label: 'Kit Médico', group: 'Itens & Relíquias', trim: 18 },
    { id: 'hazmat_suit', label: 'Traje Anti-Radiação', group: 'Itens & Relíquias', trim: 18 },
    { id: 'cockpit', label: 'Cabine de Comando', group: 'Itens & Relíquias', trim: 16 },
    { id: 'energy_rifle', label: 'Arma EnergZ (Rifle)', group: 'Itens & Relíquias', trim: 20 },
    { id: 'insab', label: 'INSAB (Orbe Perolado)', group: 'Itens & Relíquias', trim: 16 },
    { id: 'crystal_cyan', label: 'Cristal EnergZ (Ciano)', group: 'Itens & Relíquias', trim: 18 },
    { id: 'crystal_red', label: 'Cristal Reivolk (Rubi)', group: 'Itens & Relíquias', trim: 18 },
    { id: 'contract', label: 'Contrato / Missão', group: 'Itens & Relíquias', trim: 22 },

    // NPCs & Criaturas
    { id: 'symbiote_blue', label: 'Simbionte Azul', group: 'NPCs & Criaturas', trim: 18 },
    { id: 'symbiote_red', label: 'Simbionte Vermelho', group: 'NPCs & Criaturas', trim: 18 },
    { id: 'symbiote_white', label: 'Simbionte Branco', group: 'NPCs & Criaturas', trim: 18 },
    { id: 'informant', label: 'Informante (Espião)', group: 'NPCs & Criaturas', trim: 18 },
    { id: 'battle_mech', label: 'Robô EnergZ 700 (Mecha)', group: 'NPCs & Criaturas', trim: 24 }
  ];

  const ART_CATALOG_MAP = Object.fromEntries(OBJECT_ART_CATALOG.map((a) => [a.id, a]));

  const KNOWN_REGION_LOOPS = {
    city: [
      'pc_desert_00', 'casa_city_059', 'pc_city_00', 'pc_city_01', 'pc_city_02', 'spawn_20', 'pc_city_03', 'pc_city_06', 'pc_mountain_00',
      'spawn_07', 'pc_mountain_01', 'pc_mountain_03', 'pc_mountain_04', 'ring_bc_ene',
      'ring_bc_ne', 'ring_bc_norte', 'ring_bc_nnw', 'ring_bc_wnw',
      'pc_desert_06', 'pc_desert_03', 'pc_desert_02', 'pc_desert_01'
    ],
    mountain: [
      'pc_mountain_00', 'casa_mountain_034', 'pc_mountain_02', 'casa_mountain_064', 'pc_mountain_09',
      'pc_mountain_14', 'casa_mountain_138', 'pc_mountain_24', 'pc_mountain_27',
      'casa_mountain_165', 'pc_mountain_25', 'pc_mountain_21', 'pc_mountain_16',
      'ring_bc_ese', 'ring_bc_leste', 'ring_bc_ene',
      'pc_mountain_04', 'pc_mountain_03', 'pc_mountain_01', 'spawn_07'
    ],
    landfill: [
      'ring_bc_ese', 'pc_mountain_16', 'pc_mountain_21', 'pc_mountain_25', 'casa_mountain_165', 'pc_mountain_27',
      'pc_landfill_20', 'pc_landfill_19', 'spawn_10', 'pc_landfill_18', 'pc_landfill_17', 'pc_landfill_16', 'pc_landfill_15',
      'pc_landfill_13', 'pc_landfill_12', 'casa_landfill_065', 'pc_landfill_09', 'pc_landfill_08', 'pc_landfill_06', 'pc_landfill_03', 'pc_landfill_02', 'pc_landfill_00',
      'ring_bc_sw', 'ring_bc_sul', 'ring_bc_se'
    ],
    desert: [
      'pc_desert_00', 'pc_desert_01', 'pc_desert_02', 'pc_desert_03', 'pc_desert_06',
      'ring_bc_wnw', 'ring_bc_oeste', 'ring_bc_sw',
      'pc_landfill_00', 'pc_landfill_02', 'pc_landfill_03', 'pc_landfill_06', 'pc_landfill_08', 'pc_landfill_09', 'casa_landfill_065', 'pc_landfill_12', 'pc_landfill_13',
      'casa_desert_195', 'pc_desert_13', 'pc_desert_07', 'spawn_01', 'pc_desert_04', 'casa_desert_054'
    ]
  };

  const KNOWN_PORTAL_BADGE_OFFSETS = {
    portal_posto_saude: { code: 'A', shortLabel: 'Posto de Saúde', boardDx: 30,  boardDy: 30,  intDx: 34,  intDy: 0 },
    portal_aviao:       { code: 'B', shortLabel: 'Avião',          boardDx: -42, boardDy: -8,  intDx: 42,  intDy: 30 },
    portal_caverna:     { code: 'C', shortLabel: 'Caverna',        boardDx: -46, boardDy: -16, intDx: 2,   intDy: -34 },
    portal_laboratorio: { code: 'D', shortLabel: 'Laboratório',    boardDx: 38,  boardDy: -12, intDx: 0,   intDy: 34 },
    portal_inst_secreta:{ code: 'E', shortLabel: 'Inst. Secreta',  boardDx: -44, boardDy: -42, intDx: -36, intDy: 0 }
  };

  const KNOWN_OBJECT_LAYOUT = {
    obj_kit_medico:         { dx: 24,  dy: 4,   anchor: 'start',  short: 'Kit Médico',           trim: 18 },
    obj_cabine_comando:     { dx: 22,  dy: 22,  anchor: 'start',  short: 'Cabine de Comando',    trim: 16 },
    obj_traje_antiradiacao: { dx: 12,  dy: -28, anchor: 'middle', short: 'Traje Anti-Radiação',  trim: 18 },
    obj_arma_energz:        { dx: -4,  dy: 26,  anchor: 'middle', short: 'Arma EnergZ',          trim: 20 },
    obj_insab:              { dx: 22,  dy: 4,   anchor: 'start',  short: 'INSAB',                trim: 16 },
    obj_energz:             { dx: -12, dy: 34,  anchor: 'start',  short: 'EnergZ',               trim: 18 },
    obj_reivolk:            { dx: 0,   dy: 34,  anchor: 'middle', short: 'Reivolk',              trim: 18 },
    obj_simbionte_azul:     { dx: -14, dy: -22, anchor: 'end',    short: 'Simb. Azul',           trim: 18 },
    obj_simbionte_vermelho: { dx: 0,   dy: -23, anchor: 'middle', short: 'Simb. Vermelho',       trim: 18 },
    obj_simbionte_branco:   { dx: 12,  dy: 31,  anchor: 'end',    short: 'Simb. Branco',         trim: 18 },
    obj_computador_1:       { dx: -22, dy: 4,   anchor: 'end',    short: 'Computador 1',         trim: 18 },
    obj_computador_2:       { dx: -22, dy: 4,   anchor: 'end',    short: 'Computador 2',         trim: 18 },
    obj_4_torres:           { dx: 0,   dy: 34,  anchor: 'middle', short: '4 Torres',             trim: 24 },
    obj_centro_observacao:  { dx: 0,   dy: -34, anchor: 'middle', short: 'Centro de Observação', trim: 26 },
    obj_tele_cidade:        { dx: 0,   dy: 26,  anchor: 'middle', short: 'Teletransporte',       trim: 20 },
    obj_tele_montanha:      { dx: 0,   dy: -24, anchor: 'middle', short: 'Teletransporte',       trim: 20 },
    obj_tele_lixao:         { dx: 0,   dy: 26,  anchor: 'middle', short: 'Teletransporte',       trim: 20 },
    obj_tele_deserto:       { dx: 0,   dy: 26,  anchor: 'middle', short: 'Teletransporte',       trim: 20 },
    obj_torre_laser:        { dx: 0,   dy: -31, anchor: 'middle', short: 'Torre Laser',          trim: 24 },
    obj_usina_nuclear:      { dx: 0,   dy: 34,  anchor: 'middle', short: 'Usina Nuclear',        trim: 26 },
    obj_torreta_rast87:     { dx: 0,   dy: 28,  anchor: 'middle', short: 'Torreta RAST 87',      trim: 22 },
    obj_onibus_espacial:    { dx: 0,   dy: 33,  anchor: 'middle', short: 'Ônibus Espacial',      trim: 24 },
    obj_contrato:           { dx: 0,   dy: 29,  anchor: 'middle', short: 'Contrato',             trim: 22 },
    obj_informante:         { dx: 21,  dy: 4,   anchor: 'start',  short: 'Informante',           trim: 18 },
    obj_robo_energz:        { dx: 0,   dy: 32,  anchor: 'middle', short: 'Robô EnergZ 700',      trim: 24 },
    obj_base_central:       { dx: 0,   dy: 27,  anchor: 'middle', short: 'Base Central',         trim: 18 }
  };

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function distPts(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function computePathComponents(topology) {
    const adj = new Map();
    topology.connectionPoints.forEach((n) => adj.set(n.id, []));
    topology.paths.forEach((p) => {
      if (adj.has(p.fromNodeId) && adj.has(p.toNodeId)) {
        adj.get(p.fromNodeId).push(p.toNodeId);
        adj.get(p.toNodeId).push(p.fromNodeId);
      }
    });

    const visited = new Set();
    const comps = [];
    for (const n of topology.connectionPoints) {
      if (visited.has(n.id)) continue;
      const queue = [n.id];
      visited.add(n.id);
      const members = [];
      while (queue.length) {
        const cur = queue.shift();
        members.push(cur);
        for (const nb of adj.get(cur) || []) {
          if (!visited.has(nb)) {
            visited.add(nb);
            queue.push(nb);
          }
        }
      }
      comps.push(members);
    }

    comps.sort((a, b) => b.length - a.length);
    const mainSet = new Set(comps[0] || []);
    const compIndexByNode = new Map();
    comps.forEach((members, idx) => members.forEach((id) => compIndexByNode.set(id, idx)));
    return { comps, mainSet, compIndexByNode };
  }

  function computeConvexHull(pts) {
    if (pts.length <= 2) return pts.slice();
    const sorted = pts.slice().sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower = [];
    for (const p of sorted) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
      lower.push(p);
    }
    const upper = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
      const p = sorted[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
      upper.push(p);
    }
    upper.pop();
    lower.pop();
    return lower.concat(upper);
  }

  function computePaddedSmoothHullD(pts, pad = 26) {
    const hull = computeConvexHull(pts);
    if (hull.length < 3) return '';
    const cx = hull.reduce((acc, p) => acc + p.x, 0) / hull.length;
    const cy = hull.reduce((acc, p) => acc + p.y, 0) / hull.length;
    const expanded = hull.map((p) => {
      const dx = p.x - cx;
      const dy = p.y - cy;
      const d = Math.hypot(dx, dy) || 1;
      return { x: p.x + (dx / d) * pad, y: p.y + (dy / d) * pad };
    });
    const n = expanded.length;
    const cornerMax = Math.max(18, pad * 1.15);
    const segs = [];
    for (let i = 0; i < n; i++) {
      const prev = expanded[(i - 1 + n) % n];
      const curr = expanded[i];
      const next = expanded[(i + 1) % n];
      const dPrev = distPts(prev, curr) || 1;
      const dNext = distPts(curr, next) || 1;
      const rIn = Math.min(cornerMax, dPrev * 0.26);
      const rOut = Math.min(cornerMax, dNext * 0.26);
      const pIn = {
        x: curr.x + ((prev.x - curr.x) / dPrev) * rIn,
        y: curr.y + ((prev.y - curr.y) / dPrev) * rIn
      };
      const pOut = {
        x: curr.x + ((next.x - curr.x) / dNext) * rOut,
        y: curr.y + ((next.y - curr.y) / dNext) * rOut
      };
      if (i === 0) segs.push(`M ${pIn.x.toFixed(1)} ${pIn.y.toFixed(1)}`);
      else segs.push(`L ${pIn.x.toFixed(1)} ${pIn.y.toFixed(1)}`);
      segs.push(`Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${pOut.x.toFixed(1)} ${pOut.y.toFixed(1)}`);
    }
    segs.push('Z');
    return segs.join(' ');
  }

  function computeBounds(pts) {
    if (!pts.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    pts.forEach((p) => {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    });
    return {
      minX, minY, maxX, maxY,
      w: Math.max(1, maxX - minX),
      h: Math.max(1, maxY - minY),
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2
    };
  }

  function buildClosedChainPathD(nodeIds, nodeMap, pathByPair) {
    if (!nodeIds || nodeIds.length < 3) return '';
    if (!nodeIds.every((id) => nodeMap.has(id))) return '';
    const first = nodeMap.get(nodeIds[0]);
    const segs = [`M ${first.visualPos.x} ${first.visualPos.y}`];
    for (let i = 0; i < nodeIds.length; i++) {
      const aId = nodeIds[i];
      const bId = nodeIds[(i + 1) % nodeIds.length];
      const bNode = nodeMap.get(bId);
      const entry = pathByPair.get(`${aId}|${bId}`);
      if (!entry) {
        segs.push(`L ${bNode.visualPos.x} ${bNode.visualPos.y}`);
        continue;
      }
      const { p, reverse } = entry;
      const cps = p.controlPoints || [];
      if (p.curveType === 'quadratic' && cps.length >= 1) {
        segs.push(`Q ${cps[0].x} ${cps[0].y} ${bNode.visualPos.x} ${bNode.visualPos.y}`);
      } else if (p.curveType === 'cubic' && cps.length >= 2) {
        const c1 = reverse ? cps[1] : cps[0];
        const c2 = reverse ? cps[0] : cps[1];
        segs.push(`C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${bNode.visualPos.x} ${bNode.visualPos.y}`);
      } else {
        segs.push(`L ${bNode.visualPos.x} ${bNode.visualPos.y}`);
      }
    }
    segs.push('Z');
    return segs.join(' ');
  }

  function buildRegionBoundaryInfo(regionId, topology, nodeMap, pathByPair, mainSet, s) {
    const pts = [];
    topology.connectionPoints.forEach((n) => {
      if (n.regionId === regionId && mainSet.has(n.id)) pts.push(n.visualPos);
    });
    topology.paths.forEach((p) => {
      if (p.regionId === regionId && mainSet.has(p.fromNodeId) && mainSet.has(p.toNodeId)) {
        sampleUniformStepDots(p, nodeMap).forEach((dot) => pts.push({ x: dot.x, y: dot.y }));
      }
    });
    const bounds = computeBounds(pts);

    const knownLoop = KNOWN_REGION_LOOPS[regionId];
    if (knownLoop) {
      const exactD = buildClosedChainPathD(knownLoop, nodeMap, pathByPair);
      if (exactD) return { d: exactD, isKnown: true, bounds };
    }
    if (pts.length < 3) return { d: '', isKnown: false, bounds };
    return { d: computePaddedSmoothHullD(pts, 24 * s), isKnown: false, bounds };
  }

  function buildStars(width, height) {
    const rand = mulberry32(20261216);
    const stars = [];
    const palette = ['#e2e8f0', '#bae6fd', '#fef08a', '#cbd5e1', '#93c5fd'];
    for (let i = 0; i < 185; i++) {
      const x = Math.round(rand() * width);
      const y = Math.round(rand() * height);
      const r = (0.65 + rand() * 1.3).toFixed(2);
      const op = (0.16 + rand() * 0.52).toFixed(2);
      const col = palette[Math.floor(rand() * palette.length)];
      stars.push(`    <circle cx="${x}" cy="${y}" r="${r}" fill="${col}" opacity="${op}" />`);
    }
    const sx = width / 2000;
    const sy = height / 1515;
    const glints = [
      [295, 92, 5.5], [1565, 85, 6.5], [1765, 165, 5], [140, 465, 5],
      [1895, 1185, 5.5], [565, 1385, 5], [1545, 1445, 5], [1165, 45, 5]
    ];
    for (const [gx0, gy0, sz] of glints) {
      const gx = (gx0 * sx).toFixed(1);
      const gy = (gy0 * sy).toFixed(1);
      stars.push(
        `    <path d="M ${gx} ${(gy0 * sy - sz).toFixed(1)} Q ${gx} ${gy} ${(gx0 * sx + sz).toFixed(1)} ${gy} Q ${gx} ${gy} ${gx} ${(gy0 * sy + sz).toFixed(1)} Q ${gx} ${gy} ${(gx0 * sx - sz).toFixed(1)} ${gy} Q ${gx} ${gy} ${gx} ${(gy0 * sy - sz).toFixed(1)} Z" fill="#e0f2fe" opacity="0.58" />`
      );
    }
    return stars.join('\n');
  }

  // ==========================================================================
  // ARTES VETORIAIS (28 ARTES EXCLUSIVAS — USADAS NO MAPA E NA MINIATURA DA UI)
  // ==========================================================================
  function renderTransportJetShape(scale = 1, detailed = true) {
    const sw = (v) => (v / Math.max(scale, 0.35)).toFixed(2);
    if (!detailed) {
      return `
        <ellipse cx="10" cy="14" rx="160" ry="62" fill="#000000" fill-opacity="0.34" />
        <path d="M -34 -18 L 28 -124 L 56 -116 L 24 -16 Z" fill="#293a50" stroke="#7dd3fc" stroke-opacity="0.72" stroke-width="${sw(1.3)}" stroke-linejoin="round" />
        <path d="M -34 18 L 28 124 L 56 116 L 24 16 Z" fill="#293a50" stroke="#7dd3fc" stroke-opacity="0.72" stroke-width="${sw(1.3)}" stroke-linejoin="round" />
        <path d="M -12 -26 L 30 -106 L 44 -100 L 14 -26 Z" fill="#38bdf8" fill-opacity="0.22" />
        <path d="M -12 26 L 30 106 L 44 100 L 14 26 Z" fill="#38bdf8" fill-opacity="0.22" />
        <rect x="-20" y="-66" width="42" height="15" rx="7" fill="#132236" stroke="#7dd3fc" stroke-width="${sw(1.1)}" />
        <rect x="-20" y="51" width="42" height="15" rx="7" fill="#132236" stroke="#7dd3fc" stroke-width="${sw(1.1)}" />
        <ellipse cx="-18" cy="-58.5" rx="3" ry="5.5" fill="#38bdf8" />
        <ellipse cx="-18" cy="58.5" rx="3" ry="5.5" fill="#38bdf8" />
        <path d="M 118 -12 L 160 -62 L 180 -56 L 156 -8 Z" fill="#293a50" stroke="#7dd3fc" stroke-opacity="0.7" stroke-width="${sw(1.2)}" stroke-linejoin="round" />
        <path d="M 118 12 L 160 62 L 180 56 L 156 8 Z" fill="#293a50" stroke="#7dd3fc" stroke-opacity="0.7" stroke-width="${sw(1.2)}" stroke-linejoin="round" />
        <path d="M -168 0 C -162 -17 -134 -23 -96 -23 L 118 -21 C 154 -18 178 -8 190 0 C 178 8 154 18 118 21 L -96 23 C -134 23 -162 17 -168 0 Z" fill="#334760" stroke="#bae6fd" stroke-opacity="0.82" stroke-width="${sw(1.5)}" />
        <path d="M -150 -10 C -156 -4 -156 4 -150 10 L -136 12 C -141 5 -141 -5 -136 -12 Z" fill="#38bdf8" fill-opacity="0.78" />
        <line x1="-118" y1="0" x2="144" y2="0" stroke="#bae6fd" stroke-opacity="0.35" stroke-width="${sw(1.4)}" />`;
    }

    return `
      <path d="M -38 -20 L 24 -128 L 54 -120 L 26 -20 Z" fill="#102338" stroke="#38bdf8" stroke-opacity="0.65" stroke-width="1.9" stroke-linejoin="round" />
      <path d="M -38 20 L 24 128 L 54 120 L 26 20 Z" fill="#102338" stroke="#38bdf8" stroke-opacity="0.65" stroke-width="1.9" stroke-linejoin="round" />
      <path d="M -14 -28 L 28 -108 L 42 -103 L 14 -28 Z" fill="#0ea5e9" fill-opacity="0.16" stroke="#7dd3fc" stroke-opacity="0.3" stroke-width="1" />
      <path d="M -14 28 L 28 108 L 42 103 L 14 28 Z" fill="#0ea5e9" fill-opacity="0.16" stroke="#7dd3fc" stroke-opacity="0.3" stroke-width="1" />
      <line x1="22" y1="-22" x2="48" y2="-116" stroke="#38bdf8" stroke-opacity="0.32" stroke-width="1.1" stroke-dasharray="6 4" />
      <line x1="22" y1="22" x2="48" y2="116" stroke="#38bdf8" stroke-opacity="0.32" stroke-width="1.1" stroke-dasharray="6 4" />
      <g>
        <rect x="-24" y="-66" width="44" height="16" rx="7" fill="#0b1526" stroke="#38bdf8" stroke-opacity="0.78" stroke-width="1.6" />
        <ellipse cx="-22" cy="-58" rx="3.2" ry="6.2" fill="#38bdf8" fill-opacity="0.6" stroke="#bae6fd" stroke-width="1" />
        <line x1="-14" y1="-58" x2="14" y2="-58" stroke="#38bdf8" stroke-opacity="0.3" stroke-width="1.2" />
        <rect x="-24" y="50" width="44" height="16" rx="7" fill="#0b1526" stroke="#38bdf8" stroke-opacity="0.78" stroke-width="1.6" />
        <ellipse cx="-22" cy="58" rx="3.2" ry="6.2" fill="#38bdf8" fill-opacity="0.6" stroke="#bae6fd" stroke-width="1" />
        <line x1="-14" y1="58" x2="14" y2="58" stroke="#38bdf8" stroke-opacity="0.3" stroke-width="1.2" />
        <rect x="4" y="-98" width="34" height="13" rx="6" fill="#0b1526" stroke="#38bdf8" stroke-opacity="0.65" stroke-width="1.4" />
        <ellipse cx="6" cy="-91.5" rx="2.6" ry="4.8" fill="#38bdf8" fill-opacity="0.5" />
        <rect x="4" y="85" width="34" height="13" rx="6" fill="#0b1526" stroke="#38bdf8" stroke-opacity="0.65" stroke-width="1.4" />
        <ellipse cx="6" cy="91.5" rx="2.6" ry="4.8" fill="#38bdf8" fill-opacity="0.5" />
      </g>
      <path d="M 118 -14 L 164 -64 L 184 -58 L 160 -10 Z" fill="#102338" stroke="#38bdf8" stroke-opacity="0.6" stroke-width="1.7" stroke-linejoin="round" />
      <path d="M 118 14 L 164 64 L 184 58 L 160 10 Z" fill="#102338" stroke="#38bdf8" stroke-opacity="0.6" stroke-width="1.7" stroke-linejoin="round" />
      <path d="M -172 0 C -168 -18 -138 -25 -98 -25 L 116 -23 C 154 -20 178 -10 192 0 C 178 10 154 20 116 23 L -98 25 C -138 25 -168 18 -172 0 Z" fill="#0c1828" stroke="#7dd3fc" stroke-opacity="0.75" stroke-width="2.1" />
      <rect x="-126" y="-14" width="256" height="28" rx="12" fill="#07101c" stroke="#38bdf8" stroke-opacity="0.24" stroke-width="1.1" />
      <path d="M -154 -12 C -162 -6 -162 6 -154 12 L -138 15 C -144 6 -144 -6 -138 -15 Z" fill="#38bdf8" fill-opacity="0.28" stroke="#7dd3fc" stroke-opacity="0.72" stroke-width="1.4" />
      <ellipse cx="146" cy="0" rx="20" ry="14" fill="#fbbf24" fill-opacity="0.14" stroke="#fbbf24" stroke-opacity="0.48" stroke-width="1.3" />
      <path d="M 164 0 L 194 0" stroke="#7dd3fc" stroke-opacity="0.6" stroke-width="3" stroke-linecap="round" />`;
  }

  function renderBoardLandmarkArt(kind, includeTitle = true) {
    if (kind === 'posto_saude' || kind === 'health_post') {
      return `
        <ellipse cx="0" cy="6" rx="36" ry="28" fill="#000000" fill-opacity="0.45" />
        <path d="M -30 -11 L -13 -28 L 13 -28 L 30 -11 L 30 15 L 13 30 L -13 30 L -30 15 Z" fill="#16293f" stroke="#38bdf8" stroke-width="1.8" stroke-linejoin="round" />
        <path d="M -30 -11 L -19 -4 V 10 L -30 15 Z M 30 -11 L 19 -4 V 10 L 30 15 Z" fill="#0f1e30" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1" />
        <polygon points="0,-24 21,-10 21,11 0,24 -21,11 -21,-10" fill="#1e3a57" stroke="#7dd3fc" stroke-width="1.4" />
        <polygon points="0,-15 13,-6 13,7 0,15 -13,7 -13,-6" fill="#0c2033" stroke="#38bdf8" stroke-width="1.2" />
        <path d="M -3.5 -9.5 H 3.5 V -3.5 H 9.5 V 3.5 H 3.5 V 9.5 H -3.5 V 3.5 H -9.5 V -3.5 H -3.5 Z" fill="#34d399" stroke="#ecfdf5" stroke-width="0.9" />
        <line x1="-17" y1="-20" x2="-7" y2="-24" stroke="#67e8f9" stroke-width="1.6" stroke-linecap="round" />
        <line x1="17" y1="-20" x2="7" y2="-24" stroke="#67e8f9" stroke-width="1.6" stroke-linecap="round" />
        ${includeTitle ? '<text x="0" y="43" text-anchor="middle" fill="#bae6fd" stroke="#070a12" stroke-width="2.6" paint-order="stroke" font-family="system-ui, sans-serif" font-size="9.5" font-weight="800" letter-spacing="1">POSTO DE SAÚDE</text>' : ''}`;
    }
    if (kind === 'caverna' || kind === 'sacred_cave') {
      return `
        <ellipse cx="2" cy="10" rx="32" ry="24" fill="#000000" fill-opacity="0.48" />
        <polygon points="-28,17 -24,-15 -6,-30 15,-26 30,-6 26,20 4,28 -17,24" fill="#44301a" stroke="#ca8a04" stroke-width="1.7" stroke-linejoin="round" />
        <polygon points="-24,-15 -6,-30 6,-11 -13,-4" fill="#634625" />
        <polygon points="-6,-30 15,-26 23,-10 6,-11" fill="#523a1f" />
        <polygon points="-28,17 -13,-4 -8,20 -17,24" fill="#332312" />
        <polygon points="-9,15 -7,-5 6,-11 17,-2 15,17" fill="#071520" stroke="#38bdf8" stroke-width="1.5" stroke-linejoin="round" />
        <polygon points="-4,13 -3,-1 6,-5 11,2 10,13" fill="#06b6d4" fill-opacity="0.45" />
        <polygon points="1,9 2,2 8,3 7,9" fill="#a5f3fc" fill-opacity="0.85" />
        ${includeTitle ? '<text x="-38" y="6" text-anchor="middle" fill="#fde68a" stroke="#070a12" stroke-width="2.6" paint-order="stroke" font-family="system-ui, sans-serif" font-size="9.5" font-weight="800" letter-spacing="1" transform="rotate(-90 -38 6)">CAVERNA</text>' : ''}`;
    }
    if (kind === 'laboratorio' || kind === 'laboratory') {
      return `
        <g transform="rotate(30)">
          <rect x="-34" y="-18" width="72" height="44" rx="8" fill="#000000" fill-opacity="0.45" />
          <rect x="-36" y="-22" width="72" height="44" rx="6" fill="#1e2d3b" stroke="#4ade80" stroke-width="1.7" />
          <rect x="-28" y="-16" width="56" height="32" rx="4" fill="#2c3f52" stroke="#94a3b8" stroke-opacity="0.6" stroke-width="1.1" />
          <rect x="-20" y="-11" width="40" height="6" rx="2" fill="#0f172a" stroke="#34d399" stroke-width="1.1" />
          <rect x="-20" y="2" width="40" height="6" rx="2" fill="#0f172a" stroke="#38bdf8" stroke-width="1.1" />
          <line x1="-16" y1="-8" x2="16" y2="-8" stroke="#6ee7b7" stroke-width="2" stroke-linecap="round" />
          <line x1="-16" y1="5" x2="16" y2="5" stroke="#7dd3fc" stroke-width="2" stroke-linecap="round" />
          <rect x="-32" y="-6" width="6" height="12" rx="1.5" fill="#475569" stroke="#cbd5e1" stroke-width="0.9" />
          <rect x="26" y="-6" width="6" height="12" rx="1.5" fill="#475569" stroke="#cbd5e1" stroke-width="0.9" />
        </g>`;
    }
    if (kind === 'inst_secreta' || kind === 'secret_bunker') {
      return `
        <polygon points="0,-42 46,0 0,42 -46,0" fill="#000000" fill-opacity="0.45" transform="translate(0 4)" />
        <polygon points="0,-40 44,0 0,40 -44,0" fill="#271922" stroke="#f87171" stroke-width="1.8" stroke-linejoin="round" />
        <polygon points="0,-30 33,0 0,30 -33,0" fill="#1f2937" stroke="#94a3b8" stroke-opacity="0.65" stroke-width="1.2" />
        <line x1="-33" y1="0" x2="33" y2="0" stroke="#475569" stroke-width="2.4" />
        <line x1="0" y1="-30" x2="0" y2="30" stroke="#475569" stroke-width="2.4" />
        <polygon points="0,-16 17,0 0,16 -17,0" fill="#0c2638" stroke="#38bdf8" stroke-width="1.6" />
        <polygon points="0,-7.5 8.5,0 0,7.5 -8.5,0" fill="#38bdf8" fill-opacity="0.55" stroke="#bae6fd" stroke-width="1" />
        <circle cx="0" cy="-34" r="2.1" fill="#ef4444" />
        <circle cx="37" cy="0" r="2.1" fill="#ef4444" />
        <circle cx="0" cy="34" r="2.1" fill="#ef4444" />
        <circle cx="-37" cy="0" r="2.1" fill="#ef4444" />
        ${includeTitle ? '<text x="0" y="-48" text-anchor="middle" fill="#fca5a5" stroke="#070a12" stroke-width="2.6" paint-order="stroke" font-family="system-ui, sans-serif" font-size="9.5" font-weight="800" letter-spacing="1">INSTALAÇÃO SECRETA</text>' : ''}`;
    }
    return '';
  }

  function resolveObjectArtId(obj) {
    if (obj && obj.art && obj.art !== 'auto' && ART_CATALOG_MAP[obj.art]) {
      return obj.art;
    }
    const id = String((obj && obj.id) || '').toLowerCase();
    const name = String((obj && obj.name) || '').toLowerCase();

    if (id === 'obj_base_central' || name.includes('base central')) return 'central_core';
    if (id === 'obj_4_torres' || name.includes('4 torres') || name.includes('titanium')) return 'four_towers';
    if (id === 'obj_centro_observacao' || name.includes('observa')) return 'observation_tower';
    if (name.includes('posto de sa')) return 'health_post';
    if (id.startsWith('obj_tele_') || name.includes('teletransp') || name.includes('teleporte')) return 'teleporter';
    if (id === 'obj_torre_laser' || name.includes('laser')) return 'laser_tower';
    if (id === 'obj_usina_nuclear' || name.includes('nuclear') || name.includes('usina')) return 'nuclear_plant';
    if (name.includes('laborat')) return 'laboratory';
    if (id === 'obj_torreta_rast87' || name.includes('torreta') || name.includes('rast')) return 'turret_rast';
    if (name.includes('instala') || name.includes('bunker')) return 'secret_bunker';
    if (id === 'obj_onibus_espacial' || name.includes('nibus') || name.includes('shuttle')) return 'space_shuttle';
    if (name.includes('avi')) return 'airplane';
    if (name.includes('caverna')) return 'sacred_cave';
    if (id === 'obj_contrato' || name.includes('contrato')) return 'contract';
    if (id === 'obj_kit_medico' || name.includes('kit m')) return 'medkit';
    if (id === 'obj_cabine_comando' || name.includes('cabine')) return 'cockpit';
    if (id === 'obj_traje_antiradiacao' || name.includes('traje')) return 'hazmat_suit';
    if (id === 'obj_arma_energz' || name.includes('arma') || name.includes('rifle')) return 'energy_rifle';
    if (id === 'obj_insab' || name.includes('insab')) return 'insab';
    if (id === 'obj_energz' || name === 'energz') return 'crystal_cyan';
    if (id === 'obj_reivolk' || name.includes('reivolk')) return 'crystal_red';
    if (id.startsWith('obj_computador') || name.includes('computador') || name.includes('terminal')) return 'computer';
    if (id === 'obj_simbionte_azul' || (name.includes('simb') && name.includes('azul'))) return 'symbiote_blue';
    if (id === 'obj_simbionte_vermelho' || (name.includes('simb') && name.includes('verm'))) return 'symbiote_red';
    if (id === 'obj_simbionte_branco' || (name.includes('simb') && name.includes('branc'))) return 'symbiote_white';
    if (id === 'obj_informante' || name.includes('informante') || name.includes('espi')) return 'informant';
    if (id === 'obj_robo_energz' || name.includes('rob') || name.includes('mech')) return 'battle_mech';
    return 'badge';
  }

  function renderArtById(artId, kind = 'item') {
    switch (artId) {
      case 'central_core':
        return `
          <circle cx="0" cy="0" r="18" fill="#06b6d4" fill-opacity="0.24" />
          <polygon points="0,-15 10.6,-10.6 15,0 10.6,10.6 0,15 -10.6,10.6 -15,0 -10.6,-10.6" fill="#0b1f2e" stroke="#22d3ee" stroke-width="2.2" />
          <polygon points="0,-9 6.4,-6.4 9,0 6.4,6.4 0,9 -6.4,6.4 -9,0 -6.4,-6.4" fill="#0e4a61" stroke="#a5f3fc" stroke-width="1.3" />
          <circle cx="0" cy="0" r="4.2" fill="#67e8f9" />
          <circle cx="0" cy="0" r="1.8" fill="#ffffff" />`;

      case 'four_towers':
        return `
          <ellipse cx="0" cy="14" rx="28" ry="15" fill="#000000" fill-opacity="0.48" />
          <polygon points="0,-2 26,10 0,22 -26,10" fill="#13263a" stroke="#38bdf8" stroke-opacity="0.7" stroke-width="1.3" />
          <path d="M -7 -26 L 0 -31 L 7 -26 V -2 L 0 2 L -7 -2 Z" fill="#1d3852" stroke="#7dd3fc" stroke-width="1.2" />
          <line x1="0" y1="-29" x2="0" y2="0" stroke="#38bdf8" stroke-width="1.3" />
          <path d="M -21 -14 L -13 -19 L -5 -14 V 10 L -13 14 L -21 10 Z" fill="#22425e" stroke="#7dd3fc" stroke-width="1.3" />
          <line x1="-13" y1="-17" x2="-13" y2="12" stroke="#67e8f9" stroke-width="1.4" />
          <path d="M 5 -14 L 13 -19 L 21 -14 V 10 L 13 14 L 5 10 Z" fill="#22425e" stroke="#7dd3fc" stroke-width="1.3" />
          <line x1="13" y1="-17" x2="13" y2="12" stroke="#67e8f9" stroke-width="1.4" />
          <path d="M -8 -21 L 0 -27 L 8 -21 V 16 L 0 21 L -8 16 Z" fill="#2b5274" stroke="#bae6fd" stroke-width="1.5" />
          <polygon points="0,-27 8,-21 0,-16 -8,-21" fill="#38bdf8" fill-opacity="0.65" />
          <line x1="-3.5" y1="-15" x2="-3.5" y2="14" stroke="#7dd3fc" stroke-width="1.3" stroke-dasharray="3 2" />
          <line x1="3.5" y1="-15" x2="3.5" y2="14" stroke="#bae6fd" stroke-width="1.3" stroke-dasharray="3 2" />`;

      case 'observation_tower':
        return `
          <ellipse cx="0" cy="14" rx="22" ry="12" fill="#000000" fill-opacity="0.5" />
          <polygon points="-18,14 -14,-12 -6,-20 -6,18" fill="#1b344d" stroke="#38bdf8" stroke-width="1.3" stroke-linejoin="round" />
          <polygon points="18,14 14,-12 6,-20 6,18" fill="#15293e" stroke="#38bdf8" stroke-width="1.3" stroke-linejoin="round" />
          <polygon points="0,-28 10,-14 10,20 0,25 -10,20 -10,-14" fill="#244766" stroke="#bae6fd" stroke-width="1.5" stroke-linejoin="round" />
          <polygon points="0,-20 7,-11 0,-3 -7,-11" fill="#38bdf8" fill-opacity="0.72" stroke="#e0f2fe" stroke-width="1.1" />
          <circle cx="0" cy="-11" r="2.6" fill="#ffffff" />
          <rect x="-2.2" y="1" width="4.4" height="17" rx="2" fill="#0ea5e9" stroke="#bae6fd" stroke-width="0.9" />
          <line x1="0" y1="-28" x2="0" y2="-33" stroke="#7dd3fc" stroke-width="1.6" stroke-linecap="round" />`;

      case 'health_post':
        return `<g transform="scale(0.86)">${renderBoardLandmarkArt('health_post', false)}</g>`;

      case 'laboratory':
        return `<g transform="scale(0.82)">${renderBoardLandmarkArt('laboratory', false)}</g>`;

      case 'secret_bunker':
        return `<g transform="scale(0.75)">${renderBoardLandmarkArt('secret_bunker', false)}</g>`;

      case 'sacred_cave':
        return `<g transform="scale(0.86)">${renderBoardLandmarkArt('sacred_cave', false)}</g>`;

      case 'airplane':
        return `<g transform="rotate(-35) scale(0.24)">${renderTransportJetShape(0.24, false)}</g>`;

      case 'teleporter':
        return `
          <ellipse cx="0" cy="8" rx="21" ry="13" fill="#000000" fill-opacity="0.48" />
          <g transform="rotate(-24)">
            <rect x="-18" y="-11" width="26" height="22" rx="5" fill="#2c3e52" stroke="#94a3b8" stroke-width="1.4" />
            <line x1="-11" y1="-11" x2="-11" y2="11" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="2" />
            <line x1="-3" y1="-11" x2="-3" y2="11" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="2" />
            <ellipse cx="10" cy="0" rx="9" ry="12" fill="#092134" stroke="#7dd3fc" stroke-width="2" />
            <ellipse cx="10" cy="0" rx="6" ry="8.5" fill="#22d3ee" fill-opacity="0.55" stroke="#cffafe" stroke-width="1.1" stroke-dasharray="4 2.5" />
            <ellipse cx="10" cy="0" rx="2.8" ry="4" fill="#ffffff" />
          </g>`;

      case 'laser_tower':
        return `
          <ellipse cx="0" cy="12" rx="24" ry="14" fill="#000000" fill-opacity="0.5" />
          <polygon points="0,-24 20,-12 20,12 0,22 -20,12 -20,-12" fill="#1e293b" stroke="#94a3b8" stroke-width="1.5" stroke-linejoin="round" />
          <polygon points="0,-16 13,-8 13,8 0,15 -13,8 -13,-8" fill="#2c3d52" stroke="#38bdf8" stroke-width="1.3" />
          <rect x="-5" y="-26" width="10" height="24" rx="3" fill="#334155" stroke="#f87171" stroke-width="1.5" />
          <line x1="0" y1="-24" x2="0" y2="-4" stroke="#fca5a5" stroke-width="2.2" stroke-linecap="round" />
          <circle cx="0" cy="2" r="6.5" fill="#7f1d1d" stroke="#f87171" stroke-width="1.6" />
          <circle cx="0" cy="2" r="3" fill="#fecaca" />
          <circle cx="0" cy="-26" r="3" fill="#ef4444" stroke="#ffffff" stroke-width="1" />`;

      case 'nuclear_plant':
        return `
          <ellipse cx="0" cy="8" rx="28" ry="22" fill="#000000" fill-opacity="0.5" />
          <polygon points="-22,-16 -16,-22 16,-22 22,-16 22,16 16,22 -16,22 -22,16" fill="#243244" stroke="#94a3b8" stroke-width="1.6" />
          <rect x="-20" y="-20" width="9" height="9" rx="2" fill="#334155" stroke="#38bdf8" stroke-width="1" />
          <rect x="11" y="-20" width="9" height="9" rx="2" fill="#334155" stroke="#38bdf8" stroke-width="1" />
          <rect x="-20" y="11" width="9" height="9" rx="2" fill="#334155" stroke="#38bdf8" stroke-width="1" />
          <rect x="11" y="11" width="9" height="9" rx="2" fill="#334155" stroke="#38bdf8" stroke-width="1" />
          <circle cx="0" cy="0" r="14" fill="#0c2d48" stroke="#7dd3fc" stroke-width="1.8" />
          <circle cx="0" cy="0" r="10.5" fill="#0284c7" fill-opacity="0.45" />
          <circle cx="0" cy="0" r="2.2" fill="#fde047" />
          <path d="M -1.8 -3 L -5.2 -7.4 A 8.5 8.5 0 0 1 5.2 -7.4 L 1.8 -3 Z" fill="#fde047" />
          <path d="M 3 -0.9 L 7.8 1.2 A 8.5 8.5 0 0 1 2.6 8 L 0.9 2.9 Z" fill="#fde047" />
          <path d="M -3 -0.9 L -7.8 1.2 A 8.5 8.5 0 0 0 -2.6 8 L -0.9 2.9 Z" fill="#fde047" />`;

      case 'turret_rast':
        return `
          <ellipse cx="0" cy="8" rx="22" ry="15" fill="#000000" fill-opacity="0.5" />
          <polygon points="-18,8 -12,-14 12,-14 18,8 10,16 -10,16" fill="#233040" stroke="#94a3b8" stroke-width="1.5" stroke-linejoin="round" />
          <circle cx="-2" cy="1" r="11" fill="#334155" stroke="#f87171" stroke-width="1.6" />
          <rect x="4" y="-7.5" width="17" height="4.2" rx="1.8" fill="#475569" stroke="#cbd5e1" stroke-width="1.1" />
          <rect x="4" y="2.5" width="17" height="4.2" rx="1.8" fill="#475569" stroke="#cbd5e1" stroke-width="1.1" />
          <circle cx="21" cy="-5.4" r="1.8" fill="#ef4444" />
          <circle cx="21" cy="4.6" r="1.8" fill="#ef4444" />
          <path d="M -6 -4 L 2 -4 L 4 1 L 2 6 L -6 6 Z" fill="#0ea5e9" fill-opacity="0.8" stroke="#bae6fd" stroke-width="1" />`;

      case 'space_shuttle':
        return `
          <ellipse cx="0" cy="10" rx="28" ry="14" fill="#000000" fill-opacity="0.48" />
          <g transform="rotate(-32)">
            <path d="M -6 -6 L -22 -22 L -14 -24 L 12 -8 Z" fill="#1e293b" stroke="#38bdf8" stroke-width="1.3" stroke-linejoin="round" />
            <path d="M -6 6 L -22 22 L -14 24 L 12 8 Z" fill="#1e293b" stroke="#38bdf8" stroke-width="1.3" stroke-linejoin="round" />
            <ellipse cx="-24" cy="-5" rx="3.2" ry="3.6" fill="#38bdf8" stroke="#e0f2fe" stroke-width="0.9" />
            <ellipse cx="-24" cy="5" rx="3.2" ry="3.6" fill="#38bdf8" stroke="#e0f2fe" stroke-width="0.9" />
            <path d="M -22 -9 L 12 -8 C 22 -6 28 -3 31 0 C 28 3 22 6 12 8 L -22 9 Z" fill="#cbd5e1" stroke="#38bdf8" stroke-width="1.5" />
            <path d="M 22 -5.5 C 27 -3.5 30 -1.5 31 0 C 30 1.5 27 3.5 22 5.5 Z" fill="#0f172a" />
            <path d="M 14 -4.2 L 19 -2.8 V 2.8 L 14 4.2 Z" fill="#0ea5e9" stroke="#e0f2fe" stroke-width="0.8" />
            <rect x="-12" y="-4.5" width="20" height="9" rx="1.5" fill="#94a3b8" stroke="#475569" stroke-width="1" />
            <line x1="-12" y1="0" x2="8" y2="0" stroke="#334155" stroke-width="1" />
          </g>`;

      case 'contract':
        return `
          <ellipse cx="0" cy="10" rx="21" ry="12" fill="#000000" fill-opacity="0.48" />
          <circle cx="-11" cy="-9" r="4" fill="#1e3a34" stroke="#34d399" stroke-width="1.2" />
          <path d="M -18 6 C -18 -2 -4 -2 -4 6 Z" fill="#132a25" stroke="#34d399" stroke-width="1.2" />
          <circle cx="11" cy="-9" r="4" fill="#1e3a34" stroke="#34d399" stroke-width="1.2" />
          <path d="M 4 6 C 4 -2 18 -2 18 6 Z" fill="#132a25" stroke="#34d399" stroke-width="1.2" />
          <rect x="-9" y="-11" width="18" height="24" rx="2.5" fill="#0a1f1c" stroke="#34d399" stroke-width="1.8" />
          <line x1="-5" y1="-5" x2="5" y2="-5" stroke="#6ee7b7" stroke-width="1.5" stroke-linecap="round" />
          <line x1="-5" y1="-1" x2="5" y2="-1" stroke="#6ee7b7" stroke-width="1.4" stroke-linecap="round" />
          <line x1="-5" y1="3" x2="2" y2="3" stroke="#6ee7b7" stroke-width="1.4" stroke-linecap="round" />
          <circle cx="3.5" cy="8" r="2.8" fill="#10b981" stroke="#ecfdf5" stroke-width="0.9" />`;

      case 'medkit':
        return `
          <rect x="-15" y="-13" width="30" height="26" rx="6" fill="#0c2620" stroke="#34d399" stroke-width="2" />
          <rect x="-11" y="-9" width="22" height="18" rx="3.5" fill="#e2e8f0" stroke="#38bdf8" stroke-width="1.1" />
          <path d="M -5 -13 V -16 H 5 V -13" fill="none" stroke="#6ee7b7" stroke-width="2" stroke-linecap="round" />
          <path d="M -2.6 -6.5 H 2.6 V -2.6 H 6.5 V 2.6 H 2.6 V 6.5 H -2.6 V 2.6 H -6.5 V -2.6 H -2.6 Z" fill="#10b981" />`;

      case 'cockpit':
        return `
          <circle cx="0" cy="0" r="15" fill="#091d30" stroke="#38bdf8" stroke-width="2" />
          <path d="M -9 3 C -9 -6 -4 -10 0 -10 C 4 -10 9 -6 9 3 Z" fill="#0ea5e9" fill-opacity="0.35" stroke="#7dd3fc" stroke-width="1.4" />
          <circle cx="0" cy="-2" r="3" fill="none" stroke="#bae6fd" stroke-width="1.2" />
          <line x1="0" y1="-2" x2="2.2" y2="-4" stroke="#ffffff" stroke-width="1.2" />
          <path d="M -7 6 H 7 M -4 6 L -6 9 M 4 6 L 6 9" stroke="#38bdf8" stroke-width="1.6" stroke-linecap="round" />`;

      case 'hazmat_suit':
        return `
          <circle cx="0" cy="0" r="18" fill="#fbbf24" fill-opacity="0.16" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="1.3" stroke-dasharray="4 3" />
          <circle cx="0" cy="-8.5" r="4.6" fill="#334155" stroke="#fbbf24" stroke-width="1.5" />
          <rect x="-3.2" y="-10" width="6.4" height="3.2" rx="1.4" fill="#fde047" />
          <path d="M -6.5 -3 L 6.5 -3 L 5 6 L -5 6 Z" fill="#1e293b" stroke="#fbbf24" stroke-width="1.5" stroke-linejoin="round" />
          <circle cx="0" cy="1" r="2" fill="#38bdf8" />
          <path d="M -6.5 -2 L -11 4 M 6.5 -2 L 11 4 M -3.2 6 L -5 13.5 M 3.2 6 L 5 13.5" stroke="#fde68a" stroke-width="2.4" stroke-linecap="round" />`;

      case 'energy_rifle':
        return `
          <ellipse cx="0" cy="0" rx="22" ry="12" fill="#071926" fill-opacity="0.88" stroke="#38bdf8" stroke-opacity="0.7" stroke-width="1.4" />
          <path d="M -17 4 L -11 -2 L 4 -3 L 17 -2 V 2 L 5 3 L -2 3 L -6 8 L -9 8 L -7 2 L -15 6 Z" fill="#334155" stroke="#bae6fd" stroke-width="1.2" stroke-linejoin="round" />
          <line x1="2" y1="0" x2="18" y2="0" stroke="#22d3ee" stroke-width="2.4" stroke-linecap="round" />
          <rect x="-5" y="-6.5" width="9" height="2.6" rx="1" fill="#0ea5e9" stroke="#e0f2fe" stroke-width="0.8" />
          <circle cx="18" cy="0" r="2" fill="#ffffff" />`;

      case 'insab':
        return `
          <ellipse cx="0" cy="0" rx="16" ry="18" fill="#38bdf8" fill-opacity="0.18" />
          <ellipse cx="0" cy="0" rx="12" ry="14.5" fill="#94a3b8" stroke="#7dd3fc" stroke-width="1.8" />
          <ellipse cx="-2" cy="-3" rx="8.5" ry="10.5" fill="#cbd5e1" fill-opacity="0.7" />
          <ellipse cx="-3" cy="-4.5" rx="4.2" ry="5.5" fill="#ffffff" fill-opacity="0.8" transform="rotate(-18 -3 -4.5)" />`;

      case 'crystal_cyan':
        return `
          <circle cx="0" cy="0" r="18" fill="#06b6d4" fill-opacity="0.24" />
          <polygon points="0,-16 12,-5 9,14 -9,14 -12,-5" fill="#0891b2" stroke="#a5f3fc" stroke-width="1.8" stroke-linejoin="round" />
          <polygon points="0,-16 12,-5 0,-1 -12,-5" fill="#67e8f9" fill-opacity="0.85" />
          <polygon points="0,-1 12,-5 9,14 0,10" fill="#22d3ee" fill-opacity="0.7" />
          <polygon points="0,-1 -12,-5 -9,14 0,10" fill="#0e7490" fill-opacity="0.8" />
          <polygon points="0,-9 4,-3 0,4 -4,-3" fill="#ecfeff" fill-opacity="0.85" />`;

      case 'crystal_red':
        return `
          <circle cx="0" cy="0" r="18" fill="#ef4444" fill-opacity="0.25" />
          <polygon points="0,-16 12,-5 9,14 -9,14 -12,-5" fill="#b91c1c" stroke="#fecaca" stroke-width="1.8" stroke-linejoin="round" />
          <polygon points="0,-16 12,-5 0,-1 -12,-5" fill="#f87171" fill-opacity="0.9" />
          <polygon points="0,-1 12,-5 9,14 0,10" fill="#ef4444" fill-opacity="0.78" />
          <polygon points="0,-1 -12,-5 -9,14 0,10" fill="#7f1d1d" fill-opacity="0.85" />
          <polygon points="0,-9 4,-3 0,4 -4,-3" fill="#fff1f2" fill-opacity="0.82" />`;

      case 'computer':
        return `
          <rect x="-15" y="-14" width="30" height="28" rx="6" fill="#071824" stroke="#38bdf8" stroke-width="1.8" />
          <rect x="-11" y="-10" width="22" height="14" rx="2.5" fill="#0c2d48" stroke="#7dd3fc" stroke-width="1.3" />
          <path d="M -8 -5 L -4 -7 L 0 -3 L 4 -6 L 8 -4" fill="none" stroke="#34d399" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          <line x1="-8" y1="0" x2="3" y2="0" stroke="#7dd3fc" stroke-width="1.3" stroke-linecap="round" />
          <path d="M -4 4 H 4 M 0 4 V 8 M -8 9 H 8" stroke="#38bdf8" stroke-width="1.8" stroke-linecap="round" />`;

      case 'symbiote_blue':
      case 'symbiote_red':
      case 'symbiote_white': {
        const pal =
          artId === 'symbiote_red'
            ? { core: '#ef4444', mid: '#991b1b', tip: '#fecaca' }
            : artId === 'symbiote_white'
              ? { core: '#f8fafc', mid: '#94a3b8', tip: '#ffffff' }
              : { core: '#38bdf8', mid: '#0284c7', tip: '#bae6fd' };
        return `
          <circle cx="0" cy="0" r="18" fill="${pal.core}" fill-opacity="0.2" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.2" stroke-dasharray="3 2.5" />
          <g fill="none" stroke="${pal.tip}" stroke-width="2" stroke-linecap="round">
            <path d="M 0 -5 Q 3 -11 0 -15" /><path d="M 4 -4 Q 10 -7 12 -11" />
            <path d="M 5 0 Q 11 3 15 0" /><path d="M 4 4 Q 8 10 11 12" />
            <path d="M 0 5 Q -3 11 0 15" /><path d="M -4 4 Q -10 7 -12 11" />
            <path d="M -5 0 Q -11 -3 -15 0" /><path d="M -4 -4 Q -8 -10 -11 -12" />
          </g>
          <circle cx="0" cy="0" r="8.2" fill="${pal.mid}" stroke="${pal.tip}" stroke-width="1.5" />
          <circle cx="0" cy="0" r="4.8" fill="${pal.core}" />
          <circle cx="-2" cy="-2" r="1.8" fill="#ffffff" fill-opacity="0.85" />`;
      }

      case 'informant':
        return `
          <circle cx="0" cy="0" r="16" fill="#2563eb" fill-opacity="0.22" stroke="#60a5fa" stroke-width="1.7" />
          <path d="M -10 -5.5 H 10 M -6 -5.5 L -4 -12 L 4 -12 L 6 -5.5 Z" fill="#1d4ed8" stroke="#93c5fd" stroke-width="1.3" stroke-linejoin="round" />
          <circle cx="0" cy="-2" r="3.4" fill="#0f172a" stroke="#60a5fa" stroke-width="1" />
          <line x1="-2.2" y1="-2" x2="2.2" y2="-2" stroke="#38bdf8" stroke-width="1.6" stroke-linecap="round" />
          <path d="M -9 11 L -7 2 L -3 1 L 0 5 L 3 1 L 7 2 L 9 11 Z" fill="#1e3a8a" stroke="#93c5fd" stroke-width="1.3" stroke-linejoin="round" />`;

      case 'battle_mech':
        return `
          <ellipse cx="0" cy="6" rx="24" ry="22" fill="#38bdf8" fill-opacity="0.16" stroke="#38bdf8" stroke-opacity="0.5" stroke-width="1.4" />
          <rect x="-10" y="7" width="6.5" height="12" rx="2" fill="#334155" stroke="#94a3b8" stroke-width="1.2" />
          <rect x="3.5" y="7" width="6.5" height="12" rx="2" fill="#334155" stroke="#94a3b8" stroke-width="1.2" />
          <rect x="-20" y="-8" width="7" height="18" rx="2.5" fill="#475569" stroke="#7dd3fc" stroke-width="1.3" />
          <rect x="13" y="-8" width="7" height="18" rx="2.5" fill="#475569" stroke="#7dd3fc" stroke-width="1.3" />
          <circle cx="-16.5" cy="10" r="2.2" fill="#38bdf8" />
          <circle cx="16.5" cy="10" r="2.2" fill="#38bdf8" />
          <polygon points="-17,-10 -8,-16 8,-16 17,-10 14,8 -14,8" fill="#1e293b" stroke="#bae6fd" stroke-width="1.6" stroke-linejoin="round" />
          <rect x="-6" y="-20" width="12" height="7.5" rx="2.5" fill="#334155" stroke="#7dd3fc" stroke-width="1.3" />
          <line x1="-4" y1="-16.2" x2="4" y2="-16.2" stroke="#38bdf8" stroke-width="2.4" stroke-linecap="round" />
          <circle cx="0" cy="-3" r="4.8" fill="#0ea5e9" fill-opacity="0.45" stroke="#67e8f9" stroke-width="1.4" />
          <circle cx="0" cy="-3" r="2.2" fill="#ffffff" />`;

      default: {
        const kInfo = getObjectKindInfo(kind);
        let glyph = `<polygon points="0,-6.5 5.5,-1.5 3.5,6 -3.5,6 -5.5,-1.5" fill="none" stroke="${kInfo.color}" stroke-width="1.7" />`;
        if (kind === 'action') {
          glyph = '<polygon points="-1,-7 5,-1 1,-1 2,7 -5,1 -1,1" fill="#38bdf8" />';
        } else if (kind === 'npc') {
          glyph = '<circle cx="0" cy="-2.5" r="3.5" fill="none" stroke="#f87171" stroke-width="1.7" /><path d="M -5.5 6 C -5.5 2 5.5 2 5.5 6" fill="none" stroke="#f87171" stroke-width="1.7" />';
        } else if (kind === 'quest') {
          glyph = '<rect x="-5" y="-6.5" width="10" height="13" rx="1.5" fill="none" stroke="#34d399" stroke-width="1.6" /><line x1="-2.5" y1="-2" x2="2.5" y2="-2" stroke="#6ee7b7" stroke-width="1.3" /><line x1="-2.5" y1="1.5" x2="2.5" y2="1.5" stroke="#6ee7b7" stroke-width="1.3" />';
        } else if (kind === 'other') {
          glyph = '<polygon points="0,-6.5 6,0 0,6.5 -6,0" fill="none" stroke="#c084fc" stroke-width="1.7" />';
        }
        return `
          <circle cx="0" cy="0" r="16" fill="${kInfo.color}" fill-opacity="0.16" />
          <rect x="-13" y="-13" width="26" height="26" rx="7" fill="#0b1324" stroke="${kInfo.color}" stroke-width="2.2" />
          ${glyph}`;
      }
    }
  }

  function renderArtThumbnailSvg(artId, kind = 'item') {
    const resolved = artId === 'auto' ? 'badge' : artId;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-42 -42 84 84" width="44" height="44">${renderArtById(resolved, kind)}</svg>`;
  }

  // ==========================================================================
  // DETALHES PROCEDURAIS PARA MAPAS CUSTOMIZADOS (TERRENOS, TÍTULOS E INTERIORES)
  // ==========================================================================
  function renderProceduralTerrainDetails(regionId, bounds) {
    if (!bounds) return '';
    const { minX, minY, maxX, maxY, w, h, cx, cy } = bounds;
    if (regionId === 'city') {
      const r1 = Math.max(18, Math.min(48, Math.min(w, h) * 0.13));
      return `
        <g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)})" opacity="0.55">
          <circle cx="0" cy="0" r="${r1.toFixed(1)}" fill="#0d2942" stroke="#38bdf8" stroke-opacity="0.52" stroke-width="1.8" />
          <circle cx="0" cy="0" r="${(r1 * 0.68).toFixed(1)}" fill="#0ea5e9" fill-opacity="0.15" stroke="#7dd3fc" stroke-opacity="0.45" stroke-width="1.3" />
          <circle cx="0" cy="0" r="${(r1 * 0.3).toFixed(1)}" fill="#38bdf8" fill-opacity="0.22" />
        </g>`;
    }
    if (regionId === 'mountain') {
      const peaks = [
        [minX + w * 0.35, minY + h * 0.32, Math.min(w, h) * 0.24],
        [minX + w * 0.62, minY + h * 0.56, Math.min(w, h) * 0.28],
        [minX + w * 0.45, minY + h * 0.78, Math.min(w, h) * 0.20]
      ];
      return peaks.map(([px, py, rad]) => `
        <g transform="translate(${px.toFixed(1)} ${py.toFixed(1)})" fill="#22c55e" stroke="#4ade80" stroke-opacity="0.15" stroke-width="1.5">
          <ellipse cx="0" cy="0" rx="${(rad * 1.15).toFixed(1)}" ry="${(rad * 0.82).toFixed(1)}" fill-opacity="0.045" transform="rotate(-14)" />
          <ellipse cx="0" cy="0" rx="${(rad * 0.72).toFixed(1)}" ry="${(rad * 0.52).toFixed(1)}" fill-opacity="0.055" transform="rotate(-14)" />
          <ellipse cx="0" cy="0" rx="${(rad * 0.35).toFixed(1)}" ry="${(rad * 0.26).toFixed(1)}" fill-opacity="0.06" transform="rotate(-14)" />
        </g>`).join('');
    }
    if (regionId === 'landfill') {
      const rad = Math.max(24, Math.min(58, Math.min(w, h) * 0.16));
      return `
        <g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)})" opacity="0.42">
          <circle cx="0" cy="0" r="${rad.toFixed(1)}" fill="#0c2638" stroke="#38bdf8" stroke-width="1.6" />
          <circle cx="0" cy="0" r="${(rad * 0.64).toFixed(1)}" fill="none" stroke="#38bdf8" stroke-dasharray="7 5" stroke-width="1.2" />
        </g>`;
    }
    if (regionId === 'desert') {
      const out = [];
      for (let i = 0; i < 5; i++) {
        const y = minY + h * (0.16 + i * 0.17);
        const amp = Math.max(26, Math.min(64, h * 0.08));
        const x1 = minX - 20;
        const x2 = minX + w * 0.35;
        const x3 = minX + w * 0.68;
        const x4 = maxX + 20;
        out.push(`<path d="M ${x1.toFixed(1)} ${y.toFixed(1)} Q ${x2.toFixed(1)} ${(y - amp).toFixed(1)} ${x3.toFixed(1)} ${y.toFixed(1)} T ${x4.toFixed(1)} ${(y + amp * 0.35).toFixed(1)}" stroke="#fbbf24" stroke-opacity="0.15" stroke-width="26" stroke-linecap="round" />`);
        out.push(`<path d="M ${x1.toFixed(1)} ${(y - 10).toFixed(1)} Q ${x2.toFixed(1)} ${(y - amp - 8).toFixed(1)} ${x3.toFixed(1)} ${(y - 8).toFixed(1)} T ${x4.toFixed(1)} ${(y + amp * 0.25).toFixed(1)}" stroke="#fef08a" stroke-opacity="0.18" stroke-width="1.4" />`);
      }
      return out.join('\n');
    }
    return '';
  }

  function renderAutoRegionTitle(regionId, bounds, width, height, mapCx, mapCy, s, objects = []) {
    if (!bounds) return '';
    const defs = {
      city:     { text: 'CIDADE',   fill: '#7dd3fc', stroke: '#082f49' },
      mountain: { text: 'MONTANHA', fill: '#86efac', stroke: '#052e16' },
      landfill: { text: 'LIXÃO',    fill: '#fca5a5', stroke: '#450a0a' },
      desert:   { text: 'DESERTO',  fill: '#fef08a', stroke: '#422006' }
    };
    const meta = defs[regionId];
    if (!meta) return '';

    const dx = bounds.cx - mapCx;
    const dy = bounds.cy - mapCy;
    let tx = bounds.cx;
    let ty = bounds.minY - 38 * s;
    let rot = 0;
    let outDirX = 0;
    let outDirY = 0;

    if (Math.abs(dy) >= Math.abs(dx)) {
      tx = Math.max(110 * s, Math.min(width - 110 * s, bounds.cx));
      if (dy <= 0) {
        ty = Math.max(44 * s, bounds.minY - 38 * s);
        outDirY = -1;
      } else {
        ty = Math.min(height - 26 * s, bounds.maxY + 52 * s);
        outDirY = 1;
      }
    } else {
      ty = Math.max(110 * s, Math.min(height - 110 * s, bounds.cy));
      if (dx > 0) {
        tx = Math.min(width - 36 * s, bounds.maxX + 54 * s);
        rot = 90;
        outDirX = 1;
      } else {
        tx = Math.max(36 * s, bounds.minX - 54 * s);
        rot = -90;
        outDirX = -1;
      }
    }

    // Evita sobrepor objetos próximos ao título da região
    const hasCollision = (cx, cy) =>
      objects.some((o) => {
        const ox = o.visualPos.x;
        const oy = o.visualPos.y;
        const rx = rot === 0 ? 115 * s : 52 * s;
        const ry = rot === 0 ? 50 * s : 145 * s;
        return Math.abs(ox - cx) < rx && Math.abs(oy - cy) < ry;
      });

    if (hasCollision(tx, ty)) {
      const cand1X = Math.max(40 * s, Math.min(width - 40 * s, tx + outDirX * 58 * s));
      const cand1Y = Math.max(40 * s, Math.min(height - 26 * s, ty + outDirY * 58 * s));
      if (!hasCollision(cand1X, cand1Y)) {
        tx = cand1X;
        ty = cand1Y;
      } else {
        // Desliza lateralmente ao longo da borda
        const slideX = rot === 0 ? 140 * s : 0;
        const slideY = rot !== 0 ? 155 * s : 0;
        if (!hasCollision(tx + slideX, ty + slideY)) { tx += slideX; ty += slideY; }
        else if (!hasCollision(tx - slideX, ty - slideY)) { tx -= slideX; ty -= slideY; }
      }
    }

    const tf = rot ? ` transform="rotate(${rot} ${tx.toFixed(1)} ${ty.toFixed(1)})"` : '';
    return `      <text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" fill="${meta.fill}" stroke="${meta.stroke}" stroke-width="${(4 * s).toFixed(1)}" paint-order="stroke" font-family="system-ui, sans-serif" font-size="${(28 * s).toFixed(1)}" font-weight="900" letter-spacing="${(5.5 * s).toFixed(1)}"${tf} filter="url(#glow-title)">${meta.text}</text>`;
  }

  function inferProceduralInteriorStyle(portal, compNodes) {
    if (portal && portal.interiorStyle && portal.interiorStyle !== 'auto') return portal.interiorStyle;
    const lbl = String((portal && portal.label) || '').toLowerCase();
    if (lbl.includes('avi') || lbl.includes('nave')) return 'airplane';
    if (lbl.includes('caverna') || lbl.includes('gruta')) return 'cave';
    if (lbl.includes('posto') || lbl.includes('corredor') || lbl.includes('saúde') || lbl.includes('saude')) return 'corridor';
    if (lbl.includes('lab')) return 'lab';
    if (lbl.includes('instala') || lbl.includes('bunker') || lbl.includes('rob')) return 'bunker';
    const reg = compNodes[0] ? compNodes[0].regionId : 'city';
    if (reg === 'desert') return 'cave';
    if (reg === 'mountain') return 'lab';
    if (reg === 'city') return 'corridor';
    return 'bunker';
  }

  function renderProceduralInteriorFrame(style, compNodeIds, compPaths, nodeMap, titleLabel, s) {
    if (style === 'none' || !compNodeIds.length) return '';
    const nodes = compNodeIds.map((id) => nodeMap.get(id)).filter(Boolean);
    const pts = nodes.map((n) => n.visualPos);
    const bounds = computeBounds(pts);
    if (!bounds) return '';
    const regCol = getRegionColor(nodes[0].regionId);
    const pathDs = compPaths.map((p) => buildPathSvgD(p, nodeMap)).filter(Boolean);
    const lbl = titleLabel ? `<text x="${bounds.cx.toFixed(1)}" y="${Math.max(18, bounds.minY - 34 * s).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" fill-opacity="0.88" font-family="system-ui, sans-serif" font-size="${(11.5 * s).toFixed(1)}" font-weight="800" letter-spacing="1.5">${escapeXml(titleLabel.toUpperCase())}</text>` : '';

    if (style === 'airplane' && pts.length >= 2) {
      // Encontra o par mais distante (nariz <-> cauda) para alinhar o avião automaticamente!
      let a = pts[0], b = pts[pts.length - 1], bestD = -1;
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const d = distPts(pts[i], pts[j]);
          if (d > bestD) { bestD = d; a = pts[i]; b = pts[j]; }
        }
      }
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const angleDeg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      const jetScale = Math.max(0.45, bestD / 294);
      return `    <g>
      <g transform="translate(${mx.toFixed(1)} ${my.toFixed(1)}) rotate(${angleDeg.toFixed(2)}) scale(${jetScale.toFixed(3)})">
        ${renderTransportJetShape(jetScale, true)}
      </g>
      ${lbl}
    </g>`;
    }

    if (style === 'corridor' && pathDs.length > 0) {
      return `    <g>
      ${pathDs.map((d) => `<path d="${d}" fill="none" stroke="#94a3b8" stroke-opacity="0.45" stroke-width="${(50 * s).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" />`).join('\n      ')}
      ${pathDs.map((d) => `<path d="${d}" fill="none" stroke="#e2e8f0" stroke-opacity="0.16" stroke-width="${(44 * s).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" />`).join('\n      ')}
      ${pathDs.map((d) => `<path d="${d}" fill="none" stroke="#0f1b2d" stroke-opacity="0.92" stroke-width="${(36 * s).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" />`).join('\n      ')}
      ${lbl}
    </g>`;
    }

    if (style === 'cave' && pathDs.length > 0) {
      return `    <g>
      ${pathDs.map((d) => `<path d="${d}" fill="none" stroke="#ca8a04" stroke-opacity="0.58" stroke-width="${(64 * s).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" />`).join('\n      ')}
      ${pathDs.map((d) => `<path d="${d}" fill="none" stroke="#2c1d0d" stroke-opacity="0.96" stroke-width="${(56 * s).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" />`).join('\n      ')}
      ${pathDs.map((d) => `<path d="${d}" fill="none" stroke="#fef08a" stroke-opacity="0.12" stroke-width="${(46 * s).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" />`).join('\n      ')}
      ${lbl}
    </g>`;
    }

    if (style === 'lab') {
      const pad = 28 * s;
      return `    <g>
      <rect x="${(bounds.minX - pad).toFixed(1)}" y="${(bounds.minY - pad).toFixed(1)}" width="${(bounds.w + pad * 2).toFixed(1)}" height="${(bounds.h + pad * 2).toFixed(1)}" rx="${(10 * s).toFixed(1)}" fill="url(#grad-lab-grid)" stroke="#4ade80" stroke-opacity="0.48" stroke-width="${(1.8 * s).toFixed(1)}" />
      ${lbl}
    </g>`;
    }

    // Bunker padrão
    const pad = 26 * s;
    return `    <g>
      <rect x="${(bounds.minX - pad).toFixed(1)}" y="${(bounds.minY - pad).toFixed(1)}" width="${(bounds.w + pad * 2).toFixed(1)}" height="${(bounds.h + pad * 2).toFixed(1)}" rx="${(10 * s).toFixed(1)}" fill="url(#grad-bunker-mesh)" stroke="${regCol}" stroke-opacity="0.48" stroke-width="${(1.8 * s).toFixed(1)}" />
      ${lbl}
    </g>`;
  }

  function renderShortPointerArrow(from, to, color, { startTrim = 18, endTrim = 11, dashed = false, scale = 1 } = {}) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const d = Math.hypot(dx, dy);
    if (d <= startTrim + endTrim + 4) return '';
    const ux = dx / d;
    const uy = dy / d;
    const x1 = from.x + ux * startTrim;
    const y1 = from.y + uy * startTrim;
    const x2 = to.x - ux * endTrim;
    const y2 = to.y - uy * endTrim;

    const headLen = 8.5 * scale;
    const headW = 4.6 * scale;
    const bx = x2 - ux * headLen;
    const by = y2 - uy * headLen;
    const px = -uy * headW;
    const py = ux * headW;
    const tipPts = `${x2.toFixed(1)},${y2.toFixed(1)} ${(bx + px).toFixed(1)},${(by + py).toFixed(1)} ${(bx - px).toFixed(1)},${(by - py).toFixed(1)}`;
    const dashAttr = dashed ? ` stroke-dasharray="${(5 * scale).toFixed(1)} ${(3.5 * scale).toFixed(1)}"` : '';

    return `    <g>
      <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" stroke="#070a12" stroke-opacity="0.92" stroke-width="${(5.4 * scale).toFixed(1)}" stroke-linecap="round" />
      <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" stroke="${color}" stroke-opacity="0.95" stroke-width="${(2.6 * scale).toFixed(1)}" stroke-linecap="round"${dashAttr} />
      <polygon points="${tipPts}" fill="${color}" stroke="#070a12" stroke-width="${(1.4 * scale).toFixed(1)}" stroke-linejoin="round" />
    </g>`;
  }

  function renderAccessBadge(badgePos, targetNode, code, subtitle, color, scale = 1) {
    const targetPt = targetNode.visualPos;
    const isPC = targetNode.isConnectionPoint !== false;
    const endTrim = (isPC ? 15.5 : 11.5) * scale;
    const arrow = renderShortPointerArrow(badgePos, targetPt, color, {
      startTrim: 13 * scale,
      endTrim,
      dashed: false,
      scale
    });
    const r = 11.5 * scale;
    const subHtml = subtitle
      ? `\n      <text x="${badgePos.x.toFixed(1)}" y="${(badgePos.y + r + 11.5 * scale).toFixed(1)}" text-anchor="middle" fill="#f8fafc" stroke="#070a12" stroke-width="${(3 * scale).toFixed(1)}" paint-order="stroke" font-family="system-ui, sans-serif" font-size="${(9.8 * scale).toFixed(1)}" font-weight="800">${escapeXml(subtitle)}</text>`
      : '';

    return `${arrow}
    <g>
      <circle cx="${badgePos.x.toFixed(1)}" cy="${badgePos.y.toFixed(1)}" r="${(r + 3.5 * scale).toFixed(1)}" fill="${color}" fill-opacity="0.24" />
      <circle cx="${badgePos.x.toFixed(1)}" cy="${badgePos.y.toFixed(1)}" r="${r.toFixed(1)}" fill="#0b1324" stroke="${color}" stroke-width="${(2.4 * scale).toFixed(1)}" />
      <text x="${badgePos.x.toFixed(1)}" y="${(badgePos.y + 4 * scale).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="${(11.5 * scale).toFixed(1)}" font-weight="900">${escapeXml(code)}</text>${subHtml}
    </g>`;
  }

  function buildCentralBaseLayer(topology, s) {
    const cr = topology.centralRing;
    if (!cr) return '';
    const cx = cr.cx;
    const cy = cr.cy;
    const R = cr.radius || 145;
    const k = R / 145;

    const parts = [];
    parts.push('  <g id="central-base-layer">');
    parts.push(`    <circle cx="${cx}" cy="${cy}" r="${(176 * k).toFixed(1)}" fill="url(#grad-bc-halo)" />`);
    parts.push(`    <circle cx="${cx}" cy="${cy}" r="${R}" fill="#071822" stroke="#06b6d4" stroke-opacity="0.36" stroke-width="${(2 * s).toFixed(1)}" />`);
    parts.push(`    <circle cx="${cx}" cy="${cy}" r="${(127 * k).toFixed(1)}" fill="url(#grad-bc-deck)" stroke="#0e7490" stroke-width="${(2.2 * s).toFixed(1)}" />`);
    parts.push(`    <circle cx="${cx}" cy="${cy}" r="${(113 * k).toFixed(1)}" fill="none" stroke="#22d3ee" stroke-opacity="0.22" stroke-width="${(1.2 * s).toFixed(1)}" stroke-dasharray="6 4" />`);

    parts.push(`    <g transform="translate(${cx} ${cy}) scale(${k.toFixed(4)})" opacity="0.9">`);
    parts.push('      <rect x="-74" y="-74" width="148" height="148" rx="22" fill="none" stroke="#334155" stroke-width="11" />');
    parts.push('      <rect x="-74" y="-74" width="148" height="148" rx="22" fill="none" stroke="#67e8f9" stroke-opacity="0.45" stroke-width="1.8" />');
    parts.push(`      <g stroke="#334155" stroke-width="9" stroke-linecap="round">
        <line x1="-88" y1="0" x2="88" y2="0" />
        <line x1="0" y1="-88" x2="0" y2="88" />
        <line x1="-68" y1="-68" x2="68" y2="68" />
        <line x1="68" y1="-68" x2="-68" y2="68" />
      </g>`);
    parts.push(`      <g stroke="#67e8f9" stroke-opacity="0.4" stroke-width="1.4">
        <line x1="-88" y1="0" x2="88" y2="0" />
        <line x1="0" y1="-88" x2="0" y2="88" />
        <line x1="-68" y1="-68" x2="68" y2="68" />
        <line x1="68" y1="-68" x2="-68" y2="68" />
      </g>`);
    for (const [bx, by] of [[-64, -64], [64, -64], [64, 64], [-64, 64]]) {
      parts.push(`      <circle cx="${bx}" cy="${by}" r="18" fill="#1e293b" stroke="#67e8f9" stroke-opacity="0.65" stroke-width="1.8" />`);
      parts.push(`      <circle cx="${bx}" cy="${by}" r="9" fill="#0e7490" fill-opacity="0.45" stroke="#22d3ee" stroke-width="1.2" />`);
    }
    for (const [bx, by] of [[0, -84], [84, 0], [0, 84], [-84, 0]]) {
      parts.push(`      <rect x="${bx - 12}" y="${by - 12}" width="24" height="24" rx="5" fill="#1e293b" stroke="#67e8f9" stroke-opacity="0.6" stroke-width="1.6" />`);
      parts.push(`      <rect x="${bx - 5}" y="${by - 5}" width="10" height="10" rx="2" fill="#06b6d4" fill-opacity="0.5" />`);
    }
    parts.push('      <polygon points="0,-36 25,-25 36,0 25,25 0,36 -25,25 -36,0 -25,-25" fill="#1e293b" stroke="#22d3ee" stroke-width="2.4" />');
    parts.push('      <polygon points="0,-24 17,-17 24,0 17,17 0,24 -17,17 -24,0 -17,-17" fill="#0c2a38" stroke="#67e8f9" stroke-opacity="0.7" stroke-width="1.4" />');
    parts.push('      <circle cx="0" cy="0" r="14" fill="#06b6d4" fill-opacity="0.28" stroke="#67e8f9" stroke-width="1.6" />');
    parts.push('    </g>');

    parts.push(`    <text fill="#a5f3fc" fill-opacity="0.78" font-family="system-ui, -apple-system, sans-serif" font-size="${(13 * k).toFixed(1)}" font-weight="800" letter-spacing="${(3 * k).toFixed(1)}">
      <textPath href="#bc-text-arc-top" startOffset="50%" text-anchor="middle">BASE CENTRAL</textPath>
    </text>`);
    parts.push(`    <text fill="#a5f3fc" fill-opacity="0.6" font-family="system-ui, -apple-system, sans-serif" font-size="${(12 * k).toFixed(1)}" font-weight="700" letter-spacing="${(3 * k).toFixed(1)}">
      <textPath href="#bc-text-arc-bottom" startOffset="50%" text-anchor="middle">BASE CENTRAL</textPath>
    </text>`);
    parts.push('  </g>');
    return parts.join('\n');
  }

  // ==========================================================================
  // FUNÇÃO PRINCIPAL DE EXPORTAÇÃO SVG PERSONALIZADA
  // ==========================================================================
  function generateStyledMapSvg(topology, options = {}) {
    const baseStyle = normalizeSvgStyle(topology && topology.svgStyle);
    const backdrop = options.backdrop !== undefined ? options.backdrop : baseStyle.backdrop;
    const showTerrains = options.showTerrains !== undefined ? options.showTerrains : baseStyle.showTerrains;
    const showRegionTitles = options.showRegionTitles !== undefined ? options.showRegionTitles : baseStyle.showRegionTitles;
    const showCentralBase = options.showCentralBase !== undefined ? options.showCentralBase : baseStyle.showCentralBase;
    const showInteriorFrames = options.showInteriorFrames !== undefined ? options.showInteriorFrames : baseStyle.showInteriorFrames;
    const showObjectArt = options.showObjectArt !== undefined ? options.showObjectArt : baseStyle.showObjectArt;
    const includeAccessLinks = options.includeAccessLinks !== undefined ? options.includeAccessLinks : baseStyle.showAccessLinks;
    const includePortals = options.includePortals !== undefined ? options.includePortals : baseStyle.showPortalLines;
    const includeMeterDots = options.includeMeterDots !== undefined ? options.includeMeterDots : true;
    const svgScale = Number(options.svgScale) || 1;

    const { width, height } = topology.coordinateSpace;
    const s = getUnitScale(topology) * svgScale;
    const nodeMap = buildNodeMap(topology.connectionPoints);
    const { comps, mainSet, compIndexByNode } = computePathComponents(topology);

    const pathByPair = new Map();
    topology.paths.forEach((p) => {
      pathByPair.set(`${p.fromNodeId}|${p.toNodeId}`, { p, reverse: false });
      pathByPair.set(`${p.toNodeId}|${p.fromNodeId}`, { p, reverse: true });
    });

    const cityB = buildRegionBoundaryInfo('city', topology, nodeMap, pathByPair, mainSet, s);
    const mtnB = buildRegionBoundaryInfo('mountain', topology, nodeMap, pathByPair, mainSet, s);
    const landB = buildRegionBoundaryInfo('landfill', topology, nodeMap, pathByPair, mainSet, s);
    const desB = buildRegionBoundaryInfo('desert', topology, nodeMap, pathByPair, mainSet, s);
    const hasKnownBoard = cityB.isKnown && mtnB.isKnown && landB.isKnown && desB.isKnown;

    // Centro aproximado do tabuleiro principal (para posicionamento inteligente de títulos customizados)
    const mainPts = topology.connectionPoints.filter((n) => mainSet.has(n.id)).map((n) => n.visualPos);
    const mainBounds = computeBounds(mainPts) || { cx: width / 2, cy: height / 2 };

    const interiorEntryPortals = [];
    const shortInternalPortals = [];
    const lockedPortals = [];
    const accessHighlightNodes = new Map();
    const portalByCompIdx = new Map();

    const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let nextLetterIdx = 0;

    topology.portals.forEach((ptl) => {
      const a = nodeMap.get(ptl.fromNodeId);
      const b = nodeMap.get(ptl.toNodeId);
      if (!a || !b) return;
      const d = distPts(a.visualPos, b.visualPos);
      const aMain = mainSet.has(a.id);
      const bMain = mainSet.has(b.id);

      if (ptl.requiresExplorationItem || ptl.canBeLocked) {
        lockedPortals.push({ ptl, a, b, d });
        accessHighlightNodes.set(a.id, '#38bdf8');
        accessHighlightNodes.set(b.id, '#38bdf8');
        if (!aMain) portalByCompIdx.set(compIndexByNode.get(a.id), ptl);
        if (!bMain) portalByCompIdx.set(compIndexByNode.get(b.id), ptl);
      } else if (aMain !== bMain) {
        const boardNode = aMain ? a : b;
        const intNode = aMain ? b : a;
        const known = KNOWN_PORTAL_BADGE_OFFSETS[ptl.id];
        const code = (ptl.accessCode && ptl.accessCode.trim()) || (known ? known.code : LETTERS[nextLetterIdx % LETTERS.length]);
        nextLetterIdx++;
        const color = getRegionColor(intNode.regionId || boardNode.regionId);
        interiorEntryPortals.push({ ptl, boardNode, intNode, code, color, known });
        accessHighlightNodes.set(boardNode.id, color);
        accessHighlightNodes.set(intNode.id, color);
        portalByCompIdx.set(compIndexByNode.get(intNode.id), ptl);
      } else if (!aMain && !bMain && d <= 200 * s) {
        shortInternalPortals.push({ ptl, a, b, d });
        const color = getRegionColor(a.regionId);
        accessHighlightNodes.set(a.id, color);
        accessHighlightNodes.set(b.id, color);
      }
    });

    const objectAccessLinks = [];
    topology.objects.forEach((obj) => {
      if (!obj.nodeId || !nodeMap.has(obj.nodeId)) return;
      if (obj.id === 'obj_base_central') return;
      const node = nodeMap.get(obj.nodeId);
      const d = distPts(obj.visualPos, node.visualPos);
      if (d > 16 * s) {
        const kInfo = getObjectKindInfo(obj.kind);
        const artId = resolveObjectArtId(obj);
        const col = artId === 'teleporter' ? '#38bdf8' : kInfo.color;
        const lay = KNOWN_OBJECT_LAYOUT[obj.id];
        const artMeta = ART_CATALOG_MAP[artId];
        const trimBase = showObjectArt ? (lay ? lay.trim : (artMeta ? artMeta.trim : 18)) : 16;
        const objScale = Math.max(0.5, Math.min(2.2, Number(obj.artScale) || 1));
        objectAccessLinks.push({ obj, node, color: col, startTrim: trimBase * objScale * s });
        if (!accessHighlightNodes.has(node.id)) {
          accessHighlightNodes.set(node.id, col);
        }
      }
    });

    const cr = topology.centralRing;
    const bcCx = cr ? cr.cx : width * 0.52;
    const bcCy = cr ? cr.cy : height * 0.51;
    const bcK = cr ? (cr.radius || 145) / 145 : 1;
    const rTop = 116 * bcK;
    const rBot = 123 * bcK;

    const lines = [];
    lines.push('<?xml version="1.0" encoding="UTF-8"?>');
    lines.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`);
    lines.push('  <!-- Mapa SVG Personalizado — Casas, Caminhos, Terrenos, Artes dos Locais/Itens & Acessos -->');

    // ========================================================================
    // DEFS
    // ========================================================================
    lines.push('  <defs>');
    lines.push(`    <radialGradient id="grad-space" cx="52%" cy="50%" r="68%">
      <stop offset="0%" stop-color="#0d172a" />
      <stop offset="55%" stop-color="#070d1b" />
      <stop offset="100%" stop-color="#040710" />
    </radialGradient>
    <radialGradient id="neb-blue" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.16" />
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="neb-amber" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.12" />
      <stop offset="100%" stop-color="#f59e0b" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="neb-red" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ef4444" stop-opacity="0.11" />
      <stop offset="100%" stop-color="#ef4444" stop-opacity="0" />
    </radialGradient>

    <linearGradient id="grad-city" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#10253f" />
      <stop offset="55%" stop-color="#0b1a2e" />
      <stop offset="100%" stop-color="#081322" />
    </linearGradient>
    <radialGradient id="grad-mountain" cx="55%" cy="48%" r="65%">
      <stop offset="0%" stop-color="#113320" />
      <stop offset="60%" stop-color="#0a2015" />
      <stop offset="100%" stop-color="#06140d" />
    </radialGradient>
    <linearGradient id="grad-landfill" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#221116" />
      <stop offset="55%" stop-color="#170c10" />
      <stop offset="100%" stop-color="#10080b" />
    </linearGradient>
    <radialGradient id="grad-desert" cx="42%" cy="52%" r="68%">
      <stop offset="0%" stop-color="#3c2912" />
      <stop offset="60%" stop-color="#281a0b" />
      <stop offset="100%" stop-color="#1a1107" />
    </radialGradient>
    <linearGradient id="grad-cave" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#23170a" />
      <stop offset="50%" stop-color="#352310" />
      <stop offset="100%" stop-color="#1e1308" />
    </linearGradient>

    <radialGradient id="grad-bc-halo" cx="50%" cy="50%" r="50%">
      <stop offset="55%" stop-color="#06b6d4" stop-opacity="0.34" />
      <stop offset="82%" stop-color="#06b6d4" stop-opacity="0.12" />
      <stop offset="100%" stop-color="#06b6d4" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="grad-bc-deck" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#123042" />
      <stop offset="70%" stop-color="#0a1c29" />
      <stop offset="100%" stop-color="#07121b" />
    </radialGradient>
    <radialGradient id="grad-portal-orb" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#cffafe" stop-opacity="0.9" />
      <stop offset="45%" stop-color="#06b6d4" stop-opacity="0.65" />
      <stop offset="100%" stop-color="#0c4a6e" stop-opacity="0.35" />
    </radialGradient>

    <pattern id="pat-city-grid" width="52" height="52" patternUnits="userSpaceOnUse">
      <path d="M 52 0 L 0 0 0 52" fill="none" stroke="#38bdf8" stroke-opacity="0.08" stroke-width="1" />
      <rect x="7" y="7" width="16" height="14" rx="2" fill="#38bdf8" fill-opacity="0.045" />
      <rect x="28" y="8" width="17" height="19" rx="2" fill="#0ea5e9" fill-opacity="0.035" />
      <rect x="8" y="27" width="14" height="18" rx="2" fill="#38bdf8" fill-opacity="0.03" />
      <rect x="27" y="32" width="18" height="13" rx="2" fill="#7dd3fc" fill-opacity="0.04" />
    </pattern>

    <pattern id="pat-landfill-plates" width="56" height="56" patternUnits="userSpaceOnUse">
      <path d="M 0 28 L 28 0 L 56 28 L 28 56 Z" fill="none" stroke="#ef4444" stroke-opacity="0.075" stroke-width="1" />
      <path d="M 0 0 L 56 56" fill="none" stroke="#94a3b8" stroke-opacity="0.045" stroke-width="0.9" />
      <circle cx="28" cy="28" r="1.5" fill="#f87171" fill-opacity="0.1" />
    </pattern>

    <pattern id="grad-lab-grid" width="14" height="14" patternUnits="userSpaceOnUse">
      <rect width="14" height="14" fill="#111a24" />
      <path d="M 14 0 L 0 0 0 14" fill="none" stroke="#4ade80" stroke-opacity="0.12" stroke-width="0.8" />
    </pattern>

    <pattern id="grad-bunker-mesh" width="28" height="28" patternUnits="userSpaceOnUse">
      <rect width="28" height="28" fill="#13161e" />
      <path d="M 0 0 L 28 28 M 28 0 L 0 28 M 0 14 H 28 M 14 0 V 28" fill="none" stroke="#94a3b8" stroke-opacity="0.1" stroke-width="0.7" />
    </pattern>

    <filter id="glow-soft" x="-15%" y="-15%" width="130%" height="130%">
      <feGaussianBlur stdDeviation="5" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
    <filter id="glow-title" x="-20%" y="-30%" width="140%" height="160%">
      <feGaussianBlur stdDeviation="3.5" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>`);

    if (cityB.d) lines.push(`    <clipPath id="clip-city"><path d="${cityB.d}" /></clipPath>`);
    if (mtnB.d) lines.push(`    <clipPath id="clip-mountain"><path d="${mtnB.d}" /></clipPath>`);
    if (landB.d) lines.push(`    <clipPath id="clip-landfill"><path d="${landB.d}" /></clipPath>`);
    if (desB.d) lines.push(`    <clipPath id="clip-desert"><path d="${desB.d}" /></clipPath>`);

    if (cr) {
      lines.push(`    <path id="bc-text-arc-top" d="M ${(bcCx - rTop).toFixed(1)} ${bcCy} A ${rTop.toFixed(1)} ${rTop.toFixed(1)} 0 0 1 ${(bcCx + rTop).toFixed(1)} ${bcCy}" fill="none" />`);
      lines.push(`    <path id="bc-text-arc-bottom" d="M ${(bcCx - rBot).toFixed(1)} ${bcCy} A ${rBot.toFixed(1)} ${rBot.toFixed(1)} 0 0 0 ${(bcCx + rBot).toFixed(1)} ${bcCy}" fill="none" />`);
    }
    lines.push('  </defs>');

    // ========================================================================
    // 0. BACKDROP
    // ========================================================================
    if (backdrop !== 'transparent') {
      lines.push('  <g id="backdrop-layer">');
      if (backdrop === 'dark') {
        lines.push(`    <rect x="0" y="0" width="${width}" height="${height}" fill="#080c16" />`);
      } else {
        lines.push(`    <rect x="0" y="0" width="${width}" height="${height}" fill="url(#grad-space)" />`);
        lines.push(`    <ellipse cx="${Math.round(width * 0.68)}" cy="${Math.round(height * 0.12)}" rx="${Math.round(width * 0.26)}" ry="${Math.round(height * 0.17)}" fill="url(#neb-blue)" />`);
        lines.push(`    <ellipse cx="${Math.round(width * 0.16)}" cy="${Math.round(height * 0.50)}" rx="${Math.round(width * 0.22)}" ry="${Math.round(height * 0.32)}" fill="url(#neb-amber)" />`);
        lines.push(`    <ellipse cx="${Math.round(width * 0.52)}" cy="${Math.round(height * 0.90)}" rx="${Math.round(width * 0.28)}" ry="${Math.round(height * 0.17)}" fill="url(#neb-red)" />`);
        lines.push(buildStars(width, height));
      }
      lines.push('  </g>');
    }

    // ========================================================================
    // 1. TERRAIN LAYER (EXATO NO MATAR OU MORRER + 100% PROCEDURAL EM MAPAS CUSTOMIZADOS!)
    // ========================================================================
    if (showTerrains) {
      lines.push('  <g id="terrain-layer">');

      if (cityB.d) {
        lines.push('    <g id="terrain-city">');
        lines.push(`      <path d="${cityB.d}" fill="url(#grad-city)" />`);
        lines.push('      <g clip-path="url(#clip-city)">');
        lines.push(`        <rect x="0" y="0" width="${width}" height="${height}" fill="url(#pat-city-grid)" />`);
        if (hasKnownBoard) {
          lines.push(`        <g transform="translate(1112 424)" opacity="0.6">
            <circle cx="0" cy="0" r="46" fill="#0d2942" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="1.8" />
            <circle cx="0" cy="0" r="32" fill="#0ea5e9" fill-opacity="0.16" stroke="#7dd3fc" stroke-opacity="0.5" stroke-width="1.4" />
            <circle cx="0" cy="0" r="14" fill="#38bdf8" fill-opacity="0.22" />
          </g>`);
          lines.push('        <circle cx="718" cy="400" r="24" fill="#0e2a42" stroke="#38bdf8" stroke-opacity="0.25" stroke-width="1.3" />');
          lines.push('        <circle cx="1362" cy="396" r="26" fill="#0e2a42" stroke="#38bdf8" stroke-opacity="0.25" stroke-width="1.3" />');
        } else {
          lines.push(renderProceduralTerrainDetails('city', cityB.bounds));
        }
        lines.push('      </g>');
        lines.push(`      <path d="${cityB.d}" fill="none" stroke="#38bdf8" stroke-opacity="0.34" stroke-width="${(12 * s).toFixed(1)}" filter="url(#glow-soft)" />`);
        if (showRegionTitles) {
          lines.push(
            hasKnownBoard
              ? '      <text x="1045" y="92" text-anchor="middle" fill="#7dd3fc" stroke="#082f49" stroke-width="4" paint-order="stroke" font-family="system-ui, sans-serif" font-size="30" font-weight="900" letter-spacing="6" filter="url(#glow-title)">CIDADE</text>'
              : renderAutoRegionTitle('city', cityB.bounds, width, height, mainBounds.cx, mainBounds.cy, s, topology.objects)
          );
        }
        lines.push('    </g>');
      }

      if (mtnB.d) {
        lines.push('    <g id="terrain-mountain">');
        lines.push(`      <path d="${mtnB.d}" fill="url(#grad-mountain)" />`);
        lines.push('      <g clip-path="url(#clip-mountain)" fill="none" stroke="#4ade80" stroke-linecap="round">');
        if (hasKnownBoard) {
          lines.push(`        <g stroke-opacity="0.13" stroke-width="1.6">
            <path d="M 1570 430 Q 1675 340 1775 415 Q 1835 505 1740 580 Q 1630 620 1560 540 Q 1520 480 1570 430 Z" fill="#22c55e" fill-opacity="0.04" />
            <path d="M 1615 445 Q 1685 385 1745 435 Q 1785 495 1720 540 Q 1645 560 1605 505 Z" fill="#22c55e" fill-opacity="0.05" />
            <path d="M 1295 755 Q 1445 645 1610 710 Q 1745 785 1710 935 Q 1635 1065 1455 1035 Q 1275 985 1255 865 Q 1245 795 1295 755 Z" fill="#22c55e" fill-opacity="0.045" />
            <path d="M 1355 785 Q 1465 710 1575 765 Q 1665 825 1630 920 Q 1575 990 1460 970 Q 1345 935 1335 855 Z" fill="#22c55e" fill-opacity="0.05" />
            <path d="M 1415 815 Q 1485 770 1545 810 Q 1585 855 1545 905 Q 1475 930 1415 885 Z" fill="#4ade80" fill-opacity="0.045" />
            <path d="M 1520 1020 Q 1650 960 1755 1055 Q 1805 1175 1715 1255 Q 1605 1275 1530 1165 Q 1485 1090 1520 1020 Z" fill="#22c55e" fill-opacity="0.04" />
            <path d="M 1575 1065 Q 1655 1025 1715 1090 Q 1745 1165 1685 1205 Q 1610 1210 1575 1140 Z" fill="#4ade80" fill-opacity="0.045" />
          </g>`);
        } else {
          lines.push(renderProceduralTerrainDetails('mountain', mtnB.bounds));
        }
        lines.push('      </g>');
        lines.push(`      <path d="${mtnB.d}" fill="none" stroke="#22c55e" stroke-opacity="0.34" stroke-width="${(12 * s).toFixed(1)}" filter="url(#glow-soft)" />`);
        if (showRegionTitles) {
          lines.push(
            hasKnownBoard
              ? '      <text x="1842" y="852" text-anchor="middle" fill="#86efac" stroke="#052e16" stroke-width="4" paint-order="stroke" font-family="system-ui, sans-serif" font-size="29" font-weight="900" letter-spacing="5" transform="rotate(90 1842 852)" filter="url(#glow-title)">MONTANHA</text>'
              : renderAutoRegionTitle('mountain', mtnB.bounds, width, height, mainBounds.cx, mainBounds.cy, s, topology.objects)
          );
        }
        lines.push('    </g>');
      }

      if (landB.d) {
        lines.push('    <g id="terrain-landfill">');
        lines.push(`      <path d="${landB.d}" fill="url(#grad-landfill)" />`);
        lines.push('      <g clip-path="url(#clip-landfill)">');
        lines.push(`        <rect x="0" y="0" width="${width}" height="${height}" fill="url(#pat-landfill-plates)" />`);
        if (hasKnownBoard) {
          lines.push(`        <g transform="translate(1152 1038)" opacity="0.42">
            <circle cx="0" cy="0" r="56" fill="#0c2638" stroke="#38bdf8" stroke-width="1.6" />
            <circle cx="0" cy="0" r="36" fill="none" stroke="#38bdf8" stroke-dasharray="7 5" stroke-width="1.2" />
          </g>`);
        } else {
          lines.push(renderProceduralTerrainDetails('landfill', landB.bounds));
        }
        lines.push('      </g>');
        lines.push(`      <path d="${landB.d}" fill="none" stroke="#ef4444" stroke-opacity="0.34" stroke-width="${(12 * s).toFixed(1)}" filter="url(#glow-soft)" />`);
        if (showRegionTitles) {
          lines.push(
            hasKnownBoard
              ? '      <text x="984" y="1364" text-anchor="middle" fill="#fca5a5" stroke="#450a0a" stroke-width="4" paint-order="stroke" font-family="system-ui, sans-serif" font-size="27" font-weight="900" letter-spacing="6" filter="url(#glow-title)">LIXÃO</text>'
              : renderAutoRegionTitle('landfill', landB.bounds, width, height, mainBounds.cx, mainBounds.cy, s, topology.objects)
          );
        }
        lines.push('    </g>');
      }

      if (desB.d) {
        lines.push('    <g id="terrain-desert">');
        lines.push(`      <path d="${desB.d}" fill="url(#grad-desert)" />`);
        lines.push('      <g clip-path="url(#clip-desert)" fill="none">');
        if (hasKnownBoard) {
          lines.push('        <path d="M 160 440 Q 320 350 480 430 T 820 490" stroke="#fbbf24" stroke-opacity="0.16" stroke-width="26" stroke-linecap="round" />');
          lines.push('        <path d="M 150 615 Q 330 515 510 615 T 890 660" stroke="#f59e0b" stroke-opacity="0.14" stroke-width="30" stroke-linecap="round" />');
          lines.push('        <path d="M 160 795 Q 350 695 540 795 T 910 820" stroke="#fbbf24" stroke-opacity="0.15" stroke-width="28" stroke-linecap="round" />');
          lines.push('        <path d="M 170 970 Q 345 885 515 975 T 820 960" stroke="#f59e0b" stroke-opacity="0.14" stroke-width="26" stroke-linecap="round" />');
          lines.push('        <path d="M 200 1145 Q 345 1070 495 1135" stroke="#fbbf24" stroke-opacity="0.13" stroke-width="22" stroke-linecap="round" />');
          lines.push(`        <g stroke="#fef08a" stroke-opacity="0.18" stroke-width="1.4">
            <path d="M 190 428 Q 335 352 485 422 T 780 480" />
            <path d="M 170 600 Q 345 508 520 604 T 870 652" />
            <path d="M 175 782 Q 360 688 548 784 T 890 812" />
            <path d="M 185 958 Q 355 876 522 964 T 790 950" />
          </g>`);
        } else {
          lines.push(renderProceduralTerrainDetails('desert', desB.bounds));
        }
        lines.push('      </g>');
        lines.push(`      <path d="${desB.d}" fill="none" stroke="#facc15" stroke-opacity="0.34" stroke-width="${(12 * s).toFixed(1)}" filter="url(#glow-soft)" />`);
        if (showRegionTitles) {
          lines.push(
            hasKnownBoard
              ? '      <text x="150" y="758" text-anchor="middle" fill="#fef08a" stroke="#422006" stroke-width="4" paint-order="stroke" font-family="system-ui, sans-serif" font-size="29" font-weight="900" letter-spacing="6" transform="rotate(-90 150 758)" filter="url(#glow-title)">DESERTO</text>'
              : renderAutoRegionTitle('desert', desB.bounds, width, height, mainBounds.cx, mainBounds.cy, s, topology.objects)
          );
        }
        lines.push('    </g>');
      }

      lines.push('  </g>');
    }

    // ========================================================================
    // 2. BASE CENTRAL
    // ========================================================================
    if (showCentralBase) {
      const bcHtml = buildCentralBaseLayer(topology, s);
      if (bcHtml) lines.push(bcHtml);
    }

    // ========================================================================
    // 3. INTERIORS & BOARD LANDMARKS
    // ========================================================================
    lines.push('  <g id="interiors-layer">');
    const framedCompIndices = new Set([0]);

    if (showInteriorFrames) {
      if (nodeMap.has('int_posto_ent') && nodeMap.has('int_posto_kit')) {
        framedCompIndices.add(compIndexByNode.get('int_posto_ent'));
        const postoIds = ['int_posto_ent', 'int_posto_c1', 'int_posto_c2', 'int_posto_c3', 'int_posto_kit'].filter((id) => nodeMap.has(id));
        const pts = postoIds.map((id) => nodeMap.get(id).visualPos);
        const postoShell = `M ${pts[0].x + 14} ${pts[0].y} ` + pts.slice(1).map((p) => `L ${p.x} ${p.y}`).join(' ');
        const kitPt = nodeMap.get('int_posto_kit').visualPos;
        lines.push('    <g id="frame-posto-saude">');
        lines.push(`      <path d="${postoShell}" fill="none" stroke="#94a3b8" stroke-opacity="0.45" stroke-width="50" stroke-linecap="square" stroke-linejoin="round" />`);
        lines.push(`      <path d="${postoShell}" fill="none" stroke="#e2e8f0" stroke-opacity="0.16" stroke-width="44" stroke-linecap="square" stroke-linejoin="round" />`);
        lines.push(`      <path d="${postoShell}" fill="none" stroke="#0f1b2d" stroke-opacity="0.92" stroke-width="36" stroke-linecap="square" stroke-linejoin="round" />`);
        lines.push(`      <circle cx="${kitPt.x}" cy="${kitPt.y}" r="24" fill="#34d399" fill-opacity="0.14" stroke="#34d399" stroke-opacity="0.4" stroke-width="1.2" />`);
        lines.push(`      <text x="${Math.round((pts[0].x + pts[1].x) / 2 - 40)}" y="${pts[0].y - 36}" text-anchor="middle" fill="#bae6fd" fill-opacity="0.88" font-family="system-ui, sans-serif" font-size="11.5" font-weight="800" letter-spacing="1.6">POSTO DE SAÚDE AVANÇADO</text>`);
        lines.push('    </g>');
      }

      if (nodeMap.has('int_aviao_cabine') && nodeMap.has('int_aviao_traje')) {
        framedCompIndices.add(compIndexByNode.get('int_aviao_cabine'));
        const nose = nodeMap.get('int_aviao_cabine').visualPos;
        const tail = nodeMap.get('int_aviao_traje').visualPos;
        const mx = (nose.x + tail.x) / 2;
        const my = (nose.y + tail.y) / 2;
        const angleDeg = (Math.atan2(tail.y - nose.y, tail.x - nose.x) * 180) / Math.PI;
        const jetScale = distPts(nose, tail) / 294;
        lines.push('    <g id="frame-aviao">');
        lines.push(`      <g transform="translate(${mx.toFixed(1)} ${my.toFixed(1)}) rotate(${angleDeg.toFixed(2)}) scale(${jetScale.toFixed(3)})">`);
        lines.push(renderTransportJetShape(jetScale, true));
        lines.push('      </g>');
        lines.push(`      <text x="${(mx + 112 * jetScale).toFixed(1)}" y="${(my + 84 * jetScale).toFixed(1)}" text-anchor="start" fill="#fde68a" fill-opacity="0.9" font-family="system-ui, sans-serif" font-size="11.5" font-weight="800" letter-spacing="1.6">AVIÃO</text>`);
        lines.push('    </g>');
      }

      if (nodeMap.has('int_caverna_ent') && nodeMap.has('int_caverna_j1')) {
        framedCompIndices.add(compIndexByNode.get('int_caverna_ent'));
        if (nodeMap.has('int_caverna_sala')) framedCompIndices.add(compIndexByNode.get('int_caverna_sala'));
        const caveOutline = 'M 20 704 L 58 708 L 56 765 L 48 820 L 58 875 L 68 918 L 138 914 L 146 958 L 138 978 L 68 974 L 68 1084 L 128 1086 L 134 1140 L 68 1144 L 68 1218 L 116 1264 L 132 1326 L 128 1386 L 76 1386 L 72 1322 L 58 1312 L 52 1386 L 4 1386 L 4 1318 L 28 1265 L 18 1220 L 18 935 L 4 826 L 14 765 Z';
        lines.push('    <g id="frame-caverna">');
        lines.push(`      <path d="${caveOutline}" fill="url(#grad-cave)" stroke="#ca8a04" stroke-opacity="0.55" stroke-width="2" stroke-linejoin="round" />`);
        lines.push(`      <path d="${caveOutline}" fill="none" stroke="#fef08a" stroke-opacity="0.12" stroke-width="5" stroke-linejoin="round" />`);
        lines.push('      <text x="108" y="810" text-anchor="middle" fill="#fde68a" fill-opacity="0.86" font-family="system-ui, sans-serif" font-size="11" font-weight="800" letter-spacing="1.5" transform="rotate(90 108 810)">CAVERNA SAGRADA</text>');
        lines.push('    </g>');
      }

      if (nodeMap.has('int_lab_ent') && nodeMap.has('int_lab_simb_hub')) {
        framedCompIndices.add(compIndexByNode.get('int_lab_ent'));
        framedCompIndices.add(compIndexByNode.get('int_lab_simb_hub'));
        const simbRoom = 'M 1894 244 H 1944 V 304 H 1994 V 356 H 1898 V 414 H 1860 V 356 H 1824 V 304 H 1894 Z';
        lines.push('    <g id="frame-laboratorio">');
        lines.push('      <rect x="1902" y="376" width="94" height="176" rx="8" fill="url(#grad-lab-grid)" stroke="#4ade80" stroke-opacity="0.45" stroke-width="1.8" />');
        lines.push(`      <path d="${simbRoom}" fill="#141e2b" stroke="#94a3b8" stroke-opacity="0.58" stroke-width="1.8" stroke-linejoin="round" />`);
        lines.push('      <circle cx="1846" cy="326" r="22" fill="#38bdf8" fill-opacity="0.16" />');
        lines.push('      <circle cx="1918" cy="267" r="22" fill="#ef4444" fill-opacity="0.16" />');
        lines.push('      <circle cx="1975" cy="331" r="22" fill="#f8fafc" fill-opacity="0.14" />');
        lines.push('      <text x="1936" y="598" text-anchor="middle" fill="#86efac" fill-opacity="0.9" font-family="system-ui, sans-serif" font-size="11.5" font-weight="800" letter-spacing="1.6">LABORATÓRIO</text>');
        lines.push('    </g>');
      }

      if (nodeMap.has('int_inst_ent') && nodeMap.has('int_robo_energz')) {
        ['int_inst_ent', 'int_inst_inf_c', 'int_inst_portal_a', 'int_robo_portal_b'].forEach((id) => {
          if (nodeMap.has(id)) framedCompIndices.add(compIndexByNode.get(id));
        });
        const instRoom = 'M 720 1328 H 866 V 1372 H 768 V 1390 H 1022 V 1506 H 974 V 1436 H 904 V 1508 H 720 V 1468 H 858 V 1436 H 720 V 1328 Z';
        lines.push('    <g id="frame-instalacao-robo">');
        lines.push(`      <path d="${instRoom}" fill="url(#grad-bunker-mesh)" stroke="#ef4444" stroke-opacity="0.45" stroke-width="1.8" stroke-linejoin="round" />`);
        lines.push('      <rect x="1090" y="1328" width="372" height="178" rx="8" fill="url(#grad-bunker-mesh)" stroke="#ef4444" stroke-opacity="0.45" stroke-width="1.8" />');
        lines.push('      <rect x="1178" y="1366" width="234" height="18" rx="4" fill="#070b14" stroke="#475569" stroke-opacity="0.65" stroke-width="1.4" />');
        lines.push('      <rect x="1092" y="1434" width="320" height="22" rx="4" fill="#070b14" stroke="#475569" stroke-opacity="0.65" stroke-width="1.4" />');
        lines.push('      <circle cx="1342" cy="1409" r="28" fill="#38bdf8" fill-opacity="0.14" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="1.2" />');
        lines.push('      <text x="688" y="1508" text-anchor="end" fill="#fca5a5" fill-opacity="0.88" font-family="system-ui, sans-serif" font-size="11.5" font-weight="800" letter-spacing="1.4">INSTALAÇÃO SECRETA</text>');
        lines.push('      <text x="1478" y="1352" text-anchor="start" fill="#fca5a5" fill-opacity="0.88" font-family="system-ui, sans-serif" font-size="11.5" font-weight="800" letter-spacing="1.4">ROBÔ ENERGZ 700</text>');
        lines.push('    </g>');
      }

      // Molduras procedurais para TODOS os interiores customizados criados pelo usuário!
      comps.forEach((members, idx) => {
        if (framedCompIndices.has(idx) || members.length === 0) return;
        const memberSet = new Set(members);
        const compNodes = members.map((id) => nodeMap.get(id)).filter(Boolean);
        const compPaths = topology.paths.filter((p) => memberSet.has(p.fromNodeId) && memberSet.has(p.toNodeId));
        const ptl = portalByCompIdx.get(idx) || null;
        const style = inferProceduralInteriorStyle(ptl, compNodes);
        const titleLabel = ptl && ptl.label ? ptl.label : '';
        const frameHtml = renderProceduralInteriorFrame(style, members, compPaths, nodeMap, titleLabel, s);
        if (frameHtml) lines.push(frameHtml);
      });
    }

    if (hasKnownBoard && showObjectArt) {
      lines.push('    <g id="board-landmarks-art">');
      lines.push(`      <g transform="translate(574 282)">${renderBoardLandmarkArt('posto_saude', true)}</g>`);
      lines.push('      <g transform="translate(362 678) rotate(-42) scale(0.32)">');
      lines.push(renderTransportJetShape(0.32, false));
      lines.push('      </g>');
      lines.push(`      <g transform="translate(724 634)">${renderBoardLandmarkArt('caverna', true)}</g>`);
      lines.push(`      <g transform="translate(1628 592)">${renderBoardLandmarkArt('laboratorio', true)}</g>`);
      lines.push(`      <g transform="translate(912 1134)">${renderBoardLandmarkArt('inst_secreta', true)}</g>`);
      lines.push('    </g>');
    }

    lockedPortals.forEach(({ a, b, d }) => {
      const pa = a.visualPos;
      const pb = b.visualPos;
      [pa, pb].forEach((pt) => {
        lines.push(`    <g transform="translate(${pt.x} ${pt.y})">
      <circle cx="0" cy="0" r="${(20 * s).toFixed(1)}" fill="url(#grad-portal-orb)" stroke="#38bdf8" stroke-width="${(2 * s).toFixed(1)}" />
      <circle cx="0" cy="0" r="${(13 * s).toFixed(1)}" fill="none" stroke="#a5f3fc" stroke-width="${(1.5 * s).toFixed(1)}" stroke-dasharray="6 4" />
      <circle cx="0" cy="0" r="${(6 * s).toFixed(1)}" fill="#22d3ee" fill-opacity="0.55" />
    </g>`);
      });
      if (d <= 220 * s) {
        const mx = (pa.x + pb.x) / 2;
        const my = (pa.y + pb.y) / 2;
        const ang = (Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180) / Math.PI;
        const halfArrow = Math.max(12, d / 2 - 26 * s);
        lines.push(`    <g transform="translate(${mx.toFixed(1)} ${my.toFixed(1)}) rotate(${ang.toFixed(1)})">
      <path d="M ${(-halfArrow).toFixed(1)} 0 L ${(-halfArrow + 9 * s).toFixed(1)} ${(-6 * s).toFixed(1)} V ${(-2.5 * s).toFixed(1)} H ${(halfArrow - 9 * s).toFixed(1)} V ${(-6 * s).toFixed(1)} L ${halfArrow.toFixed(1)} 0 L ${(halfArrow - 9 * s).toFixed(1)} ${(6 * s).toFixed(1)} V ${(2.5 * s).toFixed(1)} H ${(-halfArrow + 9 * s).toFixed(1)} V ${(6 * s).toFixed(1)} Z" fill="#38bdf8" fill-opacity="0.88" stroke="#e0f2fe" stroke-width="1" />
    </g>`);
        lines.push(`    <text x="${mx.toFixed(1)}" y="${(my - 26 * s).toFixed(1)}" text-anchor="middle" fill="#7dd3fc" font-family="system-ui, sans-serif" font-size="${(11.5 * s).toFixed(1)}" font-weight="800" letter-spacing="1.6">PORTAL</text>`);
      }
    });

    lines.push('  </g>');

    // ========================================================================
    // 3.5. OPCIONAL: LINHAS DE PORTAIS
    // ========================================================================
    if (includePortals && topology.portals.length > 0) {
      lines.push('  <g id="portals-layer" fill="none" stroke-linecap="round">');
      topology.portals.forEach((ptl) => {
        const a = nodeMap.get(ptl.fromNodeId);
        const b = nodeMap.get(ptl.toNodeId);
        if (!a || !b) return;
        const pColor = ptl.requiresExplorationItem ? '#fbbf24' : '#c084fc';
        lines.push(`    <line x1="${a.visualPos.x}" y1="${a.visualPos.y}" x2="${b.visualPos.x}" y2="${b.visualPos.y}" stroke="#090c12" stroke-opacity="0.85" stroke-width="${(9 * s).toFixed(1)}" />`);
        lines.push(`    <line id="${escapeXml(ptl.id)}" data-from="${escapeXml(ptl.fromNodeId)}" data-to="${escapeXml(ptl.toNodeId)}" data-bidirectional="${ptl.bidirectional}" data-cost="${ptl.costMeters}" x1="${a.visualPos.x}" y1="${a.visualPos.y}" x2="${b.visualPos.x}" y2="${b.visualPos.y}" stroke="${pColor}" stroke-width="${(4 * s).toFixed(1)}" stroke-dasharray="7 5" />`);
      });
      lines.push('  </g>');
    }

    // ========================================================================
    // 4. PATHS LAYER
    // ========================================================================
    lines.push('  <g id="paths-layer" fill="none" stroke-linecap="round" stroke-linejoin="round">');
    topology.paths.forEach((p) => {
      const d = buildPathSvgD(p, nodeMap);
      if (!d) return;
      const color = getRegionColor(p.regionId);
      lines.push(`    <path d="${d}" stroke="${color}" stroke-opacity="0.2" stroke-width="${(19 * s).toFixed(1)}" />`);
      lines.push(`    <path id="casing-${escapeXml(p.id)}" d="${d}" stroke="#070a12" stroke-opacity="0.9" stroke-width="${(13.5 * s).toFixed(1)}" />`);
      lines.push(`    <path id="${escapeXml(p.id)}" data-region="${escapeXml(p.regionId)}" data-curve="${escapeXml(p.curveType)}" data-steps="${p.intermediateSteps}" data-meters="${p.lengthMeters}" d="${d}" stroke="${color}" stroke-opacity="0.95" stroke-width="${(8.5 * s).toFixed(1)}" />`);
    });
    lines.push('  </g>');

    // ========================================================================
    // 5. CASAS INTERMEDIÁRIAS
    // ========================================================================
    if (includeMeterDots) {
      lines.push('  <g id="casas-layer">');
      topology.paths.forEach((p) => {
        const color = getRegionColor(p.regionId);
        sampleUniformStepDots(p, nodeMap).forEach((dot) => {
          lines.push(`    <circle id="${escapeXml(p.id)}-m${dot.meter}" cx="${dot.x.toFixed(1)}" cy="${dot.y.toFixed(1)}" r="${(6.2 * s).toFixed(1)}" fill="${color}" stroke="#070a12" stroke-width="${(2.1 * s).toFixed(1)}" />`);
          lines.push(`    <circle cx="${(dot.x - 1.6 * s).toFixed(1)}" cy="${(dot.y - 1.6 * s).toFixed(1)}" r="${(1.5 * s).toFixed(1)}" fill="#ffffff" fill-opacity="0.45" />`);
        });
      });
      lines.push('  </g>');
    }

    // ========================================================================
    // 6. CONNECTION POINTS, CASAS NORMAIS, SPAWNS & HALOS DE ACESSO
    // ========================================================================
    lines.push('  <g id="connection-points-layer">');
    topology.connectionPoints.forEach((cp) => {
      const color = getRegionColor(cp.regionId);
      const { x, y } = cp.visualPos;
      const isPC = cp.isConnectionPoint !== false;
      const hasSpawn = cp.spawnNumber !== null && cp.spawnNumber !== undefined;
      const accessCol = includeAccessLinks ? accessHighlightNodes.get(cp.id) : null;

      if (accessCol) {
        const hr = (isPC ? 15.5 : 11.2) * s;
        lines.push(`    <circle cx="${x}" cy="${y}" r="${(hr + 2.5 * s).toFixed(1)}" fill="${accessCol}" fill-opacity="0.22" />`);
        lines.push(`    <circle cx="${x}" cy="${y}" r="${hr.toFixed(1)}" fill="none" stroke="#ffffff" stroke-opacity="0.9" stroke-width="${(1.8 * s).toFixed(1)}" stroke-dasharray="${(4 * s).toFixed(1)} ${(2.5 * s).toFixed(1)}" />`);
      }

      if (isPC) {
        lines.push(`    <circle cx="${x}" cy="${y}" r="${(13.5 * s).toFixed(1)}" fill="${color}" fill-opacity="0.22" />`);
        lines.push(`    <circle id="${escapeXml(cp.id)}" data-is-pc="true"${hasSpawn ? ` data-spawn="${escapeXml(cp.spawnNumber)}"` : ''} cx="${x}" cy="${y}" r="${(10.2 * s).toFixed(1)}" fill="#0b1324" stroke="${color}" stroke-width="${(3.6 * s).toFixed(1)}" />`);
        if (!hasSpawn) {
          lines.push(`    <circle cx="${x}" cy="${y}" r="${(3.6 * s).toFixed(1)}" fill="${color}" fill-opacity="0.85" />`);
        }
      } else if (hasSpawn) {
        lines.push(`    <circle cx="${x}" cy="${y}" r="${(12.5 * s).toFixed(1)}" fill="${color}" fill-opacity="0.25" />`);
        lines.push(`    <circle id="${escapeXml(cp.id)}" data-is-pc="false" data-spawn="${escapeXml(cp.spawnNumber)}" cx="${x}" cy="${y}" r="${(9.5 * s).toFixed(1)}" fill="#0b1324" stroke="${color}" stroke-width="${(3.0 * s).toFixed(1)}" />`);
      } else {
        lines.push(`    <circle id="${escapeXml(cp.id)}" data-is-pc="false" cx="${x}" cy="${y}" r="${(6.2 * s).toFixed(1)}" fill="${color}" stroke="#070a12" stroke-width="${(2.1 * s).toFixed(1)}" />`);
        lines.push(`    <circle cx="${(x - 1.6 * s).toFixed(1)}" cy="${(y - 1.6 * s).toFixed(1)}" r="${(1.5 * s).toFixed(1)}" fill="#ffffff" fill-opacity="0.45" />`);
      }

      if (hasSpawn) {
        lines.push(`    <text x="${x}" y="${(y + 4 * s).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="${(11 * s).toFixed(1)}" font-weight="900">${escapeXml(cp.spawnNumber)}</text>`);
      }
    });
    lines.push('  </g>');

    // ========================================================================
    // 6.5. CAMADA DE ACESSOS CLAROS
    // ========================================================================
    if (includeAccessLinks) {
      lines.push('  <g id="access-links-layer">');

      objectAccessLinks.forEach(({ obj, node, color, startTrim }) => {
        const isPC = node.isConnectionPoint !== false;
        const arrow = renderShortPointerArrow(obj.visualPos, node.visualPos, color, {
          startTrim,
          endTrim: (isPC ? 16 : 11.5) * s,
          dashed: true,
          scale: s
        });
        if (arrow) lines.push(arrow);
      });

      shortInternalPortals.forEach(({ a, b }) => {
        const pa = a.visualPos;
        const pb = b.visualPos;
        const color = getRegionColor(a.regionId);
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const d = Math.hypot(dx, dy);
        if (d < 16) return;
        const ux = dx / d;
        const uy = dy / d;
        const x1 = pa.x + ux * 10 * s;
        const y1 = pa.y + uy * 10 * s;
        const x2 = pb.x - ux * 10 * s;
        const y2 = pb.y - uy * 10 * s;
        const mx = (pa.x + pb.x) / 2;
        const my = (pa.y + pb.y) / 2;
        lines.push(`    <g>
      <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#070a12" stroke-width="${(6 * s).toFixed(1)}" stroke-linecap="round" />
      <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="${(2.6 * s).toFixed(1)}" stroke-dasharray="${(4.5 * s).toFixed(1)} ${(3.5 * s).toFixed(1)}" stroke-linecap="round" />
      <circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="${(4.2 * s).toFixed(1)}" fill="#0b1324" stroke="#ffffff" stroke-width="${(1.4 * s).toFixed(1)}" />
    </g>`);
      });

      interiorEntryPortals.forEach(({ ptl, boardNode, intNode, code, color, known }) => {
        const bp = boardNode.visualPos;
        const ip = intNode.visualPos;
        let bDx, bDy, iDx, iDy, shortLbl;
        if (known) {
          bDx = known.boardDx * s;
          bDy = known.boardDy * s;
          iDx = known.intDx * s;
          iDy = known.intDy * s;
          shortLbl = ptl.label || known.shortLabel;
        } else {
          const dirToIntX = ip.x - bp.x;
          const dirToIntY = ip.y - bp.y;
          const len = Math.hypot(dirToIntX, dirToIntY) || 1;
          bDx = (dirToIntX / len) * 34 * s;
          bDy = (dirToIntY / len) * 34 * s;
          iDx = -(dirToIntX / len) * 34 * s;
          iDy = -(dirToIntY / len) * 34 * s;
          shortLbl = ptl.label || `Local ${code}`;
        }
        lines.push(renderAccessBadge({ x: bp.x + bDx, y: bp.y + bDy }, boardNode, code, shortLbl, color, s));
        lines.push(renderAccessBadge({ x: ip.x + iDx, y: ip.y + iDy }, intNode, code, '', color, s));
      });

      lines.push('  </g>');
    }

    // ========================================================================
    // 7. OBJECTS LAYER
    // ========================================================================
    if (topology.objects.length > 0) {
      lines.push('  <g id="objects-layer">');
      topology.objects.forEach((obj) => {
        const { x, y } = obj.visualPos;
        const lay = KNOWN_OBJECT_LAYOUT[obj.id];
        const artId = showObjectArt ? resolveObjectArtId(obj) : 'badge';
        const artMeta = ART_CATALOG_MAP[artId];
        const objScale = Math.max(0.5, Math.min(2.2, Number(obj.artScale) || 1));
        const objRot = Math.max(-180, Math.min(180, Math.round(Number(obj.artRotation) || 0)));
        const half = (lay ? lay.trim : (artMeta ? artMeta.trim : 16)) * objScale * s;

        let dx = 0;
        let dy = (Math.round(half) + 12 * s);
        let anchor = 'middle';
        let labelText = obj.name || 'Objeto';

        if (lay && objScale === 1) {
          dx = lay.dx * s;
          dy = lay.dy * s;
          anchor = lay.anchor;
          labelText = lay.short || labelText;
        } else {
          if (x < 85 * s) { dx = half + 6 * s; dy = 4 * s; anchor = 'start'; }
          else if (x > width - 85 * s) { dx = -(half + 6 * s); dy = 4 * s; anchor = 'end'; }
          if (y > height - 32 * s) { dy = -(half + 8 * s); }
        }

        const rotAttr = objRot ? ` rotate(${objRot})` : '';
        lines.push('    <g>');
        lines.push(`      <g transform="translate(${x} ${y}) scale(${(s * objScale).toFixed(3)})${rotAttr}">${renderArtById(artId, obj.kind)}</g>`);
        lines.push(`      <rect id="${escapeXml(obj.id)}" data-kind="${escapeXml(obj.kind)}" data-art="${escapeXml(artId)}" data-node="${escapeXml(obj.nodeId || '')}" x="${(x - half).toFixed(1)}" y="${(y - half).toFixed(1)}" width="${(half * 2).toFixed(1)}" height="${(half * 2).toFixed(1)}" rx="${(7 * s).toFixed(1)}" fill="transparent" />`);
        lines.push(`      <text x="${(x + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${anchor}" fill="#f8fafc" stroke="#070a12" stroke-width="${(3.2 * s).toFixed(1)}" paint-order="stroke" font-family="system-ui, sans-serif" font-size="${(11 * s).toFixed(1)}" font-weight="800">${escapeXml(labelText)}</text>`);
        lines.push('    </g>');
      });
      lines.push('  </g>');
    }

    lines.push('</svg>');
    return lines.join('\n');
  }

  window.KodMapSvgExporter = {
    BACKDROP_THEMES,
    INTERIOR_STYLES,
    OBJECT_ART_CATALOG,
    ART_CATALOG_MAP,
    resolveObjectArtId,
    renderArtThumbnailSvg,
    generateStyledMapSvg
  };
})();
