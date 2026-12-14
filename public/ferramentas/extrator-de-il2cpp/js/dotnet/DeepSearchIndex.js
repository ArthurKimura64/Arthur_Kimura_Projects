/**
 * DeepSearchIndex.js (Etapa 5)
 * Indexa em segundos todas as strings literais (traits/parâmetros/nomes),
 * chamadas de métodos (quem chama quem), acessos a campos e declarações
 * em TODAS as DLLs carregadas (modo .NET/HybridCLR e modo IL2CPP).
 */

export class DeepSearchIndex {
  constructor() {
    this.entries = [];
    this.stats = { methodsScanned: 0, strings: 0, calls: 0, fieldRefs: 0, decls: 0 };
  }

  buildFromDotNet(assembliesMap, allTypes) {
    this.entries = [];
    this.stats = { methodsScanned: 0, strings: 0, calls: 0, fieldRefs: 0, decls: 0 };

    // 1. Indexa declarações (classes, campos, propriedades, métodos)
    for (const td of allTypes) {
      if (!td.name || td.name === '<Module>' || td.isCompilerGenerated) continue;
      this.entries.push({
        kind: 'decl',
        label: `${td.namespace ? td.namespace + '.' : ''}${td.fullDisplayName || td.name}`,
        searchKey: `${td.namespace} ${td.fullDisplayName || td.name}`.toLowerCase(),
        typeIndex: td.index,
        typeName: td.fullDisplayName || td.name,
        methodName: '',
        assemblyName: td.assemblyName
      });
      this.stats.decls++;

      for (const f of td.fields) {
        if (f.isBackingField || f.name === 'value__') continue;
        this.entries.push({
          kind: 'decl',
          label: `${td.fullDisplayName || td.name}.${f.name} : ${f.resolvedType}`,
          searchKey: `${td.fullDisplayName || td.name}.${f.name} ${f.resolvedType}`.toLowerCase(),
          typeIndex: td.index,
          typeName: td.fullDisplayName || td.name,
          methodName: f.name,
          assemblyName: td.assemblyName
        });
        this.stats.decls++;
      }

      for (const m of td.methods) {
        if (m.isPropertyAccessor || m.isEventAccessor) continue;
        this.entries.push({
          kind: 'decl',
          label: `${td.fullDisplayName || td.name}.${m.name}(${m.parameters.map((p) => p.name).join(', ')})`,
          searchKey: `${td.fullDisplayName || td.name}.${m.name}`.toLowerCase(),
          typeIndex: td.index,
          typeName: td.fullDisplayName || td.name,
          methodName: m.name,
          assemblyName: td.assemblyName
        });
        this.stats.decls++;
      }
    }

    // 2. Varredura rápida de bytecode CIL para indexar ldstr, call/callvirt/newobj e ldfld/stfld
    for (const td of allTypes) {
      if (!td.name || td.name === '<Module>') continue;
      const asm = assembliesMap.get(td.assemblyName);
      if (!asm) continue;

      for (const m of td.methods) {
        if (!m.fileOffset || m.fileOffset < 0) continue;
        this.scanMethodIl(asm, td, m);
      }
    }

    return this.stats;
  }

  scanMethodIl(asm, td, method) {
    const reader = asm.reader;
    const bytes = reader.bytes;
    const view = reader.view;
    const off = method.fileOffset;
    const b0 = bytes[off];
    const fmt = b0 & 0x03;

    let codeOff = 0;
    let codeSize = 0;
    if (fmt === 0x02) {
      codeSize = b0 >>> 2;
      codeOff = off + 1;
    } else if (fmt === 0x03) {
      const hdrBytes = ((reader.readUInt16At(off) >>> 12) & 0x0F) * 4;
      codeSize = reader.readUInt32At(off + 4);
      codeOff = off + hdrBytes;
    } else {
      return;
    }

    if (codeSize <= 0 || codeOff + codeSize > reader.length) return;
    this.stats.methodsScanned++;

    // Evita entradas duplicadas idênticas no mesmo método
    const seenInMethod = new Set();
    const typeName = td.fullDisplayName || td.name;
    let pos = 0;

    while (pos < codeSize) {
      const op = bytes[codeOff + pos++];

      // Prefixo 0xFE (2 bytes)
      if (op === 0xFE) {
        if (pos >= codeSize) break;
        const op2 = bytes[codeOff + pos++];
        if (op2 === 0x06 || op2 === 0x07 || op2 === 0x15 || op2 === 0x16 || op2 === 0x1C) {
          pos += 4;
        } else if (op2 >= 0x09 && op2 <= 0x0E) {
          pos += 2;
        } else if (op2 === 0x12) {
          pos += 1;
        }
        continue;
      }

      // ldstr (0x72) -> Strings literais, nomes de traits e parâmetros!
      if (op === 0x72) {
        if (pos + 4 > codeSize) break;
        const tok = view.getUint32(codeOff + pos, true);
        pos += 4;
        const str = asm.getUserString(tok);
        if (str && str.length >= 2) {
          const dedup = `s:${str}`;
          if (!seenInMethod.has(dedup)) {
            seenInMethod.add(dedup);
            this.entries.push({
              kind: 'string',
              label: JSON.stringify(str),
              searchKey: str.toLowerCase(),
              typeIndex: td.index,
              typeName,
              methodName: method.name,
              assemblyName: td.assemblyName
            });
            this.stats.strings++;
          }
        }
        continue;
      }

      // call (0x28), callvirt (0x6F), newobj (0x73) -> Quem chama quem!
      if (op === 0x28 || op === 0x6F || op === 0x73) {
        if (pos + 4 > codeSize) break;
        const tok = view.getUint32(codeOff + pos, true);
        pos += 4;
        const res = asm.resolveToken(tok);
        if (res && res.name) {
          const target = res.owner ? `${res.owner}.${res.name}` : res.name;
          const dedup = `c:${target}`;
          if (!seenInMethod.has(dedup)) {
            seenInMethod.add(dedup);
            this.entries.push({
              kind: 'call',
              label: `${target}()`,
              searchKey: target.toLowerCase(),
              typeIndex: td.index,
              typeName,
              methodName: method.name,
              assemblyName: td.assemblyName
            });
            this.stats.calls++;
          }
        }
        continue;
      }

      // ldfld (0x7B), ldflda (0x7C), stfld (0x7D), ldsfld (0x7E), ldsflda (0x7F), stsfld (0x80)
      if (op >= 0x7B && op <= 0x80) {
        if (pos + 4 > codeSize) break;
        const tok = view.getUint32(codeOff + pos, true);
        pos += 4;
        const res = asm.resolveToken(tok);
        if (res && res.name) {
          const isWrite = op === 0x7D || op === 0x80;
          const cleanName = res.name.replace(/^<([^>]+)>k__BackingField$/, '$1');
          const target = res.owner ? `${res.owner}.${cleanName}` : cleanName;
          const dedup = `f:${isWrite ? 'W' : 'R'}:${target}`;
          if (!seenInMethod.has(dedup)) {
            seenInMethod.add(dedup);
            this.entries.push({
              kind: 'field-ref',
              label: `${isWrite ? '[Escrita]' : '[Leitura]'} ${target}`,
              searchKey: target.toLowerCase(),
              typeIndex: td.index,
              typeName,
              methodName: method.name,
              assemblyName: td.assemblyName
            });
            this.stats.fieldRefs++;
          }
        }
        continue;
      }

      // Avança operandos dos demais opcodes CIL de 1 byte
      if (op === 0x45) { // switch
        if (pos + 4 > codeSize) break;
        const count = view.getUint32(codeOff + pos, true);
        pos += 4 + count * 4;
      } else if (op === 0x21 || op === 0x23) { // i64, r8
        pos += 8;
      } else if (
        op === 0x20 || op === 0x22 || op === 0x27 || op === 0x29 ||
        (op >= 0x38 && op <= 0x44) ||
        op === 0x70 || op === 0x71 || op === 0x74 || op === 0x75 || op === 0x79 ||
        op === 0x81 || op === 0x8C || op === 0x8D || op === 0x8F ||
        op === 0xA3 || op === 0xA4 || op === 0xA5 || op === 0xD0 || op === 0xDD
      ) {
        pos += 4;
      } else if (
        (op >= 0x0E && op <= 0x13) || op === 0x1F ||
        (op >= 0x2B && op <= 0x37) || op === 0xDE
      ) {
        pos += 1;
      }
    }
  }

  buildFromIl2Cpp(metadata) {
    this.entries = [];
    this.stats = { methodsScanned: 0, strings: 0, calls: 0, fieldRefs: 0, decls: 0 };

    for (const td of metadata.types) {
      if (!td.name || td.name === '<Module>') continue;
      this.entries.push({
        kind: 'decl',
        label: `${td.namespace ? td.namespace + '.' : ''}${td.name}`,
        searchKey: `${td.namespace} ${td.name}`.toLowerCase(),
        typeIndex: td.index,
        typeName: td.name,
        methodName: '',
        assemblyName: td.assemblyName
      });
      this.stats.decls++;
      for (const m of td.methods) {
        this.entries.push({
          kind: 'decl',
          label: `${td.name}.${m.name}()`,
          searchKey: `${td.name}.${m.name}`.toLowerCase(),
          typeIndex: td.index,
          typeName: td.name,
          methodName: m.name,
          assemblyName: td.assemblyName
        });
        this.stats.decls++;
      }
    }

    for (const s of (metadata.stringLiterals || [])) {
      this.entries.push({
        kind: 'string',
        label: JSON.stringify(s.value),
        searchKey: s.value.toLowerCase(),
        typeIndex: -1,
        typeName: 'global-metadata.dat',
        methodName: '',
        assemblyName: 'global-metadata.dat'
      });
      this.stats.strings++;
    }

    return this.stats;
  }

  query(term, category = 'all', limit = 250) {
    const q = (term || '').trim().toLowerCase();
    if (!q) return { total: 0, items: [] };

    const items = [];
    let total = 0;

    for (const entry of this.entries) {
      if (category !== 'all' && entry.kind !== category) continue;
      if (entry.searchKey.includes(q)) {
        total++;
        if (items.length < limit) items.push(entry);
      }
    }

    return { total, items };
  }
}
