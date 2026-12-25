import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import SiteHeader from '../components/SiteHeader.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import ToolsCatalog from '../components/ToolsCatalog.jsx';
import { getToolCategories, getTools } from '../data/projects.js';

export default function FerramentasPage() {
  const tools = getTools();
  const categories = getToolCategories();

  useEffect(() => {
    document.title = 'Ferramentas — Arthur Issao Kimura';
    return () => {
      document.title = 'Arthur Issao Kimura — Portfólio e Ferramentas';
    };
  }, []);

  return (
    <div id="inicio" className="flex min-h-screen flex-col bg-surface text-ink">
      <SiteHeader />

      <main
        id="conteudo-principal"
        className="mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:px-8 sm:py-16"
      >
        <Link
          to="/jogos"
          className="inline-flex items-center gap-1.5 rounded-full text-sm font-medium text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Voltar ao início</span>
        </Link>

        <header className="mt-6 max-w-2xl">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-brand">
            Catálogo
          </p>
          <h1 className="mt-2 font-display text-4xl font-bold tracking-tight text-ink sm:text-5xl">
            Ferramentas
          </h1>
          <p className="mt-3 text-base leading-relaxed text-ink-muted">
            Aplicativos web gratuitos e independentes que rodam direto no
            navegador — pensados para resolver tarefas reais sem complicação.
          </p>
        </header>

        <section className="mt-10" aria-label="Lista de ferramentas">
          <ToolsCatalog tools={tools} categories={categories} />
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
