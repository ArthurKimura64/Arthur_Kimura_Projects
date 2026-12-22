'use client';

import { useState, useEffect, memo } from 'react';
import { getHunterHireCost, formatClock } from '../engine/utils.js';
import {
  ACTION_TYPES,
  TEAM_STATUS,
  HUNTER_STATUS,
} from '../engine/core/constants.js';
import { getTwoAxisHackerPreview } from '../engine/core/minigameEngine.js';
import ui from './fieldDeck.module.css';

const FILTERS = [
  { id: 'all', label: 'TODOS' },
  { id: 'requests', label: 'CONTRATOS' },
  { id: 'hunters', label: 'CAÇADORES' },
  { id: 'hackers', label: 'HACKERS' },
];

function HuntersAppTab({
  view,
  config,
  sendAction,
  onFocusSectorOnMap = null,
  selectedHackTargetId = null,
  onSelectHackTarget = null,
  filter: controlledFilter = null,
  onChangeFilter = null,
  isActive = true,
}) {
  const { me, opponents, sectors, requests, hunterOffers, hackerOffers, myHacks, nextHunterIn, nextHackerIn } = view;

  const [mobilePane, setMobilePane] = useState('board'); // 'board' | 'roster'
  const [localFilter, setLocalFilter] = useState('all');
  const [localTargetId, setLocalTargetId] = useState(opponents[0]?.teamId || null);
  // Permite escolher alvos diferentes em cada cartão de Hacker simultaneamente!
  const [cardTargetOverrides, setCardTargetOverrides] = useState({});

  const filter = controlledFilter ?? localFilter;
  const setFilter = onChangeFilter ?? setLocalFilter;

  const globalTargetId = selectedHackTargetId ?? localTargetId;
  const setGlobalTargetId = (teamId) => {
    setLocalTargetId(teamId);
    onSelectHackTarget?.(teamId);
    setCardTargetOverrides({});
  };

  useEffect(() => {
    if (!opponents.length) return;
    if (!opponents.some((o) => o.teamId === globalTargetId)) {
      const preferred =
        opponents.find((o) => o.status === TEAM_STATUS.EXTRACTING) ||
        opponents.find((o) => o.lockdownRemaining === 0 && !o.isHackBusy) ||
        opponents[0];
      if (preferred) {
        setLocalTargetId(preferred.teamId);
        onSelectHackTarget?.(preferred.teamId);
      }
    }
  }, [opponents, globalTargetId, onSelectHackTarget]);

  const defaultTargetOpp = opponents.find((o) => o.teamId === globalTargetId) || opponents[0] || null;
  const atCap = me.idleCount >= config.match.maxIdleHunters;
  const isRecovering = me.status === TEAM_STATUS.RECOVERING;

  const readyRequests = requests.filter((r) => r.isReady);
  const pendingRequests = requests.filter((r) => !r.isReady);
  const outgoingHacks = myHacks.filter((h) => h.direction === 'OUTGOING');
  const totalBoardItems = requests.length + hunterOffers.length + hackerOffers.length;

  const showHunters = filter === 'all' || filter === 'hunters';
  const showHackers = filter === 'all' || filter === 'hackers';
  const showRequests = filter === 'all' || filter === 'requests';

  const visibleCount =
    (showRequests ? requests.length : 0) +
    (showHunters ? hunterOffers.length : 0) +
    (showHackers ? hackerOffers.length : 0);

  const selectCardTarget = (offerId, teamId) => {
    setCardTargetOverrides((prev) => ({ ...prev, [offerId]: teamId }));
    setLocalTargetId(teamId);
    onSelectHackTarget?.(teamId);
  };

  return (
    <div className="flex flex-col lg:grid lg:grid-cols-[305px_1fr] gap-2 sm:gap-2.5 h-full min-h-0">
      {/* ALTERNADOR MOBILE (< lg) */}
      <nav aria-label="Alternar painel da Rede" className="grid grid-cols-2 gap-1.5 lg:hidden shrink-0 font-mono">
        <button
          type="button"
          aria-pressed={mobilePane === 'board'}
          onClick={() => setMobilePane('board')}
          className={`min-h-[44px] px-3 py-2 text-xs font-black border flex items-center justify-center gap-2 cursor-pointer touch-manipulation ${
            mobilePane === 'board'
              ? 'bg-[#eab042] border-[#eab042] text-[#090b09]'
              : 'bg-[#101310] border-[#2c332b] text-[#b4bdb0]'
          }`}
        >
          <span>MURAL</span>
          <span
            className={`px-1.5 py-0.5 text-[10px] font-black ${
              mobilePane === 'board'
                ? 'bg-[#090b09] text-[#eab042]'
                : readyRequests.length > 0
                ? 'bg-[#62c370] text-[#090b09]'
                : 'bg-[#1e231e] text-[#c7c2b4]'
            }`}
          >
            {totalBoardItems}
          </span>
        </button>

        <button
          type="button"
          aria-pressed={mobilePane === 'roster'}
          onClick={() => setMobilePane('roster')}
          className={`min-h-[44px] px-3 py-2 text-xs font-black border flex items-center justify-center gap-2 cursor-pointer touch-manipulation ${
            mobilePane === 'roster'
              ? 'bg-[#eab042] border-[#eab042] text-[#090b09]'
              : 'bg-[#101310] border-[#2c332b] text-[#b4bdb0]'
          }`}
        >
          <span>EFETIVO &amp; RIVAIS</span>
          <span
            className={`px-1.5 py-0.5 text-[10px] font-black ${
              me.injuredCount > 0
                ? 'bg-[#de5246] text-[#090b09]'
                : mobilePane === 'roster'
                ? 'bg-[#090b09] text-[#eab042]'
                : 'bg-[#1e231e] text-[#c7c2b4]'
            }`}
          >
            {me.roster.length}
          </span>
        </button>
      </nav>

      {/* TRILHO ESQUERDO: EFETIVO + TELEMETRIA / MIRA PADRÃO DE HACKERS */}
      <aside
        aria-labelledby="roster-rail-title"
        className={`${ui.bracketBox} ${mobilePane === 'roster' ? 'flex' : 'hidden'} lg:flex flex-col flex-1 min-h-0 overflow-hidden`}
      >
        <header className="px-3 py-2 border-b border-[#252b24] bg-[#0d100d] flex items-center justify-between text-[10.5px] font-mono uppercase tracking-[0.12em] shrink-0">
          <h2 id="roster-rail-title" className="text-[#eab042] font-bold">
            EFETIVO // {me.roster.length}
          </h2>
          <span className="text-[#b4bdb0] tabular-nums">
            BASE {me.idleCount}/{config.match.maxIdleHunters}
          </span>
        </header>

        <ul className={`${ui.scrollThin} flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5`}>
          {me.roster.map((h) => {
            const info = config.ranks[h.rank];
            const nextCost = info.nextRank ? config.ranks[info.nextRank].promoteCost : null;
            const secName = h.sectorId ? sectors[h.sectorId]?.name : null;
            const led =
              h.status === HUNTER_STATUS.IDLE ? '#eab042'
              : h.status === HUNTER_STATUS.STATIONED ? '#62c370'
              : h.status === HUNTER_STATUS.INJURED ? '#de5246'
              : '#53b0be';

            return (
              <li key={h.id} className="bg-[#0c0f0c] border border-[#232922] p-2.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span aria-hidden="true" className="w-2 h-2 shrink-0" style={{ backgroundColor: led }} />
                    <span className="font-mono font-bold text-[#ece6d8] truncate">{h.name}</span>
                  </div>
                  <span className="font-mono text-[11px] font-black px-1.5 py-0.5 bg-[#191e19] border border-[#313830] text-[#eab042] shrink-0">
                    {h.rank} // P{info.power}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-1.5 text-[10.5px] font-mono">
                  <span className="text-[#9ca698] truncate">
                    {h.status === HUNTER_STATUS.IDLE && 'LIVRE NA BASE'}
                    {h.status === HUNTER_STATUS.STATIONED && `GUARD: ${secName}`}
                    {h.status === HUNTER_STATUS.BUSY && 'EM OPERAÇÃO'}
                    {h.status === HUNTER_STATUS.INJURED && (
                      <>FERIDO (<time className="tabular-nums">{h.injuryTimer}s</time>)</>
                    )}
                  </span>

                  <div className="flex items-center gap-1 shrink-0">
                    {h.status === HUNTER_STATUS.INJURED && me.inventory.medkit > 0 && (
                      <button
                        type="button"
                        onClick={() => sendAction(ACTION_TYPES.HEAL_HUNTER, { hunterId: h.id })}
                        className="min-h-[34px] lg:min-h-[24px] px-2 py-0.5 bg-[#62c370] text-[#090b09] font-black text-[10px] cursor-pointer touch-manipulation"
                      >
                        CURAR
                      </button>
                    )}
                    {nextCost && (h.status === HUNTER_STATUS.IDLE || h.status === HUNTER_STATUS.STATIONED) && (
                      <button
                        type="button"
                        disabled={isRecovering || me.credits < nextCost}
                        onClick={() => sendAction(ACTION_TYPES.PROMOTE_HUNTER, { hunterId: h.id })}
                        className="min-h-[34px] lg:min-h-[24px] px-2 py-0.5 bg-[#eab042] hover:bg-[#f5c45e] disabled:bg-[#1e231e] disabled:text-[#788274] text-[#090b09] font-black text-[10px] cursor-pointer disabled:cursor-not-allowed touch-manipulation"
                      >
                        ↑{info.nextRank} ${nextCost}
                      </button>
                    )}
                    {h.status === HUNTER_STATUS.IDLE && me.roster.length > 1 && (
                      <button
                        type="button"
                        disabled={isRecovering}
                        aria-label={`Dispensar ${h.name} com 50% de reembolso`}
                        title="Dispensar (50% reembolso)"
                        onClick={() => sendAction(ACTION_TYPES.DISMISS_HUNTER, { hunterId: h.id })}
                        className="min-w-[34px] min-h-[34px] lg:min-w-[26px] lg:min-h-[24px] px-1.5 py-0.5 border border-[#5c2824] text-[#f2958d] hover:bg-[#de5246] hover:text-[#090b09] text-[10px] font-bold cursor-pointer touch-manipulation"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        {/* Painel de Telemetria & Mira Padrão de Hackers */}
        <section aria-labelledby="hacker-target-title" className="p-2.5 border-t border-[#252b24] bg-[#0d100d] space-y-1.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <h3 id="hacker-target-title" className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#9ca698] font-bold">
              ALVO PADRÃO DE HACKERS
            </h3>
            <span className="text-[9.5px] font-mono text-[#788274]">{opponents.length} RIVAIS</span>
          </div>
          <div role="group" aria-label="Alvo padrão para ataques de Hackers" className="grid grid-cols-1 gap-1.5">
            {opponents.map((opp) => {
              const active = defaultTargetOpp?.teamId === opp.teamId;
              const isBusy = Boolean(opp.isHackBusy) || outgoingHacks.some((h) => h.targetTeamId === opp.teamId);
              return (
                <button
                  key={opp.teamId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setGlobalTargetId(opp.teamId);
                    if (mobilePane === 'roster') setMobilePane('board');
                  }}
                  className={`min-h-[44px] px-2.5 py-2 text-left text-xs font-mono border space-y-1 cursor-pointer touch-manipulation ${
                    active
                      ? 'bg-[#1c211b] border-[#eab042] text-[#f0eadc]'
                      : 'bg-[#0b0d0b] border-[#222821] text-[#a0a99c] hover:border-[#495247]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <span className="truncate">
                      <span aria-hidden="true" style={{ color: opp.color }}>■</span> {opp.codename.toUpperCase()}
                    </span>
                    {opp.status === TEAM_STATUS.EXTRACTING ? (
                      <span className="text-[9.5px] text-[#f2958d] font-black shrink-0 animate-pulse">EXTRAINDO!</span>
                    ) : isBusy ? (
                      <span className="text-[9.5px] text-[#f0a56b] font-black shrink-0">⚡ SOB HACK</span>
                    ) : opp.lockdownRemaining > 0 ? (
                      <span className="text-[9.5px] text-[#53b0be] font-black shrink-0 tabular-nums">LOCK {opp.lockdownRemaining}s</span>
                    ) : (
                      <span className="text-[10px] text-[#eab042] shrink-0 tabular-nums">{opp.progressLabel}</span>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#a6afa2]">
                    <span><strong className="text-[#62c370] tabular-nums">{opp.creditsLabel}</strong> (+${opp.totalIncome}/s)</span>
                    <span>{opp.ownedCount} set • {opp.rosterTotal} eq • <strong className="text-[#53b0be]">FW{opp.firewallLevel}</strong></span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </aside>

      {/* PAINEL PRINCIPAL: MURAL DARKNET COMPARTILHADO */}
      <section
        aria-labelledby="network-board-title"
        className={`${ui.bracketBox} ${mobilePane === 'board' ? 'flex' : 'hidden'} lg:flex flex-col flex-1 min-h-0 overflow-hidden`}
      >
        <header className="px-2.5 sm:px-3 py-2 border-b border-[#252b24] bg-[#0d100d] flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 shrink-0">
          <h2 id="network-board-title" className="sr-only">Mural compartilhado da Rede</h2>

          <div
            role="group"
            aria-label="Filtros do mural"
            className={`${ui.noScrollbar} flex items-center gap-1 overflow-x-auto whitespace-nowrap`}
          >
            {FILTERS.map((f) => {
              const count =
                f.id === 'hunters' ? hunterOffers.length
                : f.id === 'hackers' ? hackerOffers.length
                : f.id === 'requests' ? `${requests.length}/${config.market.maxLiveRequests}`
                : totalBoardItems;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={filter === f.id}
                  onClick={() => setFilter(f.id)}
                  className={`min-h-[38px] sm:min-h-[30px] px-2.5 py-1 text-[11px] font-mono font-bold border cursor-pointer touch-manipulation shrink-0 ${
                    filter === f.id
                      ? 'bg-[#eab042] border-[#eab042] text-[#090b09]'
                      : 'bg-[#111411] border-[#293028] text-[#a0a99c] hover:text-[#dfd9cb]'
                  }`}
                >
                  {f.label} [{count}]
                </button>
              );
            })}
          </div>

          <dl className="flex items-center gap-3 text-[10.5px] font-mono text-[#9ca698] shrink-0">
            <div className="flex items-center gap-1">
              <dt>CAÇADOR:</dt>
              <dd className="text-[#5ba4b0] font-bold tabular-nums">{nextHunterIn}s</dd>
            </div>
            <div className="flex items-center gap-1">
              <dt>HACKER:</dt>
              <dd className="text-[#f2958d] font-bold tabular-nums">{nextHackerIn}s</dd>
            </div>
          </dl>
        </header>

        {/* Barra de Hackers enviados em curso */}
        {outgoingHacks.length > 0 && (
          <div role="status" className="bg-[#241312] border-b border-[#de5246] px-3 py-1.5 flex flex-wrap items-center gap-3 text-xs font-mono text-[#f2958d] shrink-0">
            {outgoingHacks.map((h) => (
              <span key={h.id} className="font-bold">
                ⚡ HACK EM CURSO: {h.hackerCodename} [{h.hackerRank}] → {h.targetCodename.toUpperCase()} (<time className="tabular-nums">{h.remaining}s</time>)...
              </span>
            ))}
          </div>
        )}

        <div className={`${ui.scrollThin} flex-1 min-h-0 overflow-y-auto p-2.5 sm:p-3 space-y-3`}>
          <p className="text-[11px] font-mono text-[#959f90] border-b border-[#1f251e] pb-2">
            REDE GLOBAL // DISPUTE CONTRATOS, RECRUTE CAÇADORES E ESCOLHA O ALVO DE CADA HACKER DIRETO NO CARTÃO.
          </p>

          {visibleCount === 0 && (
            <p className="py-10 text-center font-mono text-xs text-[#8b9687]">
              Nenhuma oferta ativa neste filtro. Novos sinais entram automaticamente.
            </p>
          )}

          <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {/* Contratos prontos */}
            {showRequests && readyRequests.map((req) => (
              <li key={req.id}>
                <article className={`${ui.cutCard} h-full bg-[#112014] border border-[#62c370] border-l-4 p-3 flex flex-col justify-between gap-2.5`}>
                  <div>
                    <header className="flex justify-between text-[10px] font-mono">
                      <span className="font-black text-[#62c370]">★ CONTRATO PRONTO</span>
                      <time className="text-[#d5d0c3] tabular-nums">{formatClock(req.expiresIn)}</time>
                    </header>
                    <h3 className="text-sm font-black text-[#f0eadc] mt-1">{req.title}</h3>
                    <p className="text-xs text-[#c1cabd] mt-0.5">{req.desc}</p>
                  </div>
                  <button
                    type="button"
                    disabled={isRecovering}
                    onClick={() => sendAction(ACTION_TYPES.CLAIM_REQUEST, { requestId: req.id })}
                    className={`${ui.cutBtn} w-full min-h-[44px] lg:min-h-[36px] py-2 text-xs font-mono font-black uppercase bg-[#62c370] hover:bg-[#77d484] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] cursor-pointer disabled:cursor-not-allowed`}
                  >
                    RECEBER +${req.reward}
                  </button>
                </article>
              </li>
            ))}

            {/* Hackers disponíveis — AGORA COM SELETOR DE ALVO DIRETO DENTRO DE CADA CARTÃO! */}
            {showHackers && hackerOffers.map((offer) => {
              const pct = Math.max(0, Math.round((offer.expiresIn / Math.max(1, offer.totalLife)) * 100));
              const bypassLock = Boolean(offer.op.requiresExtracting || offer.isEmergencyEmp);
              const extractingOpps = opponents.filter((o) => o.status === TEAM_STATUS.EXTRACTING);
              const candidateOpps = offer.op.requiresExtracting ? extractingOpps : opponents;

              const preferredId = cardTargetOverrides[offer.id] || defaultTargetOpp?.teamId;
              const effTarget =
                candidateOpps.find((o) => o.teamId === preferredId) ||
                candidateOpps.find((o) => !o.isHackBusy && (bypassLock || o.lockdownRemaining === 0)) ||
                candidateOpps[0] ||
                null;

              const targetLocked = Boolean(effTarget && !bypassLock && effTarget.lockdownRemaining > 0);
              const targetBusy = Boolean(
                effTarget &&
                  (effTarget.isHackBusy || outgoingHacks.some((h) => h.targetTeamId === effTarget.teamId))
              );

              const defensePreview = effTarget
                ? getTwoAxisHackerPreview({
                    hackerRank: offer.rank,
                    firewallLevel: effTarget.firewallLevel || 0,
                    config,
                  })
                : null;

              let reason = null;
              if (isRecovering) reason = `CONGELADO (${me.recoverRemaining}s)`;
              else if (offer.op.requiresExtracting && extractingOpps.length === 0) reason = 'NINGUÉM EXTRAINDO';
              else if (!effTarget) reason = 'SELECIONE UM ALVO';
              else if (targetBusy) reason = `${effTarget.codename.toUpperCase()} OCUPADO`;
              else if (targetLocked) reason = `${effTarget.codename.toUpperCase()} EM LOCKDOWN (${effTarget.lockdownRemaining}s)`;
              else if (me.credits < offer.cost) reason = `FALTA $${offer.cost - me.credits} ($${offer.cost})`;

              return (
                <li key={offer.id}>
                  <article
                    className={`${ui.cutCard} h-full border border-l-4 p-3 flex flex-col justify-between gap-2.5 ${
                      offer.isEmergencyEmp ? 'bg-[#2a1111] border-[#de5246]' : 'bg-[#1a1212] border-[#b0473f]'
                    }`}
                  >
                    <div className="space-y-2">
                      <div>
                        <header className="flex justify-between items-center text-[10px] font-mono">
                          <span className="font-black px-1.5 py-0.5 bg-[#de5246] text-[#090b09]">
                            {offer.isEmergencyEmp ? 'EMP EMERGÊNCIA' : `HACKER // RANK ${offer.rank}`}
                          </span>
                          <time className="text-[#d5d0c3] tabular-nums">{offer.expiresIn}s</time>
                        </header>
                        <h3 className="text-sm font-mono font-black text-[#f0eadc] mt-1.5">{offer.codename}</h3>
                        <p className="text-xs font-bold text-[#eab042]">{offer.op.label}</p>
                        <p className="text-[11.5px] text-[#b8b2a7] mt-0.5">{offer.op.desc}</p>
                        <progress value={offer.expiresIn} max={Math.max(1, offer.totalLife)} aria-label={`Tempo restante: ${offer.expiresIn}s`} className="sr-only" />
                        <div aria-hidden="true" className="w-full h-1 bg-[#291b1a] mt-2">
                          <div className="h-full bg-[#de5246]" style={{ width: `${pct}%` }} />
                        </div>
                      </div>

                      {/* SELETOR DIRETO DE ALVO NO PRÓPRIO CARTÃO */}
                      {candidateOpps.length > 0 && (
                        <div className="space-y-1.5 pt-1 border-t border-[#2e1d1c]">
                          <span className="block text-[9.5px] font-mono uppercase tracking-wider text-[#c5a9a6] font-bold">
                            {candidateOpps.length > 1 ? 'ESCOLHA O ALVO:' : 'ALVO TRAVADO:'}
                          </span>

                          <div
                            role="group"
                            aria-label={`Escolher alvo para ${offer.codename}`}
                            className={`grid gap-1 ${
                              candidateOpps.length === 1
                                ? 'grid-cols-1'
                                : candidateOpps.length === 2
                                ? 'grid-cols-2'
                                : 'grid-cols-3'
                            }`}
                          >
                            {candidateOpps.map((opp) => {
                              const isPicked = effTarget?.teamId === opp.teamId;
                              const oppBusy =
                                Boolean(opp.isHackBusy) ||
                                outgoingHacks.some((h) => h.targetTeamId === opp.teamId);
                              const oppLocked = !bypassLock && opp.lockdownRemaining > 0;
                              const unavailable = oppBusy || oppLocked;

                              return (
                                <button
                                  key={opp.teamId}
                                  type="button"
                                  aria-pressed={isPicked}
                                  onClick={() => selectCardTarget(offer.id, opp.teamId)}
                                  className={`min-h-[36px] px-1.5 py-1 border font-mono text-[10px] text-left flex flex-col justify-center cursor-pointer touch-manipulation ${
                                    isPicked
                                      ? 'bg-[#2b1a14] border-[#eab042] text-[#f5c45e]'
                                      : unavailable
                                      ? 'bg-[#120e0e] border-[#261d1d] text-[#7c7474] opacity-75 hover:opacity-100'
                                      : 'bg-[#110d0d] border-[#382726] text-[#d5ccc6] hover:border-[#eab042]/70'
                                  }`}
                                >
                                  <span className="font-bold truncate flex items-center gap-1">
                                    <span aria-hidden="true" className="w-1.5 h-1.5 inline-block shrink-0" style={{ backgroundColor: opp.color }} />
                                    <span className="truncate">{opp.codename}</span>
                                  </span>
                                  <span className="text-[9px] tabular-nums truncate">
                                    {opp.status === TEAM_STATUS.EXTRACTING ? (
                                      <strong className="text-[#f2958d]">★ EXTR!</strong>
                                    ) : oppBusy ? (
                                      <span className="text-[#f0a56b]">⚡ OCUP.</span>
                                    ) : oppLocked ? (
                                      <span className="text-[#53b0be]">🔒 {opp.lockdownRemaining}s</span>
                                    ) : (
                                      <span className="text-[#9ca698]">{opp.progressLabel} • {opp.creditsLabel}</span>
                                    )}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          {/* Resumo tático do alvo selecionado (Firewall + janela defensiva) */}
                          {effTarget && defensePreview && (
                            <p className="text-[9.5px] font-mono text-[#a6afa2] flex items-center justify-between gap-2 bg-[#120c0c] px-2 py-1 border border-[#2a1b1a]">
                              <span>
                                DEF: <strong className="text-[#53b0be]">FW{effTarget.firewallLevel}</strong>
                                {effTarget.firewallLevel >= 2 ? ' (-35% dano)' : ''}
                              </span>
                              <span className="tabular-nums">
                                N{defensePreview.lockLevel}/8 • <strong className="text-[#ece6d8]">{defensePreview.timeRange}</strong>
                              </span>
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(reason)}
                      onClick={() =>
                        sendAction(ACTION_TYPES.HIRE_HACKER_OFFER, {
                          offerId: offer.id,
                          targetTeamId: effTarget.teamId,
                        })
                      }
                      className={`${ui.cutBtn} w-full min-h-[44px] lg:min-h-[36px] py-2 text-xs font-mono font-black uppercase bg-[#de5246] hover:bg-[#eb6357] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] cursor-pointer disabled:cursor-not-allowed`}
                    >
                      {reason || `DISPARAR EM ${effTarget.codename.toUpperCase()} ($${offer.cost})`}
                    </button>
                  </article>
                </li>
              );
            })}

            {/* Caçadores disponíveis */}
            {showHunters && hunterOffers.map((offer) => {
              const hireDiscount = me.districtSynergies?.hireDiscountPercent || 0;
              const cost = getHunterHireCost({
                rank: offer.rank,
                totalHunters: me.roster.length,
                config,
                discountPercent: hireDiscount,
              });
              const pct = Math.max(0, Math.round((offer.expiresIn / Math.max(1, offer.totalLife)) * 100));
              const reason = isRecovering
                ? `CONGELADO (${me.recoverRemaining}s)`
                : atCap
                ? `BASE LOTADA (${me.idleCount}/${config.match.maxIdleHunters})`
                : me.credits < cost
                ? `FALTA $${cost - me.credits} ($${cost})`
                : null;

              return (
                <li key={offer.id}>
                  <article className={`${ui.cutCard} h-full bg-[#10181a] border border-[#5ba4b0] border-l-4 p-3 flex flex-col justify-between gap-2.5`}>
                    <div>
                      <header className="flex justify-between items-center text-[10px] font-mono">
                        <span className="font-black px-1.5 py-0.5 bg-[#5ba4b0] text-[#090b09]">
                          CAÇADOR // RANK {offer.rank}
                        </span>
                        <time className="text-[#d5d0c3] tabular-nums">{offer.expiresIn}s</time>
                      </header>
                      <h3 className="text-sm font-mono font-black text-[#f0eadc] mt-1.5">{offer.name}</h3>
                      <p className="text-xs font-mono text-[#c1d0d3] mt-0.5">
                        PODER <strong className="text-[#eab042]">{offer.power}</strong> // AÇÃO {offer.actionSeconds}s
                      </p>
                      <progress value={offer.expiresIn} max={Math.max(1, offer.totalLife)} aria-label={`Tempo restante: ${offer.expiresIn}s`} className="sr-only" />
                      <div aria-hidden="true" className="w-full h-1 bg-[#1b282b] mt-2">
                        <div className="h-full bg-[#5ba4b0]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(reason)}
                      onClick={() => sendAction(ACTION_TYPES.HIRE_HUNTER_OFFER, { offerId: offer.id })}
                      className={`${ui.cutBtn} w-full min-h-[44px] lg:min-h-[36px] py-2 text-xs font-mono font-black uppercase bg-[#5ba4b0] hover:bg-[#71bbc7] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] cursor-pointer disabled:cursor-not-allowed`}
                    >
                      {reason || `RECRUTAR ($${cost}${hireDiscount > 0 ? ` • -${hireDiscount}%` : ''})`}
                    </button>
                  </article>
                </li>
              );
            })}

            {/* Contratos em aberto */}
            {showRequests && pendingRequests.map((req) => {
              const pct = Math.max(0, Math.round((req.expiresIn / Math.max(1, req.totalLife)) * 100));
              const isBountyOnMe = req.kind === 'RETALIATION' && req.targetTeamId === me.teamId;
              return (
                <li key={req.id}>
                  <article
                    className={`${ui.cutCard} h-full border border-l-4 p-3 flex flex-col justify-between gap-2.5 ${
                      isBountyOnMe
                        ? 'bg-[#151212] border-[#423231] border-l-[#9e6460]'
                        : 'bg-[#121512] border-[#2c332b] border-l-[#eab042]'
                    }`}
                  >
                    <div>
                      <header className="flex justify-between text-[10px] font-mono text-[#959f90]">
                        <span className={isBountyOnMe ? 'text-[#c29793]' : undefined}>
                          {isBountyOnMe ? `ALVO: SUA GUILDA // ${req.client}` : `CONTRATO // ${req.client}`}
                        </span>
                        <time className="tabular-nums">{formatClock(req.expiresIn)}</time>
                      </header>
                      <h3 className={`text-sm font-bold mt-1 ${isBountyOnMe ? 'text-[#e3cfcd]' : 'text-[#ece6d8]'}`}>
                        {isBountyOnMe ? 'Recompensa pela sua cabeça' : req.title}
                      </h3>
                      <p className="text-xs text-[#aeb6aa] mt-0.5">
                        {isBountyOnMe
                          ? `Rivais podem receber $${req.reward} se sabotarem ou tomarem 1 setor seu.`
                          : req.desc}
                      </p>
                      <progress value={req.expiresIn} max={Math.max(1, req.totalLife)} aria-label={`Tempo restante: ${formatClock(req.expiresIn)}`} className="sr-only" />
                      <div aria-hidden="true" className="w-full h-1 bg-[#1e231e] mt-2">
                        <div
                          className={`h-full ${isBountyOnMe ? 'bg-[#9e6460]/70' : 'bg-[#eab042]/75'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex items-stretch gap-1.5">
                      <div
                        className={`flex-1 flex items-center justify-center min-h-[40px] lg:min-h-[32px] py-1 bg-[#0b0d0b] border border-[#222821] text-xs font-mono font-bold ${
                          isBountyOnMe ? 'text-[#c29793]' : 'text-[#eab042]'
                        }`}
                      >
                        {isBountyOnMe ? `PRÊMIO P/ RIVAIS: $${req.reward}` : `RECOMPENSA +$${req.reward}`}
                      </div>
                      {onFocusSectorOnMap && (req.sectorId || req.sectorIds?.[0]) && (
                        <button
                          type="button"
                          onClick={() => onFocusSectorOnMap(req.sectorId || req.sectorIds[0])}
                          className="min-h-[40px] lg:min-h-[32px] px-3 py-1 bg-[#161c16] hover:bg-[#eab042] hover:text-[#090b09] border border-[#3a4238] text-[10.5px] font-mono font-black text-[#eab042] cursor-pointer touch-manipulation"
                        >
                          ⌖ MAPA
                        </button>
                      )}
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </div>
  );
}

export default memo(HuntersAppTab, (prev, next) => {
  // Mantém estado interno intacto e evita reconciliação enquanto a aba REDE está oculta
  if (!prev.isActive && !next.isActive) return true;
  return false;
});
