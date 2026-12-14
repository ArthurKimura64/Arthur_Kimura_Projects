import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import SiteHeader from "../../src/components/SiteHeader";
import SiteFooter from "../../src/components/SiteFooter";
import ToolsCatalog from "../../src/components/ToolsCatalog";
import { getToolCategories, getTools } from "../../src/data/projects";

export const metadata = {
  title: "Ferramentas",
  description: "Ferramentas web criadas por Arthur Kimura para facilitar o dia a dia.",
};

export default function FerramentasPage() {
  const tools = getTools();
  const categories = getToolCategories();

  return (
    <div id="inicio" className="flex min-h-screen flex-col bg-surface text-ink">
      <SiteHeader />

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <Link
          href="/"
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
            Aplicativos web gratuitos que rodam direto no navegador — pensados
            para resolver tarefas reais sem complicação.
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
