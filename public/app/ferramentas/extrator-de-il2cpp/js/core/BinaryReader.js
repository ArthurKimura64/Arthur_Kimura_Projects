/**
 * BinaryReader
 * Leitor binário zero-copy em Little-Endian baseado em ArrayBuffer + DataView.
 */
export class BinaryReader {
  constructor(arrayBuffer) {
    this.buffer = arrayBuffer;
    this.view = new DataView(arrayBuffer);
    this.bytes = new Uint8Array(arrayBuffer);
    this.offset = 0;
    this.decoder = new TextDecoder('utf-8');
    this.utf16Decoder = new TextDecoder('utf-16le');
  }

  get length() {
    return this.buffer.byteLength;
  }

  seek(pos) {
    if (pos < 0 || pos > this.length) {
      throw new RangeError(
        `Seek fora dos limites: 0x${pos.toString(16)} (tamanho: 0x${this.length.toString(16)})`
      );
    }
    this.offset = pos;
  }

  canRead(byteCount, atOffset = this.offset) {
    return atOffset >= 0 && atOffset + byteCount <= this.length;
  }

  readUInt8() {
    const value = this.view.getUint8(this.offset);
    this.offset += 1;
    return value;
  }

  readInt16() {
    const value = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return value;
  }

  readUInt16() {
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }

  readInt32() {
    const value = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return value;
  }

  readUInt32() {
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  readInt64() {
    const value = this.view.getBigInt64(this.offset, true);
    this.offset += 8;
    return value;
  }

  readUInt64() {
    const value = this.view.getBigUint64(this.offset, true);
    this.offset += 8;
    return value;
  }

  readUInt16At(pos) {
    return this.view.getUint16(pos, true);
  }

  readUInt32At(pos) {
    return this.view.getUint32(pos, true);
  }

  readInt32At(pos) {
    return this.view.getInt32(pos, true);
  }

  readUInt64At(pos) {
    return this.view.getBigUint64(pos, true);
  }

  readFloat32At(pos) {
    return this.view.getFloat32(pos, true);
  }

  readFloat64At(pos) {
    return this.view.getFloat64(pos, true);
  }

  readBytes(startOffset, length) {
    const safeEnd = Math.min(startOffset + length, this.length);
    return this.bytes.subarray(startOffset, safeEnd);
  }

  readNullTerminatedString(startOffset, maxLength = 512) {
    if (startOffset < 0 || startOffset >= this.length) return '';
    let end = startOffset;
    const limit = Math.min(this.length, startOffset + maxLength);
    while (end < limit && this.bytes[end] !== 0) {
      end++;
    }
    return this.decoder.decode(this.bytes.subarray(startOffset, end));
  }

  readFixedString(startOffset, byteLength) {
    const slice = this.bytes.subarray(startOffset, Math.min(startOffset + byteLength, this.length));
    const zeroIdx = slice.indexOf(0);
    const trimmed = zeroIdx >= 0 ? slice.subarray(0, zeroIdx) : slice;
    return this.decoder.decode(trimmed);
  }

  readUtf16String(startOffset, byteLength) {
    const end = Math.min(startOffset + byteLength, this.length);
    return this.utf16Decoder.decode(this.bytes.subarray(startOffset, end));
  }
}
