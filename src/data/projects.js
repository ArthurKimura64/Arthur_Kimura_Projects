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
  {
    slug: "il2cpp-studio",
    name: "IL2CPP & .NET Studio",
    shortTitle: "IL2CPP Studio",
    kind: "tool",
    category: "Desenvolvimento",
    status: "ativo",
    featured: true,
    description:
      "Analise e reconstrua código C# a partir de DLLs .NET/HybridCLR ou binários IL2CPP do Unity direto no navegador, com busca profunda e exportação em ZIP.",
    highlights: [
      "Auto-scanner de pastas para DLLs .NET, HybridCLR, IL2CPP e AssetBundles",
      "Decompilação CIL e x86-64 em Web Worker sem travar a interface",
      "Busca profunda por strings, chamadas e campos + exportação .zip (DEFLATE)",
    ],
    tags: ["C#", "Unity", "IL2CPP", ".NET", "Web Worker"],
    href: "/ferramentas/il2cpp-studio/",
    external: false,
    icon: "code",
    accent: "violet",
  },
  {
    slug: "editor-de-mapas",
    name: "Editor de Mapa SVG",
    shortTitle: "Editor de Mapa",
    kind: "tool",
    category: "Jogos & Mapas",
    status: "ativo",
    featured: true,
    description:
      "Crie grafos de tabuleiros sem grade sobre qualquer imagem, modelando casas conectáveis, caminhos retos ou curvas Bézier, linha de visão e exportação JSON/SVG.",
    highlights: [
      "Caminhos retos, curvas quadráticas e curvas S com casas distribuídas",
      "Simulador tático ao vivo de movimentação, linha de visão e área",
      "Exportação de camada limpa em SVG e grafo compilado em JSON",
    ],
    tags: ["SVG", "Bézier", "Grafos", "Board Games"],
    
    href: "/ferramentas/editor-de-mapas/",
    external: false,
    icon: "layers",
    accent: "emerald",
  },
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