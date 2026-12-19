(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function createZipPacker() {
    const encoder = new TextEncoder();
    const entries = [];
    const usedNames = new Set();

    function uniqueEntryName(rawName) {
      const clean = String(rawName || 'arquivo').replace(/^\/+/, '').replace(/\\/g, '/');
      if (!usedNames.has(clean)) {
        usedNames.add(clean);
        return clean;
      }
      const dot = clean.lastIndexOf('.');
      const base = dot > 0 ? clean.slice(0, dot) : clean;
      const ext = dot > 0 ? clean.slice(dot) : '';
      let seq = 2;
      let candidate = `${base}_${seq}${ext}`;
      while (usedNames.has(candidate)) {
        seq++;
        candidate = `${base}_${seq}${ext}`;
      }
      usedNames.add(candidate);
      return candidate;
    }

    function addFile(filename, rawData) {
      const bytes = rawData instanceof Uint8Array ? rawData : new Uint8Array(rawData);
      const finalName = uniqueEntryName(filename);
      entries.push({
        nameBytes: encoder.encode(finalName),
        bytes,
        crc: crc32(bytes),
      });
    }

    function buildBlob() {
      let localSize = 0;
      let centralSize = 0;
      for (const e of entries) {
        localSize += 30 + e.nameBytes.length + e.bytes.length;
        centralSize += 46 + e.nameBytes.length;
      }

      const out = new Uint8Array(localSize + centralSize + 22);
      const view = new DataView(out.buffer);
      let offset = 0;
      const localOffsets = [];

      for (const e of entries) {
        localOffsets.push(offset);
        view.setUint32(offset, 0x04034b50, true);
        view.setUint16(offset + 4, 20, true);
        view.setUint16(offset + 6, 0x0800, true);
        view.setUint16(offset + 8, 0, true);
        view.setUint16(offset + 10, 0, true);
        view.setUint16(offset + 12, 0, true);
        view.setUint32(offset + 14, e.crc, true);
        view.setUint32(offset + 18, e.bytes.length, true);
        view.setUint32(offset + 22, e.bytes.length, true);
        view.setUint16(offset + 26, e.nameBytes.length, true);
        view.setUint16(offset + 28, 0, true);
        offset += 30;

        out.set(e.nameBytes, offset);
        offset += e.nameBytes.length;
        out.set(e.bytes, offset);
        offset += e.bytes.length;
      }

      const centralStart = offset;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        view.setUint32(offset, 0x02014b50, true);
        view.setUint16(offset + 4, 20, true);
        view.setUint16(offset + 6, 20, true);
        view.setUint16(offset + 8, 0x0800, true);
        view.setUint16(offset + 10, 0, true);
        view.setUint16(offset + 12, 0, true);
        view.setUint16(offset + 14, 0, true);
        view.setUint32(offset + 16, e.crc, true);
        view.setUint32(offset + 20, e.bytes.length, true);
        view.setUint32(offset + 24, e.bytes.length, true);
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

      view.setUint32(offset, 0x06054b50, true);
      view.setUint16(offset + 4, 0, true);
      view.setUint16(offset + 6, 0, true);
      view.setUint16(offset + 8, entries.length, true);
      view.setUint16(offset + 10, entries.length, true);
      view.setUint32(offset + 12, centralSize, true);
      view.setUint32(offset + 16, centralStart, true);
      view.setUint16(offset + 20, 0, true);

      return new Blob([out], { type: 'application/zip' });
    }

    return { addFile, buildBlob };
  }

  App.zipPack = { createZipPacker };
})();
