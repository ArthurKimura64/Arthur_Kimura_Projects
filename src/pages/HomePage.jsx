import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  Code2,
  Database,
  ExternalLink,
  FileText,
  FolderKanban,
  Gamepad2,
  GraduationCap,
  Layers,
  Mail,
  Sparkles,
  Wrench,
} from 'lucide-react';
import SiteHeader from '../components/SiteHeader.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import ProjectCard from '../components/ProjectCard.jsx';
import ProfileAvatar from '../components/ProfileAvatar.jsx';
import CopyEmailButton from '../components/CopyEmailButton.jsx';
import { getFeaturedProjects, getTools } from '../data/projects.js';
import {
  ACHIEVEMENTS,
  EDUCATION,
  GAMES_URL,
  PROFILE,
  SKILL_GROUPS,
  getActiveContacts,
} from '../data/profile.js';

const SKILL_ICON_MAP = {
  code: Code2,
  database: Database,
};

const TOOL_ICON_MAP = {
  'file-text': FileText,
  code: Code2,
  layers: Layers,
  wrench: Wrench,
};

const CONTACT_ICON_MAP = {
  github: Code2,
  email: Mail,
};

export default function HomePage() {
  const featuredProjects = getFeaturedProjects();
  const tools = getTools();
  const mainTool = tools[0];
  const MainToolIcon = TOOL_ICON_MAP[mainTool?.icon] || Wrench;
  const contacts = getActiveContacts();

  return (
    <div id="inicio" className="flex min-h-screen flex-col bg-surface text-ink">
      <SiteHeader />

      <main id="conteudo-principal" className="flex-1">
        {/* 1. Hero Pessoal + Os 3 pilares (Portfólio, Ferramentas, Jogos) */}
        <section className="mx-auto max-w-6xl px-5 pt-12 pb-16 sm:px-8 sm:pt-18 sm:pb-22">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-outline bg-panel px-3.5 py-1.5 text-xs font-medium text-ink-muted shadow-2xs">
                <span
                  className="h-2 w-2 rounded-full bg-emerald-500"
                  aria-hidden="true"
                />
                <span>{PROFILE.badge}</span>
              </div>

              <h1 className="mt-5 font-display text-4xl font-bold tracking-tight text-ink sm:text-5xl lg:leading-[1.1]">
                {PROFILE.headlinePrefix}{' '}
                <span className="text-brand">{PROFILE.headlineHighlight}</span>
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-ink-muted sm:text-[17px]">
                {PROFILE.summary}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <a
                  href="#projetos"
                  className="inline-flex items-center gap-2 rounded-full bg-brand px-6 py-3 text-sm font-medium text-brand-ink shadow-xs transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  <span>Ver projetos</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>

                <Link
                  to="/ferramentas"
                  className="inline-flex items-center gap-2 rounded-full border border-outline bg-panel px-6 py-3 text-sm font-medium text-ink transition-colors hover:border-outline-strong hover:bg-panel-alt"
                >
                  <Wrench className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span>Ferramentas ({tools.length})</span>
                </Link>

                <a
                  href={GAMES_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-amber-500/35 bg-amber-50/70 px-5 py-3 text-sm font-medium text-amber-800 transition-colors hover:border-amber-500/60 hover:bg-amber-100/80 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
                >
                  <Gamepad2 className="h-4 w-4" aria-hidden="true" />
                  <span>Área de Jogos</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-2">
                {contacts.map((contact) => {
                  const Icon = CONTACT_ICON_MAP[contact.id] || Mail;
                  return (
                    <a
                      key={contact.id}
                      href={contact.href}
                      target={contact.external ? '_blank' : undefined}
                      rel={contact.external ? 'noreferrer' : undefined}
                      aria-label={contact.label}
                      className="inline-flex items-center gap-1.5 rounded-full border border-outline bg-panel/70 px-3.5 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-outline-strong hover:bg-panel hover:text-ink"
                    >
                      <Icon className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                      <span>{contact.label}</span>
                    </a>
                  );
                })}
                <CopyEmailButton email={PROFILE.email} />
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-3xl border border-outline bg-panel p-6 shadow-sm">
                <div className="flex items-center gap-4 border-b border-outline pb-5">
                  <ProfileAvatar
                    src={PROFILE.photoSrc}
                    alt={PROFILE.photoAlt}
                    initials={PROFILE.initials}
                  />
                  <div className="min-w-0">
                    <p className="font-display text-lg font-bold tracking-tight text-ink">
                      {PROFILE.fullName}
                    </p>
                    <p className="mt-0.5 text-xs font-medium text-brand">
                      Ciências da Computação
                    </p>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      Universidade Anhembi Morumbi
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <div className="rounded-2xl bg-surface p-3">
                    <p className="font-mono text-[11px] text-ink-muted">
                      Matemática
                    </p>
                    <p className="mt-0.5 font-display text-sm font-semibold text-ink">
                      2× Medalhista OBMEP
                    </p>
                  </div>
                  <div className="rounded-2xl bg-surface p-3">
                    <p className="font-mono text-[11px] text-ink-muted">
                      Método Kumon
                    </p>
                    <p className="mt-0.5 font-display text-sm font-semibold text-ink">
                      Concluinte aos 16 anos
                    </p>
                  </div>
                </div>

                {mainTool && (
                  <div className="mt-4">
                    <a
                      href={mainTool.href}
                      className="group flex items-center justify-between rounded-2xl border border-outline bg-surface p-3.5 transition-colors hover:border-brand/40 hover:bg-brand-soft/40"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
                          <MainToolIcon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate font-display text-sm font-semibold text-ink">
                              {mainTool.name}
                            </p>
                            <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 font-mono text-[10px] font-medium text-brand">
                              Destaque
                            </span>
                          </div>
                          <p className="truncate text-xs text-ink-muted">
                            {mainTool.shortTitle} • {tools.length}{' '}
                            {tools.length === 1
                              ? 'ferramenta no catálogo'
                              : 'ferramentas no catálogo'}
                          </p>
                        </div>
                      </div>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand"
                        aria-hidden="true"
                      />
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 2. Vitrine de Projetos */}
        <section
          id="projetos"
          className="scroll-mt-20 border-t border-outline bg-panel/50 py-16 sm:py-22"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="font-mono text-xs font-medium uppercase tracking-wider text-brand">
                  Portfólio
                </p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
                  Projetos &amp; Ferramentas
                </h2>
              </div>

              <Link
                to="/ferramentas"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-brand transition-colors hover:text-brand-hover"
              >
                <span>Ver catálogo completo</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <div
              className={`mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 ${
                featuredProjects.length >= 3 ? 'lg:grid-cols-2' : ''
              }`}
            >
              {featuredProjects.map((project) => (
                <ProjectCard
                  key={project.slug}
                  project={project}
                  showHighlights
                />
              ))}

              {featuredProjects.length < 2 && (
                <article className="flex flex-col justify-between rounded-2xl border border-dashed border-outline-strong bg-surface/70 p-6">
                  <div>
                    <div className="grid h-12 w-12 place-items-center rounded-2xl bg-panel-alt text-ink-muted">
                      <FolderKanban className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h3 className="mt-4 font-display text-lg font-semibold text-ink">
                      Próximos projetos em desenvolvimento
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                      Novos projetos de software, aplicações web e experimentos
                      estão sendo preparados e serão adicionados aqui em breve.
                    </p>
                  </div>
                  <p className="mt-6 border-t border-outline pt-4 font-mono text-xs text-ink-muted">
                    Em construção contínua
                  </p>
                </article>
              )}
            </div>
          </div>
        </section>

        {/* 3. Trajetória Acadêmica & Conquistas */}
        <section
          id="trajetoria"
          className="scroll-mt-20 border-t border-outline py-16 sm:py-22"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="font-mono text-xs font-medium uppercase tracking-wider text-brand">
                Trajetória
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
                Formação &amp; Conquistas
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-ink-muted sm:text-base">
                Minha base educacional e reconhecimentos acadêmicos que
                impulsionam meu aprendizado em computação.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
              <div className="rounded-3xl border border-outline bg-panel p-6 sm:p-8 lg:col-span-7">
                <div className="flex items-center gap-2.5 border-b border-outline pb-4">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand">
                    <GraduationCap className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="font-display text-lg font-semibold text-ink">
                    Formação Acadêmica
                  </h3>
                </div>

                <ol className="mt-6 space-y-6 border-l-2 border-outline pl-5">
                  {EDUCATION.map((item) => (
                    <li key={item.institution} className="relative">
                      <span
                        aria-hidden="true"
                        className={`absolute -left-6.75 top-1.5 h-3 w-3 rounded-full border-2 border-panel ${
                          item.current ? 'bg-brand' : 'bg-outline-strong'
                        }`}
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                            item.current
                              ? 'bg-brand-soft text-brand'
                              : 'bg-panel-alt text-ink-muted'
                          }`}
                        >
                          {item.period}
                        </span>
                        <span className="text-xs font-medium text-ink-muted">
                          {item.course}
                        </span>
                      </div>
                      <p className="mt-1.5 font-display text-base font-semibold text-ink">
                        {item.institution}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-ink-muted sm:text-sm">
                        {item.details}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="flex flex-col gap-5 lg:col-span-5">
                {ACHIEVEMENTS.map((ach) => {
                  const isAmber = ach.accent === 'amber';
                  return (
                    <article
                      key={ach.id}
                      className="flex flex-1 flex-col justify-between rounded-3xl border border-outline bg-panel p-6"
                    >
                      <div>
                        <div className="flex items-center gap-3">
                          <span
                            className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${
                              isAmber
                                ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300'
                                : 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300'
                            }`}
                          >
                            {isAmber ? (
                              <Award className="h-5 w-5" aria-hidden="true" />
                            ) : (
                              <Sparkles className="h-5 w-5" aria-hidden="true" />
                            )}
                          </span>
                          <div>
                            <h3 className="font-display text-base font-semibold text-ink">
                              {ach.title}
                            </h3>
                            <p className="text-xs text-ink-muted">
                              {ach.subtitle}
                            </p>
                          </div>
                        </div>

                        <p className="mt-4 text-sm leading-relaxed text-ink-muted">
                          {ach.description}
                        </p>
                      </div>

                      {ach.url && (
                        <div className="mt-4 border-t border-outline pt-3.5">
                          <a
                            href={ach.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-brand transition-colors hover:text-brand-hover"
                          >
                            <span>{ach.urlLabel}</span>
                            <ExternalLink
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          </a>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 4. Habilidades & Tecnologias */}
        <section
          id="habilidades"
          className="scroll-mt-20 border-t border-outline bg-panel/50 py-16 sm:py-22"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="font-mono text-xs font-medium uppercase tracking-wider text-brand">
                Stack &amp; Conhecimentos
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
                Habilidades Técnicas
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-ink-muted sm:text-base">
                Linguagens e tecnologias que utilizo nos meus estudos e no
                desenvolvimento de ferramentas reais.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
              {SKILL_GROUPS.map((group) => {
                const Icon = SKILL_ICON_MAP[group.icon] || Code2;
                return (
                  <div
                    key={group.category}
                    className="rounded-3xl border border-outline bg-panel p-6 sm:p-7"
                  >
                    <div className="flex items-center gap-3 border-b border-outline pb-4">
                      <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <h3 className="font-display text-base font-semibold text-ink">
                        {group.category}
                      </h3>
                    </div>

                    <ul className="mt-5 space-y-4">
                      {group.skills.map((skill) => (
                        <li
                          key={skill.name}
                          className="rounded-2xl border border-outline/70 bg-surface/60 p-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-display text-sm font-semibold text-ink">
                              {skill.name}
                            </span>
                            <span className="rounded-full bg-panel-alt px-2.5 py-0.5 font-mono text-[11px] text-ink-muted">
                              {skill.level}
                            </span>
                          </div>
                          {skill.context && (
                            <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                              {skill.context}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
