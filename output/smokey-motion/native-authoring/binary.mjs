// Spine 3.8 binary primitives. Existing model records are preserved verbatim.
export class Writer {
  constructor(strings = []) { this.parts = []; this.strings = strings; }
  raw(value) { this.parts.push(Buffer.from(value)); return this; }
  byte(value) { return this.raw([value & 255]); }
  bool(value) { return this.byte(value ? 1 : 0); }
  int(value) { let n = value >>> 0; do { const b = n & 127; n >>>= 7; this.byte(b | (n ? 128 : 0)); } while (n); return this; }
  float(value) { if (!Number.isFinite(value)) throw Error('Nonfinite float'); const b = Buffer.allocUnsafe(4); b.writeFloatBE(value); return this.raw(b); }
  int32(value) { const b = Buffer.allocUnsafe(4); b.writeUInt32BE(value >>> 0); return this.raw(b); }
  short(value) { const b = Buffer.allocUnsafe(2); b.writeUInt16BE(value); return this.raw(b); }
  string(value) { if (value == null) return this.int(0); const b = Buffer.from(value, 'utf8'); return this.int(b.length + 1).raw(b); }
  ref(value) { if (value == null) return this.int(0); const index = this.strings.indexOf(value); if (index < 0) throw Error('Missing string: ' + value); return this.int(index + 1); }
  floats(values) { const b = Buffer.allocUnsafe(values.length * 4); for (let i = 0; i < values.length; i++) { if (!Number.isFinite(values[i])) throw Error('Nonfinite vertex'); b.writeFloatBE(values[i], i * 4); } return this.raw(b); }
  shorts(values) { this.int(values.length); for (const value of values) this.short(value); return this; }
  finish() { return Buffer.concat(this.parts); }
}

export class Reader {
  constructor(bytes, index = 0) { this.bytes = bytes; this.index = index; }
  byte() { return this.bytes[this.index++]; }
  int() { let value = 0, shift = 0, b; do { b = this.byte(); value |= (b & 127) << shift; shift += 7; } while (b & 128); return value; }
  float() { const value = this.bytes.readFloatBE(this.index); this.index += 4; return value; }
  string() { const n = this.int(); if (!n) return null; const value = this.bytes.toString('utf8', this.index, this.index + n - 1); this.index += n - 1; return value; }
  curve() { const type = this.byte(); if (type === 2) this.index += 16; else if (type > 2) throw Error('Unknown curve'); }
}

export function color(value) {
  const b = n => Math.round(Math.max(0, Math.min(1, n)) * 255);
  return ((b(value.r) << 24) | (b(value.g) << 16) | (b(value.b) << 8) | b(value.a)) >>> 0;
}

export function parsePrefix(bytes) {
  const r = new Reader(bytes);
  const header = { hash: r.string(), version: r.string(), x: r.float(), y: r.float(), width: r.float(), height: r.float(), nonessential: !!r.byte() };
  if (header.nonessential) { header.fps = r.float(); header.images = r.string(); header.audio = r.string(); }
  const strings = Array.from({ length: r.int() }, () => r.string());
  const bonesStart = r.index, boneCount = r.int();
  for (let i = 0; i < boneCount; i++) { r.string(); if (i) r.int(); r.index += 32; r.int(); r.byte(); if (header.nonessential) r.index += 4; }
  const slotsStart = r.index, slotCount = r.int();
  for (let i = 0; i < slotCount; i++) { r.string(); r.int(); r.index += 8; r.int(); r.int(); }
  return { header, strings, boneCount, slotCount, bonesStart, slotsStart, constraintsStart: r.index };
}

export function splitSlotTimelines(raw) {
  const r = new Reader(raw), count = r.int(), start = r.index;
  const properties = new Set();
  for (let i = 0; i < count; i++) {
    const slot = r.int(), n = r.int();
    for (let j = 0; j < n; j++) {
      const type = r.byte(), frames = r.int(); properties.add(slot + ':' + type);
      for (let k = 0; k < frames; k++) {
        r.float();
        if (type === 0) r.int();
        else { r.index += type === 1 ? 4 : 8; if (k < frames - 1) r.curve(); }
      }
    }
  }
  return { count, records: raw.subarray(start, r.index), rest: raw.subarray(r.index), properties };
}
