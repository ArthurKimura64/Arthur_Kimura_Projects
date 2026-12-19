/**
 * Contexto compartilhado entre todos os módulos do motor SlidePDF Studio.
 * Mantém também a referência em window.SlidePDF para depuração no DevTools.
 */
export const App =
  typeof window !== 'undefined'
    ? (window.SlidePDF = window.SlidePDF || {})
    : {};

/**
 * Emite atualizações leves de estado visual para os componentes React
 * (ícone de tema claro/escuro e cadeado de bloqueio do inspetor).
 */
export function emitUiState(patch) {
  if (typeof window === 'undefined' || !patch) return;
  window.dispatchEvent(new CustomEvent('slidepdf:ui-state', { detail: patch }));
}
