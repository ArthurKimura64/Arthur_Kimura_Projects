(() => {
  'use strict';

  /**
   * Contexto compartilhado entre todos os módulos do motor SlidePDF Studio.
   * Mantém também a referência em window.SlidePDF para depuração no DevTools.
   */
  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  /**
   * Emite atualizações leves de estado visual para os componentes React
   * (ícone de tema claro/escuro e cadeado de bloqueio do inspetor).
   */
  function emitUiState(patch) {
    if (typeof window === 'undefined' || !patch) return;
    window.dispatchEvent(new CustomEvent('slidepdf:ui-state', { detail: patch }));
  }

  App.emitUiState = emitUiState;
  App._mod['core/context'] = { App, emitUiState };
})();
