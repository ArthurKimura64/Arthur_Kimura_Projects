/**
 * MethodHexInspector.js
 * Extrai os bytes reais de máquina (x86-64) de um método a partir do seu RVA no GameAssembly.dll
 * e exibe um dump hexadecimal formatado + detecção básica de prólogo/epílogo (RET/INT3).
 *
 * Na Etapa 2, este mesmo recorte de bytes será entregue ao Disassembler x86-64 e ao Lifter IR.
 */
export function inspectMethodBytes(peParser, method, maxBytes = 256) {
  if (!peParser) {
    return '// Carregue GameAssembly.dll para inspecionar os bytes nativos do método.';
  }
  if (method.fileOffset === null || method.fileOffset < 0) {
    return `// O método "${method.name}" não possui um endereço nativo vinculado (pode ser abstrato, genérico aberto ou interface).`;
  }

  const rawBytes = peParser.reader.readBytes(method.fileOffset, maxBytes);
  const lines = [];

  lines.push(`// Método: ${method.name}`);
  lines.push(`// RVA: 0x${method.rva.toString(16).toUpperCase()} | VA: 0x${method.va.toString(16).toUpperCase()} | FileOffset: 0x${method.fileOffset.toString(16).toUpperCase()}`);
  lines.push(`// Exibindo até ${rawBytes.length} bytes a partir do início da função (parando em padding INT3 0xCC):`);
  lines.push('');

  // Detecta onde a função termina (sequência de 0xCC = padding de alinhamento do MSVC/Clang)
  let effectiveLength = rawBytes.length;
  for (let i = 1; i < rawBytes.length - 1; i++) {
    if (rawBytes[i] === 0xCC && rawBytes[i + 1] === 0xCC) {
      effectiveLength = i;
      break;
    }
  }

  lines.push('VA                 | Bytes Hexadecimais                              | Notas x86-64 (Prévia)');
  lines.push('-------------------+-------------------------------------------------+------------------------');

  for (let row = 0; row < effectiveLength; row += 16) {
    const chunk = rawBytes.subarray(row, Math.min(row + 16, effectiveLength));
    const rowVa = (method.va + BigInt(row)).toString(16).toUpperCase().padStart(16, '0');
    const hexParts = Array.from(chunk)
      .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
      .join(' ')
      .padEnd(47, ' ');

    const notes = detectQuickX64Hints(chunk, row === 0);
    lines.push(`0x${rowVa} | ${hexParts} | ${notes}`);
  }

  lines.push('');
  lines.push(`// Tamanho estimado até o próximo padding: ${effectiveLength} bytes.`);
  lines.push('// Próxima etapa (Etapa 2): decodificar estes bytes com Disassembler x86-64 -> IR -> Corpo C#.');
  return lines.join('\n');
}

function detectQuickX64Hints(chunk, isFirstRow) {
  const hints = [];
  if (isFirstRow && chunk.length >= 4) {
    if (chunk[0] === 0x48 && chunk[1] === 0x83 && chunk[2] === 0xEC) {
      hints.push(`prólogo: sub rsp, 0x${chunk[3].toString(16)}`);
    } else if (chunk[0] === 0x40 && chunk[1] === 0x53) {
      hints.push('prólogo: push rbx');
    } else if (chunk[0] === 0x48 && chunk[1] === 0x89 && chunk[2] === 0x5C) {
      hints.push('prólogo: mov [rsp+..], rbx');
    }
  }

  for (let i = 0; i < chunk.length; i++) {
    if (chunk[i] === 0xE8) hints.push(`CALL rel32 (+0x${i.toString(16)})`);
    if (chunk[i] === 0xC3) hints.push(`RET (+0x${i.toString(16)})`);
  }

  return hints.slice(0, 3).join('; ');
}
