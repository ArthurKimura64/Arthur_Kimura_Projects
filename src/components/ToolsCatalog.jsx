import { useMemo, useState } from 'react';
import { Search, ShieldCheck, X } from 'lucide-react';
import ProjectCard from './ProjectCard.jsx';

export default function ToolsCatalog({ tools, categories }) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('Todas');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tools.filter((tool) => {
      const matchesCategory =
        activeCategory === 'Todas' || tool.category === activeCategory;
      if (!matchesCategory) return false;
      if (!q) return true;

      const haystack = [
        tool.name,
        tool.shortTitle,
        tool.category,
        tool.description,
        ...(tool.tags || []),
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [tools, query, activeCategory]);

  const allCategories = ['Todas', ...categories];

  return (
    <div className="space-y-8">
      <div className="flex items-start gap-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-4 text-sm text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong>Privacidade garantida:</strong> todas as ferramentas abaixo são aplicativos
          independentes que processam seus arquivos 100% localmente no navegador — nada é
          enviado para servidores externos.
        </p>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-md">
          <Search
            className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar ferramenta por nome ou recurso..."
            aria-label="Buscar ferramentas"
            className="h-11 w-full rounded-full border border-outline bg-panel pr-10 pl-11 text-sm text-ink placeholder:text-ink-muted transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Limpar busca"
              className="absolute top-1/2 right-3 grid h-6 w-6 cursor-pointer -translate-y-1/2 place-items-center rounded-full text-ink-muted hover:bg-panel-alt hover:text-ink"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {allCategories.length > 2 && (
          <div
            role="group"
            aria-label="Filtrar por categoria"
            className="flex flex-wrap items-center gap-2"
          >
            {allCategories.map((cat) => {
              const selected = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    selected
                      ? 'bg-brand text-brand-ink'
                      : 'border border-outline bg-panel text-ink-muted hover:bg-panel-alt hover:text-ink'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {filtered.length > 0 ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {filtered.map((tool) => (
            <ProjectCard key={tool.slug} project={tool} showHighlights />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-outline-strong bg-panel p-10 text-center">
          <p className="font-display text-base font-semibold text-ink">
            Nenhuma ferramenta encontrada
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            Tente outro termo ou limpe os filtros para ver todas as ferramentas.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setActiveCategory('Todas');
            }}
            className="mt-4 inline-flex cursor-pointer items-center rounded-full bg-brand px-4 py-2 text-xs font-medium text-brand-ink transition-colors hover:bg-brand-hover"
          >
            Limpar filtros
          </button>
        </div>
      )}
    </div>
  );
}
