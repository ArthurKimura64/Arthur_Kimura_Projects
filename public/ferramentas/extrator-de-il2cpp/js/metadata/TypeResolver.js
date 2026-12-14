/**
 * TypeResolver.js
 * Converte índices inteiros (typeIndex) do global-metadata.dat em nomes reais de tipos C#
 * e vincula o parentTypeDefIndex para permitir resolução de campos herdados na decompilação.
 */

const IL2CPP_TYPE = {
  VOID: 0x01,
  BOOLEAN: 0x02,
  CHAR: 0x03,
  I1: 0x04,
  U1: 0x05,
  I2: 0x06,
  U2: 0x07,
  I4: 0x08,
  U4: 0x09,
  I8: 0x0A,
  U8: 0x0B,
  R4: 0x0C,
  R8: 0x0D,
  STRING: 0x0E,
  PTR: 0x0F,
  BYREF: 0x10,
  VALUETYPE: 0x11,
  CLASS: 0x12,
  VAR: 0x13,
  ARRAY: 0x14,
  GENERICINST: 0x15,
  TYPEDBYREF: 0x16,
  I: 0x18,
  U: 0x19,
  OBJECT: 0x1C,
  SZARRAY: 0x1D,
  MVAR: 0x1E
};

const PRIMITIVE_NAMES = {
  [IL2CPP_TYPE.VOID]: 'void',
  [IL2CPP_TYPE.BOOLEAN]: 'bool',
  [IL2CPP_TYPE.CHAR]: 'char',
  [IL2CPP_TYPE.I1]: 'sbyte',
  [IL2CPP_TYPE.U1]: 'byte',
  [IL2CPP_TYPE.I2]: 'short',
  [IL2CPP_TYPE.U2]: 'ushort',
  [IL2CPP_TYPE.I4]: 'int',
  [IL2CPP_TYPE.U4]: 'uint',
  [IL2CPP_TYPE.I8]: 'long',
  [IL2CPP_TYPE.U8]: 'ulong',
  [IL2CPP_TYPE.R4]: 'float',
  [IL2CPP_TYPE.R8]: 'double',
  [IL2CPP_TYPE.STRING]: 'string',
  [IL2CPP_TYPE.I]: 'IntPtr',
  [IL2CPP_TYPE.U]: 'UIntPtr',
  [IL2CPP_TYPE.OBJECT]: 'object',
  [IL2CPP_TYPE.TYPEDBYREF]: 'TypedReference'
};

export class TypeResolver {
  constructor(metadata, peParser, il2cppTypes = []) {
    this.metadata = metadata;
    this.pe = peParser;
    this.il2cppTypes = il2cppTypes;
    this.cache = new Map();
  }

  resolveAll() {
    if (!this.il2cppTypes || this.il2cppTypes.length === 0) return;

    for (const typeDef of this.metadata.types) {
      if (typeDef.parentIndex >= 0) {
        typeDef.resolvedParentType = this.resolveTypeIndex(typeDef.parentIndex);
        const parentEntry = this.il2cppTypes[typeDef.parentIndex];
        if (
          parentEntry &&
          (parentEntry.typeEnum === IL2CPP_TYPE.CLASS || parentEntry.typeEnum === IL2CPP_TYPE.VALUETYPE)
        ) {
          typeDef.parentTypeDefIndex = parentEntry.dataInt32;
        }
      }

      for (const field of typeDef.fields) {
        field.resolvedType = this.resolveTypeIndex(field.typeIndex);
      }

      for (const method of typeDef.methods) {
        method.resolvedReturnType = this.resolveTypeIndex(method.returnTypeIndex);
        for (const param of method.parameters) {
          param.resolvedType = this.resolveTypeIndex(param.typeIndex);
        }
      }
    }
  }

  resolveTypeIndex(typeIndex, depth = 0) {
    if (typeIndex < 0) return 'void';
    if (this.cache.has(typeIndex)) return this.cache.get(typeIndex);
    if (depth > 8) return `Type_${typeIndex}`;

    const entry = this.il2cppTypes[typeIndex];
    if (!entry) return `Type_${typeIndex}`;

    const name = this.resolveIl2CppTypeEntry(entry, depth);
    this.cache.set(typeIndex, name);
    return name;
  }

  resolveIl2CppTypeEntry(entry, depth = 0) {
    if (!entry || depth > 8) return 'object';

    if (PRIMITIVE_NAMES[entry.typeEnum]) {
      return PRIMITIVE_NAMES[entry.typeEnum];
    }

    if (entry.typeEnum === IL2CPP_TYPE.CLASS || entry.typeEnum === IL2CPP_TYPE.VALUETYPE) {
      const def = this.metadata.types[entry.dataInt32];
      return def ? this.formatTypeName(def) : `TypeDef_${entry.dataInt32}`;
    }

    if (entry.typeEnum === IL2CPP_TYPE.SZARRAY || entry.typeEnum === IL2CPP_TYPE.PTR) {
      const elemEntry = this.readIl2CppTypeAtVa(entry.dataRaw);
      const elemName = elemEntry ? this.resolveIl2CppTypeEntry(elemEntry, depth + 1) : 'object';
      return entry.typeEnum === IL2CPP_TYPE.SZARRAY ? `${elemName}[]` : `${elemName}*`;
    }

    if (entry.typeEnum === IL2CPP_TYPE.ARRAY) {
      const arrOff = this.pe ? this.pe.vaToFileOffset(entry.dataRaw) : -1;
      if (arrOff >= 0 && this.pe.reader.canRead(12, arrOff)) {
        const elemTypeVa = this.pe.readPointerAt(arrOff);
        const rank = this.pe.reader.bytes[arrOff + 8] || 1;
        const elemEntry = this.readIl2CppTypeAtVa(elemTypeVa);
        const elemName = elemEntry ? this.resolveIl2CppTypeEntry(elemEntry, depth + 1) : 'object';
        return `${elemName}[${','.repeat(Math.max(0, rank - 1))}]`;
      }
      return 'Array';
    }

    if (entry.typeEnum === IL2CPP_TYPE.GENERICINST) {
      return this.resolveGenericInstance(entry.dataRaw, depth + 1);
    }

    if (entry.typeEnum === IL2CPP_TYPE.VAR || entry.typeEnum === IL2CPP_TYPE.MVAR) {
      return `T_${entry.dataInt32}`;
    }

    return `TypeEnum_0x${entry.typeEnum.toString(16)}`;
  }

  resolveGenericInstance(genericClassVa, depth) {
    if (!this.pe) return 'GenericInst';
    const off = this.pe.vaToFileOffset(genericClassVa);
    if (off < 0 || !this.pe.reader.canRead(16, off)) return 'GenericInst';

    const baseTypeVa = this.pe.readPointerAt(off);
    const classInstVa = this.pe.readPointerAt(off + 8);

    const baseEntry = this.readIl2CppTypeAtVa(baseTypeVa);
    let baseName = baseEntry ? this.resolveIl2CppTypeEntry(baseEntry, depth + 1) : 'Generic';
    baseName = baseName.replace(/`\d+$/, '');

    const instOff = this.pe.vaToFileOffset(classInstVa);
    if (instOff < 0 || !this.pe.reader.canRead(16, instOff)) {
      return `${baseName}<>`;
    }

    const argCount = this.pe.reader.readUInt32At(instOff);
    const argvVa = this.pe.readPointerAt(instOff + 8);
    const argvOff = this.pe.vaToFileOffset(argvVa);

    if (argCount === 0 || argCount > 16 || argvOff < 0) {
      return `${baseName}<>`;
    }

    const args = [];
    for (let i = 0; i < argCount; i++) {
      const argTypeVa = this.pe.readPointerAt(argvOff + i * 8);
      const argEntry = this.readIl2CppTypeAtVa(argTypeVa);
      args.push(argEntry ? this.resolveIl2CppTypeEntry(argEntry, depth + 1) : 'object');
    }

    return `${baseName}<${args.join(', ')}>`;
  }

  readIl2CppTypeAtVa(vaBigInt) {
    if (!this.pe || vaBigInt === 0n) return null;
    const off = this.pe.vaToFileOffset(vaBigInt);
    if (off < 0 || !this.pe.reader.canRead(16, off)) return null;

    return {
      dataRaw: this.pe.reader.readUInt64At(off),
      dataInt32: this.pe.reader.readInt32At(off),
      attrs: this.pe.reader.view.getUint16(off + 8, true),
      typeEnum: this.pe.reader.bytes[off + 10],
      byref: false
    };
  }

  formatTypeName(typeDef) {
    if (!typeDef.name) return 'UnnamedType';
    const clean = typeDef.name.replace(/`\d+$/, '');
    const map = {
      Void: 'void', Boolean: 'bool', Int32: 'int', UInt32: 'uint', Int64: 'long',
      UInt64: 'ulong', Single: 'float', Double: 'double', String: 'string',
      Object: 'object', Byte: 'byte', SByte: 'sbyte', Int16: 'short', UInt16: 'ushort',
      Char: 'char', Decimal: 'decimal'
    };
    return (typeDef.namespace === 'System' && map[clean]) ? map[clean] : clean;
  }
}
