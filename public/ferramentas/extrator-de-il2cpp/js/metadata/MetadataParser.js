import { BinaryReader } from '../core/BinaryReader.js';
import { getMetadataSchema } from './MetadataSchemas.js';

const IL2CPP_METADATA_MAGIC = 0xFAB11BAF;

export class MetadataParser {
  constructor(arrayBuffer, logFn = () => {}) {
    this.reader = new BinaryReader(arrayBuffer);
    this.log = logFn;
    this.header = {};
    this.schema = null;
  }

  parse() {
    this.reader.seek(0);
    const sanity = this.reader.readUInt32();
    if (sanity !== IL2CPP_METADATA_MAGIC) {
      throw new Error(`Assinatura inválida: 0x${sanity.toString(16).toUpperCase()}. Esperado 0xFAB11BAF.`);
    }

    const version = this.reader.readInt32();
    this.schema = getMetadataSchema(version);
    this.log(`[Metadata] Assinatura válida (0xFAB11BAF). Versão: ${this.schema.label}`);

    for (const fieldName of this.schema.headerFields) {
      this.header[fieldName] = {
        offset: this.reader.readInt32(),
        size: this.reader.readInt32()
      };
    }

    if (version === 24 && !this.isHeaderTableValid(this.header.images)) {
      this.reader.seek(8);
      const modernFields = this.schema.headerFields.filter((f) => f !== 'rgctxEntries');
      this.header = {};
      for (const fieldName of modernFields) {
        this.header[fieldName] = {
          offset: this.reader.readInt32(),
          size: this.reader.readInt32()
        };
      }
    }

    const fields = this.parseFields();
    const parameters = this.parseParameters();
    const methods = this.parseMethods(parameters);
    const types = this.parseTypes(fields, methods);
    const images = this.parseImages(types);
    const stringLiterals = this.parseStringLiterals();

    this.log(
      `[Metadata] ${images.length} assemblies, ${types.length} tipos, ` +
      `${methods.length} métodos, ${fields.length} campos, ${stringLiterals.length} strings literais.`
    );

    return {
      version,
      schemaLabel: this.schema.label,
      header: this.header,
      stats: {
        images: images.length,
        types: types.length,
        methods: methods.length,
        fields: fields.length,
        strings: stringLiterals.length
      },
      images,
      types,
      methods,
      fields,
      stringLiterals
    };
  }

  isHeaderTableValid(entry) {
    return Boolean(entry && entry.offset > 0 && entry.size > 0 && entry.offset + entry.size <= this.reader.length);
  }

  readStringByIndex(index) {
    if (index < 0) return '';
    return this.reader.readNullTerminatedString(this.header.string.offset + index);
  }

  parseStringLiterals() {
    const lit = this.header.stringLiteral;
    const data = this.header.stringLiteralData;
    if (!this.isHeaderTableValid(lit) || !this.isHeaderTableValid(data)) return [];

    // Cada Il2CppStringLiteral tem 8 bytes: uint32 length, int32 dataIndex
    const count = Math.floor(lit.size / 8);
    const result = [];
    const decoder = this.reader.decoder;

    for (let i = 0; i < count; i++) {
      const p = lit.offset + i * 8;
      const len = this.reader.readUInt32At(p);
      const dataIdx = this.reader.readInt32At(p + 4);
      if (len > 0 && len < 2048 && dataIdx >= 0 && data.offset + dataIdx + len <= this.reader.length) {
        const val = decoder.decode(this.reader.bytes.subarray(data.offset + dataIdx, data.offset + dataIdx + len));
        result.push({ index: i, assemblyName: 'global-metadata.dat', value: val });
      }
    }
    return result;
  }

  parseFields() {
    const { offset, size } = this.header.fields;
    const stride = this.schema.structSizes.fieldDefinition;
    const count = Math.floor(size / stride);
    const list = new Array(count);

    for (let i = 0; i < count; i++) {
      this.reader.seek(offset + i * stride);
      const nameIndex = this.reader.readInt32();
      const typeIndex = this.reader.readInt32();
      const token = this.reader.readUInt32();

      list[i] = {
        index: i,
        name: this.readStringByIndex(nameIndex),
        typeIndex,
        resolvedType: null,
        byteOffset: null,
        token
      };
    }
    return list;
  }

  parseParameters() {
    const { offset, size } = this.header.parameters;
    const stride = this.schema.structSizes.parameterDefinition;
    const count = Math.floor(size / stride);
    const list = new Array(count);

    for (let i = 0; i < count; i++) {
      this.reader.seek(offset + i * stride);
      const nameIndex = this.reader.readInt32();
      const token = this.reader.readUInt32();
      const typeIndex = this.reader.readInt32();

      list[i] = {
        name: this.readStringByIndex(nameIndex) || `param_${i}`,
        typeIndex,
        resolvedType: null,
        token
      };
    }
    return list;
  }

  parseMethods(allParameters) {
    const { offset, size } = this.header.methods;
    const stride = this.schema.structSizes.methodDefinition;
    const count = Math.floor(size / stride);
    const list = new Array(count);

    for (let i = 0; i < count; i++) {
      this.reader.seek(offset + i * stride);
      const nameIndex = this.reader.readInt32();
      const declaringType = this.reader.readInt32();
      const returnTypeIndex = this.reader.readInt32();

      if (this.schema.hasReturnParameterToken) this.reader.readInt32();

      const parameterStart = this.reader.readInt32();
      const genericContainerIndex = this.reader.readInt32();
      const token = this.reader.readUInt32();
      const flags = this.reader.readUInt16();
      const iflags = this.reader.readUInt16();
      const slot = this.reader.readUInt16();
      const parameterCount = this.reader.readUInt16();

      const params = [];
      if (parameterStart >= 0 && parameterCount > 0) {
        for (let p = 0; p < parameterCount; p++) {
          const item = allParameters[parameterStart + p];
          if (item) params.push(item);
        }
      }

      list[i] = {
        index: i,
        name: this.readStringByIndex(nameIndex),
        declaringType,
        returnTypeIndex,
        resolvedReturnType: null,
        genericContainerIndex,
        token,
        flags,
        iflags,
        slot,
        parameters: params,
        va: null,
        rva: null,
        fileOffset: null,
        byteSize: null
      };
    }
    return list;
  }

  parseTypes(allFields, allMethods) {
    const { offset, size } = this.header.typeDefinitions;
    const stride = this.schema.structSizes.typeDefinition;
    const count = Math.floor(size / stride);
    const list = new Array(count);

    for (let i = 0; i < count; i++) {
      this.reader.seek(offset + i * stride);

      const nameIndex = this.reader.readInt32();
      const namespaceIndex = this.reader.readInt32();
      const byvalTypeIndex = this.reader.readInt32();
      if (this.schema.hasByrefTypeIndex) this.reader.readInt32();

      const declaringTypeIndex = this.reader.readInt32();
      const parentIndex = this.reader.readInt32();
      const elementTypeIndex = this.reader.readInt32();
      const genericContainerIndex = this.reader.readInt32();
      const flags = this.reader.readUInt32();

      const fieldStart = this.reader.readInt32();
      const methodStart = this.reader.readInt32();
      this.reader.readInt32();
      this.reader.readInt32();
      this.reader.readInt32();
      this.reader.readInt32();
      this.reader.readInt32();
      this.reader.readInt32();

      const methodCount = this.reader.readUInt16();
      this.reader.readUInt16();
      const fieldCount = this.reader.readUInt16();
      this.reader.readUInt16();
      this.reader.readUInt16();
      this.reader.readUInt16();
      this.reader.readUInt16();
      this.reader.readUInt16();

      const bitfield = this.reader.readUInt32();
      const token = this.reader.readUInt32();

      const fields = [];
      if (fieldStart >= 0 && fieldCount > 0) {
        for (let f = 0; f < fieldCount; f++) {
          const item = allFields[fieldStart + f];
          if (item) fields.push(item);
        }
      }

      const methods = [];
      if (methodStart >= 0 && methodCount > 0) {
        for (let m = 0; m < methodCount; m++) {
          const item = allMethods[methodStart + m];
          if (item) methods.push(item);
        }
      }

      list[i] = {
        index: i,
        name: this.readStringByIndex(nameIndex),
        namespace: this.readStringByIndex(namespaceIndex),
        byvalTypeIndex,
        declaringTypeIndex,
        parentIndex,
        parentTypeDefIndex: -1,
        resolvedParentType: null,
        elementTypeIndex,
        genericContainerIndex,
        flags,
        isValueType: (bitfield & 0x1) !== 0,
        isEnum: (bitfield & 0x2) !== 0,
        token,
        fields,
        methods,
        assemblyName: ''
      };
    }
    return list;
  }

  parseImages(allTypes) {
    const { offset, size } = this.header.images;
    const stride = this.schema.structSizes.imageDefinition;
    const count = Math.floor(size / stride);
    const images = [];

    for (let i = 0; i < count; i++) {
      this.reader.seek(offset + i * stride);
      const nameIndex = this.reader.readInt32();
      const assemblyIndex = this.reader.readInt32();
      const typeStart = this.reader.readInt32();
      const typeCount = this.reader.readUInt32();
      const name = this.readStringByIndex(nameIndex);

      for (let t = 0; t < typeCount; t++) {
        const typeDef = allTypes[typeStart + t];
        if (typeDef) typeDef.assemblyName = name;
      }

      images.push({ index: i, name, assemblyIndex, typeStart, typeCount });
    }
    return images;
  }
}
