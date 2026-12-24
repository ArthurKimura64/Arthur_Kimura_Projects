/**
 * Catálogo central do portal independente AK // ARCADE (jogos/).
 * Todos os jogos compartilham a mesma conta unificada em /login.
 */

export const GAMES = [
  {
    slug: 'bounty-tablet',
    code: 'OP-01',
    name: 'MERC-OS // Field Deck',
    subtitle: 'Guilda de Caçadores',
    genre: 'Estratégia Tática em Tempo Real',
    status: 'ativo',
    featured: true,
    players: '1–6 jogadores',
    modes: ['Solo', 'Tutorial', 'Multiplayer Online'],
    accent: 'amber',
    href: '/bounty-tablet',
    tagline: 'Localize, trave e extraia o Tesouro Maior antes das guildas rivais.',
    description:
      'Terminal tático de operações em tempo real. Expanda sua rede de setores, triangule pistas de sinal, coordene caçadores e hackers em 11 minigames de invasão e dispute a extração contra bots ou jogadores online.',
    highlights: [
      'Modo Solo contra 1 a 5 guildas de bots (Normal, Difícil e Veterano)',
      'Tutorial Interativo guiado em mapa compacto de 12 setores',
      'Multiplayer Online em tempo real com salas por código e reconexão',
      'Arsenal PvP, doutrinas, contratos e 11 minigames de invasão',
    ],
    tags: ['Tempo Real', 'Multiplayer', 'Bots', 'Minigames', 'Terminal HUD'],
  },
];

export function getFeaturedGame() {
  return GAMES.find((g) => g.featured && g.status !== 'em-breve') || GAMES[0] || null;
}

export function getGameModes() {
  const set = new Set();
  for (const g of GAMES) {
    for (const m of g.modes || []) set.add(m);
  }
  return Array.from(set);
}
