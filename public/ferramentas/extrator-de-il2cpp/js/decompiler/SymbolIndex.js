/**
 * SymbolIndex.js
 * Índice rápido para enriquecimento semântico durante a decompilação:
 * 1) Mapeamento reverso RVA -> Método C# (resolve instruções CALL e tail-JMP).
 * 2) Mapa de campos por offset em memória caminhando pela cadeia de herança (this.campo).
 * 3) Limite de tamanho de função (usa .pdata primeiro, depois próximo RVA ordenado).
 */
export class SymbolIndex {
  constructor(metadata, peParser) {
    this.metadata = metadata;
    this.pe = peParser;
    this.rvaToMethod = new Map();
    this.sortedMethodRvas = [];
    this.fieldCacheByType = new Map();
    this.build();
  }

  build() {
    const rvas = [];
    for (const typeDef of this.metadata.types) {
      for (const method of typeDef.methods) {
        if (method.rva === null || method.rva === undefined) continue;
        if (!this.rvaToMethod.has(method.rva)) {
          this.rvaToMethod.set(method.rva, {
            method,
            typeDef,
            fullName: `${typeDef.name}.${method.name}`,
            isStatic: (method.flags & 0x0010) !== 0
          });
          rvas.push(method.rva);
        }
      }
    }

    rvas.sort((a, b) => a - b);
    this.sortedMethodRvas = rvas;
  }

  lookupMethodByRva(rva) {
    return this.rvaToMethod.get(rva) || null;
  }

  /**
   * Determina quantos bytes pertencem à função a partir do seu RVA.
   * Prioridade:
   *  1. Tamanho exato da tabela .pdata do Windows x64.
   *  2. Distância até o próximo método vinculado no binário.
   *  3. Limite seguro padrão (maxBytes).
   */
  getMethodByteLength(method, maxBytes = 4096) {
    if (method.byteSize && method.byteSize > 0) {
      return Math.min(method.byteSize, maxBytes);
    }

    if (this.pe && method.rva !== null) {
      const fromPdata = this.pe.getFunctionSizeFromPdata(method.rva);
      if (fromPdata && fromPdata > 0) {
        return Math.min(fromPdata, maxBytes);
      }
    }

    // Fallback: busca binária pelo próximo RVA de função conhecido
    const rva = method.rva;
    let lo = 0;
    let hi = this.sortedMethodRvas.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (this.sortedMethodRvas[mid] <= rva) lo = mid + 1;
      else hi = mid - 1;
    }

    if (lo < this.sortedMethodRvas.length) {
      const dist = this.sortedMethodRvas[lo] - rva;
      if (dist > 0) return Math.min(dist, maxBytes);
    }

    return Math.min(512, maxBytes);
  }

  /**
   * Retorna um mapa { byteOffset -> fieldInfo } contendo os campos da classe
   * e também os campos herdados das classes pai (ex: MonoBehaviour, Behaviour, etc.).
   */
  getFieldMapForType(typeDef) {
    if (!typeDef) return new Map();
    if (this.fieldCacheByType.has(typeDef.index)) {
      return this.fieldCacheByType.get(typeDef.index);
    }

    const map = new Map();
    const visited = new Set();
    let current = typeDef;

    while (current && !visited.has(current.index)) {
      visited.add(current.index);
      for (const f of current.fields) {
        if (f.byteOffset !== null && f.byteOffset !== undefined && f.byteOffset > 0) {
          if (!map.has(f.byteOffset)) {
            map.set(f.byteOffset, {
              name: f.name,
              type: f.resolvedType || `Type_${f.typeIndex}`,
              owner: current.name,
              offset: f.byteOffset
            });
          }
        }
      }

      if (current.parentTypeDefIndex >= 0 && current.parentTypeDefIndex < this.metadata.types.length) {
        current = this.metadata.types[current.parentTypeDefIndex];
      } else {
        break;
      }
    }

    this.fieldCacheByType.set(typeDef.index, map);
    return map;
  }

  /**
   * Lê uma constante float32 ou float64 de .rdata via endereço RIP-relativo.
   */
  readFloatConstant(rva, isDouble = false) {
    if (!this.pe || !this.pe.isReadOnlyDataRva(rva)) return null;
    const off = this.pe.rvaToFileOffset(rva);
    if (off < 0) return null;

    if (isDouble) {
      if (!this.pe.reader.canRead(8, off)) return null;
      const val = this.pe.reader.readFloat64At(off);
      if (!Number.isFinite(val)) return null;
      return `${Number(val.toPrecision(10))}d`;
    }

    if (!this.pe.reader.canRead(4, off)) return null;
    const val = this.pe.reader.readFloat32At(off);
    if (!Number.isFinite(val)) return null;
    const formatted = Number(val.toPrecision(7));
    return `${formatted}f`;
  }
}
