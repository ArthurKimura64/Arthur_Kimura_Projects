import { pick, shuffle, clamp, randInt, getCombatProfileByRatio } from './utils';

export const MINIGAME_MODES = [
  'SEQUENCE',
  'CHAIN',
  'HEX',
  'CODEMATCH',
  'POPUPS',
  'SLIDER_SYNC',
  'WIRE_CUT',
  'CIPHER_MATH',
  'PATTERN_GRID',
];

const CMD_TOKENS = ['A1', 'B4', 'C9', 'D2'];
const POPUP_TITLES = [
  'ERR // 0x4F', 'PORTA EXPOSTA', 'KERNEL INVADIDO',
  'DRENO DE REDE', 'BYPASS ATIVO', 'FALHA DE RELÉ',
];

const HEX_PAIRS_EASY = [
  ['A4-F9', 'X7-B2'], ['B7-C2', 'K9-M4'], ['D1-8E', 'Z3-5A'],
  ['F3-9A', 'C6-2D'], ['7E-2C', '4B-8K'],
];
const HEX_PAIRS_HARD = [
  ['A4-F9', 'A4-E9'], ['B7-C2', 'B7-G2'], ['D1-8E', 'D1-8F'],
  ['F3-9A', 'F3-6A'], ['C8-4B', 'C8-4D'], ['7E-2C', '7F-2C'],
  ['9A-4F', '9A-4E'], ['3B-7D', '3D-7D'], ['E2-5C', 'E2-6C'],
];

const POPUP_ZONES = [
  { top: 24, left: 7 },
  { top: 24, left: 37 },
  { top: 24, left: 66 },
  { top: 54, left: 9 },
  { top: 54, left: 39 },
  { top: 54, left: 67 },
];

const WIRE_COLORS = [
  { key: 'RED',   label: 'VERMELHO', hex: '#de5246' },
  { key: 'AMBER', label: 'ÂMBAR',    hex: '#eab042' },
  { key: 'CYAN',  label: 'CIANO',    hex: '#53b0be' },
  { key: 'BONE',  label: 'BRANCO',   hex: '#d8d2c4' },
];

// Calibração individual por modo em cada nível (1 a 5)
const DIFFICULTY_TABLE = {
  1: {
    label: 'Muito Fácil',
    wrongPenalty: 1,
    SEQUENCE:     { count: 3, seconds: 8 },
    CHAIN:        { count: 3, seconds: 8 },
    HEX:          { options: 4, rounds: 1, hard: false, seconds: 7 },
    CODEMATCH:    { grid: 4, rounds: 1, similarity: 0.25, seconds: 7 },
    POPUPS:       { count: 2, seconds: 8 },
    SLIDER_SYNC:  { locks: 1, zoneWidth: 34, speed: 62, seconds: 8 },
    WIRE_CUT:     { count: 4, complexRule: false, seconds: 9 },
    CIPHER_MATH:  { chips: 4, solutionSize: 2, rounds: 1, seconds: 9 },
    PATTERN_GRID: { size: 3, cells: 3, flashMs: 0, seconds: 8 }, // flashMs 0 = guia sempre visível
  },
  2: {
    label: 'Fácil',
    wrongPenalty: 1,
    SEQUENCE:     { count: 4, seconds: 8 },
    CHAIN:        { count: 4, seconds: 8 },
    HEX:          { options: 4, rounds: 2, hard: false, seconds: 9 },
    CODEMATCH:    { grid: 6, rounds: 1, similarity: 0.35, seconds: 8 },
    POPUPS:       { count: 3, seconds: 9 },
    SLIDER_SYNC:  { locks: 2, zoneWidth: 28, speed: 78, seconds: 10 },
    WIRE_CUT:     { count: 5, complexRule: false, seconds: 10 },
    CIPHER_MATH:  { chips: 5, solutionSize: 2, rounds: 1, seconds: 10 },
    PATTERN_GRID: { size: 3, cells: 4, flashMs: 1800, seconds: 10 },
  },
  3: {
    label: 'Médio',
    wrongPenalty: 1,
    SEQUENCE:     { count: 5, seconds: 8 },
    CHAIN:        { count: 5, seconds: 8 },
    HEX:          { options: 6, rounds: 2, hard: true, seconds: 9 },
    CODEMATCH:    { grid: 9, rounds: 1, similarity: 0.5, seconds: 8 },
    POPUPS:       { count: 4, seconds: 9 },
    SLIDER_SYNC:  { locks: 2, zoneWidth: 22, speed: 94, seconds: 10 },
    WIRE_CUT:     { count: 6, complexRule: true, seconds: 11 },
    CIPHER_MATH:  { chips: 6, solutionSize: 2, rounds: 2, seconds: 12 },
    PATTERN_GRID: { size: 3, cells: 4, flashMs: 1450, seconds: 10 },
  },
  4: {
    label: 'Difícil',
    wrongPenalty: 1,
    SEQUENCE:     { count: 6, seconds: 8 },
    CHAIN:        { count: 6, seconds: 8 },
    HEX:          { options: 6, rounds: 3, hard: true, seconds: 10 },
    CODEMATCH:    { grid: 9, rounds: 2, similarity: 0.65, seconds: 11 },
    POPUPS:       { count: 5, seconds: 10 },
    SLIDER_SYNC:  { locks: 3, zoneWidth: 18, speed: 108, seconds: 12 },
    WIRE_CUT:     { count: 7, complexRule: true, seconds: 12 },
    CIPHER_MATH:  { chips: 8, solutionSize: 3, rounds: 2, seconds: 14 },
    PATTERN_GRID: { size: 3, cells: 5, flashMs: 1350, seconds: 11 },
  },
  5: {
    label: 'Extremo',
    wrongPenalty: 2,
    SEQUENCE:     { count: 8, seconds: 9 },
    CHAIN:        { count: 8, seconds: 9 },
    HEX:          { options: 8, rounds: 3, hard: true, seconds: 10 },
    CODEMATCH:    { grid: 12, rounds: 2, similarity: 0.72, seconds: 12 },
    POPUPS:       { count: 6, seconds: 11 },
    SLIDER_SYNC:  { locks: 3, zoneWidth: 14, speed: 124, seconds: 12 },
    WIRE_CUT:     { count: 8, complexRule: true, seconds: 13 },
    CIPHER_MATH:  { chips: 9, solutionSize: 3, rounds: 2, seconds: 15 },
    PATTERN_GRID: { size: 4, cells: 6, flashMs: 1550, seconds: 13 },
  },
};

const HACKER_RANK_DIFFICULTY = { C: 2, B: 3, A: 4, S: 5 };

export function createCodeMatchRound(gridSize = 9, similarity = 0.5) {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'K', 'X', 'Z'];
  const l1 = pick(letters), l2 = pick(letters);
  const n1 = Math.floor(Math.random() * 9) + 1;
  const n2 = Math.floor(Math.random() * 9) + 1;
  const targetCode = `${l1}${n1}-${l2}${n2}`;
  const decoys = new Set();

  let guard = 0;
  while (decoys.size < gridSize - 1 && guard < 200) {
    guard += 1;
    const p = guard > 100 ? 0.3 : similarity;
    const c = `${Math.random() < p ? l1 : pick(letters)}${Math.random() < p ? n1 : Math.floor(Math.random() * 9) + 1}-${Math.random() < p ? l2 : pick(letters)}${Math.random() < p ? n2 : Math.floor(Math.random() * 9) + 1}`;
    if (c !== targetCode) decoys.add(c);
  }
  return { targetCode, gridSize, similarity, grid: shuffle([targetCode, ...decoys]) };
}

export function createHexRound(optionCount = 4, hard = true) {
  const [normal, intruder] = pick(hard ? HEX_PAIRS_HARD : HEX_PAIRS_EASY);
  const idx = Math.floor(Math.random() * optionCount);
  return {
    hardHex: hard,
    options: Array.from({ length: optionCount }, (_, i) => ({
      id: `hex_${i}_${Math.random().toString(36).slice(2, 5)}`,
      code: i === idx ? intruder : normal,
      isIntruder: i === idx,
    })),
  };
}

export function createPopup(idx, zone = null) {
  const z = zone || pick(POPUP_ZONES);
  const jitterTop = Math.floor(Math.random() * 9) - 4;
  const jitterLeft = Math.floor(Math.random() * 9) - 4;
  return {
    id: `pop_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    title: pick(POPUP_TITLES),
    top: clamp(z.top + jitterTop, 22, 64),
    left: clamp(z.left + jitterLeft, 4, 72),
  };
}

export function createSliderZone(zoneWidth, prevStart = -1) {
  let start = randInt(8, Math.max(10, 92 - zoneWidth));
  if (prevStart >= 0 && Math.abs(start - prevStart) < 15) {
    start = start > 50 ? randInt(8, 32) : randInt(56, Math.max(58, 92 - zoneWidth));
  }
  return start;
}

export function createWireCutPuzzle(count = 5, complexRule = false) {
  const targetColor = pick(WIRE_COLORS);
  const ruleKind = complexRule ? pick(['COLOR_UNMARKED', 'EVEN_VOLT', 'HIGH_VOLT']) : pick(['ONLY_COLOR', 'EVEN_VOLT']);

  let ruleText = '';
  if (ruleKind === 'ONLY_COLOR') ruleText = `Corte TODOS os cabos ${targetColor.label}.`;
  else if (ruleKind === 'EVEN_VOLT') ruleText = 'Corte TODOS os cabos com voltagem PAR.';
  else if (ruleKind === 'COLOR_UNMARKED') ruleText = `Corte cabos ${targetColor.label} SEM selo [X].`;
  else ruleText = 'Corte cabos com voltagem >= 50V SEM selo [X].';

  const targetCount = clamp(Math.floor(count / 2), 2, Math.max(2, count - 2));
  const wires = [];

  for (let i = 0; i < count; i += 1) {
    const shouldCut = i < targetCount;
    let color = pick(WIRE_COLORS);
    let volt = randInt(10, 90);
    let marked = Math.random() < 0.35;

    if (ruleKind === 'ONLY_COLOR') {
      color = shouldCut ? targetColor : pick(WIRE_COLORS.filter((c) => c.key !== targetColor.key));
      marked = false;
    } else if (ruleKind === 'EVEN_VOLT') {
      volt = shouldCut ? randInt(6, 44) * 2 : randInt(6, 44) * 2 + 1;
      marked = false;
    } else if (ruleKind === 'COLOR_UNMARKED') {
      if (shouldCut) {
        color = targetColor;
        marked = false;
      } else if (Math.random() < 0.5) {
        color = targetColor;
        marked = true; // decoy same color but marked [X]!
      } else {
        color = pick(WIRE_COLORS.filter((c) => c.key !== targetColor.key));
        marked = Math.random() < 0.3;
      }
    } else {
      // HIGH_VOLT >= 50 without [X]
      if (shouldCut) {
        volt = randInt(52, 96);
        marked = false;
      } else if (Math.random() < 0.5) {
        volt = randInt(52, 96);
        marked = true;
      } else {
        volt = randInt(12, 48);
        marked = Math.random() < 0.3;
      }
    }

    wires.push({
      id: `w_${i + 1}`,
      slot: `C${i + 1}`,
      colorKey: color.key,
      colorLabel: color.label,
      hex: color.hex,
      volt,
      marked,
      shouldCut,
      cut: false,
    });
  }

  return { ruleText, wires: shuffle(wires) };
}

export function createCipherMathRound(chipCount = 6, solutionSize = 2) {
  const nums = [];
  for (let i = 0; i < solutionSize; i += 1) nums.push(randInt(2, 11));
  const targetSum = nums.reduce((a, b) => a + b, 0);

  while (nums.length < chipCount) {
    const n = randInt(1, 14);
    if (n !== targetSum) nums.push(n);
  }

  const chips = shuffle(nums).map((val, idx) => ({
    id: `cm_${idx}_${Math.random().toString(36).slice(2, 5)}`,
    value: val,
  }));

  return { targetSum, chipCount, solutionSize, chips, selectedIds: [] };
}

export function createPatternGridPuzzle(size = 3, cellCount = 4, flashMs = 1500) {
  const total = size * size;
  const indices = shuffle(Array.from({ length: total }, (_, i) => i));
  return {
    gridSize: size,
    pattern: indices.slice(0, cellCount),
    matchedCells: [],
    flashMs,
    peekNonce: 1,
  };
}

function buildRandomPuzzle({ difficulty, bonusSeconds = 0, popupReduction = 0 }) {
  const level = clamp(difficulty, 1, 5);
  const spec = DIFFICULTY_TABLE[level];
  const mode = pick(MINIGAME_MODES);
  const modeSpec = spec[mode];
  const seconds = modeSpec.seconds + bonusSeconds;

  const base = {
    mode,
    difficulty: level,
    difficultyLabel: spec.label,
    wrongPenalty: spec.wrongPenalty,
    remainingSeconds: seconds,
    totalSeconds: seconds,
  };

  if (mode === 'SEQUENCE') {
    return { ...base, nodes: shuffle(Array.from({ length: modeSpec.count }, (_, i) => i + 1)), nextExpected: 1 };
  }
  if (mode === 'CHAIN') {
    return { ...base, tokens: CMD_TOKENS, sequence: Array.from({ length: modeSpec.count }, () => pick(CMD_TOKENS)), currentIndex: 0 };
  }
  if (mode === 'HEX') {
    return { ...base, optionCount: modeSpec.options, round: 1, totalRounds: modeSpec.rounds, ...createHexRound(modeSpec.options, modeSpec.hard) };
  }
  if (mode === 'CODEMATCH') {
    return { ...base, round: 1, totalRounds: modeSpec.rounds, ...createCodeMatchRound(modeSpec.grid, modeSpec.similarity) };
  }
  if (mode === 'SLIDER_SYNC') {
    return {
      ...base,
      locksDone: 0,
      locksTarget: modeSpec.locks,
      zoneWidth: modeSpec.zoneWidth,
      zoneStart: createSliderZone(modeSpec.zoneWidth),
      speed: modeSpec.speed,
    };
  }
  if (mode === 'WIRE_CUT') {
    return { ...base, ...createWireCutPuzzle(modeSpec.count, modeSpec.complexRule) };
  }
  if (mode === 'CIPHER_MATH') {
    return { ...base, round: 1, totalRounds: modeSpec.rounds, ...createCipherMathRound(modeSpec.chips, modeSpec.solutionSize) };
  }
  if (mode === 'PATTERN_GRID') {
    return { ...base, ...createPatternGridPuzzle(modeSpec.size, modeSpec.cells, modeSpec.flashMs) };
  }

  const popCount = Math.max(2, modeSpec.count - popupReduction);
  const zones = shuffle(POPUP_ZONES);
  return {
    ...base,
    popups: Array.from({ length: popCount }, (_, i) => createPopup(i + 1, zones[i % zones.length])),
    maxPopups: Math.min(8, popCount + 3),
  };
}

export function createTerritoryAttackModal({
  sector,
  hunterIds,
  enemyHunterIds = [],
  yourPower,
  enemyPower,
  rivalId,
  rivalName,
  bonusSeconds,
}) {
  const profile = getCombatProfileByRatio({ yourPower, enemyPower, bonusSeconds });
  const puzzle = buildRandomPuzzle({ difficulty: profile.difficulty, bonusSeconds: profile.extraSeconds });
  const modeHint = puzzle.mode === 'POPUPS' ? ' • Feche pelo [X] no canto!' : '';

  return {
    kind: 'TERRITORY_ATTACK',
    title: `INVASÃO // ${sector.name.toUpperCase()}`,
    subtitle: `${profile.label} • Nív.${puzzle.difficulty} (P${yourPower} vs ${rivalName} P${enemyPower})${modeHint}`,
    sectorId: sector.id,
    sectorName: sector.name,
    hunterIds,
    enemyHunterIds,
    rivalId,
    rivalName,
    enemyPower,
    lastError: null,
    ...puzzle,
  };
}

export function createHackerDefenseModal({ attackerRival, hackerListing, hackerSpec, firewallLevel }) {
  const diff = HACKER_RANK_DIFFICULTY[hackerSpec.rank] || 3;
  const puzzle = buildRandomPuzzle({
    difficulty: diff,
    bonusSeconds: firewallLevel * 2,
    popupReduction: firewallLevel,
  });
  const modeHint =
    puzzle.mode === 'POPUPS'
      ? `Feche pelo [X] (evite o botão falso!) • Roubo: $${hackerSpec.enemyStealCredits}`
      : `Bloquear ${hackerListing.op.label} • Roubo: $${hackerSpec.enemyStealCredits}`;

  return {
    kind: 'HACKER_DEFENSE',
    title: `INTRUSÃO // ${hackerListing.codename} [${hackerSpec.rank}]`,
    subtitle: `${attackerRival.codename} • Nív.${puzzle.difficulty} (${puzzle.difficultyLabel}) • ${modeHint}`,
    rivalId: attackerRival.id,
    rivalName: attackerRival.codename,
    hackerRank: hackerSpec.rank,
    stealCredits: hackerSpec.enemyStealCredits,
    lastError: null,
    ...puzzle,
  };
}
