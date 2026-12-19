(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { storage } = App;

  // Tenta carregar do seu próprio site primeiro; se não existir lá, busca do CDN e guarda no IndexedDB
  const LOCAL_DONOR_URL = '/app/ferramentas/editor-de-pdf/fonts/DejaVuSans.ttf';
  const CDN_DONOR_URL = 'https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans.ttf';
  const IDB_DONOR_KEY = '__slidepdf_donor_symbols_v1__';

  // Blocos Unicode (BMP) injetados em qualquer fonte quando ela não possuir o símbolo
  const SYMBOL_RANGES = [
    [0x0391, 0x03c9], // Letras gregas (α β γ Δ Ω π μ Σ)
    [0x2010, 0x203b], // Travessões, bullets (• ‣ ‰ † ‡)
    [0x2070, 0x209f], // Sobrescritos e subscritos (⁰ ¹ ² ³ ⁺ ⁻ ₀ ₁)
    [0x20a0, 0x20cf], // Moedas (€ £ ¥ ₹)
    [0x2100, 0x214f], // Símbolos tipo letra (™ ℃ №)
    [0x2150, 0x218f], // Frações e algarismos romanos (⅓ ⅔ ⅛)
    [0x2190, 0x21ff], // Setas (← ↑ → ↓ ↔ ↕ ↖ ↗ ↘ ↙ ⇐ ⇒ ↺ ↻ ⇄)
    [0x2200, 0x22ff], // Matemática (± × ÷ ∞ ≠ ≤ ≥ ≈ √ ∑ ∆ ∅)
    [0x2500, 0x259f], // Linhas e blocos (─ │ ┌ ┐ └ ┘ █)
    [0x25a0, 0x25ff], // Formas geométricas (■ □ ▲ △ ▶ ▼ ◀ ◆ ◇ ○ ●)
    [0x2600, 0x26ff], // Símbolos diversos (★ ☆ ☑ ☐ ☒ ☠ ☢ ♠ ♥ ♦ ♣ ⚔ ⚡ ⚠ ⚀-⚅)
    [0x2700, 0x27bf], // Dingbats (✓ ✔ ✕ ✖ ✦ ✧ ✩ ❖ ➔ ➜ ➤)
  ];

  // Tabelas opcionais de cache/assinatura que devem ser removidas ao alterar a contagem de glifos
  const DROP_TABLES = new Set(['DSIG', 'LTSH', 'hdmx', 'VDMX']);

  const MAX_PATCHED_FONT_CACHE = 16;
  let donorParsedPromise = null;
  const patchedFontCache = new Map();
  let warnedDonorUnavailable = false;

  function cachePatchedFont(key, baseBytes, patchedBytes) {
    if (!key) return;
    if (patchedFontCache.has(key)) patchedFontCache.delete(key);
    else if (patchedFontCache.size >= MAX_PATCHED_FONT_CACHE) {
      const oldest = patchedFontCache.keys().next().value;
      if (oldest !== undefined) patchedFontCache.delete(oldest);
    }
    patchedFontCache.set(key, { baseBytes, patchedBytes });
  }

  // =========================================================================
  // 1. LEITOR E MONTADOR DE TABELAS SFNT (TRUETYPE BIG-ENDIAN)
  // =========================================================================
  function calcChecksum(bytes) {
    let sum = 0;
    const len = bytes.byteLength;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, len);
    const full = len & ~3;
    for (let i = 0; i < full; i += 4) {
      sum = (sum + dv.getUint32(i, false)) >>> 0;
    }
    if (full < len) {
      let tail = 0;
      for (let i = full; i < len; i++) {
        tail |= bytes[i] << (24 - (i - full) * 8);
      }
      sum = (sum + tail) >>> 0;
    }
    return sum >>> 0;
  }

  function parseSfntTables(bytes) {
    if (!bytes || bytes.byteLength < 12) return null;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const sfntVersion = dv.getUint32(0, false);
    // Só aplica patch em fontes TrueType (glyf). Fontes OTF/CFF ('OTTO') passam direto sem erro.
    if (sfntVersion !== 0x00010000 && sfntVersion !== 0x74727565) return null;

    const numTables = dv.getUint16(4, false);
    if (12 + numTables * 16 > bytes.byteLength) return null;

    const tables = new Map();
    for (let i = 0; i < numTables; i++) {
      const p = 12 + i * 16;
      const tag = String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]);
      const offset = dv.getUint32(p + 8, false);
      const length = dv.getUint32(p + 12, false);
      if (offset + length <= bytes.byteLength) {
        tables.set(tag, bytes.subarray(offset, offset + length));
      }
    }

    if (!tables.has('head') || !tables.has('maxp') || !tables.has('hhea') || !tables.has('hmtx') || !tables.has('loca') || !tables.has('glyf') || !tables.has('cmap')) {
      return null;
    }

    return { sfntVersion, tables };
  }

  function buildSfntBinary(sfntVersion, tablesMap) {
    const entries = Array.from(tablesMap.entries())
      .filter(([tag, data]) => data && !DROP_TABLES.has(tag))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

    const numTables = entries.length;
    let maxPow = 1;
    let entrySelector = 0;
    while (maxPow * 2 <= numTables) {
      maxPow *= 2;
      entrySelector++;
    }
    const searchRange = maxPow * 16;
    const rangeShift = numTables * 16 - searchRange;

    let totalLen = 12 + numTables * 16;
    for (const [, data] of entries) {
      totalLen += (data.byteLength + 3) & ~3;
    }

    const out = new Uint8Array(totalLen);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, sfntVersion, false);
    dv.setUint16(4, numTables, false);
    dv.setUint16(6, searchRange, false);
    dv.setUint16(8, entrySelector, false);
    dv.setUint16(10, rangeShift, false);

    let dataOffset = 12 + numTables * 16;
    let headOffset = -1;

    entries.forEach(([tag, rawData], idx) => {
      const data = tag === 'head' ? new Uint8Array(rawData) : rawData;
      if (tag === 'head') {
        headOffset = dataOffset;
        new DataView(data.buffer, data.byteOffset, data.byteLength).setUint32(8, 0, false);
      }

      const rec = 12 + idx * 16;
      for (let c = 0; c < 4; c++) out[rec + c] = tag.charCodeAt(c);
      dv.setUint32(rec + 4, calcChecksum(data), false);
      dv.setUint32(rec + 8, dataOffset, false);
      dv.setUint32(rec + 12, data.byteLength, false);

      out.set(data, dataOffset);
      dataOffset += (data.byteLength + 3) & ~3;
    });

    if (headOffset >= 0) {
      const wholeChecksum = calcChecksum(out);
      dv.setUint32(headOffset + 8, (0xb1b0afba - wholeChecksum) >>> 0, false);
    }

    return out;
  }

  // =========================================================================
  // 2. LEITURA DE CMAP, LOCA, HMTX E GLIFOS (SIMPLES + COMPOSTOS)
  // =========================================================================
  function parseCmapTable(cmapBytes, numGlyphs) {
    const map = new Map();
    const dv = new DataView(cmapBytes.buffer, cmapBytes.byteOffset, cmapBytes.byteLength);
    if (cmapBytes.byteLength < 4) return map;

    const numSub = dv.getUint16(2, false);
    const fmt4Offsets = [];
    const fmt12Offsets = [];

    for (let i = 0; i < numSub; i++) {
      const p = 4 + i * 8;
      if (p + 8 > cmapBytes.byteLength) break;
      const platformId = dv.getUint16(p, false);
      const encodingId = dv.getUint16(p + 2, false);
      const subOff = dv.getUint32(p + 4, false);
      if (subOff + 4 > cmapBytes.byteLength) continue;

      const isUnicode = platformId === 0 || (platformId === 3 && (encodingId === 1 || encodingId === 10));
      if (!isUnicode) continue;

      const format = dv.getUint16(subOff, false);
      if (format === 4) fmt4Offsets.push(subOff);
      else if (format === 12) fmt12Offsets.push(subOff);
    }

    for (const subStart of fmt4Offsets) {
      if (subStart + 16 > cmapBytes.byteLength) continue;
      const segCount = dv.getUint16(subStart + 6, false) >>> 1;
      const endCountOff = subStart + 14;
      const startCountOff = endCountOff + segCount * 2 + 2;
      const idDeltaOff = startCountOff + segCount * 2;
      const idRangeOff = idDeltaOff + segCount * 2;
      if (idRangeOff + segCount * 2 > cmapBytes.byteLength) continue;

      for (let i = 0; i < segCount; i++) {
        const end = dv.getUint16(endCountOff + i * 2, false);
        const start = dv.getUint16(startCountOff + i * 2, false);
        const delta = dv.getInt16(idDeltaOff + i * 2, false);
        const roAddr = idRangeOff + i * 2;
        const ro = dv.getUint16(roAddr, false);
        if (start === 0xffff && end === 0xffff) continue;

        for (let cp = start; cp <= end; cp++) {
          let gid = 0;
          if (ro === 0) {
            gid = (cp + delta) & 0xffff;
          } else {
            const addr = roAddr + ro + (cp - start) * 2;
            if (addr + 2 <= cmapBytes.byteLength) {
              const rawGid = dv.getUint16(addr, false);
              if (rawGid !== 0) gid = (rawGid + delta) & 0xffff;
            }
          }
          if (gid > 0 && gid < numGlyphs) map.set(cp, gid);
        }
      }
    }

    for (const subStart of fmt12Offsets) {
      if (subStart + 16 > cmapBytes.byteLength) continue;
      const numGroups = dv.getUint32(subStart + 12, false);
      for (let i = 0; i < numGroups; i++) {
        const gp = subStart + 16 + i * 12;
        if (gp + 12 > cmapBytes.byteLength) break;
        const startChar = dv.getUint32(gp, false);
        const endChar = dv.getUint32(gp + 4, false);
        const startGid = dv.getUint32(gp + 8, false);
        const span = Math.min(endChar - startChar, 65536);
        for (let k = 0; k <= span; k++) {
          const gid = startGid + k;
          if (gid > 0 && gid < numGlyphs) map.set(startChar + k, gid);
        }
      }
    }

    return map;
  }

  function buildCmapTable(codepointMap) {
    const bmpEntries = [];
    const allEntries = [];
    let hasNonBmp = false;

    for (const [cp, gid] of codepointMap.entries()) {
      if (!gid || cp < 0) continue;
      allEntries.push([cp, gid]);
      if (cp < 0xffff) bmpEntries.push([cp, gid]);
      else if (cp > 0xffff) hasNonBmp = true;
    }

    bmpEntries.sort((a, b) => a[0] - b[0]);

    // Agrupa sequências contíguas onde cp e gid sobem de 1 em 1 (idRangeOffset = 0)
    const segs = [];
    for (const [cp, gid] of bmpEntries) {
      const last = segs[segs.length - 1];
      if (last && cp === last.end + 1 && gid === last.lastGid + 1) {
        last.end = cp;
        last.lastGid = gid;
      } else {
        segs.push({ start: cp, end: cp, firstGid: gid, lastGid: gid });
      }
    }
    // Segmento sentinela obrigatório da especificação Format 4
    segs.push({ start: 0xffff, end: 0xffff, firstGid: 0, lastGid: 0, sentinel: true });

    const segCount = segs.length;
    const segCountX2 = segCount * 2;
    let maxPow = 1;
    let entrySelector = 0;
    while (maxPow * 2 <= segCount) {
      maxPow *= 2;
      entrySelector++;
    }
    const searchRange = maxPow * 2;
    const rangeShift = segCountX2 - searchRange;

    const fmt4Len = 16 + segCount * 8;
    const fmt4 = new Uint8Array(fmt4Len);
    const f4v = new DataView(fmt4.buffer);
    f4v.setUint16(0, 4, false);
    f4v.setUint16(2, fmt4Len, false);
    f4v.setUint16(4, 0, false);
    f4v.setUint16(6, segCountX2, false);
    f4v.setUint16(8, searchRange, false);
    f4v.setUint16(10, entrySelector, false);
    f4v.setUint16(12, rangeShift, false);

    const endOff = 14;
    const startOff = endOff + segCountX2 + 2;
    const deltaOff = startOff + segCountX2;
    const roOff = deltaOff + segCountX2;

    for (let i = 0; i < segCount; i++) {
      const s = segs[i];
      const delta = s.sentinel ? 1 : (s.firstGid - s.start) & 0xffff;
      f4v.setUint16(endOff + i * 2, s.end, false);
      f4v.setUint16(startOff + i * 2, s.start, false);
      f4v.setUint16(deltaOff + i * 2, delta, false);
      f4v.setUint16(roOff + i * 2, 0, false);
    }

    let fmt12 = null;
    if (hasNonBmp) {
      allEntries.sort((a, b) => a[0] - b[0]);
      const groups = [];
      for (const [cp, gid] of allEntries) {
        const last = groups[groups.length - 1];
        if (last && cp === last.end + 1 && gid === last.lastGid + 1) {
          last.end = cp;
          last.lastGid = gid;
        } else {
          groups.push({ start: cp, end: cp, startGid: gid, lastGid: gid });
        }
      }
      const f12Len = 16 + groups.length * 12;
      fmt12 = new Uint8Array(f12Len);
      const f12v = new DataView(fmt12.buffer);
      f12v.setUint16(0, 12, false);
      f12v.setUint16(2, 0, false);
      f12v.setUint32(4, f12Len, false);
      f12v.setUint32(8, 0, false);
      f12v.setUint32(12, groups.length, false);
      for (let i = 0; i < groups.length; i++) {
        const p = 16 + i * 12;
        f12v.setUint32(p, groups[i].start, false);
        f12v.setUint32(p + 4, groups[i].end, false);
        f12v.setUint32(p + 8, groups[i].startGid, false);
      }
    }

    const records = [
      { pid: 0, eid: 3, kind: 4 },
      ...(fmt12 ? [{ pid: 0, eid: 4, kind: 12 }] : []),
      { pid: 3, eid: 1, kind: 4 },
      ...(fmt12 ? [{ pid: 3, eid: 10, kind: 12 }] : []),
    ];

    const headerLen = 4 + records.length * 8;
    const fmt4Offset = headerLen;
    const fmt12Offset = headerLen + fmt4.byteLength;
    const out = new Uint8Array(headerLen + fmt4.byteLength + (fmt12 ? fmt12.byteLength : 0));
    const dv = new DataView(out.buffer);
    dv.setUint16(0, 0, false);
    dv.setUint16(2, records.length, false);

    records.forEach((rec, i) => {
      const p = 4 + i * 8;
      dv.setUint16(p, rec.pid, false);
      dv.setUint16(p + 2, rec.eid, false);
      dv.setUint32(p + 4, rec.kind === 4 ? fmt4Offset : fmt12Offset, false);
    });

    out.set(fmt4, fmt4Offset);
    if (fmt12) out.set(fmt12, fmt12Offset);
    return out;
  }

  function parseLoca(locaBytes, numGlyphs, indexToLocFormat) {
    const dv = new DataView(locaBytes.buffer, locaBytes.byteOffset, locaBytes.byteLength);
    const offsets = new Uint32Array(numGlyphs + 1);
    if (indexToLocFormat === 0) {
      for (let i = 0; i <= numGlyphs; i++) offsets[i] = dv.getUint16(i * 2, false) * 2;
    } else {
      for (let i = 0; i <= numGlyphs; i++) offsets[i] = dv.getUint32(i * 4, false);
    }
    return offsets;
  }

  function parseHmtx(hmtxBytes, numGlyphs, numHMetrics) {
    const dv = new DataView(hmtxBytes.buffer, hmtxBytes.byteOffset, hmtxBytes.byteLength);
    const metrics = new Array(numGlyphs);
    let lastAw = 0;
    for (let i = 0; i < numGlyphs; i++) {
      if (i < numHMetrics) {
        const aw = dv.getUint16(i * 4, false);
        const lsb = dv.getInt16(i * 4 + 2, false);
        lastAw = aw;
        metrics[i] = { aw, lsb };
      } else {
        const off = numHMetrics * 4 + (i - numHMetrics) * 2;
        const lsb = off + 2 <= hmtxBytes.byteLength ? dv.getInt16(off, false) : 0;
        metrics[i] = { aw: lastAw, lsb };
      }
    }
    return metrics;
  }

  function decodeDonorGlyphContours(donor, gid, depth = 0) {
    if (depth > 4 || gid <= 0 || gid >= donor.numGlyphs) return null;
    const start = donor.loca[gid];
    const end = donor.loca[gid + 1];
    if (end <= start) return []; // glifo vazio (ex.: espaço)
    if (end - start < 10 || end > donor.glyf.byteLength) return null;

    const bytes = donor.glyf;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const numContours = dv.getInt16(start, false);

    // Glifo simples
    if (numContours > 0) {
      let pos = start + 10;
      const endPts = new Uint16Array(numContours);
      for (let i = 0; i < numContours; i++) {
        endPts[i] = dv.getUint16(pos, false);
        pos += 2;
      }
      const numPoints = endPts[numContours - 1] + 1;
      const instrLen = dv.getUint16(pos, false);
      pos += 2 + instrLen;

      const flags = [];
      while (flags.length < numPoints && pos < end) {
        const f = bytes[pos++];
        flags.push(f);
        if (f & 0x08) {
          const rep = bytes[pos++];
          for (let r = 0; r < rep && flags.length < numPoints; r++) flags.push(f);
        }
      }
      if (flags.length < numPoints) return null;

      const xs = new Int32Array(numPoints);
      let x = 0;
      for (let i = 0; i < numPoints; i++) {
        const f = flags[i];
        if (f & 0x02) {
          const d = bytes[pos++];
          x += (f & 0x10) ? d : -d;
        } else if (!(f & 0x10)) {
          x += dv.getInt16(pos, false);
          pos += 2;
        }
        xs[i] = x;
      }

      const ys = new Int32Array(numPoints);
      let y = 0;
      for (let i = 0; i < numPoints; i++) {
        const f = flags[i];
        if (f & 0x04) {
          const d = bytes[pos++];
          y += (f & 0x20) ? d : -d;
        } else if (!(f & 0x20)) {
          y += dv.getInt16(pos, false);
          pos += 2;
        }
        ys[i] = y;
      }

      const contours = [];
      let ptIdx = 0;
      for (let c = 0; c < numContours; c++) {
        const contour = [];
        while (ptIdx <= endPts[c]) {
          contour.push({ x: xs[ptIdx], y: ys[ptIdx], onCurve: Boolean(flags[ptIdx] & 0x01) });
          ptIdx++;
        }
        if (contour.length) contours.push(contour);
      }
      return contours;
    }

    // Glifo composto (ex.: ≠, ≤, ≥, ±) -> decompõe em contornos simples
    if (numContours < 0) {
      let pos = start + 10;
      const merged = [];
      let guard = 0;
      while (pos + 4 <= end && guard++ < 16) {
        const flags = dv.getUint16(pos, false);
        const compGid = dv.getUint16(pos + 2, false);
        pos += 4;

        let arg1 = 0;
        let arg2 = 0;
        const isWords = Boolean(flags & 0x0001);
        const isXY = Boolean(flags & 0x0002);
        if (isWords) {
          arg1 = isXY ? dv.getInt16(pos, false) : dv.getUint16(pos, false);
          arg2 = isXY ? dv.getInt16(pos + 2, false) : dv.getUint16(pos + 2, false);
          pos += 4;
        } else {
          arg1 = isXY ? dv.getInt8(pos) : bytes[pos];
          arg2 = isXY ? dv.getInt8(pos + 1) : bytes[pos + 1];
          pos += 2;
        }

        let a = 1, b = 0, c = 0, d = 1;
        if (flags & 0x0008) {
          a = d = dv.getInt16(pos, false) / 16384;
          pos += 2;
        } else if (flags & 0x0040) {
          a = dv.getInt16(pos, false) / 16384;
          d = dv.getInt16(pos + 2, false) / 16384;
          pos += 4;
        } else if (flags & 0x0080) {
          a = dv.getInt16(pos, false) / 16384;
          b = dv.getInt16(pos + 2, false) / 16384;
          c = dv.getInt16(pos + 4, false) / 16384;
          d = dv.getInt16(pos + 6, false) / 16384;
          pos += 8;
        }

        if (!isXY) return null; // ignora compostos baseados em ancoragem por ponto
        const sub = decodeDonorGlyphContours(donor, compGid, depth + 1);
        if (!sub) return null;

        for (const contour of sub) {
          merged.push(
            contour.map((pt) => ({
              x: a * pt.x + c * pt.y + arg1,
              y: b * pt.x + d * pt.y + arg2,
              onCurve: pt.onCurve,
            }))
          );
        }

        if (!(flags & 0x0020)) break; // MORE_COMPONENTS
      }
      return merged;
    }

    return null;
  }

  function encodeScaledSimpleGlyph(contours, scale) {
    const valid = contours.filter((c) => c.length > 0);
    if (!valid.length) {
      return { bytes: new Uint8Array(0), xMin: 0, yMin: 0, xMax: 0, yMax: 0, numPoints: 0, numContours: 0 };
    }

    const endPts = [];
    const pts = [];
    let xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity;

    for (const c of valid) {
      for (const p of c) {
        const sx = Math.round(p.x * scale);
        const sy = Math.round(p.y * scale);
        if (sx < xMin) xMin = sx;
        if (sx > xMax) xMax = sx;
        if (sy < yMin) yMin = sy;
        if (sy > yMax) yMax = sy;
        pts.push({ x: sx, y: sy, onCurve: p.onCurve });
      }
      endPts.push(pts.length - 1);
    }

    const flagBytes = [];
    const xBytes = [];
    const yBytes = [];
    let prevX = 0;
    let prevY = 0;

    for (const p of pts) {
      let f = p.onCurve ? 0x01 : 0;
      const dx = p.x - prevX;
      const dy = p.y - prevY;
      prevX = p.x;
      prevY = p.y;

      if (dx === 0) {
        f |= 0x10;
      } else if (dx > 0 && dx <= 255) {
        f |= 0x02 | 0x10;
        xBytes.push(dx);
      } else if (dx < 0 && dx >= -255) {
        f |= 0x02;
        xBytes.push(-dx);
      } else {
        xBytes.push((dx >> 8) & 0xff, dx & 0xff);
      }

      if (dy === 0) {
        f |= 0x20;
      } else if (dy > 0 && dy <= 255) {
        f |= 0x04 | 0x20;
        yBytes.push(dy);
      } else if (dy < 0 && dy >= -255) {
        f |= 0x04;
        yBytes.push(-dy);
      } else {
        yBytes.push((dy >> 8) & 0xff, dy & 0xff);
      }

      flagBytes.push(f);
    }

    const rawLen = 10 + endPts.length * 2 + 2 + flagBytes.length + xBytes.length + yBytes.length;
    const paddedLen = (rawLen + 3) & ~3;
    const out = new Uint8Array(paddedLen);
    const dv = new DataView(out.buffer);

    dv.setInt16(0, endPts.length, false);
    dv.setInt16(2, xMin, false);
    dv.setInt16(4, yMin, false);
    dv.setInt16(6, xMax, false);
    dv.setInt16(8, yMax, false);

    let pos = 10;
    for (const ep of endPts) {
      dv.setUint16(pos, ep, false);
      pos += 2;
    }
    dv.setUint16(pos, 0, false); // instructionLength = 0
    pos += 2;

    out.set(flagBytes, pos);
    pos += flagBytes.length;
    out.set(xBytes, pos);
    pos += xBytes.length;
    out.set(yBytes, pos);

    return { bytes: out, xMin, yMin, xMax, yMax, numPoints: pts.length, numContours: endPts.length };
  }

  // =========================================================================
  // 3. CARREGAMENTO EM CACHE DA FONTE DOADORA DE SÍMBOLOS (DEJAVU SANS)
  // =========================================================================
  async function loadDonorFontBytes() {
    const cached = await storage?.idbOp?.('meta', 'readonly', (st) => st.get(IDB_DONOR_KEY));
    if (cached?.bytes?.byteLength > 10000) {
      return cached.bytes instanceof Uint8Array ? cached.bytes : new Uint8Array(cached.bytes);
    }

    let lastFetchError = null;
    for (const url of [LOCAL_DONOR_URL, CDN_DONOR_URL]) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.byteLength < 10000) continue;
        await storage?.idbOp?.('meta', 'readwrite', (st) => st.put({ key: IDB_DONOR_KEY, bytes }));
        return bytes;
      } catch (err) {
        lastFetchError = err;
      }
    }
    if (lastFetchError) {
      console.warn('[SlidePDF] Não foi possível carregar a fonte doadora de símbolos:', lastFetchError);
    }
    return null;
  }

  async function getParsedDonor() {
    if (donorParsedPromise) return donorParsedPromise;
    donorParsedPromise = (async () => {
      const bytes = await loadDonorFontBytes();
      if (!bytes) return null;

      const parsed = parseSfntTables(bytes);
      if (!parsed) return null;

      const { tables } = parsed;
      const headDv = new DataView(tables.get('head').buffer, tables.get('head').byteOffset, tables.get('head').byteLength);
      const maxpDv = new DataView(tables.get('maxp').buffer, tables.get('maxp').byteOffset, tables.get('maxp').byteLength);
      const hheaDv = new DataView(tables.get('hhea').buffer, tables.get('hhea').byteOffset, tables.get('hhea').byteLength);

      const upm = headDv.getUint16(18, false) || 2048;
      const indexToLocFormat = headDv.getInt16(50, false);
      const numGlyphs = maxpDv.getUint16(4, false);
      const numHMetrics = hheaDv.getUint16(34, false);

      return {
        upm,
        numGlyphs,
        cmap: parseCmapTable(tables.get('cmap'), numGlyphs),
        loca: parseLoca(tables.get('loca'), numGlyphs, indexToLocFormat),
        hmtx: parseHmtx(tables.get('hmtx'), numGlyphs, numHMetrics),
        glyf: tables.get('glyf'),
      };
    })();

    const result = await donorParsedPromise;
    if (!result) donorParsedPromise = null;
    return result;
  }

  // =========================================================================
  // 4. API PÚBLICA: INJETA SÍMBOLOS UNICODE EM QUALQUER FONTE TRUETYPE
  // =========================================================================
  async function patchFontWithSymbols(baseBytes, cacheKey = '') {
    if (!baseBytes || baseBytes.byteLength < 64) return baseBytes;
    const cached = cacheKey ? patchedFontCache.get(cacheKey) : null;
    if (cached?.baseBytes === baseBytes) {
      return cached.patchedBytes;
    }

    try {
      const parsedBase = parseSfntTables(baseBytes);
      if (!parsedBase) return baseBytes; // OTF/CFF: devolve original sem quebrar

      const donor = await getParsedDonor();
      if (!donor) {
        if (!warnedDonorUnavailable) {
          console.warn('[SlidePDF] Fonte doadora indisponível; os símbolos ausentes não serão adicionados.');
          warnedDonorUnavailable = true;
        }
        return baseBytes;
      }

      const { sfntVersion, tables } = parsedBase;
      const head = new Uint8Array(tables.get('head'));
      const headDv = new DataView(head.buffer);
      const maxp = new Uint8Array(tables.get('maxp'));
      const maxpDv = new DataView(maxp.buffer);
      const hhea = new Uint8Array(tables.get('hhea'));
      const hheaDv = new DataView(hhea.buffer);

      const baseUpm = headDv.getUint16(18, false) || 1000;
      const oldLocFmt = headDv.getInt16(50, false);
      const oldNumGlyphs = maxpDv.getUint16(4, false);
      const oldNumHMetrics = hheaDv.getUint16(34, false);

      const baseCmap = parseCmapTable(tables.get('cmap'), oldNumGlyphs);
      const baseLoca = parseLoca(tables.get('loca'), oldNumGlyphs, oldLocFmt);
      const baseHmtx = parseHmtx(tables.get('hmtx'), oldNumGlyphs, oldNumHMetrics);
      const baseGlyf = tables.get('glyf');

      const scale = baseUpm / donor.upm;
      const appendedGlyphs = [];
      const donorGidToNewGid = new Map();
      let maxPts = maxp.byteLength >= 10 ? maxpDv.getUint16(6, false) : 0;
      let maxCont = maxp.byteLength >= 10 ? maxpDv.getUint16(8, false) : 0;
      let maxAw = hheaDv.getUint16(10, false);
      let bXMin = headDv.getInt16(36, false);
      let bYMin = headDv.getInt16(38, false);
      let bXMax = headDv.getInt16(40, false);
      let bYMax = headDv.getInt16(42, false);
      let maxNewCp = 0;

      for (const [rStart, rEnd] of SYMBOL_RANGES) {
        for (let cp = rStart; cp <= rEnd; cp++) {
          if (baseCmap.has(cp)) continue; // Nunca sobrescreve nada que a fonte já tenha!
          const dGid = donor.cmap.get(cp);
          if (!dGid) continue;

          if (donorGidToNewGid.has(dGid)) {
            baseCmap.set(cp, donorGidToNewGid.get(dGid));
            if (cp > maxNewCp) maxNewCp = cp;
            continue;
          }

          const contours = decodeDonorGlyphContours(donor, dGid);
          if (!contours) continue;

          const encoded = encodeScaledSimpleGlyph(contours, scale);
          const dm = donor.hmtx[dGid] || { aw: donor.upm * 0.6, lsb: 0 };
          const aw = Math.max(0, Math.min(65535, Math.round(dm.aw * scale)));
          const lsb = encoded.numContours > 0 ? encoded.xMin : Math.round(dm.lsb * scale);

          const newGid = oldNumGlyphs + appendedGlyphs.length;
          if (newGid >= 65535) break;

          appendedGlyphs.push({ bytes: encoded.bytes, aw, lsb });
          donorGidToNewGid.set(dGid, newGid);
          baseCmap.set(cp, newGid);

          if (cp > maxNewCp) maxNewCp = cp;
          if (encoded.numPoints > maxPts) maxPts = encoded.numPoints;
          if (encoded.numContours > maxCont) maxCont = encoded.numContours;
          if (aw > maxAw) maxAw = aw;
          if (encoded.numContours > 0) {
            if (encoded.xMin < bXMin) bXMin = encoded.xMin;
            if (encoded.yMin < bYMin) bYMin = encoded.yMin;
            if (encoded.xMax > bXMax) bXMax = encoded.xMax;
            if (encoded.yMax > bYMax) bYMax = encoded.yMax;
          }
        }
      }

      if (!appendedGlyphs.length) {
        cachePatchedFont(cacheKey, baseBytes, baseBytes);
        return baseBytes;
      }

      const newNumGlyphs = oldNumGlyphs + appendedGlyphs.length;

      // 1. Reconstrói glyf e loca (sempre em formato 32-bit para não estourar limite)
      let totalGlyfLen = 0;
      const oldSlices = new Array(oldNumGlyphs);
      for (let i = 0; i < oldNumGlyphs; i++) {
        const s = baseLoca[i];
        const e = baseLoca[i + 1];
        const slice = e > s && e <= baseGlyf.byteLength ? baseGlyf.subarray(s, e) : new Uint8Array(0);
        oldSlices[i] = slice;
        totalGlyfLen += (slice.byteLength + 3) & ~3;
      }
      for (const g of appendedGlyphs) {
        totalGlyfLen += (g.bytes.byteLength + 3) & ~3;
      }

      const newGlyf = new Uint8Array(totalGlyfLen);
      const newLoca = new Uint8Array((newNumGlyphs + 1) * 4);
      const newLocaDv = new DataView(newLoca.buffer);
      let gPos = 0;

      for (let i = 0; i < oldNumGlyphs; i++) {
        newLocaDv.setUint32(i * 4, gPos, false);
        if (oldSlices[i].byteLength) {
          newGlyf.set(oldSlices[i], gPos);
          gPos += (oldSlices[i].byteLength + 3) & ~3;
        }
      }
      for (let i = 0; i < appendedGlyphs.length; i++) {
        newLocaDv.setUint32((oldNumGlyphs + i) * 4, gPos, false);
        if (appendedGlyphs[i].bytes.byteLength) {
          newGlyf.set(appendedGlyphs[i].bytes, gPos);
          gPos += (appendedGlyphs[i].bytes.byteLength + 3) & ~3;
        }
      }
      newLocaDv.setUint32(newNumGlyphs * 4, gPos, false);

      // 2. Reconstrói hmtx completo (1 entrada de 4 bytes por glifo)
      const newHmtx = new Uint8Array(newNumGlyphs * 4);
      const newHmtxDv = new DataView(newHmtx.buffer);
      for (let i = 0; i < oldNumGlyphs; i++) {
        newHmtxDv.setUint16(i * 4, baseHmtx[i].aw, false);
        newHmtxDv.setInt16(i * 4 + 2, baseHmtx[i].lsb, false);
      }
      for (let i = 0; i < appendedGlyphs.length; i++) {
        const idx = oldNumGlyphs + i;
        newHmtxDv.setUint16(idx * 4, appendedGlyphs[i].aw, false);
        newHmtxDv.setInt16(idx * 4 + 2, appendedGlyphs[i].lsb, false);
      }

      // 3. Atualiza head, hhea, maxp, post (v3.0) e OS/2
      headDv.setInt16(36, bXMin, false);
      headDv.setInt16(38, bYMin, false);
      headDv.setInt16(40, bXMax, false);
      headDv.setInt16(42, bYMax, false);
      headDv.setInt16(50, 1, false); // indexToLocFormat = 1 (32-bit)

      hheaDv.setUint16(10, maxAw, false);
      hheaDv.setUint16(34, newNumGlyphs, false);

      maxpDv.setUint16(4, newNumGlyphs, false);
      if (maxp.byteLength >= 10) {
        maxpDv.setUint16(6, maxPts, false);
        maxpDv.setUint16(8, maxCont, false);
      }

      const newTables = new Map(tables);
      newTables.set('head', head);
      newTables.set('hhea', hhea);
      newTables.set('maxp', maxp);
      newTables.set('hmtx', newHmtx);
      newTables.set('loca', newLoca);
      newTables.set('glyf', newGlyf);
      newTables.set('cmap', buildCmapTable(baseCmap));

      // post v3.0 (sem lista fixa de nomes de glifos) — 100% compatível com pdf-lib e Acrobat
      const oldPost = tables.get('post');
      const newPost = new Uint8Array(32);
      if (oldPost) newPost.set(oldPost.subarray(0, Math.min(32, oldPost.byteLength)));
      new DataView(newPost.buffer).setUint32(0, 0x00030000, false);
      newTables.set('post', newPost);

      if (tables.has('OS/2') && tables.get('OS/2').byteLength >= 66 && maxNewCp > 0) {
        const os2 = new Uint8Array(tables.get('OS/2'));
        const os2Dv = new DataView(os2.buffer);
        const curLast = os2Dv.getUint16(64, false);
        os2Dv.setUint16(64, Math.max(curLast, Math.min(0xffff, maxNewCp)), false);
        newTables.set('OS/2', os2);
      }

      const patched = buildSfntBinary(sfntVersion, newTables);
      cachePatchedFont(cacheKey, baseBytes, patched);
      return patched;
    } catch (err) {
      console.warn('[SlidePDF] Falha ao injetar símbolos Unicode na fonte, usando original:', err);
      return baseBytes;
    }
  }

  App.fontSymbols = {
    patchFontWithSymbols,
    clearCache: () => patchedFontCache.clear(),
  };
})();
