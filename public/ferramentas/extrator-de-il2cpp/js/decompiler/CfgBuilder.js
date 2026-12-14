/**
 * CfgBuilder.js
 * Divide uma sequência linear de instruções x86-64 em Blocos Básicos (Basic Blocks)
 * e constrói o Grafo de Fluxo de Controle (CFG), identificando desvios condicionais,
 * loops (back-edges) e blocos de retorno.
 */
export function buildControlFlowGraph(instructions) {
  if (!instructions || instructions.length === 0) {
    return { blocks: [], rvaToBlockId: new Map() };
  }

  const startRva = instructions[0].rva;
  const endRva = instructions[instructions.length - 1].rva + instructions[instructions.length - 1].length;

  // 1. Descobre todos os líderes (RVAs que iniciam um bloco básico)
  const leaders = new Set([startRva]);

  for (let i = 0; i < instructions.length; i++) {
    const insn = instructions[i];
    if (insn.isCondJump || insn.isJump) {
      if (insn.targetRva !== null && insn.targetRva >= startRva && insn.targetRva < endRva) {
        leaders.add(insn.targetRva);
      }
      if (i + 1 < instructions.length) {
        leaders.add(instructions[i + 1].rva);
      }
    } else if (insn.isRet) {
      if (i + 1 < instructions.length) {
        leaders.add(instructions[i + 1].rva);
      }
    }
  }

  // 2. Agrupa instruções em blocos básicos
  const blocks = [];
  const rvaToBlockId = new Map();
  let current = null;

  for (const insn of instructions) {
    if (leaders.has(insn.rva) || !current) {
      current = {
        id: blocks.length,
        startRva: insn.rva,
        instructions: [],
        succTrue: null,
        succFalse: null,
        succUncond: null,
        isLoopHeader: false,
        hasBackEdgeTo: null,
        predecessors: []
      };
      blocks.push(current);
      rvaToBlockId.set(insn.rva, current.id);
    }
    current.instructions.push(insn);
  }

  // 3. Conecta arestas do CFG entre os blocos
  for (let b = 0; b < blocks.length; b++) {
    const blk = blocks[b];
    const last = blk.instructions[blk.instructions.length - 1];
    const fallthroughId = b + 1 < blocks.length ? b + 1 : null;

    if (last.isRet) {
      continue;
    }

    if (last.isCondJump) {
      const targetId = rvaToBlockId.has(last.targetRva) ? rvaToBlockId.get(last.targetRva) : null;
      blk.succTrue = targetId;
      blk.succFalse = fallthroughId;

      if (targetId !== null) {
        blocks[targetId].predecessors.push(b);
        if (targetId <= b) {
          blocks[targetId].isLoopHeader = true;
          blk.hasBackEdgeTo = targetId;
        }
      }
      if (fallthroughId !== null) {
        blocks[fallthroughId].predecessors.push(b);
      }
    } else if (last.isJump) {
      const targetId = rvaToBlockId.has(last.targetRva) ? rvaToBlockId.get(last.targetRva) : null;
      blk.succUncond = targetId;
      if (targetId !== null) {
        blocks[targetId].predecessors.push(b);
        if (targetId <= b) {
          blocks[targetId].isLoopHeader = true;
          blk.hasBackEdgeTo = targetId;
        }
      }
    } else if (fallthroughId !== null) {
      blk.succUncond = fallthroughId;
      blocks[fallthroughId].predecessors.push(b);
    }
  }

  return { blocks, rvaToBlockId };
}
