import { pick, shuffle, clamp, randInt } from '../utils.js';
import { getRatioModifier } from './selectors.js';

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

// EIXO A: Complexidade da Trava (carga pura do puzzle + tempo base neutro)
// LIGHT (1) -> P1-P2 ou Hacker C
// MEDIUM (2) -> P3-P4 ou Hacker B
// HEAVY (3) -> P5-P8 ou Hacker A
// ARMORED (4) -> P9+ ou Hacker S
const LOCK_SPEC_TABLE = {
  LIGHT: {
    key: 'LIGHT',
    level: 1,
    label: 'Leve',
    SEQUENCE:     { count: 3, baseSeconds: 7 },
    CHAIN:        { count: 3, baseSeconds: 7 },
    HEX:          { options: 4, rounds: 1, hard: false, baseSeconds: 7 },
    CODEMATCH:    { grid: 4, rounds: 1, similarity: 0.25, baseSeconds: 7 },
    POPUPS:       { count: 2, baseSeconds: 7 },
    SLIDER_SYNC:  { locks: 1, zoneWidth: 32, speed: 66, baseSeconds: 7 },
    WIRE_CUT:     { count: 4, complexRule: false, baseSeconds: 8 },
    CIPHER_MATH:  { chips: 4, solutionSize: 2, rounds: 1, baseSeconds: 8 },
    PATTERN_GRID: { size: 3, cells: 3, flashMs: 0, baseSeconds: 7 },
  },
  MEDIUM: {
    key: 'MEDIUM',
    level: 2,
    label: 'Média',
    SEQUENCE:     { count: 5, baseSeconds: 8 },
    CHAIN:        { count: 5, baseSeconds: 8 },
    HEX:          { options: 6, rounds: 2, hard: false, baseSeconds: 9 },
    CODEMATCH:    { grid: 6, rounds: 1, similarity: 0.42, baseSeconds: 8 },
    POPUPS:       { count: 3, baseSeconds: 9 },
    SLIDER_SYNC:  { locks: 2, zoneWidth: 24, speed: 84, baseSeconds: 10 },
    WIRE_CUT:     { count: 5, complexRule: false, baseSeconds: 10 },
    CIPHER_MATH:  { chips: 6, solutionSize: 2, rounds: 1, baseSeconds: 10 },
    PATTERN_GRID: { size: 3, cells: 4, flashMs: 1600, baseSeconds: 10 },
  },
  HEAVY: {
    key: 'HEAVY',
    level: 3,
    label: 'Pesada',
    SEQUENCE:     { count: 6, baseSeconds: 9 },
    CHAIN:        { count: 6, baseSeconds: 9 },
    HEX:          { options: 6, rounds: 2, hard: true, baseSeconds: 10 },
    CODEMATCH:    { grid: 9, rounds: 2, similarity: 0.62, baseSeconds: 11 },
    POPUPS:       { count: 5, baseSeconds: 10 },
    SLIDER_SYNC:  { locks: 2, zoneWidth: 18, speed: 102, baseSeconds: 11 },
    WIRE_CUT:     { count: 7, complexRule: true, baseSeconds: 12 },
    CIPHER_MATH:  { chips: 8, solutionSize: 3, rounds: 2, baseSeconds: 13 },
    PATTERN_GRID: { size: 3, cells: 5, flashMs: 1400, baseSeconds: 11 },
  },
  ARMORED: {
    key: 'ARMORED',
    level: 4,
    label: 'Blindada',
    SEQUENCE:     { count: 8, baseSeconds: 10 },
    CHAIN:        { count: 8, baseSeconds: 10 },
    HEX:          { options: 8, rounds: 3, hard: true, baseSeconds: 11 },
    CODEMATCH:    { grid: 12, rounds: 2, similarity: 0.72, baseSeconds: 13 },
    POPUPS:       { count: 6, baseSeconds: 12 },
    SLIDER_SYNC:  { locks: 3, zoneWidth: 14, speed: 118, baseSeconds: 13 },
    WIRE_CUT:     { count: 8, complexRule: true, baseSeconds: 14 },
    CIPHER_MATH:  { chips: 9, solutionSize: 3, rounds: 2, baseSeconds: 15 },
    PATTERN_GRID: { size: 4, cells: 6, flashMs: 1550, baseSeconds: 14 },
  },
};

export function resolveLockTierByPower({ defenderPower, config }) {
  const tiers = config?.twoAxisDifficulty?.lockTiers;
  const p = Math.max(1, defenderPower);
  if (tiers) {
    const ordered = Object.entries(tiers).sort((a, b) => a[1].level - b[1].level);
    for (const [key, info] of ordered) {
      if (p <= info.maxPower) return LOCK_SPEC_TABLE[key] || LOCK_SPEC_TABLE.LIGHT;
    }
  }
  if (p <= 2) return LOCK_SPEC_TABLE.LIGHT;
  if (p <= 4) return LOCK_SPEC_TABLE.MEDIUM;
  if (p <= 8) return LOCK_SPEC_TABLE.HEAVY;
  return LOCK_SPEC_TABLE.ARMORED;
}

export function resolveLockTierByHackerRank({ hackerRank }) {
  if (hackerRank === 'C') return LOCK_SPEC_TABLE.LIGHT;
  if (hackerRank === 'B') return LOCK_SPEC_TABLE.MEDIUM;
  if (hackerRank === 'A') return LOCK_SPEC_TABLE.HEAVY;
  return LOCK_SPEC_TABLE.ARMORED;
}

function getLockBaseRange(lockSpec) {
  const secs = MINIGAME_MODES.map((m) => lockSpec[m].baseSeconds);
  return { minBase: Math.min(...secs), maxBase: Math.max(...secs) };
}

// Prévia transparente em 2 Eixos para exibir no inspetor antes de invadir!
export function getTwoAxisSiegePreview({
  attackerPower,
  defenderPower,
  hasAssaultDoctrine = false,
  defenderHasFortification = false,
  hasTacticalTraining = false,
  config,
}) {
  const lockSpec = resolveLockTierByPower({ defenderPower, config });
  const ratioMod = getRatioModifier({ attackerPower, defenderPower, config });
  const assaultBonus = hasAssaultDoctrine || hasTacticalTraining ? 2 : 0;
  const fortPenalty = defenderHasFortification ? -2 : 0;
  const timeDelta = ratioMod.timeDelta + assaultBonus + fortPenalty;
  const { minBase, maxBase } = getLockBaseRange(lockSpec);
  const minSec = Math.max(5, minBase + timeDelta);
  const maxSec = Math.max(6, maxBase + timeDelta);

  const modifiers = [];
  if (assaultBonus > 0) modifiers.push('Assalto +2s');
  if (fortPenalty < 0) modifiers.push('Fortificação -2s');

  return {
    lockKey: lockSpec.key,
    lockLevel: lockSpec.level,
    lockLabel: lockSpec.label,
    marginLabel: ratioMod.label,
    timeDelta,
    assaultBonus,
    fortPenalty,
    modifiers,
    wrongPenalty: ratioMod.wrongPenalty,
    minSeconds: minSec,
    maxSeconds: maxSec,
    timeRange: `${minSec}–${maxSec}s`,
    summary: `TRAVA: ${lockSpec.label.toUpperCase()} [P${defenderPower}] • MARGEM: ${ratioMod.label.toUpperCase()} (${timeDelta >= 0 ? `+${timeDelta}s` : `${timeDelta}s`})`,
  };
}

export function getTwoAxisHackerPreview({ hackerRank, firewallLevel = 0, config }) {
  const lockSpec = resolveLockTierByHackerRank({ hackerRank });
  const fwBonus = config?.twoAxisDifficulty?.firewallTimeBonus?.[String(firewallLevel)] ?? firewallLevel * 2;
  const wrongPenalty = lockSpec.level >= 4 && firewallLevel < 2 ? 2 : 1;
  const { minBase, maxBase } = getLockBaseRange(lockSpec);
  const minSec = Math.max(5, minBase + fwBonus);
  const maxSec = Math.max(6, maxBase + fwBonus);

  return {
    lockKey: lockSpec.key,
    lockLevel: lockSpec.level,
    lockLabel: lockSpec.label,
    marginLabel: firewallLevel > 0 ? `Firewall Nív.${firewallLevel}` : 'Sem Firewall',
    timeDelta: fwBonus,
    wrongPenalty,
    minSeconds: minSec,
    maxSeconds: maxSec,
    timeRange: `${minSec}–${maxSec}s`,
  };
}

// ============================================================================
// GERADORES DE RODADAS DOS 9 MODOS
// ============================================================================

export function createCodeMatchRound(gridSize = 9, similarity = 0.5) {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'K', 'X', 'Z'];
  const l1 = pick(letters);
  const l2 = pick(letters);
  const n1 = Math.floor(Math.random() * 9) + 1;
  const n2 = Math.floor(Math.random() * 9) + 1;
  const targetCode = `${l1}${n1}-${l2}${n2}`;
  const decoys = new Set();

  let guard = 0;
  while (decoys.size < gridSize - 1 && guard < 220) {
    guard += 1;
    const p = guard > 110 ? 0.3 : similarity;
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
        marked = true;
      } else {
        color = pick(WIRE_COLORS.filter((c) => c.key !== targetColor.key));
        marked = Math.random() < 0.3;
      }
    } else if (shouldCut) {
      volt = randInt(52, 96);
      marked = false;
    } else if (Math.random() < 0.5) {
      volt = randInt(52, 96);
      marked = true;
    } else {
      volt = randInt(12, 48);
      marked = Math.random() < 0.3;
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

export function buildTwoAxisPuzzle({
  lockSpec,
  timeDelta = 0,
  wrongPenalty = 1,
  popupReduction = 0,
  forcedMode = null,
}) {
  const mode = forcedMode && MINIGAME_MODES.includes(forcedMode) ? forcedMode : pick(MINIGAME_MODES);
  const modeSpec = lockSpec[mode];
  const seconds = Math.max(5, modeSpec.baseSeconds + timeDelta);

  const base = {
    mode,
    lockKey: lockSpec.key,
    lockLevel: lockSpec.level,
    lockLabel: lockSpec.label,
    timeDelta,
    wrongPenalty,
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

export function createTwoAxisSiegeModal({
  modalId,
  siegeId,
  sector,
  attackerPower,
  defenderPower,
  defenderCodename,
  hasAssaultDoctrine = false,
  defenderHasFortification = false,
  hasTacticalTraining = false,
  config,
  forcedMode = null,
}) {
  const lockSpec = resolveLockTierByPower({ defenderPower, config });
  const preview = getTwoAxisSiegePreview({
    attackerPower,
    defenderPower,
    hasAssaultDoctrine: hasAssaultDoctrine || hasTacticalTraining,
    defenderHasFortification,
    config,
  });
  const puzzle = buildTwoAxisPuzzle({
    lockSpec,
    timeDelta: preview.timeDelta,
    wrongPenalty: preview.wrongPenalty,
    forcedMode,
  });

  const modeHint = puzzle.mode === 'POPUPS' ? ' • Feche pelo [X] no canto!' : '';

  return {
    id: modalId,
    kind: 'TERRITORY_ATTACK',
    siegeId,
    sectorId: sector.id,
    sectorName: sector.name,
    title: `INVASÃO // ${sector.name.toUpperCase()}`,
    subtitle: `Trava ${lockSpec.label} [P${defenderPower}] • Margem ${preview.marginLabel} (${preview.timeDelta >= 0 ? `+${preview.timeDelta}s` : `${preview.timeDelta}s`}) vs ${defenderCodename}${modeHint}`,
    marginLabel: preview.marginLabel,
    lastError: null,
    ...puzzle,
  };
}

export function createTwoAxisHackerModal({
  modalId,
  hackId,
  attackerCodename,
  hackerOffer,
  firewallLevel = 0,
  config,
  forcedMode = null,
}) {
  const lockSpec = resolveLockTierByHackerRank({ hackerRank: hackerOffer.rank });
  const preview = getTwoAxisHackerPreview({ hackerRank: hackerOffer.rank, firewallLevel, config });
  const puzzle = buildTwoAxisPuzzle({
    lockSpec,
    timeDelta: preview.timeDelta,
    wrongPenalty: preview.wrongPenalty,
    popupReduction: firewallLevel,
    forcedMode,
  });

  const modeHint =
    puzzle.mode === 'POPUPS'
      ? 'Feche pelo [X] (evite o botão armadilha!)'
      : `Bloquear ${hackerOffer.op.label}`;

  const allowedRanks = config?.pvp?.autoPurgeAllowedRanks || ['C', 'B', 'A'];
  const isEmp = Boolean(hackerOffer.isEmergencyEmp || hackerOffer.op?.type === 'EMP');
  const canAutoPurge = !isEmp && allowedRanks.includes(hackerOffer.rank);

  return {
    id: modalId,
    kind: 'HACKER_DEFENSE',
    hackId,
    attackerCodename,
    hackerRank: hackerOffer.rank,
    isEmp,
    canAutoPurge,
    title: `INTRUSÃO // ${hackerOffer.codename} [${hackerOffer.rank}]`,
    subtitle: `${attackerCodename} • Trava ${lockSpec.label} • ${preview.marginLabel} • ${modeHint}`,
    marginLabel: preview.marginLabel,
    lastError: null,
    ...puzzle,
  };
}

// ============================================================================
// AVALIADOR PURO DE RESPOSTA DOS 9 MODOS
// ============================================================================

export function evaluateModalAnswer({ modal, value }) {
  if (!modal) return { outcome: 'IGNORED', modal };
  const pen = modal.wrongPenalty || 1;

  if (modal.mode === 'POPUPS') {
    if (value === '__FAKE__') {
      if (modal.popups.length >= modal.maxPopups) {
        const leftSec = modal.remainingSeconds - pen;
        if (leftSec <= 0) return { outcome: 'FAILED', modal: { ...modal, remainingSeconds: 0 } };
        return {
          outcome: 'CONTINUE',
          modal: {
            ...modal,
            remainingSeconds: leftSec,
            lastError: `ARMADILHA! Botão falso (-${pen}s). Clique no [X]!`,
          },
        };
      }
      return {
        outcome: 'CONTINUE',
        modal: {
          ...modal,
          popups: [...modal.popups, createPopup(modal.popups.length + 1)],
          lastError: 'ARMADILHA! Botão falso abriu +1 janela. Use o [X] no canto!',
        },
      };
    }

    const left = modal.popups.filter((p) => p.id !== value);
    if (left.length === 0) return { outcome: 'SOLVED', modal: { ...modal, popups: [] } };
    return { outcome: 'CONTINUE', modal: { ...modal, popups: left, lastError: null } };
  }

  let wrong = false;
  let wrongMsg = `Erro! -${pen}s`;
  let solved = false;
  let nextModal = modal;

  if (modal.mode === 'SEQUENCE') {
    if (value !== modal.nextExpected) wrong = true;
    else if (modal.nextExpected >= modal.nodes.length) solved = true;
    else nextModal = { ...modal, nextExpected: modal.nextExpected + 1, lastError: null };
  } else if (modal.mode === 'CHAIN') {
    if (value !== modal.sequence[modal.currentIndex]) wrong = true;
    else if (modal.currentIndex + 1 >= modal.sequence.length) solved = true;
    else nextModal = { ...modal, currentIndex: modal.currentIndex + 1, lastError: null };
  } else if (modal.mode === 'HEX') {
    if (!modal.options.find((o) => o.id === value)?.isIntruder) wrong = true;
    else if ((modal.round || 1) >= (modal.totalRounds || 1)) solved = true;
    else nextModal = { ...modal, round: (modal.round || 1) + 1, ...createHexRound(modal.optionCount || 4, modal.hardHex !== false), lastError: null };
  } else if (modal.mode === 'CODEMATCH') {
    if (value !== modal.targetCode) wrong = true;
    else if (modal.round >= modal.totalRounds) solved = true;
    else nextModal = { ...modal, round: modal.round + 1, ...createCodeMatchRound(modal.gridSize || 9, modal.similarity ?? 0.5), lastError: null };
  } else if (modal.mode === 'SLIDER_SYNC') {
    const pos = Number(value);
    const inside = pos >= modal.zoneStart && pos <= modal.zoneStart + modal.zoneWidth;
    if (!inside) {
      wrong = true;
      wrongMsg = `Fora da faixa de frequência! -${pen}s`;
    } else if (modal.locksDone + 1 >= modal.locksTarget) {
      solved = true;
    } else {
      nextModal = {
        ...modal,
        locksDone: modal.locksDone + 1,
        zoneStart: createSliderZone(modal.zoneWidth, modal.zoneStart),
        lastError: null,
      };
    }
  } else if (modal.mode === 'WIRE_CUT') {
    const w = modal.wires.find((x) => x.id === value);
    if (!w || w.cut) return { outcome: 'IGNORED', modal };
    if (!w.shouldCut) {
      wrong = true;
      wrongMsg = `Cabo errado (${w.slot})! -${pen}s`;
    } else {
      const updatedWires = modal.wires.map((x) => (x.id === value ? { ...x, cut: true } : x));
      if (updatedWires.every((x) => !x.shouldCut || x.cut)) solved = true;
      else nextModal = { ...modal, wires: updatedWires, lastError: null };
    }
  } else if (modal.mode === 'CIPHER_MATH') {
    const chip = modal.chips.find((c) => c.id === value);
    if (!chip) return { outcome: 'IGNORED', modal };
    const already = modal.selectedIds.includes(value);
    const nextSel = already ? modal.selectedIds.filter((id) => id !== value) : [...modal.selectedIds, value];
    const sum = modal.chips.filter((c) => nextSel.includes(c.id)).reduce((acc, c) => acc + c.value, 0);

    if (sum === modal.targetSum) {
      if ((modal.round || 1) >= (modal.totalRounds || 1)) solved = true;
      else nextModal = { ...modal, round: (modal.round || 1) + 1, ...createCipherMathRound(modal.chipCount, modal.solutionSize), lastError: null };
    } else if (sum > modal.targetSum) {
      wrong = true;
      wrongMsg = `Soma ${sum} passou de ${modal.targetSum}! -${pen}s`;
      nextModal = { ...modal, selectedIds: [] };
    } else {
      nextModal = { ...modal, selectedIds: nextSel, lastError: null };
    }
  } else if (modal.mode === 'PATTERN_GRID') {
    if (value === '__PEEK__') {
      const leftSec = modal.remainingSeconds - 1;
      if (leftSec <= 0) return { outcome: 'FAILED', modal: { ...modal, remainingSeconds: 0 } };
      return {
        outcome: 'CONTINUE',
        modal: {
          ...modal,
          remainingSeconds: leftSec,
          peekNonce: (modal.peekNonce || 1) + 1,
          lastError: 'Reexibindo chave (-1s)...',
        },
      };
    }
    const cell = Number(value);
    if (modal.matchedCells.includes(cell)) return { outcome: 'IGNORED', modal };
    if (!modal.pattern.includes(cell)) {
      wrong = true;
      wrongMsg = `Célula incorreta! -${pen}s`;
    } else {
      const nextMatched = [...modal.matchedCells, cell];
      if (nextMatched.length >= modal.pattern.length) solved = true;
      else nextModal = { ...modal, matchedCells: nextMatched, lastError: null };
    }
  }

  if (wrong) {
    const left = nextModal.remainingSeconds - pen;
    if (left <= 0) return { outcome: 'FAILED', modal: { ...nextModal, remainingSeconds: 0 } };
    return { outcome: 'CONTINUE', modal: { ...nextModal, remainingSeconds: left, lastError: wrongMsg } };
  }

  return solved ? { outcome: 'SOLVED', modal: nextModal } : { outcome: 'CONTINUE', modal: nextModal };
}
