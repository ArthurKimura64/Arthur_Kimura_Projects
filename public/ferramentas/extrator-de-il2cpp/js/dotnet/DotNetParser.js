import { PeParser } from '../binary/PeParser.js';

/**
 * DotNetParser.js (Etapa 6)
 * Parser ECMA-335 completo com:
 * - Substituição de genéricos em MemberRef cujo pai é TypeSpec (ex: List<ActorModel>[i] -> ActorModel, Dictionary<RollDiceType, ...>.ContainsKey(RollDiceType.BodyShot))
 * - Separação limpa entre nome base (GridField) e nome de declaração (GridField<T>) para nunca duplicar <T><FixedPoint>
 * - Consulta rápida isEnumType() e isValueTypeName() para comparações corretas em C#
 */

const CODED_INDEX_DEFS = {
  TypeDefOrRef: { bits: 2, tables: [0x02, 0x01, 0x1B] },
  HasConstant: { bits: 2, tables: [0x04, 0x08, 0x17] },
  HasCustomAttribute: {
    bits: 5,
    tables: [
      0x06, 0x04, 0x01, 0x02, 0x08, 0x09, 0x0A, 0x00, 0x0E, 0x17, 0x14,
      0x11, 0x1A, 0x1B, 0x20, 0x23, 0x26, 0x27, 0x28, 0x2A, 0x2C, 0x2B
    ]
  },
  HasFieldMarshal: { bits: 1, tables: [0x04, 0x08] },
  HasDeclSecurity: { bits: 2, tables: [0x02, 0x06, 0x20] },
  MemberRefParent: { bits: 3, tables: [0x02, 0x01, 0x1A, 0x06, 0x1B] },
  HasSemantics: { bits: 1, tables: [0x14, 0x17] },
  MethodDefOrRef: { bits: 1, tables: [0x06, 0x0A] },
  MemberForwarded: { bits: 1, tables: [0x04, 0x06] },
  Implementation: { bits: 2, tables: [0x26, 0x23, 0x27] },
  CustomAttributeType: { bits: 3, tables: [0x06, 0x0A] },
  ResolutionScope: { bits: 2, tables: [0x00, 0x1A, 0x23, 0x01] },
  TypeOrMethodDef: { bits: 1, tables: [0x02, 0x06] }
};

const ELEMENT_TYPE_PRIMITIVES = {
  0x01: 'void', 0x02: 'bool', 0x03: 'char', 0x04: 'sbyte', 0x05: 'byte',
  0x06: 'short', 0x07: 'ushort', 0x08: 'int', 0x09: 'uint', 0x0A: 'long',
  0x0B: 'ulong', 0x0C: 'float', 0x0D: 'double', 0x0E: 'string',
  0x16: 'TypedReference', 0x18: 'IntPtr', 0x19: 'UIntPtr', 0x1C: 'object'
};

const SYSTEM_TYPE_ALIASES = {
  'System.Void': 'void', 'Void': 'void',
  'System.Boolean': 'bool', 'Boolean': 'bool',
  'System.Char': 'char', 'Char': 'char',
  'System.SByte': 'sbyte', 'SByte': 'sbyte',
  'System.Byte': 'byte', 'Byte': 'byte',
  'System.Int16': 'short', 'Int16': 'short',
  'System.UInt16': 'ushort', 'UInt16': 'ushort',
  'System.Int32': 'int', 'Int32': 'int',
  'System.UInt32': 'uint', 'UInt32': 'uint',
  'System.Int64': 'long', 'Int64': 'long',
  'System.UInt64': 'ulong', 'UInt64': 'ulong',
  'System.Single': 'float', 'Single': 'float',
  'System.Double': 'double', 'Double': 'double',
  'System.Decimal': 'decimal', 'Decimal': 'decimal',
  'System.String': 'string', 'String': 'string',
  'System.Object': 'object', 'Object': 'object'
};

const PRIMITIVE_VALUE_TYPES = new Set([
  'bool', 'char', 'sbyte', 'byte', 'short', 'ushort', 'int', 'uint',
  'long', 'ulong', 'float', 'double', 'decimal', 'IntPtr', 'UIntPtr'
]);

export function stripGenericArity(name) {
  return name ? name.replace(/`\d+/g, '') : '';
}

export function stripTrailingGenericArgs(name) {
  if (!name) return '';
  return name.replace(/<[^<>]*>$/, '');
}

export function cleanTypeName(name) {
  if (!name) return 'object';
  const stripped = stripGenericArity(name);
  if (SYSTEM_TYPE_ALIASES[stripped]) return SYSTEM_TYPE_ALIASES[stripped];
  if (stripped.startsWith('System.Collections.Generic.')) return stripped.slice(27);
  if (stripped.startsWith('System.') && stripped.indexOf('.', 7) === -1) return stripped.slice(7);
  return stripped;
}

export class DotNetAssembly {
  constructor(arrayBuffer, fileName, logFn = () => {}) {
    this.fileName = fileName;
    this.log = logFn;
    this.pe = new PeParser(arrayBuffer, logFn);
    this.reader = this.pe.reader;
    this.streams = {};
    this.rowCounts = new Uint32Array(64);
    this.tableOffsets = new Int32Array(64).fill(-1);
    this.tableRowSizes = new Int32Array(64);

    this.typeRefs = [];
    this.typeDefs = [];
    this.fields = [];
    this.methods = [];
    this.params = [];
    this.memberRefs = [];
    this.standAloneSigs = [];
    this.typeSpecs = [];
    this.methodSpecs = [];
    this.assemblyRefs = [];
    this.properties = [];
    this.events = [];
    this.userStrings = [];
    this.enumValueMap = new Map();
    this.valueTypeNames = new Set(PRIMITIVE_VALUE_TYPES);
    this.sharedEnumValueMap = null;
    this.sharedValueTypeNames = null;
    this.tokenCache = new Map();
    this.assemblyName = fileName;
  }

  parse() {
    this.peSummary = this.pe.parse();
    if (!this.pe.isDotNetAssembly) {
      throw new Error(`"${this.fileName}" não possui cabeçalho CLR (.NET).`);
    }

    const cliOff = this.pe.rvaToFileOffset(this.pe.clrHeaderDir.rva);
    if (cliOff < 0) throw new Error('Offset do cabeçalho CLI inválido.');

    const metaRva = this.reader.readUInt32At(cliOff + 8);
    const metaOff = this.pe.rvaToFileOffset(metaRva);
    if (metaOff < 0) throw new Error('Offset da raiz de metadados .NET inválido.');

    const sig = this.reader.readUInt32At(metaOff);
    if (sig !== 0x424A5342) {
      throw new Error(`Assinatura de metadados .NET inválida (lido 0x${sig.toString(16)}).`);
    }

    const versionLen = this.reader.readUInt32At(metaOff + 12);
    const runtimeVersion = this.reader.readFixedString(metaOff + 16, versionLen);
    let cursor = (metaOff + 16 + versionLen + 3) & ~3;

    const streamCount = this.reader.readUInt16At(cursor + 2);
    cursor += 4;

    for (let i = 0; i < streamCount; i++) {
      const sOff = this.reader.readUInt32At(cursor);
      const sSize = this.reader.readUInt32At(cursor + 4);
      cursor += 8;
      const name = this.reader.readNullTerminatedString(cursor, 32);
      cursor += name.length + 1;
      cursor = (cursor + 3) & ~3;
      this.streams[name] = { offset: metaOff + sOff, size: sSize };
    }

    const tablesStream = this.streams['#~'] || this.streams['#-'];
    if (!tablesStream) throw new Error('Stream de tabelas #~ / #- não encontrado na DLL.');

    this.parseTablesHeader(tablesStream.offset);
    this.parseAllUserStrings();
    this.parseCoreTables();

    this.log(
      `[.NET] ${this.fileName} (${runtimeVersion}) -> ` +
      `${this.typeDefs.length} tipos, ${this.methods.length} métodos, ` +
      `${this.properties.length} propriedades, ${this.enumValueMap.size} enums.`
    );

    return this;
  }

  getString(idx) {
    const s = this.streams['#Strings'];
    if (!s || idx <= 0 || idx >= s.size) return '';
    return this.reader.readNullTerminatedString(s.offset + idx, 512);
  }

  getBlob(idx) {
    const b = this.streams['#Blob'];
    if (!b || idx <= 0 || idx >= b.size) return new Uint8Array(0);
    const { value: len, nextOffset } = this.readCompressedUInt(b.offset + idx);
    return this.reader.readBytes(nextOffset, len);
  }

  getUserString(tokenOrOffset) {
    const us = this.streams['#US'];
    if (!us) return '';
    const idx = tokenOrOffset & 0x00FFFFFF;
    if (idx <= 0 || idx >= us.size) return '';
    const { value: byteLen, nextOffset } = this.readCompressedUInt(us.offset + idx);
    if (byteLen <= 1) return '';
    return this.reader.readUtf16String(nextOffset, byteLen - 1);
  }

  parseAllUserStrings() {
    const us = this.streams['#US'];
    if (!us || us.size <= 1) return;

    let pos = 1;
    while (pos < us.size) {
      const { value: byteLen, nextOffset } = this.readCompressedUInt(us.offset + pos);
      const headerLen = nextOffset - (us.offset + pos);
      if (byteLen > 1 && pos + headerLen + byteLen <= us.size) {
        const str = this.reader.readUtf16String(nextOffset, byteLen - 1);
        if (str.length > 0) {
          this.userStrings.push({ token: 0x70000000 | pos, assemblyName: this.fileName, value: str });
        }
      }
      pos += headerLen + Math.max(byteLen, 0);
      if (headerLen === 0 && byteLen === 0) break;
    }
  }

  readCompressedUInt(pos) {
    const b0 = this.reader.bytes[pos];
    if ((b0 & 0x80) === 0) return { value: b0, nextOffset: pos + 1 };
    if ((b0 & 0xC0) === 0x80) {
      const b1 = this.reader.bytes[pos + 1];
      return { value: ((b0 & 0x3F) << 8) | b1, nextOffset: pos + 2 };
    }
    const b1 = this.reader.bytes[pos + 1];
    const b2 = this.reader.bytes[pos + 2];
    const b3 = this.reader.bytes[pos + 3];
    return {
      value: ((b0 & 0x1F) << 24) | (b1 << 16) | (b2 << 8) | b3,
      nextOffset: pos + 4
    };
  }

  parseTablesHeader(startOff) {
    const heapSizes = this.reader.bytes[startOff + 6];
    this.strIdxSize = (heapSizes & 0x01) !== 0 ? 4 : 2;
    this.guidIdxSize = (heapSizes & 0x02) !== 0 ? 4 : 2;
    this.blobIdxSize = (heapSizes & 0x04) !== 0 ? 4 : 2;

    const validMask = this.reader.readUInt64At(startOff + 8);
    let cursor = startOff + 24;

    for (let t = 0; t < 64; t++) {
      if (((validMask >> BigInt(t)) & 1n) !== 0n) {
        this.rowCounts[t] = this.reader.readUInt32At(cursor);
        cursor += 4;
      }
    }

    for (let t = 0; t < 64; t++) {
      if (this.rowCounts[t] > 0) {
        const rowSize = this.computeRowSize(t);
        this.tableRowSizes[t] = rowSize;
        this.tableOffsets[t] = cursor;
        cursor += this.rowCounts[t] * rowSize;
      }
    }
  }

  tblIdxSize(tableId) {
    return this.rowCounts[tableId] < 65536 ? 2 : 4;
  }

  codedIdxSize(name) {
    const def = CODED_INDEX_DEFS[name];
    const limit = 1 << (16 - def.bits);
    for (const tid of def.tables) {
      if (this.rowCounts[tid] >= limit) return 4;
    }
    return 2;
  }

  computeRowSize(t) {
    const S = this.strIdxSize;
    const G = this.guidIdxSize;
    const B = this.blobIdxSize;
    const T = (id) => this.tblIdxSize(id);
    const C = (name) => this.codedIdxSize(name);

    switch (t) {
      case 0x00: return 2 + S + G + G + G;
      case 0x01: return C('ResolutionScope') + S + S;
      case 0x02: return 4 + S + S + C('TypeDefOrRef') + T(0x04) + T(0x06);
      case 0x03: return T(0x04);
      case 0x04: return 2 + S + B;
      case 0x05: return T(0x06);
      case 0x06: return 4 + 2 + 2 + S + B + T(0x08);
      case 0x07: return T(0x08);
      case 0x08: return 2 + 2 + S;
      case 0x09: return T(0x02) + C('TypeDefOrRef');
      case 0x0A: return C('MemberRefParent') + S + B;
      case 0x0B: return 2 + C('HasConstant') + B;
      case 0x0C: return C('HasCustomAttribute') + C('CustomAttributeType') + B;
      case 0x0D: return C('HasFieldMarshal') + B;
      case 0x0E: return 2 + C('HasDeclSecurity') + B;
      case 0x0F: return 2 + 4 + T(0x02);
      case 0x10: return 4 + T(0x04);
      case 0x11: return B;
      case 0x12: return T(0x02) + T(0x14);
      case 0x13: return T(0x14);
      case 0x14: return 2 + S + C('TypeDefOrRef');
      case 0x15: return T(0x02) + T(0x17);
      case 0x16: return T(0x17);
      case 0x17: return 2 + S + B;
      case 0x18: return 2 + T(0x06) + C('HasSemantics');
      case 0x19: return T(0x02) + C('MethodDefOrRef') + C('MethodDefOrRef');
      case 0x1A: return S;
      case 0x1B: return B;
      case 0x1C: return 2 + C('MemberForwarded') + S + T(0x1A);
      case 0x1D: return 4 + T(0x04);
      case 0x1E: return 8;
      case 0x1F: return 4;
      case 0x20: return 4 + 8 + 4 + B + S + S;
      case 0x21: return 4;
      case 0x22: return 12;
      case 0x23: return 8 + 4 + B + S + S + B;
      case 0x24: return 4 + T(0x23);
      case 0x25: return 12 + T(0x23);
      case 0x26: return 4 + S + B;
      case 0x27: return 4 + 4 + S + S + C('Implementation');
      case 0x28: return 4 + 4 + S + C('Implementation');
      case 0x29: return T(0x02) + T(0x02);
      case 0x2A: return 2 + 2 + C('TypeOrMethodDef') + S;
      case 0x2B: return C('MethodDefOrRef') + B;
      case 0x2C: return T(0x2A) + C('TypeDefOrRef');
      default: return 0;
    }
  }

  readIntBySize(pos, size) {
    return size === 4 ? this.reader.readUInt32At(pos) : this.reader.readUInt16At(pos);
  }

  decodeCodedIndex(raw, defName) {
    const def = CODED_INDEX_DEFS[defName];
    const tag = raw & ((1 << def.bits) - 1);
    const rid = raw >>> def.bits;
    return { tableId: def.tables[tag] ?? -1, rid };
  }

  parseCoreTables() {
    const S = this.strIdxSize;
    const B = this.blobIdxSize;

    // 1. AssemblyRef (0x23)
    const asmRefOff = this.tableOffsets[0x23];
    if (asmRefOff >= 0) {
      const step = this.tableRowSizes[0x23];
      for (let i = 0; i < this.rowCounts[0x23]; i++) {
        const p = asmRefOff + i * step;
        this.assemblyRefs.push({ rid: i + 1, name: this.getString(this.readIntBySize(p + 12 + B, S)) });
      }
    }

    // 2. TypeRef (0x01)
    const trOff = this.tableOffsets[0x01];
    if (trOff >= 0) {
      const step = this.tableRowSizes[0x01];
      const rsSz = this.codedIdxSize('ResolutionScope');
      for (let i = 0; i < this.rowCounts[0x01]; i++) {
        const p = trOff + i * step;
        const scopeRaw = this.readIntBySize(p, rsSz);
        const name = this.getString(this.readIntBySize(p + rsSz, S));
        const namespace = this.getString(this.readIntBySize(p + rsSz + S, S));
        this.typeRefs.push({
          rid: i + 1,
          scope: this.decodeCodedIndex(scopeRaw, 'ResolutionScope'),
          name,
          namespace
        });
      }
    }

    // 3. Param (0x08)
    const parOff = this.tableOffsets[0x08];
    if (parOff >= 0) {
      const step = this.tableRowSizes[0x08];
      for (let i = 0; i < this.rowCounts[0x08]; i++) {
        const p = parOff + i * step;
        this.params.push({
          rid: i + 1,
          flags: this.reader.readUInt16At(p),
          sequence: this.reader.readUInt16At(p + 2),
          name: this.getString(this.readIntBySize(p + 4, S))
        });
      }
    }

    // 4. Field (0x04)
    const fldOff = this.tableOffsets[0x04];
    if (fldOff >= 0) {
      const step = this.tableRowSizes[0x04];
      for (let i = 0; i < this.rowCounts[0x04]; i++) {
        const p = fldOff + i * step;
        this.fields.push({
          index: i,
          rid: i + 1,
          token: 0x04000000 | (i + 1),
          flags: this.reader.readUInt16At(p),
          name: this.getString(this.readIntBySize(p + 2, S)),
          sigIdx: this.readIntBySize(p + 2 + S, B),
          typeIndex: -1,
          resolvedType: 'object',
          byteOffset: null,
          constantValue: null,
          isBackingField: false,
          ownerTypeDefIndex: -1,
          ownerName: ''
        });
      }
    }

    // 5. MethodDef (0x06)
    const mdOff = this.tableOffsets[0x06];
    if (mdOff >= 0) {
      const step = this.tableRowSizes[0x06];
      const paramIdxSz = this.tblIdxSize(0x08);
      for (let i = 0; i < this.rowCounts[0x06]; i++) {
        const p = mdOff + i * step;
        const rva = this.reader.readUInt32At(p);
        this.methods.push({
          index: i,
          rid: i + 1,
          token: 0x06000000 | (i + 1),
          rva: rva > 0 ? rva : null,
          va: rva > 0 ? this.pe.imageBase + BigInt(rva) : null,
          fileOffset: rva > 0 ? this.pe.rvaToFileOffset(rva) : null,
          implFlags: this.reader.readUInt16At(p + 4),
          flags: this.reader.readUInt16At(p + 6),
          name: this.getString(this.readIntBySize(p + 8, S)),
          sigIdx: this.readIntBySize(p + 8 + S, B),
          paramList: this.readIntBySize(p + 8 + S + B, paramIdxSz),
          resolvedReturnType: 'void',
          returnTypeIndex: -1,
          parameters: [],
          genericParams: [],
          isPropertyAccessor: false,
          isEventAccessor: false,
          ownerTypeDefIndex: -1,
          ownerName: ''
        });
      }
    }

    // 6. TypeDef (0x02)
    const tdOff = this.tableOffsets[0x02];
    if (tdOff >= 0) {
      const step = this.tableRowSizes[0x02];
      const extSz = this.codedIdxSize('TypeDefOrRef');
      const fldIdxSz = this.tblIdxSize(0x04);
      const mdIdxSz = this.tblIdxSize(0x06);
      const rawDefs = [];

      for (let i = 0; i < this.rowCounts[0x02]; i++) {
        const p = tdOff + i * step;
        rawDefs.push({
          flags: this.reader.readUInt32At(p),
          name: this.getString(this.readIntBySize(p + 4, S)),
          namespace: this.getString(this.readIntBySize(p + 4 + S, S)),
          extendsRaw: this.readIntBySize(p + 4 + S + S, extSz),
          fieldList: this.readIntBySize(p + 4 + S + S + extSz, fldIdxSz),
          methodList: this.readIntBySize(p + 4 + S + S + extSz + fldIdxSz, mdIdxSz)
        });
      }

      for (let i = 0; i < rawDefs.length; i++) {
        const cur = rawDefs[i];
        const next = rawDefs[i + 1];

        const fStart = Math.max(0, cur.fieldList - 1);
        const fEnd = next ? Math.max(fStart, next.fieldList - 1) : this.fields.length;
        const mStart = Math.max(0, cur.methodList - 1);
        const mEnd = next ? Math.max(mStart, next.methodList - 1) : this.methods.length;

        const typeFields = this.fields.slice(fStart, fEnd);
        const typeMethods = this.methods.slice(mStart, mEnd);
        const baseName = stripGenericArity(cur.name);

        for (const f of typeFields) {
          f.ownerName = baseName;
          f.ownerTypeDefIndex = i;
          if (/^<[^>]+>k__BackingField$/.test(f.name)) f.isBackingField = true;
        }
        for (const m of typeMethods) {
          m.ownerName = baseName;
          m.ownerTypeDefIndex = i;
        }

        const isCompilerGenerated =
          cur.name.startsWith('<>') ||
          cur.name.startsWith('<') ||
          cur.name.includes('__DisplayClass') ||
          cur.name.includes('__AnonymousType') ||
          cur.name.includes('__StaticArrayInitTypeSize');

        this.typeDefs.push({
          index: i,
          rid: i + 1,
          token: 0x02000000 | (i + 1),
          flags: cur.flags,
          name: cur.name,
          rawBaseName: baseName,
          fullRawBaseName: baseName,
          displayName: baseName,
          fullDisplayName: baseName,
          namespace: cur.namespace,
          extendsCoded: this.decodeCodedIndex(cur.extendsRaw, 'TypeDefOrRef'),
          resolvedParentType: null,
          interfaces: [],
          genericParams: [],
          properties: [],
          events: [],
          enclosingTypeDefIndex: -1,
          nestedTypeDefIndices: [],
          isValueType: false,
          isEnum: false,
          isDelegate: false,
          isCompilerGenerated,
          fields: typeFields,
          methods: typeMethods,
          assemblyName: this.fileName
        });
      }
    }

    // 7. NestedClass (0x29)
    const ncOff = this.tableOffsets[0x29];
    if (ncOff >= 0) {
      const step = this.tableRowSizes[0x29];
      const tdSz = this.tblIdxSize(0x02);
      for (let i = 0; i < this.rowCounts[0x29]; i++) {
        const p = ncOff + i * step;
        const nestedRid = this.readIntBySize(p, tdSz);
        const enclosingRid = this.readIntBySize(p + tdSz, tdSz);
        const nested = this.typeDefs[nestedRid - 1];
        const enclosing = this.typeDefs[enclosingRid - 1];
        if (nested && enclosing) {
          nested.enclosingTypeDefIndex = enclosing.index;
          enclosing.nestedTypeDefIndices.push(nested.index);
        }
      }
      for (const td of this.typeDefs) {
        if (td.enclosingTypeDefIndex >= 0) {
          const chain = [];
          let cur = td;
          const seen = new Set();
          while (cur && !seen.has(cur.index)) {
            seen.add(cur.index);
            chain.unshift(cur.rawBaseName);
            if (!td.namespace && cur.namespace) td.namespace = cur.namespace;
            cur = cur.enclosingTypeDefIndex >= 0 ? this.typeDefs[cur.enclosingTypeDefIndex] : null;
          }
          td.fullRawBaseName = chain.join('.');
          td.fullDisplayName = td.fullRawBaseName;
          for (const f of td.fields) f.ownerName = td.fullRawBaseName;
          for (const m of td.methods) m.ownerName = td.fullRawBaseName;
        }
      }
    }

    // 8. GenericParam (0x2A)
    const gpOff = this.tableOffsets[0x2A];
    if (gpOff >= 0) {
      const step = this.tableRowSizes[0x2A];
      const ownerSz = this.codedIdxSize('TypeOrMethodDef');
      for (let i = 0; i < this.rowCounts[0x2A]; i++) {
        const p = gpOff + i * step;
        const number = this.reader.readUInt16At(p);
        const ownerRaw = this.readIntBySize(p + 4, ownerSz);
        const name = this.getString(this.readIntBySize(p + 4 + ownerSz, S));
        const owner = this.decodeCodedIndex(ownerRaw, 'TypeOrMethodDef');
        if (owner.tableId === 0x02 && owner.rid > 0) {
          const td = this.typeDefs[owner.rid - 1];
          if (td) td.genericParams[number] = name || `T${number}`;
        } else if (owner.tableId === 0x06 && owner.rid > 0) {
          const md = this.methods[owner.rid - 1];
          if (md) md.genericParams[number] = name || `TM${number}`;
        }
      }
      for (const td of this.typeDefs) {
        if (td.genericParams.length > 0) {
          const cleanParams = td.genericParams.filter(Boolean);
          if (cleanParams.length > 0) {
            td.genericParams = cleanParams;
            td.displayName = `${td.rawBaseName}<${cleanParams.join(', ')}>`;
            if (td.enclosingTypeDefIndex < 0) td.fullDisplayName = td.displayName;
          }
        }
      }
    }

    // 9. StandAloneSig, TypeSpec, MemberRef, MethodSpec
    const sasOff = this.tableOffsets[0x11];
    if (sasOff >= 0) {
      const step = this.tableRowSizes[0x11];
      for (let i = 0; i < this.rowCounts[0x11]; i++) {
        this.standAloneSigs.push({ rid: i + 1, sigIdx: this.readIntBySize(sasOff + i * step, B) });
      }
    }

    const tsOff = this.tableOffsets[0x1B];
    if (tsOff >= 0) {
      const step = this.tableRowSizes[0x1B];
      for (let i = 0; i < this.rowCounts[0x1B]; i++) {
        this.typeSpecs.push({ rid: i + 1, sigIdx: this.readIntBySize(tsOff + i * step, B) });
      }
    }

    const mrOff = this.tableOffsets[0x0A];
    if (mrOff >= 0) {
      const step = this.tableRowSizes[0x0A];
      const parSz = this.codedIdxSize('MemberRefParent');
      for (let i = 0; i < this.rowCounts[0x0A]; i++) {
        const p = mrOff + i * step;
        this.memberRefs.push({
          rid: i + 1,
          parent: this.decodeCodedIndex(this.readIntBySize(p, parSz), 'MemberRefParent'),
          name: this.getString(this.readIntBySize(p + parSz, S)),
          sigIdx: this.readIntBySize(p + parSz + S, B)
        });
      }
    }

    const msOff = this.tableOffsets[0x2B];
    if (msOff >= 0) {
      const step = this.tableRowSizes[0x2B];
      const mSz = this.codedIdxSize('MethodDefOrRef');
      for (let i = 0; i < this.rowCounts[0x2B]; i++) {
        const p = msOff + i * step;
        this.methodSpecs.push({
          rid: i + 1,
          method: this.decodeCodedIndex(this.readIntBySize(p, mSz), 'MethodDefOrRef'),
          instIdx: this.readIntBySize(p + mSz, B)
        });
      }
    }

    // 10. InterfaceImpl (0x09)
    const iiOff = this.tableOffsets[0x09];
    if (iiOff >= 0) {
      const step = this.tableRowSizes[0x09];
      const tdSz = this.tblIdxSize(0x02);
      const ifaceSz = this.codedIdxSize('TypeDefOrRef');
      for (let i = 0; i < this.rowCounts[0x09]; i++) {
        const p = iiOff + i * step;
        const tdRid = this.readIntBySize(p, tdSz);
        const iface = this.decodeCodedIndex(this.readIntBySize(p + tdSz, ifaceSz), 'TypeDefOrRef');
        const td = this.typeDefs[tdRid - 1];
        if (td && iface.rid > 0) {
          const ctx = { typeGenericParams: td.genericParams, methodGenericParams: [] };
          td.interfaces.push(this.resolveTypeDefOrRef(iface.tableId, iface.rid, ctx));
        }
      }
    }

    // 11. Constant (0x0B)
    const constOff = this.tableOffsets[0x0B];
    if (constOff >= 0) {
      const step = this.tableRowSizes[0x0B];
      const hcSz = this.codedIdxSize('HasConstant');
      for (let i = 0; i < this.rowCounts[0x0B]; i++) {
        const p = constOff + i * step;
        const elemType = this.reader.bytes[p];
        const parent = this.decodeCodedIndex(this.readIntBySize(p + 2, hcSz), 'HasConstant');
        const valIdx = this.readIntBySize(p + 2 + hcSz, B);
        if (parent.tableId === 0x04 && parent.rid > 0) {
          const fld = this.fields[parent.rid - 1];
          if (fld) fld.constantValue = this.decodeConstantBlob(elemType, valIdx);
        }
      }
    }

    // 12. Properties & Events
    this.parsePropertiesAndEvents();

    // 13. Herança, Enums, ValueTypes, Delegates, Campos e Métodos
    for (const td of this.typeDefs) {
      const ctx = { typeGenericParams: td.genericParams, methodGenericParams: [] };
      if (td.extendsCoded.rid > 0) {
        const parentName = this.resolveTypeDefOrRef(td.extendsCoded.tableId, td.extendsCoded.rid, ctx);
        td.resolvedParentType = parentName;
        if (parentName === 'Enum' || parentName === 'System.Enum') {
          td.isEnum = true;
          td.isValueType = true;
          this.valueTypeNames.add(td.fullRawBaseName);
          this.valueTypeNames.add(td.rawBaseName);
          const memberMap = new Map();
          for (const f of td.fields) {
            if (f.name !== 'value__' && typeof f.constantValue === 'number') {
              if (!memberMap.has(f.constantValue)) memberMap.set(f.constantValue, f.name);
            }
          }
          if (memberMap.size > 0) {
            this.enumValueMap.set(td.fullRawBaseName, memberMap);
            this.enumValueMap.set(td.rawBaseName, memberMap);
          }
        } else if (parentName === 'ValueType' || parentName === 'System.ValueType') {
          td.isValueType = true;
          this.valueTypeNames.add(td.fullRawBaseName);
          this.valueTypeNames.add(td.rawBaseName);
        } else if (parentName === 'MulticastDelegate' || parentName === 'Delegate') {
          td.isDelegate = true;
        }
      }
    }

    for (const f of this.fields) {
      const owner = f.ownerTypeDefIndex >= 0 ? this.typeDefs[f.ownerTypeDefIndex] : null;
      const ctx = { typeGenericParams: owner?.genericParams || [], methodGenericParams: [] };
      f.resolvedType = this.decodeFieldSignature(f.sigIdx, ctx);
    }

    for (let i = 0; i < this.methods.length; i++) {
      const m = this.methods[i];
      const nextM = this.methods[i + 1];
      const pStart = Math.max(0, m.paramList - 1);
      const pEnd = nextM ? Math.max(pStart, nextM.paramList - 1) : this.params.length;
      const paramRows = this.params.slice(pStart, pEnd);

      const owner = m.ownerTypeDefIndex >= 0 ? this.typeDefs[m.ownerTypeDefIndex] : null;
      const ctx = {
        typeGenericParams: owner?.genericParams || [],
        methodGenericParams: m.genericParams || []
      };

      const sig = this.decodeMethodSignature(m.sigIdx, ctx);
      m.resolvedReturnType = sig.returnType;
      m.parameters = sig.paramTypes.map((pType, idx) => {
        const row = paramRows.find((r) => r.sequence === idx + 1);
        const pFlags = row ? row.flags : 0;
        const isOut = (pFlags & 0x0002) !== 0 && (pFlags & 0x0001) === 0;
        const finalType = isOut && pType.startsWith('ref ') ? `out ${pType.slice(4)}` : pType;
        return {
          name: (row && row.name) || `arg${idx}`,
          resolvedType: finalType,
          rawType: pType.replace(/^(ref|out)\s+/, ''),
          isByRef: pType.startsWith('ref ') || isOut,
          isOut,
          typeIndex: -1
        };
      });
    }

    for (const prop of this.properties) {
      const owner = prop.ownerTypeDefIndex >= 0 ? this.typeDefs[prop.ownerTypeDefIndex] : null;
      const ctx = { typeGenericParams: owner?.genericParams || [], methodGenericParams: [] };
      prop.resolvedType = this.decodePropertySignature(prop.sigIdx, ctx);
    }
  }

  parsePropertiesAndEvents() {
    const S = this.strIdxSize;
    const B = this.blobIdxSize;
    const tdSz = this.tblIdxSize(0x02);

    const propOff = this.tableOffsets[0x17];
    if (propOff >= 0) {
      const step = this.tableRowSizes[0x17];
      for (let i = 0; i < this.rowCounts[0x17]; i++) {
        const p = propOff + i * step;
        this.properties.push({
          rid: i + 1,
          flags: this.reader.readUInt16At(p),
          name: this.getString(this.readIntBySize(p + 2, S)),
          sigIdx: this.readIntBySize(p + 2 + S, B),
          resolvedType: 'object',
          getter: null,
          setter: null,
          ownerTypeDefIndex: -1
        });
      }
    }

    const pmOff = this.tableOffsets[0x15];
    if (pmOff >= 0) {
      const step = this.tableRowSizes[0x15];
      const propIdxSz = this.tblIdxSize(0x17);
      const rows = [];
      for (let i = 0; i < this.rowCounts[0x15]; i++) {
        const p = pmOff + i * step;
        rows.push({
          parentRid: this.readIntBySize(p, tdSz),
          propList: this.readIntBySize(p + tdSz, propIdxSz)
        });
      }
      for (let i = 0; i < rows.length; i++) {
        const td = this.typeDefs[rows[i].parentRid - 1];
        if (!td) continue;
        const start = Math.max(0, rows[i].propList - 1);
        const end = rows[i + 1] ? Math.max(start, rows[i + 1].propList - 1) : this.properties.length;
        for (let k = start; k < end; k++) {
          this.properties[k].ownerTypeDefIndex = td.index;
          td.properties.push(this.properties[k]);
        }
      }
    }

    const evOff = this.tableOffsets[0x14];
    if (evOff >= 0) {
      const step = this.tableRowSizes[0x14];
      const etSz = this.codedIdxSize('TypeDefOrRef');
      for (let i = 0; i < this.rowCounts[0x14]; i++) {
        const p = evOff + i * step;
        const evType = this.decodeCodedIndex(this.readIntBySize(p + 2 + S, etSz), 'TypeDefOrRef');
        this.events.push({
          rid: i + 1,
          flags: this.reader.readUInt16At(p),
          name: this.getString(this.readIntBySize(p + 2, S)),
          eventType: this.resolveTypeDefOrRef(evType.tableId, evType.rid),
          addMethod: null,
          removeMethod: null,
          ownerTypeDefIndex: -1
        });
      }
    }

    const emOff = this.tableOffsets[0x12];
    if (emOff >= 0) {
      const step = this.tableRowSizes[0x12];
      const evIdxSz = this.tblIdxSize(0x14);
      const rows = [];
      for (let i = 0; i < this.rowCounts[0x12]; i++) {
        const p = emOff + i * step;
        rows.push({
          parentRid: this.readIntBySize(p, tdSz),
          eventList: this.readIntBySize(p + tdSz, evIdxSz)
        });
      }
      for (let i = 0; i < rows.length; i++) {
        const td = this.typeDefs[rows[i].parentRid - 1];
        if (!td) continue;
        const start = Math.max(0, rows[i].eventList - 1);
        const end = rows[i + 1] ? Math.max(start, rows[i + 1].eventList - 1) : this.events.length;
        for (let k = start; k < end; k++) {
          this.events[k].ownerTypeDefIndex = td.index;
          td.events.push(this.events[k]);
        }
      }
    }

    const msOff = this.tableOffsets[0x18];
    if (msOff >= 0) {
      const step = this.tableRowSizes[0x18];
      const mdSz = this.tblIdxSize(0x06);
      const semSz = this.codedIdxSize('HasSemantics');
      for (let i = 0; i < this.rowCounts[0x18]; i++) {
        const p = msOff + i * step;
        const semantics = this.reader.readUInt16At(p);
        const methodRid = this.readIntBySize(p + 2, mdSz);
        const assoc = this.decodeCodedIndex(this.readIntBySize(p + 2 + mdSz, semSz), 'HasSemantics');
        const method = this.methods[methodRid - 1];
        if (!method) continue;

        if (assoc.tableId === 0x17 && assoc.rid > 0) {
          const prop = this.properties[assoc.rid - 1];
          if (prop) {
            if (semantics & 0x0002) { prop.getter = method; method.isPropertyAccessor = true; }
            if (semantics & 0x0001) { prop.setter = method; method.isPropertyAccessor = true; }
          }
        } else if (assoc.tableId === 0x14 && assoc.rid > 0) {
          const ev = this.events[assoc.rid - 1];
          if (ev) {
            if (semantics & 0x0008) { ev.addMethod = method; method.isEventAccessor = true; }
            if (semantics & 0x0010) { ev.removeMethod = method; method.isEventAccessor = true; }
          }
        }
      }
    }
  }

  decodeConstantBlob(elemType, valIdx) {
    const blob = this.getBlob(valIdx);
    if (blob.length === 0) return null;
    const v = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
    switch (elemType) {
      case 0x02: return blob[0] !== 0;
      case 0x03: return blob.length >= 2 ? String.fromCharCode(v.getUint16(0, true)) : '';
      case 0x04: return v.getInt8(0);
      case 0x05: return blob[0];
      case 0x06: return blob.length >= 2 ? v.getInt16(0, true) : 0;
      case 0x07: return blob.length >= 2 ? v.getUint16(0, true) : 0;
      case 0x08: return blob.length >= 4 ? v.getInt32(0, true) : 0;
      case 0x09: return blob.length >= 4 ? v.getUint32(0, true) : 0;
      case 0x0A: return blob.length >= 8 ? Number(v.getBigInt64(0, true)) : 0;
      case 0x0B: return blob.length >= 8 ? Number(v.getBigUint64(0, true)) : 0;
      case 0x0C: return blob.length >= 4 ? Number(v.getFloat32(0, true).toPrecision(7)) : 0;
      case 0x0D: return blob.length >= 8 ? Number(v.getFloat64(0, true).toPrecision(12)) : 0;
      case 0x0E: return new TextDecoder('utf-16le').decode(blob);
      case 0x12: return null;
      default: return null;
    }
  }

  decodeLocalVarSignature(localVarSigTok, genericCtx = null) {
    if (!localVarSigTok || ((localVarSigTok >>> 24) & 0xFF) !== 0x11) return [];
    const rid = localVarSigTok & 0x00FFFFFF;
    const row = this.standAloneSigs[rid - 1];
    if (!row) return [];

    const blob = this.getBlob(row.sigIdx);
    if (blob.length < 2 || blob[0] !== 0x07) return [];
    const state = { pos: 1 };
    const count = this.readBlobCompressedUInt(blob, state);
    const locals = [];
    for (let i = 0; i < count && state.pos < blob.length; i++) {
      locals.push(this.decodeTypeFromBlob(blob, state, 0, genericCtx));
    }
    return locals;
  }

  getEnumMap(typeName) {
    if (!typeName) return null;
    const clean = typeName.replace(/^(ref|out)\s+/, '');
    return (
      this.enumValueMap.get(clean) ||
      (this.sharedEnumValueMap && this.sharedEnumValueMap.get(clean)) ||
      null
    );
  }

  isEnumType(typeName) {
    return this.getEnumMap(typeName) !== null;
  }

  isValueTypeName(typeName) {
    if (!typeName) return false;
    const clean = typeName.replace(/^(ref|out)\s+/, '').replace(/<.*$/, '');
    if (PRIMITIVE_VALUE_TYPES.has(clean)) return true;
    if (this.valueTypeNames.has(clean)) return true;
    if (this.sharedValueTypeNames && this.sharedValueTypeNames.has(clean)) return true;
    if (this.isEnumType(clean)) return true;
    return false;
  }

  formatEnumLiteral(typeName, intValue) {
    if (!typeName || typeof intValue !== 'number') return null;
    const clean = typeName.replace(/^(ref|out)\s+/, '');
    const map = this.getEnumMap(clean);
    if (!map) return null;
    const member = map.get(intValue);
    return member ? `${clean}.${member}` : null;
  }

  /**
   * Extrai os argumentos genéricos concretos de um TypeSpec (ex: List<ActorModel> -> ['ActorModel'])
   * para substituir T / TKey / TValue ao decodificar assinaturas de MemberRef!
   */
  extractGenericArgsFromTypeSpec(rid, genericCtx = null) {
    const ts = this.typeSpecs[rid - 1];
    if (!ts) return null;
    const blob = this.getBlob(ts.sigIdx);
    if (blob.length < 3 || blob[0] !== 0x15) return null; // 0x15 = GENERICINST
    const state = { pos: 1 };
    // Pula o tipo genérico base (CLASS/VALUETYPE + coded index)
    const elem = blob[state.pos++];
    if (elem === 0x11 || elem === 0x12) {
      this.readBlobCompressedUInt(blob, state);
    } else {
      return null;
    }
    const argCount = this.readBlobCompressedUInt(blob, state);
    const args = [];
    for (let i = 0; i < argCount && state.pos < blob.length; i++) {
      args.push(this.decodeTypeFromBlob(blob, state, 0, genericCtx));
    }
    return args;
  }

  resolveTypeDefOrRef(tableId, rid, genericCtx = null, asGenericBase = false) {
    if (rid <= 0) return 'object';
    if (tableId === 0x02) {
      const td = this.typeDefs[rid - 1];
      if (!td) return `TypeDef_${rid}`;
      // Usa fullRawBaseName (sem <T>) quando for base de uma instância genérica!
      const raw = asGenericBase ? td.fullRawBaseName : (td.fullDisplayName || td.rawBaseName);
      return cleanTypeName(asGenericBase ? stripTrailingGenericArgs(raw) : raw);
    }
    if (tableId === 0x01) {
      const tr = this.typeRefs[rid - 1];
      if (!tr) return `TypeRef_${rid}`;
      if (tr.scope && tr.scope.tableId === 0x01 && tr.scope.rid > 0) {
        const parent = this.resolveTypeDefOrRef(0x01, tr.scope.rid, genericCtx, asGenericBase);
        return `${parent}.${cleanTypeName(tr.name)}`;
      }
      const full = tr.namespace ? `${tr.namespace}.${tr.name}` : tr.name;
      return cleanTypeName(full);
    }
    if (tableId === 0x1B) {
      const ts = this.typeSpecs[rid - 1];
      if (!ts) return `TypeSpec_${rid}`;
      const blob = this.getBlob(ts.sigIdx);
      return this.decodeTypeFromBlob(blob, { pos: 0 }, 0, genericCtx);
    }
    return `Type_${tableId}_${rid}`;
  }

  resolveToken(token, genericCtx = null) {
    const hasGenericCtx = Boolean(
      genericCtx &&
      ((genericCtx.typeGenericParams && genericCtx.typeGenericParams.length > 0) ||
       (genericCtx.methodGenericParams && genericCtx.methodGenericParams.length > 0))
    );
    if (!hasGenericCtx && this.tokenCache.has(token)) {
      return this.tokenCache.get(token);
    }

    const result = this._resolveTokenUncached(token, genericCtx);
    if (!hasGenericCtx) {
      this.tokenCache.set(token, result);
    }
    return result;
  }

  _resolveTokenUncached(token, genericCtx = null) {
    const tableId = (token >>> 24) & 0xFF;
    const rid = token & 0x00FFFFFF;

    if (tableId === 0x70) return { kind: 'string', text: this.getUserString(token) };
    if (tableId === 0x02 || tableId === 0x01 || tableId === 0x1B) {
      return { kind: 'type', name: this.resolveTypeDefOrRef(tableId, rid, genericCtx) };
    }
    if (tableId === 0x04) {
      const f = this.fields[rid - 1];
      return {
        kind: 'field',
        name: f ? f.name : `field_${rid}`,
        owner: f ? f.ownerName : '',
        fieldType: f ? f.resolvedType : 'object',
        isStatic: f ? (f.flags & 0x0010) !== 0 : false
      };
    }
    if (tableId === 0x06) {
      const m = this.methods[rid - 1];
      return {
        kind: 'method',
        name: m ? stripGenericArity(m.name) : `Method_${rid}`,
        owner: m ? m.ownerName : '',
        isStatic: m ? (m.flags & 0x0010) !== 0 : false,
        paramCount: m ? m.parameters.length : 0,
        paramTypes: m ? m.parameters.map((p) => p.resolvedType) : [],
        returnType: m ? m.resolvedReturnType : 'void',
        returnsVoid: m ? (m.resolvedReturnType === 'void' || m.name === '.ctor') : false
      };
    }
    if (tableId === 0x0A) {
      const mr = this.memberRefs[rid - 1];
      if (!mr) {
        return { kind: 'member', name: `MemberRef_${rid}`, owner: '', paramCount: 0, paramTypes: [], returnType: 'object', isStatic: true, returnsVoid: false };
      }
      const owner = this.resolveTypeDefOrRef(mr.parent.tableId, mr.parent.rid, genericCtx);

      // Se o pai for TypeSpec genérico (ex: List<ActorModel> ou Dictionary<RollDiceType, ...>),
      // substitui os argumentos genéricos T, TKey, TValue na assinatura do membro!
      let memberCtx = genericCtx;
      if (mr.parent.tableId === 0x1B && mr.parent.rid > 0) {
        const parentTypeArgs = this.extractGenericArgsFromTypeSpec(mr.parent.rid, genericCtx);
        if (parentTypeArgs && parentTypeArgs.length > 0) {
          memberCtx = {
            typeGenericParams: parentTypeArgs,
            methodGenericParams: genericCtx?.methodGenericParams || []
          };
        }
      }

      const blob = this.getBlob(mr.sigIdx);
      if (blob.length > 0 && blob[0] === 0x06) {
        return { kind: 'field', name: mr.name, owner, fieldType: this.decodeFieldSignature(mr.sigIdx, memberCtx), isStatic: false };
      }
      const sig = this.decodeMethodSignature(mr.sigIdx, memberCtx);
      return {
        kind: 'method',
        name: stripGenericArity(mr.name),
        owner,
        isStatic: !sig.hasThis,
        paramCount: sig.paramTypes.length,
        paramTypes: sig.paramTypes,
        returnType: sig.returnType,
        returnsVoid: sig.returnType === 'void' || mr.name === '.ctor'
      };
    }
    if (tableId === 0x2B) {
      const ms = this.methodSpecs[rid - 1];
      if (!ms) return { kind: 'method', name: `MethodSpec_${rid}`, owner: '', paramCount: 0, paramTypes: [], returnType: 'object', isStatic: true, returnsVoid: false };
      const args = this.decodeMethodSpecArgs(ms.instIdx, genericCtx);
      const specCtx = {
        typeGenericParams: genericCtx?.typeGenericParams || [],
        methodGenericParams: args
      };
      const baseTok = (ms.method.tableId << 24) | ms.method.rid;
      const base = this.resolveToken(baseTok, specCtx);
      return { ...base, name: `${base.name}<${args.join(', ')}>` };
    }
    return { kind: 'unknown', name: `token_0x${token.toString(16)}` };
  }

  decodeFieldSignature(sigIdx, genericCtx = null) {
    const blob = this.getBlob(sigIdx);
    if (blob.length < 2) return 'object';
    return this.decodeTypeFromBlob(blob, { pos: 1 }, 0, genericCtx);
  }

  decodePropertySignature(sigIdx, genericCtx = null) {
    const blob = this.getBlob(sigIdx);
    if (blob.length < 3) return 'object';
    const state = { pos: 1 };
    this.readBlobCompressedUInt(blob, state);
    return this.decodeTypeFromBlob(blob, state, 0, genericCtx);
  }

  decodeMethodSignature(sigIdx, genericCtx = null) {
    const blob = this.getBlob(sigIdx);
    if (blob.length < 3) return { hasThis: false, returnType: 'void', paramTypes: [] };
    const state = { pos: 0 };
    const callConv = blob[state.pos++];
    const hasThis = (callConv & 0x20) !== 0;
    const isGeneric = (callConv & 0x10) !== 0;
    if (isGeneric) this.readBlobCompressedUInt(blob, state);
    const paramCount = this.readBlobCompressedUInt(blob, state);
    const returnType = this.decodeTypeFromBlob(blob, state, 0, genericCtx);
    const paramTypes = [];
    for (let i = 0; i < paramCount && state.pos < blob.length; i++) {
      paramTypes.push(this.decodeTypeFromBlob(blob, state, 0, genericCtx));
    }
    return { hasThis, returnType, paramTypes };
  }

  decodeMethodSpecArgs(sigIdx, genericCtx = null) {
    const blob = this.getBlob(sigIdx);
    if (blob.length < 3) return [];
    const state = { pos: 1 };
    const count = this.readBlobCompressedUInt(blob, state);
    const args = [];
    for (let i = 0; i < count && state.pos < blob.length; i++) {
      args.push(this.decodeTypeFromBlob(blob, state, 0, genericCtx));
    }
    return args;
  }

  readBlobCompressedUInt(blob, state) {
    if (state.pos >= blob.length) return 0;
    const b0 = blob[state.pos++];
    if ((b0 & 0x80) === 0) return b0;
    if ((b0 & 0xC0) === 0x80) {
      const b1 = blob[state.pos++] ?? 0;
      return ((b0 & 0x3F) << 8) | b1;
    }
    const b1 = blob[state.pos++] ?? 0;
    const b2 = blob[state.pos++] ?? 0;
    const b3 = blob[state.pos++] ?? 0;
    return ((b0 & 0x1F) << 24) | (b1 << 16) | (b2 << 8) | b3;
  }

  decodeTypeFromBlob(blob, state, depth = 0, genericCtx = null, asGenericBase = false) {
    if (state.pos >= blob.length || depth > 8) return 'object';
    const elem = blob[state.pos++];

    if (ELEMENT_TYPE_PRIMITIVES[elem]) return ELEMENT_TYPE_PRIMITIVES[elem];
    if (elem === 0x1F || elem === 0x20) {
      this.readBlobCompressedUInt(blob, state);
      return this.decodeTypeFromBlob(blob, state, depth + 1, genericCtx, asGenericBase);
    }
    if (elem === 0x45) return this.decodeTypeFromBlob(blob, state, depth + 1, genericCtx, asGenericBase);
    if (elem === 0x10) return `ref ${this.decodeTypeFromBlob(blob, state, depth + 1, genericCtx)}`;
    if (elem === 0x0F) return `${this.decodeTypeFromBlob(blob, state, depth + 1, genericCtx)}*`;
    if (elem === 0x1D) return `${this.decodeTypeFromBlob(blob, state, depth + 1, genericCtx)}[]`;

    if (elem === 0x11 || elem === 0x12) {
      const coded = this.readBlobCompressedUInt(blob, state);
      const dec = this.decodeCodedIndex(coded, 'TypeDefOrRef');
      return this.resolveTypeDefOrRef(dec.tableId, dec.rid, genericCtx, asGenericBase);
    }
    if (elem === 0x13) {
      const num = this.readBlobCompressedUInt(blob, state);
      return (genericCtx?.typeGenericParams?.[num]) || (num === 0 ? 'T' : `T${num}`);
    }
    if (elem === 0x1E) {
      const num = this.readBlobCompressedUInt(blob, state);
      return (genericCtx?.methodGenericParams?.[num]) || (num === 0 ? 'T' : `T${num}`);
    }
    if (elem === 0x15) {
      const baseName = stripTrailingGenericArgs(
        stripGenericArity(this.decodeTypeFromBlob(blob, state, depth + 1, genericCtx, true))
      );
      const argCount = this.readBlobCompressedUInt(blob, state);
      const args = [];
      for (let i = 0; i < argCount && state.pos < blob.length; i++) {
        args.push(this.decodeTypeFromBlob(blob, state, depth + 1, genericCtx));
      }
      if ((baseName === 'Nullable' || baseName === 'System.Nullable') && args.length === 1) {
        return `${args[0]}?`;
      }
      // Formata Enumerator aninhado em List<T> de forma natural: List<T>.Enumerator
      if (baseName.endsWith('.Enumerator') && args.length === 1) {
        const outer = baseName.slice(0, -11);
        return `${outer}<${args[0]}>.Enumerator`;
      }
      return `${baseName}<${args.join(', ')}>`;
    }
    if (elem === 0x14) {
      const elemType = this.decodeTypeFromBlob(blob, state, depth + 1, genericCtx);
      const rank = this.readBlobCompressedUInt(blob, state);
      const numSizes = this.readBlobCompressedUInt(blob, state);
      for (let i = 0; i < numSizes; i++) this.readBlobCompressedUInt(blob, state);
      const numLo = this.readBlobCompressedUInt(blob, state);
      for (let i = 0; i < numLo; i++) this.readBlobCompressedUInt(blob, state);
      return `${elemType}[${','.repeat(Math.max(0, rank - 1))}]`;
    }

    return `Type_0x${elem.toString(16)}`;
  }
}
