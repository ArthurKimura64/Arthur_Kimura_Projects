import { pick, shuffle, clamp, randInt } from '../utils.js';
import { getRatioModifier, getSupremacyBreakdown } from './selectors.js';

// Pools temáticos: invasão territorial (tático/físico) vs defesa contra Hacker (ciber)
export const SIEGE_MINIGAME_MODES = [
  'WIRE_CUT',
  'SLIDER_SYNC',
  'SEQUENCE',
  'PATTERN_GRID',
  'CHAIN',
];

export const HACKER_MINIGAME_MODES = [
  'HEX_BREACH',   // Estilo WTTG2 NodeHexer: protocolo de matriz Hex (Linha <-> Coluna)
  'BIT_MASK',     // Estilo WTTG Kernel: registrador binário (DEC->BIN e XOR bit-a-bit)
  'DOS_BLOCKER',  // Estilo WTTG DosBlocker: firewall de pacotes IP/Porta/Protocolo
  'HEX',
  'CODEMATCH',
  'CIPHER_MATH',
];

export const MINIGAME_MODES = [
  ...SIEGE_MINIGAME_MODES,
  ...HACKER_MINIGAME_MODES,
];

export const LOCK_TIER_ORDER = [
  'LIGHT',
  'MEDIUM',
  'REINFORCED',
  'HEAVY',
  'FORTIFIED',
  'ARMORED',
  'CITADEL',
  'APEX',
];

const CMD_TOKENS = ['A1', 'B4', 'C9', 'D2'];

export const SLIDER_MIN_POS = 2;
export const SLIDER_MAX_POS = 98;
export const SLIDER_START_POS = 8;

// Trajetória determinística em onda triangular (idêntica no cliente e no servidor!)
export function computeSliderPosition({
  elapsedMs,
  speed = 85,
  startPos = SLIDER_START_POS,
  minPos = SLIDER_MIN_POS,
  maxPos = SLIDER_MAX_POS,
}) {
  const span = maxPos - minPos;
  const period = span * 2;
  const clampedStart = clamp(startPos, minPos, maxPos);
  const safeElapsed = Math.max(0, Number(elapsedMs) || 0);
  const totalTravel = (clampedStart - minPos) + (speed * safeElapsed) / 1000;
  const phase = ((totalTravel % period) + period) % period;
  return phase <= span ? minPos + phase : maxPos - (phase - span);
}

const HEX_PAIRS_EASY = [
  ['A4-F9', 'X7-B2'], ['B7-C2', 'K9-M4'], ['D1-8E', 'Z3-5A'],
  ['F3-9A', 'C6-2D'], ['7E-2C', '4B-8K'],
];
const HEX_PAIRS_HARD = [
  ['A4-F9', 'A4-E9'], ['B7-C2', 'B7-G2'], ['D1-8E', 'D1-8F'],
  ['F3-9A', 'F3-6A'], ['C8-4B', 'C8-4D'], ['7E-2C', '7F-2C'],
  ['9A-4F', '9A-4E'], ['3B-7D', '3D-7D'], ['E2-5C', 'E2-6C'],
];
const HEX_PAIRS_ULTRA = [
  ['A4F9-2C', 'A4E9-2C'], ['B7C2-8D', 'B7C2-8B'], ['D18E-5F', 'D18F-5F'],
  ['F39A-4K', 'F36A-4K'], ['C84B-9M', 'C84D-9M'], ['7E2C-6Q', '7F2C-6Q'],
  ['9A4F-3X', '9A4E-3X'], ['3B7D-1Z', '3D7D-1Z'], ['E25C-8V', 'E26C-8V'],
];

const WIRE_COLORS = [
  { key: 'RED',   label: 'VERMELHO', hex: '#de5246' },
  { key: 'AMBER', label: 'ÂMBAR',    hex: '#eab042' },
  { key: 'CYAN',  label: 'CIANO',    hex: '#53b0be' },
  { key: 'BONE',  label: 'BRANCO',   hex: '#d8d2c4' },
];

// Pool de 28 bytes únicos garante 100% de células distintas em matrizes 3x3, 4x4 e 5x5!
const BREACH_HEX_POOL = [
  '1C', '55', '7A', '9F', 'BD', 'E9', '3E', 'A4',
  'C0', '2F', '8B', 'D4', '6E', 'F1', '4C', '0A',
  'B7', '92', 'E3', '19', '68', '4F', 'A1', 'D8',
  '37', 'C5', '84', 'FA',
];

const DOS_SUBNETS = ['10.0', '192.168', '172.16'];
const DOS_PROTOS = ['TCP', 'UDP', 'TLS'];
const DOS_PORTS = [22, 80, 443, 445, 666, 8080];

// EIXO A: 8 Níveis de Complexidade da Trava (LIGHT N1 -> APEX N8) equalizados e endurecidos nos 11 minigames!
export const LOCK_SPEC_TABLE = {
  LIGHT: {
    key: 'LIGHT',
    level: 1,
    label: 'Leve',
    SEQUENCE:     { count: 4, baseSeconds: 6 },
    CHAIN:        { count: 4, baseSeconds: 6 },
    SLIDER_SYNC:  { locks: 2, zoneWidth: 24, speed: 78, baseSeconds: 7 },
    WIRE_CUT:     { count: 5, ruleTier: 'SIMPLE', baseSeconds: 7 },
    PATTERN_GRID: { size: 3, cells: 3, flashMs: 1200, baseSeconds: 7 },
    HEX:          { options: 6, rounds: 1, hard: 'HARD', baseSeconds: 6 },
    CODEMATCH:    { grid: 6, rounds: 1, similarity: 0.45, baseSeconds: 6 },
    CIPHER_MATH:  { chips: 5, solutionSize: 2, rounds: 1, baseSeconds: 7 },
    HEX_BREACH:   { size: 3, steps: 3, baseSeconds: 7 },
    BIT_MASK:     { bits: 4, op: 'DEC', baseSeconds: 7 },
    DOS_BLOCKER:  { count: 6, ruleTier: 'SIMPLE', baseSeconds: 7 },
  },
  MEDIUM: {
    key: 'MEDIUM',
    level: 2,
    label: 'Média',
    SEQUENCE:     { count: 5, baseSeconds: 7 },
    CHAIN:        { count: 5, baseSeconds: 7 },
    SLIDER_SYNC:  { locks: 2, zoneWidth: 20, speed: 90, baseSeconds: 8 },
    WIRE_CUT:     { count: 6, ruleTier: 'COMPLEX', baseSeconds: 8 },
    PATTERN_GRID: { size: 3, cells: 4, flashMs: 1200, baseSeconds: 8 },
    HEX:          { options: 6, rounds: 2, hard: 'HARD', baseSeconds: 8 },
    CODEMATCH:    { grid: 9, rounds: 1, similarity: 0.55, baseSeconds: 7 },
    CIPHER_MATH:  { chips: 6, solutionSize: 2, rounds: 2, baseSeconds: 9 },
    HEX_BREACH:   { size: 4, steps: 3, baseSeconds: 8 },
    BIT_MASK:     { bits: 5, op: 'DEC', baseSeconds: 8 },
    DOS_BLOCKER:  { count: 6, ruleTier: 'COMPLEX', baseSeconds: 8 },
  },
  REINFORCED: {
    key: 'REINFORCED',
    level: 3,
    label: 'Reforçada',
    SEQUENCE:     { count: 6, baseSeconds: 7 },
    CHAIN:        { count: 6, baseSeconds: 8 },
    SLIDER_SYNC:  { locks: 3, zoneWidth: 18, speed: 102, baseSeconds: 10 },
    WIRE_CUT:     { count: 7, ruleTier: 'COMPLEX', baseSeconds: 9 },
    PATTERN_GRID: { size: 3, cells: 5, flashMs: 1150, baseSeconds: 9 },
    HEX:          { options: 8, rounds: 2, hard: 'HARD', baseSeconds: 9 },
    CODEMATCH:    { grid: 9, rounds: 2, similarity: 0.62, baseSeconds: 9 },
    CIPHER_MATH:  { chips: 7, solutionSize: 3, rounds: 1, baseSeconds: 9 },
    HEX_BREACH:   { size: 4, steps: 4, baseSeconds: 10 },
    BIT_MASK:     { bits: 5, op: 'XOR', baseSeconds: 9 },
    DOS_BLOCKER:  { count: 7, ruleTier: 'COMPLEX', baseSeconds: 9 },
  },
  HEAVY: {
    key: 'HEAVY',
    level: 4,
    label: 'Pesada',
    SEQUENCE:     { count: 7, baseSeconds: 8 },
    CHAIN:        { count: 7, baseSeconds: 9 },
    SLIDER_SYNC:  { locks: 3, zoneWidth: 16, speed: 112, baseSeconds: 11 },
    WIRE_CUT:     { count: 8, ruleTier: 'COMPLEX', baseSeconds: 10 },
    PATTERN_GRID: { size: 4, cells: 5, flashMs: 1250, baseSeconds: 10 },
    HEX:          { options: 8, rounds: 2, hard: 'ULTRA', baseSeconds: 10 },
    CODEMATCH:    { grid: 12, rounds: 2, similarity: 0.70, baseSeconds: 10 },
    CIPHER_MATH:  { chips: 7, solutionSize: 3, rounds: 2, baseSeconds: 11 },
    HEX_BREACH:   { size: 4, steps: 4, baseSeconds: 11 },
    BIT_MASK:     { bits: 6, op: 'XOR', baseSeconds: 10 },
    DOS_BLOCKER:  { count: 8, ruleTier: 'COMPLEX', baseSeconds: 10 },
  },
  FORTIFIED: {
    key: 'FORTIFIED',
    level: 5,
    label: 'Fortificada',
    SEQUENCE:     { count: 8, baseSeconds: 9 },
    CHAIN:        { count: 8, baseSeconds: 10 },
    SLIDER_SYNC:  { locks: 3, zoneWidth: 14, speed: 120, baseSeconds: 11 },
    WIRE_CUT:     { count: 8, ruleTier: 'EXPERT', baseSeconds: 11 },
    PATTERN_GRID: { size: 4, cells: 6, flashMs: 1200, baseSeconds: 11 },
    HEX:          { options: 9, rounds: 3, hard: 'HARD', baseSeconds: 11 },
    CODEMATCH:    { grid: 12, rounds: 2, similarity: 0.76, baseSeconds: 11 },
    CIPHER_MATH:  { chips: 8, solutionSize: 3, rounds: 2, baseSeconds: 12 },
    HEX_BREACH:   { size: 5, steps: 4, baseSeconds: 12 },
    BIT_MASK:     { bits: 6, op: 'XOR', baseSeconds: 11 },
    DOS_BLOCKER:  { count: 8, ruleTier: 'EXPERT', baseSeconds: 11 },
  },
  ARMORED: {
    key: 'ARMORED',
    level: 6,
    label: 'Blindada',
    SEQUENCE:     { count: 9, baseSeconds: 10 },
    CHAIN:        { count: 9, baseSeconds: 10 },
    SLIDER_SYNC:  { locks: 4, zoneWidth: 13, speed: 128, baseSeconds: 12 },
    WIRE_CUT:     { count: 9, ruleTier: 'EXPERT', baseSeconds: 12 },
    PATTERN_GRID: { size: 4, cells: 7, flashMs: 1150, baseSeconds: 12 },
    HEX:          { options: 9, rounds: 3, hard: 'ULTRA', baseSeconds: 12 },
    CODEMATCH:    { grid: 16, rounds: 2, similarity: 0.80, baseSeconds: 12 },
    CIPHER_MATH:  { chips: 9, solutionSize: 3, rounds: 2, baseSeconds: 13 },
    HEX_BREACH:   { size: 5, steps: 5, baseSeconds: 13 },
    BIT_MASK:     { bits: 7, op: 'XOR', baseSeconds: 12 },
    DOS_BLOCKER:  { count: 9, ruleTier: 'EXPERT', baseSeconds: 12 },
  },
  CITADEL: {
    key: 'CITADEL',
    level: 7,
    label: 'Cidadela',
    SEQUENCE:     { count: 10, baseSeconds: 11 },
    CHAIN:        { count: 10, baseSeconds: 11 },
    SLIDER_SYNC:  { locks: 4, zoneWidth: 11, speed: 136, baseSeconds: 13 },
    WIRE_CUT:     { count: 10, ruleTier: 'EXPERT', baseSeconds: 13 },
    PATTERN_GRID: { size: 4, cells: 7, flashMs: 1050, baseSeconds: 13 },
    HEX:          { options: 12, rounds: 3, hard: 'ULTRA', baseSeconds: 13 },
    CODEMATCH:    { grid: 16, rounds: 3, similarity: 0.84, baseSeconds: 13 },
    CIPHER_MATH:  { chips: 9, solutionSize: 4, rounds: 2, baseSeconds: 14 },
    HEX_BREACH:   { size: 5, steps: 5, baseSeconds: 14 },
    BIT_MASK:     { bits: 7, op: 'XOR', baseSeconds: 13 },
    DOS_BLOCKER:  { count: 10, ruleTier: 'EXPERT', baseSeconds: 13 },
  },
  APEX: {
    key: 'APEX',
    level: 8,
    label: 'Ápice',
    SEQUENCE:     { count: 12, baseSeconds: 12 },
    CHAIN:        { count: 12, baseSeconds: 13 },
    SLIDER_SYNC:  { locks: 4, zoneWidth: 10, speed: 146, baseSeconds: 14 },
    WIRE_CUT:     { count: 10, ruleTier: 'EXPERT', baseSeconds: 14 },
    PATTERN_GRID: { size: 4, cells: 8, flashMs: 950, baseSeconds: 14 },
    HEX:          { options: 12, rounds: 3, hard: 'ULTRA', baseSeconds: 14 },
    CODEMATCH:    { grid: 16, rounds: 3, similarity: 0.88, baseSeconds: 14 },
    CIPHER_MATH:  { chips: 10, solutionSize: 4, rounds: 2, baseSeconds: 15 },
    HEX_BREACH:   { size: 5, steps: 6, baseSeconds: 15 },
    BIT_MASK:     { bits: 8, op: 'XOR', baseSeconds: 14 },
    DOS_BLOCKER:  { count: 10, ruleTier: 'EXPERT', baseSeconds: 14 },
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
  if (p <= 6) return LOCK_SPEC_TABLE.REINFORCED;
  if (p <= 8) return LOCK_SPEC_TABLE.HEAVY;
  if (p <= 11) return LOCK_SPEC_TABLE.FORTIFIED;
  if (p <= 15) return LOCK_SPEC_TABLE.ARMORED;
  if (p <= 19) return LOCK_SPEC_TABLE.CITADEL;
  return LOCK_SPEC_TABLE.APEX;
}

export function resolveEffectiveLockSpec({ baseLockSpec, downgradeSteps = 0 }) {
  const idx = LOCK_TIER_ORDER.indexOf(baseLockSpec?.key || 'LIGHT');
  const safeIdx = idx >= 0 ? idx : 0;
  const targetIdx = Math.max(0, safeIdx - Math.max(0, Math.floor(downgradeSteps || 0)));
  return LOCK_SPEC_TABLE[LOCK_TIER_ORDER[targetIdx]] || LOCK_SPEC_TABLE.LIGHT;
}

export function resolveLockTierByHackerRank({ hackerRank }) {
  if (hackerRank === 'C') return LOCK_SPEC_TABLE.LIGHT;
  if (hackerRank === 'B') return LOCK_SPEC_TABLE.REINFORCED;
  if (hackerRank === 'A') return LOCK_SPEC_TABLE.FORTIFIED;
  return LOCK_SPEC_TABLE.CITADEL;
}

function getLockBaseRange(lockSpec, pool = MINIGAME_MODES) {
  const secs = pool.map((m) => lockSpec[m].baseSeconds);
  return { minBase: Math.min(...secs), maxBase: Math.max(...secs) };
}

// Prévia transparente em 2 Eixos (+ Overkill por razão + Supremacia acima da defesa máxima!)
export function getTwoAxisSiegePreview({
  attackerPower,
  defenderPower,
  hasAssaultDoctrine = false,
  defenderHasFortification = false,
  hasTacticalTraining = false,
  isFrontier = false,
  extraGraceSeconds = 0,
  config,
}) {
  const baseLockSpec = resolveLockTierByPower({ defenderPower, config });
  const ratioMod = getRatioModifier({ attackerPower, defenderPower, config });
  const supremacy = getSupremacyBreakdown({ attackerPower, defenderPower, config });

  const maxTotalDowngrade = config?.twoAxisDifficulty?.supremacy?.maxTotalLockDowngrade ?? 3;
  const rawDowngrade = (ratioMod.lockDowngrade || 0) + supremacy.lockDowngrade;
  const effectiveDowngrade = Math.min(maxTotalDowngrade, rawDowngrade);
  const effectiveLockSpec = resolveEffectiveLockSpec({
    baseLockSpec,
    downgradeSteps: effectiveDowngrade,
  });
  const actualLockDowngrade = Math.max(0, baseLockSpec.level - effectiveLockSpec.level);

  const assaultBonus = hasAssaultDoctrine || hasTacticalTraining ? 2 : 0;
  const fortPenalty = defenderHasFortification ? -2 : 0;
  const frontierBonus = isFrontier ? (config?.territory?.frontierSiegeTimeBonusSeconds ?? 1) : 0;
  const graceBonus = Math.max(0, Number(extraGraceSeconds) || 0);
  const timeDelta =
    ratioMod.timeDelta +
    assaultBonus +
    fortPenalty +
    frontierBonus +
    supremacy.timeBonus +
    graceBonus;

  const forgivenMistakes = Math.max(
    ratioMod.forgivenMistakes || 0,
    supremacy.forgivenMistakes || 0
  );

  const { minBase, maxBase } = getLockBaseRange(effectiveLockSpec, SIEGE_MINIGAME_MODES);
  const minSec = Math.max(4, minBase + timeDelta);
  const maxSec = Math.max(5, maxBase + timeDelta);

  const modifiers = [];
  if (assaultBonus > 0) modifiers.push('Assalto +2s');
  if (frontierBonus > 0) modifiers.push(`Fronteira +${frontierBonus}s`);
  if (supremacy.steps > 0) modifiers.push(`Supremacia +${supremacy.timeBonus}s`);
  if (actualLockDowngrade > 0) modifiers.push(`Trava -${actualLockDowngrade}`);
  if (forgivenMistakes > 0) modifiers.push('1º Erro Livre');
  if (graceBonus > 0) modifiers.push(`Desempate +${graceBonus}s`);
  if (fortPenalty < 0) modifiers.push('Fortificação -2s');

  return {
    lockKey: effectiveLockSpec.key,
    lockLevel: effectiveLockSpec.level,
    lockLabel: effectiveLockSpec.label,
    baseLockKey: baseLockSpec.key,
    baseLockLevel: baseLockSpec.level,
    baseLockLabel: baseLockSpec.label,
    lockDowngrade: actualLockDowngrade,
    supremacySteps: supremacy.steps,
    supremacyTimeBonus: supremacy.timeBonus,
    supremacyBotWinBonus: supremacy.botWinBonus,
    forgivenMistakes,
    marginLabel: ratioMod.label,
    timeDelta,
    assaultBonus,
    fortPenalty,
    frontierBonus,
    modifiers,
    wrongPenalty: ratioMod.wrongPenalty,
    minSeconds: minSec,
    maxSeconds: maxSec,
    timeRange: `${minSec}–${maxSec}s`,
    summary: `TRAVA: ${effectiveLockSpec.label.toUpperCase()} [N${effectiveLockSpec.level} • P${defenderPower}] • MARGEM: ${ratioMod.label.toUpperCase()} (${timeDelta >= 0 ? `+${timeDelta}s` : `${timeDelta}s`})`,
  };
}

export function getTwoAxisHackerPreview({ hackerRank, firewallLevel = 0, config }) {
  const lockSpec = resolveLockTierByHackerRank({ hackerRank });
  const fwBonus = config?.twoAxisDifficulty?.firewallTimeBonus?.[String(firewallLevel)] ?? firewallLevel;
  const baseWrongPenalty = hackerRank === 'C' ? 1 : 2;
  const wrongPenalty = firewallLevel >= 2 ? Math.max(1, baseWrongPenalty - 1) : baseWrongPenalty;
  const { minBase, maxBase } = getLockBaseRange(lockSpec, HACKER_MINIGAME_MODES);
  const minSec = Math.max(4, minBase + fwBonus);
  const maxSec = Math.max(5, maxBase + fwBonus);

  return {
    lockKey: lockSpec.key,
    lockLevel: lockSpec.level,
    lockLabel: lockSpec.label,
    marginLabel: firewallLevel > 0 ? `Firewall Nív.${firewallLevel}` : 'Sem Firewall',
    timeDelta: fwBonus,
    wrongPenalty,
    forgivenMistakes: 0,
    minSeconds: minSec,
    maxSeconds: maxSec,
    timeRange: `${minSec}–${maxSec}s`,
  };
}

// ============================================================================
// GERADORES DE RODADAS DOS 11 MODOS CODIFICADOS (N1 LIGHT -> N8 APEX)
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
  while (decoys.size < gridSize - 1 && guard < 320) {
    guard += 1;
    const p = guard > 160 ? 0.3 : similarity;
    const c = `${Math.random() < p ? l1 : pick(letters)}${Math.random() < p ? n1 : Math.floor(Math.random() * 9) + 1}-${Math.random() < p ? l2 : pick(letters)}${Math.random() < p ? n2 : Math.floor(Math.random() * 9) + 1}`;
    if (c !== targetCode) decoys.add(c);
  }
  return { targetCode, gridSize, similarity, grid: shuffle([targetCode, ...decoys]) };
}

export function createHexRound(optionCount = 4, hard = 'HARD') {
  const mode =
    hard === 'ULTRA' ? 'ULTRA'
    : hard === 'EASY' || hard === false ? 'EASY'
    : 'HARD';
  const pool =
    mode === 'ULTRA' ? HEX_PAIRS_ULTRA
    : mode === 'EASY' ? HEX_PAIRS_EASY
    : HEX_PAIRS_HARD;
  const [normal, intruder] = pick(pool);
  const idx = Math.floor(Math.random() * optionCount);
  return {
    hardHex: mode,
    options: Array.from({ length: optionCount }, (_, i) => ({
      id: `hex_${i}_${Math.random().toString(36).slice(2, 5)}`,
      code: i === idx ? intruder : normal,
      isIntruder: i === idx,
    })),
  };
}

export function createSliderZone(zoneWidth, prevStart = -1) {
  let start = randInt(8, Math.max(10, 92 - zoneWidth));
  if (prevStart >= 0 && Math.abs(start - prevStart) < 15) {
    start = start > 50 ? randInt(8, 32) : randInt(56, Math.max(58, 92 - zoneWidth));
  }
  return start;
}

export function createWireCutPuzzle(count = 5, ruleTierOrBool = 'SIMPLE') {
  const ruleTier =
    ruleTierOrBool === 'EXPERT'
      ? 'EXPERT'
      : ruleTierOrBool === 'COMPLEX' || ruleTierOrBool === true
      ? 'COMPLEX'
      : 'SIMPLE';

  const targetColor = pick(WIRE_COLORS);
  const altColor = pick(WIRE_COLORS.filter((c) => c.key !== targetColor.key));
  const ruleKind =
    ruleTier === 'EXPERT'
      ? pick(['COLOR_EVEN_UNMARKED', 'HIGH_VOLT_NOT_COLOR_UNMARKED', 'DUAL_COLOR_ODD_UNMARKED'])
      : ruleTier === 'COMPLEX'
      ? pick(['COLOR_UNMARKED', 'EVEN_VOLT', 'HIGH_VOLT'])
      : pick(['ONLY_COLOR', 'EVEN_VOLT']);

  let ruleText = '';
  if (ruleKind === 'ONLY_COLOR') ruleText = `Corte TODOS os cabos ${targetColor.label}.`;
  else if (ruleKind === 'EVEN_VOLT') ruleText = 'Corte TODOS os cabos com voltagem PAR.';
  else if (ruleKind === 'COLOR_UNMARKED') ruleText = `Corte cabos ${targetColor.label} SEM selo [X].`;
  else if (ruleKind === 'HIGH_VOLT') ruleText = 'Corte cabos com voltagem >= 50V SEM selo [X].';
  else if (ruleKind === 'COLOR_EVEN_UNMARKED') {
    ruleText = `Corte cabos ${targetColor.label} com voltagem PAR SEM selo [X].`;
  } else if (ruleKind === 'HIGH_VOLT_NOT_COLOR_UNMARKED') {
    ruleText = `Corte cabos >= 55V que NÃO sejam ${targetColor.label} SEM selo [X].`;
  } else {
    ruleText = `Corte cabos ${targetColor.label} ou ${altColor.label} com voltagem ÍMPAR SEM selo [X].`;
  }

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
    } else if (ruleKind === 'HIGH_VOLT') {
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
    } else if (ruleKind === 'COLOR_EVEN_UNMARKED') {
      if (shouldCut) {
        color = targetColor;
        volt = randInt(8, 45) * 2;
        marked = false;
      } else {
        const trap = i % 3;
        if (trap === 0) {
          color = targetColor;
          volt = randInt(8, 45) * 2;
          marked = true;
        } else if (trap === 1) {
          color = targetColor;
          volt = randInt(8, 45) * 2 + 1;
          marked = false;
        } else {
          color = pick(WIRE_COLORS.filter((c) => c.key !== targetColor.key));
          volt = randInt(8, 45) * 2;
          marked = false;
        }
      }
    } else if (ruleKind === 'HIGH_VOLT_NOT_COLOR_UNMARKED') {
      const otherColors = WIRE_COLORS.filter((c) => c.key !== targetColor.key);
      if (shouldCut) {
        color = pick(otherColors);
        volt = randInt(56, 96);
        marked = false;
      } else {
        const trap = i % 3;
        if (trap === 0) {
          color = targetColor;
          volt = randInt(56, 96);
          marked = false;
        } else if (trap === 1) {
          color = pick(otherColors);
          volt = randInt(56, 96);
          marked = true;
        } else {
          color = pick(otherColors);
          volt = randInt(12, 52);
          marked = false;
        }
      }
    } else {
      // DUAL_COLOR_ODD_UNMARKED
      const allowedColors = [targetColor, altColor];
      const deniedColors = WIRE_COLORS.filter(
        (c) => c.key !== targetColor.key && c.key !== altColor.key
      );
      if (shouldCut) {
        color = pick(allowedColors);
        volt = randInt(6, 44) * 2 + 1;
        marked = false;
      } else {
        const trap = i % 3;
        if (trap === 0) {
          color = pick(allowedColors);
          volt = randInt(6, 44) * 2 + 1;
          marked = true;
        } else if (trap === 1) {
          color = pick(allowedColors);
          volt = randInt(6, 44) * 2;
          marked = false;
        } else {
          color = pick(deniedColors);
          volt = randInt(6, 44) * 2 + 1;
          marked = false;
        }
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

// 9. HEX_BREACH (WTTG2 NodeHexer): matriz 3x3, 4x4 ou 5x5 com bytes 100% únicos e trilha Linha<->Coluna garantida!
export function createHexBreachPuzzle(size = 3, steps = 3) {
  const pool = shuffle(BREACH_HEX_POOL).slice(0, size * size);
  const cells = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      cells.push({
        id: `hb_${r}_${c}`,
        row: r,
        col: c,
        code: pool[r * size + c],
      });
    }
  }

  const visited = new Set();
  const path = [];
  let axis = 'ROW';
  let curLine = randInt(0, size - 1);
  const startRow = curLine;

  for (let step = 0; step < steps; step += 1) {
    const candidates = cells.filter(
      (cell) => !visited.has(cell.id) && (axis === 'ROW' ? cell.row === curLine : cell.col === curLine)
    );
    const chosen = pick(candidates);
    visited.add(chosen.id);
    path.push(chosen);
    axis = axis === 'ROW' ? 'COL' : 'ROW';
    curLine = axis === 'COL' ? chosen.col : chosen.row;
  }

  return {
    gridSize: size,
    cells,
    targetSequence: path.map((c) => c.code),
    stepIndex: 0,
    axis: 'ROW',
    activeLine: startRow,
    usedCellIds: [],
  };
}

// 10. BIT_MASK (WTTG Kernel Bitwise): DEC->BIN (N1-N3) ou XOR bit-a-bit (N4-N8, até 8 bits!)
export function createBitMaskPuzzle(bits = 4, op = 'DEC') {
  const weights = Array.from({ length: bits }, (_, i) => 1 << (bits - 1 - i));
  const emptyReg = Array.from({ length: bits }, () => 0);

  if (op === 'DEC') {
    const maxVal = (1 << bits) - 2;
    const minVal = Math.max(3, 1 << (bits - 2));
    const targetDecimal = randInt(minVal, maxVal);
    const targetBits = weights.map((w) => ((targetDecimal & w) ? 1 : 0));
    return {
      op: 'DEC',
      bits,
      weights,
      targetDecimal,
      regA: null,
      regB: null,
      targetBits,
      userBits: emptyReg,
    };
  }

  let regA = [];
  let regB = [];
  let targetBits = [];
  for (let guard = 0; guard < 30; guard += 1) {
    regA = Array.from({ length: bits }, () => (Math.random() < 0.5 ? 1 : 0));
    regB = Array.from({ length: bits }, () => (Math.random() < 0.5 ? 1 : 0));
    targetBits = regA.map((a, i) => (a !== regB[i] ? 1 : 0));
    const ones = targetBits.reduce((s, b) => s + b, 0);
    if (ones >= 2 && ones <= bits - 1) break;
  }

  return {
    op: 'XOR',
    bits,
    weights,
    targetDecimal: null,
    regA,
    regB,
    targetBits,
    userBits: emptyReg,
  };
}

// 11. DOS_BLOCKER (WTTG DosBlocker): filtro IP/Porta/Protocolo em 3 faixas de complexidade
export function createDosBlockerPuzzle(count = 6, ruleTierOrBool = 'SIMPLE') {
  const ruleTier =
    ruleTierOrBool === 'EXPERT'
      ? 'EXPERT'
      : ruleTierOrBool === 'COMPLEX' || ruleTierOrBool === true
      ? 'COMPLEX'
      : 'SIMPLE';

  const targetPort = pick([666, 445, 22]);
  const targetSubnet = pick(DOS_SUBNETS);
  const ruleKind =
    ruleTier === 'EXPERT'
      ? pick(['UDP_SUBNET_HIGH_PORT', 'TCP_OR_UDP_SUBNET_NOT_HTTPS', 'SUBNET_DANGEROUS_PORTS'])
      : ruleTier === 'COMPLEX'
      ? pick(['UDP_HIGH_PORT', 'SUBNET_NOT_HTTPS', 'TCP_SUBNET'])
      : pick(['PORT_MATCH', 'SUBNET_MATCH', 'PROTO_UDP']);

  let ruleText = '';
  if (ruleKind === 'PORT_MATCH') ruleText = `BLOQUEIE todos os pacotes na porta :${targetPort}`;
  else if (ruleKind === 'SUBNET_MATCH') ruleText = `BLOQUEIE todos os IPs da sub-rede ${targetSubnet}.*`;
  else if (ruleKind === 'PROTO_UDP') ruleText = 'BLOQUEIE todos os pacotes de protocolo UDP';
  else if (ruleKind === 'UDP_HIGH_PORT') ruleText = 'BLOQUEIE pacotes UDP com porta > 400';
  else if (ruleKind === 'SUBNET_NOT_HTTPS') ruleText = `BLOQUEIE IPs ${targetSubnet}.* que NÃO usem porta :443`;
  else if (ruleKind === 'TCP_SUBNET') ruleText = `BLOQUEIE pacotes TCP na sub-rede ${targetSubnet}.*`;
  else if (ruleKind === 'UDP_SUBNET_HIGH_PORT') {
    ruleText = `BLOQUEIE pacotes UDP em ${targetSubnet}.* com porta > 400`;
  } else if (ruleKind === 'TCP_OR_UDP_SUBNET_NOT_HTTPS') {
    ruleText = `BLOQUEIE TCP ou UDP em ${targetSubnet}.* EXCETO porta :443`;
  } else {
    ruleText = `BLOQUEIE portas :445 ou :666 na sub-rede ${targetSubnet}.*`;
  }

  const maliciousCount = clamp(Math.floor(count / 2), 2, Math.max(2, count - 2));
  const packets = [];

  for (let i = 0; i < count; i += 1) {
    const isMalicious = i < maliciousCount;
    let subnet = pick(DOS_SUBNETS);
    let proto = pick(DOS_PROTOS);
    let port = pick(DOS_PORTS);
    const otherSubnets = DOS_SUBNETS.filter((s) => s !== targetSubnet);

    if (ruleKind === 'PORT_MATCH') {
      port = isMalicious ? targetPort : pick(DOS_PORTS.filter((p) => p !== targetPort));
    } else if (ruleKind === 'SUBNET_MATCH') {
      subnet = isMalicious ? targetSubnet : pick(otherSubnets);
    } else if (ruleKind === 'PROTO_UDP') {
      proto = isMalicious ? 'UDP' : pick(['TCP', 'TLS']);
    } else if (ruleKind === 'UDP_HIGH_PORT') {
      if (isMalicious) {
        proto = 'UDP';
        port = pick([443, 445, 666, 8080]);
      } else if (Math.random() < 0.5) {
        proto = 'UDP';
        port = pick([22, 80]);
      } else {
        proto = pick(['TCP', 'TLS']);
        port = pick([443, 666, 8080]);
      }
    } else if (ruleKind === 'SUBNET_NOT_HTTPS') {
      if (isMalicious) {
        subnet = targetSubnet;
        port = pick([22, 80, 445, 666, 8080]);
      } else if (Math.random() < 0.5) {
        subnet = targetSubnet;
        port = 443;
      } else {
        subnet = pick(otherSubnets);
        port = pick([80, 443, 666]);
      }
    } else if (ruleKind === 'TCP_SUBNET') {
      if (isMalicious) {
        proto = 'TCP';
        subnet = targetSubnet;
      } else if (Math.random() < 0.5) {
        proto = pick(['UDP', 'TLS']);
        subnet = targetSubnet;
      } else {
        proto = 'TCP';
        subnet = pick(otherSubnets);
      }
    } else if (ruleKind === 'UDP_SUBNET_HIGH_PORT') {
      if (isMalicious) {
        proto = 'UDP';
        subnet = targetSubnet;
        port = pick([443, 445, 666, 8080]);
      } else {
        const trap = i % 3;
        if (trap === 0) {
          proto = 'UDP';
          subnet = targetSubnet;
          port = pick([22, 80]);
        } else if (trap === 1) {
          proto = pick(['TCP', 'TLS']);
          subnet = targetSubnet;
          port = pick([445, 666, 8080]);
        } else {
          proto = 'UDP';
          subnet = pick(otherSubnets);
          port = pick([445, 666, 8080]);
        }
      }
    } else if (ruleKind === 'TCP_OR_UDP_SUBNET_NOT_HTTPS') {
      if (isMalicious) {
        proto = pick(['TCP', 'UDP']);
        subnet = targetSubnet;
        port = pick([22, 80, 445, 666, 8080]);
      } else {
        const trap = i % 3;
        if (trap === 0) {
          proto = pick(['TCP', 'UDP']);
          subnet = targetSubnet;
          port = 443;
        } else if (trap === 1) {
          proto = 'TLS';
          subnet = targetSubnet;
          port = pick([22, 80, 666, 8080]);
        } else {
          proto = pick(['TCP', 'UDP']);
          subnet = pick(otherSubnets);
          port = pick([22, 445, 666]);
        }
      }
    } else {
      // SUBNET_DANGEROUS_PORTS (:445 ou :666 em targetSubnet)
      if (isMalicious) {
        subnet = targetSubnet;
        port = pick([445, 666]);
      } else if (i % 2 === 0) {
        subnet = targetSubnet;
        port = pick([22, 80, 443, 8080]);
      } else {
        subnet = pick(otherSubnets);
        port = pick([445, 666]);
      }
    }

    packets.push({
      id: `pkt_${i + 1}`,
      ip: `${subnet}.${randInt(1, 24)}.${randInt(10, 240)}`,
      port,
      proto,
      isMalicious,
      blocked: false,
    });
  }

  return { ruleText, packets: shuffle(packets) };
}

export function buildTwoAxisPuzzle({
  lockSpec,
  timeDelta = 0,
  wrongPenalty = 1,
  forgivenMistakes = 0,
  firewallLevel = 0,
  forcedMode = null,
  pool = MINIGAME_MODES,
  excludeMode = null,
}) {
  let mode;
  if (forcedMode && MINIGAME_MODES.includes(forcedMode)) {
    mode = forcedMode;
  } else {
    const validPool = Array.isArray(pool) && pool.length > 0 ? pool : MINIGAME_MODES;
    const filtered = excludeMode ? validPool.filter((m) => m !== excludeMode) : validPool;
    mode = pick(filtered.length > 0 ? filtered : validPool);
  }
  const modeSpec = lockSpec[mode];
  const seconds = Math.max(4, modeSpec.baseSeconds + timeDelta);

  const base = {
    mode,
    lockKey: lockSpec.key,
    lockLevel: lockSpec.level,
    lockLabel: lockSpec.label,
    timeDelta,
    wrongPenalty,
    forgivenMistakesLeft: Math.max(0, Number(forgivenMistakes) || 0),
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
      sliderStartPos: SLIDER_START_POS,
      sliderStartedAt: Date.now(),
      lastSliderElapsedMs: -1,
    };
  }
  if (mode === 'WIRE_CUT') {
    return { ...base, ...createWireCutPuzzle(modeSpec.count, modeSpec.ruleTier ?? modeSpec.complexRule) };
  }
  if (mode === 'CIPHER_MATH') {
    return { ...base, round: 1, totalRounds: modeSpec.rounds, ...createCipherMathRound(modeSpec.chips, modeSpec.solutionSize) };
  }
  if (mode === 'PATTERN_GRID') {
    const flashMs = modeSpec.flashMs > 0 ? modeSpec.flashMs + firewallLevel * 200 : 0;
    return { ...base, ...createPatternGridPuzzle(modeSpec.size, modeSpec.cells, flashMs) };
  }
  if (mode === 'HEX_BREACH') {
    return { ...base, ...createHexBreachPuzzle(modeSpec.size, modeSpec.steps) };
  }
  if (mode === 'BIT_MASK') {
    return { ...base, ...createBitMaskPuzzle(modeSpec.bits, modeSpec.op) };
  }
  return { ...base, ...createDosBlockerPuzzle(modeSpec.count, modeSpec.ruleTier ?? modeSpec.complexRule) };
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
  isFrontier = false,
  isReclash = false,
  extraGraceSeconds = 0,
  excludeMode = null,
  config,
  forcedMode = null,
}) {
  const preview = getTwoAxisSiegePreview({
    attackerPower,
    defenderPower,
    hasAssaultDoctrine: hasAssaultDoctrine || hasTacticalTraining,
    defenderHasFortification,
    isFrontier,
    extraGraceSeconds,
    config,
  });
  const effectiveLockSpec = LOCK_SPEC_TABLE[preview.lockKey] || LOCK_SPEC_TABLE.LIGHT;
  const puzzle = buildTwoAxisPuzzle({
    lockSpec: effectiveLockSpec,
    timeDelta: preview.timeDelta,
    wrongPenalty: preview.wrongPenalty,
    forgivenMistakes: preview.forgivenMistakes,
    forcedMode,
    pool: SIEGE_MINIGAME_MODES,
    excludeMode,
  });

  return {
    id: modalId,
    kind: 'TERRITORY_ATTACK',
    siegeId,
    sectorId: sector.id,
    sectorName: sector.name,
    isReclash: Boolean(isReclash),
    ownerChangedDuringSiege: false,
    liveDefenderCodename: defenderCodename,
    liveDefenderPower: defenderPower,
    baseLockLevel: preview.baseLockLevel,
    baseLockLabel: preview.baseLockLabel,
    lockDowngrade: preview.lockDowngrade,
    supremacySteps: preview.supremacySteps,
    title: isReclash
      ? `DESEMPATE // ${sector.name.toUpperCase()}`
      : `INVASÃO // ${sector.name.toUpperCase()}`,
    subtitle: `Trava ${effectiveLockSpec.label} [N${effectiveLockSpec.level} • P${defenderPower}] • Margem ${preview.marginLabel} (${preview.timeDelta >= 0 ? `+${preview.timeDelta}s` : `${preview.timeDelta}s`}) vs ${defenderCodename}`,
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
  excludeMode = null,
  config,
  forcedMode = null,
}) {
  const lockSpec = resolveLockTierByHackerRank({ hackerRank: hackerOffer.rank });
  const preview = getTwoAxisHackerPreview({ hackerRank: hackerOffer.rank, firewallLevel, config });
  const puzzle = buildTwoAxisPuzzle({
    lockSpec,
    timeDelta: preview.timeDelta,
    wrongPenalty: preview.wrongPenalty,
    forgivenMistakes: 0,
    firewallLevel,
    forcedMode,
    pool: HACKER_MINIGAME_MODES,
    excludeMode,
  });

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
    subtitle: `${attackerCodename} • Trava ${lockSpec.label} [N${lockSpec.level}] • ${preview.marginLabel} • Bloquear ${hackerOffer.op.label}`,
    marginLabel: preview.marginLabel,
    lastError: null,
    ...puzzle,
  };
}

// ============================================================================
// AVALIADOR PURO DE RESPOSTAS DE MINIGAME (USADO NO SERVIDOR E NO CLIENTE!)
// ============================================================================

export function evaluateModalAnswer({ modal, value, nowMs = null, strictSliderTiming = false }) {
  if (!modal) return { outcome: 'IGNORED', modal: null };

  const pen = modal.wrongPenalty || 1;
  let solved = false;
  let wrong = false;
  let wrongMsg = `Erro! -${pen}s`;
  let nextModal = { ...modal };

  if (modal.mode === 'SEQUENCE') {
    if (value === modal.nextExpected) {
      if (value >= modal.nodes.length) solved = true;
      else nextModal = { ...modal, nextExpected: modal.nextExpected + 1, lastError: null };
    } else {
      wrong = true;
      wrongMsg = `Esperado ${modal.nextExpected}! -${pen}s`;
    }
  } else if (modal.mode === 'CHAIN') {
    if (value === modal.sequence[modal.currentIndex]) {
      if (modal.currentIndex + 1 >= modal.sequence.length) solved = true;
      else nextModal = { ...modal, currentIndex: modal.currentIndex + 1, lastError: null };
    } else {
      wrong = true;
      wrongMsg = `Esperado ${modal.sequence[modal.currentIndex]}! -${pen}s`;
    }
  } else if (modal.mode === 'HEX') {
    const picked = modal.options.find((o) => o.id === value);
    if (!picked) return { outcome: 'IGNORED', modal };
    if (picked.isIntruder) {
      if ((modal.round || 1) >= (modal.totalRounds || 1)) solved = true;
      else nextModal = { ...modal, round: (modal.round || 1) + 1, ...createHexRound(modal.optionCount, modal.hardHex), lastError: null };
    } else {
      wrong = true;
      wrongMsg = `Código errado! -${pen}s`;
    }
  } else if (modal.mode === 'CODEMATCH') {
    if (value === modal.targetCode) {
      if ((modal.round || 1) >= (modal.totalRounds || 1)) solved = true;
      else nextModal = { ...modal, round: (modal.round || 1) + 1, ...createCodeMatchRound(modal.gridSize, modal.similarity), lastError: null };
    } else {
      wrong = true;
      wrongMsg = `Assinatura incorreta! -${pen}s`;
    }
  } else if (modal.mode === 'SLIDER_SYNC') {
    let pos = NaN;
    let validTiming = true;
    let nextLastElapsed = modal.lastSliderElapsedMs ?? -1;

    if (typeof value === 'object' && value !== null && typeof value.elapsedMs === 'number') {
      const elapsedMs = Math.round(value.elapsedMs);
      const serverElapsedCap =
        typeof modal.sliderStartedAt === 'number' && typeof nowMs === 'number'
          ? Math.max(0, nowMs - modal.sliderStartedAt) + 1800
          : Infinity;
      const monotonicOk = elapsedMs >= 0 && elapsedMs > nextLastElapsed && elapsedMs <= serverElapsedCap;
      if (!monotonicOk) {
        validTiming = false;
      } else {
        const expectedPos = computeSliderPosition({
          elapsedMs,
          speed: modal.speed || 85,
          startPos: modal.sliderStartPos ?? SLIDER_START_POS,
        });
        if (typeof value.pos === 'number' && Math.abs(value.pos - expectedPos) > 6) {
          validTiming = false;
        } else {
          pos = expectedPos;
          nextLastElapsed = elapsedMs;
        }
      }
    } else if (!strictSliderTiming && typeof value === 'number') {
      pos = Number(value);
    } else {
      validTiming = false;
    }

    const hit = validTiming && Number.isFinite(pos) && pos >= modal.zoneStart - 1.5 && pos <= modal.zoneStart + modal.zoneWidth + 1.5;
    if (hit) {
      const locksDone = modal.locksDone + 1;
      if (locksDone >= modal.locksTarget) solved = true;
      else {
        nextModal = {
          ...modal,
          locksDone,
          zoneStart: createSliderZone(modal.zoneWidth, modal.zoneStart),
          lastSliderElapsedMs: nextLastElapsed,
          lastError: null,
        };
      }
    } else {
      wrong = true;
      wrongMsg = validTiming ? `Fora da faixa! -${pen}s` : `Sincronia inválida! -${pen}s`;
    }
  } else if (modal.mode === 'WIRE_CUT') {
    const wire = modal.wires.find((w) => w.id === value);
    if (!wire || wire.cut) return { outcome: 'IGNORED', modal };
    if (!wire.shouldCut) {
      wrong = true;
      wrongMsg = `Cabo errado (${wire.colorLabel} ${wire.volt}V)! -${pen}s`;
    } else {
      const nextWires = modal.wires.map((w) => (w.id === value ? { ...w, cut: true } : w));
      if (nextWires.every((w) => !w.shouldCut || w.cut)) solved = true;
      else nextModal = { ...modal, wires: nextWires, lastError: null };
    }
  } else if (modal.mode === 'CIPHER_MATH') {
    const chip = modal.chips.find((c) => c.id === value);
    if (!chip) return { outcome: 'IGNORED', modal };
    const exists = modal.selectedIds.includes(value);
    const nextSel = exists ? modal.selectedIds.filter((id) => id !== value) : [...modal.selectedIds, value];
    const sum = modal.chips.filter((c) => nextSel.includes(c.id)).reduce((a, b) => a + b.value, 0);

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
      const leftSec = Math.max(1, modal.remainingSeconds - 1);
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
  } else if (modal.mode === 'HEX_BREACH') {
    const cell = modal.cells.find((c) => c.id === value);
    if (!cell || modal.usedCellIds.includes(cell.id)) return { outcome: 'IGNORED', modal };
    const onActiveLine = modal.axis === 'ROW' ? cell.row === modal.activeLine : cell.col === modal.activeLine;
    if (!onActiveLine) return { outcome: 'IGNORED', modal };

    const expected = modal.targetSequence[modal.stepIndex];
    if (cell.code === expected) {
      const nextStep = modal.stepIndex + 1;
      if (nextStep >= modal.targetSequence.length) {
        solved = true;
      } else {
        const nextAxis = modal.axis === 'ROW' ? 'COL' : 'ROW';
        const nextLine = nextAxis === 'COL' ? cell.col : cell.row;
        nextModal = {
          ...modal,
          stepIndex: nextStep,
          axis: nextAxis,
          activeLine: nextLine,
          usedCellIds: [...modal.usedCellIds, cell.id],
          lastError: null,
        };
      }
    } else {
      wrong = true;
      wrongMsg = `Byte ${cell.code} inválido! Esperado ${expected}. -${pen}s`;
    }
  } else if (modal.mode === 'BIT_MASK') {
    if (value === '__SUBMIT__') {
      let mismatch = 0;
      for (let i = 0; i < modal.targetBits.length; i += 1) {
        if (modal.userBits[i] !== modal.targetBits[i]) mismatch += 1;
      }
      if (mismatch === 0) {
        solved = true;
      } else {
        wrong = true;
        wrongMsg = `${mismatch} bit${mismatch > 1 ? 's' : ''} incorreto${mismatch > 1 ? 's' : ''}! -${pen}s`;
      }
    } else {
      const idx = Number(value);
      if (!Number.isInteger(idx) || idx < 0 || idx >= modal.bits) return { outcome: 'IGNORED', modal };
      const nextBits = modal.userBits.map((b, i) => (i === idx ? (b === 1 ? 0 : 1) : b));
      nextModal = { ...modal, userBits: nextBits, lastError: null };
    }
  } else if (modal.mode === 'DOS_BLOCKER') {
    const pkt = modal.packets.find((p) => p.id === value);
    if (!pkt || pkt.blocked) return { outcome: 'IGNORED', modal };
    if (!pkt.isMalicious) {
      wrong = true;
      wrongMsg = `Tráfego legítimo (${pkt.ip}:${pkt.port})! -${pen}s`;
    } else {
      const nextPackets = modal.packets.map((p) => (p.id === value ? { ...p, blocked: true } : p));
      if (nextPackets.every((p) => !p.isMalicious || p.blocked)) solved = true;
      else nextModal = { ...modal, packets: nextPackets, lastError: null };
    }
  }

  if (wrong) {
    if ((nextModal.forgivenMistakesLeft || 0) > 0) {
      return {
        outcome: 'CONTINUE',
        modal: {
          ...nextModal,
          forgivenMistakesLeft: nextModal.forgivenMistakesLeft - 1,
          lastError: 'Erro absorvido pela vantagem de poder (0s)!',
        },
      };
    }
    const left = nextModal.remainingSeconds - pen;
    if (left <= 0) return { outcome: 'FAILED', modal: { ...nextModal, remainingSeconds: 0 } };
    return { outcome: 'CONTINUE', modal: { ...nextModal, remainingSeconds: left, lastError: wrongMsg } };
  }

  return solved ? { outcome: 'SOLVED', modal: nextModal } : { outcome: 'CONTINUE', modal: nextModal };
}
