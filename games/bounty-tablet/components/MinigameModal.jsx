'use client';

import { useEffect, useRef, useState } from 'react';
import { ACTION_TYPES } from '../engine/core/constants.js';
import ui from './fieldDeck.module.css';

export default function MinigameModal({ modal, autoPurgeCount, sendAction }) {
  const [sliderPos, setSliderPos] = useState(10);
  const sliderPosRef = useRef(10);
  const dialogRef = useRef(null);
  const [patternVisible, setPatternVisible] = useState(false);

  const answer = (value) => {
    if (!modal) return;
    sendAction(ACTION_TYPES.MODAL_ANSWER, { modalId: modal.id, value });
  };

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

  const isHack = modal.kind === 'HACKER_DEFENSE';
  const seqCols = modal.nodes?.length > 6 ? 'grid-cols-3 sm:grid-cols-3' : 'grid-cols-3';
  const hexCols = modal.options?.length >= 8 ? 'grid-cols-2 sm:grid-cols-4' : modal.options?.length === 6 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2';
  const codeCols = modal.grid?.length >= 12 ? 'grid-cols-3 sm:grid-cols-4' : modal.grid?.length === 4 ? 'grid-cols-2' : 'grid-cols-3';
  const cipherCols = modal.chips?.length >= 5 ? 'grid-cols-3' : 'grid-cols-2';
  const currentSum =
    modal.mode === 'CIPHER_MATH'
      ? modal.chips.filter((c) => modal.selectedIds.includes(c.id)).reduce((a, b) => a + b.value, 0)
      : 0;
  const currentBitDecimal =
    modal.mode === 'BIT_MASK' && modal.op === 'DEC'
      ? modal.userBits.reduce((sum, bit, i) => sum + (bit ? modal.weights[i] : 0), 0)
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
          {/* 1. SEQUENCE */}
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

          {/* 2. CHAIN */}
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

          {/* 3. HEX */}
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

          {/* 4. CODEMATCH */}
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

          {/* 5. SLIDER_SYNC */}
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

          {/* 6. WIRE_CUT */}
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

          {/* 7. CIPHER_MATH */}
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

          {/* 8. PATTERN_GRID */}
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

          {/* 9. HEX_BREACH (WTTG2 NodeHexer: Matriz Hex Linha <-> Coluna) */}
          {modal.mode === 'HEX_BREACH' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono bg-[#0b0d0b] border border-[#2a3129] px-3 py-2">
                <span className="text-[#c5c0b4]">
                  NODE_HEXER // <strong className="text-[#53b0be]">{modal.axis === 'ROW' ? `LINHA ${modal.activeLine + 1}` : `COLUNA ${modal.activeLine + 1}`}</strong>
                </span>
                <ol aria-label="Sequência alvo de bytes" className="flex items-center gap-1.5">
                  {modal.targetSequence.map((code, i) => (
                    <li
                      key={`${code}_${i}`}
                      aria-current={i === modal.stepIndex ? 'step' : undefined}
                      className={`px-2 py-0.5 text-xs font-black border ${
                        i < modal.stepIndex
                          ? 'bg-[#122215] border-[#62c370] text-[#62c370]'
                          : i === modal.stepIndex
                          ? 'bg-[#2e230b] border-[#eab042] text-[#f5c45e]'
                          : 'bg-[#101310] border-[#252b24] text-[#788274]'
                      }`}
                    >
                      {code}
                    </li>
                  ))}
                </ol>
              </div>

              <div className={`grid gap-2 mx-auto ${modal.gridSize === 4 ? 'grid-cols-4 max-w-[320px]' : 'grid-cols-3 max-w-[260px]'}`}>
                {modal.cells.map((cell) => {
                  const used = modal.usedCellIds.includes(cell.id);
                  const active = !used && (modal.axis === 'ROW' ? cell.row === modal.activeLine : cell.col === modal.activeLine);
                  return (
                    <button
                      key={cell.id}
                      type="button"
                      disabled={!active}
                      onClick={() => answer(cell.id)}
                      className={`min-h-[52px] py-2.5 border font-mono text-sm font-black transition touch-manipulation ${
                        used
                          ? 'bg-[#122215] border-[#62c370] text-[#62c370] cursor-default'
                          : active
                          ? 'bg-[#162226] hover:bg-[#eab042] hover:text-[#090b09] active:bg-[#eab042] active:text-[#090b09] border-[#53b0be] text-[#f0eadc] cursor-pointer'
                          : 'bg-[#090b09] border-[#1c211c] text-[#535c50] opacity-55 cursor-not-allowed'
                      }`}
                    >
                      {used ? '✓' : cell.code}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 10. BIT_MASK (WTTG Kernel: Registrador Binário DEC->BIN ou XOR bit-a-bit) */}
          {modal.mode === 'BIT_MASK' && (
            <div className="space-y-3">
              {modal.op === 'DEC' ? (
                <div className="flex items-center justify-between text-xs font-mono bg-[#0b0d0b] border border-[#2a3129] px-3 py-2">
                  <span>KERNEL_BIN // ALVO: <strong className="text-lg text-[#eab042] tabular-nums">{modal.targetDecimal}</strong></span>
                  <span>ATUAL: <strong className={`text-lg tabular-nums ${currentBitDecimal === modal.targetDecimal ? 'text-[#62c370]' : 'text-[#53b0be]'}`}>{currentBitDecimal}</strong></span>
                </div>
              ) : (
                <div className="space-y-1.5 bg-[#0b0d0b] border border-[#2a3129] p-2.5 font-mono text-xs">
                  <p className="text-[10.5px] text-[#eab042] font-bold">
                    KERNEL_XOR (⊕) // MARQUE 1 ONDE OS BITS SÃO DIFERENTES, 0 SE IGUAIS:
                  </p>
                  <div className="grid gap-1.5 text-center" style={{ gridTemplateColumns: `54px repeat(${modal.bits}, minmax(0, 1fr))` }}>
                    <span className="text-left text-[10px] text-[#959f90] self-center">PKT A</span>
                    {modal.regA.map((b, i) => (
                      <span key={`a_${i}`} className="py-1 bg-[#141914] border border-[#2a3129] font-black text-[#ece6d8]">{b}</span>
                    ))}
                    <span className="text-left text-[10px] text-[#53b0be] self-center">KEY B</span>
                    {modal.regB.map((b, i) => (
                      <span key={`b_${i}`} className="py-1 bg-[#101c20] border border-[#29434a] font-black text-[#53b0be]">{b}</span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${modal.bits}, minmax(0, 1fr))` }}>
                {modal.userBits.map((bit, i) => (
                  <button
                    key={`bit_${i}`}
                    type="button"
                    aria-pressed={bit === 1}
                    aria-label={modal.op === 'DEC' ? `Bit ${modal.weights[i]}, valor ${bit}` : `Bit posição ${i + 1}, valor ${bit}`}
                    onClick={() => answer(i)}
                    className={`min-h-[58px] py-2 border font-mono flex flex-col items-center justify-center gap-0.5 cursor-pointer touch-manipulation ${
                      bit === 1
                        ? 'bg-[#62c370] border-[#77d484] text-[#090b09]'
                        : 'bg-[#0b0d0b] hover:border-[#eab042] border-[#313830] text-[#c5c0b4]'
                    }`}
                  >
                    <span className="text-lg font-black leading-none">{bit}</span>
                    <span className={`text-[9.5px] font-bold ${bit === 1 ? 'text-[#0d2410]' : 'text-[#8b9687]'}`}>
                      {modal.op === 'DEC' ? modal.weights[i] : `B${i + 1}`}
                    </span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => answer('__SUBMIT__')}
                className={`${ui.cutBtn} w-full min-h-[48px] py-2.5 bg-[#eab042] hover:bg-[#f5c45e] text-[#090b09] font-mono text-xs font-black uppercase tracking-wider cursor-pointer`}
              >
                INJETAR REGISTRADOR BINÁRIO →
              </button>
            </div>
          )}

          {/* 11. DOS_BLOCKER (WTTG DosBlocker: Filtro de Pacotes IP / Porta / Protocolo) */}
          {modal.mode === 'DOS_BLOCKER' && (
            <div className="space-y-2">
              <p className="text-xs font-mono font-bold text-[#eab042] bg-[#1e180b] border border-[#5e471a] px-2.5 py-2">
                DOS_BLOCKER // {modal.ruleText}
              </p>
              <ul className="space-y-1.5">
                {modal.packets.map((pkt) => (
                  <li key={pkt.id}>
                    <button
                      type="button"
                      disabled={pkt.blocked}
                      onClick={() => answer(pkt.id)}
                      className={`w-full min-h-[44px] px-2.5 sm:px-3 py-2 border font-mono text-xs flex items-center justify-between gap-2 cursor-pointer touch-manipulation ${
                        pkt.blocked
                          ? 'bg-[#111e14] border-[#43824d] text-[#7cd489] cursor-default'
                          : 'bg-[#0c0f0c] hover:bg-[#191e19] active:bg-[#191e19] border-[#313830] text-[#ece6d8]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-black shrink-0 ${
                            pkt.proto === 'UDP'
                              ? 'bg-[#2a1a0d] text-[#f0a56b]'
                              : pkt.proto === 'TCP'
                              ? 'bg-[#102226] text-[#53b0be]'
                              : 'bg-[#192019] text-[#8be097]'
                          }`}
                        >
                          {pkt.proto}
                        </span>
                        <span className="font-bold truncate tabular-nums">
                          {pkt.ip}<strong className="text-[#eab042]">:{pkt.port}</strong>
                        </span>
                      </span>
                      <span className={`text-[10px] font-black shrink-0 ${pkt.blocked ? 'text-[#62c370]' : 'text-[#f2958d]'}`}>
                        {pkt.blocked ? 'BLOQUEADO ✓' : 'BLOQUEAR'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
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
