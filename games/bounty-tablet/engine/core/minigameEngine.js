import { pick, shuffle, clamp, randInt } from '../utils.js';
import { getRatioModifier } from './selectors.js';

export const MINIGAME_MODES = [
  'SEQUENCE',
  'CHAIN',
  'HEX',
  'CODEMATCH',
  'SLIDER_SYNC',
  'WIRE_CUT',
  'CIPHER_MATH',
  'PATTERN_GRID',
  'HEX_BREACH',   // Estilo WTTG2 NodeHexer: protocolo de matriz Hex (Linha <-> Coluna)
  'BIT_MASK',     // Estilo WTTG Kernel: registrador binário (DEC->BIN e XOR bit-a-bit)
  'DOS_BLOCKER',  // Estilo WTTG DosBlocker: firewall de pacotes IP/Porta/Protocolo
];

const CMD_TOKENS = ['A1', 'B4', 'C9', 'D2'];

const HEX_PAIRS_EASY = [
  ['A4-F9', 'X7-B2'], ['B7-C2', 'K9-M4'], ['D1-8E', 'Z3-5A'],
  ['F3-9A', 'C6-2D'], ['7E-2C', '4B-8K'],
];
const HEX_PAIRS_HARD = [
  ['A4-F9', 'A4-E9'], ['B7-C2', 'B7-G2'], ['D1-8E', 'D1-8F'],
  ['F3-9A', 'F3-6A'], ['C8-4B', 'C8-4D'], ['7E-2C', '7F-2C'],
  ['9A-4F', '9A-4E'], ['3B-7D', '3D-7D'], ['E2-5C', 'E2-6C'],
];

const WIRE_COLORS = [
  { key: 'RED',   label: 'VERMELHO', hex: '#de5246' },
  { key: 'AMBER', label: 'ÂMBAR',    hex: '#eab042' },
  { key: 'CYAN',  label: 'CIANO',    hex: '#53b0be' },
  { key: 'BONE',  label: 'BRANCO',   hex: '#d8d2c4' },
];

// Pool de 24 bytes únicos garante 100% de células distintas em matrizes 3x3 e 4x4 (zero ambiguidade!)
const BREACH_HEX_POOL = [
  '1C', '55', '7A', '9F', 'BD', 'E9', '3E', 'A4',
  'C0', '2F', '8B', 'D4', '6E', 'F1', '4C', '0A',
  'B7', '92', 'E3', '19', '68', '4F', 'A1', 'D8',
];

const DOS_SUBNETS = ['10.0', '192.168', '172.16'];
const DOS_PROTOS = ['TCP', 'UDP', 'TLS'];
const DOS_PORTS = [22, 80, 443, 445, 666, 8080];

// EIXO A: Complexidade da Trava (11 minigames codificados equalizados entre LIGHT..ARMORED)
const LOCK_SPEC_TABLE = {
  LIGHT: {
    key: 'LIGHT',
    level: 1,
    label: 'Leve',
    SEQUENCE:     { count: 3, baseSeconds: 7 },
    CHAIN:        { count: 3, baseSeconds: 7 },
    HEX:          { options: 4, rounds: 1, hard: false, baseSeconds: 7 },
    CODEMATCH:    { grid: 4, rounds: 1, similarity: 0.25, baseSeconds: 7 },
    SLIDER_SYNC:  { locks: 1, zoneWidth: 32, speed: 66, baseSeconds: 7 },
    WIRE_CUT:     { count: 4, complexRule: false, baseSeconds: 8 },
    CIPHER_MATH:  { chips: 4, solutionSize: 2, rounds: 1, baseSeconds: 8 },
    PATTERN_GRID: { size: 3, cells: 3, flashMs: 0, baseSeconds: 7 },
    HEX_BREACH:   { size: 3, steps: 2, baseSeconds: 8 },
    BIT_MASK:     { bits: 4, op: 'DEC', baseSeconds: 9 },
    DOS_BLOCKER:  { count: 5, complexRule: false, baseSeconds: 9 },
  },
  MEDIUM: {
    key: 'MEDIUM',
    level: 2,
    label: 'Média',
    SEQUENCE:     { count: 5, baseSeconds: 8 },
    CHAIN:        { count: 5, baseSeconds: 8 },
    HEX:          { options: 6, rounds: 2, hard: false, baseSeconds: 9 },
    CODEMATCH:    { grid: 6, rounds: 1, similarity: 0.42, baseSeconds: 8 },
    SLIDER_SYNC:  { locks: 2, zoneWidth: 24, speed: 84, baseSeconds: 10 },
    WIRE_CUT:     { count: 5, complexRule: false, baseSeconds: 10 },
    CIPHER_MATH:  { chips: 6, solutionSize: 2, rounds: 1, baseSeconds: 10 },
    PATTERN_GRID: { size: 3, cells: 4, flashMs: 1600, baseSeconds: 10 },
    HEX_BREACH:   { size: 3, steps: 3, baseSeconds: 10 },
    BIT_MASK:     { bits: 5, op: 'DEC', baseSeconds: 11 },
    DOS_BLOCKER:  { count: 6, complexRule: false, baseSeconds: 10 },
  },
  HEAVY: {
    key: 'HEAVY',
    level: 3,
    label: 'Pesada',
    SEQUENCE:     { count: 7, baseSeconds: 9 },
    CHAIN:        { count: 7, baseSeconds: 9 },
    HEX:          { options: 6, rounds: 2, hard: true, baseSeconds: 11 },
    CODEMATCH:    { grid: 9, rounds: 2, similarity: 0.62, baseSeconds: 11 },
    SLIDER_SYNC:  { locks: 2, zoneWidth: 18, speed: 102, baseSeconds: 11 },
    WIRE_CUT:     { count: 7, complexRule: true, baseSeconds: 12 },
    CIPHER_MATH:  { chips: 8, solutionSize: 3, rounds: 2, baseSeconds: 14 },
    PATTERN_GRID: { size: 3, cells: 5, flashMs: 1450, baseSeconds: 11 },
    HEX_BREACH:   { size: 4, steps: 3, baseSeconds: 12 },
    BIT_MASK:     { bits: 5, op: 'XOR', baseSeconds: 12 },
    DOS_BLOCKER:  { count: 7, complexRule: true, baseSeconds: 12 },
  },
  ARMORED: {
    key: 'ARMORED',
    level: 4,
    label: 'Blindada',
    SEQUENCE:     { count: 9, baseSeconds: 10 },
    CHAIN:        { count: 9, baseSeconds: 10 },
    HEX:          { options: 8, rounds: 3, hard: true, baseSeconds: 13 },
    CODEMATCH:    { grid: 12, rounds: 2, similarity: 0.72, baseSeconds: 13 },
    SLIDER_SYNC:  { locks: 3, zoneWidth: 14, speed: 116, baseSeconds: 13 },
    WIRE_CUT:     { count: 8, complexRule: true, baseSeconds: 14 },
    CIPHER_MATH:  { chips: 9, solutionSize: 3, rounds: 2, baseSeconds: 17 },
    PATTERN_GRID: { size: 4, cells: 6, flashMs: 1600, baseSeconds: 14 },
    HEX_BREACH:   { size: 4, steps: 4, baseSeconds: 14 },
    BIT_MASK:     { bits: 6, op: 'XOR', baseSeconds: 14 },
    DOS_BLOCKER:  { count: 8, complexRule: true, baseSeconds: 14 },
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
// GERADORES DE RODADAS DOS 11 MODOS CODIFICADOS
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

// 9. HEX_BREACH (estilo WTTG2 NodeHexer): matriz 3x3 ou 4x4 com bytes 100% únicos e trilha Linha<->Coluna garantida!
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

// 10. BIT_MASK (estilo WTTG Kernel Bitwise): DEC->BIN (LIGHT/MEDIUM) ou XOR bit-a-bit (HEAVY/ARMORED)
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

  // XOR entre dois pacotes binários de N bits (garante pelo menos 2 bits ligados na resposta)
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

// 11. DOS_BLOCKER (estilo WTTG DosBlocker): filtro de pacotes IP / Porta / Protocolo por regra do Kernel
export function createDosBlockerPuzzle(count = 6, complexRule = false) {
  const targetPort = pick([666, 445, 22]);
  const targetSubnet = pick(DOS_SUBNETS);
  const ruleKind = complexRule
    ? pick(['UDP_HIGH_PORT', 'SUBNET_NOT_HTTPS', 'TCP_SUBNET'])
    : pick(['PORT_MATCH', 'SUBNET_MATCH', 'PROTO_UDP']);

  let ruleText = '';
  if (ruleKind === 'PORT_MATCH') ruleText = `BLOQUEIE todos os pacotes na porta :${targetPort}`;
  else if (ruleKind === 'SUBNET_MATCH') ruleText = `BLOQUEIE todos os IPs da sub-rede ${targetSubnet}.*`;
  else if (ruleKind === 'PROTO_UDP') ruleText = 'BLOQUEIE todos os pacotes de protocolo UDP';
  else if (ruleKind === 'UDP_HIGH_PORT') ruleText = 'BLOQUEIE pacotes UDP com porta > 400';
  else if (ruleKind === 'SUBNET_NOT_HTTPS') ruleText = `BLOQUEIE IPs ${targetSubnet}.* que NÃO usem porta :443`;
  else ruleText = `BLOQUEIE pacotes TCP na sub-rede ${targetSubnet}.*`;

  const maliciousCount = clamp(Math.floor(count / 2), 2, Math.max(2, count - 2));
  const packets = [];

  for (let i = 0; i < count; i += 1) {
    const isMalicious = i < maliciousCount;
    let subnet = pick(DOS_SUBNETS);
    let proto = pick(DOS_PROTOS);
    let port = pick(DOS_PORTS);

    if (ruleKind === 'PORT_MATCH') {
      port = isMalicious ? targetPort : pick(DOS_PORTS.filter((p) => p !== targetPort));
    } else if (ruleKind === 'SUBNET_MATCH') {
      subnet = isMalicious ? targetSubnet : pick(DOS_SUBNETS.filter((s) => s !== targetSubnet));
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
        subnet = pick(DOS_SUBNETS.filter((s) => s !== targetSubnet));
        port = pick([80, 443, 666]);
      }
    } else if (isMalicious) {
      proto = 'TCP';
      subnet = targetSubnet;
    } else if (Math.random() < 0.5) {
      proto = pick(['UDP', 'TLS']);
      subnet = targetSubnet;
    } else {
      proto = 'TCP';
      subnet = pick(DOS_SUBNETS.filter((s) => s !== targetSubnet));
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
  firewallLevel = 0,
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
    const flashMs = modeSpec.flashMs > 0 ? modeSpec.flashMs + firewallLevel * 350 : 0;
    return { ...base, ...createPatternGridPuzzle(modeSpec.size, modeSpec.cells, flashMs) };
  }
  if (mode === 'HEX_BREACH') {
    return { ...base, ...createHexBreachPuzzle(modeSpec.size, modeSpec.steps) };
  }
  if (mode === 'BIT_MASK') {
    return { ...base, ...createBitMaskPuzzle(modeSpec.bits, modeSpec.op) };
  }
  return { ...base, ...createDosBlockerPuzzle(modeSpec.count, modeSpec.complexRule) };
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

  return {
    id: modalId,
    kind: 'TERRITORY_ATTACK',
    siegeId,
    sectorId: sector.id,
    sectorName: sector.name,
    title: `INVASÃO // ${sector.name.toUpperCase()}`,
    subtitle: `Trava ${lockSpec.label} [P${defenderPower}] • Margem ${preview.marginLabel} (${preview.timeDelta >= 0 ? `+${preview.timeDelta}s` : `${preview.timeDelta}s`}) vs ${defenderCodename}`,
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
    firewallLevel,
    forcedMode,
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
    subtitle: `${attackerCodename} • Trava ${lockSpec.label} • ${preview.marginLabel} • Bloquear ${hackerOffer.op.label}`,
    marginLabel: preview.marginLabel,
    lastError: null,
    ...puzzle,
  };
}

// ============================================================================
// AVALIADOR PURO DE RESPOSTAS DE MINIGAME (USADO NO SERVIDOR E NO CLIENTE!)
// ============================================================================

export function evaluateModalAnswer({ modal, value }) {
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
      wrongMsg = `Byte normal! Encontre o diferente. -${pen}s`;
    }
  } else if (modal.mode === 'CODEMATCH') {
    if (value === modal.targetCode) {
      if ((modal.round || 1) >= (modal.totalRounds || 1)) solved = true;
      else nextModal = { ...modal, round: (modal.round || 1) + 1, ...createCodeMatchRound(modal.gridSize, modal.similarity), lastError: null };
    } else {
      wrong = true;
      wrongMsg = `Assinatura errada! Alvo: ${modal.targetCode}. -${pen}s`;
    }
  } else if (modal.mode === 'SLIDER_SYNC') {
    const pos = Number(value);
    const inside = pos >= modal.zoneStart && pos <= modal.zoneStart + modal.zoneWidth;
    if (inside) {
      const done = modal.locksDone + 1;
      if (done >= modal.locksTarget) solved = true;
      else nextModal = { ...modal, locksDone: done, zoneStart: createSliderZone(modal.zoneWidth, modal.zoneStart), lastError: null };
    } else {
      wrong = true;
      wrongMsg = `Fora da janela de sincronia! -${pen}s`;
    }
  } else if (modal.mode === 'WIRE_CUT') {
    const wire = modal.wires.find((w) => w.id === value);
    if (!wire || wire.cut) return { outcome: 'IGNORED', modal };
    if (!wire.shouldCut) {
      wrong = true;
      wrongMsg = `Cabo errado (${wire.slot})! -${pen}s`;
    } else {
      const updatedWires = modal.wires.map((w) => (w.id === value ? { ...w, cut: true } : w));
      if (updatedWires.every((w) => !w.shouldCut || w.cut)) solved = true;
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
    const left = nextModal.remainingSeconds - pen;
    if (left <= 0) return { outcome: 'FAILED', modal: { ...nextModal, remainingSeconds: 0 } };
    return { outcome: 'CONTINUE', modal: { ...nextModal, remainingSeconds: left, lastError: wrongMsg } };
  }

  return solved ? { outcome: 'SOLVED', modal: nextModal } : { outcome: 'CONTINUE', modal: nextModal };
}
