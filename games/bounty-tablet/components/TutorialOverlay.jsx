'use client';

import { useState, useEffect, useRef } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import {
  TUTORIAL_STEPS,
  isTutorialStepComplete,
  getTutorialProgress,
} from '../engine/tutorial/tutorialSteps.js';
import ui from './fieldDeck.module.css';

const TAB_LABELS = {
  map: '[1] MAPA',
  app: '[2] REDE',
  equip: '[3] ARSENAL',
};

export default function TutorialOverlay({
  view,
  activeTab,
  inspectedAnyRival,
  onOpenTab,
  onCloseTutorial,
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [completedIds, setCompletedIds] = useState([]);
  const [collapsed, setCollapsed] = useState(false);

  // Recolhe automaticamente após montar em telas < 1024px (evita hydration mismatch no SSR!)
  useEffect(() => {
    if (window.innerWidth < 1024) {
      setCollapsed(true);
    }
  }, []);
  const [guideOpen, setGuideOpen] = useState(false);
  const guideDialogRef = useRef(null);

  useFocusTrap(guideDialogRef, guideOpen, { onEscape: () => setGuideOpen(false) });

  const step = TUTORIAL_STEPS[stepIndex] || TUTORIAL_STEPS[0];
  const isStepDone = completedIds.includes(step.id);
  const progress = getTutorialProgress({ completedIds });

  // Detecta automaticamente quando o jogador executa a ação real do passo atual!
  useEffect(() => {
    if (!step || step.manualAdvanceOnly || isStepDone) return undefined;
    const ok = isTutorialStepComplete({
      step,
      view,
      uiState: { tab: activeTab, inspectedAnyRival },
    });
    if (!ok) return undefined;

    setCompletedIds((prev) => (prev.includes(step.id) ? prev : [...prev, step.id]));
    return undefined;
  }, [step, isStepDone, view, activeTab, inspectedAnyRival]);

  // Auto-avança suavemente 1.1s após completar um passo interativo
  useEffect(() => {
    if (!isStepDone || step.isFinal || stepIndex >= TUTORIAL_STEPS.length - 1) return undefined;
    const timer = setTimeout(() => {
      setStepIndex((idx) => (idx === stepIndex ? Math.min(TUTORIAL_STEPS.length - 1, idx + 1) : idx));
    }, 1150);
    return () => clearTimeout(timer);
  }, [isStepDone, step.isFinal, stepIndex]);

  // Oculta temporariamente durante minigames para nunca bloquear a tela de jogo
  if (view?.me?.activeModal) return null;

  const markAndAdvance = () => {
    setCompletedIds((prev) => (prev.includes(step.id) ? prev : [...prev, step.id]));
    if (step.isFinal) {
      onCloseTutorial?.();
      return;
    }
    setStepIndex((idx) => Math.min(TUTORIAL_STEPS.length - 1, idx + 1));
  };

  const goPrev = () => setStepIndex((idx) => Math.max(0, idx - 1));

  // Versão compacta (1 faixa fina — padrão em mobile/tablet para deixar o mapa livre!)
  if (collapsed) {
    return (
      <aside
        aria-label="Resumo do treinamento interativo"
        className="bg-[#101a12] border-b border-[#62c370]/80 px-2.5 sm:px-3 py-1.5 flex items-center justify-between gap-2 font-mono text-[11px] shrink-0"
      >
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="flex items-center gap-2 min-w-0 text-left cursor-pointer touch-manipulation flex-1"
        >
          <span className="px-1.5 py-0.5 bg-[#62c370] text-[#090b09] text-[9.5px] font-black shrink-0">
            {step.number}/{TUTORIAL_STEPS.length}
          </span>
          <span className="text-[#f0eadc] font-bold truncate">
            {step.title}
          </span>
          {isStepDone && <span className="text-[#62c370] font-black shrink-0">✓</span>}
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {(step.manualAdvanceOnly || step.allowManualSkip || isStepDone) && (
            <button
              type="button"
              onClick={markAndAdvance}
              className="min-h-[32px] px-2.5 py-0.5 bg-[#62c370] text-[#090b09] text-[10px] font-black cursor-pointer touch-manipulation"
            >
              {step.isFinal ? 'FIM ✓' : 'PRÓX →'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="min-h-[32px] px-2.5 py-0.5 bg-[#1b2b1e] border border-[#62c370] text-[#7cd489] text-[10px] font-black cursor-pointer touch-manipulation"
          >
            VER ▼
          </button>
          <button
            type="button"
            aria-label="Encerrar tutorial"
            onClick={onCloseTutorial}
            className="min-h-[32px] px-2 py-0.5 border border-[#3a4238] text-[#9ca698] hover:text-[#f2958d] text-[10px] font-bold cursor-pointer touch-manipulation"
          >
            ✕
          </button>
        </div>
      </aside>
    );
  }

  return (
    <>
      <aside
        aria-labelledby="tutorial-step-title"
        className="bg-[#0f1711] border-b-2 border-[#62c370] px-2.5 sm:px-3.5 py-2 sm:py-2.5 shrink-0 font-sans"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {/* Coluna Esquerda: Passo Atual + Progresso + Instrução Prática */}
          <div className="space-y-1 min-w-0 flex-1">
            <header className="flex flex-wrap items-center gap-2 font-mono">
              <span className="px-1.5 py-0.5 bg-[#62c370] text-[#090b09] text-[10px] font-black">
                TREINO {step.number}/{TUTORIAL_STEPS.length} • {step.tag}
              </span>
              <h2 id="tutorial-step-title" className="text-xs sm:text-sm font-black text-[#f0eadc]">
                {step.title}
              </h2>
              {isStepDone && (
                <span role="status" className="px-1.5 py-0.5 bg-[#142b19] border border-[#62c370] text-[#7cd489] text-[10px] font-black">
                  ✓ CONCLUÍDO!
                </span>
              )}
            </header>

            <p className="text-xs text-[#c5c0b4] leading-snug">{step.summary}</p>

            <p className="text-[11px] font-mono text-[#f5c45e] font-bold">
              ▸ AÇÃO: {step.actionHint}
            </p>
            <p className="hidden sm:block text-[10.5px] font-mono text-[#959f90]">
              {step.tip}
            </p>
          </div>

          {/* Coluna Direita: Controles de Navegação + Atalho de Aba + Guia */}
          <menu className="flex flex-wrap items-center gap-1.5 p-0 m-0 list-none font-mono shrink-0">
            {step.targetTab && activeTab !== step.targetTab && (
              <li>
                <button
                  type="button"
                  onClick={() => onOpenTab?.(step.targetTab)}
                  className={`${ui.cutBtn} min-h-[38px] px-3 py-1.5 bg-[#eab042] hover:bg-[#f5c45e] text-[#090b09] text-[11px] font-black uppercase cursor-pointer`}
                >
                  IR PARA {TAB_LABELS[step.targetTab]}
                </button>
              </li>
            )}

            {(step.manualAdvanceOnly || step.allowManualSkip || isStepDone) && (
              <li>
                <button
                  type="button"
                  onClick={markAndAdvance}
                  className={`${ui.cutBtn} min-h-[38px] px-3.5 py-1.5 bg-[#62c370] hover:bg-[#77d484] text-[#090b09] text-[11px] font-black uppercase cursor-pointer`}
                >
                  {step.isFinal
                    ? 'CONCLUIR TREINO ✓'
                    : step.number === 1
                    ? 'COMEÇAR MISSÃO →'
                    : isStepDone
                    ? 'PRÓXIMO PASSO →'
                    : 'ENTENDI, AVANÇAR →'}
                </button>
              </li>
            )}

            {stepIndex > 0 && (
              <li>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="Voltar passo anterior"
                  className="min-h-[38px] px-2.5 py-1.5 border border-[#2c332b] bg-[#101410] hover:border-[#eab042] text-[#c5c0b4] text-[11px] font-bold cursor-pointer touch-manipulation"
                >
                  ←
                </button>
              </li>
            )}

            {!step.manualAdvanceOnly && !step.allowManualSkip && !isStepDone && (
              <li>
                <button
                  type="button"
                  onClick={markAndAdvance}
                  className="min-h-[38px] px-2.5 py-1.5 border border-[#2c332b] bg-[#101410] hover:border-[#eab042] text-[#9ca698] text-[10.5px] font-bold cursor-pointer touch-manipulation"
                >
                  PULAR →
                </button>
              </li>
            )}

            <li>
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setGuideOpen(true)}
                className="min-h-[38px] px-2.5 py-1.5 border border-[#3a4238] bg-[#121812] hover:border-[#eab042] text-[#eab042] text-[10.5px] font-bold cursor-pointer touch-manipulation"
              >
                ? GUIA ({progress.completedCount}/{progress.total})
              </button>
            </li>

            <li>
              <button
                type="button"
                aria-label="Recolher barra do tutorial"
                onClick={() => setCollapsed(true)}
                className="min-h-[38px] px-2 py-1.5 border border-[#2c332b] bg-[#101410] text-[#9ca698] hover:text-[#ece6d8] text-[10.5px] font-bold cursor-pointer touch-manipulation"
              >
                ▲
              </button>
            </li>

            <li>
              <button
                type="button"
                aria-label="Encerrar tutorial"
                onClick={onCloseTutorial}
                className="min-h-[38px] px-2 py-1.5 border border-[#5c2824] bg-[#211010] hover:bg-[#de5246] hover:text-[#090b09] text-[#f2958d] text-[10.5px] font-bold cursor-pointer touch-manipulation"
              >
                ✕
              </button>
            </li>
          </menu>
        </div>

        {/* Barra de progresso semântica do treinamento */}
        <div className="mt-2">
          <progress
            value={progress.completedCount}
            max={progress.total}
            aria-label={`Progresso do tutorial: ${progress.completedCount} de ${progress.total} passos`}
            className="sr-only"
          />
          <div aria-hidden="true" className="grid grid-cols-10 gap-1">
            {TUTORIAL_STEPS.map((s, i) => {
              const done = completedIds.includes(s.id);
              const current = i === stepIndex;
              return (
                <button
                  key={s.id}
                  type="button"
                  title={`${s.number}. ${s.title}`}
                  onClick={() => setStepIndex(i)}
                  className={`h-1.5 cursor-pointer ${
                    done ? 'bg-[#62c370]' : current ? 'bg-[#eab042]' : 'bg-[#222922]'
                  }`}
                />
              );
            })}
          </div>
        </div>
      </aside>

      {/* Modal de Índice / Manual Rápido dos 10 Tópicos */}
      {guideOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#050605]/80 backdrop-blur-sm flex items-center justify-center p-3"
          onClick={() => setGuideOpen(false)}
        >
          <dialog
            ref={guideDialogRef}
            open
            aria-modal="true"
            aria-labelledby="tutorial-guide-title"
            onClick={(e) => e.stopPropagation()}
            className={`${ui.bracketBox} relative m-0 w-full max-w-2xl max-h-[85dvh] flex flex-col text-[#ece6d8] overflow-hidden shadow-2xl`}
          >
            <header className="px-4 py-3 bg-[#0c0e0c] border-b border-[#272d26] flex items-center justify-between gap-2 font-mono shrink-0">
              <div>
                <h2 id="tutorial-guide-title" className="text-sm font-black text-[#eab042] tracking-wider">
                  MANUAL DE CAMPO // MERC-OS (10 LIÇÕES)
                </h2>
                <p className="text-[10.5px] text-[#9ca698] mt-0.5">
                  Toque em qualquer lição para pular direto para ela.
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar manual de campo"
                onClick={() => setGuideOpen(false)}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center border border-[#2c332b] text-[#eab042] font-black cursor-pointer"
              >
                ✕
              </button>
            </header>

            <ol className={`${ui.scrollThin} flex-1 overflow-y-auto p-3.5 space-y-2`}>
              {TUTORIAL_STEPS.map((s, idx) => {
                const done = completedIds.includes(s.id);
                const current = idx === stepIndex;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setStepIndex(idx);
                        setGuideOpen(false);
                      }}
                      className={`w-full text-left p-3 border space-y-1 cursor-pointer touch-manipulation ${
                        current
                          ? 'bg-[#1f1c11] border-[#eab042]'
                          : done
                          ? 'bg-[#111e14] border-[#43824d]'
                          : 'bg-[#0c0f0c] border-[#252b24] hover:border-[#495247]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                        <span className="font-black text-[#eab042]">
                          {String(s.number).padStart(2, '0')} // {s.tag} — <strong className="text-[#f0eadc]">{s.title}</strong>
                        </span>
                        <span className={done ? 'text-[#62c370] font-black' : current ? 'text-[#eab042] font-bold' : 'text-[#8b9687]'}>
                          {done ? '✓ FEITO' : current ? 'ATUAL' : 'IR →'}
                        </span>
                      </div>
                      <p className="text-xs text-[#aeb6aa] leading-relaxed">{s.summary}</p>
                    </button>
                  </li>
                );
              })}
            </ol>
          </dialog>
        </div>
      )}
    </>
  );
}
