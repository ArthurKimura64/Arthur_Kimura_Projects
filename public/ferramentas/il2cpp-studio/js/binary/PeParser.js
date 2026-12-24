import { BinaryReader } from '../core/BinaryReader.js';

/**
 * PeParser
 * Parser completo para Windows PE32 / PE32+ (tanto GameAssembly.dll nativo quanto DLLs .NET / HybridCLR).
 * Extrai seções, tabela .pdata (x64) e Data Directory #14 (CLR / CLI Header).
 */
export class PeParser {
  constructor(arrayBuffer, logFn = () => {}) {
    this.reader = new BinaryReader(arrayBuffer);
    this.log = logFn;
    this.is64Bit = true;
    this.pointerSize = 8;
    this.imageBase = 0n;
    this.architecture = 'Desconhecida';
    this.entryPointRva = 0;
    this.sections = [];
    this.pdataRanges = new Map();
    this.clrHeaderDir = { rva: 0, size: 0 };
  }

  parse() {
    this.reader.seek(0);
    const dosMagic = this.reader.readUInt16();
    if (dosMagic !== 0x5A4D) {
      throw new Error('Arquivo não é um PE Windows válido (assinatura "MZ" ausente).');
    }

    this.reader.seek(0x3C);
    const peOffset = this.reader.readUInt32();
    this.reader.seek(peOffset);

    const peSig = this.reader.readUInt32();
    if (peSig !== 0x00004550) {
      throw new Error('Assinatura "PE\\0\\0" inválida no cabeçalho.');
    }

    const machine = this.reader.readUInt16();
    const numberOfSections = this.reader.readUInt16();
    this.reader.readUInt32();
    this.reader.readUInt32();
    this.reader.readUInt32();
    const sizeOfOptionalHeader = this.reader.readUInt16();
    this.reader.readUInt16();

    const machineMap = {
      0x8664: 'x86-64 (AMD64)',
      0x014C: 'x86 / AnyCPU (.NET)',
      0xAA64: 'ARM64'
    };
    this.architecture = machineMap[machine] || `0x${machine.toString(16)}`;

    const optionalStart = peOffset + 24;
    this.reader.seek(optionalStart);
    const optMagic = this.reader.readUInt16();
    this.is64Bit = optMagic === 0x20B;
    this.pointerSize = this.is64Bit ? 8 : 4;

    this.reader.seek(optionalStart + 16);
    this.entryPointRva = this.reader.readUInt32();

    this.reader.seek(optionalStart + (this.is64Bit ? 24 : 28));
    this.imageBase = this.is64Bit
      ? this.reader.readUInt64()
      : BigInt(this.reader.readUInt32());

    // Data Directories (índice 14 = CLR Runtime Header / COM Descriptor)
    const numRvaOffset = optionalStart + (this.is64Bit ? 108 : 92);
    if (this.reader.canRead(4, numRvaOffset)) {
      const numDirs = this.reader.readUInt32At(numRvaOffset);
      if (numDirs > 14) {
        const clrDirOff = numRvaOffset + 4 + 14 * 8;
        if (this.reader.canRead(8, clrDirOff)) {
          this.clrHeaderDir = {
            rva: this.reader.readUInt32At(clrDirOff),
            size: this.reader.readUInt32At(clrDirOff + 4)
          };
        }
      }
    }

    const sectionTableStart = optionalStart + sizeOfOptionalHeader;
    this.sections = [];

    for (let i = 0; i < numberOfSections; i++) {
      const sOffset = sectionTableStart + i * 40;
      const name = this.reader.readFixedString(sOffset, 8);
      this.reader.seek(sOffset + 8);

      const virtualSize = this.reader.readUInt32();
      const virtualAddress = this.reader.readUInt32();
      const rawSize = this.reader.readUInt32();
      const rawPointer = this.reader.readUInt32();
      this.reader.seek(sOffset + 36);
      const secCharacteristics = this.reader.readUInt32();

      const isExecutable = (secCharacteristics & 0x20000000) !== 0;
      const isReadable = (secCharacteristics & 0x40000000) !== 0;
      const isWritable = (secCharacteristics & 0x80000000) !== 0;

      this.sections.push({
        name,
        virtualAddress,
        virtualSize,
        rawPointer,
        rawSize,
        characteristics: secCharacteristics,
        flags: `${isReadable ? 'R' : '-'}${isWritable ? 'W' : '-'}${isExecutable ? 'X' : '-'}`,
        isExecutable,
        isReadable,
        isWritable
      });
    }

    this.log(
      `[PE] ${this.architecture} | ImageBase: 0x${this.imageBase.toString(16)} | ` +
      `${this.sections.length} seções (${this.sections.map((s) => s.name).join(', ')})` +
      (this.clrHeaderDir.rva ? ` | CLR/.NET detectado (RVA 0x${this.clrHeaderDir.rva.toString(16)})` : '')
    );

    if (this.is64Bit) {
      this.parsePdataSection();
    }

    return this.getSummary();
  }

  get isDotNetAssembly() {
    return this.clrHeaderDir.rva > 0 && this.clrHeaderDir.size > 0;
  }

  parsePdataSection() {
    const pdata = this.sections.find((s) => s.name === '.pdata');
    if (!pdata || pdata.rawSize < 12) return;

    const count = Math.floor(Math.min(pdata.virtualSize || pdata.rawSize, pdata.rawSize) / 12);
    const start = pdata.rawPointer;

    for (let i = 0; i < count; i++) {
      const off = start + i * 12;
      const beginRva = this.reader.readUInt32At(off);
      const endRva = this.reader.readUInt32At(off + 4);
      if (beginRva > 0 && endRva > beginRva) {
        this.pdataRanges.set(beginRva, endRva);
      }
    }

    this.log(`[PE] Tabela .pdata carregada: ${this.pdataRanges.size} limites exatos de funções x64.`);
  }

  getFunctionSizeFromPdata(beginRva) {
    const endRva = this.pdataRanges.get(beginRva);
    if (endRva && endRva > beginRva) {
      return endRva - beginRva;
    }
    return null;
  }

  getSummary() {
    return {
      format: this.isDotNetAssembly
        ? (this.is64Bit ? '.NET Assembly (PE32+)' : '.NET Assembly (PE32 / AnyCPU)')
        : (this.is64Bit ? 'PE32+ (Windows 64-bit)' : 'PE32 (Windows 32-bit)'),
      architecture: this.architecture,
      is64Bit: this.is64Bit,
      isDotNet: this.isDotNetAssembly,
      clrHeaderRva: this.clrHeaderDir.rva ? `0x${this.clrHeaderDir.rva.toString(16)}` : null,
      imageBaseHex: `0x${this.imageBase.toString(16)}`,
      entryPointRvaHex: `0x${this.entryPointRva.toString(16)}`,
      fileSizeBytes: this.reader.length,
      pdataFunctionCount: this.pdataRanges.size,
      sections: this.sections.map((s) => ({
        name: s.name,
        flags: s.flags,
        virtualAddress: `0x${s.virtualAddress.toString(16)}`,
        virtualSize: `0x${s.virtualSize.toString(16)}`,
        rawPointer: `0x${s.rawPointer.toString(16)}`,
        rawSize: `0x${s.rawSize.toString(16)}`
      }))
    };
  }

  rvaToFileOffset(rva) {
    for (const s of this.sections) {
      const span = Math.max(s.virtualSize, s.rawSize);
      if (rva >= s.virtualAddress && rva < s.virtualAddress + span) {
        const delta = rva - s.virtualAddress;
        if (delta < s.rawSize) {
          return s.rawPointer + delta;
        }
        return -1;
      }
    }
    return -1;
  }

  vaToFileOffset(vaBigInt) {
    if (vaBigInt < this.imageBase) return -1;
    const rvaBig = vaBigInt - this.imageBase;
    if (rvaBig > 0xFFFFFFFFn) return -1;
    return this.rvaToFileOffset(Number(rvaBig));
  }

  fileOffsetToVa(fileOffset) {
    for (const s of this.sections) {
      if (fileOffset >= s.rawPointer && fileOffset < s.rawPointer + s.rawSize) {
        const rva = s.virtualAddress + (fileOffset - s.rawPointer);
        return this.imageBase + BigInt(rva);
      }
    }
    return 0n;
  }

  isValidVa(vaBigInt, requireExecutable = false) {
    if (vaBigInt < this.imageBase) return false;
    const rvaBig = vaBigInt - this.imageBase;
    if (rvaBig > 0xFFFFFFFFn) return false;
    const rva = Number(rvaBig);

    for (const s of this.sections) {
      const span = Math.max(s.virtualSize, s.rawSize);
      if (rva >= s.virtualAddress && rva < s.virtualAddress + span) {
        if (requireExecutable && !s.isExecutable) return false;
        return (rva - s.virtualAddress) < s.rawSize;
      }
    }
    return false;
  }

  isReadOnlyDataRva(rva) {
    for (const s of this.sections) {
      if (rva >= s.virtualAddress && rva < s.virtualAddress + s.rawSize) {
        return s.isReadable && !s.isWritable && !s.isExecutable;
      }
    }
    return false;
  }

  readPointerAt(fileOffset) {
    if (this.is64Bit) {
      return this.reader.readUInt64At(fileOffset);
    }
    return BigInt(this.reader.readUInt32At(fileOffset));
  }

  findAsciiStringVa(text) {
    const encoder = new TextEncoder();
    const pattern = encoder.encode(text + '\0');
    const bytes = this.reader.bytes;

    for (const sec of this.sections) {
      if (sec.isExecutable || sec.rawSize < pattern.length) continue;
      const start = sec.rawPointer;
      const end = sec.rawPointer + sec.rawSize - pattern.length;

      for (let pos = start; pos <= end; pos++) {
        if (bytes[pos] !== pattern[0]) continue;
        if (pos > start && bytes[pos - 1] !== 0) continue;

        let match = true;
        for (let k = 1; k < pattern.length; k++) {
          if (bytes[pos + k] !== pattern[k]) {
            match = false;
            break;
          }
        }
        if (match) {
          return this.fileOffsetToVa(pos);
        }
      }
    }
    return 0n;
  }
}
