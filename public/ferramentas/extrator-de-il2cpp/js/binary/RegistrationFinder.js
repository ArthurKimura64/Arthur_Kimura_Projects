/**
 * RegistrationFinder.js (Windows PE32+ / x86-64)
 * Localiza Il2CppCodeGenModules e Il2CppMetadataRegistration em GameAssembly.dll.
 */
export class RegistrationFinder {
  constructor(peParser, metadata, logFn = () => {}) {
    this.pe = peParser;
    this.metadata = metadata;
    this.log = logFn;
  }

  run() {
    if (!this.pe.is64Bit) {
      this.log('[Finder] Aviso: Busca automática otimizada para Windows 64-bit (PE32+).');
    }

    const codeResult = this.findAndLinkCodeGenModules();
    const metaRegResult = this.findMetadataRegistration();

    return {
      codeRegistration: codeResult,
      metadataRegistration: metaRegResult
    };
  }

  findAndLinkCodeGenModules() {
    this.log('[Finder] Procurando Il2CppCodeGenModules em GameAssembly.dll...');

    const imageNameSet = new Set(this.metadata.images.map((img) => img.name));
    const imageNameToVa = new Map();

    let foundStringCount = 0;
    for (const img of this.metadata.images) {
      if (!img.name) continue;
      const va = this.pe.findAsciiStringVa(img.name);
      if (va !== 0n) {
        imageNameToVa.set(va, img.name);
        foundStringCount++;
      }
    }

    this.log(`[Finder] Strings de assemblies encontradas no PE: ${foundStringCount}/${imageNameSet.size}`);
    if (foundStringCount === 0) {
      return { modulesMatched: 0, methodsLinked: 0 };
    }

    const ptrSize = this.pe.pointerSize;
    const moduleMap = new Map();

    for (const sec of this.pe.sections) {
      if (sec.isExecutable || sec.rawSize < ptrSize * 3) continue;

      const start = sec.rawPointer;
      const end = sec.rawPointer + sec.rawSize - ptrSize * 3;

      for (let pos = start; pos <= end; pos += ptrSize) {
        const candidateStrVa = this.pe.readPointerAt(pos);
        const matchedName = imageNameToVa.get(candidateStrVa);
        if (!matchedName || moduleMap.has(matchedName)) continue;

        const methodPointerCount = this.pe.reader.readUInt32At(pos + ptrSize);
        const methodPointersVa = this.pe.readPointerAt(pos + ptrSize * 2);

        if (methodPointerCount > 500000) continue;
        if (methodPointerCount > 0 && !this.pe.isValidVa(methodPointersVa, false)) continue;

        if (methodPointerCount > 0) {
          const tableOff = this.pe.vaToFileOffset(methodPointersVa);
          if (tableOff < 0) continue;

          let looksExecutable = false;
          const sampleLimit = Math.min(methodPointerCount, 24);
          for (let s = 0; s < sampleLimit; s++) {
            const fnVa = this.pe.readPointerAt(tableOff + s * ptrSize);
            if (fnVa !== 0n) {
              looksExecutable = this.pe.isValidVa(fnVa, true);
              break;
            }
          }
          if (!looksExecutable && methodPointerCount > 10) continue;
        }

        moduleMap.set(matchedName, {
          name: matchedName,
          moduleVa: this.pe.fileOffsetToVa(pos),
          methodPointerCount,
          methodPointersVa
        });
      }
    }

    this.log(`[Finder] Il2CppCodeGenModules validados: ${moduleMap.size}/${this.metadata.images.length}`);

    let methodsLinked = 0;
    let pdataMatched = 0;

    for (const typeDef of this.metadata.types) {
      const mod = moduleMap.get(typeDef.assemblyName);
      if (!mod || mod.methodPointerCount === 0) continue;

      const tableFileOffset = this.pe.vaToFileOffset(mod.methodPointersVa);
      if (tableFileOffset < 0) continue;

      for (const method of typeDef.methods) {
        const rid = method.token & 0x00FFFFFF;
        const idx = rid - 1;
        if (idx < 0 || idx >= mod.methodPointerCount) continue;

        const fnVa = this.pe.readPointerAt(tableFileOffset + idx * ptrSize);
        if (fnVa !== 0n && this.pe.isValidVa(fnVa, true)) {
          method.va = fnVa;
          method.rva = Number(fnVa - this.pe.imageBase);
          method.fileOffset = this.pe.rvaToFileOffset(method.rva);

          const exactSize = this.pe.getFunctionSizeFromPdata(method.rva);
          if (exactSize !== null) {
            method.byteSize = exactSize;
            pdataMatched++;
          }
          methodsLinked++;
        }
      }
    }

    this.log(
      `[Finder] Métodos vinculados: ${methodsLinked}/${this.metadata.methods.length} ` +
      `(tamanho exato via .pdata em ${pdataMatched} métodos).`
    );

    return {
      modulesMatched: moduleMap.size,
      methodsLinked,
      pdataMatched
    };
  }

  findMetadataRegistration() {
    this.log('[Finder] Procurando Il2CppMetadataRegistration...');
    const expectedTypeDefCount = this.metadata.types.length;
    if (expectedTypeDefCount === 0 || !this.pe.is64Bit) {
      return { found: false, typesCount: 0, il2cppTypes: [], fieldOffsetsLinked: 0 };
    }

    const structSize = 128;

    for (const sec of this.pe.sections) {
      if (sec.isExecutable || sec.rawSize < structSize) continue;

      const start = sec.rawPointer;
      const end = sec.rawPointer + sec.rawSize - structSize;

      for (let pos = start; pos <= end; pos += 8) {
        const fieldOffsetsCount = this.pe.reader.readInt32At(pos + 80);
        if (fieldOffsetsCount !== expectedTypeDefCount) continue;

        const typeDefSizesCount = this.pe.reader.readInt32At(pos + 96);
        if (typeDefSizesCount !== expectedTypeDefCount) continue;

        const typesCount = this.pe.reader.readInt32At(pos + 48);
        if (typesCount < expectedTypeDefCount || typesCount > 2500000) continue;

        const typesPtrVa = this.pe.readPointerAt(pos + 56);
        const fieldOffsetsPtrVa = this.pe.readPointerAt(pos + 88);
        const typeDefSizesPtrVa = this.pe.readPointerAt(pos + 104);

        if (
          !this.pe.isValidVa(typesPtrVa, false) ||
          !this.pe.isValidVa(fieldOffsetsPtrVa, false) ||
          !this.pe.isValidVa(typeDefSizesPtrVa, false)
        ) {
          continue;
        }

        const regVa = this.pe.fileOffsetToVa(pos);
        this.log(
          `[Finder] Il2CppMetadataRegistration encontrada em VA 0x${regVa.toString(16)} ` +
          `(${typesCount} Il2CppTypes, ${fieldOffsetsCount} tabelas de fieldOffsets).`
        );

        const il2cppTypes = this.readIl2CppTypes(typesPtrVa, typesCount);
        const fieldOffsetsLinked = this.applyFieldOffsets(fieldOffsetsPtrVa, expectedTypeDefCount);

        return {
          found: true,
          vaHex: `0x${regVa.toString(16)}`,
          typesCount,
          il2cppTypes,
          fieldOffsetsLinked
        };
      }
    }

    this.log('[Finder] Il2CppMetadataRegistration não encontrada.');
    return { found: false, typesCount: 0, il2cppTypes: [], fieldOffsetsLinked: 0 };
  }

  readIl2CppTypes(typesPtrVa, typesCount) {
    const tableOff = this.pe.vaToFileOffset(typesPtrVa);
    if (tableOff < 0) return [];

    const types = new Array(typesCount);
    for (let i = 0; i < typesCount; i++) {
      const typeStructVa = this.pe.readPointerAt(tableOff + i * 8);
      const typeStructOff = this.pe.vaToFileOffset(typeStructVa);
      if (typeStructOff < 0 || !this.pe.reader.canRead(16, typeStructOff)) {
        types[i] = null;
        continue;
      }

      const dataRaw = this.pe.reader.readUInt64At(typeStructOff);
      const dataInt32 = this.pe.reader.readInt32At(typeStructOff);
      const attrs = this.pe.reader.view.getUint16(typeStructOff + 8, true);
      const typeEnum = this.pe.reader.bytes[typeStructOff + 10];
      const flagsByte = this.pe.reader.bytes[typeStructOff + 11];
      const byref = (flagsByte & 0x20) !== 0 || (flagsByte & 0x40) !== 0;

      types[i] = { index: i, dataRaw, dataInt32, attrs, typeEnum, byref };
    }

    return types;
  }

  applyFieldOffsets(fieldOffsetsPtrVa, typeDefCount) {
    const tableOff = this.pe.vaToFileOffset(fieldOffsetsPtrVa);
    if (tableOff < 0) return 0;

    let linked = 0;
    for (let t = 0; t < typeDefCount; t++) {
      const typeDef = this.metadata.types[t];
      if (!typeDef || typeDef.fields.length === 0) continue;

      const perTypeArrayVa = this.pe.readPointerAt(tableOff + t * 8);
      if (perTypeArrayVa === 0n) continue;

      const perTypeOff = this.pe.vaToFileOffset(perTypeArrayVa);
      if (perTypeOff < 0) continue;

      for (let f = 0; f < typeDef.fields.length; f++) {
        const pos = perTypeOff + f * 4;
        if (!this.pe.reader.canRead(4, pos)) break;
        const fieldOffset = this.pe.reader.readInt32At(pos);
        if (fieldOffset >= 0 && fieldOffset < 0x100000) {
          typeDef.fields[f].byteOffset = fieldOffset;
          linked++;
        }
      }
    }

    this.log(`[Finder] Offsets de memória aplicados em ${linked} campos.`);
    return linked;
  }
}
