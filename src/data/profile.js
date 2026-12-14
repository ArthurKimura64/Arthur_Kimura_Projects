/**
 * Dados pessoais e acadêmicos exibidos na página inicial do portfólio.
 * Edite este arquivo sempre que quiser atualizar sua bio, formação ou habilidades.
 */

export const PROFILE = {
  fullName: "Arthur Issao Kimura",
  shortName: "Arthur Kimura",
  initials: "AK",
  badge: "Estudante de Ciências da Computação",
  headlinePrefix: "Olá, eu sou o",
  headlineHighlight: "Arthur Issao Kimura.",
  summary:
    "Estudante de Ciências da Computação na Universidade Anhembi Morumbi. Desenvolvo ferramentas web, aplicações práticas e projetos de software com base sólida em lógica, matemática e programação.",
  photoSrc: "/imagens/foto_Issao_200x200.jpg",
  photoAlt: "Foto de Arthur Issao Kimura",
};

export const ACHIEVEMENTS = [
  {
    id: "obmep",
    title: "2× Medalhista na OBMEP",
    subtitle: "Olimpíada Brasileira de Matemática das Escolas Públicas",
    description:
      "Premiado duas vezes na olimpíada nacional de matemática, com foco em raciocínio lógico e resolução de problemas.",
    url: "https://www.obmep.org.br/",
    urlLabel: "Site oficial da OBMEP",
    accent: "amber",
  },
  {
    id: "kumon",
    title: "Concluinte de Matemática — Kumon",
    subtitle: "Formação concluída aos 16 anos de idade",
    description:
      "Conclusão completa da disciplina de Matemática pelo método Kumon, consolidando autodidatismo e domínio analítico.",
    accent: "blue",
  },
];

export const EDUCATION = [
  {
    period: "Cursando",
    current: true,
    course: "Bacharelado em Ciências da Computação",
    institution: "Universidade Anhembi Morumbi",
    details: "Graduação em andamento com foco em desenvolvimento de software, algoritmos e estruturas de dados.",
  },
  {
    period: "2º e 3º anos",
    current: false,
    course: "Ensino Médio Técnico",
    institution: "Escola Técnica Estadual Guaracy Silveira",
    details: "Conclusão do Ensino Médio em escola técnica estadual.",
  },
  {
    period: "1º ano",
    current: false,
    course: "Ensino Médio",
    institution: "Escola Estadual Domingos Mignoni",
    details: "Início do Ensino Médio.",
  },
  {
    period: "Concluído",
    current: false,
    course: "Ensino Fundamental",
    institution: "Colégio Gibran Khalil Gibran",
    details: "Formação básica completa.",
  },
];

export const SKILL_GROUPS = [
  {
    category: "Linguagens de Programação",
    icon: "code",
    skills: [
      { name: "Python", level: "Avançado", score: 5 },
      { name: "JavaScript", level: "Intermediário+", score: 4 },
      { name: "C", level: "Intermediário+", score: 4 },
      { name: "Java", level: "Intermediário", score: 3 },
    ],
  },
  {
    category: "Web & Dados",
    icon: "database",
    skills: [
      { name: "JSON", level: "Intermediário+", score: 4 },
      { name: "HTML & CSS", level: "Intermediário", score: 3 },
      { name: "React & Next.js", level: "Em prática", score: 3 },
      { name: "MySQL", level: "Básico / Intermediário", score: 2 },
    ],
  },
];
