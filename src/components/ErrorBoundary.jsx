import { Component } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error('[Site Error]', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-surface px-5 text-center text-ink">
        <div className="w-full max-w-md rounded-3xl border border-outline bg-panel p-8 shadow-sm">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-ink">
            Algo deu errado por aqui
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            Ocorreu um erro inesperado ao renderizar esta página. Você pode tentar
            novamente ou retornar à página inicial.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-brand-ink shadow-xs transition-colors hover:bg-brand-hover"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Tentar novamente</span>
            </button>
            <a
              href="/"
              className="inline-flex items-center gap-2 rounded-full border border-outline bg-surface px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-panel-alt"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span>Início</span>
            </a>
          </div>
        </div>
      </div>
    );
  }
}
