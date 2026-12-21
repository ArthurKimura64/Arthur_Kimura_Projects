'use client';

import { useEffect, useRef, useState } from 'react';
import { ACTION_TYPES } from '../engine/core/constants.js';
import ui from './fieldDeck.module.css';

// Normaliza posição de popups (left 4..72, top 22..64) para caber 100% dentro de qualquer viewport (320px a 4K)
function getSafePopupStyle(popup) {
  const normX = Math.max(0, Math.min(1, ((popup.left ?? 20) - 4) / 68));
  const normY = Math.max(0, Math.min(1, ((popup.top ?? 30) - 22) / 42));
  return {
    left: `calc(8px + ${normX.toFixed(4)} * max(0px, 100vw - 236px))`,
    top: `calc(152px + ${normY.toFixed(4)} * max(0px, 100dvh - 280px))`,
  };
}

export default function MinigameModal({ modal, autoPurgeCount, sendAction }) {
  const [sliderPos, setSliderPos] = useState(10);
  const sliderPosRef = useRef(10);
  const dialogRef = useRef(null);
  const [patternVisible, setPatternVisible] = useState(false);

  const answer = (value) => {
    if (!modal) return;
    sendAction(ACTION_TYPES.MODAL_ANSWER, { modalId: modal.id, value });
  };

  // Foco automático no diálogo ao abrir para acessibilidade e teclado
  useEffect(() => {
    if (modal?.id) {
      dialogRef.current?.focus();
    }
  }, [modal?.id]);

  useEffect(() => {
    if (!modal || modal.mode !== 'SLIDER_SYNC') return undefined;
    let rafId = 0;
    let last = performance.now();
    let pos = 8;
    let dir = 1;
    const speed = modal.speed || 85;

    const frame = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      pos += dir * speed * dt;
      if (pos >= 98) { pos = 98; dir = -1; }
      else if (pos <= 2) { pos = 2; dir = 1; }
      sliderPosRef.current = pos;
      setSliderPos(pos);
      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);

    const onKey = (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        sendAction(ACTION_TYPES.MODAL_ANSWER, { modalId: modal.id, value: Math.round(sliderPosRef.current) });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKey);
    };
  }, [modal?.id, modal?.mode, modal?.speed, sendAction]);

  useEffect(() => {
    if (!modal || modal.mode !== 'PATTERN_GRID') return undefined;
    if (!modal.flashMs) {
      setPatternVisible(true);
      return undefined;
    }
    setPatternVisible(true);
    const id = setTimeout(() => setPatternVisible(false), modal.flashMs);
    return () => clearTimeout(id);
  }, [modal?.id, modal?.mode, modal?.flashMs, modal?.peekNonce]);

  if (!modal) return null;

  const pct = Math.max(0, Math.round((modal.remainingSeconds / Math.max(1, modal.totalSeconds)) * 100));
  const lowTime = modal.remainingSeconds <= 3;
  const deltaText = modal.timeDelta >= 0 ? `+${modal.timeDelta}s` : `${modal.timeDelta}s`;

  // MODO ESPECIAL: POPUPS (janelas flutuantes com posicionamento 100% seguro no mobile e desktop!)
  if (modal.mode === 'POPUPS') {
    return (
      <div className="fixed inset-0 z-50 bg-[#050605]/55 overflow-hidden select-none">
        <dialog
          ref={dialogRef}
          open
          tabIndex={-1}
          aria-modal="true"
          aria-labelledby="minigame-popups-title"
          aria-describedby="minigame-popups-subtitle"
          className="m-0 p-0 bg-transparent border-0 w-full h-full max-w-none max-h-none relative focus:outline-none"
        >
          <header
            className={`${ui.bracketBox} absolute z-20 top-2 sm:top-3 left-1/2 -translate-x-1/2 w-[min(95vw,680px)] px-3 sm:px-4 py-2 sm:py-2.5 border-[#de5246] bg-[#170c0c]/95 shadow-2xl space-y-1.5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
              <h2 id="minigame-popups-title" className="text-[11px] sm:text-xs font-black text-[#f0eadc]">
                {modal.title} // <span className="text-[#eab042]">RESTAM {modal.popups.length}</span> //{' '}
                <time className={`tabular-nums ${lowTime ? 'text-[#de5246] animate-pulse' : 'text-[#eab042]'}`}>
                  {modal.remainingSeconds}s
                </time>
              </h2>
              {modal.kind === 'HACKER_DEFENSE' && autoPurgeCount > 0 && (
                <button
                  type="button"
                  disabled={modal.canAutoPurge === false}
                  onClick={() => sendAction(ACTION_TYPES.USE_AUTO_PURGE)}
                  className="min-h-[34px] px-2.5 py-1 bg-[#62c370] hover:bg-[#77d484] disabled:bg-[#2a1919] disabled:text-[#b88682] text-[#090b09] text-[10.5px] font-black cursor-pointer disabled:cursor-not-allowed touch-manipulation"
                >
                  {modal.canAutoPurge === false
                    ? 'PURGE BLOQUEADO (S / EMP)'
                    : `PURGE SELETIVO (${autoPurgeCount})`}
                </button>
              )}
            </div>

            <progress
              value={modal.remainingSeconds}
              max={Math.max(1, modal.totalSeconds)}
              aria-label={`Tempo restante: ${modal.remainingSeconds} segundos`}
              className="sr-only"
            />
            <div aria-hidden="true" className="w-full h-1.5 bg-[#291514]">
              <div className={`h-full transition-all duration-300 ${lowTime ? 'bg-[#de5246]' : 'bg-[#eab042]'}`} style={{ width: `${pct}%` }} />
            </div>

            <p id="minigame-popups-subtitle" className="text-[10.5px] sm:text-[11px] font-mono text-[#e0bfbc] truncate">
              {modal.subtitle}
            </p>

            {modal.lastError && (
              <output className="block text-[11px] font-mono font-black text-center py-1 px-2 bg-[#de5246] text-[#090b09]">
                {modal.lastError}
              </output>
            )}
          </header>

          {modal.popups.map((p) => (
            <article
              key={p.id}
              style={getSafePopupStyle(p)}
              className="absolute z-10 w-[min(220px,82vw)] sm:w-56 bg-[#0d0f0d] border-2 border-[#de5246] shadow-2xl"
            >
              <header className="bg-[#291110] px-2.5 py-1.5 flex items-center justify-between gap-2 border-b border-[#de5246]">
                <h3 className="text-[11px] font-mono font-bold text-[#f0eadc] truncate">{p.title}</h3>
                <button
                  type="button"
                  aria-label={`Fechar janela ${p.title}`}
                  onClick={() => answer(p.id)}
                  className="min-w-[38px] min-h-[38px] shrink-0 bg-[#101610] border border-[#62c370] hover:bg-[#62c370] text-[#62c370] hover:text-[#090b09] font-mono text-sm font-black cursor-pointer touch-manipulation"
                >
                  X
                </button>
              </header>
              <div className="p-2.5 text-center">
                <button
                  type="button"
                  onClick={() => answer('__FAKE__')}
                  className="w-full min-h-[40px] py-1.5 bg-[#de5246] hover:bg-[#eb6357] text-[#090b09] font-mono text-xs font-black cursor-pointer touch-manipulation"
                >
                  FECHAR AGORA!
                </button>
              </div>
            </article>
          ))}
        </dialog>
      </div>
    );
  }

  const isHack = modal.kind === 'HACKER_DEFENSE';
  const seqCols = modal.nodes?.length > 6 ? 'grid-cols-4' : 'grid-cols-3';
  const hexCols = modal.options?.length >= 8 ? 'grid-cols-2 sm:grid-cols-4' : modal.options?.length === 6 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2';
  const codeCols = modal.grid?.length >= 12 ? 'grid-cols-3 sm:grid-cols-4' : modal.grid?.length === 4 ? 'grid-cols-2' : 'grid-cols-3';
  const cipherCols = modal.chips?.length >= 5 ? 'grid-cols-3' : 'grid-cols-2';
  const currentSum =
    modal.mode === 'CIPHER_MATH'
      ? modal.chips.filter((c) => modal.selectedIds.includes(c.id)).reduce((a, b) => a + b.value, 0)
      : 0;

  return (
    <div className="fixed inset-0 z-50 bg-[#050605]/85 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 select-none">
      <dialog
        ref={dialogRef}
        open
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="minigame-title"
        aria-describedby="minigame-subtitle"
        className={`${ui.bracketBox} relative m-0 w-full max-w-lg max-h-[92dvh] flex flex-col text-[#ece6d8] p-4 sm:p-5 shadow-2xl space-y-3 focus:outline-none ${
          isHack ? 'border-[#de5246]' : 'border-[#eab042]'
        }`}
      >
        <div className={`${ui.crtOverlay} absolute inset-0`} />

        <header className="relative space-y-2 shrink-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 id="minigame-title" className={`text-sm font-mono font-black tracking-wider ${isHack ? 'text-[#f2958d]' : 'text-[#eab042]'}`}>
                {modal.title}
              </h2>
              <p id="minigame-subtitle" className="sr-only">{modal.subtitle}</p>
              <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-mono">
                <span className="px-1.5 py-0.5 bg-[#231c0b] border border-[#eab042]/60 text-[#eab042] font-bold">
                  TRAVA: {modal.lockLabel?.toUpperCase()}
                </span>
                <span className="px-1.5 py-0.5 bg-[#121e14] border border-[#62c370]/60 text-[#62c370] font-bold">
                  MARGEM: {modal.marginLabel?.toUpperCase()} ({deltaText})
                </span>
                <span className="px-1.5 py-0.5 bg-[#221211] border border-[#de5246]/50 text-[#f2958d] font-bold">
                  ERRO: -{modal.wrongPenalty}s
                </span>
              </div>
            </div>
            <time className={`text-2xl font-mono font-black tabular-nums shrink-0 ${lowTime ? 'text-[#de5246] animate-pulse' : 'text-[#eab042]'}`}>
              {modal.remainingSeconds}s
            </time>
          </div>

          <progress
            value={modal.remainingSeconds}
            max={Math.max(1, modal.totalSeconds)}
            aria-label={`Tempo restante: ${modal.remainingSeconds} segundos`}
            className="sr-only"
          />
          <div aria-hidden="true" className="w-full h-1.5 bg-[#1d221d]">
            <div className={`h-full transition-all duration-300 ${lowTime ? 'bg-[#de5246]' : 'bg-[#eab042]'}`} style={{ width: `${pct}%` }} />
          </div>
        </header>

        {modal.lastError && (
          <output className="relative block text-xs font-mono font-black text-center py-1.5 px-2 bg-[#2c1211] border border-[#de5246] text-[#f2958d] shrink-0">
            {modal.lastError}
          </output>
        )}

        <div className={`${ui.scrollThin} relative flex-1 min-h-0 overflow-y-auto`}>
          {modal.mode === 'SEQUENCE' && (
            <div className="space-y-2.5">
              <p className="text-xs font-mono text-[#c5c0b4]">
                BYPASS DE PORTAS // ORDEM CRESCENTE (PRÓXIMO: <strong className="text-[#eab042]">{modal.nextExpected}</strong>)
              </p>
              <div className={`grid ${seqCols} gap-2`}>
                {modal.nodes.map((n) => {
                  const done = n < modal.nextExpected;
                  return (
                    <button
                      key={n}
                      type="button"
                      disabled={done}
                      onClick={() => answer(n)}
                      className={`min-h-[52px] py-3 font-mono text-lg font-black border cursor-pointer touch-manipulation ${
                        done
                          ? 'bg-[#122215] border-[#62c370] text-[#62c370] cursor-default'
                          : 'bg-[#0b0d0b] hover:bg-[#eab042] hover:text-[#090b09] active:bg-[#eab042] active:text-[#090b09] border-[#313830]'
                      }`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {modal.mode === 'CHAIN' && (
            <div className="space-y-3">
              <p className="text-xs font-mono text-[#c5c0b4]">INJEÇÃO DE COMANDOS // TOQUE NA ORDEM EXATA:</p>
              <ol className="flex flex-wrap justify-center gap-1.5">
                {modal.sequence.map((tok, i) => (
                  <li
                    key={i}
                    aria-current={i === modal.currentIndex ? 'step' : undefined}
                    className={`px-2.5 py-1 font-mono text-xs font-black border ${
                      i < modal.currentIndex
                        ? 'bg-[#122215] border-[#62c370] text-[#62c370]'
                        : i === modal.currentIndex
                        ? 'bg-[#2e230b] border-[#eab042] text-[#f5c45e]'
                        : 'bg-[#0b0d0b] border-[#252b24] text-[#788274]'
                    }`}
                  >
                    {tok}
                  </li>
                ))}
              </ol>
              <div className="grid grid-cols-4 gap-2">
                {modal.tokens.map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => answer(tok)}
                    className="min-h-[52px] py-3 bg-[#0b0d0b] hover:bg-[#eab042] hover:text-[#090b09] active:bg-[#eab042] active:text-[#090b09] border border-[#313830] font-mono text-sm font-black cursor-pointer touch-manipulation"
                  >
                    {tok}
                  </button>
                ))}
              </div>
            </div>
          )}

          {modal.mode === 'HEX' && (
            <div className="space-y-2.5">
              <div className="flex justify-between text-xs font-mono text-[#c5c0b4]">
                <span>INTRUSO HEX // TOQUE NO CÓDIGO DIFERENTE</span>
                {(modal.totalRounds || 1) > 1 && <span className="tabular-nums">[{modal.round}/{modal.totalRounds}]</span>}
              </div>
              <div className={`grid ${hexCols} gap-2`}>
                {modal.options.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => answer(o.id)}
                    className="min-h-[48px] py-3 bg-[#0b0d0b] hover:bg-[#eab042] hover:text-[#090b09] active:bg-[#eab042] active:text-[#090b09] border border-[#313830] font-mono text-xs sm:text-sm font-bold cursor-pointer touch-manipulation"
                  >
                    {o.code}
                  </button>
                ))}
              </div>
            </div>
          )}

          {modal.mode === 'CODEMATCH' && (
            <div className="space-y-2.5">
              <div className="flex justify-between items-center text-xs font-mono text-[#c5c0b4]">
                <span>ALVO: <strong className="text-[#eab042] text-sm">{modal.targetCode}</strong></span>
                {(modal.totalRounds || 1) > 1 && <span className="tabular-nums">[{modal.round}/{modal.totalRounds}]</span>}
              </div>
              <div className={`grid ${codeCols} gap-2`}>
                {modal.grid.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => answer(code)}
                    className="min-h-[46px] py-2.5 bg-[#0b0d0b] hover:bg-[#eab042] hover:text-[#090b09] active:bg-[#eab042] active:text-[#090b09] border border-[#313830] font-mono text-xs font-bold cursor-pointer touch-manipulation"
                  >
                    {code}
                  </button>
                ))}
              </div>
            </div>
          )}

          {modal.mode === 'SLIDER_SYNC' && (
            <div className="space-y-3">
              <div className="flex justify-between text-xs font-mono text-[#c5c0b4]">
                <span>SINTONIA // TRAVE NA FAIXA ÂMBAR</span>
                <strong className="text-[#62c370] tabular-nums">TRAVAS: {modal.locksDone}/{modal.locksTarget}</strong>
              </div>
              <div aria-hidden="true" className="relative h-14 bg-[#090b09] border border-[#313830] overflow-hidden">
                <div
                  style={{ left: `${modal.zoneStart}%`, width: `${modal.zoneWidth}%` }}
                  className="absolute inset-y-0 bg-[#eab042]/30 border-x-2 border-[#eab042]"
                />
                <div
                  style={{ left: `${sliderPos}%` }}
                  className="absolute inset-y-0 w-1.5 -ml-[3px] bg-[#f0eadc] shadow-[0_0_10px_#f0eadc]"
                />
              </div>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  answer(Math.round(sliderPosRef.current));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    answer(Math.round(sliderPosRef.current));
                  }
                }}
                className={`${ui.cutBtn} w-full min-h-[52px] py-3 bg-[#eab042] hover:bg-[#f5c45e] active:bg-[#f5c45e] text-[#090b09] font-mono text-sm font-black uppercase tracking-wider cursor-pointer touch-manipulation`}
              >
                <span className="sm:hidden">TOQUE PARA TRAVAR</span>
                <span className="hidden sm:inline">TRAVAR SINAL [ESPAÇO]</span>
              </button>
            </div>
          )}

          {modal.mode === 'WIRE_CUT' && (
            <div className="space-y-2">
              <p className="text-xs font-mono font-bold text-[#eab042] bg-[#1e180b] border border-[#5e471a] px-2.5 py-2">
                REGRA // {modal.ruleText}
              </p>
              <ul className="space-y-1.5">
                {modal.wires.map((w) => (
                  <li key={w.id}>
                    <button
                      type="button"
                      disabled={w.cut}
                      onClick={() => answer(w.id)}
                      className={`w-full min-h-[44px] px-3 py-2 border font-mono text-xs flex items-center justify-between gap-2 cursor-pointer touch-manipulation ${
                        w.cut
                          ? 'bg-[#0b0d0b] border-[#222821] text-[#6d7669] line-through cursor-default'
                          : 'bg-[#0c0f0c] hover:bg-[#191e19] active:bg-[#191e19] border-[#313830]'
                      }`}
                    >
                      <span className="flex items-center gap-2 font-bold min-w-0">
                        <span className="text-[#959f90]">{w.slot}</span>
                        <span aria-hidden="true" className="w-8 sm:w-12 h-2 inline-block shrink-0" style={{ backgroundColor: w.cut ? '#333' : w.hex }} />
                        <span className="truncate" style={{ color: w.cut ? '#6d7669' : w.hex }}>{w.colorLabel}</span>
                      </span>
                      <span className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <span className="text-[#d5d0c3] tabular-nums">{w.volt}V</span>
                        {w.marked && (
                          <span className="px-1.5 py-0.5 bg-[#de5246] text-[#090b09] text-[10px] font-black">[X]</span>
                        )}
                        <span className="text-[10px] text-[#eab042] font-bold">{w.cut ? 'OK' : 'CORTAR'}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {modal.mode === 'CIPHER_MATH' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-mono bg-[#0b0d0b] border border-[#2a3129] px-3 py-2">
                <span>ALVO: <strong className="text-lg text-[#eab042] tabular-nums">{modal.targetSum}</strong></span>
                <span>ATUAL: <strong className="text-lg text-[#62c370] tabular-nums">{currentSum}</strong></span>
                {(modal.totalRounds || 1) > 1 && <span className="text-[#9ca698] tabular-nums">[{modal.round}/{modal.totalRounds}]</span>}
              </div>
              <div className={`grid ${cipherCols} gap-2`}>
                {modal.chips.map((c) => {
                  const selected = modal.selectedIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => answer(c.id)}
                      className={`min-h-[50px] py-3 font-mono text-base font-black border cursor-pointer touch-manipulation ${
                        selected
                          ? 'bg-[#eab042] border-[#f5c45e] text-[#090b09]'
                          : 'bg-[#0b0d0b] hover:border-[#eab042] border-[#313830] text-[#ece6d8]'
                      }`}
                    >
                      +{c.value}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {modal.mode === 'PATTERN_GRID' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs font-mono text-[#c5c0b4]">
                <span>
                  {patternVisible && modal.flashMs > 0
                    ? 'MEMORIZE AS CÉLULAS ACESAS!'
                    : `MATRIZ // MARQUE (${modal.matchedCells.length}/${modal.pattern.length})`}
                </span>
                {modal.flashMs > 0 && !patternVisible && (
                  <button
                    type="button"
                    onClick={() => answer('__PEEK__')}
                    className="min-h-[34px] px-2.5 py-0.5 border border-[#eab042] text-[#eab042] hover:bg-[#eab042] hover:text-[#090b09] text-[10px] font-bold cursor-pointer touch-manipulation shrink-0"
                  >
                    REVER (-1s)
                  </button>
                )}
              </div>
              <div className={`grid gap-2 mx-auto ${modal.gridSize === 4 ? 'grid-cols-4 max-w-[280px]' : 'grid-cols-3 max-w-[240px]'}`}>
                {Array.from({ length: modal.gridSize * modal.gridSize }, (_, idx) => {
                  const isTarget = modal.pattern.includes(idx);
                  const isMatched = modal.matchedCells.includes(idx);
                  const litGuide = patternVisible && isTarget;

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={isMatched || (patternVisible && modal.flashMs > 0)}
                      aria-label={`Célula ${idx + 1}${isMatched ? ', marcada' : ''}`}
                      onClick={() => answer(idx)}
                      className={`aspect-square min-h-[54px] border font-mono text-sm font-black cursor-pointer transition touch-manipulation ${
                        isMatched
                          ? 'bg-[#62c370] border-[#62c370] text-[#090b09]'
                          : litGuide
                          ? 'bg-[#eab042] border-[#f5c45e] text-[#090b09]'
                          : 'bg-[#0b0d0b] hover:border-[#eab042] border-[#313830] text-[#788274]'
                      }`}
                    >
                      {isMatched ? '✓' : litGuide ? '●' : idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {isHack && autoPurgeCount > 0 && (
          <footer className="relative pt-1 shrink-0">
            <button
              type="button"
              disabled={modal.canAutoPurge === false}
              onClick={() => sendAction(ACTION_TYPES.USE_AUTO_PURGE)}
              className={`${ui.cutBtn} w-full min-h-[44px] py-2 bg-[#62c370] hover:bg-[#77d484] disabled:bg-[#231515] disabled:text-[#b88682] text-[#090b09] font-mono text-xs font-black uppercase cursor-pointer disabled:cursor-not-allowed`}
            >
              {modal.canAutoPurge === false
                ? 'PURGE SELETIVO NÃO BLOQUEIA RANK S / EMP'
                : `ATIVAR PURGE SELETIVO (${autoPurgeCount})`}
            </button>
          </footer>
        )}
      </dialog>
    </div>
  );
}
