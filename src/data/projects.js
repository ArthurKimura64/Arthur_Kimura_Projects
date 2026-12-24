import { GAMES_URL } from './profile.js';

/**
 * Catálogo central de projetos e ferramentas do site.
 *
 * Para adicionar uma nova ferramenta estática independente:
 * 1. Coloque os arquivos HTML/CSS/JS em public/ferramentas/<slug>/
 * 2. Adicione um item abaixo com `kind: "tool"`, `staticApp: true`, `localOnly: true`.
 */

export const PROJECTS = [
  {
    slug: 'editor-de-pdf',
    name: 'SlidePDF Studio',
    shortTitle: 'Editor de PDF',
    kind: 'tool',
    category: 'Documentos',
    status: 'ativo',
    featured: true,
    localOnly: true,
    staticApp: true,
    description:
      'Crie documentos e apresentações visuais, adicione campos preenchíveis AcroForm, edite textos com OCR e exporte em PDF diretamente no navegador.',
    highlights: [
      'Campos interativos (texto, checkbox, rádio, listas e botões)',
      'Importação vetorial, edição de texto e OCR local',
      'Mala direta CSV e modo apresentação em tela cheia',
    ],
    tags: ['PDF', 'AcroForm', 'OCR', 'Slides'],
    href: '/ferramentas/editor-de-pdf/',
    external: false,
    icon: 'file-text',
    accent: 'blue',
  },
  {
    slug: 'il2cpp-studio',
    name: 'IL2CPP & .NET Studio',
    shortTitle: 'IL2CPP Studio',
    kind: 'tool',
    category: 'Desenvolvimento',
    status: 'ativo',
    featured: true,
    localOnly: true,
    staticApp: true,
    description:
      'Analise e reconstrua código C# a partir de DLLs .NET/HybridCLR ou binários IL2CPP do Unity direto no navegador, com busca profunda e exportação em ZIP.',
    highlights: [
      'Auto-scanner de pastas para DLLs .NET, HybridCLR, IL2CPP e AssetBundles',
      'Decompilação CIL e x86-64 em Web Worker sem travar a interface',
      'Busca profunda por strings, chamadas e campos + exportação .zip (DEFLATE)',
    ],
    tags: ['C#', 'Unity', 'IL2CPP', '.NET', 'Web Worker'],
    href: '/ferramentas/il2cpp-studio/',
    external: false,
    icon: 'code',
    accent: 'violet',
  },
  {
    slug: 'editor-de-mapas',
    name: 'Editor de Mapa SVG',
    shortTitle: 'Editor de Mapa',
    kind: 'tool',
    category: 'Jogos & Mapas',
    status: 'ativo',
    featured: true,
    localOnly: true,
    staticApp: true,
    description:
      'Crie grafos de tabuleiros sem grade sobre qualquer imagem, modelando casas conectáveis, caminhos retos ou curvas Bézier, linha de visão e exportação JSON/SVG.',
    highlights: [
      'Caminhos retos, curvas quadráticas e curvas S com casas distribuídas',
      'Simulador tático ao vivo de movimentação, linha de visão e área',
      'Exportação de camada limpa em SVG e grafo compilado em JSON',
    ],
    tags: ['SVG', 'Bézier', 'Grafos', 'Board Games'],
    href: '/ferramentas/editor-de-mapas/',
    external: false,
    icon: 'layers',
    accent: 'emerald',
  },
  {
    slug: 'area-de-jogos',
    name: 'AK // Arcade — Área de Jogos',
    shortTitle: 'Área de Jogos',
    kind: 'project',
    category: 'Jogos',
    status: 'ativo',
    featured: true,
    localOnly: false,
    staticApp: false,
    description:
      'Site independente dedicado aos meus jogos no navegador, com conta unificada de operador e experiências solo e multiplayer em tempo real.',
    highlights: [
      'Hospedado como site separado com visual de terminal tático',
      'MERC-OS // Field Deck jogável solo, em tutorial guiado ou online',
      'Conta unificada para salvar codinome, cor da guilda e salas multiplayer',
    ],
    tags: ['Site de Jogos', 'Multiplayer', 'Solo', 'Supabase Realtime'],
    href: GAMES_URL,
    external: true,
    icon: 'gamepad',
    accent: 'amber',
  },
];

export function getFeaturedProjects() {
  return PROJECTS.filter((item) => item.featured);
}

export function getTools() {
  return PROJECTS.filter((item) => item.kind === 'tool');
}

export function getToolCategories() {
  return Array.from(new Set(getTools().map((item) => item.category)));
}
