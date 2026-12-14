/**
 * X64Disassembler.js
 * Disassembler x86-64 (AMD64) em JavaScript puro, focado no conjunto real de instruções
 * gerado pelo MSVC / Clang em builds Unity IL2CPP para Windows 64-bit.
 *
 * Suporta:
 * - Prefixos REX (W/R/X/B), Operand-Size (0x66), SSE/SSE2 (0xF2/0xF3) e VEX (0xC4/0xC5).
 * - Decodificação completa de ModR/M, SIB, disp8, disp32 e endereçamento RIP-relativo.
 * - Fluxo de controle (CALL, JMP, Jcc curto/longo, RET, CMOVcc, SETcc).
 * - Aritmética inteira e ponto flutuante escalar (MOVSS/SD, ADDSS/SD, SUBSS/SD, MULSS/SD, DIVSS/SD, UCOMISS/SD).
 */

const REG64 = ['rax', 'rcx', 'rdx', 'rbx', 'rsp', 'rbp', 'rsi', 'rdi', 'r8', 'r9', 'r10', 'r11', 'r12', 'r13', 'r14', 'r15'];
const REG32 = ['eax', 'ecx', 'edx', 'ebx', 'esp', 'ebp', 'esi', 'edi', 'r8d', 'r9d', 'r10d', 'r11d', 'r12d', 'r13d', 'r14d', 'r15d'];
const REG16 = ['ax', 'cx', 'dx', 'bx', 'sp', 'bp', 'si', 'di', 'r8w', 'r9w', 'r10w', 'r11w', 'r12w', 'r13w', 'r14w', 'r15w'];
const REG8_REX = ['al', 'cl', 'dl', 'bl', 'spl', 'bpl', 'sil', 'dil', 'r8b', 'r9b', 'r10b', 'r11b', 'r12b', 'r13b', 'r14b', 'r15b'];
const REG8_NOREX = ['al', 'cl', 'dl', 'bl', 'ah', 'ch', 'dh', 'bh'];
const XMM = Array.from({ length: 16 }, (_, i) => `xmm${i}`);

const JCC_NAMES = [
  'jo', 'jno', 'jb', 'jae', 'je', 'jne', 'jbe', 'ja',
  'js', 'jns', 'jp', 'jnp', 'jl', 'jge', 'jle', 'jg'
];

const SETCC_NAMES = [
  'seto', 'setno', 'setb', 'setae', 'sete', 'setne', 'setbe', 'seta',
  'sets', 'setns', 'setp', 'setnp', 'setl', 'setge', 'setle', 'setg'
];

const CMOVCC_NAMES = [
  'cmovo', 'cmovno', 'cmovb', 'cmovae', 'cmove', 'cmovne', 'cmovbe', 'cmova',
  'cmovs', 'cmovns', 'cmovp', 'cmovnp', 'cmovl', 'cmovge', 'cmovle', 'cmovg'
];

const ALU_OPS = ['add', 'or', 'adc', 'sbb', 'and', 'sub', 'xor', 'cmp'];
const SHIFT_OPS = ['rol', 'ror', 'rcl', 'rcr', 'shl', 'shr', 'sal', 'sar'];

export function disassembleX64(bytes, startRva, imageBase = 0x180000000n, stopOnPadding = true) {
  const instructions = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;

  while (pos < bytes.length) {
    // Se detectar padding de alinhamento (dois ou mais 0xCC seguidos após o início), encerra
    if (stopOnPadding && pos > 0 && bytes[pos] === 0xCC && (pos + 1 >= bytes.length || bytes[pos + 1] === 0xCC)) {
      break;
    }

    const insn = decodeOne(bytes, view, pos, startRva + pos, imageBase);
    instructions.push(insn);
    pos += insn.length;

    // Limite de segurança contra loops em funções gigantes
    if (instructions.length >= 1500) break;
  }

  return instructions;
}

function getRegName(index, size, hasRex) {
  const i = index & 15;
  if (size === 128) return XMM[i];
  if (size === 64) return REG64[i];
  if (size === 32) return REG32[i];
  if (size === 16) return REG16[i];
  if (size === 8) return hasRex ? REG8_REX[i] : REG8_NOREX[i & 7];
  return REG64[i];
}

function readInt8(view, off) {
  return off < view.byteLength ? view.getInt8(off) : 0;
}

function readInt16(view, off) {
  return off + 2 <= view.byteLength ? view.getInt16(off, true) : 0;
}

function readInt32(view, off) {
  return off + 4 <= view.byteLength ? view.getInt32(off, true) : 0;
}

function readUInt32(view, off) {
  return off + 4 <= view.byteLength ? view.getUint32(off, true) : 0;
}

function readBigUInt64(view, off) {
  return off + 8 <= view.byteLength ? view.getBigUint64(off, true) : 0n;
}

function formatSignedHex(val) {
  if (val < 0) return `-0x${(-val).toString(16)}`;
  return `0x${val.toString(16)}`;
}

function formatOp(op) {
  if (!op) return '';
  if (op.type === 'reg') return op.reg;
  if (op.type === 'imm') return op.value < 0 ? `-0x${(-op.value).toString(16)}` : `0x${op.value.toString(16)}`;
  if (op.type === 'imm64') return `0x${op.value.toString(16)}`;
  if (op.type === 'rel') return `0x${op.targetRva.toString(16)}`;
  if (op.type === 'mem') {
    const sizePrefix =
      op.size === 8 ? 'byte ptr ' :
      op.size === 16 ? 'word ptr ' :
      op.size === 32 ? 'dword ptr ' :
      op.size === 64 ? 'qword ptr ' :
      op.size === 128 ? 'xmmword ptr ' : '';

    if (op.isRipRelative) {
      return `${sizePrefix}[rip ${op.disp >= 0 ? '+' : '-'} 0x${Math.abs(op.disp).toString(16)}]`;
    }

    const parts = [];
    if (op.base) parts.push(op.base);
    if (op.index) parts.push(op.scale > 1 ? `${op.index}*${op.scale}` : op.index);
    if (op.disp !== 0 || parts.length === 0) {
      if (parts.length === 0) {
        parts.push(`0x${(op.disp >>> 0).toString(16)}`);
      } else if (op.disp > 0) {
        parts.push(`+ 0x${op.disp.toString(16)}`);
      } else {
        parts.push(`- 0x${(-op.disp).toString(16)}`);
      }
    }
    return `${sizePrefix}[${parts.join(' ').replace(/\s+\+/g, ' +').replace(/\s+-/g, ' -')}]`;
  }
  return '';
}

function decodeModRM(bytes, view, cursor, rex, rmSize, regSize, isXmmReg = false, isXmmRm = false) {
  if (cursor >= bytes.length) {
    return { cursor, regOp: { type: 'reg', reg: 'rax', size: 64 }, rmOp: { type: 'reg', reg: 'rax', size: 64 }, regField: 0 };
  }

  const modrm = bytes[cursor++];
  const mod = (modrm >>> 6) & 3;
  const regRaw = (modrm >>> 3) & 7;
  const rmRaw = modrm & 7;

  const regIdx = regRaw | (rex.r ? 8 : 0);
  const rmIdx = rmRaw | (rex.b ? 8 : 0);

  const regOp = {
    type: 'reg',
    reg: isXmmReg ? XMM[regIdx] : getRegName(regIdx, regSize, rex.present),
    size: isXmmReg ? 128 : regSize
  };

  if (mod === 3) {
    const rmOp = {
      type: 'reg',
      reg: isXmmRm ? XMM[rmIdx] : getRegName(rmIdx, rmSize, rex.present),
      size: isXmmRm ? 128 : rmSize
    };
    return { cursor, regOp, rmOp, regField: regRaw };
  }

  let base = null;
  let index = null;
  let scale = 1;
  let disp = 0;
  let isRipRelative = false;

  if (rmRaw === 4) {
    // SIB byte
    const sib = cursor < bytes.length ? bytes[cursor++] : 0;
    scale = 1 << ((sib >>> 6) & 3);
    const indexIdx = ((sib >>> 3) & 7) | (rex.x ? 8 : 0);
    const baseRaw = sib & 7;
    const baseIdx = baseRaw | (rex.b ? 8 : 0);

    if (indexIdx !== 4) {
      index = REG64[indexIdx];
    }
    if (baseRaw === 5 && mod === 0) {
      disp = readInt32(view, cursor);
      cursor += 4;
    } else {
      base = REG64[baseIdx];
    }
  } else if (mod === 0 && rmRaw === 5) {
    // RIP-relative addressing
    isRipRelative = true;
    base = 'rip';
    disp = readInt32(view, cursor);
    cursor += 4;
  } else {
    base = REG64[rmIdx];
  }

  if (mod === 1) {
    disp = readInt8(view, cursor);
    cursor += 1;
  } else if (mod === 2) {
    disp = readInt32(view, cursor);
    cursor += 4;
  }

  const rmOp = {
    type: 'mem',
    size: rmSize,
    base,
    index,
    scale,
    disp,
    isRipRelative,
    ripTargetRva: null // preenchido depois que soubermos o tamanho total da instrução
  };

  return { cursor, regOp, rmOp, regField: regRaw };
}

function finalizeInsn(bytes, startPos, endPos, rva, imageBase, mnemonic, ops, meta = {}) {
  const length = Math.max(1, Math.min(endPos - startPos, bytes.length - startPos));
  const nextRva = rva + length;

  // Resolve endereços RIP-relativos agora que conhecemos o próximo RIP exato
  for (const op of ops) {
    if (op && op.type === 'mem' && op.isRipRelative) {
      op.ripTargetRva = nextRva + op.disp;
    }
  }

  const hex = [];
  for (let i = 0; i < length; i++) {
    hex.push(bytes[startPos + i].toString(16).toUpperCase().padStart(2, '0'));
  }

  const opStr = ops.map(formatOp).filter(Boolean).join(', ');
  return {
    offset: startPos,
    rva,
    va: imageBase + BigInt(rva),
    length,
    bytesHex: hex.join(' '),
    mnemonic,
    opStr,
    ops,
    targetRva: meta.targetRva ?? null,
    isCall: Boolean(meta.isCall),
    isJump: Boolean(meta.isJump),
    isCondJump: Boolean(meta.isCondJump),
    isRet: Boolean(meta.isRet),
    cond: meta.cond || null
  };
}

function decodeOne(bytes, view, startPos, rva, imageBase) {
  let cursor = startPos;
  let has66 = false;
  let hasF2 = false;
  let hasF3 = false;
  let hasLock = false;
  const rex = { present: false, w: false, r: false, x: false, b: false };

  // 1. Prefixos legados
  while (cursor < bytes.length) {
    const b = bytes[cursor];
    if (b === 0x66) { has66 = true; cursor++; }
    else if (b === 0xF2) { hasF2 = true; cursor++; }
    else if (b === 0xF3) { hasF3 = true; cursor++; }
    else if (b === 0xF0) { hasLock = true; cursor++; }
    else if (b === 0x2E || b === 0x3E || b === 0x26 || b === 0x36 || b === 0x64 || b === 0x65 || b === 0x67) {
      cursor++;
    } else {
      break;
    }
  }

  // 2. Prefixo REX (0x40 - 0x4F)
  if (cursor < bytes.length && (bytes[cursor] & 0xF0) === 0x40) {
    const r = bytes[cursor++];
    rex.present = true;
    rex.w = (r & 8) !== 0;
    rex.r = (r & 4) !== 0;
    rex.x = (r & 2) !== 0;
    rex.b = (r & 1) !== 0;
  }

  if (cursor >= bytes.length) {
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'db', [{ type: 'imm', value: bytes[startPos] }]);
  }

  const op = bytes[cursor++];
  const opSize = rex.w ? 64 : (has66 ? 16 : 32);

  // --- VEX (AVX) 2-byte (0xC5) / 3-byte (0xC4) ---
  if (!rex.present && (op === 0xC5 || op === 0xC4)) {
    return decodeVex(bytes, view, startPos, cursor - 1, rva, imageBase);
  }

  // --- Instruções de 1 byte simples ---
  if (op === 0x90) return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'nop', []);
  if (op === 0xCC) return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'int3', []);
  if (op === 0xC3) return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'ret', [], { isRet: true });
  if (op === 0xC2) {
    const imm = readInt16(view, cursor);
    cursor += 2;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'ret', [{ type: 'imm', value: imm }], { isRet: true });
  }
  if (op === 0x99) return finalizeInsn(bytes, startPos, cursor, rva, imageBase, rex.w ? 'cqo' : 'cdq', []);
  if (op === 0x98) return finalizeInsn(bytes, startPos, cursor, rva, imageBase, rex.w ? 'cdqe' : 'cwde', []);
  if (op === 0xC9) return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'leave', []);

  // PUSH / POP r64 (0x50..0x5F)
  if (op >= 0x50 && op <= 0x57) {
    const reg = REG64[(op - 0x50) | (rex.b ? 8 : 0)];
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'push', [{ type: 'reg', reg, size: 64 }]);
  }
  if (op >= 0x58 && op <= 0x5F) {
    const reg = REG64[(op - 0x58) | (rex.b ? 8 : 0)];
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'pop', [{ type: 'reg', reg, size: 64 }]);
  }

  // PUSH imm8 / imm32
  if (op === 0x6A) {
    const imm = readInt8(view, cursor);
    cursor += 1;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'push', [{ type: 'imm', value: imm }]);
  }
  if (op === 0x68) {
    const imm = readInt32(view, cursor);
    cursor += 4;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'push', [{ type: 'imm', value: imm }]);
  }

  // CALL rel32 (0xE8) e JMP rel32 (0xE9) / rel8 (0xEB)
  if (op === 0xE8) {
    const rel = readInt32(view, cursor);
    cursor += 4;
    const targetRva = rva + (cursor - startPos) + rel;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'call', [{ type: 'rel', targetRva }], {
      isCall: true,
      targetRva
    });
  }
  if (op === 0xE9) {
    const rel = readInt32(view, cursor);
    cursor += 4;
    const targetRva = rva + (cursor - startPos) + rel;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'jmp', [{ type: 'rel', targetRva }], {
      isJump: true,
      targetRva
    });
  }
  if (op === 0xEB) {
    const rel = readInt8(view, cursor);
    cursor += 1;
    const targetRva = rva + (cursor - startPos) + rel;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'jmp', [{ type: 'rel', targetRva }], {
      isJump: true,
      targetRva
    });
  }

  // Jcc rel8 (0x70..0x7F)
  if (op >= 0x70 && op <= 0x7F) {
    const rel = readInt8(view, cursor);
    cursor += 1;
    const targetRva = rva + (cursor - startPos) + rel;
    const cond = JCC_NAMES[op - 0x70];
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, cond, [{ type: 'rel', targetRva }], {
      isCondJump: true,
      targetRva,
      cond
    });
  }

  // MOV reg, imm (0xB0..0xBF)
  if (op >= 0xB0 && op <= 0xB7) {
    const regIdx = (op - 0xB0) | (rex.b ? 8 : 0);
    const imm = bytes[cursor++] ?? 0;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'mov', [
      { type: 'reg', reg: getRegName(regIdx, 8, rex.present), size: 8 },
      { type: 'imm', value: imm }
    ]);
  }
  if (op >= 0xB8 && op <= 0xBF) {
    const regIdx = (op - 0xB8) | (rex.b ? 8 : 0);
    if (rex.w) {
      const imm64 = readBigUInt64(view, cursor);
      cursor += 8;
      return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'mov', [
        { type: 'reg', reg: REG64[regIdx], size: 64 },
        { type: 'imm64', value: imm64 }
      ]);
    }
    const imm = has66 ? readInt16(view, cursor) : readUInt32(view, cursor);
    cursor += has66 ? 2 : 4;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'mov', [
      { type: 'reg', reg: getRegName(regIdx, opSize, rex.present), size: opSize },
      { type: 'imm', value: imm }
    ]);
  }

  // MOV rm, reg / reg, rm (0x88..0x8B)
  if (op >= 0x88 && op <= 0x8B) {
    const isByte = (op & 1) === 0;
    const toReg = (op & 2) !== 0;
    const sz = isByte ? 8 : opSize;
    const m = decodeModRM(bytes, view, cursor, rex, sz, sz);
    cursor = m.cursor;
    const ops = toReg ? [m.regOp, m.rmOp] : [m.rmOp, m.regOp];
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'mov', ops);
  }

  // LEA reg, mem (0x8D)
  if (op === 0x8D) {
    const m = decodeModRM(bytes, view, cursor, rex, opSize, opSize);
    cursor = m.cursor;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'lea', [m.regOp, m.rmOp]);
  }

  // MOVSXD r64, rm32 (0x63)
  if (op === 0x63) {
    const m = decodeModRM(bytes, view, cursor, rex, 32, opSize);
    cursor = m.cursor;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'movsxd', [m.regOp, m.rmOp]);
  }

  // MOV rm, imm (0xC6 / 0xC7)
  if (op === 0xC6 || op === 0xC7) {
    const sz = op === 0xC6 ? 8 : opSize;
    const m = decodeModRM(bytes, view, cursor, rex, sz, sz);
    cursor = m.cursor;
    const imm = op === 0xC6 ? (bytes[cursor++] ?? 0) : (has66 ? readInt16(view, cursor) : readInt32(view, cursor));
    if (op === 0xC7) cursor += has66 ? 2 : 4;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'mov', [m.rmOp, { type: 'imm', value: imm }]);
  }

  // TEST rm, reg (0x84 / 0x85) e TEST AL/EAX, imm (0xA8 / 0xA9)
  if (op === 0x84 || op === 0x85) {
    const sz = op === 0x84 ? 8 : opSize;
    const m = decodeModRM(bytes, view, cursor, rex, sz, sz);
    cursor = m.cursor;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'test', [m.rmOp, m.regOp]);
  }
  if (op === 0xA8 || op === 0xA9) {
    const sz = op === 0xA8 ? 8 : opSize;
    const imm = op === 0xA8 ? (bytes[cursor++] ?? 0) : (has66 ? readInt16(view, cursor) : readInt32(view, cursor));
    if (op === 0xA9) cursor += has66 ? 2 : 4;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'test', [
      { type: 'reg', reg: getRegName(0, sz, rex.present), size: sz },
      { type: 'imm', value: imm }
    ]);
  }

  // ALU clássicos: ADD(00), OR(08), ADC(10), SBB(18), AND(20), SUB(28), XOR(30), CMP(38)
  if (op < 0x40 && (op & 7) < 6) {
    const aluName = ALU_OPS[op >>> 3];
    const mode = op & 7;
    if (mode <= 3) {
      const sz = (mode & 1) === 0 ? 8 : opSize;
      const toReg = (mode & 2) !== 0;
      const m = decodeModRM(bytes, view, cursor, rex, sz, sz);
      cursor = m.cursor;
      return finalizeInsn(bytes, startPos, cursor, rva, imageBase, aluName, toReg ? [m.regOp, m.rmOp] : [m.rmOp, m.regOp]);
    }
    const sz = mode === 4 ? 8 : opSize;
    const imm = mode === 4 ? (bytes[cursor++] ?? 0) : (has66 ? readInt16(view, cursor) : readInt32(view, cursor));
    if (mode === 5) cursor += has66 ? 2 : 4;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, aluName, [
      { type: 'reg', reg: getRegName(0, sz, rex.present), size: sz },
      { type: 'imm', value: imm }
    ]);
  }

  // Grupo 1 ALU rm, imm (0x80, 0x81, 0x83)
  if (op === 0x80 || op === 0x81 || op === 0x83) {
    const sz = op === 0x80 ? 8 : opSize;
    const m = decodeModRM(bytes, view, cursor, rex, sz, sz);
    cursor = m.cursor;
    let imm = 0;
    if (op === 0x80 || op === 0x83) {
      imm = readInt8(view, cursor);
      cursor += 1;
    } else {
      imm = has66 ? readInt16(view, cursor) : readInt32(view, cursor);
      cursor += has66 ? 2 : 4;
    }
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, ALU_OPS[m.regField], [m.rmOp, { type: 'imm', value: imm }]);
  }

  // IMUL r, rm, imm8/imm32 (0x6B / 0x69)
  if (op === 0x69 || op === 0x6B) {
    const m = decodeModRM(bytes, view, cursor, rex, opSize, opSize);
    cursor = m.cursor;
    const imm = op === 0x6B ? readInt8(view, cursor) : readInt32(view, cursor);
    cursor += op === 0x6B ? 1 : 4;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'imul', [m.regOp, m.rmOp, { type: 'imm', value: imm }]);
  }

  // Shifts Grupo 2 (0xC0, 0xC1, 0xD0, 0xD1, 0xD2, 0xD3)
  if (op === 0xC0 || op === 0xC1 || (op >= 0xD0 && op <= 0xD3)) {
    const sz = (op & 1) === 0 ? 8 : opSize;
    const m = decodeModRM(bytes, view, cursor, rex, sz, sz);
    cursor = m.cursor;
    let countOp;
    if (op === 0xC0 || op === 0xC1) {
      countOp = { type: 'imm', value: bytes[cursor++] ?? 0 };
    } else if (op === 0xD0 || op === 0xD1) {
      countOp = { type: 'imm', value: 1 };
    } else {
      countOp = { type: 'reg', reg: 'cl', size: 8 };
    }
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, SHIFT_OPS[m.regField], [m.rmOp, countOp]);
  }

  // Grupo 3: TEST/NOT/NEG/MUL/IMUL/DIV/IDIV (0xF6 / 0xF7)
  if (op === 0xF6 || op === 0xF7) {
    const sz = op === 0xF6 ? 8 : opSize;
    const m = decodeModRM(bytes, view, cursor, rex, sz, sz);
    cursor = m.cursor;
    const names = ['test', 'test', 'not', 'neg', 'mul', 'imul', 'div', 'idiv'];
    const name = names[m.regField];
    if (m.regField <= 1) {
      const imm = op === 0xF6 ? (bytes[cursor++] ?? 0) : (has66 ? readInt16(view, cursor) : readInt32(view, cursor));
      if (op === 0xF7) cursor += has66 ? 2 : 4;
      return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'test', [m.rmOp, { type: 'imm', value: imm }]);
    }
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, name, [m.rmOp]);
  }

  // Grupo 4/5: INC/DEC/CALL/JMP/PUSH indiretos (0xFE / 0xFF)
  if (op === 0xFE || op === 0xFF) {
    const sz = op === 0xFE ? 8 : (rex.w ? 64 : 32);
    const m = decodeModRM(bytes, view, cursor, rex, op === 0xFF ? 64 : sz, sz);
    cursor = m.cursor;
    if (m.regField === 0) return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'inc', [m.rmOp]);
    if (m.regField === 1) return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'dec', [m.rmOp]);
    if (m.regField === 2) return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'call', [m.rmOp], { isCall: true });
    if (m.regField === 4) return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'jmp', [m.rmOp], { isJump: true });
    if (m.regField === 6) return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'push', [m.rmOp]);
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'ff_op', [m.rmOp]);
  }

  // XCHG rm, reg (0x86 / 0x87)
  if (op === 0x86 || op === 0x87) {
    const sz = op === 0x86 ? 8 : opSize;
    const m = decodeModRM(bytes, view, cursor, rex, sz, sz);
    cursor = m.cursor;
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, hasLock ? 'lock xchg' : 'xchg', [m.rmOp, m.regOp]);
  }

  // --- Escape 0x0F (2-byte opcodes: Jcc rel32, MOVZX/SX, CMOVcc, SETcc, SSE/SSE2) ---
  if (op === 0x0F && cursor < bytes.length) {
    return decodeTwoByte(bytes, view, startPos, cursor, rva, imageBase, rex, opSize, has66, hasF2, hasF3);
  }

  // Fallback seguro (1 byte desconhecido)
  return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'db', [{ type: 'imm', value: op }]);
}

function decodeTwoByte(bytes, view, startPos, cursor, rva, imageBase, rex, opSize, has66, hasF2, hasF3) {
  const op2 = bytes[cursor++];

  // Multi-byte NOP (0F 1F /0)
  if (op2 === 0x1F) {
    const m = decodeModRM(bytes, view, cursor, rex, 32, 32);
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, 'nop', []);
  }

  // Jcc rel32 (0F 80..8F)
  if (op2 >= 0x80 && op2 <= 0x8F) {
    const rel = readInt32(view, cursor);
    cursor += 4;
    const targetRva = rva + (cursor - startPos) + rel;
    const cond = JCC_NAMES[op2 - 0x80];
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, cond, [{ type: 'rel', targetRva }], {
      isCondJump: true,
      targetRva,
      cond
    });
  }

  // CMOVcc (0F 40..4F)
  if (op2 >= 0x40 && op2 <= 0x4F) {
    const m = decodeModRM(bytes, view, cursor, rex, opSize, opSize);
    const name = CMOVCC_NAMES[op2 - 0x40];
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, name, [m.regOp, m.rmOp], { cond: name });
  }

  // SETcc (0F 90..9F)
  if (op2 >= 0x90 && op2 <= 0x9F) {
    const m = decodeModRM(bytes, view, cursor, rex, 8, 8);
    const name = SETCC_NAMES[op2 - 0x90];
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, name, [m.rmOp], { cond: name });
  }

  // MOVZX / MOVSX (0F B6, B7, BE, BF)
  if (op2 === 0xB6 || op2 === 0xB7 || op2 === 0xBE || op2 === 0xBF) {
    const isSigned = op2 >= 0xBE;
    const srcSize = (op2 === 0xB6 || op2 === 0xBE) ? 8 : 16;
    const m = decodeModRM(bytes, view, cursor, rex, srcSize, opSize);
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, isSigned ? 'movsx' : 'movzx', [m.regOp, m.rmOp]);
  }

  // IMUL r, rm (0F AF)
  if (op2 === 0xAF) {
    const m = decodeModRM(bytes, view, cursor, rex, opSize, opSize);
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, 'imul', [m.regOp, m.rmOp]);
  }

  // --- SSE / SSE2 Ponto Flutuante (muito frequente em Unity: float, double, Vector3) ---
  // MOVSS / MOVSD / MOVUPS / MOVUPD (0F 10 / 0F 11) e MOVAPS / MOVAPD (0F 28 / 0F 29)
  if (op2 === 0x10 || op2 === 0x11 || op2 === 0x28 || op2 === 0x29) {
    const isStore = op2 === 0x11 || op2 === 0x29;
    let name = 'movaps';
    let memSz = 128;
    if (op2 === 0x10 || op2 === 0x11) {
      if (hasF3) { name = 'movss'; memSz = 32; }
      else if (hasF2) { name = 'movsd'; memSz = 64; }
      else { name = has66 ? 'movupd' : 'movups'; memSz = 128; }
    } else {
      name = has66 ? 'movapd' : 'movaps';
    }
    const m = decodeModRM(bytes, view, cursor, rex, memSz, 128, true, true);
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, name, isStore ? [m.rmOp, m.regOp] : [m.regOp, m.rmOp]);
  }

  // MOVD / MOVQ entre XMM e GP/Mem (66 0F 6E / 66 0F 7E / F3 0F 7E / 66 0F D6)
  if (op2 === 0x6E || op2 === 0x7E || op2 === 0xD6) {
    const sz = rex.w || hasF3 || op2 === 0xD6 ? 64 : 32;
    const name = sz === 64 ? 'movq' : 'movd';
    if (op2 === 0x6E) {
      const m = decodeModRM(bytes, view, cursor, rex, sz, 128, true, false);
      return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, name, [m.regOp, m.rmOp]);
    }
    const isXmmToXmm = hasF3 || op2 === 0xD6;
    const m = decodeModRM(bytes, view, cursor, rex, sz, 128, true, isXmmToXmm);
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, name, op2 === 0x7E && !hasF3 ? [m.rmOp, m.regOp] : [m.regOp, m.rmOp]);
  }

  // Aritmética SSE/SSE2: ADD(58), MUL(59), SUB(5C), MIN(5D), DIV(5E), MAX(5F), SQRT(51), XOR(57), AND(54), OR(56)
  const sseArith = {
    0x51: 'sqrt', 0x54: 'and', 0x56: 'or', 0x57: 'xor',
    0x58: 'add', 0x59: 'mul', 0x5C: 'sub', 0x5D: 'min', 0x5E: 'div', 0x5F: 'max'
  };
  if (sseArith[op2]) {
    const suffix = hasF3 ? 'ss' : (hasF2 ? 'sd' : (has66 ? 'pd' : 'ps'));
    const memSz = hasF3 ? 32 : (hasF2 ? 64 : 128);
    const m = decodeModRM(bytes, view, cursor, rex, memSz, 128, true, true);
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, `${sseArith[op2]}${suffix}`, [m.regOp, m.rmOp]);
  }

  // Comparação float: UCOMISS/UCOMISD (0F 2E), COMISS/COMISD (0F 2F)
  if (op2 === 0x2E || op2 === 0x2F) {
    const base = op2 === 0x2E ? 'ucomi' : 'comi';
    const name = `${base}${has66 ? 'sd' : 'ss'}`;
    const m = decodeModRM(bytes, view, cursor, rex, has66 ? 64 : 32, 128, true, true);
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, name, [m.regOp, m.rmOp]);
  }

  // Conversões int <-> float (CVTSI2SS/SD = 0F 2A, CVTTSS/SD2SI = 0F 2C, CVTSS2SD/SD2SS = 0F 5A)
  if (op2 === 0x2A) {
    const name = hasF2 ? 'cvtsi2sd' : 'cvtsi2ss';
    const m = decodeModRM(bytes, view, cursor, rex, opSize, 128, true, false);
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, name, [m.regOp, m.rmOp]);
  }
  if (op2 === 0x2C || op2 === 0x2D) {
    const name = hasF2 ? 'cvttsd2si' : 'cvttss2si';
    const m = decodeModRM(bytes, view, cursor, rex, hasF2 ? 64 : 32, opSize, false, true);
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, name, [m.regOp, m.rmOp]);
  }
  if (op2 === 0x5A) {
    const name = hasF2 ? 'cvtsd2ss' : 'cvtss2sd';
    const m = decodeModRM(bytes, view, cursor, rex, hasF2 ? 64 : 32, 128, true, true);
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, name, [m.regOp, m.rmOp]);
  }

  // PXOR / MOVDQA / MOVDQU (66 0F EF / 6F / 7F / F3 0F 6F / 7F)
  if (op2 === 0xEF || op2 === 0x6F || op2 === 0x7F) {
    const name = op2 === 0xEF ? 'pxor' : (hasF3 ? 'movdqu' : 'movdqa');
    const m = decodeModRM(bytes, view, cursor, rex, 128, 128, true, true);
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, name, op2 === 0x7F ? [m.rmOp, m.regOp] : [m.regOp, m.rmOp]);
  }

  // CMPXCHG (0F B0 / 0F B1)
  if (op2 === 0xB0 || op2 === 0xB1) {
    const sz = op2 === 0xB0 ? 8 : opSize;
    const m = decodeModRM(bytes, view, cursor, rex, sz, sz);
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, 'cmpxchg', [m.rmOp, m.regOp]);
  }

  return finalizeInsn(bytes, startPos, cursor, rva, imageBase, `0f_${op2.toString(16)}`, []);
}

function decodeVex(bytes, view, startPos, vexPos, rva, imageBase) {
  let cursor = vexPos;
  const lead = bytes[cursor++];
  if (cursor >= bytes.length) {
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'db', [{ type: 'imm', value: lead }]);
  }

  const rex = { present: true, w: false, r: false, x: false, b: false };
  let pp = 0;
  let vvvv = 0;

  if (lead === 0xC5) {
    const b1 = bytes[cursor++];
    rex.r = (b1 & 0x80) === 0;
    vvvv = (~(b1 >>> 3)) & 0x0F;
    pp = b1 & 3;
  } else {
    const b1 = bytes[cursor++];
    const b2 = cursor < bytes.length ? bytes[cursor++] : 0;
    rex.r = (b1 & 0x80) === 0;
    rex.x = (b1 & 0x40) === 0;
    rex.b = (b1 & 0x20) === 0;
    rex.w = (b2 & 0x80) !== 0;
    vvvv = (~(b2 >>> 3)) & 0x0F;
    pp = b2 & 3;
  }

  if (cursor >= bytes.length) {
    return finalizeInsn(bytes, startPos, cursor, rva, imageBase, 'vex_end', []);
  }

  const opcode = bytes[cursor++];
  const m = decodeModRM(bytes, view, cursor, rex, pp === 2 ? 32 : (pp === 3 ? 64 : 128), 128, true, true);
  const vReg = { type: 'reg', reg: XMM[vvvv], size: 128 };

  const suffix = pp === 2 ? 'ss' : (pp === 3 ? 'sd' : (pp === 1 ? 'pd' : 'ps'));
  if (opcode === 0x10 || opcode === 0x28) {
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, `vmov${opcode === 0x28 ? 'aps' : suffix}`, [m.regOp, m.rmOp]);
  }
  if (opcode === 0x11 || opcode === 0x29) {
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, `vmov${opcode === 0x29 ? 'aps' : suffix}`, [m.rmOp, m.regOp]);
  }
  const map = { 0x57: 'vxor', 0x58: 'vadd', 0x59: 'vmul', 0x5C: 'vsub', 0x5E: 'vdiv' };
  if (map[opcode]) {
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, `${map[opcode]}${suffix}`, [m.regOp, vReg, m.rmOp]);
  }
  if (opcode === 0x2E || opcode === 0x2F) {
    return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, `v${opcode === 0x2E ? 'ucomi' : 'comi'}${pp === 1 ? 'sd' : 'ss'}`, [m.regOp, m.rmOp]);
  }

  return finalizeInsn(bytes, startPos, m.cursor, rva, imageBase, `vex_${opcode.toString(16)}`, [m.regOp, m.rmOp]);
}
