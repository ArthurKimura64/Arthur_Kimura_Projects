/**
 * Dados pessoais, links de contato e trajetória exibidos no portfólio.
 * Edite este arquivo sempre que quiser atualizar sua bio, links ou habilidades.
 */

const DEFAULT_GAMES_URL = import.meta.env.DEV
  ? 'http://localhost:5174'
  : 'https://arthur-kimura.vercel.app/jogos';

export const GAMES_URL = (
  import.meta.env.VITE_GAMES_URL || DEFAULT_GAMES_URL
).replace(/\/+$/, '');

export const PROFILE = {
  fullName: 'Arthur Issao Kimura',
  shortName: 'Arthur Kimura',
  initials: 'AK',
  email: 'arthurkimura@outlook.com.br',
  badge: 'Estudante de Ciências da Computação',
  headlinePrefix: 'Olá, eu sou o',
  headlineHighlight: 'Arthur Issao Kimura.',
  summary:
    'Estudante de Ciências da Computação na Universidade Anhembi Morumbi. Desenvolvo ferramentas web, aplicações práticas e projetos de software com base sólida em lógica, matemática e programação.',
  // Deixe vazio para exibir o avatar com as iniciais "AK" (sem erro 404).
  photoSrc: '',
  photoAlt: 'Foto de Arthur Issao Kimura',
};

export const CONTACT_LINKS = [
  {
    id: 'github',
    label: 'GitHub',
    href: 'https://github.com/ArthurKimura64',
    external: true,
  },
  {
    id: 'email',
    label: 'E-mail',
    href: `mailto:${PROFILE.email}`,
    external: false,
  },
];

export const ACHIEVEMENTS = [
  {
    id: 'obmep',
    title: '2× Medalhista na OBMEP',
    subtitle: 'Olimpíada Brasileira de Matemática das Escolas Públicas',
    description:
      'Premiado duas vezes na olimpíada nacional de matemática, com foco em raciocínio lógico e resolução de problemas.',
    url: 'https://www.obmep.org.br/',
    urlLabel: 'Site oficial da OBMEP',
    accent: 'amber',
  },
  {
    id: 'kumon',
    title: 'Concluinte de Matemática — Kumon',
    subtitle: 'Formação concluída aos 16 anos de idade',
    description:
      'Conclusão completa da disciplina de Matemática pelo método Kumon, consolidando autodidatismo e domínio analítico.',
    accent: 'blue',
  },
];

export const EDUCATION = [
  {
    period: 'Cursando',
    current: true,
    course: 'Bacharelado em Ciências da Computação',
    institution: 'Universidade Anhembi Morumbi',
    details:
      'Graduação em andamento com foco em desenvolvimento de software, algoritmos e estruturas de dados.',
  },
  {
    period: '2º e 3º anos',
    current: false,
    course: 'Ensino Médio Técnico',
    institution: 'Escola Técnica Estadual Guaracy Silveira',
    details: 'Conclusão do Ensino Médio em escola técnica estadual.',
  },
  {
    period: '1º ano',
    current: false,
    course: 'Ensino Médio',
    institution: 'Escola Estadual Domingos Mignoni',
    details: 'Início do Ensino Médio.',
  },
  {
    period: 'Concluído',
    current: false,
    course: 'Ensino Fundamental',
    institution: 'Colégio Gibran Khalil Gibran',
    details: 'Formação básica completa.',
  },
];

export const SKILL_GROUPS = [
  {
    category: 'Linguagens de Programação',
    icon: 'code',
    skills: [
      {
        name: 'Python',
        level: 'Foco principal',
        context: 'Automação, lógica algorítmica e manipulação de dados.',
      },
      {
        name: 'JavaScript',
        level: 'Projetos web',
        context: 'Editores interativos em SVG/Canvas, Web Workers e parsers binários.',
      },
      {
        name: 'C',
        level: 'Base acadêmica',
        context: 'Estruturas de dados, ponteiros e fundamentos de memória.',
      },
      {
        name: 'Java & C#',
        level: 'Orientação a objetos',
        context: 'Modelagem de sistemas, estudo de Unity e arquitetura modular.',
      },
    ],
  },
  {
    category: 'Web & Dados',
    icon: 'database',
    skills: [
      {
        name: 'React & Vite',
        level: 'Em prática',
        context: 'Portfólio responsivo, SPAs rápidas e integração de ferramentas independentes.',
      },
      {
        name: 'HTML, CSS & Tailwind',
        level: 'Interfaces',
        context: 'Layouts adaptáveis, temas claro/escuro e componentes acessíveis.',
      },
      {
        name: 'JSON & Estruturas de Dados',
        level: 'Modelagem',
        context: 'Serialização de projetos, grafos de mapas e persistência local.',
      },
      {
        name: 'MySQL',
        level: 'Banco de dados',
        context: 'Modelagem relacional e consultas SQL básicas e intermediárias.',
      },
    ],
  },
];

export function getActiveContacts() {
  return CONTACT_LINKS.filter((item) => Boolean(item.href && item.href.trim()));
}
