/**
 * ZipWriter.js (Etapa 7)
 * Empacotador ZIP em JavaScript puro com compressão nativa DEFLATE (CompressionStream 'deflate-raw')
 * reduzindo o tamanho dos arquivos .zip em ~75-85%, com fallback automático para STORE.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

const SUPPORTS_DEFLATE_RAW = (() => {
  try {
    if (typeof CompressionStream === 'undefined') return false;
    new CompressionStream('deflate-raw');
    return true;
  } catch {
    return false;
  }
})();

async function deflateRawBytes(inputBytes) {
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  writer.write(inputBytes);
  writer.close();

  const reader = cs.readable.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }

  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

export class ZipWriter {
  constructor() {
    this.encoder = new TextEncoder();
    this.entries = [];
  }

  addTextFile(path, textContent) {
    const cleanPath = path.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBytes = this.encoder.encode(cleanPath);
    const rawBytes = this.encoder.encode(textContent);
    this.entries.push({
      nameBytes,
      rawBytes,
      storedBytes: rawBytes,
      method: 0, // 0 = STORE, 8 = DEFLATE
      crc: crc32(rawBytes)
    });
  }

  async buildCompressedUint8Array(onProgress = null) {
    if (SUPPORTS_DEFLATE_RAW) {
      // Comprime em lotes pequenos para manter alta velocidade sem pico de memória
      const batchSize = 32;
      for (let i = 0; i < this.entries.length; i += batchSize) {
        const batch = this.entries.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (e) => {
            if (e.rawBytes.byteLength < 128) return;
            try {
              const comp = await deflateRawBytes(e.rawBytes);
              if (comp.byteLength < e.rawBytes.byteLength) {
                e.storedBytes = comp;
                e.method = 8; // DEFLATE
              }
            } catch {
              e.storedBytes = e.rawBytes;
              e.method = 0;
            }
          })
        );
        if (onProgress && i > 0 && i % 256 === 0) {
          onProgress(i, this.entries.length);
        }
      }
    }
    return this.buildUint8Array();
  }

  buildUint8Array() {
    if (this.entries.length > 0xFFFF) {
      throw new Error(
        `O formato ZIP padrão suporta até 65.535 arquivos (selecionados: ${this.entries.length}). Filtre por um Assembly específico antes de exportar.`
      );
    }

    let localTotalSize = 0;
    let centralTotalSize = 0;

    for (const e of this.entries) {
      localTotalSize += 30 + e.nameBytes.length + e.storedBytes.length;
      centralTotalSize += 46 + e.nameBytes.length;
    }

    const totalSize = localTotalSize + centralTotalSize + 22;
    const out = new Uint8Array(totalSize);
    const view = new DataView(out.buffer);
    let offset = 0;
    const localOffsets = [];

    for (const e of this.entries) {
      localOffsets.push(offset);
      view.setUint32(offset, 0x04034B50, true);
      view.setUint16(offset + 4, 20, true);
      view.setUint16(offset + 6, 0x0800, true);
      view.setUint16(offset + 8, e.method, true);
      view.setUint16(offset + 10, 0, true);
      view.setUint16(offset + 12, 0, true);
      view.setUint32(offset + 14, e.crc, true);
      view.setUint32(offset + 18, e.storedBytes.length, true);
      view.setUint32(offset + 22, e.rawBytes.length, true);
      view.setUint16(offset + 26, e.nameBytes.length, true);
      view.setUint16(offset + 28, 0, true);
      offset += 30;

      out.set(e.nameBytes, offset);
      offset += e.nameBytes.length;
      out.set(e.storedBytes, offset);
      offset += e.storedBytes.length;
    }

    const centralStart = offset;

    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      view.setUint32(offset, 0x02014B50, true);
      view.setUint16(offset + 4, 20, true);
      view.setUint16(offset + 6, 20, true);
      view.setUint16(offset + 8, 0x0800, true);
      view.setUint16(offset + 10, e.method, true);
      view.setUint16(offset + 12, 0, true);
      view.setUint16(offset + 14, 0, true);
      view.setUint32(offset + 16, e.crc, true);
      view.setUint32(offset + 20, e.storedBytes.length, true);
      view.setUint32(offset + 24, e.rawBytes.length, true);
      view.setUint16(offset + 28, e.nameBytes.length, true);
      view.setUint16(offset + 30, 0, true);
      view.setUint16(offset + 32, 0, true);
      view.setUint16(offset + 34, 0, true);
      view.setUint16(offset + 36, 0, true);
      view.setUint32(offset + 38, 0, true);
      view.setUint32(offset + 42, localOffsets[i], true);
      offset += 46;

      out.set(e.nameBytes, offset);
      offset += e.nameBytes.length;
    }

    view.setUint32(offset, 0x06054B50, true);
    view.setUint16(offset + 4, 0, true);
    view.setUint16(offset + 6, 0, true);
    view.setUint16(offset + 8, this.entries.length, true);
    view.setUint16(offset + 10, this.entries.length, true);
    view.setUint32(offset + 12, centralTotalSize, true);
    view.setUint32(offset + 16, centralStart, true);
    view.setUint16(offset + 20, 0, true);

    return out;
  }
}
