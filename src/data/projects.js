/**
 * Catálogo central de projetos e ferramentas do site.
 *
 * Para adicionar um novo projeto ou ferramenta no futuro:
 * 1. Adicione um novo objeto no array PROJECTS abaixo.
 * 2. Se for uma ferramenta própria dentro do site, crie a rota em:
 *    app/ferramentas/<slug>/page.jsx
 * 3. Defina `kind: "tool"` para aparecer também no catálogo /ferramentas,
 *    ou `kind: "project"` para aparecer apenas na vitrine principal.
 */

export const PROJECTS = [
  {
    slug: "editor-de-pdf",
    name: "SlidePDF Studio",
    shortTitle: "Editor de PDF",
    kind: "tool",
    category: "Documentos",
    status: "ativo",
    featured: true,
    description:
      "Crie documentos e apresentações visuais, adicione campos preenchíveis AcroForm, edite textos com OCR e exporte em PDF diretamente no navegador.",
    highlights: [
      "Campos interativos (texto, checkbox, rádio, listas e fórmulas)",
      "Importação vetorial, edição de texto e OCR local",
      "Mala direta CSV e modo apresentação em tela cheia",
    ],
    tags: ["PDF", "AcroForm", "OCR", "Slides"],
    href: "/ferramentas/editor-de-pdf/",
    external: false,
    icon: "file-text",
    accent: "blue",
  },
  // Exemplo pronto para quando você adicionar novos projetos:
  // {
  //   slug: "meu-proximo-projeto",
  //   name: "Nome do Projeto",
  //   shortTitle: "Nome curto",
  //   kind: "project", // "tool" ou "project"
  //   category: "Jogos", // ex.: "Documentos", "Produtividade", "Jogos", "Experimentos"
  //   status: "beta", // "ativo", "beta" ou "em-breve"
  //   featured: true,
  //   description: "Resumo direto do que o projeto faz.",
  //   highlights: ["Ponto 1", "Ponto 2"],
  //   tags: ["Unity", "C#"],
  //   href: "/ferramentas/meu-proximo-projeto/",
  //   external: false,
  //   icon: "gamepad", // "file-text" | "wrench" | "gamepad" | "code" | "layers" | "sparkles"
  //   accent: "emerald", // "blue" | "emerald" | "amber" | "violet"
  // },
];

export function getFeaturedProjects() {
  return PROJECTS.filter((item) => item.featured);
}

export function getTools() {
  return PROJECTS.filter((item) => item.kind === "tool");
}

export function getToolCategories() {
  return Array.from(new Set(getTools().map((item) => item.category)));
}
