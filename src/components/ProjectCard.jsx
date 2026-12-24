import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  CheckCircle2,
  Code2,
  FileText,
  Gamepad2,
  Layers,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';

const ICON_MAP = {
  'file-text': FileText,
  wrench: Wrench,
  gamepad: Gamepad2,
  code: Code2,
  layers: Layers,
  sparkles: Sparkles,
};

const ACCENT_MAP = {
  blue: 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300',
  emerald:
    'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
  violet:
    'bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300',
};

const STATUS_MAP = {
  ativo: {
    label: 'Disponível',
    classes:
      'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/20',
  },
  beta: {
    label: 'Beta',
    classes:
      'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/20',
  },
  'em-breve': {
    label: 'Em breve',
    classes: 'bg-panel-alt text-ink-muted border-outline',
  },
};

export default function ProjectCard({ project, showHighlights = false }) {
  const Icon = ICON_MAP[project.icon] || Wrench;
  const accentClasses = ACCENT_MAP[project.accent] || ACCENT_MAP.blue;
  const statusInfo = STATUS_MAP[project.status] || STATUS_MAP.ativo;
  const isDisabled = project.status === 'em-breve' || !project.href;

  const content = (
    <div className="flex h-full flex-col justify-between gap-6 p-6">
      <div>
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${accentClasses}`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-medium text-ink-muted">
                  {project.category}
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusInfo.classes}`}
                >
                  {statusInfo.label}
                </span>
              </div>
              <h3 className="mt-1 font-display text-lg font-semibold tracking-tight text-ink">
                {project.name}
              </h3>
            </div>
          </div>

          {!isDisabled && (
            <span
              aria-hidden="true"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-outline bg-surface text-ink-muted transition-all group-hover:border-brand/40 group-hover:bg-brand-soft group-hover:text-brand"
            >
              <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </span>
          )}
        </div>

        <p className="mt-4 text-sm leading-relaxed text-ink-muted">
          {project.description}
        </p>

        {project.localOnly && (
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/70 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>100% no navegador (sem upload)</span>
          </p>
        )}

        {showHighlights && project.highlights?.length > 0 && (
          <ul className="mt-4 space-y-2">
            {project.highlights.map((point) => (
              <li
                key={point}
                className="flex items-start gap-2 text-xs leading-relaxed text-ink-muted"
              >
                <CheckCircle2
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand"
                  aria-hidden="true"
                />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {project.tags?.length > 0 && (
        <ul
          aria-label="Recursos e tecnologias"
          className="flex flex-wrap gap-1.5 border-t border-outline pt-4"
        >
          {project.tags.map((tag) => (
            <li
              key={tag}
              className="rounded-full bg-panel-alt px-2.5 py-1 font-mono text-[11px] text-ink-muted"
            >
              {tag}
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const cardShell =
    'group block h-full rounded-2xl border border-outline bg-panel transition-all duration-200';

  if (isDisabled) {
    return <article className={`${cardShell} opacity-80`}>{content}</article>;
  }

  if (project.external) {
    return (
      <article className={`${cardShell} hover:-translate-y-0.5 hover:border-outline-strong hover:shadow-md`}>
        <a
          href={project.href}
          target="_blank"
          rel="noreferrer"
          aria-label={`Abrir ${project.name}`}
          className="block h-full rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {content}
        </a>
      </article>
    );
  }

  if (project.staticApp) {
    return (
      <article className={`${cardShell} hover:-translate-y-0.5 hover:border-outline-strong hover:shadow-md`}>
        <a
          href={project.href}
          aria-label={`Abrir ${project.name}`}
          className="block h-full rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {content}
        </a>
      </article>
    );
  }

  return (
    <article className={`${cardShell} hover:-translate-y-0.5 hover:border-outline-strong hover:shadow-md`}>
      <Link
        to={project.href}
        aria-label={`Abrir ${project.name}`}
        className="block h-full rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {content}
      </Link>
    </article>
  );
}
