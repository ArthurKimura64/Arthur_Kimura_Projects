import { TASK_TYPE, SCAN_STATUS } from '../core/constants.js';

// Trilha completa de 10 missões práticas para ensinar um iniciante todas as mecânicas do MERC-OS.
// Cada passo pode ser validado automaticamente observando `view` + `uiState` (zero acoplamento à engine!).
export const TUTORIAL_STEPS = [
  {
    id: 'intro',
    number: 1,
    tag: 'BRIEFING',
    title: 'Objetivo & Economia Básica',
    summary:
      'Sua guilda compete para achar, travar, preparar e extrair o Tesouro Maior antes do rival. Você começa com 2 caçadores livres na Base e ganha +$2/s de renda base.',
    actionHint: 'Leia o briefing e toque em "COMEÇAR MISSÃO" para dominar seu primeiro setor.',
    tip: 'Dica: no modo Singleplayer você pode pausar a partida a qualquer momento em [⚙ SISTEMA].',
    targetTab: 'map',
    manualAdvanceOnly: true,
    checkComplete: () => false,
  },
  {
    id: 'capture_neutral',
    number: 2,
    tag: 'TERRITÓRIO',
    title: 'Domine seu 1º Setor Neutro',
    summary:
      'Setores neutros custam $30 para dominar e deixam 1 caçador de guarnição no local. Comece por setores N1 ou N2 (mais baratos para minerar rápido).',
    actionHint: 'No Mapa, toque em qualquer setor NEUTRO e clique em "DOMINAR ($30)".',
    tip: 'Dica: setores N1–N4 têm 4 barrinhas de riqueza no topo esquerdo; quanto maior o nível, maior a renda do minerador.',
    targetTab: 'map',
    manualAdvanceOnly: false,
    checkComplete: ({ view }) => {
      if (!view?.me) return false;
      const ownsAny = Object.values(view.sectors || {}).some((s) => s.ownerTeamId === view.me.teamId);
      const capturing = (view.myTasks || []).some((t) => t.type === TASK_TYPE.CAPTURE);
      return ownsAny || capturing;
    },
  },
  {
    id: 'install_miner',
    number: 3,
    tag: 'ECONOMIA',
    title: 'Instale um Minerador',
    summary:
      'Dominar um setor não gera dinheiro sozinho — você precisa instalar um Minerador nele (N1 +$3/s, N2 +$5/s, N3 +$8/s, N4 +$12/s).',
    actionHint: 'Aguarde a captura terminar, selecione o seu setor e clique em "MINER".',
    tip: 'Dica: tente manter pelo menos 2 mineradores ativos cedo para financiar upgrades e caçadores fortes.',
    targetTab: 'map',
    manualAdvanceOnly: false,
    checkComplete: ({ view }) => {
      if (!view?.me) return false;
      return Object.values(view.sectors || {}).some(
        (s) => s.ownerTeamId === view.me.teamId && s.hasMiner
      );
    },
  },
  {
    id: 'scan_clue',
    number: 4,
    tag: 'PISTAS',
    title: 'Varredura & Triangulação do Tesouro',
    summary:
      'O Tesouro está escondido em 1 setor secreto. Varrer ($50) um setor seu revela pistas privadas: ∅ VAZIO (não está nele nem nos vizinhos), ▲ SINAL (está em um vizinho direto!) ou ★ TESOURO (encontrado!).',
    actionHint: 'Selecione um setor que você controla e clique em "VARRER PISTA ($50)".',
    tip: 'Dica: as pistas são protegidas por Fog of War — seus rivais nunca veem o que você descobriu.',
    targetTab: 'map',
    manualAdvanceOnly: false,
    checkComplete: ({ view }) => {
      if (!view?.me) return false;
      if (view.me.treasureFound) return true;
      const scanning = (view.myTasks || []).some((t) => t.type === TASK_TYPE.SCAN);
      const scannedAny = Object.values(view.sectors || {}).some(
        (s) => s.scanStatus && s.scanStatus !== SCAN_STATUS.UNKNOWN
      );
      return scanning || scannedAny;
    },
  },
  {
    id: 'open_network',
    number: 5,
    tag: 'REDE',
    title: 'Conheça a Rede Compartilhada',
    summary:
      'Na aba [2] REDE, todas as equipes disputam o mesmo mural em tempo real: Contratos (dinheiro rápido), ofertas de Caçadores e Hackers para sabotar rivais.',
    actionHint: 'Toque na aba [2] REDE na barra inferior (ou no botão de atalho abaixo).',
    tip: 'Dica: quando um Contrato ficar pronto, aparece um banner verde no topo do Mapa para receber com 1 clique.',
    targetTab: 'app',
    manualAdvanceOnly: false,
    checkComplete: ({ uiState }) => uiState?.tab === 'app',
  },
  {
    id: 'grow_power',
    number: 6,
    tag: 'EFETIVO',
    title: 'Recrute ou Promova um Caçador',
    summary:
      'O poder dos caçadores dobra a cada Rank: C = 1, B = 2, A = 4 e S = 8! Você pode ter até 6 caçadores livres na Base e até 2 guarnecendo cada setor.',
    actionHint: 'Na aba REDE, recrute 1 Caçador do mural OU promova (↑B) um caçador do seu Efetivo.',
    tip: 'Dica: no Mapa você também pode promover caçadores direto na guarnição usando o botão ↑.',
    targetTab: 'app',
    manualAdvanceOnly: false,
    checkComplete: ({ view }) => {
      if (!view?.me) return false;
      const roster = view.me.roster || [];
      return roster.length >= 3 || roster.some((h) => h.rank !== 'C');
    },
  },
  {
    id: 'open_arsenal',
    number: 7,
    tag: 'ARSENAL',
    title: 'Equipe Consumíveis & Doutrinas',
    summary:
      'Na aba [3] ARSENAL ficam 4 consumíveis de counterplay (Kit Médico, Escudo 20s, Carga de Brecha e Purge Seletivo) e 6 Doutrinas permanentes sem sorte (Operações Rápidas, Assalto, Fortificação e Firewall).',
    actionHint: 'Abra [3] ARSENAL e compre 1 Consumível (ex: Kit Médico ou Carga de Brecha) OU instale 1 Doutrina.',
    tip: 'Dica: Carga de Brecha ($180) estoura Escudo rival na hora ou desliga o Minerador inimigo por 30s!',
    targetTab: 'equip',
    manualAdvanceOnly: false,
    checkComplete: ({ view }) => {
      if (!view?.me) return false;
      const inv = view.me.inventory || {};
      const totalItems =
        (inv.medkit || 0) +
        (inv.sector_shield || 0) +
        (inv.breach_charge || 0) +
        (inv.auto_purge || 0);
      return totalItems > 0 || (view.me.upgrades || []).length > 0;
    },
  },
  {
    id: 'combat_and_hack',
    number: 8,
    tag: 'COMBATE',
    title: 'Invasões em 2 Eixos & Hackers',
    summary:
      'Defender seus setores é automático (depende do poder da guarnição — nunca abre minigame). Já INVADIR um rival abre 1 de 11 minigames codificados em 2 Eixos: a força do defensor define a Trava, e sua vantagem de poder define a Margem de tempo. Hackers disparam defesa ativa e geram Lockdown (10s–18s) anti-spam.',
    actionHint: 'Invada um setor rival no Mapa, dispare 1 Hacker na Rede OU clique em "ENTENDI, AVANÇAR".',
    tip: 'Dica: em ataques em equipe, o poder de todos os caçadores selecionados na Base é somado!',
    targetTab: 'map',
    allowManualSkip: true,
    manualAdvanceOnly: false,
    checkComplete: ({ view }) => {
      if (!view?.me) return false;
      const hasSiege = (view.activeSieges || []).some((s) => s.attackerTeamId === view.me.teamId);
      const hasHack = (view.myHacks || []).some((h) => h.direction === 'OUTGOING');
      return Boolean(view.me.activeModal) || hasSiege || hasHack;
    },
  },
  {
    id: 'inspect_rival',
    number: 9,
    tag: 'TELEMETRIA',
    title: 'Leia o Rival pelo Placar do Topo',
    summary:
      'Todas as equipes têm telemetria pública natural: clique em qualquer chip de rival na barra superior para ver créditos, renda/s, setores, efetivo, Firewall e se ele tem Fortificação ou Assalto.',
    actionHint: 'Clique no chip do rival no topo da tela para abrir o dossiê dele.',
    tip: 'Dica: fique de olho no % de progresso do rival — quando ele chegar perto de 80%+, prepare Hackers ou um esquadrão de invasão!',
    targetTab: null,
    allowManualSkip: true,
    manualAdvanceOnly: false,
    checkComplete: ({ uiState }) => Boolean(uiState?.inspectedAnyRival),
  },
  {
    id: 'treasure_victory',
    number: 10,
    tag: 'VITÓRIA',
    title: 'Reta Final: Extrair o Tesouro Maior',
    summary:
      'Para vencer, complete as 4 etapas no topo do Inspetor: 1. ACHAR o setor do Tesouro → 2. TRAVAR o cofre ($240) → 3. Concluir os 3 PREPAROS → 4. Iniciar EXTRAÇÃO (30s). Cuidado: durante a extração, rivais podem usar Corte EMP ou invadir o setor!',
    actionHint: 'Treinamento concluído! Clique em "CONCLUIR TREINO" e vença sua primeira partida!',
    tip: 'Dica: antes de extrair, fortifique o setor do Tesouro com 2 caçadores fortes e um Escudo proativo de 20s.',
    targetTab: 'map',
    manualAdvanceOnly: true,
    isFinal: true,
    checkComplete: () => false,
  },
];

export function isTutorialStepComplete({ step, view, uiState = {} }) {
  if (!step || typeof step.checkComplete !== 'function') return false;
  return Boolean(step.checkComplete({ view, uiState }));
}

export function getTutorialProgress({ completedIds = [] }) {
  const total = TUTORIAL_STEPS.length;
  const doneSet = new Set(completedIds);
  const completedCount = TUTORIAL_STEPS.filter((s) => doneSet.has(s.id)).length;
  return {
    completedCount,
    total,
    percent: Math.round((completedCount / Math.max(1, total)) * 100),
  };
}

export function getNextTutorialIndex({ currentIndex }) {
  return Math.min(TUTORIAL_STEPS.length - 1, currentIndex + 1);
}
