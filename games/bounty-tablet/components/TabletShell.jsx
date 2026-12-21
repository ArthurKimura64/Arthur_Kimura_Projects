'use client';

import { useState, useEffect } from 'react';
import { useMatchSession } from '../hooks/useMatchSession.js';
import { MATCH_MODE, MATCH_STATUS, TEAM_STATUS } from '../engine/core/constants.js';
import { formatClock } from '../engine/utils.js';
import MapTab from './MapTab';
import HuntersAppTab from './HuntersAppTab';
import EquipmentTab from './EquipmentTab';
import MinigameModal from './MinigameModal';
import TutorialOverlay from './TutorialOverlay';
import ui from './fieldDeck.module.css';

const DECK_APPS = [
  { id: 'map',   key: '1', label: 'MAPA',    shortLabel: 'MAPA' },
  { id: 'app',   key: '2', label: 'REDE',    shortLabel: 'REDE' },
  { id: 'equip', key: '3', label: 'ARSENAL', shortLabel: 'ARSENAL' },
];

const RADIO_FILTERS = [
  ['all', 'TUDO'],
  ['danger', 'CRÍT'],
  ['warning', 'ALRT'],
  ['success', 'OK'],
];

export default function TabletShell({
  externalAdapter = null,
  humanUserId = null,
  humanCodename = 'Guilda',
  humanColor = '#62c370',
  initialRivalCount = null,
  tutorialMode = false,
  onExitMatch = null,
} = {}) {
  const [tab, setTab] = useState('map');
  const [sysOpen, setSysOpen] = useState(false);
  const [inspectedOppId, setInspectedOppId] = useState(null);
  const [inspectedAnyRival, setInspectedAnyRival] = useState(false);
  const [tutorialActive, setTutorialActive] = useState(Boolean(tutorialMode));
  const [mobileRadioOpen, setMobileRadioOpen] = useState(false);
  const [mobileRadioFilter, setMobileRadioFilter] = useState('all');
  const [lastSeenLogId, setLastSeenLogId] = useState(null);
  const [focusSectorId, setFocusSectorId] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);

  const { ready, mode, paused, lastError, connectionState, view, edges, config, actions } = useMatchSession({
    externalAdapter,
    humanUserId,
    humanCodename,
    humanColor,
    initialRivalCount,
  });

  useEffect(() => {
    setTutorialActive(Boolean(tutorialMode));
  }, [tutorialMode]);

  useEffect(() => {
    if (!lastError?.message) return undefined;
    setToastMsg(lastError.message);
    const id = setTimeout(() => setToastMsg(null), 4200);
    return () => clearTimeout(id);
  }, [lastError]);

  const handleFocusSectorOnMap = (sectorId) => {
    setFocusSectorId(sectorId);
    setTab('map');
  };

  const closeAllOverlays = () => {
    setSysOpen(false);
    setInspectedOppId(null);
    setMobileRadioOpen(false);
  };

  const openMobileRadio = () => {
    setSysOpen(false);
    setInspectedOppId(null);
    setMobileRadioOpen(true);
    if (view?.logs?.[0]?.id) setLastSeenLogId(view.logs[0].id);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        closeAllOverlays();
        return;
      }
      if (view?.me?.activeModal) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      const hit = DECK_APPS.find((a) => a.key === e.key);
      if (hit) setTab(hit.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [Boolean(view?.me?.activeModal)]);

  const handleTabListKeyDown = (e, currentIndex) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const delta = e.key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (currentIndex + delta + DECK_APPS.length) % DECK_APPS.length;
    setTab(DECK_APPS[nextIdx].id);
  };

  if (!ready || !view) {
    return (
      <section
        aria-label="Inicializando terminal MERC-OS"
        className={`${ui.chassis} w-full flex-1 min-h-[100dvh] sm:min-h-[calc(100dvh-1rem)] flex items-center justify-center p-4`}
      >
        <p role="status" aria-live="polite" className="font-mono text-xs uppercase tracking-[0.2em] text-[#eab042]">
          BOOT // MERC-OS FIELD DECK...
        </p>
      </section>
    );
  }

  const { me, opponents, requests, hunterOffers, hackerOffers, myTasks, myHacks, logs } = view;
  const gameOver = view.status === MATCH_STATUS.FINISHED;
  const iWon = view.winnerTeamId === me.teamId;
  const isSolo = mode === MATCH_MODE.SOLO;
  const rivalCount = Math.max(1, view.teamCount - 1);

  const anyExtracting =
    me.status === TEAM_STATUS.EXTRACTING || opponents.some((o) => o.status === TEAM_STATUS.EXTRACTING);
  const readyReqCount = requests.filter((r) => r.isReady).length;
  const appBadge = readyReqCount + hunterOffers.length + hackerOffers.length;
  const outgoingHacks = myHacks.filter((h) => h.direction === 'OUTGOING');
  const inspectedOpp = opponents.find((o) => o.teamId === inspectedOppId) || null;

  const latestLog = logs?.[0] || null;
  const hasUnreadDangerLog =
    Boolean(latestLog && latestLog.id !== lastSeenLogId && latestLog.severity === 'danger');

  const filteredMobileLogs =
    mobileRadioFilter === 'all' ? logs : logs.filter((l) => l.severity === mobileRadioFilter);

  const connectionLabel = isSolo
    ? 'SOLO'
    : connectionState === 'CONNECTED'
    ? 'ONLINE'
    : connectionState;

  return (
    <section
      aria-labelledby="merc-os-deck-title"
      className={`${ui.chassis} w-full flex-1 flex flex-col h-[100dvh] sm:h-[calc(100dvh-0.75rem)] lg:h-[calc(100dvh-1rem)] min-h-0 overflow-hidden font-sans relative`}
    >
      {/* 1. CABEÇALHO UNIFICADO (2 FAIXAS NO MOBILE, 1 LINHA LIMPA NO DESKTOP XL) */}
      <header className={`${ui.safeTop} bg-[#0c0e0c] border-b border-[#272d26] px-2.5 sm:px-3 pb-1.5 relative shrink-0`}>
        <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-x-3 gap-y-1.5">
          {/* Bloco A: Identidade + Relógio + Modo */}
          <div className="flex items-center gap-2 font-mono text-[11px] min-w-0">
            <span
              aria-hidden="true"
              className={`${ui.ledPulse} w-2 h-2 inline-block shrink-0 ${anyExtracting ? 'bg-[#de5246]' : 'bg-[#62c370]'}`}
            />
            <h1 id="merc-os-deck-title" className="text-[#eab042] font-black tracking-[0.14em] text-xs sm:text-[11px] shrink-0">
              MERC-OS<span className="sr-only"> — Field Deck da Guilda de Caçadores</span>
            </h1>
            <time dateTime={`PT${view.elapsed}S`} className="text-[#959f90] tabular-nums">
              {formatClock(view.elapsed)}
            </time>
            <span className="px-1.5 py-0.5 bg-[#141814] border border-[#2a3129] text-[9.5px] text-[#9ca698]">
              {connectionLabel}
            </span>
          </div>

          {/* Bloco C (Desktop fica à direita; Mobile sobe para a Faixa 1 ao lado do título!) */}
          <div className="flex items-center gap-2 sm:gap-3 font-mono relative xl:order-3">
            <dl aria-label="Recursos da equipe" className="flex items-center gap-2 sm:gap-3">
              <div className="flex items-baseline gap-1">
                <dt className="text-[9.5px] text-[#8d9689] sr-only sm:not-sr-only">CR</dt>
                <dd className="text-sm sm:text-base font-black text-[#eab042] tabular-nums">${me.credits}</dd>
                <dd
                  title={`Base: +$${me.baseIncome}/s • Mineradores: +$${me.minerIncome}/s`}
                  className="text-[10.5px] sm:text-[11px] text-[#62c370] font-bold tabular-nums"
                >
                  +${me.totalIncome}/s
                </dd>
              </div>
              <div className="flex items-baseline gap-1 border-l border-[#252b24] pl-2">
                <dt className="text-[9px] text-[#8d9689]">BASE</dt>
                <dd className="text-[11px] sm:text-xs font-bold text-[#dfd9cb] tabular-nums">
                  {me.idleCount}/{config.match.maxIdleHunters}
                </dd>
              </div>
            </dl>

            <button
              type="button"
              aria-expanded={sysOpen}
              aria-haspopup="menu"
              aria-controls="merc-system-menu"
              onClick={() => {
                setInspectedOppId(null);
                setMobileRadioOpen(false);
                setSysOpen((v) => !v);
              }}
              className={`min-h-[36px] sm:min-h-[32px] px-2 sm:px-2.5 py-1 border text-[10.5px] font-bold cursor-pointer touch-manipulation ${
                sysOpen || paused
                  ? 'bg-[#2a210d] border-[#eab042] text-[#f5c45e]'
                  : 'bg-[#131713] border-[#2c332b] text-[#d5d0c3] hover:border-[#eab042]'
              }`}
            >
              <span className="sm:hidden" aria-hidden="true">{paused ? '⏸' : '⚙'}</span>
              <span className="sr-only sm:not-sr-only">{paused ? '⏸ PAUSADO' : '⚙ SISTEMA'}</span>
            </button>
          </div>

          {/* Bloco B: Faixa de Corrida + Alertas de Status (Swipe horizontal limpo no mobile!) */}
          <div className="w-full xl:w-auto xl:flex-1 xl:order-2 flex items-center xl:justify-center overflow-x-auto pb-0.5 xl:pb-0">
            <ul
              aria-label="Placar da corrida pelo Tesouro Maior"
              className={`${ui.noScrollbar} flex items-center gap-1.5 font-mono text-[10.5px] whitespace-nowrap`}
            >
              {me.lockdownRemaining > 0 && (
                <li>
                  <span className="inline-block px-1.5 py-1 sm:py-0.5 bg-[#102226] border border-[#53b0be] text-[#53b0be] text-[9.5px] font-black">
                    LOCK {me.lockdownRemaining}s
                  </span>
                </li>
              )}
              {me.status === TEAM_STATUS.RECOVERING && (
                <li>
                  <span className="inline-block px-1.5 py-1 sm:py-0.5 bg-[#2a1110] border border-[#de5246] text-[#f2958d] text-[9.5px] font-black animate-pulse">
                    CONGELADO {me.recoverRemaining}s
                  </span>
                </li>
              )}

              <li>
                <button
                  type="button"
                  onClick={() => {
                    setTab('map');
                    setInspectedOppId(null);
                  }}
                  className={`min-h-[32px] sm:min-h-0 px-2 py-1 sm:py-0.5 border flex items-center gap-1.5 cursor-pointer touch-manipulation ${
                    me.status === TEAM_STATUS.EXTRACTING
                      ? 'bg-[#2a210d] border-[#eab042] text-[#f5c45e] animate-pulse'
                      : 'bg-[#122014] border-[#62c370]/70 text-[#ece6d8]'
                  }`}
                >
                  <span aria-hidden="true" style={{ color: me.color }}>■</span>
                  <span>{me.codename.slice(0, 6).toUpperCase()}</span>
                  <strong className="text-[#62c370] tabular-nums">{me.progressPercent}%</strong>
                </button>
              </li>

              {opponents.map((opp) => {
                const selected = inspectedOppId === opp.teamId;
                return (
                  <li key={opp.teamId}>
                    <button
                      type="button"
                      aria-expanded={selected}
                      aria-controls={selected ? 'rival-dossier-dialog' : undefined}
                      onClick={() => {
                        setSysOpen(false);
                        setMobileRadioOpen(false);
                        setInspectedAnyRival(true);
                        setInspectedOppId((cur) => (cur === opp.teamId ? null : opp.teamId));
                      }}
                      className={`min-h-[32px] sm:min-h-0 px-2 py-1 sm:py-0.5 border flex items-center gap-1.5 cursor-pointer touch-manipulation ${
                        opp.status === TEAM_STATUS.EXTRACTING
                          ? 'bg-[#2d1211] border-[#de5246] text-[#f2958d] animate-pulse'
                          : selected
                          ? 'bg-[#1f1c12] border-[#eab042] text-[#f5c45e]'
                          : 'bg-[#111411] border-[#272e26] text-[#c5c0b4] hover:border-[#495247]'
                      }`}
                    >
                      <span aria-hidden="true" style={{ color: opp.color }}>■</span>
                      <span>{opp.codename.slice(0, 5).toUpperCase()}</span>
                      <strong className="text-[#eab042] tabular-nums">{opp.progressLabel}</strong>
                      <span className="hidden 2xl:inline text-[#8d9689]">{opp.creditsLabel}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </header>

      {/* MENU DE SISTEMA (Semântico <menu> + backdrop clicável no mobile e desktop) */}
      {sysOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#050605]/60 sm:bg-transparent flex items-end sm:items-start sm:justify-end p-3 sm:pt-12 sm:pr-3"
          onClick={() => setSysOpen(false)}
        >
          <section
            id="merc-system-menu"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sys-menu-title"
            onClick={(e) => e.stopPropagation()}
            className={`${ui.bracketBox} w-full sm:w-64 p-3.5 space-y-3 shadow-2xl font-mono`}
          >
            <header className="flex items-center justify-between text-[10.5px] text-[#9ca698] border-b border-[#252b24] pb-2">
              <h2 id="sys-menu-title" className="font-bold text-[#eab042] tracking-wider">CONTROLE DO DECK</h2>
              <button
                type="button"
                onClick={() => setSysOpen(false)}
                className="px-2 py-1 text-[#eab042] hover:underline cursor-pointer"
              >
                [FECHAR]
              </button>
            </header>

            <menu className="space-y-2 p-0 m-0 list-none">
              {isSolo && (
                <li className="space-y-1.5">
                  <span className="block text-[10px] text-[#9ca698]">RIVAIS NO MAPA (SOLO)</span>
                  <div role="group" aria-label="Quantidade de rivais" className="grid grid-cols-3 gap-1.5">
                    {[1, 2, 3].map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={rivalCount === n}
                        onClick={() => {
                          actions.reset({ rivalCount: n });
                          setSysOpen(false);
                        }}
                        className={`min-h-[40px] sm:min-h-[32px] text-xs font-bold border cursor-pointer touch-manipulation ${
                          rivalCount === n
                            ? 'bg-[#eab042] border-[#eab042] text-[#090b09]'
                            : 'bg-[#111411] border-[#2c332b] text-[#b4bdb0] hover:border-[#eab042]'
                        }`}
                      >
                        {n}R
                      </button>
                    ))}
                  </div>
                </li>
              )}

              {isSolo && (
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      actions.togglePause();
                      setSysOpen(false);
                    }}
                    className="w-full min-h-[44px] sm:min-h-[34px] border border-[#313830] bg-[#141814] hover:border-[#eab042] text-xs font-bold text-[#ece6d8] cursor-pointer touch-manipulation"
                  >
                    {paused ? '▶ RETOMAR PARTIDA' : '⏸ PAUSAR PARTIDA'}
                  </button>
                </li>
              )}

              {isSolo && (
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setTutorialActive((v) => !v);
                      setSysOpen(false);
                    }}
                    className="w-full min-h-[44px] sm:min-h-[34px] border border-[#2f4533] bg-[#101c13] hover:border-[#62c370] text-xs font-bold text-[#7cd489] cursor-pointer touch-manipulation"
                  >
                    {tutorialActive ? '✕ OCULTAR TUTORIAL' : '? ATIVAR TUTORIAL GUIADO'}
                  </button>
                </li>
              )}

              {isSolo && (
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      actions.reset({ rivalCount });
                      setSysOpen(false);
                    }}
                    className="w-full min-h-[44px] sm:min-h-[34px] border border-[#5c2824] bg-[#211010] hover:bg-[#de5246] hover:text-[#090b09] text-xs font-bold text-[#f2958d] cursor-pointer touch-manipulation"
                  >
                    ↺ REINICIAR CAÇADA
                  </button>
                </li>
              )}

              {!isSolo && (
                <li className="text-[11px] text-[#9ca698] bg-[#0c0f0c] border border-[#232922] p-2">
                  Partida Online ativa — pausa desabilitada no multiplayer.
                </li>
              )}

              {onExitMatch && (
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setSysOpen(false);
                      onExitMatch();
                    }}
                    className="w-full min-h-[44px] sm:min-h-[34px] border border-[#313830] bg-[#101310] hover:border-[#de5246] text-xs font-bold text-[#d5d0c3] cursor-pointer touch-manipulation"
                  >
                    ← SAIR PARA O LOBBY
                  </button>
                </li>
              )}
            </menu>
          </section>
        </div>
      )}

      {/* DOSSIÊ DE TELEMETRIA DO RIVAL (Modal sheet no Mobile, Popover ancorado no Desktop) */}
      {inspectedOpp && (
        <div
          className="fixed inset-0 z-40 bg-[#050605]/70 lg:bg-transparent flex items-end sm:items-center lg:items-start justify-center p-3 lg:pt-14"
          onClick={() => setInspectedOppId(null)}
        >
          <dialog
            open
            id="rival-dossier-dialog"
            aria-modal="true"
            aria-labelledby="rival-dossier-title"
            onClick={(e) => e.stopPropagation()}
            className={`${ui.bracketBox} relative m-0 w-full max-w-md text-[#ece6d8] p-4 space-y-3 shadow-2xl font-mono`}
          >
            <header className="flex items-start justify-between gap-2 border-b border-[#252b24] pb-2.5">
              <div>
                <h2 id="rival-dossier-title" className="text-sm font-black uppercase flex items-center gap-2">
                  <span aria-hidden="true" className="w-2.5 h-2.5 inline-block" style={{ backgroundColor: inspectedOpp.color }} />
                  <span>{inspectedOpp.codename}</span>
                  <span className="text-[10px] text-[#959f90] font-normal">
                    // {inspectedOpp.isBot ? 'BOT' : 'JOGADOR'}
                  </span>
                </h2>
                <p className="text-[11px] text-[#b4bdb0] mt-1 flex flex-wrap items-center gap-1.5">
                  <span>{inspectedOpp.statusLabel}</span>
                  {inspectedOpp.lockdownRemaining > 0 && (
                    <span className="px-1.5 py-0.5 bg-[#142529] border border-[#53b0be] text-[#53b0be] text-[9.5px] font-bold">
                      LOCK {inspectedOpp.lockdownRemaining}s
                    </span>
                  )}
                  {inspectedOpp.hasFortification && (
                    <span className="px-1.5 py-0.5 bg-[#112226] border border-[#53b0be]/70 text-[#53b0be] text-[9.5px] font-bold">
                      FORT
                    </span>
                  )}
                  {inspectedOpp.hasAssaultDoctrine && (
                    <span className="px-1.5 py-0.5 bg-[#291312] border border-[#de5246]/70 text-[#f2958d] text-[9.5px] font-bold">
                      ASSLT
                    </span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <strong className="text-base text-[#eab042] tabular-nums">{inspectedOpp.progressLabel}</strong>
                <button
                  type="button"
                  aria-label="Fechar telemetria do rival"
                  onClick={() => setInspectedOppId(null)}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center border border-[#2c332b] text-xs text-[#c5c0b4] hover:border-[#eab042] hover:text-[#eab042] cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </header>

            <div>
              <meter
                min={0}
                max={100}
                value={inspectedOpp.displayPercent}
                aria-label={`Progresso de ${inspectedOpp.codename}: ${inspectedOpp.progressLabel}`}
                className="sr-only"
              />
              <div aria-hidden="true" className="grid grid-cols-10 gap-1">
                {Array.from({ length: 10 }, (_, i) => (
                  <span
                    key={i}
                    className="h-2 border border-[#2a3129]"
                    style={{ backgroundColor: i < Math.round(inspectedOpp.displayPercent / 10) ? inspectedOpp.color : '#0c0e0c' }}
                  />
                ))}
              </div>
            </div>

            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-[#0c0e0c] border border-[#232922] p-2.5">
              <div>
                <dt className="text-[9.5px] text-[#8d9689]">CAIXA</dt>
                <dd className="text-[#ece6d8] font-bold tabular-nums">{inspectedOpp.creditsLabel}</dd>
                <dd className="text-[9.5px] text-[#62c370] tabular-nums">+${inspectedOpp.totalIncome}/s</dd>
              </div>
              <div>
                <dt className="text-[9.5px] text-[#8d9689]">SETORES</dt>
                <dd className="text-[#ece6d8] font-bold tabular-nums">{inspectedOpp.ownedCount}</dd>
                <dd className="text-[9.5px] text-[#eab042]">{inspectedOpp.minerCount} miner.</dd>
              </div>
              <div>
                <dt className="text-[9.5px] text-[#8d9689]">EQUIPE</dt>
                <dd className="text-[#ece6d8] font-bold tabular-nums">{inspectedOpp.rosterTotal} total</dd>
                <dd className="text-[9.5px] text-[#a6afa2]">{inspectedOpp.idleCount} liv.</dd>
              </div>
              <div>
                <dt className="text-[9.5px] text-[#8d9689]">FIREWALL</dt>
                <dd className="text-[#53b0be] font-bold">NÍV.{inspectedOpp.firewallLevel}</dd>
                <dd className="text-[9.5px] text-[#e86b61]">{inspectedOpp.injuredCount} fer.</dd>
              </div>
            </dl>

            <button
              type="button"
              onClick={() => {
                setInspectedOppId(null);
                setTab('app');
              }}
              className={`${ui.cutBtn} w-full min-h-[44px] sm:min-h-[36px] py-2 bg-[#de5246] hover:bg-[#eb6357] text-[#090b09] text-xs font-black uppercase cursor-pointer`}
            >
              IR PARA HACKERS NA REDE [2] →
            </button>
          </dialog>
        </div>
      )}

      {/* RÁDIO INTERCEPTADOR MÓVEL (Garante histórico completo no celular!) */}
      {mobileRadioOpen && (
        <div
          className="fixed inset-0 z-40 md:hidden bg-[#050605]/80 flex items-end p-2"
          onClick={() => setMobileRadioOpen(false)}
        >
          <dialog
            open
            id="mobile-radio-dialog"
            aria-modal="true"
            aria-labelledby="mobile-radio-title"
            onClick={(e) => e.stopPropagation()}
            className={`${ui.bracketBox} relative m-0 w-full max-h-[75dvh] flex flex-col text-[#ece6d8] p-3.5 space-y-2.5 shadow-2xl font-mono`}
          >
            <header className="flex items-center justify-between gap-2 border-b border-[#252b24] pb-2">
              <h2 id="mobile-radio-title" className="text-xs font-black text-[#eab042] tracking-wider">
                RÁDIO // LOG DE OPERAÇÕES
              </h2>
              <button
                type="button"
                aria-label="Fechar rádio"
                onClick={() => setMobileRadioOpen(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center border border-[#2c332b] text-xs text-[#eab042] cursor-pointer"
              >
                ✕
              </button>
            </header>

            <div role="group" aria-label="Filtrar eventos do rádio" className="grid grid-cols-4 gap-1 text-[10.5px]">
              {RADIO_FILTERS.map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={mobileRadioFilter === id}
                  onClick={() => setMobileRadioFilter(id)}
                  className={`min-h-[36px] border font-bold cursor-pointer touch-manipulation ${
                    mobileRadioFilter === id
                      ? 'bg-[#eab042] border-[#eab042] text-[#090b09]'
                      : 'bg-[#101310] border-[#2b322a] text-[#a0a99c]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <ol aria-live="polite" className={`${ui.scrollThin} flex-1 overflow-y-auto space-y-1.5 text-[11px] pr-1`}>
              {filteredMobileLogs.map((ev) => (
                <li
                  key={ev.id}
                  className={`bg-[#0c0f0c] border-l-2 px-2 py-1.5 ${
                    ev.severity === 'danger' ? 'border-l-[#de5246] text-[#f2958d]'
                    : ev.severity === 'success' ? 'border-l-[#62c370] text-[#8be097]'
                    : ev.severity === 'warning' ? 'border-l-[#eab042] text-[#f2cb77]'
                    : 'border-l-[#5ba4b0] text-[#b8c2b5]'
                  }`}
                >
                  <time className="text-[#788274] mr-1.5">[{ev.ts}]</time>
                  {ev.message}
                </li>
              ))}
            </ol>
          </dialog>
        </div>
      )}

      {/* OVERLAY INTERATIVO DO TUTORIAL (SINGLEPLAYER) */}
      {isSolo && tutorialActive && !gameOver && (
        <TutorialOverlay
          view={view}
          activeTab={tab}
          inspectedAnyRival={inspectedAnyRival}
          onOpenTab={setTab}
          onCloseTutorial={() => setTutorialActive(false)}
        />
      )}

      {/* 2. ÁREA DE TRABALHO PRINCIPAL (TABPANEL SEMÂNTICO VINCULADO À ABA ATIVA) */}
      <div
        id={`deck-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`deck-tab-${tab}`}
        className={`${ui.scrollThin} flex-1 min-h-0 p-2 sm:p-2.5 overflow-y-auto`}
      >
        {tab === 'map' && (
          <MapTab
            view={view}
            edges={edges}
            config={config}
            sendAction={actions.sendAction}
            onOpenTab={setTab}
            focusSectorId={focusSectorId}
            onConsumeFocusSector={() => setFocusSectorId(null)}
          />
        )}
        {tab === 'app' && (
          <HuntersAppTab
            view={view}
            config={config}
            sendAction={actions.sendAction}
            onFocusSectorOnMap={handleFocusSectorOnMap}
          />
        )}
        {tab === 'equip' && <EquipmentTab view={view} config={config} sendAction={actions.sendAction} />}
      </div>

      {/* 3. BARRA DE TAREFAS INFERIOR (DOCK TÁTIL NO MOBILE + TASKBAR NO DESKTOP) */}
      <footer className={`${ui.safeBottom} bg-[#0c0e0c] border-t border-[#272d26] px-2 sm:px-2.5 pt-1.5 space-y-1.5 md:space-y-0 md:flex md:flex-wrap md:items-center md:justify-between md:gap-2 shrink-0`}>
        {/* Faixa Mobile compacta: Operações em curso + Estoque sempre visível */}
        <div className="flex md:hidden items-center justify-between gap-2 font-mono text-[10px] border-b border-[#1c211c] pb-1 overflow-x-auto">
          <div className={`${ui.noScrollbar} flex items-center gap-1.5 whitespace-nowrap`}>
            {myTasks.map((t) => (
              <span key={t.id} className="px-1.5 py-0.5 bg-[#191d19] border border-[#3a4238] text-[#eab042]">
                {t.label.slice(0, 12).toUpperCase()} <time className="font-black">{t.remaining}s</time>
              </span>
            ))}
            {outgoingHacks.map((h) => (
              <span key={h.id} className="px-1.5 py-0.5 bg-[#291312] border border-[#de5246] text-[#f2958d]">
                HACK → {h.targetCodename.slice(0, 6).toUpperCase()} <time className="font-black">{h.remaining}s</time>
              </span>
            ))}
            {myTasks.length === 0 && outgoingHacks.length === 0 && (
              <span className={anyExtracting ? 'text-[#f2958d] font-bold' : 'text-[#9ca698]'}>
                {view.objective.tag}
              </span>
            )}
          </div>

          <dl aria-label="Estoque de consumíveis" className="flex items-center gap-2 text-[#9ca698] shrink-0">
            <div className="flex items-center gap-0.5">
              <dt>M:</dt><dd className="text-[#62c370] font-bold">{me.inventory.medkit}</dd>
            </div>
            <div className="flex items-center gap-0.5">
              <dt>E:</dt><dd className="text-[#5ba4b0] font-bold">{me.inventory.sector_shield}</dd>
            </div>
            <div className="flex items-center gap-0.5">
              <dt>B:</dt><dd className="text-[#d97f42] font-bold">{me.inventory.breach_charge || 0}</dd>
            </div>
            <div className="flex items-center gap-0.5">
              <dt>P:</dt><dd className="text-[#eab042] font-bold">{me.inventory.auto_purge}</dd>
            </div>
          </dl>
        </div>

        {/* Navegação Principal (Grid 4 colunas no Mobile com RÁDIO; inline no Desktop) */}
        <nav aria-label="Barra de aplicativos do Deck" className="grid grid-cols-4 gap-1 md:flex md:items-center">
          <div role="tablist" aria-label="Aplicativos do Deck" className="col-span-3 grid grid-cols-3 gap-1 md:flex md:items-center">
            {DECK_APPS.map((a, idx) => {
              const active = tab === a.id;
              const showBadge = a.id === 'app' && appBadge > 0;
              const urgent = a.id === 'app' && (readyReqCount > 0 || anyExtracting);

              return (
                <button
                  key={a.id}
                  id={`deck-tab-${a.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`deck-panel-${a.id}`}
                  tabIndex={active ? 0 : -1}
                  onKeyDown={(e) => handleTabListKeyDown(e, idx)}
                  onClick={() => setTab(a.id)}
                  className={`min-h-[44px] md:min-h-[34px] px-2 md:px-3 py-1.5 font-mono text-[11px] md:text-xs font-bold flex items-center justify-center gap-1.5 border transition cursor-pointer touch-manipulation ${
                    active
                      ? 'bg-[#1e1b12] border-[#eab042] text-[#f5c45e] shadow-[inset_0_-2px_0_#eab042]'
                      : 'bg-[#111411] border-[#252b24] text-[#9ca698] hover:text-[#dfd9cb] hover:border-[#414a3f]'
                  }`}
                >
                  <span className="hidden md:inline text-[10px] opacity-65">[{a.key}]</span>
                  <span>{a.shortLabel}</span>
                  {showBadge && (
                    <span className={`text-[10px] px-1 font-black ${urgent ? 'bg-[#eab042] text-[#090b09]' : 'bg-[#222821] text-[#d5d0c3]'}`}>
                      {appBadge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Botão RÁDIO exclusivo para Mobile (< md) */}
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={mobileRadioOpen}
            aria-controls="mobile-radio-dialog"
            onClick={openMobileRadio}
            className={`md:hidden min-h-[44px] px-2 py-1.5 font-mono text-[11px] font-bold flex items-center justify-center gap-1 border cursor-pointer touch-manipulation ${
              hasUnreadDangerLog
                ? 'bg-[#2a1110] border-[#de5246] text-[#f2958d]'
                : 'bg-[#111411] border-[#252b24] text-[#eab042]'
            }`}
          >
            <span>RÁDIO</span>
            {hasUnreadDangerLog && <span aria-hidden="true" className="w-1.5 h-1.5 bg-[#de5246]" />}
          </button>
        </nav>

        {/* Operações ativas (Desktop) */}
        <div className="hidden md:flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
          {myTasks.map((t) => (
            <span key={t.id} className="px-2 py-0.5 bg-[#191d19] border border-[#3a4238] text-[#eab042]">
              {t.label.toUpperCase()} <time className="font-black tabular-nums">{t.remaining}s</time>
            </span>
          ))}
          {outgoingHacks.map((h) => (
            <span key={h.id} className="px-2 py-0.5 bg-[#291312] border border-[#de5246] text-[#f2958d]">
              HACK → {h.targetCodename.toUpperCase()} <time className="font-black tabular-nums">{h.remaining}s</time>
            </span>
          ))}
        </div>

        {/* Inventário + Objetivo (Desktop) */}
        <div className="hidden md:flex items-center gap-3 font-mono text-[10.5px]">
          <dl aria-label="Estoque de consumíveis" className="flex items-center gap-2 text-[#9ca698]">
            <div className="flex items-center gap-0.5">
              <dt>MED:</dt><dd className="text-[#62c370] font-bold">{me.inventory.medkit}</dd>
            </div>
            <div className="flex items-center gap-0.5">
              <dt>ESC:</dt><dd className="text-[#5ba4b0] font-bold">{me.inventory.sector_shield}</dd>
            </div>
            <div className="flex items-center gap-0.5">
              <dt>BRC:</dt><dd className="text-[#d97f42] font-bold">{me.inventory.breach_charge || 0}</dd>
            </div>
            <div className="flex items-center gap-0.5">
              <dt>PRG:</dt><dd className="text-[#eab042] font-bold">{me.inventory.auto_purge}</dd>
            </div>
          </dl>
          <span
            className={`hidden xl:inline px-2 py-0.5 border text-[10px] font-bold ${
              anyExtracting ? 'bg-[#2a1110] border-[#de5246] text-[#f2958d]' : 'bg-[#171b16] border-[#2c332b] text-[#eab042]'
            }`}
          >
            {view.objective.tag}
          </span>
        </div>
      </footer>

      {/* Toast tático flutuante responsivo */}
      {toastMsg && (
        <div
          role="alert"
          className="fixed top-24 sm:top-14 left-3 right-3 sm:left-auto sm:right-4 z-40 sm:max-w-sm bg-[#241010]/95 border border-[#de5246] px-3 py-2 shadow-2xl font-mono text-xs text-[#f2958d] flex items-center justify-between gap-3 backdrop-blur-sm"
        >
          <span>! {toastMsg}</span>
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setToastMsg(null)}
            className="min-w-[32px] min-h-[32px] flex items-center justify-center text-[#eab042] font-black cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      <MinigameModal
        modal={me.activeModal}
        autoPurgeCount={me.inventory.auto_purge}
        sendAction={actions.sendAction}
      />

      {gameOver && (
        <div className="fixed inset-0 z-50 bg-[#050605]/90 backdrop-blur-sm flex items-center justify-center p-4">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="gameover-title"
            className={`${ui.bracketBox} relative m-0 max-w-md w-full text-[#ece6d8] p-6 text-center space-y-4`}
          >
            <h2
              id="gameover-title"
              className={`text-2xl font-mono font-black tracking-wider ${iWon ? 'text-[#62c370]' : 'text-[#de5246]'}`}
            >
              {iWon ? 'CONTRATO CONCLUÍDO' : `${(view.winnerCodename || 'RIVAL').toUpperCase()} VENCEU`}
            </h2>
            <p className="text-sm text-[#c5c0b4]">{view.objective.text}</p>
            {isSolo ? (
              <button
                type="button"
                onClick={() => actions.reset({ rivalCount })}
                className={`${ui.cutBtn} w-full min-h-[44px] py-2.5 bg-[#eab042] hover:bg-[#f5c45e] text-[#090b09] font-mono font-black text-xs uppercase tracking-wider cursor-pointer`}
              >
                INICIAR NOVA CAÇADA
              </button>
            ) : onExitMatch ? (
              <button
                type="button"
                onClick={onExitMatch}
                className={`${ui.cutBtn} w-full min-h-[44px] py-2.5 bg-[#eab042] hover:bg-[#f5c45e] text-[#090b09] font-mono font-black text-xs uppercase tracking-wider cursor-pointer`}
              >
                VOLTAR AO LOBBY
              </button>
            ) : null}
          </dialog>
        </div>
      )}
    </section>
  );
}
