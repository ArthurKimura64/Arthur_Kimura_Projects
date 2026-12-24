import { Link } from 'react-router-dom';
import { ArrowLeft, Wrench } from 'lucide-react';
import SiteHeader from '../components/SiteHeader.jsx';
import SiteFooter from '../components/SiteFooter.jsx';

export default function NotFoundPage() {
  return (
    <div id="inicio" className="flex min-h-screen flex-col bg-surface text-ink">
      <SiteHeader />
      <main
        id="conteudo-principal"
        className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-5 py-20 text-center"
      >
        <span className="rounded-full bg-brand-soft px-3.5 py-1 font-mono text-xs font-semibold text-brand">
          Erro 404
        </span>
        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Página não encontrada
        </h1>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-ink-muted sm:text-base">
          O endereço que você tentou acessar não existe ou foi movido. Você pode
          voltar ao início ou abrir o catálogo de ferramentas.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-brand-ink shadow-xs transition-colors hover:bg-brand-hover"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Voltar ao início</span>
          </Link>
          <Link
            to="/ferramentas"
            className="inline-flex items-center gap-2 rounded-full border border-outline bg-panel px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-panel-alt"
          >
            <Wrench className="h-4 w-4 text-brand" aria-hidden="true" />
            <span>Ver Ferramentas</span>
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
