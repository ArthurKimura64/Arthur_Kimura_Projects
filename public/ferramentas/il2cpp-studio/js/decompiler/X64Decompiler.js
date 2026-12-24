import { disassembleX64 } from './X64Disassembler.js';
import { buildControlFlowGraph } from './CfgBuilder.js';

/**
 * X64Decompiler.js
 * Converte instruções x86-64 decodificadas + CFG + SymbolIndex (metadados do Unity)
 * em pseudocódigo C# legível com:
 * - Mapeamento da ABI Windows x64 (rcx/rdx/r8/r9 e xmm0..xmm3 -> this e parâmetros reais)
 * - Resolução de campos por offset ([this + 0x24] -> this.health)
 * - Resolução de chamadas (CALL rel32 -> Classe.Metodo(...)) e tail calls (JMP -> return ...)
 * - Leitura de constantes float/double reais da seção .rdata
 * - Reconstrução de condições (if / else / while / return)
 */

// Normaliza sub-registradores (eax, ax, al -> rax; r8d, r8b -> r8) para rastrear fluxo de valores
const REG_FAMILY = {
  rax: 'rax', eax: 'rax', ax: 'rax', al: 'rax', ah: 'rax',
  rcx: 'rcx', ecx: 'rcx', cx: 'rcx', cl: 'rcx', ch: 'rcx',
  rdx: 'rdx', edx: 'rdx', dx: 'rdx', dl: 'rdx', dh: 'rdx',
  rbx: 'rbx', ebx: 'rbx', bx: 'rbx', bl: 'rbx', bh: 'rbx',
  rsp: 'rsp', esp: 'rsp', sp: 'rsp', spl: 'rsp',
  rbp: 'rbp', ebp: 'rbp', bp: 'rbp', bpl: 'rbp',
  rsi: 'rsi', esi: 'rsi', si: 'rsi', sil: 'rsi',
  rdi: 'rdi', edi: 'rdi', di: 'rdi', dil: 'rdi',
  r8: 'r8', r8d: 'r8', r8w: 'r8', r8b: 'r8',
  r9: 'r9', r9d: 'r9', r9w: 'r9', r9b: 'r9',
  r10: 'r10', r10d: 'r10', r10w: 'r10', r10b: 'r10',
  r11: 'r11', r11d: 'r11', r11w: 'r11', r11b: 'r11',
  r12: 'r12', r12d: 'r12', r12w: 'r12', r12b: 'r12',
  r13: 'r13', r13d: 'r13', r13w: 'r13', r13b: 'r13',
  r14: 'r14', r14d: 'r14', r14w: 'r14', r14b: 'r14',
  r15: 'r15', r15d: 'r15', r15w: 'r15', r15b: 'r15'
};

function normReg(reg) {
  if (!reg) return '';
  return REG_FAMILY[reg] || reg;
}

const COND_MAP = {
  je: '==', jne: '!=',
  jl: '<', jle: '<=', jg: '>', jge: '>=',
  jb: '<', jbe: '<=', ja: '>', jae: '>=',
  js: '< 0', jns: '>= 0'
};

const INVERT_COND = {
  '==': '!=', '!=': '==',
  '<': '>=', '<=': '>', '>': '<=', '>=': '<'
};

const FLOAT_TYPES = new Set(['float', 'double', 'Single', 'Double']);

export function decompileMethod(peParser, symbolIndex, typeDef, method, options = {}) {
  const { showComments = false } = options;

  if (!peParser || method.fileOffset === null || method.fileOffset < 0) {
    return {
      ok: false,
      instructions: [],
      cfg: { blocks: [] },
      bodyLines: ['// Método sem endereço nativo vinculado (abstrato, interface ou genérico aberto).']
    };
  }

  const byteLength = symbolIndex.getMethodByteLength(method, 3072);
  const rawBytes = peParser.reader.readBytes(method.fileOffset, byteLength);
  const instructions = disassembleX64(rawBytes, method.rva, peParser.imageBase, true);
  const cfg = buildControlFlowGraph(instructions);

  const isStatic = (method.flags & 0x0010) !== 0;
  const retType = method.resolvedReturnType || 'void';
  const returnsVoid = retType === 'void' || method.name === '.ctor' || method.name === '.cctor';
  const returnsFloat = FLOAT_TYPES.has(retType);
  const fieldMap = symbolIndex.getFieldMapForType(typeDef);

  // Estado inicial dos registradores segundo Windows x64 ABI + IL2CPP
  const initialRegExpr = new Map();
  const intArgRegs = ['rcx', 'rdx', 'r8', 'r9'];
  const floatArgRegs = ['xmm0', 'xmm1', 'xmm2', 'xmm3'];
  let argSlot = 0;

  if (!isStatic) {
    initialRegExpr.set('rcx', 'this');
    argSlot = 1;
  }

  for (const p of method.parameters) {
    const pType = p.resolvedType || '';
    if (argSlot < 4) {
      if (FLOAT_TYPES.has(pType)) {
        initialRegExpr.set(floatArgRegs[argSlot], p.name);
      } else {
        initialRegExpr.set(intArgRegs[argSlot], p.name);
      }
    }
    argSlot++;
  }

  // Registradores que carregam o ponteiro `this` (muitas vezes o compilador faz `mov rbx, rcx` no prólogo!)
  const initialThisAliases = new Set(isStatic ? [] : ['rcx']);
  const exitStates = new Array(cfg.blocks.length).fill(null);

  // Propaga estado por bloco básico isolando ramos if/else (sem vazar mutações de um ramo para o outro)
  const blockStatements = cfg.blocks.map((blk, blkIdx) => {
    let regExpr;
    let thisAliases;

    if (blkIdx === 0) {
      regExpr = new Map(initialRegExpr);
      thisAliases = new Set(initialThisAliases);
    } else {
      const readyPreds = (blk.predecessors || []).filter((pId) => pId < blkIdx && exitStates[pId]);
      if (readyPreds.length === 1) {
        const prev = exitStates[readyPreds[0]];
        regExpr = new Map(prev.regExpr);
        thisAliases = new Set(prev.thisAliases);
      } else if (readyPreds.length > 1) {
        // Ponto de convergência (após if/else ou loop): mantém apenas valores idênticos em todos os caminhos
        const first = exitStates[readyPreds[0]];
        regExpr = new Map();
        for (const [k, v] of first.regExpr.entries()) {
          if (readyPreds.every((pId) => exitStates[pId].regExpr.get(k) === v)) {
            regExpr.set(k, v);
          }
        }
        thisAliases = new Set();
        for (const alias of first.thisAliases) {
          if (readyPreds.every((pId) => exitStates[pId].thisAliases.has(alias))) {
            thisAliases.add(alias);
          }
        }
      } else {
        regExpr = new Map(initialRegExpr);
        thisAliases = new Set(initialThisAliases);
      }
    }

    const res = liftBlock(blk, {
      symbolIndex,
      fieldMap,
      regExpr,
      thisAliases,
      returnsVoid,
      returnsFloat,
      showComments
    });
    exitStates[blkIdx] = { regExpr, thisAliases };
    return res;
  });

  // Estruturação simples do CFG (converte padrões comuns em if / else / goto)
  const bodyLines = structureCfgToCSharp(cfg.blocks, blockStatements, showComments);

  return {
    ok: true,
    byteLength,
    instructions,
    cfg,
    bodyLines
  };
}

function liftBlock(blk, ctx) {
  const { symbolIndex, fieldMap, regExpr, thisAliases, returnsVoid, returnsFloat, showComments } = ctx;
  const lines = [];
  let lastCmp = null; // { left, right, isTestZero }
  let branchCondition = null;
  let branchTarget = null;
  let endsWithReturn = false;

  // Rastreia registradores salvos no prólogo para filtrar boilerplate
  const savedNonVolatile = new Set();

  for (let i = 0; i < blk.instructions.length; i++) {
    const insn = blk.instructions[i];
    const mn = insn.mnemonic;
    const [op0, op1, op2] = insn.ops;

    // Ignora NOP / INT3 / ajustes triviais de pilha (prólogo/epílogo)
    if (mn === 'nop' || mn === 'int3' || mn === 'leave') continue;
    if (mn === 'push' && op0?.type === 'reg' && ['rbx', 'rbp', 'rsi', 'rdi', 'r12', 'r13', 'r14', 'r15'].includes(op0.reg)) {
      savedNonVolatile.add(op0.reg);
      continue;
    }
    if (mn === 'pop' && op0?.type === 'reg' && ['rbx', 'rbp', 'rsi', 'rdi', 'r12', 'r13', 'r14', 'r15'].includes(op0.reg)) {
      continue;
    }
    if ((mn === 'sub' || mn === 'add') && op0?.type === 'reg' && op0.reg === 'rsp') {
      continue;
    }
    // Ignora salvamento de shadow space do Windows x64: mov [rsp + 0x..], reg
    if (mn === 'mov' && op0?.type === 'mem' && op0.base === 'rsp' && op1?.type === 'reg' && ['rbx', 'rbp', 'rsi', 'rdi', 'r12', 'r13', 'r14', 'r15'].includes(op1.reg)) {
      continue;
    }
    if (mn === 'mov' && op1?.type === 'mem' && op1.base === 'rsp' && op0?.type === 'reg' && ['rbx', 'rbp', 'rsi', 'rdi', 'r12', 'r13', 'r14', 'r15'].includes(op0.reg)) {
      continue;
    }

    // --- MOV / MOVZX / MOVSX / MOVSXD / MOVSS / MOVSD / VMOVSS / VMOVSD ---
    if (
      mn === 'mov' || mn === 'movzx' || mn === 'movsx' || mn === 'movsxd' ||
      mn === 'movss' || mn === 'movsd' || mn === 'movaps' || mn === 'movups' ||
      mn === 'vmovss' || mn === 'vmovsd' || mn === 'vmovaps' || mn === 'movq' || mn === 'movd'
    ) {
      const isDouble = mn.endsWith('sd') || mn.endsWith('pd');
      const isFloat = mn.endsWith('ss') || mn.endsWith('ps') || isDouble;
      const srcVal = resolveOperandValue(op1, regExpr, thisAliases, fieldMap, symbolIndex, isFloat, isDouble);

      if (op0?.type === 'reg') {
        const dstNorm = normReg(op0.reg);
        const srcNorm = op1?.type === 'reg' ? normReg(op1.reg) : '';

        // Propaga alias de `this` (ex: mov rbx, rcx)
        if (srcNorm && thisAliases.has(srcNorm)) {
          thisAliases.add(dstNorm);
          regExpr.set(dstNorm, 'this');
          continue;
        } else {
          thisAliases.delete(dstNorm);
        }

        regExpr.set(dstNorm, srcVal);

        // Emite variável local apenas se for leitura de memória/campo significativa e não usada só no retorno
        if (op1?.type === 'mem' && !op1.isRipRelative && op1.base !== 'rsp' && srcVal.includes('.')) {
          // Mantemos em regExpr para dobramento de expressões (constant/expression folding)
        }
      } else if (op0?.type === 'mem') {
        const dstStr = resolveMemoryTarget(op0, regExpr, thisAliases, fieldMap);
        if (dstStr && !dstStr.startsWith('stack_')) {
          lines.push(`${dstStr} = ${srcVal};`);
        }
      }
      continue;
    }

    // --- LEA ---
    if (mn === 'lea' && op0?.type === 'reg' && op1?.type === 'mem') {
      const dstNorm = normReg(op0.reg);
      thisAliases.delete(dstNorm);
      if (op1.isRipRelative && op1.ripTargetRva !== null) {
        const sym = symbolIndex.lookupMethodByRva(op1.ripTargetRva);
        regExpr.set(dstNorm, sym ? sym.fullName : `global_0x${op1.ripTargetRva.toString(16)}`);
      } else if (op1.base && !op1.index) {
        const baseName = regExpr.get(normReg(op1.base)) || op1.base;
        const field = thisAliases.has(normReg(op1.base)) ? fieldMap.get(op1.disp) : null;
        regExpr.set(dstNorm, field ? `ref this.${field.name}` : `(${baseName} + 0x${op1.disp.toString(16)})`);
      } else {
        regExpr.set(dstNorm, `&${resolveMemoryTarget(op1, regExpr, thisAliases, fieldMap)}`);
      }
      continue;
    }

    // --- XOR reg, reg (idioma padrão de zerar registrador: xor eax, eax -> 0; xorps xmm0, xmm0 -> 0f) ---
    if ((mn === 'xor' || mn === 'xorps' || mn === 'xorpd' || mn === 'pxor' || mn === 'vxorps' || mn === 'vxorpd') && op0?.type === 'reg') {
      const dstNorm = normReg(op0.reg);
      const isZeroSelf =
        (op1?.type === 'reg' && normReg(op1.reg) === dstNorm) ||
        (op1?.type === 'reg' && op2?.type === 'reg' && normReg(op1.reg) === normReg(op2.reg));

      if (isZeroSelf) {
        thisAliases.delete(dstNorm);
        const zeroLiteral = mn.includes('ps') ? '0f' : (mn.includes('pd') ? '0d' : '0');
        regExpr.set(dstNorm, zeroLiteral);
        continue;
      }
    }

    // --- Aritmética Inteira & Ponto Flutuante ---
    const binOpMap = {
      add: '+', sub: '-', imul: '*', and: '&', or: '|', xor: '^',
      shl: '<<', sal: '<<', shr: '>>', sar: '>>',
      addss: '+', subss: '-', mulss: '*', divss: '/',
      addsd: '+', subsd: '-', mulsd: '*', divsd: '/',
      vaddss: '+', vsubss: '-', vmulss: '*', vdivss: '/',
      vaddsd: '+', vsubsd: '-', vmulsd: '*', vdivsd: '/'
    };
    if (binOpMap[mn] && op0?.type === 'reg') {
      const symbol = binOpMap[mn];
      const dstNorm = normReg(op0.reg);
      const isDouble = mn.endsWith('sd');
      const isFloat = mn.endsWith('ss') || isDouble;

      let lhsExpr, rhsExpr;
      if (op2) {
        // 3 operandos (ex: vaddss xmm0, xmm1, xmm2 ou imul eax, ecx, 10)
        lhsExpr = resolveOperandValue(op1, regExpr, thisAliases, fieldMap, symbolIndex, isFloat, isDouble);
        rhsExpr = resolveOperandValue(op2, regExpr, thisAliases, fieldMap, symbolIndex, isFloat, isDouble);
      } else {
        lhsExpr = regExpr.get(dstNorm) || op0.reg;
        rhsExpr = resolveOperandValue(op1, regExpr, thisAliases, fieldMap, symbolIndex, isFloat, isDouble);
      }

      thisAliases.delete(dstNorm);
      regExpr.set(dstNorm, `(${lhsExpr} ${symbol} ${rhsExpr})`);
      continue;
    }

    // INC / DEC / NEG / NOT
    if ((mn === 'inc' || mn === 'dec' || mn === 'neg' || mn === 'not') && op0) {
      const val = resolveOperandValue(op0, regExpr, thisAliases, fieldMap, symbolIndex, false, false);
      const newExpr =
        mn === 'inc' ? `(${val} + 1)` :
        mn === 'dec' ? `(${val} - 1)` :
        mn === 'neg' ? `(-${val})` : `(~${val})`;
      if (op0.type === 'reg') {
        regExpr.set(normReg(op0.reg), newExpr);
      } else if (op0.type === 'mem') {
        const dst = resolveMemoryTarget(op0, regExpr, thisAliases, fieldMap);
        lines.push(`${dst} = ${newExpr};`);
      }
      continue;
    }

    // Conversões int <-> float
    if (mn === 'cvtsi2ss' || mn === 'cvtsi2sd' || mn === 'cvttss2si' || mn === 'cvttsd2si' || mn === 'cvtss2sd' || mn === 'cvtsd2ss') {
      if (op0?.type === 'reg') {
        const cast =
          mn === 'cvtsi2ss' || mn === 'cvtsd2ss' ? '(float)' :
          mn === 'cvtsi2sd' || mn === 'cvtss2sd' ? '(double)' : '(int)';
        const src = resolveOperandValue(op1, regExpr, thisAliases, fieldMap, symbolIndex, false, false);
        regExpr.set(normReg(op0.reg), `${cast}${src}`);
      }
      continue;
    }

    // --- Comparações (CMP / TEST / UCOMISS / UCOMISD) ---
    if (mn === 'cmp' || mn === 'ucomiss' || mn === 'ucomisd' || mn === 'comiss' || mn === 'comisd' || mn === 'vucomiss' || mn === 'vucomisd') {
      const isDouble = mn.endsWith('sd');
      const isFloat = mn.includes('comi');
      const left = resolveOperandValue(op0, regExpr, thisAliases, fieldMap, symbolIndex, isFloat, isDouble);
      const right = resolveOperandValue(op1, regExpr, thisAliases, fieldMap, symbolIndex, isFloat, isDouble);
      lastCmp = { left, right, isTestZero: false };
      continue;
    }
    if (mn === 'test') {
      const left = resolveOperandValue(op0, regExpr, thisAliases, fieldMap, symbolIndex, false, false);
      const right = resolveOperandValue(op1, regExpr, thisAliases, fieldMap, symbolIndex, false, false);
      if (left === right) {
        lastCmp = { left, right: '0', isTestZero: true };
      } else {
        lastCmp = { left: `(${left} & ${right})`, right: '0', isTestZero: true };
      }
      continue;
    }

    // SETcc (ex: sete al -> al = (a == b))
    if (mn.startsWith('set') && op0?.type === 'reg' && lastCmp) {
      const jccEquiv = 'j' + mn.slice(3);
      const cmpOp = COND_MAP[jccEquiv] || '==';
      regExpr.set(normReg(op0.reg), `(${lastCmp.left} ${cmpOp} ${lastCmp.right})`);
      continue;
    }

    // --- CALL (chamada a outro método C# ou helper do runtime IL2CPP) ---
    if (insn.isCall) {
      const callInfo = formatCallExpression(insn, regExpr, symbolIndex);
      if (callInfo.returnsValue) {
        const resVar = `v_${insn.rva.toString(16)}`;
        lines.push(`var ${resVar} = ${callInfo.callText};`);
        regExpr.set(callInfo.retReg, resVar);
      } else {
        lines.push(`${callInfo.callText};`);
      }
      continue;
    }

    // --- Tail-call JMP para fora da função (compiladores MSVC/Clang otimizam `return OutroMetodo()` como `jmp`) ---
    if (insn.isJump && insn.targetRva !== null) {
      const externalMethod = symbolIndex.lookupMethodByRva(insn.targetRva);
      if (externalMethod) {
        const callInfo = formatCallExpression(insn, regExpr, symbolIndex);
        lines.push(returnsVoid ? `${callInfo.callText};` : `return ${callInfo.callText};`);
        if (returnsVoid) lines.push('return;');
        endsWithReturn = true;
        continue;
      }
    }

    // --- Salto Condicional (Jcc) ---
    if (insn.isCondJump) {
      const cmpOp = COND_MAP[insn.cond] || '!=';
      if (lastCmp) {
        branchCondition =
          cmpOp === '< 0' || cmpOp === '>= 0'
            ? `${lastCmp.left} ${cmpOp}`
            : `${lastCmp.left} ${cmpOp} ${lastCmp.right}`;
      } else {
        branchCondition = `cond_${insn.cond}`;
      }
      branchTarget = insn.targetRva;
      continue;
    }

    // --- RET ---
    if (insn.isRet) {
      endsWithReturn = true;
      if (returnsVoid) {
        // Evita emitir `return;` redundante se for a última linha do único bloco
        lines.push('return;');
      } else {
        const retReg = returnsFloat ? 'xmm0' : 'rax';
        const retVal = regExpr.get(retReg) || retReg;
        lines.push(`return ${stripOuterParens(retVal)};`);
      }
      continue;
    }
  }

  return {
    lines,
    branchCondition,
    branchTarget,
    endsWithReturn
  };
}

function formatCallExpression(insn, regExpr, symbolIndex) {
  const intRegs = ['rcx', 'rdx', 'r8', 'r9'];
  const floatRegs = ['xmm0', 'xmm1', 'xmm2', 'xmm3'];

  if (insn.targetRva !== null) {
    const sym = symbolIndex.lookupMethodByRva(insn.targetRva);
    if (sym) {
      const m = sym.method;
      const args = [];
      let slot = 0;
      let receiver = sym.typeDef.name;

      if (!sym.isStatic) {
        receiver = stripOuterParens(regExpr.get('rcx') || 'this');
        slot = 1;
      }

      for (const p of m.parameters) {
        if (slot < 4) {
          const isF = FLOAT_TYPES.has(p.resolvedType || '');
          const rName = isF ? floatRegs[slot] : intRegs[slot];
          args.push(stripOuterParens(regExpr.get(rName) || rName));
        } else {
          args.push(p.name);
        }
        slot++;
      }

      const retType = m.resolvedReturnType || 'void';
      const returnsValue = retType !== 'void' && m.name !== '.ctor';
      const retReg = FLOAT_TYPES.has(retType) ? 'xmm0' : 'rax';
      const callName = m.name === '.ctor' ? `new ${sym.typeDef.name}` : `${receiver}.${m.name}`;

      return {
        callText: `${callName}(${args.join(', ')})`,
        returnsValue,
        retReg
      };
    }

    return {
      callText: `sub_${insn.targetRva.toString(16).toUpperCase()}(${stripOuterParens(regExpr.get('rcx') || '')})`,
      returnsValue: true,
      retReg: 'rax'
    };
  }

  // Chamada indireta (virtual / vtable / interface)
  const targetStr = insn.opStr || 'vtable_fn';
  return {
    callText: `InvokeVirtual(${targetStr})`,
    returnsValue: true,
    retReg: 'rax'
  };
}

function resolveOperandValue(op, regExpr, thisAliases, fieldMap, symbolIndex, isFloat, isDouble) {
  if (!op) return '0';

  if (op.type === 'reg') {
    const n = normReg(op.reg);
    return regExpr.get(n) || op.reg;
  }

  if (op.type === 'imm') {
    return String(op.value);
  }

  if (op.type === 'imm64') {
    return `0x${op.value.toString(16)}L`;
  }

  if (op.type === 'mem') {
    if (op.isRipRelative && op.ripTargetRva !== null) {
      if (isFloat || isDouble) {
        const c = symbolIndex.readFloatConstant(op.ripTargetRva, isDouble);
        if (c !== null) return c;
      }
      return `data_0x${op.ripTargetRva.toString(16)}`;
    }
    return resolveMemoryTarget(op, regExpr, thisAliases, fieldMap);
  }

  return '0';
}

function resolveMemoryTarget(op, regExpr, thisAliases, fieldMap) {
  if (op.base === 'rsp') {
    return `stack_0x${Math.abs(op.disp).toString(16)}`;
  }

  if (op.base && !op.index) {
    const baseNorm = normReg(op.base);
    if (thisAliases.has(baseNorm)) {
      const field = fieldMap.get(op.disp);
      if (field) return `this.${field.name}`;
      return `this.field_0x${op.disp.toString(16)}`;
    }

    const baseExpr = stripOuterParens(regExpr.get(baseNorm) || op.base);
    if (op.disp === 0) return `*${baseExpr}`;
    return `${baseExpr}.field_0x${op.disp.toString(16)}`;
  }

  if (op.base && op.index) {
    const baseExpr = stripOuterParens(regExpr.get(normReg(op.base)) || op.base);
    const idxExpr = stripOuterParens(regExpr.get(normReg(op.index)) || op.index);
    return `${baseExpr}[${idxExpr}]`;
  }

  return `mem_0x${(op.disp >>> 0).toString(16)}`;
}

function stripOuterParens(expr) {
  if (typeof expr !== 'string') return String(expr);
  if (expr.startsWith('(') && expr.endsWith(')')) {
    return expr.slice(1, -1);
  }
  return expr;
}

function invertCondition(cond) {
  if (!cond) return 'false';
  for (const [op, inv] of Object.entries(INVERT_COND)) {
    const token = ` ${op} `;
    if (cond.includes(token)) {
      return cond.replace(token, ` ${inv} `);
    }
  }
  return `!(${cond})`;
}

/**
 * Converte o grafo de blocos básicos em código C# estruturado (if / else / while / labels).
 */
function structureCfgToCSharp(blocks, blockStatements, showComments) {
  if (blocks.length === 0) {
    return ['// Função vazia ou sem instruções decodificáveis.'];
  }

  // Caso simples: 1 bloco único sem desvios (getters, setters, cálculos diretos)
  if (blocks.length === 1) {
    const lines = [...blockStatements[0].lines];
    if (lines.length > 1 && lines[lines.length - 1] === 'return;') {
      lines.pop();
    }
    if (lines.length === 0) {
      return ['// (corpo vazio)'];
    }
    return lines;
  }

  const out = [];
  const emitted = new Set();

  for (let i = 0; i < blocks.length; i++) {
    if (emitted.has(i)) continue;
    const blk = blocks[i];
    const st = blockStatements[i];

    if (blk.isLoopHeader) {
      out.push(`// Loop header (Block ${i} @ 0x${blk.startRva.toString(16).toUpperCase()})`);
      out.push(`L_${i}:`);
    } else if (blk.predecessors.length > 1 || (i > 0 && !emitted.has(i - 1))) {
      if (showComments) {
        out.push(`// Block ${i} @ 0x${blk.startRva.toString(16).toUpperCase()}`);
      }
      if (blk.predecessors.length > 1) {
        out.push(`L_${i}:`);
      }
    }

    for (const line of st.lines) {
      out.push(line);
    }
    emitted.add(i);

    // Padrão clássico de `if (cond) { bloco_seguinte }`:
    // Quando o salto condicional pula para frente sobre o bloco imediato (i + 1)
    if (st.branchCondition && blk.succTrue !== null && blk.succFalse === i + 1) {
      const skipTarget = blk.succTrue;
      const bodyBlk = blocks[i + 1];
      const bodySt = blockStatements[i + 1];

      // Verifica se o bloco (i + 1) é um corpo limpo de `if` que converge em skipTarget ou retorna
      if (
        bodyBlk &&
        !emitted.has(i + 1) &&
        (bodyBlk.succUncond === skipTarget || bodySt.endsWithReturn) &&
        bodyBlk.succTrue === null
      ) {
        out.push(`if (${invertCondition(st.branchCondition)})`);
        out.push('{');
        for (const inner of bodySt.lines) {
          out.push(`    ${inner}`);
        }
        out.push('}');
        emitted.add(i + 1);
        continue;
      }

      out.push(`if (${st.branchCondition}) goto L_${skipTarget};`);
    } else if (blk.hasBackEdgeTo !== null && st.branchCondition) {
      out.push(`if (${st.branchCondition}) goto L_${blk.hasBackEdgeTo}; // loop back-edge`);
    } else if (blk.succUncond !== null && blk.succUncond !== i + 1 && !st.endsWithReturn) {
      out.push(`goto L_${blk.succUncond};`);
    }
  }

  return out.length > 0 ? out : ['// (corpo otimizado ou vazio)'];
}
