/**
 * CilDecompiler.js (Etapa 6 — Decompilador C# Fiel com Precedência Exata & Folding)
 */

const OP1 = {
  0x00: ['nop', 'none'], 0x01: ['break', 'none'],
  0x02: ['ldarg.0', 'none'], 0x03: ['ldarg.1', 'none'], 0x04: ['ldarg.2', 'none'], 0x05: ['ldarg.3', 'none'],
  0x06: ['ldloc.0', 'none'], 0x07: ['ldloc.1', 'none'], 0x08: ['ldloc.2', 'none'], 0x09: ['ldloc.3', 'none'],
  0x0A: ['stloc.0', 'none'], 0x0B: ['stloc.1', 'none'], 0x0C: ['stloc.2', 'none'], 0x0D: ['stloc.3', 'none'],
  0x0E: ['ldarg.s', 'u8'], 0x0F: ['ldarga.s', 'u8'], 0x10: ['starg.s', 'u8'],
  0x11: ['ldloc.s', 'u8'], 0x12: ['ldloca.s', 'u8'], 0x13: ['stloc.s', 'u8'],
  0x14: ['ldnull', 'none'], 0x15: ['ldc.i4.m1', 'none'],
  0x16: ['ldc.i4.0', 'none'], 0x17: ['ldc.i4.1', 'none'], 0x18: ['ldc.i4.2', 'none'], 0x19: ['ldc.i4.3', 'none'],
  0x1A: ['ldc.i4.4', 'none'], 0x1B: ['ldc.i4.5', 'none'], 0x1C: ['ldc.i4.6', 'none'], 0x1D: ['ldc.i4.7', 'none'],
  0x1E: ['ldc.i4.8', 'none'], 0x1F: ['ldc.i4.s', 'i8'], 0x20: ['ldc.i4', 'i32'], 0x21: ['ldc.i8', 'i64'],
  0x22: ['ldc.r4', 'r4'], 0x23: ['ldc.r8', 'r8'],
  0x25: ['dup', 'none'], 0x26: ['pop', 'none'], 0x27: ['jmp', 'tok'], 0x28: ['call', 'tok'], 0x29: ['calli', 'tok'],
  0x2A: ['ret', 'none'],
  0x2B: ['br.s', 'br8'], 0x2C: ['brfalse.s', 'br8'], 0x2D: ['brtrue.s', 'br8'],
  0x2E: ['beq.s', 'br8'], 0x2F: ['bge.s', 'br8'], 0x30: ['bgt.s', 'br8'], 0x31: ['ble.s', 'br8'], 0x32: ['blt.s', 'br8'],
  0x33: ['bne.un.s', 'br8'], 0x34: ['bge.un.s', 'br8'], 0x35: ['bgt.un.s', 'br8'], 0x36: ['ble.un.s', 'br8'], 0x37: ['blt.un.s', 'br8'],
  0x38: ['br', 'br32'], 0x39: ['brfalse', 'br32'], 0x3A: ['brtrue', 'br32'],
  0x3B: ['beq', 'br32'], 0x3C: ['bge', 'br32'], 0x3D: ['bgt', 'br32'], 0x3E: ['ble', 'br32'], 0x3F: ['blt', 'br32'],
  0x40: ['bne.un', 'br32'], 0x41: ['bge.un', 'br32'], 0x42: ['bgt.un', 'br32'], 0x43: ['ble.un', 'br32'], 0x44: ['blt.un', 'br32'],
  0x45: ['switch', 'switch'],
  0x46: ['ldind.i1', 'none'], 0x47: ['ldind.u1', 'none'], 0x48: ['ldind.i2', 'none'], 0x49: ['ldind.u2', 'none'],
  0x4A: ['ldind.i4', 'none'], 0x4B: ['ldind.u4', 'none'], 0x4C: ['ldind.i8', 'none'], 0x4D: ['ldind.i', 'none'],
  0x4E: ['ldind.r4', 'none'], 0x4F: ['ldind.r8', 'none'], 0x50: ['ldind.ref', 'none'],
  0x51: ['stind.ref', 'none'], 0x52: ['stind.i1', 'none'], 0x53: ['stind.i2', 'none'], 0x54: ['stind.i4', 'none'],
  0x55: ['stind.i8', 'none'], 0x56: ['stind.r4', 'none'], 0x57: ['stind.r8', 'none'],
  0x58: ['add', 'none'], 0x59: ['sub', 'none'], 0x5A: ['mul', 'none'], 0x5B: ['div', 'none'], 0x5C: ['div.un', 'none'],
  0x5D: ['rem', 'none'], 0x5E: ['rem.un', 'none'], 0x5F: ['and', 'none'], 0x60: ['or', 'none'], 0x61: ['xor', 'none'],
  0x62: ['shl', 'none'], 0x63: ['shr', 'none'], 0x64: ['shr.un', 'none'], 0x65: ['neg', 'none'], 0x66: ['not', 'none'],
  0x67: ['conv.i1', 'none'], 0x68: ['conv.i2', 'none'], 0x69: ['conv.i4', 'none'], 0x6A: ['conv.i8', 'none'],
  0x6B: ['conv.r4', 'none'], 0x6C: ['conv.r8', 'none'], 0x6D: ['conv.u4', 'none'], 0x6E: ['conv.u8', 'none'],
  0x6F: ['callvirt', 'tok'], 0x70: ['cpobj', 'tok'], 0x71: ['ldobj', 'tok'], 0x72: ['ldstr', 'tok'],
  0x73: ['newobj', 'tok'], 0x74: ['castclass', 'tok'], 0x75: ['isinst', 'tok'], 0x76: ['conv.r.un', 'none'],
  0x79: ['unbox', 'tok'], 0x7A: ['throw', 'none'],
  0x7B: ['ldfld', 'tok'], 0x7C: ['ldflda', 'tok'], 0x7D: ['stfld', 'tok'], 0x7E: ['ldsfld', 'tok'], 0x7F: ['ldsflda', 'tok'], 0x80: ['stsfld', 'tok'],
  0x81: ['stobj', 'tok'], 0x82: ['conv.ovf.i1.un', 'none'], 0x83: ['conv.ovf.i2.un', 'none'], 0x84: ['conv.ovf.i4.un', 'none'],
  0x85: ['conv.ovf.i8.un', 'none'], 0x86: ['conv.ovf.u1.un', 'none'], 0x87: ['conv.ovf.u2.un', 'none'],
  0x88: ['conv.ovf.u4.un', 'none'], 0x89: ['conv.ovf.u8.un', 'none'], 0x8A: ['conv.ovf.i.un', 'none'], 0x8B: ['conv.ovf.u.un', 'none'],
  0x8C: ['box', 'tok'], 0x8D: ['newarr', 'tok'], 0x8E: ['ldlen', 'none'], 0x8F: ['ldelema', 'tok'],
  0x90: ['ldelem.i1', 'none'], 0x91: ['ldelem.u1', 'none'], 0x92: ['ldelem.i2', 'none'], 0x93: ['ldelem.u2', 'none'],
  0x94: ['ldelem.i4', 'none'], 0x95: ['ldelem.u4', 'none'], 0x96: ['ldelem.i8', 'none'], 0x97: ['ldelem.i', 'none'],
  0x98: ['ldelem.r4', 'none'], 0x99: ['ldelem.r8', 'none'], 0x9A: ['ldelem.ref', 'none'],
  0x9B: ['stelem.i', 'none'], 0x9C: ['stelem.i1', 'none'], 0x9D: ['stelem.i2', 'none'], 0x9E: ['stelem.i4', 'none'],
  0x9F: ['stelem.i8', 'none'], 0xA0: ['stelem.r4', 'none'], 0xA1: ['stelem.r8', 'none'], 0xA2: ['stelem.ref', 'none'],
  0xA3: ['ldelem', 'tok'], 0xA4: ['stelem', 'tok'], 0xA5: ['unbox.any', 'tok'],
  0xD0: ['ldtoken', 'tok'], 0xD1: ['conv.u2', 'none'], 0xD2: ['conv.u1', 'none'], 0xD3: ['conv.i', 'none'],
  0xD6: ['add.ovf', 'none'], 0xD7: ['add.ovf.un', 'none'], 0xD8: ['mul.ovf', 'none'], 0xD9: ['mul.ovf.un', 'none'],
  0xDA: ['sub.ovf', 'none'], 0xDB: ['sub.ovf.un', 'none'],
  0xDC: ['endfinally', 'none'], 0xDD: ['leave', 'br32'], 0xDE: ['leave.s', 'br8'], 0xDF: ['stind.i', 'none'], 0xE0: ['conv.u', 'none']
};

const OP2 = {
  0x00: ['arglist', 'none'], 0x01: ['ceq', 'none'], 0x02: ['cgt', 'none'], 0x03: ['cgt.un', 'none'],
  0x04: ['clt', 'none'], 0x05: ['clt.un', 'none'], 0x06: ['ldftn', 'tok'], 0x07: ['ldvirtftn', 'tok'],
  0x09: ['ldarg', 'u16'], 0x0A: ['ldarga', 'u16'], 0x0B: ['starg', 'u16'],
  0x0C: ['ldloc', 'u16'], 0x0D: ['ldloca', 'u16'], 0x0E: ['stloc', 'u16'],
  0x0F: ['localloc', 'none'], 0x11: ['endfilter', 'none'], 0x12: ['unaligned.', 'u8'], 0x13: ['volatile.', 'none'],
  0x14: ['tail.', 'none'], 0x15: ['initobj', 'tok'], 0x16: ['constrained.', 'tok'], 0x17: ['cpblk', 'none'],
  0x18: ['initblk', 'none'], 0x1A: ['rethrow', 'none'], 0x1C: ['sizeof', 'tok'], 0x1D: ['refanytype', 'none'],
  0x1E: ['readonly.', 'none']
};

const OVERLOADED_BINARY_OPS = {
  op_Addition: '+',
  op_Subtraction: '-',
  op_Multiply: '*',
  op_Division: '/',
  op_Modulus: '%',
  op_Equality: '==',
  op_Inequality: '!=',
  op_GreaterThan: '>',
  op_GreaterThanOrEqual: '>=',
  op_LessThan: '<',
  op_LessThanOrEqual: '<=',
  op_BitwiseAnd: '&',
  op_BitwiseOr: '|',
  op_ExclusiveOr: '^'
};

// Precedência oficial dos operadores C# (quanto maior, mais forte o vínculo)
const PREC = {
  ATOM: 100,
  UNARY: 90,
  MUL: 80,
  ADD: 70,
  SHIFT: 60,
  REL: 50,
  EQ: 40,
  BIT_AND: 35,
  BIT_XOR: 32,
  BIT_OR: 30,
  COND_AND: 25,
  COND_OR: 20,
  TERNARY: 15
};

const OP_PREC = {
  '*': PREC.MUL, '/': PREC.MUL, '%': PREC.MUL,
  '+': PREC.ADD, '-': PREC.ADD,
  '<<': PREC.SHIFT, '>>': PREC.SHIFT,
  '<': PREC.REL, '<=': PREC.REL, '>': PREC.REL, '>=': PREC.REL, 'as': PREC.REL,
  '==': PREC.EQ, '!=': PREC.EQ,
  '&': PREC.BIT_AND, '^': PREC.BIT_XOR, '|': PREC.BIT_OR,
  '&&': PREC.COND_AND, '||': PREC.COND_OR
};

const NON_COMMUTATIVE_OPS = new Set(['-', '/', '%', '<<', '>>']);

const CSHARP_KEYWORDS = new Set([
  'abstract', 'as', 'base', 'bool', 'break', 'byte', 'case', 'catch', 'char', 'checked',
  'class', 'const', 'continue', 'decimal', 'default', 'delegate', 'do', 'double', 'else',
  'enum', 'event', 'explicit', 'extern', 'false', 'finally', 'fixed', 'float', 'for',
  'foreach', 'goto', 'if', 'implicit', 'in', 'int', 'interface', 'internal', 'is', 'lock',
  'long', 'namespace', 'new', 'null', 'object', 'operator', 'out', 'override', 'params',
  'private', 'protected', 'public', 'readonly', 'ref', 'return', 'sbyte', 'sealed', 'short',
  'sizeof', 'stackalloc', 'static', 'string', 'struct', 'switch', 'this', 'throw', 'true',
  'try', 'typeof', 'uint', 'ulong', 'unchecked', 'unsafe', 'ushort', 'using', 'virtual',
  'void', 'volatile', 'while'
]);

export function decompileDotNetMethod(assembly, method) {
  if (!method.fileOffset || method.fileOffset < 0) {
    return {
      ok: false,
      ilInstructions: [],
      bodyLines: ['// Método externo (extern / abstract / interface).']
    };
  }

  const reader = assembly.reader;
  const off = method.fileOffset;
  const b0 = reader.bytes[off];
  const headerFormat = b0 & 0x03;

  let codeOff = 0;
  let codeSize = 0;
  let localVarSigTok = 0;

  if (headerFormat === 0x02) {
    codeSize = b0 >>> 2;
    codeOff = off + 1;
  } else if (headerFormat === 0x03) {
    const flagsAndSize = reader.readUInt16At(off);
    const headerBytes = ((flagsAndSize >>> 12) & 0x0F) * 4;
    codeSize = reader.readUInt32At(off + 4);
    localVarSigTok = reader.readUInt32At(off + 8);
    codeOff = off + headerBytes;
  } else {
    return { ok: false, ilInstructions: [], bodyLines: ['// Cabeçalho IL não reconhecido.'] };
  }

  if (codeSize <= 0 || codeOff + codeSize > reader.length) {
    return { ok: false, ilInstructions: [], bodyLines: ['// Corpo IL vazio.'] };
  }

  const ownerType = method.ownerTypeDefIndex >= 0 ? assembly.typeDefs[method.ownerTypeDefIndex] : null;
  const genericCtx = {
    typeGenericParams: ownerType?.genericParams || [],
    methodGenericParams: method.genericParams || []
  };

  const localTypes = assembly.decodeLocalVarSignature(localVarSigTok, genericCtx);
  const ilInstructions = disassembleCil(assembly, codeOff, codeSize, genericCtx);
  const bodyLines = liftCilToCSharp(assembly, method, ilInstructions, localTypes, genericCtx);

  return {
    ok: true,
    codeSize,
    localTypes,
    ilInstructions,
    bodyLines
  };
}

function disassembleCil(assembly, codeOff, codeSize, genericCtx = null) {
  const bytes = assembly.reader.bytes;
  const view = assembly.reader.view;
  const list = [];
  let pos = 0;

  while (pos < codeSize) {
    const ilOffset = pos;
    const abs = codeOff + pos;
    const op = bytes[abs];
    pos++;

    let entry;
    if (op === 0xFE && pos < codeSize) {
      const op2 = bytes[codeOff + pos];
      pos++;
      entry = OP2[op2] || [`fe_${op2.toString(16)}`, 'none'];
    } else {
      entry = OP1[op] || [`op_${op.toString(16)}`, 'none'];
    }

    const [mnemonic, kind] = entry;
    let operand = null;
    let operandText = '';

    if (kind === 'u8') {
      if (pos + 1 > codeSize) break;
      operand = bytes[codeOff + pos++];
      operandText = String(operand);
    } else if (kind === 'i8') {
      if (pos + 1 > codeSize) break;
      operand = view.getInt8(codeOff + pos++);
      operandText = String(operand);
    } else if (kind === 'u16') {
      if (pos + 2 > codeSize) break;
      operand = view.getUint16(codeOff + pos, true);
      pos += 2;
      operandText = String(operand);
    } else if (kind === 'i32') {
      if (pos + 4 > codeSize) break;
      operand = view.getInt32(codeOff + pos, true);
      pos += 4;
      operandText = String(operand);
    } else if (kind === 'i64') {
      if (pos + 8 > codeSize) break;
      operand = view.getBigInt64(codeOff + pos, true);
      pos += 8;
      operandText = `${operand}L`;
    } else if (kind === 'r4') {
      if (pos + 4 > codeSize) break;
      operand = view.getFloat32(codeOff + pos, true);
      pos += 4;
      operandText = `${Number(operand.toPrecision(7))}f`;
    } else if (kind === 'r8') {
      if (pos + 8 > codeSize) break;
      operand = view.getFloat64(codeOff + pos, true);
      pos += 8;
      operandText = formatDouble(operand);
    } else if (kind === 'br8') {
      if (pos + 1 > codeSize) break;
      const delta = view.getInt8(codeOff + pos++);
      operand = pos + delta;
      operandText = `IL_${operand.toString(16).padStart(4, '0')}`;
    } else if (kind === 'br32') {
      if (pos + 4 > codeSize) break;
      const delta = view.getInt32(codeOff + pos, true);
      pos += 4;
      operand = pos + delta;
      operandText = `IL_${operand.toString(16).padStart(4, '0')}`;
    } else if (kind === 'tok') {
      if (pos + 4 > codeSize) break;
      const tok = view.getUint32(codeOff + pos, true);
      pos += 4;
      operand = tok;
      const resolved = assembly.resolveToken(tok, genericCtx);
      if (resolved.kind === 'string') {
        operandText = JSON.stringify(resolved.text);
      } else if (resolved.kind === 'method') {
        operandText = `${resolved.owner ? resolved.owner + '.' : ''}${resolved.name}()`;
      } else if (resolved.kind === 'field') {
        operandText = `${resolved.owner ? resolved.owner + '.' : ''}${resolved.name}`;
      } else {
        operandText = resolved.name || `0x${tok.toString(16)}`;
      }
    } else if (kind === 'switch') {
      if (pos + 4 > codeSize) break;
      const count = view.getUint32(codeOff + pos, true);
      pos += 4;
      const targets = [];
      const baseAfter = pos + count * 4;
      for (let i = 0; i < count && pos + 4 <= codeSize; i++) {
        targets.push(baseAfter + view.getInt32(codeOff + pos, true));
        pos += 4;
      }
      operand = targets;
      operandText = `[${targets.map((t) => `IL_${t.toString(16).padStart(4, '0')}`).join(', ')}]`;
    }

    list.push({ ilOffset, mnemonic, kind, operand, operandText });
  }

  return list;
}

function formatDouble(val) {
  if (!Number.isFinite(val)) return String(val);
  const s = String(Number(val.toPrecision(12)));
  return s.includes('.') || s.includes('e') ? s : `${s}.0`;
}

/**
 * Heurística estilo ILSpy para nomear variáveis locais de forma natural:
 * - Se inicializada via getter/campo (ex: get_AbilityManager -> abilityManager, GetFactionActors -> factionActors)
 * - Se passada via `ldloca` para VisitParameter / TryGetValue -> `value`
 * - Se usada como contador de loop (`ldloc i; ldc.i4.1; add; stloc i`) -> `i`, `j`, `k`
 * - Caso contrário, usa o tipo limpo (`flag`, `num`, `fixedPoint`, `survivorModel`, `list`).
 */
function buildSmartLocalNames(assembly, insns, localTypes, paramNamesSet, genericCtx) {
  const hints = new Map(); // localIdx -> preferred base name
  const loopCounters = new Set();

  const getStlocIdx = (ins) => {
    if (!ins) return -1;
    if (ins.mnemonic === 'stloc.0') return 0;
    if (ins.mnemonic === 'stloc.1') return 1;
    if (ins.mnemonic === 'stloc.2') return 2;
    if (ins.mnemonic === 'stloc.3') return 3;
    if (ins.mnemonic === 'stloc.s' || ins.mnemonic === 'stloc') return ins.operand;
    return -1;
  };
  const getLdlocIdx = (ins) => {
    if (!ins) return -1;
    if (ins.mnemonic === 'ldloc.0') return 0;
    if (ins.mnemonic === 'ldloc.1') return 1;
    if (ins.mnemonic === 'ldloc.2') return 2;
    if (ins.mnemonic === 'ldloc.3') return 3;
    if (ins.mnemonic === 'ldloc.s' || ins.mnemonic === 'ldloc') return ins.operand;
    return -1;
  };

  for (let i = 0; i < insns.length; i++) {
    const ins = insns[i];
    const mn = ins.mnemonic;

    // Detecta contador de loop `i++`: ldloc X; ldc.i4.1; add; stloc X
    if (mn === 'add' && i >= 2 && i + 1 < insns.length) {
      const ldIdx = getLdlocIdx(insns[i - 2]);
      const stIdx = getStlocIdx(insns[i + 1]);
      if (ldIdx >= 0 && ldIdx === stIdx && insns[i - 1].mnemonic === 'ldc.i4.1') {
        loopCounters.add(ldIdx);
      }
    }

    // Detecta variável `value` passada por ref/out em VisitParameter / TryGetValue
    if ((mn === 'ldloca.s' || mn === 'ldloca') && !hints.has(ins.operand)) {
      for (let k = i + 1; k < Math.min(i + 6, insns.length); k++) {
        const nextMn = insns[k].mnemonic;
        if (nextMn === 'call' || nextMn === 'callvirt') {
          const tok = assembly.resolveToken(insns[k].operand, genericCtx);
          if (tok?.name && (tok.name.startsWith('VisitParameter') || tok.name.startsWith('TryGet'))) {
            hints.set(ins.operand, 'value');
          }
          break;
        }
      }
    }

    // Detecta atribuição imediata de propriedade/campo/GetXxx: call get_Xxx / ldfld Xxx -> stloc N
    const stIdx = getStlocIdx(ins);
    if (stIdx >= 0 && i > 0 && !hints.has(stIdx)) {
      const prev = insns[i - 1];
      if (prev.mnemonic === 'call' || prev.mnemonic === 'callvirt') {
        const tok = assembly.resolveToken(prev.operand, genericCtx);
        if (tok?.name) {
          let propName = null;
          if (tok.name.startsWith('get_') && tok.name !== 'get_Item' && tok.name !== 'get_Current') {
            propName = tok.name.slice(4);
          } else if (tok.name.startsWith('Get') && tok.name.length > 5 && /^[A-Z]/.test(tok.name[3])) {
            propName = tok.name.slice(3).replace(/<.*>$/, '');
          }
          if (propName && /^[A-Za-z_][A-Za-z0-9_]*$/.test(propName) && propName.length <= 28) {
            const camel = toCamelCaseSafe(propName);
            if (camel && camel !== 'item' && camel !== 'current' && camel !== 'count' && camel !== 'length') {
              hints.set(stIdx, camel);
            }
          }
        }
      } else if (prev.mnemonic === 'ldfld' || prev.mnemonic === 'ldsfld') {
        const tok = assembly.resolveToken(prev.operand, genericCtx);
        if (tok?.name && !tok.name.includes('<')) {
          const camel = toCamelCaseSafe(tok.name);
          if (camel && camel.length <= 28) hints.set(stIdx, camel);
        }
      }
    }
  }

  const counts = new Map();
  const names = [];
  const loopLetters = ['i', 'j', 'k', 'm', 'n'];
  let loopLetterIdx = 0;

  for (let idx = 0; idx < localTypes.length; idx++) {
    const rawType = (localTypes[idx] || 'object').replace(/^(ref|out)\s+/, '');
    let base;
    if (loopCounters.has(idx) && rawType === 'int' && loopLetterIdx < loopLetters.length) {
      base = loopLetters[loopLetterIdx++];
    } else if (hints.has(idx)) {
      base = hints.get(idx);
    } else {
      base = suggestVarBaseName(rawType);
    }

    let n = (counts.get(base) || 0) + 1;
    counts.set(base, n);
    let candidate = n === 1 ? base : `${base}${n}`;
    while (paramNamesSet.has(candidate)) {
      n++;
      counts.set(base, n);
      candidate = `${base}${n}`;
    }
    names.push(candidate);
  }
  return names;
}

function toCamelCaseSafe(name) {
  if (!name || !/^[A-Za-z_]/.test(name)) return null;
  let cleaned = name.replace(/^_+/, '');
  if (!cleaned) return null;
  const camel = cleaned[0].toLowerCase() + cleaned.slice(1);
  return CSHARP_KEYWORDS.has(camel) ? `${camel}Value` : camel;
}

function suggestVarBaseName(typeName) {
  if (typeName.endsWith('[]')) return 'array';
  const clean = typeName.replace(/\?$/, '').replace(/<.*$/, '').replace(/^.*\./, '').replace(/`\d+$/, '');
  if (clean === 'bool') return 'flag';
  if (clean === 'int' || clean === 'uint' || clean === 'short' || clean === 'byte' || clean === 'long') return 'num';
  if (clean === 'float' || clean === 'double' || clean === 'decimal') return 'num';
  if (clean === 'string') return 'text';
  if (clean === 'object') return 'obj';
  if (clean === 'List') return 'list';
  if (clean === 'Dictionary') return 'dict';
  if (clean === 'HashSet') return 'set';
  if (clean === 'Enumerator') return 'enumerator';
  if (clean.startsWith('<>c__DisplayClass')) return 'closure';
  if (!/^[A-Za-z_]/.test(clean)) return 'local';
  const camel = clean[0].toLowerCase() + clean.slice(1);
  return CSHARP_KEYWORDS.has(camel) ? `${camel}Value` : camel;
}

function isSimpleAtom(expr) {
  if (!expr) return true;
  return /^-?[\w.]+$/.test(expr) || /^"[^"]*"$/.test(expr);
}

function stripRefPrefix(expr) {
  if (!expr) return expr;
  return expr.startsWith('ref ') ? expr.slice(4) : expr;
}

function makeItem(expr, type = null, prec = PREC.ATOM, extra = null) {
  return extra ? { expr, type, prec, ...extra } : { expr, type, prec };
}

function wrapForPrec(item, parentPrec, isRightNonCommut = false) {
  if (!item) return '';
  if (item.prec < parentPrec || (isRightNonCommut && item.prec === parentPrec)) {
    return `(${item.expr})`;
  }
  return item.expr;
}

function makeBinaryItem(op, lhsItem, rhsItem, resType, assembly) {
  const prec = OP_PREC[op] || PREC.EQ;
  const isNonCommut = NON_COMMUTATIVE_OPS.has(op);

  let lhs = lhsItem;
  let rhs = rhsItem;
  // Formata literais de enum / bool em comparações (ex: type == 1 -> type == DamageType.Melee)
  if (op === '==' || op === '!=' || op === '>' || op === '<' || op === '>=' || op === '<=' || op === '-') {
    const rFmt = formatLiteralForType(assembly, rhs.expr, lhs.type);
    const lFmt = formatLiteralForType(assembly, lhs.expr, rhs.type);
    if (rFmt !== rhs.expr) rhs = makeItem(rFmt, lhs.type, PREC.ATOM);
    if (lFmt !== lhs.expr) lhs = makeItem(lFmt, rhs.type, PREC.ATOM);
  }

  const leftStr = wrapForPrec(lhs, prec, false);
  const rightStr = wrapForPrec(rhs, prec, isNonCommut);
  return makeItem(`${leftStr} ${op} ${rightStr}`, resType, prec, {
    op,
    lhsExpr: lhs.expr,
    rhsExpr: rightStr,
    rawRhsNum: /^-?\d+$/.test(rhsItem.expr) ? Number(rhsItem.expr) : null,
    rawLhsItem: lhsItem
  });
}

function formatLiteralForType(assembly, expr, expectedType) {
  if (!expectedType || !expr) return expr;
  const cleanType = expectedType.replace(/^(ref|out)\s+/, '');
  if (cleanType === 'bool') {
    if (expr === '0') return 'false';
    if (expr === '1') return 'true';
  }
  if (/^-?\d+$/.test(expr)) {
    const enumLit = assembly.formatEnumLiteral(cleanType, Number(expr));
    if (enumLit) return enumLit;
  }
  return expr;
}

function getZeroLiteralForType(assembly, typeName) {
  if (!typeName) return 'null';
  const clean = typeName.replace(/^(ref|out)\s+/, '').trim();
  if (clean.endsWith('?')) return 'null';
  if (clean === 'bool') return 'false';
  if (clean === 'char') return "'\\0'";
  if (clean === 'int' || clean === 'uint' || clean === 'short' || clean === 'ushort' || clean === 'byte' || clean === 'sbyte') return '0';
  if (clean === 'long' || clean === 'ulong') return '0L';
  if (clean === 'float') return '0f';
  if (clean === 'double') return '0.0';
  if (clean === 'decimal') return '0m';
  if (assembly.isEnumType(clean)) {
    return assembly.formatEnumLiteral(clean, 0) || '0';
  }
  if (!assembly.isValueTypeName(clean)) {
    return 'null';
  }
  return `default(${clean})`;
}

function liftCilToCSharp(assembly, method, insns, localTypes, genericCtx = null) {
  const isStatic = (method.flags & 0x0010) !== 0;
  const retType = method.resolvedReturnType || 'void';
  const returnsVoid = retType === 'void' || method.name === '.ctor' || method.name === '.cctor';

  const paramNamesSet = new Set(method.parameters.map((p) => p.name));
  const localNames = buildSmartLocalNames(assembly, insns, localTypes, paramNamesSet, genericCtx);

  const getLocalName = (idx) => localNames[idx] || `loc${idx}`;
  const getLocalType = (idx) => localTypes[idx] || null;

  const getArgInfo = (idx) => {
    if (!isStatic) {
      if (idx === 0) return { name: 'this', type: method.ownerName || 'object', isByRef: false };
      const p = method.parameters[idx - 1];
      return { name: p?.name || `arg${idx - 1}`, type: p?.rawType || null, isByRef: Boolean(p?.isByRef) };
    }
    const p = method.parameters[idx];
    return { name: p?.name || `arg${idx}`, type: p?.rawType || null, isByRef: Boolean(p?.isByRef) };
  };

  const branchTargets = new Set();
  for (const ins of insns) {
    if (ins.kind === 'br8' || ins.kind === 'br32') branchTargets.add(ins.operand);
    if (ins.kind === 'switch' && Array.isArray(ins.operand)) {
      for (const t of ins.operand) branchTargets.add(t);
    }
  }

  // Rastreamento de pilha por destino de desvio (preserva `ref` e evita spill redundante!)
  const incomingStackSlots = new Map(); // targetOffset -> Array<{ kind:'direct'|'spill', expr, varName, type, isByRef }>
  const declaredVars = new Set();
  const varTypeMap = new Map(); // varName -> type
  const usedBeforeDecl = new Set();
  let tempCounter = 0;

  for (let i = 0; i < localNames.length; i++) {
    if (localTypes[i]) varTypeMap.set(localNames[i], localTypes[i]);
  }

  const makeTempName = (prefix = 'tmp') => `${prefix}${tempCounter++}`;

  const emitAssignStmt = (varName, rhsItem, varType = null, isSpill = false) => {
    const targetType = varType || varTypeMap.get(varName) || rhsItem.type;
    if (targetType && !varTypeMap.has(varName)) varTypeMap.set(varName, targetType);

    const formattedExpr = formatLiteralForType(assembly, rhsItem.expr, targetType);

    // Atribuição composta estrutural (100% segura — só quando a operação de topo é +, - ou * com varName à esquerda!)
    if (declaredVars.has(varName) && rhsItem.op && rhsItem.lhsExpr === varName) {
      if (rhsItem.op === '+') {
        const text = rhsItem.rhsExpr === '1' ? `${varName}++;` : `${varName} += ${rhsItem.rhsExpr};`;
        return { kind: 'stmt', text, assignVar: varName, assignRhs: formattedExpr, isSpill };
      }
      if (rhsItem.op === '-') {
        const text = rhsItem.rhsExpr === '1' ? `${varName}--;` : `${varName} -= ${rhsItem.rhsExpr};`;
        return { kind: 'stmt', text, assignVar: varName, assignRhs: formattedExpr, isSpill };
      }
      if (rhsItem.op === '*') {
        return { kind: 'stmt', text: `${varName} *= ${rhsItem.rhsExpr};`, assignVar: varName, assignRhs: formattedExpr, isSpill };
      }
    }

    if (declaredVars.has(varName) || isSpill) {
      return { kind: 'stmt', text: `${varName} = ${formattedExpr};`, assignVar: varName, assignRhs: formattedExpr, isSpill };
    }

    declaredVars.add(varName);
    const typeLabel = targetType && !targetType.includes('<>') && targetType !== 'object' ? targetType : 'var';
    return {
      kind: 'stmt',
      text: `${typeLabel} ${varName} = ${formattedExpr};`,
      declVar: varName,
      declType: typeLabel,
      assignVar: varName,
      assignRhs: formattedExpr,
      isSpill: false
    };
  };

  // Sincronização inteligente de pilha nos desvios:
  // - Mantém itens `isByRef` diretamente (ex: `criticalResult`, `receivedFireDamage`) sem copiar para `s_X`!
  // - Se um slot da pilha tem a mesma expressão simples nos dois ramos, não cria `s_X`!
  const spillStackToTarget = (targetOffset, curStack, stmts) => {
    if (curStack.length === 0) {
      if (!incomingStackSlots.has(targetOffset)) incomingStackSlots.set(targetOffset, []);
      return;
    }

    let slots = incomingStackSlots.get(targetOffset);
    if (!slots || slots.length !== curStack.length) {
      slots = curStack.map((item, k) => {
        if (item.isByRef) {
          return { kind: 'direct', expr: item.expr, type: item.type, isByRef: true };
        }
        return {
          kind: 'spill',
          varName: `s_${targetOffset.toString(16)}_${k}`,
          incomingExprs: [],
          type: item.type,
          isByRef: false
        };
      });
      incomingStackSlots.set(targetOffset, slots);
    }

    for (let k = 0; k < curStack.length; k++) {
      const slot = slots[k];
      const item = curStack[k];
      if (slot.kind === 'direct') continue;
      if (!slot.type && item.type) slot.type = item.type;
      slot.incomingExprs.push(item.expr);

      if (item.expr !== slot.varName) {
        stmts.push(emitAssignStmt(slot.varName, item, slot.type, true));
      }
    }
  };

  let stack = [];
  let reachable = true;
  const stmts = [];

  const pop = () => (stack.length > 0 ? stack.pop() : makeItem('null', null, PREC.ATOM));

  const binOps = {
    add: '+', 'add.ovf': '+', 'add.ovf.un': '+',
    sub: '-', 'sub.ovf': '-', 'sub.ovf.un': '-',
    mul: '*', 'mul.ovf': '*', 'mul.ovf.un': '*',
    div: '/', 'div.un': '/', rem: '%', 'rem.un': '%',
    and: '&', or: '|', xor: '^', shl: '<<', shr: '>>', 'shr.un': '>>',
    ceq: '==', cgt: '>', 'cgt.un': '>', clt: '<', 'clt.un': '<'
  };

  const brCmpOps = {
    beq: '==', 'beq.s': '==',
    'bne.un': '!=', 'bne.un.s': '!=',
    bge: '>=', 'bge.s': '>=', 'bge.un': '>=', 'bge.un.s': '>=',
    bgt: '>', 'bgt.s': '>', 'bgt.un': '>', 'bgt.un.s': '>',
    ble: '<=', 'ble.s': '<=', 'ble.un': '<=', 'ble.un.s': '<=',
    blt: '<', 'blt.s': '<', 'blt.un': '<', 'blt.un.s': '<'
  };

  for (let i = 0; i < insns.length; i++) {
    const ins = insns[i];
    const mn = ins.mnemonic;

    if (branchTargets.has(ins.ilOffset)) {
      if (reachable && stack.length > 0) {
        spillStackToTarget(ins.ilOffset, stack, stmts);
      }
      stmts.push({ kind: 'label', offset: ins.ilOffset, label: `IL_${ins.ilOffset.toString(16).padStart(4, '0')}` });
      const slots = incomingStackSlots.get(ins.ilOffset);
      if (slots) {
        stack = slots.map((s) =>
          s.kind === 'direct'
            ? makeItem(s.expr, s.type, PREC.ATOM, { isByRef: s.isByRef })
            : makeItem(s.varName, s.type, PREC.ATOM)
        );
      } else if (!reachable) {
        stack = [];
      }
      reachable = true;
    }

    if (
      mn === 'nop' || mn === 'volatile.' || mn === 'readonly.' ||
      mn === 'tail.' || mn === 'constrained.' || mn === 'unaligned.'
    ) {
      continue;
    }

    // --- Argumentos ---
    if (mn === 'ldarg.0' || mn === 'ldarg.1' || mn === 'ldarg.2' || mn === 'ldarg.3') {
      const a = getArgInfo(Number(mn[6]));
      stack.push(makeItem(a.name, a.type, PREC.ATOM, { isByRef: a.isByRef }));
      continue;
    }
    if (mn === 'ldarg.s' || mn === 'ldarg') {
      const a = getArgInfo(ins.operand);
      stack.push(makeItem(a.name, a.type, PREC.ATOM, { isByRef: a.isByRef }));
      continue;
    }
    if (mn === 'ldarga.s' || mn === 'ldarga') {
      const a = getArgInfo(ins.operand);
      stack.push(makeItem(`ref ${a.name}`, a.type, PREC.ATOM, { isByRef: true }));
      continue;
    }
    if (mn === 'starg.s' || mn === 'starg') {
      const a = getArgInfo(ins.operand);
      const v = pop();
      const valStr = formatLiteralForType(assembly, v.expr, a.type);
      stmts.push({ kind: 'stmt', text: `${a.name} = ${valStr};`, assignVar: a.name, assignRhs: valStr });
      continue;
    }

    // --- Locais ---
    if (mn === 'ldloc.0' || mn === 'ldloc.1' || mn === 'ldloc.2' || mn === 'ldloc.3') {
      const idx = Number(mn[6]);
      stack.push(makeItem(getLocalName(idx), getLocalType(idx), PREC.ATOM));
      continue;
    }
    if (mn === 'ldloc.s' || mn === 'ldloc') {
      stack.push(makeItem(getLocalName(ins.operand), getLocalType(ins.operand), PREC.ATOM));
      continue;
    }
    if (mn === 'ldloca.s' || mn === 'ldloca') {
      const lName = getLocalName(ins.operand);
      const lType = getLocalType(ins.operand);
      if (!declaredVars.has(lName)) usedBeforeDecl.add(lName);
      stack.push(makeItem(`ref ${lName}`, lType, PREC.ATOM, { isByRef: true }));
      continue;
    }
    if (mn === 'stloc.0' || mn === 'stloc.1' || mn === 'stloc.2' || mn === 'stloc.3' || mn === 'stloc.s' || mn === 'stloc') {
      const idx = mn.length === 7 && mn[6] >= '0' && mn[6] <= '3' ? Number(mn[6]) : ins.operand;
      const v = pop();
      const lName = getLocalName(idx);
      const lType = getLocalType(idx) || v.type;
      stmts.push(emitAssignStmt(lName, v, lType, false));
      continue;
    }

    // --- Constantes ---
    if (mn === 'ldnull') { stack.push(makeItem('null', null, PREC.ATOM)); continue; }
    if (mn === 'ldc.i4.m1') { stack.push(makeItem('-1', 'int', PREC.ATOM)); continue; }
    if (mn === 'ldc.i4.s' || mn === 'ldc.i4') {
      stack.push(makeItem(String(ins.operand), 'int', PREC.ATOM));
      continue;
    }
    if (mn === 'ldc.i8') { stack.push(makeItem(`${ins.operand}L`, 'long', PREC.ATOM)); continue; }
    if (mn === 'ldc.r4') { stack.push(makeItem(ins.operandText, 'float', PREC.ATOM)); continue; }
    if (mn === 'ldc.r8') { stack.push(makeItem(ins.operandText, 'double', PREC.ATOM)); continue; }
    if (/^ldc\.i4\.[0-8]$/.test(mn)) {
      stack.push(makeItem(mn[7], 'int', PREC.ATOM));
      continue;
    }
    if (mn === 'ldstr') { stack.push(makeItem(ins.operandText, 'string', PREC.ATOM)); continue; }

    // --- DUP ---
    if (mn === 'dup') {
      const top = pop();
      if (isSimpleAtom(top.expr)) {
        stack.push(top, makeItem(top.expr, top.type, top.prec, { isByRef: top.isByRef }));
      } else {
        const prefix = top.expr.startsWith('new ') && top.expr.includes('[') ? 'arr' : 'tmp';
        const tmpName = makeTempName(prefix);
        stmts.push(emitAssignStmt(tmpName, top, top.type, false));
        stack.push(makeItem(tmpName, top.type, PREC.ATOM), makeItem(tmpName, top.type, PREC.ATOM));
      }
      continue;
    }

    if (mn === 'pop') {
      const val = pop();
      if (val.expr.includes('(') && !val.expr.startsWith('FixedPoint.op_')) {
        stmts.push({ kind: 'stmt', text: `${val.expr};` });
      }
      continue;
    }

    // --- Indireções (ref / out) ---
    if (mn.startsWith('ldind.') || mn === 'ldobj') {
      const addr = pop();
      stack.push(makeItem(stripRefPrefix(addr.expr), addr.type, PREC.ATOM));
      continue;
    }
    if (mn.startsWith('stind.') || mn === 'stobj') {
      const val = pop();
      const addr = pop();
      const targetName = stripRefPrefix(addr.expr);
      const valStr = formatLiteralForType(assembly, val.expr, addr.type);
      stmts.push({ kind: 'stmt', text: `${targetName} = ${valStr};`, assignVar: targetName, assignRhs: valStr });
      continue;
    }
    if (mn === 'initobj') {
      const dst = pop();
      const t = assembly.resolveToken(ins.operand, genericCtx);
      const targetName = stripRefPrefix(dst.expr);
      const zeroLit = getZeroLiteralForType(assembly, t.name);
      stmts.push({ kind: 'stmt', text: `${targetName} = ${zeroLit};`, assignVar: targetName, assignRhs: zeroLit });
      continue;
    }

    // --- Campos ---
    if (mn === 'ldfld' || mn === 'ldflda') {
      const obj = pop();
      const f = assembly.resolveToken(ins.operand, genericCtx);
      const recv = stripRefPrefix(wrapForPrec(obj, PREC.ATOM));
      const cleanFname = f.name.replace(/^<([^>]+)>k__BackingField$/, '$1');
      stack.push(makeItem(mn === 'ldflda' ? `ref ${recv}.${cleanFname}` : `${recv}.${cleanFname}`, f.fieldType, PREC.ATOM, { isByRef: mn === 'ldflda' }));
      continue;
    }
    if (mn === 'stfld') {
      const val = pop();
      const obj = pop();
      const f = assembly.resolveToken(ins.operand, genericCtx);
      const recv = stripRefPrefix(wrapForPrec(obj, PREC.ATOM));
      const cleanFname = f.name.replace(/^<([^>]+)>k__BackingField$/, '$1');
      const valStr = formatLiteralForType(assembly, val.expr, f.fieldType);
      stmts.push({ kind: 'stmt', text: `${recv}.${cleanFname} = ${valStr};` });
      continue;
    }
    if (mn === 'ldsfld' || mn === 'ldsflda') {
      const f = assembly.resolveToken(ins.operand, genericCtx);
      const expr = f.owner ? `${f.owner}.${f.name}` : f.name;
      stack.push(makeItem(mn === 'ldsflda' ? `ref ${expr}` : expr, f.fieldType, PREC.ATOM, { isByRef: mn === 'ldsflda' }));
      continue;
    }
    if (mn === 'stsfld') {
      const val = pop();
      const f = assembly.resolveToken(ins.operand, genericCtx);
      const expr = f.owner ? `${f.owner}.${f.name}` : f.name;
      const valStr = formatLiteralForType(assembly, val.expr, f.fieldType);
      stmts.push({ kind: 'stmt', text: `${expr} = ${valStr};` });
      continue;
    }

    // --- Arrays ---
    if (mn === 'newarr') {
      const len = pop();
      const t = assembly.resolveToken(ins.operand, genericCtx);
      stack.push(makeItem(`new ${t.name}[${len.expr}]`, `${t.name}[]`, PREC.ATOM));
      continue;
    }
    if (mn === 'ldlen') {
      const arr = pop();
      stack.push(makeItem(`${stripRefPrefix(wrapForPrec(arr, PREC.ATOM))}.Length`, 'int', PREC.ATOM));
      continue;
    }
    if (mn.startsWith('ldelem')) {
      const idx = pop();
      const arr = pop();
      const elemType = arr.type && arr.type.endsWith('[]') ? arr.type.slice(0, -2) : null;
      stack.push(makeItem(`${stripRefPrefix(wrapForPrec(arr, PREC.ATOM))}[${idx.expr}]`, elemType, PREC.ATOM));
      continue;
    }
    if (mn.startsWith('stelem')) {
      const val = pop();
      const idx = pop();
      const arr = pop();
      const elemType = arr.type && arr.type.endsWith('[]') ? arr.type.slice(0, -2) : null;
      const valStr = formatLiteralForType(assembly, val.expr, elemType);
      stmts.push({
        kind: 'stmt',
        text: `${stripRefPrefix(wrapForPrec(arr, PREC.ATOM))}[${idx.expr}] = ${valStr};`,
        arrayWriteTarget: stripRefPrefix(arr.expr),
        arrayWriteIndex: /^\d+$/.test(idx.expr) ? Number(idx.expr) : -1,
        arrayWriteVal: valStr
      });
      continue;
    }

    // --- Casts / Box / Unbox / Typeof ---
    if (mn === 'castclass' || mn === 'unbox.any' || mn === 'unbox') {
      const t = assembly.resolveToken(ins.operand, genericCtx);
      const v = pop();
      stack.push(makeItem(`(${t.name})${wrapForPrec(v, PREC.UNARY)}`, t.name, PREC.UNARY));
      continue;
    }
    if (mn === 'isinst') {
      const t = assembly.resolveToken(ins.operand, genericCtx);
      const v = pop();
      stack.push(makeItem(`${wrapForPrec(v, PREC.REL)} as ${t.name}`, t.name, PREC.REL));
      continue;
    }
    if (mn === 'box') {
      const t = assembly.resolveToken(ins.operand, genericCtx);
      const v = pop();
      const formatted = formatLiteralForType(assembly, v.expr, t.name);
      stack.push(makeItem(formatted, 'object', v.prec));
      continue;
    }
    if (mn === 'ldtoken') {
      const t = assembly.resolveToken(ins.operand, genericCtx);
      stack.push(makeItem(`typeof(${t.name})`, 'Type', PREC.ATOM));
      continue;
    }
    if (mn === 'ldftn' || mn === 'ldvirtftn') {
      const m = assembly.resolveToken(ins.operand, genericCtx);
      if (mn === 'ldvirtftn') pop();
      stack.push(makeItem(`${m.owner ? m.owner + '.' : ''}${m.name}`, 'Delegate', PREC.ATOM));
      continue;
    }

    // --- Operadores Binários e Unários ---
    if (binOps[mn]) {
      const rhs = pop();
      const lhs = pop();

      if (mn === 'cgt.un' && rhs.expr === 'null') {
        stack.push(makeBinaryItem('!=', lhs, rhs, 'bool', assembly));
        continue;
      }
      if (mn === 'cgt.un' && rhs.expr === '0') {
        stack.push(makeBinaryItem('!=', lhs, rhs, 'bool', assembly));
        continue;
      }
      if (mn === 'ceq' && rhs.expr === '0' && lhs.type === 'bool') {
        stack.push(makeItem(`!${wrapForPrec(lhs, PREC.UNARY)}`, 'bool', PREC.UNARY));
        continue;
      }

      const resType = (mn === 'ceq' || mn.startsWith('cgt') || mn.startsWith('clt')) ? 'bool' : (lhs.type || rhs.type);
      stack.push(makeBinaryItem(binOps[mn], lhs, rhs, resType, assembly));
      continue;
    }

    if (mn === 'neg') {
      const v = pop();
      stack.push(makeItem(`-${wrapForPrec(v, PREC.UNARY)}`, v.type, PREC.UNARY));
      continue;
    }
    if (mn === 'not') {
      const v = pop();
      stack.push(makeItem(`~${wrapForPrec(v, PREC.UNARY)}`, v.type, PREC.UNARY));
      continue;
    }
    if (mn.startsWith('conv.')) {
      const v = pop();
      const castMap = {
        'conv.i4': 'int', 'conv.i8': 'long', 'conv.r4': 'float', 'conv.r8': 'double',
        'conv.u1': 'byte', 'conv.u2': 'ushort', 'conv.u4': 'uint', 'conv.u8': 'ulong'
      };
      const c = castMap[mn];
      if (c && v.type !== c) {
        if (c === 'long' && /^-?\d+$/.test(v.expr)) {
          stack.push(makeItem(v.expr, 'long', PREC.ATOM));
        } else {
          stack.push(makeItem(`(${c})${wrapForPrec(v, PREC.UNARY)}`, c, PREC.UNARY));
        }
      } else {
        stack.push(v);
      }
      continue;
    }

    // --- Chamadas + Tradução de Operadores C# com Precedência Exata! ---
    if (mn === 'call' || mn === 'callvirt' || mn === 'newobj') {
      const m = assembly.resolveToken(ins.operand, genericCtx);
      const rawArgs = [];
      for (let a = 0; a < (m.paramCount || 0); a++) {
        rawArgs.unshift(pop());
      }

      // Operadores sobrecarregados C# (PRESERVA PRECEDÊNCIA DOS OPERANDOS!)
      if (mn !== 'newobj' && m.isStatic && m.name.startsWith('op_')) {
        if (m.name === 'op_Implicit' && rawArgs.length === 1) {
          stack.push(makeItem(rawArgs[0].expr, m.returnType, rawArgs[0].prec, {
            op: rawArgs[0].op, lhsExpr: rawArgs[0].lhsExpr, rhsExpr: rawArgs[0].rhsExpr
          }));
          continue;
        }
        if (m.name === 'op_Explicit' && rawArgs.length === 1) {
          const targetT = m.returnType || 'int';
          stack.push(makeItem(`(${targetT})${wrapForPrec(rawArgs[0], PREC.UNARY)}`, targetT, PREC.UNARY));
          continue;
        }
        if (m.name === 'op_UnaryNegation' && rawArgs.length === 1) {
          stack.push(makeItem(`-${wrapForPrec(rawArgs[0], PREC.UNARY)}`, m.returnType, PREC.UNARY));
          continue;
        }
        if (m.name === 'op_LogicalNot' && rawArgs.length === 1) {
          stack.push(makeItem(`!${wrapForPrec(rawArgs[0], PREC.UNARY)}`, 'bool', PREC.UNARY));
          continue;
        }
        if (OVERLOADED_BINARY_OPS[m.name] && rawArgs.length === 2) {
          const opSym = OVERLOADED_BINARY_OPS[m.name];
          stack.push(makeBinaryItem(opSym, rawArgs[0], rawArgs[1], m.returnType, assembly));
          continue;
        }
      }

      const formattedArgs = rawArgs.map((arg, idx) => {
        const expected = m.paramTypes?.[idx] || null;
        let expr = arg.expr;
        if (expected && expected.startsWith('out ')) {
          expr = expr.startsWith('ref ') ? `out ${expr.slice(4)}` : (expr.startsWith('out ') ? expr : `out ${expr}`);
        } else if (expected && expected.startsWith('ref ') && !expr.startsWith('ref ')) {
          expr = `ref ${expr}`;
        }
        return formatLiteralForType(assembly, expr, expected);
      });

      if (mn === 'newobj') {
        stack.push(makeItem(`new ${m.owner}(${formattedArgs.join(', ')})`, m.owner, PREC.ATOM));
        continue;
      }

      let receiver = m.owner || '';
      if (!m.isStatic) {
        const recvItem = pop();
        receiver = stripRefPrefix(wrapForPrec(recvItem, PREC.ATOM));
      }

      if (m.name === '.ctor' && receiver === 'this') {
        stmts.push({ kind: 'stmt', text: `base(${formattedArgs.join(', ')});` });
        continue;
      }

      if (!m.isStatic && m.name === 'get_Item' && formattedArgs.length >= 1) {
        stack.push(makeItem(`${receiver}[${formattedArgs.join(', ')}]`, m.returnType, PREC.ATOM));
        continue;
      }
      if (!m.isStatic && m.name === 'set_Item' && formattedArgs.length >= 2 && m.returnsVoid) {
        const valArg = formattedArgs.pop();
        stmts.push({ kind: 'stmt', text: `${receiver}[${formattedArgs.join(', ')}] = ${valArg};` });
        continue;
      }
      if (!m.isStatic && m.name.startsWith('add_') && formattedArgs.length === 1 && m.returnsVoid) {
        stmts.push({ kind: 'stmt', text: `${receiver}.${m.name.slice(4)} += ${formattedArgs[0]};` });
        continue;
      }
      if (!m.isStatic && m.name.startsWith('remove_') && formattedArgs.length === 1 && m.returnsVoid) {
        stmts.push({ kind: 'stmt', text: `${receiver}.${m.name.slice(7)} -= ${formattedArgs[0]};` });
        continue;
      }

      let expr;
      if (m.name.startsWith('get_') && formattedArgs.length === 0) {
        expr = `${receiver}.${m.name.slice(4)}`;
      } else if (m.name.startsWith('set_') && formattedArgs.length === 1 && m.returnsVoid) {
        stmts.push({ kind: 'stmt', text: `${receiver}.${m.name.slice(4)} = ${formattedArgs[0]};` });
        continue;
      } else {
        expr = receiver ? `${receiver}.${m.name}(${formattedArgs.join(', ')})` : `${m.name}(${formattedArgs.join(', ')})`;
      }

      if (m.returnsVoid) {
        stmts.push({ kind: 'stmt', text: `${expr};` });
      } else {
        stack.push(makeItem(expr, m.returnType, PREC.ATOM));
      }
      continue;
    }

    // --- Switch (restaura offset de Enums: `switch (faction - 2)` -> `switch (faction)`) ---
    if (mn === 'switch') {
      const val = pop();
      const targets = Array.isArray(ins.operand) ? ins.operand : [];
      for (const t of targets) spillStackToTarget(t, stack, stmts);

      let switchExpr = val.expr;
      let switchType = val.type;
      let caseOffset = 0;
      if (val.op === '-' && typeof val.rawRhsNum === 'number' && val.rawLhsItem) {
        switchExpr = val.rawLhsItem.expr;
        switchType = val.rawLhsItem.type;
        caseOffset = val.rawRhsNum;
      }

      stmts.push({
        kind: 'switch',
        expr: switchExpr,
        exprType: switchType,
        caseOffset,
        targets
      });
      continue;
    }

    // --- Desvios ---
    if (mn === 'br' || mn === 'br.s' || mn === 'leave' || mn === 'leave.s') {
      spillStackToTarget(ins.operand, stack, stmts);
      stmts.push({ kind: 'goto', target: ins.operand, label: ins.operandText });
      stack = [];
      reachable = false;
      continue;
    }

    if (mn === 'brfalse' || mn === 'brfalse.s' || mn === 'brtrue' || mn === 'brtrue.s') {
      const cond = pop();
      spillStackToTarget(ins.operand, stack, stmts);
      const isFalse = mn.startsWith('brfalse');
      const condExpr = formatCondition(assembly, cond, isFalse);
      stmts.push({ kind: 'ifgoto', cond: condExpr, target: ins.operand, label: ins.operandText });
      continue;
    }

    if (brCmpOps[mn]) {
      const rhs = pop();
      const lhs = pop();
      spillStackToTarget(ins.operand, stack, stmts);
      const cmp = makeBinaryItem(brCmpOps[mn], lhs, rhs, 'bool', assembly);
      stmts.push({ kind: 'ifgoto', cond: cmp.expr, target: ins.operand, label: ins.operandText });
      continue;
    }

    if (mn === 'throw') {
      const ex = pop();
      stmts.push({ kind: 'stmt', text: `throw ${ex.expr};` });
      stack = [];
      reachable = false;
      continue;
    }
    if (mn === 'rethrow') {
      stmts.push({ kind: 'stmt', text: 'throw;' });
      stack = [];
      reachable = false;
      continue;
    }
    if (mn === 'endfinally') {
      stack = [];
      reachable = false;
      continue;
    }

    if (mn === 'ret') {
      if (returnsVoid) {
        if (i < insns.length - 1) stmts.push({ kind: 'return', text: 'return;' });
      } else {
        const retItem = pop();
        const valStr = formatLiteralForType(assembly, retItem.expr, retType);
        stmts.push({ kind: 'return', text: `return ${valStr};` });
      }
      stack = [];
      reachable = false;
      continue;
    }
  }

  // Resolução transitiva (ponto fixo) de `s_XXXX_k` onde todos os caminhos empilharam a MESMA expressão
  const directSlotSubs = new Map();
  let subChanged = true;
  let subGuard = 0;
  while (subChanged && subGuard++ < 16) {
    subChanged = false;
    for (const slots of incomingStackSlots.values()) {
      for (const s of slots) {
        if (s.kind !== 'spill' || directSlotSubs.has(s.varName) || s.incomingExprs.length === 0) continue;
        const resolved = s.incomingExprs.map((e) => directSlotSubs.get(e) || e);
        const first = resolved[0];
        if (first && isSimpleAtom(first) && resolved.every((e) => e === first)) {
          directSlotSubs.set(s.varName, first);
          subChanged = true;
        }
      }
    }
  }

  const prunedStmts = [];
  for (const st of stmts) {
    if (st.isSpill && directSlotSubs.has(st.assignVar)) continue;
    if (directSlotSubs.size > 0) {
      replaceIdentifiersInStmt(st, directSlotSubs);
    }
    prunedStmts.push(st);
  }

  // Constrói árvore estruturada (if / else / switch), aplica foldings (ternários, ?., ??, &&, arrays) e hoists
  const tree = buildStatementTree(prunedStmts);
  foldLoopsInTree(tree);
  foldArrayInitializers(assembly, tree);
  foldPatternsInTree(tree);
  const hoistedDecls = hoistOutOfScopeDecls(tree, usedBeforeDecl, varTypeMap);

  const output = [...hoistedDecls];
  renderTreeToLines(assembly, tree, '', output);
  return output.length > 0 ? output : ['// (corpo vazio)'];
}

function replaceIdentifiersInStmt(st, subMap) {
  const apply = (str) => {
    if (!str) return str;
    let out = str;
    for (const [k, v] of subMap.entries()) {
      if (out.includes(k)) {
        out = out.replace(new RegExp(`\\b${escapeRegExp(k)}\\b`, 'g'), () => v);
      }
    }
    return out;
  };
  if (st.text) st.text = apply(st.text);
  if (st.cond) st.cond = apply(st.cond);
  if (st.expr) st.expr = apply(st.expr);
  if (st.assignRhs) st.assignRhs = apply(st.assignRhs);
}

/**
 * Formata condição de `brtrue`/`brfalse` respeitando Enums, tipos numéricos, bool e objetos!
 */
function formatCondition(assembly, condItem, negate) {
  const e = condItem.expr;
  const t = condItem.type ? condItem.type.replace(/^(ref|out)\s+/, '') : null;

  // Já é expressão booleana relacional (==, !=, <, >) ou bool
  if (t === 'bool' || condItem.prec <= PREC.REL) {
    return negate ? invertCondition(e) : e;
  }

  // Enum conhecido: compara com o membro 0 (ex: PlayerRandomChanceResult.Failed, DamageType.Base)
  if (t && assembly.isEnumType(t)) {
    const zeroLit = assembly.formatEnumLiteral(t, 0) || '0';
    return negate ? `${e} == ${zeroLit}` : `${e} != ${zeroLit}`;
  }

  // Tipo de valor numérico (int, long, float, etc.): compara com 0, NUNCA null!
  if (t && assembly.isValueTypeName(t)) {
    return negate ? `${e} == 0` : `${e} != 0`;
  }

  // Tipo de referência: compara com null
  if (t) {
    return negate ? `${e} == null` : `${e} != null`;
  }

  return negate ? invertCondition(e) : e;
}

function invertCondition(cond) {
  const c = stripBalancedOuterParens(cond.trim());
  if (c.startsWith('!')) {
    const inner = c.slice(1).trim();
    if (isAtomicOrParen(inner)) return stripBalancedOuterParens(inner);
  }

  const swaps = [
    [' == ', ' != '], [' != ', ' == '],
    [' >= ', ' < '], [' <= ', ' > '],
    [' > ', ' <= '], [' < ', ' >= ']
  ];
  let depth = 0;
  for (let i = 0; i < c.length; i++) {
    if (c[i] === '(') depth++;
    else if (c[i] === ')') depth--;
    else if (depth === 0) {
      // Se tiver && ou || no nível superior, nega o conjunto inteiro
      if (c.startsWith(' && ', i) || c.startsWith(' || ', i)) {
        return `!(${c})`;
      }
      for (const [op, inv] of swaps) {
        if (c.startsWith(op, i)) {
          return `${c.slice(0, i)}${inv}${c.slice(i + op.length)}`;
        }
      }
    }
  }
  return isAtomicOrParen(c) ? `!${c}` : `!(${c})`;
}

function isAtomicOrParen(str) {
  if (/^[A-Za-z_][\w.]*(\([^()]*\))?$/.test(str)) return true;
  if (str.startsWith('(') && str.endsWith(')')) {
    let d = 0;
    for (let i = 0; i < str.length - 1; i++) {
      if (str[i] === '(') d++;
      else if (str[i] === ')') d--;
      if (d === 0) return false;
    }
    return true;
  }
  return false;
}

function stripBalancedOuterParens(str) {
  let s = str;
  while (s.startsWith('(') && s.endsWith(')')) {
    let d = 0;
    let balanced = true;
    for (let i = 0; i < s.length - 1; i++) {
      if (s[i] === '(') d++;
      else if (s[i] === ')') d--;
      if (d === 0) { balanced = false; break; }
    }
    if (!balanced) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

// =============================================================================
// Construção de Árvore Estruturada (if / else) + Dobramento de Padrões C#
// =============================================================================

function buildStatementTree(stmts) {
  const cleaned = [];
  for (let i = 0; i < stmts.length; i++) {
    const cur = stmts[i];
    const next = stmts[i + 1];
    if (cur.kind === 'goto' && next && next.kind === 'label' && next.offset === cur.target) {
      continue;
    }
    cleaned.push(cur);
  }

  const labelRefCount = new Map();
  const labelIndex = new Map();
  cleaned.forEach((s, idx) => {
    if (s.kind === 'label') labelIndex.set(s.offset, idx);
    if (s.kind === 'goto' || s.kind === 'ifgoto') {
      labelRefCount.set(s.target, (labelRefCount.get(s.target) || 0) + 1);
    }
    if (s.kind === 'switch') {
      for (const t of s.targets) labelRefCount.set(t, (labelRefCount.get(t) || 0) + 1);
    }
  });

  const buildRange = (start, end) => {
    const nodes = [];
    let i = start;

    while (i < end) {
      const s = cleaned[i];

      if (s.kind === 'ifgoto') {
        const targetIdx = labelIndex.get(s.target);
        if (
          targetIdx !== undefined &&
          targetIdx > i + 1 &&
          targetIdx <= end &&
          canFoldRange(cleaned, i + 1, targetIdx, labelIndex)
        ) {
          const prevBeforeTarget = cleaned[targetIdx - 1];
          const afterIdx = prevBeforeTarget?.kind === 'goto' ? labelIndex.get(prevBeforeTarget.target) : undefined;
          const hasElse =
            afterIdx !== undefined &&
            afterIdx > targetIdx + 1 &&
            afterIdx <= end &&
            (labelRefCount.get(s.target) || 0) === 1 &&
            canFoldRange(cleaned, targetIdx + 1, afterIdx, labelIndex);

          if (hasElse) {
            const thenBody = buildRange(i + 1, targetIdx - 1);
            const elseBody = buildRange(targetIdx + 1, afterIdx);
            labelRefCount.set(s.target, 0);
            labelRefCount.set(prevBeforeTarget.target, Math.max(0, (labelRefCount.get(prevBeforeTarget.target) || 1) - 1));
            nodes.push({ kind: 'if', cond: invertCondition(s.cond), thenBody, elseBody });
            i = afterIdx;
            continue;
          } else {
            const thenBody = buildRange(i + 1, targetIdx);
            labelRefCount.set(s.target, Math.max(0, (labelRefCount.get(s.target) || 1) - 1));
            nodes.push({ kind: 'if', cond: invertCondition(s.cond), thenBody, elseBody: null });
            i = targetIdx;
            continue;
          }
        }
        nodes.push(s);
        i++;
        continue;
      }

      if (s.kind === 'label') {
        if ((labelRefCount.get(s.offset) || 0) > 0) {
          nodes.push(s);
        }
        i++;
        continue;
      }

      nodes.push(s);
      i++;
    }

    return nodes;
  };

  return buildRange(0, cleaned.length);
}

function canFoldRange(stmts, start, end, labelIndex) {
  if (end - start > 220) return false;
  const innerOffsets = new Set();
  for (let i = start; i < end; i++) {
    if (stmts[i].kind === 'label') innerOffsets.add(stmts[i].offset);
  }
  for (let i = 0; i < stmts.length; i++) {
    if (i >= start && i < end) continue;
    const s = stmts[i];
    if ((s.kind === 'goto' || s.kind === 'ifgoto') && innerOffsets.has(s.target)) return false;
    if (s.kind === 'switch' && s.targets.some((t) => innerOffsets.has(t))) return false;
  }
  for (let i = start; i < end; i++) {
    const s = stmts[i];
    if (s.kind === 'ifgoto' || s.kind === 'goto') {
      const idx = labelIndex.get(s.target);
      if (idx !== undefined && idx < start) return false;
    }
  }
  return true;
}

/**
 * Converte sequências `T[] arr0 = new T[2]; arr0[0] = a; arr0[1] = b;` em inicializadores
 * limpos `new T[] { a, b }` diretamente no ponto de uso!
 */
/**
 * Dobra laços clássicos emitidos pelo compilador C# em `while (cond) { ... }` e `do { ... } while (cond);`.
 * Padrão `while`: `goto IL_cond; IL_body: <body> IL_cond: if (cond) goto IL_body;`
 * Padrão `do`:    `IL_body: <body> if (cond) goto IL_body;`
 */
function foldLoopsInTree(nodes) {
  // Recursão primeiro em sub-blocos
  for (const n of nodes) {
    if (n.kind === 'if') {
      foldLoopsInTree(n.thenBody);
      if (n.elseBody) foldLoopsInTree(n.elseBody);
    } else if (n.kind === 'while' || n.kind === 'dowhile') {
      foldLoopsInTree(n.body);
    }
  }

  let changed = true;
  let guard = 0;
  while (changed && guard++ < 8) {
    changed = false;

    for (let i = 0; i < nodes.length; i++) {
      // 1. Padrão clássico `while (cond) { body }`:
      //    nodes[i]   = goto L_cond
      //    nodes[i+1] = label L_body
      //    nodes[j]   = label L_cond
      //    nodes[j+1] = ifgoto (cond) -> L_body
      if (
        nodes[i].kind === 'goto' &&
        i + 3 < nodes.length &&
        nodes[i + 1].kind === 'label'
      ) {
        const condOff = nodes[i].target;
        const bodyOff = nodes[i + 1].offset;

        let condIdx = -1;
        for (let k = i + 2; k < nodes.length - 1; k++) {
          if (nodes[k].kind === 'label' && nodes[k].offset === condOff) {
            condIdx = k;
            break;
          }
        }

        if (
          condIdx > i + 1 &&
          nodes[condIdx + 1]?.kind === 'ifgoto' &&
          nodes[condIdx + 1].target === bodyOff &&
          !labelReferencedOutside(nodes, i, condIdx + 1, bodyOff)
        ) {
          const body = nodes.slice(i + 2, condIdx);
          // Substitui `goto L_cond` dentro do corpo por `continue;` (se houver)
          rewriteLoopContinue(body, condOff);

          // Se nenhum salto externo aponta para condOff, dobramos direto em while!
          if (!labelReferencedOutside(nodes, i, condIdx + 1, condOff)) {
            const whileNode = { kind: 'while', cond: nodes[condIdx + 1].cond, body };
            nodes.splice(i, (condIdx + 2) - i, whileNode);
            changed = true;
            break;
          }
        }
      }

      // 2. Padrão `do { body } while (cond);`:
      //    nodes[i] = label L_body
      //    nodes[j] = ifgoto (cond) -> L_body
      if (nodes[i].kind === 'label') {
        const bodyOff = nodes[i].offset;
        let backIdx = -1;
        for (let k = i + 1; k < nodes.length; k++) {
          if (nodes[k].kind === 'ifgoto' && nodes[k].target === bodyOff) {
            backIdx = k;
            break;
          }
        }
        if (backIdx > i + 1 && !labelReferencedOutside(nodes, i, backIdx, bodyOff)) {
          const body = nodes.slice(i + 1, backIdx);
          const doNode = { kind: 'dowhile', cond: nodes[backIdx].cond, body };
          nodes.splice(i, (backIdx + 1) - i, doNode);
          changed = true;
          break;
        }
      }
    }
  }
}

function labelReferencedOutside(nodes, startIdx, endIdx, targetOffset) {
  const hasRef = (list) => {
    for (const n of list) {
      if ((n.kind === 'goto' || n.kind === 'ifgoto') && n.target === targetOffset) return true;
      if (n.kind === 'switch' && n.targets.includes(targetOffset)) return true;
      if (n.kind === 'if') {
        if (hasRef(n.thenBody) || (n.elseBody && hasRef(n.elseBody))) return true;
      } else if (n.kind === 'while' || n.kind === 'dowhile') {
        if (hasRef(n.body)) return true;
      }
    }
    return false;
  };
  for (let i = 0; i < nodes.length; i++) {
    if (i >= startIdx && i <= endIdx) continue;
    if (hasRef([nodes[i]])) return true;
  }
  return false;
}

function rewriteLoopContinue(nodes, condOffset) {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.kind === 'goto' && n.target === condOffset) {
      nodes[i] = { kind: 'stmt', text: 'continue;' };
    } else if (n.kind === 'if') {
      rewriteLoopContinue(n.thenBody, condOffset);
      if (n.elseBody) rewriteLoopContinue(n.elseBody, condOffset);
    }
  }
}

function foldArrayInitializers(assembly, nodes) {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.kind === 'if') {
      foldArrayInitializers(assembly, n.thenBody);
      if (n.elseBody) foldArrayInitializers(assembly, n.elseBody);
      continue;
    }
    if (n.kind === 'while' || n.kind === 'dowhile') {
      foldArrayInitializers(assembly, n.body);
      continue;
    }

    const m = n.kind === 'stmt' && n.declVar && n.declVar.startsWith('arr') &&
      n.assignRhs && n.assignRhs.match(/^new\s+([^\[\]]+)\[(\d+)\]$/);
    if (!m) continue;

    const arrVar = n.declVar;
    const elemType = m[1];
    const len = Number(m[2]);
    if (len <= 0 || len > 8) continue;

    const zeroVal = getZeroLiteralForType(assembly, elemType);
    const vals = new Array(len).fill(zeroVal);
    let j = i + 1;
    let count = 0;
    while (j < nodes.length && nodes[j].kind === 'stmt' && nodes[j].arrayWriteTarget === arrVar) {
      const idx = nodes[j].arrayWriteIndex;
      if (idx >= 0 && idx < len) {
        vals[idx] = nodes[j].arrayWriteVal;
        count++;
      }
      j++;
    }

    if (count > 0 && j < nodes.length && nodes[j].text && nodes[j].text.includes(arrVar)) {
      const literal = `new ${elemType}[] { ${vals.join(', ')} }`;
      // Só substitui inline se não for usado em mais nenhum outro lugar depois
      let usedLater = false;
      for (let k = j + 1; k < nodes.length; k++) {
        if (nodeContainsIdent(nodes[k], arrVar)) { usedLater = true; break; }
      }
      if (!usedLater) {
        const re = new RegExp(`\\b${escapeRegExp(arrVar)}\\b`, 'g');
        nodes[j].text = nodes[j].text.replace(re, () => literal);
        if (nodes[j].assignRhs) nodes[j].assignRhs = nodes[j].assignRhs.replace(re, () => literal);
        nodes.splice(i, j - i);
        i--;
      }
    }
  }
}

/**
 * Dobra padrões de alto nível C#:
 * 1. `if (cond) { s_X = A; } else { s_X = B; }` -> ternário `(cond ? A : B)` inline!
 * 2. `if (x == null) { } else { ... }` -> `if (x != null) { ... }` (e `x?.Method(...)` para 1 chamada!)
 * 3. `s_X = A; if (A == null) { s_X = B; }` -> `(A ?? B)` inline!
 * 4. `if (a) { if (b) { ... } }` -> `if (a && b) { ... }`!
 */
function foldPatternsInTree(nodes) {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.kind === 'if') {
      foldPatternsInTree(n.thenBody);
      if (n.elseBody) foldPatternsInTree(n.elseBody);
    } else if (n.kind === 'while' || n.kind === 'dowhile') {
      foldPatternsInTree(n.body);
    }
  }

  let changed = true;
  let guard = 0;
  while (changed && guard++ < 8) {
    changed = false;

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];

      // 1. Elimina `if (cond) { } else { body }` invertendo para `if (!cond) { body }`
      if (n.kind === 'if' && n.thenBody.length === 0 && n.elseBody && n.elseBody.length > 0) {
        n.cond = invertCondition(n.cond);
        n.thenBody = n.elseBody;
        n.elseBody = null;
        changed = true;
      }

      // 2. Remove `if (cond) { }` completamente vazio (sem else)
      if (n.kind === 'if' && n.thenBody.length === 0 && !n.elseBody) {
        nodes.splice(i, 1);
        i--;
        changed = true;
        continue;
      }

      // 3. Limpa `s_X/tmp = expr; if (expr/tmp != null) { s_X/tmp.Method(...); }` -> `expr?.Method(...);`
      if (
        n.kind === 'stmt' && n.assignVar && (n.assignVar.startsWith('s_') || n.assignVar.startsWith('tmp')) &&
        i + 1 < nodes.length && nodes[i + 1].kind === 'if' && !nodes[i + 1].elseBody
      ) {
        const sVar = n.assignVar;
        const nextIf = nodes[i + 1];
        if (
          (nextIf.cond === `${n.assignRhs} != null` || nextIf.cond === `${sVar} != null`) &&
          nextIf.thenBody.length === 1 &&
          nextIf.thenBody[0].kind === 'stmt' &&
          nextIf.thenBody[0].text.startsWith(`${sVar}.`) &&
          !usedAfterIndex(nodes, i + 1, sVar)
        ) {
          const callRest = nextIf.thenBody[0].text.slice(sVar.length + 1);
          nodes.splice(i, 2, { kind: 'stmt', text: `${n.assignRhs}?.${callRest}` });
          changed = true;
          continue;
        }
      }

      // 3b. Simplifica `if (x == null) { loc = null; s_X = loc; } else { s_X = expr; }` -> `if (x == null) { s_X = null; } else { s_X = expr; }`
      if (
        n.kind === 'if' && n.elseBody &&
        n.thenBody.length === 2 && n.elseBody.length === 1 &&
        n.thenBody[0].assignVar && n.thenBody[0].assignRhs === 'null' &&
        n.thenBody[1].assignVar?.startsWith('s_') &&
        n.thenBody[1].assignRhs === n.thenBody[0].assignVar &&
        n.thenBody[1].assignVar === n.elseBody[0].assignVar
      ) {
        n.thenBody = [{ ...n.thenBody[1], text: `${n.thenBody[1].assignVar} = null;`, assignRhs: 'null' }];
        changed = true;
      }

      // 4. Dobra `s_X = A; if (A == null) { s_X = B; }` -> `A ?? B` na instrução seguinte!
      if (
        n.kind === 'stmt' && n.isSpill && n.assignVar?.startsWith('s_') &&
        i + 2 < nodes.length && nodes[i + 1].kind === 'if' && !nodes[i + 1].elseBody
      ) {
        const sVar = n.assignVar;
        const nextIf = nodes[i + 1];
        if (
          nextIf.cond === `${n.assignRhs} == null` &&
          nextIf.thenBody.length === 1 &&
          nextIf.thenBody[0].assignVar === sVar &&
          !usedAfterIndex(nodes, i + 2, sVar)
        ) {
          const coalesced = `${n.assignRhs} ?? ${nextIf.thenBody[0].assignRhs}`;
          replaceIdentInNode(nodes[i + 2], sVar, coalesced);
          nodes.splice(i, 2);
          i--;
          changed = true;
          continue;
        }
      }

      // 5. Dobra Ternário: `if (cond) { s_X = A; } else { s_X = B; }` -> `(cond ? A : B)`
      if (
        n.kind === 'if' && n.elseBody &&
        n.thenBody.length === 1 && n.elseBody.length === 1 &&
        n.thenBody[0].assignVar && n.thenBody[0].assignVar.startsWith('s_') &&
        n.thenBody[0].assignVar === n.elseBody[0].assignVar &&
        i + 1 < nodes.length &&
        nodeContainsIdent(nodes[i + 1], n.thenBody[0].assignVar) &&
        !usedAfterIndex(nodes, i + 1, n.thenBody[0].assignVar)
      ) {
        const sVar = n.thenBody[0].assignVar;
        let cond = n.cond;
        let trueVal = n.thenBody[0].assignRhs;
        let falseVal = n.elseBody[0].assignRhs;

        // Deixa mais natural: se cond for `x == null`, inverte para `x != null ? falseVal : trueVal`
        if (cond.endsWith(' == null')) {
          cond = invertCondition(cond);
          [trueVal, falseVal] = [falseVal, trueVal];
        } else if (cond.startsWith('!')) {
          cond = invertCondition(cond);
          [trueVal, falseVal] = [falseVal, trueVal];
        }

        // Caso especial `x != null ? x.Prop : 0` -> `x?.Prop ?? 0` ou ternário limpo
        let ternary;
        if (trueVal === 'true' && falseVal === 'false') {
          ternary = cond;
        } else if (trueVal === 'false' && falseVal === 'true') {
          ternary = invertCondition(cond);
        } else {
          ternary = `(${cond} ? ${trueVal} : ${falseVal})`;
        }

        replaceIdentInNode(nodes[i + 1], sVar, ternary);
        nodes.splice(i, 1);
        i--;
        changed = true;
        continue;
      }

      // 6. Combina `if (A) { if (B) { body } }` em `if (A && B) { body }`!
      if (
        n.kind === 'if' && !n.elseBody &&
        n.thenBody.length === 1 &&
        n.thenBody[0].kind === 'if' && !n.thenBody[0].elseBody
      ) {
        const inner = n.thenBody[0];
        const left = n.cond.includes(' || ') ? `(${n.cond})` : n.cond;
        const right = inner.cond.includes(' || ') ? `(${inner.cond})` : inner.cond;
        n.cond = `${left} && ${right}`;
        n.thenBody = inner.thenBody;
        changed = true;
      }
    }
  }
}

function nodeContainsIdent(node, ident) {
  const re = new RegExp(`\\b${escapeRegExp(ident)}\\b`);
  if (node.kind === 'if') {
    return re.test(node.cond) ||
      node.thenBody.some((c) => nodeContainsIdent(c, ident)) ||
      (node.elseBody ? node.elseBody.some((c) => nodeContainsIdent(c, ident)) : false);
  }
  if (node.kind === 'while' || node.kind === 'dowhile') {
    return re.test(node.cond) || node.body.some((c) => nodeContainsIdent(c, ident));
  }
  return Boolean(
    (node.text && re.test(node.text)) ||
    (node.cond && re.test(node.cond)) ||
    (node.expr && re.test(node.expr))
  );
}

function usedAfterIndex(nodes, afterIdx, ident) {
  for (let k = afterIdx + 1; k < nodes.length; k++) {
    if (nodeContainsIdent(nodes[k], ident)) return true;
  }
  return false;
}

function replaceIdentInNode(node, ident, replacement) {
  const re = new RegExp(`\\b${escapeRegExp(ident)}\\b`, 'g');
  if (node.text) node.text = node.text.replace(re, () => replacement);
  if (node.cond) node.cond = node.cond.replace(re, () => replacement);
  if (node.expr) node.expr = node.expr.replace(re, () => replacement);
  if (node.assignRhs) node.assignRhs = node.assignRhs.replace(re, () => replacement);
  if (node.kind === 'if') {
    for (const c of node.thenBody) replaceIdentInNode(c, ident, replacement);
    if (node.elseBody) for (const c of node.elseBody) replaceIdentInNode(c, ident, replacement);
  } else if (node.kind === 'while' || node.kind === 'dowhile') {
    for (const c of node.body) replaceIdentInNode(c, ident, replacement);
  }
}

/**
 * Garante escopo C# válido: qualquer variável (`s_X` ou local) usada fora do bloco
 * onde foi declarada (ou usada por `out`/`ref` antes da primeira atribuição) é declarada no topo!
 */
function hoistOutOfScopeDecls(rootNodes, usedBeforeDecl, varTypeMap) {
  const toHoist = new Set(usedBeforeDecl);

  // Coleta quaisquer `s_X` remanescentes que não puderam ser dobrados em ternário
  const collectSpills = (nodes) => {
    for (const n of nodes) {
      if (n.isSpill && n.assignVar) toHoist.add(n.assignVar);
      if (n.kind === 'if') {
        collectSpills(n.thenBody);
        if (n.elseBody) collectSpills(n.elseBody);
      } else if (n.kind === 'while' || n.kind === 'dowhile') {
        collectSpills(n.body);
      }
    }
  };
  collectSpills(rootNodes);

  // Verifica se algum local declarado dentro de um `if`/`else` é referenciado após esse `if`
  const checkScope = (nodes) => {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.kind === 'if') {
        const innerDecls = new Set();
        collectDeclaredVars(n.thenBody, innerDecls);
        if (n.elseBody) collectDeclaredVars(n.elseBody, innerDecls);

        for (const v of innerDecls) {
          if (usedAfterIndex(nodes, i, v)) toHoist.add(v);
        }
        checkScope(n.thenBody);
        if (n.elseBody) checkScope(n.elseBody);
      } else if (n.kind === 'while' || n.kind === 'dowhile') {
        const innerDecls = new Set();
        collectDeclaredVars(n.body, innerDecls);
        for (const v of innerDecls) {
          if (usedAfterIndex(nodes, i, v)) toHoist.add(v);
        }
        checkScope(n.body);
      }
    }
  };
  checkScope(rootNodes);

  // Converte declarações dessas variáveis dentro da árvore em atribuições simples
  const stripHoistedDecls = (nodes) => {
    for (const n of nodes) {
      if (n.declVar && toHoist.has(n.declVar)) {
        n.text = `${n.declVar} = ${n.assignRhs};`;
        n.declVar = null;
      }
      if (n.kind === 'if') {
        stripHoistedDecls(n.thenBody);
        if (n.elseBody) stripHoistedDecls(n.elseBody);
      } else if (n.kind === 'while' || n.kind === 'dowhile') {
        stripHoistedDecls(n.body);
      }
    }
  };
  stripHoistedDecls(rootNodes);

  // Emite declarações limpas no topo (sem `= default;` artificial) apenas para variáveis realmente usadas fora de escopo
  const declLines = [];
  for (const v of toHoist) {
    if (!rootNodes.some((n) => nodeContainsIdent(n, v))) continue;
    const t = varTypeMap.get(v);
    const typeLabel = t && !t.includes('<>') && t !== 'object' ? t : 'object';
    declLines.push(`${typeLabel} ${v};`);
  }
  return declLines;
}

function collectDeclaredVars(nodes, outSet) {
  for (const n of nodes) {
    if (n.declVar) outSet.add(n.declVar);
    if (n.kind === 'if') {
      collectDeclaredVars(n.thenBody, outSet);
      if (n.elseBody) collectDeclaredVars(n.elseBody, outSet);
    } else if (n.kind === 'while' || n.kind === 'dowhile') {
      collectDeclaredVars(n.body, outSet);
    }
  }
}

function renderTreeToLines(assembly, nodes, indent, out) {
  for (const n of nodes) {
    if (n.kind === 'if') {
      out.push(`${indent}if (${n.cond})`);
      out.push(`${indent}{`);
      renderTreeToLines(assembly, n.thenBody, indent + '    ', out);
      out.push(`${indent}}`);
      if (n.elseBody && n.elseBody.length > 0) {
        out.push(`${indent}else`);
        out.push(`${indent}{`);
        renderTreeToLines(assembly, n.elseBody, indent + '    ', out);
        out.push(`${indent}}`);
      }
      continue;
    }

    if (n.kind === 'while') {
      out.push(`${indent}while (${n.cond})`);
      out.push(`${indent}{`);
      renderTreeToLines(assembly, n.body, indent + '    ', out);
      out.push(`${indent}}`);
      continue;
    }

    if (n.kind === 'dowhile') {
      out.push(`${indent}do`);
      out.push(`${indent}{`);
      renderTreeToLines(assembly, n.body, indent + '    ', out);
      out.push(`${indent}}`);
      out.push(`${indent}while (${n.cond});`);
      continue;
    }

    if (n.kind === 'label') {
      out.push(`${indent}${n.label}:`);
      continue;
    }

    if (n.kind === 'goto') {
      out.push(`${indent}goto ${n.label};`);
      continue;
    }

    if (n.kind === 'ifgoto') {
      out.push(`${indent}if (${n.cond}) goto ${n.label};`);
      continue;
    }

    if (n.kind === 'switch') {
      out.push(`${indent}switch (${n.expr})`);
      out.push(`${indent}{`);
      n.targets.forEach((t, idx) => {
        const realVal = idx + (n.caseOffset || 0);
        const caseLit = assembly.formatEnumLiteral(n.exprType, realVal) || String(realVal);
        out.push(`${indent}    case ${caseLit}: goto IL_${t.toString(16).padStart(4, '0')};`);
      });
      out.push(`${indent}}`);
      continue;
    }

    if (n.kind === 'stmt' || n.kind === 'return') {
      out.push(`${indent}${n.text}`);
    }
  }
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
