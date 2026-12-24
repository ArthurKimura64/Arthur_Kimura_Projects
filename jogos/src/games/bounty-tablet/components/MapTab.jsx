'use client';

import { useState, useEffect, useMemo, useRef, useCallback, memo } from 'react';
import {
  clamp,
  getSquadPower,
  autoSelectHunters,
  analyzeTreasureClues,
  getActiveDistrictSynergies,
  isSectorFrontierForTeam,
} from '../engine/utils.js';
import {
  ACTION_TYPES,
  TEAM_STATUS,
  HUNTER_STATUS,
  SCAN_STATUS,
  TASK_TYPE,
} from '../engine/core/constants.js';
import { getTwoAxisSiegePreview } from '../engine/core/minigameEngine.js';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import MapInspectorPanel from './MapInspectorPanel';
import ui from './fieldDeck.module.css';

const MIN_ZOOM = 1;
const MAX_ZOOM = 2.8;
const ZOOM_STEP = 0.35;

const TIER_COLOR = {
  1: '#8b9687',
  2: '#5ba4b0',
  3: '#d97f42',
  4: '#eab042',
};

const ZONE_META = {
  OESTE_PORTUARIO: { label: 'ZONA PORTUÁRIA', fill: 'rgba(91, 164, 176, 0.045)', stroke: '#233336' },
  NORTE_CITADELA:  { label: 'CITADELA NORTE', fill: 'rgba(234, 176, 66, 0.045)', stroke: '#3a301a' },
  CENTRO_METRO:    { label: 'NÚCLEO METRÔ',   fill: 'rgba(98, 195, 112, 0.040)', stroke: '#223325' },
  SUL_PERIFERIA:   { label: 'SETOR SUL',      fill: 'rgba(217, 127, 66, 0.040)', stroke: '#36271c' },
};

function getDistrictPolygons({ hasNorthExt = false, hasWestExt = false }) {
  const westX = hasWestExt ? -192 : 18;
  const southWestX = hasWestExt ? -148 : 60;
  const northY = hasNorthExt ? -112 : 22;
  const labelTopY = hasNorthExt ? -88 : 44;

  return [
    {
      id: 'OESTE_PORTUARIO',
      points: hasNorthExt
        ? `${westX},${northY} 316,${northY} 316,18 415,22 400,152 228,162 228,452 ${westX},452`
        : `${westX},22 415,22 400,152 228,162 228,452 ${westX},452`,
      labelX: westX + 22,
      labelY: labelTopY,
    },
    {
      id: 'NORTE_CITADELA',
      points: hasNorthExt
        ? `326,${northY} 1068,${northY} 1068,318 655,318 655,156 428,156 428,18 326,12`
        : '428,22 1068,22 1068,318 655,318 655,156 428,156',
      labelX: 1048,
      labelY: labelTopY,
      anchor: 'end',
    },
    {
      id: 'CENTRO_METRO',
      points: '238,165 645,165 655,436 238,436',
      labelX: 442,
      labelY: 184,
      anchor: 'middle',
    },
    {
      id: 'SUL_PERIFERIA',
      points: `${southWestX},466 665,450 675,326 1068,326 1068,594 ${southWestX},594`,
      labelX: 1048,
      labelY: 580,
      anchor: 'end',
    },
  ];
}

// Camada topográfica estática memoizada: zero reconciliação no React a cada tick de 1s!
const MapBackdrop = memo(function MapBackdrop({ hasNorthExt = false, hasWestExt = false }) {
  const districtPolygons = useMemo(
    () => getDistrictPolygons({ hasNorthExt, hasWestExt }),
    [hasNorthExt, hasWestExt]
  );
  const canalPath = hasWestExt
    ? 'M -240 460 C -60 448, 180 468, 360 424 C 540 444, 780 462, 1140 454'
    : 'M -40 448 C 190 468, 360 420, 560 444 C 740 465, 890 432, 1140 456';

  return (
    <g pointerEvents="none">
      <defs>
        <pattern id="milGridFinal" width="44" height="44" patternUnits="userSpaceOnUse">
          <path d="M 44 0 L 0 0 0 44" fill="none" stroke="#141914" strokeWidth="1" />
          <circle cx="0" cy="0" r="1" fill="#252e24" />
        </pattern>
        <linearGradient id="canalGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#0b181b" stopOpacity="0.85" />
          <stop offset="50%" stopColor="#10252a" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#0b181b" stopOpacity="0.85" />
        </linearGradient>
      </defs>

      <rect x="-420" y="-340" width="2100" height="1400" fill="url(#milGridFinal)" />

      <g opacity="0.22">
        <circle cx="545" cy="295" r="175" fill="none" stroke="#2c3a2b" strokeWidth="1" strokeDasharray="4 6" />
        <circle cx="545" cy="295" r="335" fill="none" stroke="#232e23" strokeWidth="1" strokeDasharray="3 8" />
        <circle cx="545" cy="295" r="495" fill="none" stroke="#1b241b" strokeWidth="1" />
        {(hasNorthExt || hasWestExt) && (
          <circle cx="545" cy="295" r="655" fill="none" stroke="#171f17" strokeWidth="1" strokeDasharray="2 10" />
        )}
      </g>

      {districtPolygons.map((d) => {
        const zm = ZONE_META[d.id];
        return (
          <g key={d.id}>
            <polygon points={d.points} fill={zm.fill} stroke={zm.stroke} strokeWidth="1.2" strokeDasharray="6 6" />
            <text
              x={d.labelX}
              y={d.labelY}
              textAnchor={d.anchor || 'start'}
              fill="#4d5a4c"
              fontSize="10.5"
              fontFamily="monospace"
              fontWeight="800"
              letterSpacing="2"
            >
              {zm.label}
            </text>
          </g>
        );
      })}

      <path
        d={canalPath}
        fill="none"
        stroke="url(#canalGrad)"
        strokeWidth="22"
        strokeLinecap="round"
      />
      <path
        d={canalPath}
        fill="none"
        stroke="#1c3c44"
        strokeWidth="1.2"
        strokeDasharray="10 8"
        opacity="0.7"
      />
    </g>
  );
});

// Linha de conexão memoizada: só redesenha se destaque ou rota mudar
const MapEdge = memo(function MapEdge({ x1, y1, x2, y2, isHint, isContractRoute, isNeighborEdge }) {
  return (
    <line
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      pointerEvents="none"
      stroke={isHint ? '#eab042' : isContractRoute ? '#53b0be' : isNeighborEdge ? '#b9b2a1' : '#252d25'}
      strokeWidth={isHint ? 3.2 : isContractRoute ? 2.8 : isNeighborEdge ? 2.4 : 1.4}
      strokeDasharray={isHint ? '8 5' : isContractRoute ? '6 5' : undefined}
      opacity={isHint || isContractRoute || isNeighborEdge ? 0.95 : 0.45}
      className={isHint || isContractRoute ? ui.routeFlow : undefined}
    />
  );
});

// Nó de setor memoizado (apenas props primitivas + callbacks estáveis):
// no tick de 1s e no arraste/pinch do mapa, só setores que mudaram são reconciliados!
const SectorNode = memo(function SectorNode({
  id,
  name,
  tier,
  x,
  y,
  ownerTeamId,
  ownerColorHex,
  ownerText,
  garrisonPower,
  hasMiner,
  minerDisabled,
  isMine,
  shieldSeconds,
  isSelected,
  isNeighbor,
  scanStatus,
  isSuspect,
  isRuledOut,
  isContractTarget,
  siegeCount,
  hasReclash,
  siegeAttackerPower,
  siegeDefenderPower,
  siegeRemaining,
  siegeTotal,
  captureCodename,
  captureColor,
  captureRemaining,
  captureTotal,
  scanRemaining,
  scanTotal,
  incomeVal,
  onTap,
  onKeySelect,
}) {
  const tierCol = TIER_COLOR[tier];
  const hasSiege = siegeTotal > 0;
  const hasCapture = captureTotal > 0;
  const hasScan = scanTotal > 0;

  let clueText = null;
  let clueBg = null;
  let clueFg = null;
  if (scanStatus === SCAN_STATUS.CONFIRMED) {
    clueText = '★ TESOURO';
    clueBg = '#de5246';
    clueFg = '#090b09';
  } else if (scanStatus === SCAN_STATUS.RESIDUAL) {
    clueText = '▲ SINAL';
    clueBg = '#eab042';
    clueFg = '#090b09';
  } else if (scanStatus === SCAN_STATUS.NEGATIVE) {
    clueText = '∅ VAZIO';
    clueBg = '#242a23';
    clueFg = '#9ca698';
  } else if (isSuspect) {
    clueText = '? SUSPEITO';
    clueBg = '#f3c65f';
    clueFg = '#090b09';
  } else if (isRuledOut) {
    clueText = '× DESC.';
    clueBg = '#151915';
    clueFg = '#788274';
  }

  let fillHex = '#101410';
  if (scanStatus === SCAN_STATUS.CONFIRMED) fillHex = '#2f1013';
  else if (scanStatus === SCAN_STATUS.RESIDUAL) fillHex = '#2b200b';
  else if (isSuspect) fillHex = '#231c0b';
  else if (isMine) fillHex = '#102114';
  else if (ownerTeamId) fillHex = '#1b1514';

  const isImportant =
    isSelected ||
    isNeighbor ||
    hasSiege ||
    isSuspect ||
    isContractTarget ||
    scanStatus === SCAN_STATUS.CONFIRMED ||
    hasCapture;
  const nodeOpacity = isImportant ? 1 : 0.68;

  let barPct = 0;
  let barColor = null;
  if (hasSiege) {
    barPct = Math.round(((siegeTotal - siegeRemaining) / Math.max(1, siegeTotal)) * 100);
    barColor = '#de5246';
  } else if (hasCapture) {
    barPct = Math.round(((captureTotal - captureRemaining) / Math.max(1, captureTotal)) * 100);
    barColor = captureColor;
  } else if (hasScan) {
    barPct = Math.round(((scanTotal - scanRemaining) / Math.max(1, scanTotal)) * 100);
    barColor = '#eab042';
  }

  return (
    <g
      transform={`translate(${x}, ${y})`}
      role="button"
      tabIndex={0}
      aria-pressed={isSelected}
      aria-label={`${name}, nível ${tier}, ${ownerText}, poder ${garrisonPower}`}
      onClick={() => onTap(id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onKeySelect(id);
        }
      }}
      opacity={nodeOpacity}
      className="cursor-pointer focus:outline-none transition-opacity duration-150"
    >
      {(hasSiege || scanStatus === SCAN_STATUS.CONFIRMED) && (
        <polygon
          points="-80,-39 70,-39 80,-29 80,39 -80,39"
          fill="none"
          stroke="#de5246"
          strokeWidth={hasSiege ? 3 : 2.2}
          className={ui.siegePulse}
        />
      )}

      {/* Área de toque ampliada invisível para facilitar o clique em celulares e tablets */}
      <rect x="-86" y="-44" width="172" height="88" fill="transparent" />

      <polygon
        points="-76,-35 66,-35 76,-25 76,35 -76,35"
        fill={fillHex}
        stroke={hasSiege || scanStatus === SCAN_STATUS.CONFIRMED ? '#de5246' : isSuspect ? '#eab042' : ownerColorHex}
        strokeWidth={ownerTeamId || hasSiege || isSuspect ? 2.4 : 1.3}
      />

      <rect x="-76" y="-35" width="5" height="70" fill={tierCol} />

      <g transform="translate(-65, -26)">
        {Array.from({ length: 4 }, (_, i) => (
          <rect key={i} x={i * 6} y="0" width="4" height="4" fill={i < tier ? tierCol : '#222821'} />
        ))}
      </g>

      {isContractTarget && (
        <g transform="translate(-32, -24)">
          <text fill="#eab042" fontSize="11" fontFamily="monospace" fontWeight="900">◈</text>
        </g>
      )}

      <text x="2" y="-5" textAnchor="middle" fill="#f0eadc" fontSize="12.5" fontWeight="700">
        {name}
      </text>

      {hasSiege ? (
        <text x="2" y="14" textAnchor="middle" fill="#f2958d" fontSize="10.5" fontFamily="monospace" fontWeight="900">
          {siegeCount >= 2
            ? `DISPUTA ${siegeCount}× • ${siegeRemaining}s`
            : hasReclash
            ? `DESEMPATE • ${siegeRemaining}s`
            : `CERCO P${siegeAttackerPower}v${siegeDefenderPower} • ${siegeRemaining}s`}
        </text>
      ) : hasCapture ? (
        <text x="2" y="14" textAnchor="middle" fill={captureColor} fontSize="10.5" fontFamily="monospace" fontWeight="800">
          {captureCodename.slice(0, 6).toUpperCase()} • {captureRemaining}s
        </text>
      ) : hasScan ? (
        <text x="2" y="14" textAnchor="middle" fill="#eab042" fontSize="10.5" fontFamily="monospace" fontWeight="800">
          SCAN • {scanRemaining}s
        </text>
      ) : ownerTeamId ? (
        <text x="2" y="14" textAnchor="middle" fill={ownerColorHex} fontSize="11" fontFamily="monospace" fontWeight="800">
          {ownerText} • P{garrisonPower}
        </text>
      ) : (
        <text x="2" y="14" textAnchor="middle" fill={tierCol} fontSize="10.5" fontFamily="monospace" fontWeight="700">
          +$ {incomeVal}/s
        </text>
      )}

      {barColor && (
        <g transform="translate(-70, 25)">
          <rect x="0" y="0" width="140" height="4" fill="#1b201b" />
          <rect x="0" y="0" width={Math.max(6, (140 * barPct) / 100)} height="4" fill={barColor} />
        </g>
      )}

      {(siegeCount >= 2 || hasReclash) && (
        <g transform="translate(0, -37)">
          <rect
            x="-44"
            y="-7"
            width="88"
            height="14"
            fill={siegeCount >= 2 ? '#de5246' : '#d97f42'}
            stroke="#090b09"
            strokeWidth="1.2"
          />
          <text y="3" textAnchor="middle" fill="#090b09" fontSize="8.5" fontFamily="monospace" fontWeight="900">
            {siegeCount >= 2 ? `⚔ DISPUTA ${siegeCount}×` : '⚔ DESEMPATE'}
          </text>
        </g>
      )}

      {clueText && (
        <g transform="translate(0, 34)">
          <rect x="-50" y="-8" width="100" height="15" fill={clueBg} stroke="#090b09" strokeWidth="1.2" />
          <text y="3" textAnchor="middle" fill={clueFg} fontSize="9" fontFamily="monospace" fontWeight="900">
            {clueText}
          </text>
        </g>
      )}

      {hasMiner && (
        <g transform="translate(62, -23)">
          <rect
            x="-8.5"
            y="-8.5"
            width="17"
            height="17"
            fill={minerDisabled ? '#3a2322' : isMine ? '#62c370' : '#eab042'}
            stroke={minerDisabled ? '#de5246' : '#090b09'}
            strokeWidth="1.4"
          />
          <text y="3.5" textAnchor="middle" fill={minerDisabled ? '#f2958d' : '#090b09'} fontSize="11" fontFamily="monospace" fontWeight="900">
            {minerDisabled ? '×' : '$'}
          </text>
        </g>
      )}

      {shieldSeconds > 0 && (
        <g transform="translate(42, -23)">
          <rect x="-8.5" y="-8.5" width="17" height="17" fill="#53b0be" stroke="#090b09" strokeWidth="1.4" />
          <text y="3.5" textAnchor="middle" fill="#090b09" fontSize="10" fontFamily="monospace" fontWeight="900">E</text>
        </g>
      )}
    </g>
  );
});

// Rádio isolado com estado próprio: expandir ou filtrar logs não redesenha o mapa SVG
const SidebarRadioPanel = memo(function SidebarRadioPanel({ logs }) {
  const [radioExpanded, setRadioExpanded] = useState(false);
  const [radioFilter, setRadioFilter] = useState('all');

  const displayedLogs = radioExpanded
    ? (radioFilter === 'all' ? logs : logs.filter((l) => l.severity === radioFilter))
    : logs.slice(0, 8);

  return (
    <section
      aria-labelledby="sidebar-radio-heading"
      className={`flex flex-col border-t-2 border-[#2a3129] bg-[#0a0d0a] shrink-0 transition-all ${
        radioExpanded ? 'h-[48%] border-t-[#eab042]/70' : 'h-[126px]'
      }`}
    >
      <header className="px-3 py-1.5 bg-[#0d110d] border-b border-[#222821] flex items-center justify-between gap-2 text-[9.5px] font-mono uppercase tracking-[0.12em] text-[#9ca698] shrink-0">
        <h2 id="sidebar-radio-heading" className="text-[#eab042] font-bold">
          RÁDIO // {radioExpanded ? 'LOG COMPLETO' : 'AO VIVO'}
        </h2>
        <button
          type="button"
          aria-expanded={radioExpanded}
          onClick={() => setRadioExpanded((v) => !v)}
          className="text-[#eab042] hover:underline font-bold cursor-pointer"
        >
          {radioExpanded ? '[RECOLHER ▼]' : '[EXPANDIR ▲]'}
        </button>
      </header>

      {radioExpanded && (
        <div
          role="group"
          aria-label="Filtrar log do rádio"
          className="px-2.5 py-1.5 border-b border-[#1d231d] grid grid-cols-4 gap-1 font-mono text-[9.5px] shrink-0 bg-[#0c0f0c]"
        >
          {[['all', 'TUDO'], ['danger', 'CRÍT'], ['warning', 'ALRT'], ['success', 'OK']].map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              aria-pressed={radioFilter === id}
              onClick={() => setRadioFilter(id)}
              className={`py-0.5 border cursor-pointer ${
                radioFilter === id
                  ? 'bg-[#eab042] border-[#eab042] text-[#090b09] font-black'
                  : 'border-[#2b322a] text-[#9ca698] hover:border-[#495247]'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      )}

      <ol
        aria-live="polite"
        className={`${ui.scrollThin} flex-1 min-h-0 overflow-y-auto px-3 py-1.5 space-y-1 text-[10.5px] font-mono`}
      >
        {displayedLogs.length === 0 ? (
          <li className="text-[#788274] py-2 text-center">Sem eventos neste filtro.</li>
        ) : (
          displayedLogs.map((ev) => (
            <li
              key={ev.id}
              className={`${radioExpanded ? 'leading-snug' : 'truncate'} ${
                ev.severity === 'danger' ? 'text-[#f2958d]'
                : ev.severity === 'success' ? 'text-[#8be097]'
                : ev.severity === 'warning' ? 'text-[#f2cb77]'
                : 'text-[#b8c2b5]'
              }`}
            >
              <time className="text-[#788274] mr-1.5">[{ev.ts}]</time>
              {ev.message}
            </li>
          ))
        )}
      </ol>
    </section>
  );
});

function MapTab({
  view,
  edges,
  config,
  sendAction,
  onOpenTab,
  focusSectorId = null,
  onConsumeFocusSector = null,
  isActive = true,
  overlayOpen = false,
}) {
  const { me, opponents, sectors: sectorsMap, myTasks, requests, knownTreasureSectorId, logs } = view;
  const sectors = useMemo(() => Object.values(sectorsMap), [sectorsMap]);

  const [selectedId, setSelectedId] = useState(sectors[0]?.id);
  const [chosenHunters, setChosenHunters] = useState([]);
  const [manualOverride, setManualOverride] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const drawerDialogRef = useRef(null);
  const [suspectCursor, setSuspectCursor] = useState(0);
  const selectedIdRef = useRef(selectedId);

  // Câmera tátil (Zoom & Pan puro em coordenadas SVG)
  const [camera, setCamera] = useState({ zoom: 1, panX: 0, panY: 0 });
  const mapStageRef = useRef(null);
  const pointersRef = useRef(new Map());
  const dragRef = useRef(null);
  const pinchRef = useRef(null);
  const suppressNextTapRef = useRef(false);
  const tapResetTimerRef = useRef(null);

  // Limites base do mapa (12 / 16 / 20 / 24 / 28 setores)
  const baseBounds = useMemo(() => {
    const xs = sectors.map((s) => s.x);
    const ys = sectors.map((s) => s.y);
    const padX = 104;
    const padY = 68;
    const minX = Math.min(...xs) - padX;
    const minY = Math.min(...ys) - padY;
    const width = Math.max(...xs) + padX - minX;
    const height = Math.max(...ys) + padY - minY;
    return { minX, minY, width, height, cx: minX + width / 2, cy: minY + height / 2 };
  }, [sectors]);

  const clampCamera = useCallback(
    (nextZoom, nextPanX, nextPanY) => {
      const zoom = clamp(Number(nextZoom.toFixed(2)), MIN_ZOOM, MAX_ZOOM);
      if (zoom <= 1.01) return { zoom: 1, panX: 0, panY: 0 };
      const maxPanX = (baseBounds.width * (zoom - 1)) / (2 * zoom) + 40;
      const maxPanY = (baseBounds.height * (zoom - 1)) / (2 * zoom) + 32;
      return {
        zoom,
        panX: clamp(nextPanX, -maxPanX, maxPanX),
        panY: clamp(nextPanY, -maxPanY, maxPanY),
      };
    },
    [baseBounds]
  );

  // Ajusta zoom inicial confortável em celulares (< 640px) e reseta ao mudar tamanho do mapa
  useEffect(() => {
    const nextZoom = typeof window !== 'undefined' && window.innerWidth < 640 ? 1.35 : 1;
    const id = setTimeout(() => {
      setCamera({ zoom: nextZoom, panX: 0, panY: 0 });
    }, 0);
    return () => clearTimeout(id);
  }, [view.teamCount]);

  const centerOnSector = useCallback(
    (targetSector, { ensureZoom = null } = {}) => {
      if (!targetSector) return;
      setCamera((prev) => {
        const z = ensureZoom ? Math.max(prev.zoom, ensureZoom) : prev.zoom;
        if (z <= 1.01) return { zoom: 1, panX: 0, panY: 0 };
        return clampCamera(z, targetSector.x - baseBounds.cx, targetSector.y - baseBounds.cy);
      });
    },
    [baseBounds, clampCamera]
  );

  const selectSector = useCallback(
    (id, { center = false } = {}) => {
      setSelectedId(id);
      setManualOverride(false);
      if (center && sectorsMap[id]) {
        centerOnSector(sectorsMap[id]);
      }
    },
    [sectorsMap, centerOnSector]
  );

  // Salto direto vindo da aba REDE
  useEffect(() => {
    if (focusSectorId && sectorsMap[focusSectorId]) {
      const id = setTimeout(() => {
        selectSector(focusSectorId, { center: true });
        onConsumeFocusSector?.();
      }, 0);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [focusSectorId, sectorsMap, selectSector, onConsumeFocusSector]);

  const sector = sectorsMap[selectedId] || sectors[0];
  useEffect(() => {
    selectedIdRef.current = sector?.id;
  }, [sector?.id]);
  const tierInfo = config.sectorTiers[String(sector.tier)];

  // Wheel zoom (desktop) sem causar scroll acidental na página
  useEffect(() => {
    const el = mapStageRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.22 : -0.22;
      setCamera((prev) => clampCamera(prev.zoom + delta, prev.panX, prev.panY));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      if (tapResetTimerRef.current) clearTimeout(tapResetTimerRef.current);
    };
  }, [clampCamera]);

  // Pointer Events unificados: 1 dedo/mouse arrasta (quando zoom > 1); 2 dedos faz pinch-to-zoom!
  const handleStagePointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchRef.current = { startDist: Math.max(1, dist), startZoom: camera.zoom, startPanX: camera.panX, startPanY: camera.panY };
      dragRef.current = null;
      suppressNextTapRef.current = true;
      return;
    }

    if (pointersRef.current.size === 1 && camera.zoom > 1) {
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPanX: camera.panX,
        startPanY: camera.panY,
        moved: false,
      };
    }
  };

  const handleStagePointerMove = (e) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const scale = dist / pinchRef.current.startDist;
      setCamera(clampCamera(pinchRef.current.startZoom * scale, pinchRef.current.startPanX, pinchRef.current.startPanY));
      return;
    }

    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 7) return;

    drag.moved = true;
    suppressNextTapRef.current = true;

    const rect = mapStageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    const curW = baseBounds.width / camera.zoom;
    const curH = baseBounds.height / camera.zoom;
    const unitsPerPx = Math.max(curW / rect.width, curH / rect.height);

    setCamera(clampCamera(camera.zoom, drag.startPanX - dx * unitsPerPx, drag.startPanY - dy * unitsPerPx));
  };

  const handleStagePointerEnd = (e) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    const scheduleResetTap = () => {
      if (tapResetTimerRef.current) clearTimeout(tapResetTimerRef.current);
      tapResetTimerRef.current = setTimeout(() => {
        suppressNextTapRef.current = false;
      }, 40);
    };

    if (dragRef.current?.pointerId === e.pointerId) {
      const wasDrag = dragRef.current.moved;
      dragRef.current = null;
      if (wasDrag) scheduleResetTap();
    }
    if (pointersRef.current.size === 0 && !dragRef.current) {
      scheduleResetTap();
    }
  };

  const handleSectorTap = useCallback(
    (sId) => {
      if (suppressNextTapRef.current) return;
      if (sId === selectedIdRef.current && typeof window !== 'undefined' && window.innerWidth < 1024) {
        // Segundo toque no mesmo setor no mobile abre os detalhes completos!
        setMobileDrawerOpen(true);
        return;
      }
      selectSector(sId);
    },
    [selectSector]
  );

  const handleSectorKeySelect = useCallback(
    (sId) => {
      selectSector(sId);
    },
    [selectSector]
  );

  const handleCloseMobile = useCallback(() => {
    setMobileDrawerOpen(false);
  }, []);

  useFocusTrap(drawerDialogRef, mobileDrawerOpen && !overlayOpen, {
    onEscape: handleCloseMobile,
  });

  const viewBox = useMemo(() => {
    const w = baseBounds.width / camera.zoom;
    const h = baseBounds.height / camera.zoom;
    const x = baseBounds.cx + camera.panX - w / 2;
    const y = baseBounds.cy + camera.panY - h / 2;
    return `${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
  }, [baseBounds, camera]);

  // Seletor de equipe / efetivo / pistas
  const idleHunters = useMemo(
    () => me.roster.filter((h) => h.status === HUNTER_STATUS.IDLE),
    [me.roster]
  );
  const injuredHunters = useMemo(
    () => me.roster.filter((h) => h.status === HUNTER_STATUS.INJURED),
    [me.roster]
  );
  const stationedHere = useMemo(
    () => me.roster.filter((h) => h.status === HUNTER_STATUS.STATIONED && h.sectorId === sector.id),
    [me.roster, sector.id]
  );

  const idleIds = useMemo(() => new Set(idleHunters.map((h) => h.id)), [idleHunters]);
  const effectiveChosenHunters = useMemo(() => {
    if (manualOverride) {
      return chosenHunters.filter((id) => idleIds.has(id));
    }
    return autoSelectHunters({
      sector,
      idleHunters,
      enemyPower: sector.garrisonPower,
      config,
      myTeamId: me.teamId,
    });
  }, [manualOverride, chosenHunters, idleIds, sector, idleHunters, config, me.teamId]);

  const myUnderSiegeSectors = useMemo(
    () => sectors.filter((s) => (s.activeSieges || []).some((sg) => sg.defenderTeamId === me.teamId)),
    [sectors, me.teamId]
  );

  const { contractSectorIds, contractEdgeKeys } = useMemo(() => {
    const sIds = new Set();
    const eKeys = new Set();
    for (const r of requests) {
      if (r.sectorId) sIds.add(r.sectorId);
      if (Array.isArray(r.sectorIds) && r.sectorIds.length === 2) {
        sIds.add(r.sectorIds[0]);
        sIds.add(r.sectorIds[1]);
        eKeys.add([r.sectorIds[0], r.sectorIds[1]].sort().join('--'));
      }
    }
    return { contractSectorIds: sIds, contractEdgeKeys: eKeys };
  }, [requests]);

  const clues = useMemo(() => analyzeTreasureClues(sectorsMap), [sectorsMap]);
  const suspectList = useMemo(() => sectors.filter((s) => clues.suspectIds.has(s.id)), [sectors, clues]);

  const hasActiveModal = Boolean(me.activeModal);

  // Atalhos de teclado ativos apenas quando a aba MAPA está visível e sem modais/overlays abertos
  useEffect(() => {
    if (!isActive || overlayOpen || mobileDrawerOpen || hasActiveModal) return undefined;
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
      const k = e.key.toLowerCase();
      if (k === 't' && knownTreasureSectorId && sectorsMap[knownTreasureSectorId]) {
        selectSector(knownTreasureSectorId, { center: true });
      } else if (k === 's' && myUnderSiegeSectors[0]) {
        selectSector(myUnderSiegeSectors[0].id, { center: true });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive, overlayOpen, mobileDrawerOpen, hasActiveModal, knownTreasureSectorId, myUnderSiegeSectors, sectorsMap, selectSector]);

  const teamMeta = useMemo(() => {
    const map = { [me.teamId]: { codename: me.codename, color: me.color } };
    for (const opp of opponents) map[opp.teamId] = { codename: opp.codename, color: opp.color };
    return map;
  }, [me.teamId, me.codename, me.color, opponents]);

  const ownerColor = useCallback(
    (ownerTeamId) => (!ownerTeamId ? '#3f493e' : teamMeta[ownerTeamId]?.color || '#de5246'),
    [teamMeta]
  );

  const ownerLabel = useCallback(
    (ownerTeamId) => (!ownerTeamId ? 'NEUTRO' : (teamMeta[ownerTeamId]?.codename || 'RIVAL').toUpperCase()),
    [teamMeta]
  );

  const scanBySectorId = useMemo(() => {
    const map = {};
    for (const t of myTasks) {
      if (t.type === TASK_TYPE.SCAN && t.sectorId) map[t.sectorId] = t;
    }
    return map;
  }, [myTasks]);

  const selectedNeighbors = useMemo(() => new Set(sector.neighbors || []), [sector.neighbors]);
  const neighborObjects = useMemo(
    () => (sector.neighbors || []).map((id) => sectorsMap[id]).filter(Boolean),
    [sector.neighbors, sectorsMap]
  );

  const selectedSquad = idleHunters.filter((h) => effectiveChosenHunters.includes(h.id));
  const selectedPower = getSquadPower(selectedSquad, config);
  const firstIdle = selectedSquad[0] || idleHunters[0];
  const isRecovering = me.status === TEAM_STATUS.RECOVERING;

  const isEnemySector = Boolean(sector.ownerTeamId && sector.ownerTeamId !== me.teamId);
  const isMySector = sector.ownerTeamId === me.teamId;
  const isNeutral = !sector.ownerTeamId;

  const isFrontierSector = useMemo(
    () => isSectorFrontierForTeam({ sectorsMap, sectorId: sector.id, teamId: me.teamId }),
    [sectorsMap, sector.id, me.teamId]
  );

  const districtSynergies = useMemo(
    () =>
      me.districtSynergies ||
      getActiveDistrictSynergies({ sectorsMap, teamId: me.teamId, config }),
    [me.districtSynergies, sectorsMap, me.teamId, config]
  );

  const enemyOwnerObj = isEnemySector
    ? opponents.find((o) => o.teamId === sector.ownerTeamId) || null
    : null;

  const siegePreview =
    isEnemySector && selectedPower > 0
      ? getTwoAxisSiegePreview({
          attackerPower: selectedPower,
          defenderPower: Math.max(1, sector.garrisonPower),
          hasAssaultDoctrine: me.upgrades.includes('assault_doctrine'),
          defenderHasFortification: Boolean(enemyOwnerObj?.hasFortification),
          isFrontier: isFrontierSector,
          config,
        })
      : null;

  const myTaskHere = myTasks.find((t) => t.sectorId === sector.id);
  const activeSiegesHere = useMemo(() => sector.activeSieges || [], [sector.activeSieges]);
  const incomingSiegeHere = activeSiegesHere.find((sg) => sg.defenderTeamId === me.teamId);
  const mySiegeHere = activeSiegesHere.find((sg) => sg.attackerTeamId === me.teamId);

  const readyRequests = requests.filter((r) => r.isReady);
  const contractsOnSelected = requests.filter(
    (r) => r.sectorId === sector.id || (Array.isArray(r.sectorIds) && r.sectorIds.includes(sector.id))
  );

  const treasureSector = knownTreasureSectorId ? sectorsMap[knownTreasureSectorId] : null;
  const ownsTreasure = Boolean(treasureSector && treasureSector.ownerTeamId === me.teamId);
  const allPrepsDone = me.completedPreps.length >= config.treasure.prepTasks.length;
  const vaultStep = !me.treasureFound ? 1 : !me.treasureLocked ? 2 : !allPrepsDone ? 3 : 4;

  const toggleHunter = useCallback(
    (id) => {
      const base = manualOverride ? chosenHunters : effectiveChosenHunters;
      setManualOverride(true);
      setChosenHunters(base.includes(id) ? base.filter((x) => x !== id) : [...base, id]);
    },
    [manualOverride, chosenHunters, effectiveChosenHunters]
  );

  const applyAutoSelect = useCallback(() => {
    setManualOverride(false);
    setChosenHunters(
      autoSelectHunters({
        sector,
        idleHunters,
        enemyPower: sector.garrisonPower,
        config,
        myTeamId: me.teamId,
      })
    );
  }, [sector, idleHunters, config, me.teamId]);

  const clearSelection = useCallback(() => {
    setManualOverride(true);
    setChosenHunters([]);
  }, []);

  const cycleSuspect = () => {
    if (!suspectList.length) return;
    const next = suspectList[suspectCursor % suspectList.length];
    selectSector(next.id, { center: true });
    setSuspectCursor((c) => c + 1);
  };

  const neutralCost = config.territory.neutralCaptureCost;
  const siegeCost = config.territory.rivalInvasionCost;
  const scanCost = config.territory.scanCost;

  const reasons = useMemo(() => ({
    capture: isRecovering
      ? `CONGELADO (${me.recoverRemaining}s)`
      : myTaskHere?.type === TASK_TYPE.CAPTURE
      ? `OCUPANDO (${myTaskHere.remaining}s)...`
      : !firstIdle
      ? 'SEM CAÇADOR LIVRE'
      : me.credits < neutralCost
      ? `DOMINAR ($${neutralCost} • FALTA $${neutralCost - me.credits})`
      : null,
    siege: isRecovering
      ? `CONGELADO (${me.recoverRemaining}s)`
      : sector.shieldSeconds > 0
      ? `ESCUDO ATIVO (${sector.shieldSeconds}s)`
      : mySiegeHere
      ? `CERCO EM CURSO (${mySiegeHere.remaining}s)`
      : me.activeModal
      ? 'CONCLUA O MINIGAME ATUAL'
      : selectedSquad.length === 0
      ? 'SEM CAÇADOR NA BASE'
      : me.credits < siegeCost
      ? `INVADIR ($${siegeCost} • FALTA $${siegeCost - me.credits})`
      : null,
    breach: (() => {
      const stock = me.inventory.breach_charge || 0;
      const canHitShield = sector.shieldSeconds > 0;
      const canHitMiner = sector.hasMiner && (sector.minerDisabledSeconds || 0) <= 0;
      if (isRecovering) return `CONGELADO (${me.recoverRemaining}s)`;
      if (stock <= 0) return 'BRECHA: 0 (COMPRE EM [3])';
      if (!canHitShield && !canHitMiner) {
        return (sector.minerDisabledSeconds || 0) > 0
          ? `MINERADOR SABOTADO (${sector.minerDisabledSeconds}s)`
          : 'SEM ESCUDO OU MINERADOR';
      }
      return null;
    })(),
    miner: sector.hasMiner
      ? ((sector.minerDisabledSeconds || 0) > 0 ? `SABOTADO (${sector.minerDisabledSeconds}s)` : 'MINERADOR ATIVO')
      : isRecovering
      ? `CONGELADO (${me.recoverRemaining}s)`
      : me.credits < tierInfo.minerCost
      ? `MINER ($${tierInfo.minerCost} • FALTA $${tierInfo.minerCost - me.credits})`
      : null,
    scan: isRecovering
      ? `CONGELADO (${me.recoverRemaining}s)`
      : myTaskHere?.type === TASK_TYPE.SCAN
      ? `VARRENDO (${myTaskHere.remaining}s)...`
      : me.credits < scanCost
      ? `VARRER ($${scanCost} • FALTA $${scanCost - me.credits})`
      : null,
    shield: isRecovering
      ? `CONGELADO (${me.recoverRemaining}s)`
      : sector.shieldSeconds > 0
      ? `ESCUDO (${sector.shieldSeconds}s)`
      : (sector.shieldCooldownSeconds || 0) > 0
      ? `RECARGA (${sector.shieldCooldownSeconds}s)`
      : incomingSiegeHere
      ? 'BLOQUEADO EM CERCO'
      : (me.inventory.sector_shield || 0) <= 0
      ? 'SEM ESCUDO (COMPRE EM [3])'
      : null,
  }), [
    isRecovering,
    me.recoverRemaining,
    me.credits,
    me.activeModal,
    me.inventory.breach_charge,
    me.inventory.sector_shield,
    myTaskHere,
    firstIdle,
    neutralCost,
    siegeCost,
    scanCost,
    sector.shieldSeconds,
    sector.shieldCooldownSeconds,
    sector.hasMiner,
    sector.minerDisabledSeconds,
    mySiegeHere,
    incomingSiegeHere,
    selectedSquad.length,
    tierInfo.minerCost,
  ]);

  const canScanHere = !me.treasureFound && sector.scanStatus === SCAN_STATUS.UNKNOWN && !clues.ruledOutIds.has(sector.id);
  const primaryOwnAction = !sector.hasMiner ? 'MINER' : canScanHere ? 'SCAN' : 'NONE';

  // Botão primário contextual para a Barra Rápida Mobile (1 toque sem abrir drawer!)
  const mobileQuickCta = (() => {
    if (isNeutral) {
      return {
        label: reasons.capture || `DOMINAR ($${neutralCost})`,
        disabled: Boolean(reasons.capture),
        tone: 'bg-[#62c370] text-[#090b09]',
        onClick: () => sendAction(ACTION_TYPES.CAPTURE_NEUTRAL, { sectorId: sector.id, hunterId: firstIdle.id }),
      };
    }
    if (isEnemySector) {
      if (sector.shieldSeconds > 0 && !reasons.breach) {
        return {
          label: `⚡ BRECHA (${me.inventory.breach_charge})`,
          disabled: false,
          tone: 'bg-[#d97f42] text-[#090b09]',
          onClick: () => sendAction(ACTION_TYPES.USE_BREACH_CHARGE, { sectorId: sector.id }),
        };
      }
      return {
        label: reasons.siege || `INVADIR P${selectedPower}vP${sector.garrisonPower} ($${siegeCost})`,
        disabled: Boolean(reasons.siege),
        tone: 'bg-[#de5246] text-[#090b09]',
        onClick: () =>
          sendAction(ACTION_TYPES.START_SECTOR_SIEGE, {
            sectorId: sector.id,
            hunterIds: selectedSquad.map((h) => h.id),
          }),
      };
    }
    // Seu setor
    if (primaryOwnAction === 'MINER') {
      return {
        label: reasons.miner || `MINER ($${tierInfo.minerCost})`,
        disabled: Boolean(reasons.miner),
        tone: 'bg-[#62c370] text-[#090b09]',
        onClick: () => sendAction(ACTION_TYPES.INSTALL_MINER, { sectorId: sector.id }),
      };
    }
    if (primaryOwnAction === 'SCAN') {
      return {
        label: reasons.scan || `VARRER PISTA ($${scanCost})`,
        disabled: Boolean(reasons.scan),
        tone: 'bg-[#eab042] text-[#090b09]',
        onClick: () => sendAction(ACTION_TYPES.SCAN_SECTOR, { sectorId: sector.id }),
      };
    }
    if (stationedHere.length < config.match.maxSectorGarrison && firstIdle && !isRecovering) {
      return {
        label: `+ REFORÇAR (${firstIdle.rank})`,
        disabled: false,
        tone: 'bg-[#1a221a] border border-[#eab042] text-[#eab042]',
        onClick: () => sendAction(ACTION_TYPES.REINFORCE_SECTOR, { sectorId: sector.id, hunterId: firstIdle.id }),
      };
    }
    return {
      label: 'VER OPÇÕES ▲',
      disabled: false,
      tone: 'bg-[#171c17] border border-[#3a4238] text-[#dfd9cb]',
      onClick: () => setMobileDrawerOpen(true),
    };
  })();

  const inspectorContext = useMemo(
    () => ({
      me,
      config,
      isRecovering,
      myTasks,
      contractsOnSelected,
      neighborObjects,
      reasons,
      primaryOwnAction,
      districtSynergies,
    }),
    [me, config, isRecovering, myTasks, contractsOnSelected, neighborObjects, reasons, primaryOwnAction, districtSynergies]
  );

  const inspectorVault = useMemo(
    () => ({
      clues,
      suspectList,
      treasureSector,
      ownsTreasure,
      allPrepsDone,
      vaultStep,
    }),
    [clues, suspectList, treasureSector, ownsTreasure, allPrepsDone, vaultStep]
  );

  const inspectorSectorInfo = useMemo(
    () => ({
      sector,
      tierInfo,
      tierColor: TIER_COLOR[sector.tier],
      zoneLabel: ZONE_META[sector.zone]?.label || 'SETOR TÁTICO',
      isNeutral,
      isEnemySector,
      isMySector,
      isFrontier: isFrontierSector,
      siegePreview,
      incomingSiegeHere,
      activeSiegesHere,
      mySiegeHere,
      ownerColor,
      ownerLabel,
    }),
    [
      sector,
      tierInfo,
      isNeutral,
      isEnemySector,
      isMySector,
      isFrontierSector,
      siegePreview,
      incomingSiegeHere,
      activeSiegesHere,
      mySiegeHere,
      ownerColor,
      ownerLabel,
    ]
  );

  const inspectorSquad = useMemo(
    () => ({
      idleHunters,
      injuredHunters,
      stationedHere,
      selectedSquad,
      selectedPower,
      chosenHunters: effectiveChosenHunters,
      firstIdle,
    }),
    [idleHunters, injuredHunters, stationedHere, selectedSquad, selectedPower, effectiveChosenHunters, firstIdle]
  );

  const inspectorHandlers = useMemo(
    () => ({
      sendAction,
      selectSector,
      toggleHunter,
      applyAutoSelect,
      clearSelection,
      onOpenTab,
    }),
    [sendAction, selectSector, toggleHunter, applyAutoSelect, clearSelection, onOpenTab]
  );

  const inspectorProps = useMemo(
    () => ({
      context: inspectorContext,
      vault: inspectorVault,
      sectorInfo: inspectorSectorInfo,
      squad: inspectorSquad,
      handlers: inspectorHandlers,
    }),
    [inspectorContext, inspectorVault, inspectorSectorInfo, inspectorSquad, inspectorHandlers]
  );

  return (
    <div className="flex flex-col lg:grid lg:grid-cols-[1fr_350px] gap-2 sm:gap-2.5 h-full min-h-0">
      {/* 1. RADAR CARTOGRÁFICO TÁTIL COM ZOOM/PAN */}
      <figure className={`${ui.bracketBox} flex-1 min-h-0 flex flex-col overflow-hidden`}>
        {/* Banner 1-Clique de Contratos Prontos */}
        {readyRequests.length > 0 && (
          <div className="bg-[#112415] border-b border-[#62c370] px-2.5 sm:px-3 py-1.5 flex items-center justify-between gap-2 text-xs font-mono shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-1.5 py-0.5 bg-[#62c370] text-[#090b09] text-[10px] font-black shrink-0">
                ★ PRONTO{readyRequests.length > 1 ? ` (${readyRequests.length})` : ''}
              </span>
              <span className="text-[#ece6d8] truncate text-[11px] sm:text-xs">{readyRequests[0].title}</span>
            </div>
            <button
              type="button"
              onClick={() => sendAction(ACTION_TYPES.CLAIM_REQUEST, { requestId: readyRequests[0].id })}
              className={`${ui.cutBtn} min-h-[34px] px-2.5 sm:px-3 py-1 bg-[#62c370] hover:bg-[#77d484] text-[#090b09] text-[11px] font-black cursor-pointer shrink-0`}
            >
              +${readyRequests[0].reward}
            </button>
          </div>
        )}

        {/* Cabeçalho do Radar + Barra de Salto Rápido */}
        <figcaption className="flex items-center justify-between gap-2 px-2.5 sm:px-3 py-1.5 border-b border-[#252b24] bg-[#0d100d] text-[10px] font-mono uppercase tracking-[0.1em] text-[#9ca698] shrink-0">
          <div className={`${ui.noScrollbar} flex items-center gap-1.5 sm:gap-2 overflow-x-auto whitespace-nowrap`}>
            <h2 className="text-[#eab042] font-black shrink-0">
              RADAR // {sectors.length}
            </h2>

            {myUnderSiegeSectors.length > 0 && (
              <button
                type="button"
                onClick={() => selectSector(myUnderSiegeSectors[0].id, { center: true })}
                className="min-h-[28px] px-2 py-0.5 bg-[#2d1211] border border-[#de5246] text-[#f2958d] font-black animate-pulse cursor-pointer touch-manipulation"
              >
                ! CERCO ({myUnderSiegeSectors.length}) [S]
              </button>
            )}

            {treasureSector && (
              <button
                type="button"
                onClick={() => selectSector(treasureSector.id, { center: true })}
                className="min-h-[28px] px-2 py-0.5 bg-[#2a1214] hover:bg-[#de5246] hover:text-[#090b09] border border-[#de5246]/80 text-[#f2958d] font-black cursor-pointer touch-manipulation"
              >
                ★ {treasureSector.name}
              </button>
            )}

            {!me.treasureFound && suspectList.length > 0 && (
              <button
                type="button"
                onClick={cycleSuspect}
                className="min-h-[28px] px-2 py-0.5 bg-[#29200b] hover:bg-[#eab042] hover:text-[#090b09] border border-[#eab042]/70 text-[#f5c45e] font-black cursor-pointer touch-manipulation"
              >
                ? SUSPEITOS ({suspectList.length})
              </button>
            )}

            {districtSynergies.activeZones.map((dz) => (
              <span
                key={dz.zone}
                title={`${dz.label}: ${dz.effect}`}
                className="px-1.5 py-0.5 bg-[#122216] border border-[#43824d] text-[#8be097] text-[9.5px] font-bold shrink-0"
              >
                ◆ {dz.shortLabel}
              </span>
            ))}
          </div>

          <div className="hidden md:flex items-center gap-2.5 text-[9.5px] shrink-0">
            <span><strong className="text-[#62c370]">$</strong> MINER</span>
            <span><strong className="text-[#53b0be]">E</strong> ESCUDO</span>
            <span><strong className="text-[#eab042]">◈</strong> CONTRATO</span>
          </div>
        </figcaption>

        {/* Palco Interativo do Mapa SVG (Pan + Pinch + Wheel Zoom) */}
        <div
          ref={mapStageRef}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerEnd}
          onPointerCancel={handleStagePointerEnd}
          style={{ touchAction: 'none' }}
          className={`relative flex-1 min-h-0 bg-[#080a08] overflow-hidden select-none ${
            camera.zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
        >
          <div className={`${ui.crtOverlay} absolute inset-0 z-10`} />

          {/* Barra Flutuante de Controles de Zoom & Foco (<menu> semântico) */}
          <menu
            aria-label="Controles de zoom do mapa"
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-2 right-2 z-20 flex flex-col sm:flex-row items-center gap-1 p-0 m-0 list-none font-mono"
          >
            <li>
              <button
                type="button"
                aria-label="Aumentar zoom do mapa"
                disabled={camera.zoom >= MAX_ZOOM}
                onClick={() => setCamera((c) => clampCamera(c.zoom + ZOOM_STEP, c.panX, c.panY))}
                className="min-w-[36px] min-h-[36px] sm:min-w-[30px] sm:min-h-[28px] px-2 bg-[#0d100d]/90 hover:border-[#eab042] disabled:opacity-40 border border-[#2c332b] text-[#ece6d8] text-sm font-black cursor-pointer touch-manipulation"
              >
                +
              </button>
            </li>
            <li>
              <button
                type="button"
                aria-label="Ajustar mapa inteiro na tela"
                onClick={() => setCamera({ zoom: 1, panX: 0, panY: 0 })}
                className={`min-w-[44px] min-h-[36px] sm:min-h-[28px] px-2 bg-[#0d100d]/90 border text-[10px] font-bold cursor-pointer touch-manipulation ${
                  camera.zoom > 1
                    ? 'border-[#eab042] text-[#eab042]'
                    : 'border-[#2c332b] text-[#9ca698]'
                }`}
              >
                {camera.zoom > 1 ? `${Math.round(camera.zoom * 100)}%` : 'FIT'}
              </button>
            </li>
            <li>
              <button
                type="button"
                aria-label="Reduzir zoom do mapa"
                disabled={camera.zoom <= MIN_ZOOM}
                onClick={() => setCamera((c) => clampCamera(c.zoom - ZOOM_STEP, c.panX, c.panY))}
                className="min-w-[36px] min-h-[36px] sm:min-w-[30px] sm:min-h-[28px] px-2 bg-[#0d100d]/90 hover:border-[#eab042] disabled:opacity-40 border border-[#2c332b] text-[#ece6d8] text-sm font-black cursor-pointer touch-manipulation"
              >
                −
              </button>
            </li>
            <li>
              <button
                type="button"
                aria-label={`Centralizar em ${sector.name}`}
                title={`Focar em ${sector.name}`}
                onClick={() => centerOnSector(sector, { ensureZoom: 1.55 })}
                className="min-w-[36px] min-h-[36px] sm:min-w-[30px] sm:min-h-[28px] px-2 bg-[#0d100d]/90 hover:border-[#eab042] border border-[#2c332b] text-[#eab042] text-xs font-black cursor-pointer touch-manipulation"
              >
                ⌖
              </button>
            </li>
          </menu>

          <svg
            viewBox={viewBox}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label={`Mapa tático com ${sectors.length} setores. Setor selecionado: ${sector.name}.`}
            className="w-full h-full block"
          >
            <MapBackdrop
              hasNorthExt={sectors.length >= 24}
              hasWestExt={sectors.length >= 28}
            />

            {/* Conexões de Trânsito + Foco de Vizinhança + Rotas de Contrato */}
            {edges.map((e) => {
              const a = sectorsMap[e.fromId];
              const b = sectorsMap[e.toId];
              if (!a || !b) return null;
              const isHint =
                (a.scanStatus === SCAN_STATUS.RESIDUAL && clues.suspectIds.has(b.id)) ||
                (b.scanStatus === SCAN_STATUS.RESIDUAL && clues.suspectIds.has(a.id));
              const isContractRoute = contractEdgeKeys.has(e.key);
              const isNeighborEdge = e.fromId === sector.id || e.toId === sector.id;

              return (
                <MapEdge
                  key={e.key}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  isHint={isHint}
                  isContractRoute={isContractRoute}
                  isNeighborEdge={isNeighborEdge}
                />
              );
            })}

            {/* Mira tática no setor selecionado */}
            {sector && (
              <g transform={`translate(${sector.x}, ${sector.y})`} pointerEvents="none">
                <polygon
                  points="-84,-42 74,-42 84,-32 84,46 -74,46 -84,36"
                  fill="none"
                  stroke="#eab042"
                  strokeWidth="2.4"
                  strokeDasharray="6 4"
                />
              </g>
            )}

            {/* Nós dos Setores */}
            {sectors.map((s) => {
              const sieges = s.activeSieges || [];
              const topSiege =
                sieges.length > 0
                  ? [...sieges].sort((a, b) => a.remaining - b.remaining)[0]
                  : null;
              const hasReclash = sieges.some((sg) => (sg.reclashCount || 0) > 0);
              const topCapture = (s.publicCaptures || [])[0] || null;
              const myScanHere = scanBySectorId[s.id] || null;

              return (
                <SectorNode
                  key={s.id}
                  id={s.id}
                  name={s.name}
                  tier={s.tier}
                  x={s.x}
                  y={s.y}
                  ownerTeamId={s.ownerTeamId}
                  ownerColorHex={ownerColor(s.ownerTeamId)}
                  ownerText={ownerLabel(s.ownerTeamId)}
                  garrisonPower={s.garrisonPower}
                  hasMiner={Boolean(s.hasMiner)}
                  minerDisabled={(s.minerDisabledSeconds || 0) > 0}
                  isMine={s.ownerTeamId === me.teamId}
                  shieldSeconds={s.shieldSeconds || 0}
                  isSelected={s.id === sector.id}
                  isNeighbor={selectedNeighbors.has(s.id)}
                  scanStatus={s.scanStatus}
                  isSuspect={clues.suspectIds.has(s.id)}
                  isRuledOut={clues.ruledOutIds.has(s.id)}
                  isContractTarget={contractSectorIds.has(s.id)}
                  siegeCount={sieges.length}
                  hasReclash={hasReclash}
                  siegeAttackerPower={topSiege ? topSiege.attackerPower : 0}
                  siegeDefenderPower={topSiege ? topSiege.defenderPower : 0}
                  siegeRemaining={topSiege ? topSiege.remaining : 0}
                  siegeTotal={topSiege ? topSiege.totalSeconds : 0}
                  captureCodename={topCapture ? topCapture.codename : ''}
                  captureColor={topCapture ? topCapture.color : ''}
                  captureRemaining={topCapture ? topCapture.remaining : 0}
                  captureTotal={topCapture ? topCapture.totalSeconds : 0}
                  scanRemaining={myScanHere ? myScanHere.remaining : 0}
                  scanTotal={myScanHere ? myScanHere.totalSeconds : 0}
                  incomeVal={config.sectorTiers[String(s.tier)].minerIncome}
                  onTap={handleSectorTap}
                  onKeySelect={handleSectorKeySelect}
                />
              );
            })}
          </svg>

        </div>
      </figure>

      {/* 2A. BARRA RÁPIDA ENXUTA MOBILE & TABLET (< lg) — 1 linha compacta para dar máximo espaço ao Mapa */}
      <section
        aria-label="Ação rápida do setor selecionado"
        className={`${ui.bracketBox} lg:hidden shrink-0 px-2.5 py-2 bg-[#0d100d] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <strong className="text-xs sm:text-sm font-black text-[#f0eadc] truncate">{sector.name}</strong>
            <span
              className="text-[9.5px] font-mono font-black px-1.5 py-0.5 border shrink-0"
              style={{
                borderColor: ownerColor(sector.ownerTeamId),
                color: sector.ownerTeamId ? ownerColor(sector.ownerTeamId) : '#9ca698',
              }}
            >
              {ownerLabel(sector.ownerTeamId)}{sector.ownerTeamId ? ` P${sector.garrisonPower}` : ''}
            </span>
          </div>
          <p className="text-[10px] font-mono text-[#9ca698] truncate">
            <span style={{ color: TIER_COLOR[sector.tier] }}>N{sector.tier} (+${tierInfo.minerIncome}/s)</span>
            {' • '}
            <span>COFRE {vaultStep}/4</span>
            {activeSiegesHere.length >= 2 && (
              <span className="text-[#f2958d] font-black"> • ⚔ DISPUTA {activeSiegesHere.length}×</span>
            )}
            {selectedPower > 0 && <span className="text-[#eab042]"> • SEL P{selectedPower}</span>}
          </p>
        </div>

        <div className="flex items-center gap-1.5 w-full sm:w-auto shrink-0">
          <button
            type="button"
            disabled={mobileQuickCta.disabled}
            onClick={mobileQuickCta.onClick}
            className={`${ui.cutBtn} flex-1 sm:flex-none min-h-[42px] px-3 py-1.5 font-mono text-[11px] font-black uppercase truncate cursor-pointer disabled:bg-[#1e231e] disabled:text-[#7c8778] disabled:cursor-not-allowed ${mobileQuickCta.tone}`}
          >
            {mobileQuickCta.label}
          </button>

          <button
            type="button"
            aria-expanded={mobileDrawerOpen}
            aria-controls="mobile-sector-drawer"
            onClick={() => setMobileDrawerOpen(true)}
            className="min-h-[42px] px-2.5 py-1.5 border border-[#eab042]/70 bg-[#1c180e] text-[#f5c45e] font-mono text-[10.5px] font-black uppercase shrink-0 cursor-pointer touch-manipulation"
          >
            {me.treasureFound ? '★ DETALHES ▲' : 'DETALHES ▲'}
          </button>
        </div>
      </section>

      {/* 2B. DRAWER MOBILE EXPANSÍVEL (< lg) */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden bg-[#050605]/75 flex items-end p-2"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <dialog
            ref={drawerDialogRef}
            open
            id="mobile-sector-drawer"
            aria-modal="true"
            aria-label={`Detalhes táticos de ${sector.name}`}
            onClick={(e) => e.stopPropagation()}
            className={`${ui.bracketBox} relative m-0 w-full max-h-[82dvh] flex flex-col text-[#dfd9cb] overflow-hidden shadow-2xl`}
          >
            <header className="px-3 py-2 bg-[#0c0e0c] border-b border-[#272d26] flex items-center justify-between gap-2 font-mono shrink-0">
              <span className="text-[11px] font-black text-[#eab042] tracking-wider truncate">
                INSPETOR // {sector.name.toUpperCase()}
              </span>
              <button
                type="button"
                aria-label="Fechar inspetor do setor"
                onClick={() => setMobileDrawerOpen(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center border border-[#2c332b] text-xs text-[#eab042] font-black cursor-pointer"
              >
                ✕
              </button>
            </header>
            <div className={`${ui.scrollThin} flex-1 overflow-y-auto`}>
              <MapInspectorPanel {...inspectorProps} onCloseMobile={handleCloseMobile} />
            </div>
          </dialog>
        </div>
      )}

      {/* 2C. BARRA LATERAL DIREITA NO DESKTOP (lg+): INSPETOR + RÁDIO/LOG */}
      <aside
        aria-label="Inspetor tático do setor e log de operações"
        className={`${ui.bracketBox} hidden lg:flex flex-col h-full min-h-0 overflow-hidden`}
      >
        <div className={`${ui.scrollThin} flex-1 min-h-0 overflow-y-auto`}>
          <MapInspectorPanel {...inspectorProps} />
        </div>

        {/* Rádio / Log isolado e memoizado na base da barra lateral direita */}
        <SidebarRadioPanel logs={logs} />
      </aside>
    </div>
  );
}

export default memo(MapTab, (prev, next) => {
  // Mantém câmera, zoom, setor selecionado, seleção manual e rádio intactos sem re-renderizar oculto
  if (!prev.isActive && !next.isActive) return true;
  return false;
});
