'use client';

import { useEffect, useRef, useState } from 'react';
import { ACTION_TYPES } from '../engine/core/constants.js';
import { computeSliderPosition, SLIDER_START_POS } from '../engine/core/minigameEngine.js';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import ui from './fieldDeck.module.css';

function buildModalFeedback(prevModal, lastModalResult) {
  const matched = lastModalResult && lastModalResult.modalId === prevModal.id ? lastModalResult : null;
  if (prevModal.kind === 'TERRITORY_ATTACK') {
    if (matched?.outcome === 'SOLVED') {
      return { tone: 'success', code: 'ACESSO CONCEDIDO', detail: 'Setor conquistado.' };
    }
    if (matched?.outcome === 'FAILED') {
      return { tone: 'danger', code: 'ACESSO NEGADO', detail: 'Invasão falhou.' };
    }
  } else if (prevModal.kind === 'HACKER_DEFENSE') {
    if (matched?.outcome === 'PURGED') {
      return { tone: 'success', code: 'PURGE CONCLUÍDO', detail: 'Ameaça neutralizada.' };
    }
    if (matched?.outcome === 'SOLVED') {
      return { tone: 'success', code: 'INTRUSÃO BLOQUEADA', detail: 'Sistema protegido.' };
    }
    if (matched?.outcome === 'FAILED') {
      return { tone: 'danger', code: 'SISTEMA INVADIDO', detail: 'Sabotagem aplicada.' };
    }
  }
  return { tone: 'info', code: 'OPERAÇÃO ENCERRADA', detail: 'Minigame finalizado.' };
}

export default function MinigameModal({ modal, lastModalResult = null, autoPurgeCount, sendAction }) {
  const sliderCursorRef = useRef(null);
  const sliderPosRef = useRef(SLIDER_START_POS);
  const sliderStartPerfRef = useRef(0);
  const dialogRef = useRef(null);
  const prevModalRef = useRef(null);
  const flashTimerRef = useRef(null);
  const [hiddenPatternKey, setHiddenPatternKey] = useState(null);
  const [flashFeedback, setFlashFeedback] = useState(null);
  const patternKey = modal && modal.mode === 'PATTERN_GRID'
    ? `${modal.id}:${modal.peekNonce || 0}`
    : null;
  const patternVisible = Boolean(
    modal && modal.mode === 'PATTERN_GRID' && (!modal.flashMs || hiddenPatternKey !== patternKey)
  );

  useFocusTrap(dialogRef, Boolean(modal), { initialFocus: 'container' });

  const answer = (value) => {
    if (!modal) return;
    if (
      modal.mode === 'PATTERN_GRID' &&
      modal.flashMs > 0 &&
      patternVisible &&
      value !== '__PEEK__'
    ) {
      return;
    }
    sendAction(ACTION_TYPES.MODAL_ANSWER, { modalId: modal.id, value });
  };

  const submitSliderLock = () => {
    if (!modal || modal.mode !== 'SLIDER_SYNC') return;
    const elapsedMs = Math.max(0, Math.round(performance.now() - sliderStartPerfRef.current));
    const pos = Math.round(
      computeSliderPosition({
        elapsedMs,
        speed: modal.speed || 85,
        startPos: modal.sliderStartPos ?? SLIDER_START_POS,
      })
    );
    sliderPosRef.current = pos;
    sendAction(ACTION_TYPES.MODAL_ANSWER, {
      modalId: modal.id,
      value: { pos, elapsedMs },
    });
  };

  useEffect(() => {
    if (modal) {
      prevModalRef.current = { id: modal.id, kind: modal.kind };
      if (flashTimerRef.current) {
        clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
      const clearId = setTimeout(() => setFlashFeedback(null), 0);
      return () => clearTimeout(clearId);
    }

    if (prevModalRef.current) {
      const closed = prevModalRef.current;
      prevModalRef.current = null;
      const showId = setTimeout(() => {
        setFlashFeedback(buildModalFeedback(closed, lastModalResult));
      }, 0);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => {
        setFlashFeedback(null);
        flashTimerRef.current = null;
      }, 680);
      return () => clearTimeout(showId);
    }
    return undefined;
  }, [modal, lastModalResult]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  const modalId = modal?.id;
  const modalMode = modal?.mode;
  const modalSpeed = modal?.speed;
  const modalSliderStartPos = modal?.sliderStartPos;
  const modalFlashMs = modal?.flashMs;

  useEffect(() => {
    if (!modalId || modalMode !== 'SLIDER_SYNC') return undefined;
    let rafId = 0;
    const speed = modalSpeed || 85;
    const startPos = modalSliderStartPos ?? SLIDER_START_POS;
    const startedAtPerf = performance.now();
    sliderStartPerfRef.current = startedAtPerf;
    sliderPosRef.current = startPos;
    if (sliderCursorRef.current) {
      sliderCursorRef.current.style.left = `${startPos}%`;
    }

    // Atualiza o marcador direto no DOM (0 re-renderizações do React durante a animação!)
    const frame = (now) => {
      const elapsedMs = Math.max(0, now - startedAtPerf);
      const pos = computeSliderPosition({ elapsedMs, speed, startPos });
      sliderPosRef.current = pos;
      if (sliderCursorRef.current) {
        sliderCursorRef.current.style.left = `${pos}%`;
      }
      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);

    const onKey = (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        const elapsedMs = Math.max(0, Math.round(performance.now() - startedAtPerf));
        const pos = Math.round(computeSliderPosition({ elapsedMs, speed, startPos }));
        sliderPosRef.current = pos;
        sendAction(ACTION_TYPES.MODAL_ANSWER, {
          modalId,
          value: { pos, elapsedMs },
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKey);
    };
  }, [modalId, modalMode, modalSpeed, modalSliderStartPos, sendAction]);

  useEffect(() => {
    if (!patternKey || !modalFlashMs) return undefined;
    const id = setTimeout(() => setHiddenPatternKey(patternKey), modalFlashMs);
    return () => clearTimeout(id);
  }, [patternKey, modalFlashMs]);

  // Atalhos de teclado dedicados no Desktop (SEQUENCE, CHAIN, BIT_MASK e PATTERN_GRID)
  useEffect(() => {
    if (!modal) return undefined;
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (modal.mode === 'SEQUENCE' && (modal.nodes?.length || 0) <= 9) {
        if (e.key >= '1' && e.key <= '9') {
          const num = Number(e.key);
          if (modal.nodes.includes(num) && num >= modal.nextExpected) {
            e.preventDefault();
            sendAction(ACTION_TYPES.MODAL_ANSWER, { modalId: modal.id, value: num });
          }
        }
      } else if (modal.mode === 'CHAIN') {
        const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
        const idx = keyMap[e.key.toLowerCase()];
        if (idx !== undefined && modal.tokens?.[idx]) {
          e.preventDefault();
          sendAction(ACTION_TYPES.MODAL_ANSWER, { modalId: modal.id, value: modal.tokens[idx] });
        }
      } else if (modal.mode === 'BIT_MASK') {
        if (e.key === 'Enter') {
          e.preventDefault();
          sendAction(ACTION_TYPES.MODAL_ANSWER, { modalId: modal.id, value: '__SUBMIT__' });
        } else if (e.key >= '1' && e.key <= '8') {
          const bitIdx = Number(e.key) - 1;
          if (bitIdx >= 0 && bitIdx < modal.bits) {
            e.preventDefault();
            sendAction(ACTION_TYPES.MODAL_ANSWER, { modalId: modal.id, value: bitIdx });
          }
        }
      } else if (modal.mode === 'PATTERN_GRID') {
        if (e.key.toLowerCase() === 'r' && modal.flashMs > 0 && !patternVisible) {
          e.preventDefault();
          sendAction(ACTION_TYPES.MODAL_ANSWER, { modalId: modal.id, value: '__PEEK__' });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, patternVisible, sendAction]);

  if (!modal) {
    if (!flashFeedback) return null;
    const toneClass =
      flashFeedback.tone === 'success'
        ? 'bg-[#0e1f12]/95 border-[#62c370] text-[#8be097]'
        : flashFeedback.tone === 'danger'
        ? 'bg-[#251010]/95 border-[#de5246] text-[#f2958d]'
        : 'bg-[#171a16]/95 border-[#eab042] text-[#f5c45e]';
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center p-4"
      >
        <div className={`${ui.cutCard} border-2 px-5 py-3 shadow-2xl font-mono text-center space-y-0.5 ${toneClass}`}>
          <strong className="block text-sm sm:text-base font-black tracking-[0.14em]">
            {flashFeedback.code}
          </strong>
          <span className="block text-[11px] text-[#e5e0d4]">{flashFeedback.detail}</span>
        </div>
      </div>
    );
  }

  const pct = Math.max(0, Math.round((modal.remainingSeconds / Math.max(1, modal.totalSeconds)) * 100));
  const lowTime = modal.remainingSeconds <= 3;
  const deltaText = modal.timeDelta >= 0 ? `+${modal.timeDelta}s` : `${modal.timeDelta}s`;

  const isHack = modal.kind === 'HACKER_DEFENSE';
  const isReclash = Boolean(modal.isReclash);
  const forgivenLeft = modal.forgivenMistakesLeft || 0;
  const seqCols = (modal.nodes?.length || 0) > 9 ? 'grid-cols-3 sm:grid-cols-4' : 'grid-cols-3';
  const hexLen = modal.options?.length || 0;
  const hexCols =
    hexLen >= 12
      ? 'grid-cols-3 sm:grid-cols-4'
      : hexLen === 9
      ? 'grid-cols-3'
      : hexLen >= 8
      ? 'grid-cols-2 sm:grid-cols-4'
      : hexLen === 6
      ? 'grid-cols-2 sm:grid-cols-3'
      : 'grid-cols-2';
  const codeLen = modal.grid?.length || 0;
  const codeCols =
    codeLen >= 16
      ? 'grid-cols-4'
      : codeLen >= 12
      ? 'grid-cols-3 sm:grid-cols-4'
      : codeLen === 4
      ? 'grid-cols-2'
      : 'grid-cols-3';
  const cipherLen = modal.chips?.length || 0;
  const cipherCols = cipherLen >= 10 ? 'grid-cols-2 sm:grid-cols-5' : cipherLen >= 5 ? 'grid-cols-3' : 'grid-cols-2';
  const wireDoneCount = modal.mode === 'WIRE_CUT' ? modal.wires.filter((w) => w.shouldCut && w.cut).length : 0;
  const wireTotalCount = modal.mode === 'WIRE_CUT' ? modal.wires.filter((w) => w.shouldCut).length : 0;
  const dosDoneCount = modal.mode === 'DOS_BLOCKER' ? modal.packets.filter((p) => p.isMalicious && p.blocked).length : 0;
  const dosTotalCount = modal.mode === 'DOS_BLOCKER' ? modal.packets.filter((p) => p.isMalicious).length : 0;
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
          isHack ? 'border-[#de5246]' : isReclash ? 'border-[#d97f42]' : 'border-[#eab042]'
        }`}
      >
        <div className={`${ui.crtOverlay} absolute inset-0`} />

        <header className="relative space-y-2 shrink-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2
                id="minigame-title"
                className={`text-sm font-mono font-black tracking-wider ${
                  isHack ? 'text-[#f2958d]' : isReclash ? 'text-[#f0a56b]' : 'text-[#eab042]'
                }`}
              >
                {modal.title}
              </h2>
              <p id="minigame-subtitle" className="sr-only">{modal.subtitle}</p>
              <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-mono">
                <span className="px-1.5 py-0.5 bg-[#231c0b] border border-[#eab042]/60 text-[#eab042] font-bold">
                  TRAVA: {modal.lockLabel?.toUpperCase()} [N{modal.lockLevel || 1}/8]
                  {modal.lockDowngrade > 0 && modal.baseLockLevel && (
                    <span className="text-[#7cd489] ml-1">(↓N{modal.baseLockLevel})</span>
                  )}
                </span>
                <span className="px-1.5 py-0.5 bg-[#121e14] border border-[#62c370]/60 text-[#62c370] font-bold">
                  MARGEM: {modal.marginLabel?.toUpperCase()} ({deltaText})
                </span>
                <span className="px-1.5 py-0.5 bg-[#221211] border border-[#de5246]/50 text-[#f2958d] font-bold">
                  ERRO: -{modal.wrongPenalty}s
                </span>
                {forgivenLeft > 0 && (
                  <span className="px-1.5 py-0.5 bg-[#11261a] border border-[#62c370] text-[#8be097] font-black">
                    🛡 {forgivenLeft === 1 ? '1º ERRO LIVRE' : `${forgivenLeft} ERROS LIVRES`}
                  </span>
                )}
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
            <div className={`h-full transition-all duration-300 ${lowTime ? 'bg-[#de5246]' : isReclash ? 'bg-[#d97f42]' : 'bg-[#eab042]'}`} style={{ width: `${pct}%` }} />
          </div>
        </header>

        {isReclash && (
          <div role="status" className="relative bg-[#2a1a0d] border border-[#d97f42] px-2.5 py-1.5 text-[10.5px] font-mono text-[#f5c095] shrink-0">
            <strong>⚔ CONFRONTO DE DESEMPATE</strong> {'//'} Nova guarnição de{' '}
            <strong className="text-[#f0eadc]">{(modal.liveDefenderCodename || 'Rival').toUpperCase()}</strong>{' '}
            (P{modal.liveDefenderPower || '?'}) assumiu o setor!
          </div>
        )}

        {!isReclash && modal.ownerChangedDuringSiege && (
          <div role="status" className="relative bg-[#261b0b] border border-[#eab042] px-2.5 py-1.5 text-[10.5px] font-mono text-[#f5c45e] shrink-0">
            ⚠ <strong>DONO ALTERADO EM DISPUTA</strong> → {(modal.liveDefenderCodename || 'Rival').toUpperCase()} (P{modal.liveDefenderPower || '?'}) assumiu o setor!
          </div>
        )}

        {modal.lastError && (
          <output
            className={`relative block text-xs font-mono font-black text-center py-1.5 px-2 border shrink-0 ${
              modal.lastError.includes('absorvido')
                ? 'bg-[#102418] border-[#62c370] text-[#8be097]'
                : 'bg-[#2c1211] border-[#de5246] text-[#f2958d]'
            }`}
          >
            {modal.lastError}
          </output>
        )}

        <div className={`${ui.scrollThin} relative flex-1 min-h-0 overflow-y-auto`}>
          {/* 1. SEQUENCE */}
          {modal.mode === 'SEQUENCE' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs font-mono text-[#c5c0b4]">
                <span>
                  BYPASS // PRÓXIMO: <strong className="text-[#eab042]">{modal.nextExpected}</strong>/{modal.nodes.length}
                </span>
                {modal.nodes.length <= 9 && (
                  <span className="hidden sm:inline text-[10px] text-[#8b9687]">[TECLAS 1–{modal.nodes.length}]</span>
                )}
              </div>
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
              <div className="flex items-center justify-between gap-2 text-xs font-mono text-[#c5c0b4]">
                <span>INJEÇÃO // PASSO <strong className="text-[#eab042]">{modal.currentIndex + 1}</strong>/{modal.sequence.length}</span>
                <span className="hidden sm:inline text-[10px] text-[#8b9687]">[TECLAS A/B/C/D ou 1–4]</span>
              </div>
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
                  ref={sliderCursorRef}
                  style={{ left: `${modal.sliderStartPos ?? SLIDER_START_POS}%` }}
                  className="absolute inset-y-0 w-1.5 -ml-[3px] bg-[#f0eadc] shadow-[0_0_10px_#f0eadc] will-change-[left]"
                />
              </div>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  submitSliderLock();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submitSliderLock();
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
              <div className="flex items-center justify-between gap-2 text-xs font-mono font-bold text-[#eab042] bg-[#1e180b] border border-[#5e471a] px-2.5 py-2">
                <span>REGRA // {modal.ruleText}</span>
                <span className="text-[10.5px] text-[#62c370] tabular-nums shrink-0">{wireDoneCount}/{wireTotalCount}</span>
              </div>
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
                    REVER (-1s) <span className="hidden sm:inline">[R]</span>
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

              <div
                className={`grid mx-auto ${
                  modal.gridSize >= 5
                    ? 'grid-cols-5 gap-1.5 max-w-[360px]'
                    : modal.gridSize === 4
                    ? 'grid-cols-4 gap-2 max-w-[320px]'
                    : 'grid-cols-3 gap-2 max-w-[260px]'
                }`}
              >
                {modal.cells.map((cell) => {
                  const used = modal.usedCellIds.includes(cell.id);
                  const active = !used && (modal.axis === 'ROW' ? cell.row === modal.activeLine : cell.col === modal.activeLine);
                  return (
                    <button
                      key={cell.id}
                      type="button"
                      disabled={!active}
                      onClick={() => answer(cell.id)}
                      className={`${modal.gridSize >= 5 ? 'min-h-[44px] py-2 text-xs sm:text-sm' : 'min-h-[52px] py-2.5 text-sm'} border font-mono font-black transition touch-manipulation ${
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
                  <div
                    className={`grid text-center ${modal.bits >= 7 ? 'gap-1 text-[11px]' : 'gap-1.5'}`}
                    style={{ gridTemplateColumns: `${modal.bits >= 7 ? '42px' : '54px'} repeat(${modal.bits}, minmax(0, 1fr))` }}
                  >
                    <span className="text-left text-[9.5px] text-[#959f90] self-center">PKT A</span>
                    {modal.regA.map((b, i) => (
                      <span key={`a_${i}`} className="py-1 bg-[#141914] border border-[#2a3129] font-black text-[#ece6d8]">{b}</span>
                    ))}
                    <span className="text-left text-[9.5px] text-[#53b0be] self-center">KEY B</span>
                    {modal.regB.map((b, i) => (
                      <span key={`b_${i}`} className="py-1 bg-[#101c20] border border-[#29434a] font-black text-[#53b0be]">{b}</span>
                    ))}
                  </div>
                </div>
              )}

              <div className={`grid ${modal.bits >= 7 ? 'gap-1' : 'gap-1.5'}`} style={{ gridTemplateColumns: `repeat(${modal.bits}, minmax(0, 1fr))` }}>
                {modal.userBits.map((bit, i) => (
                  <button
                    key={`bit_${i}`}
                    type="button"
                    aria-pressed={bit === 1}
                    aria-label={modal.op === 'DEC' ? `Bit ${modal.weights[i]}, valor ${bit}` : `Bit posição ${i + 1}, valor ${bit}`}
                    onClick={() => answer(i)}
                    className={`${modal.bits >= 7 ? 'min-h-[52px] py-1.5' : 'min-h-[58px] py-2'} border font-mono flex flex-col items-center justify-center gap-0.5 cursor-pointer touch-manipulation ${
                      bit === 1
                        ? 'bg-[#62c370] border-[#77d484] text-[#090b09]'
                        : 'bg-[#0b0d0b] hover:border-[#eab042] border-[#313830] text-[#c5c0b4]'
                    }`}
                  >
                    <span className={`${modal.bits >= 7 ? 'text-base' : 'text-lg'} font-black leading-none`}>{bit}</span>
                    <span className={`${modal.bits >= 7 ? 'text-[8.5px]' : 'text-[9.5px]'} font-bold ${bit === 1 ? 'text-[#0d2410]' : 'text-[#8b9687]'}`}>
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
                INJETAR REGISTRADOR BINÁRIO <span className="hidden sm:inline">[ENTER]</span> →
              </button>
            </div>
          )}

          {/* 11. DOS_BLOCKER (WTTG DosBlocker: Filtro de Pacotes IP / Porta / Protocolo) */}
          {modal.mode === 'DOS_BLOCKER' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-mono font-bold text-[#eab042] bg-[#1e180b] border border-[#5e471a] px-2.5 py-2">
                <span>DOS_BLOCKER // {modal.ruleText}</span>
                <span className="text-[10.5px] text-[#62c370] tabular-nums shrink-0">{dosDoneCount}/{dosTotalCount}</span>
              </div>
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
