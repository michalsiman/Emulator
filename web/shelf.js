// The apps kept in the external flash: what is there, put one there, take one away. The format is that of
// src/module/shelf.h of Open UV-5R Mini. The radio looks at it at power-on, so switch it off and on after a change.

const AREA = 0x100000, SECTOR = 0x1000, SECTORS = 255, PAGE = 256, MOST = 64, DATA = 2;
const RUN = 0x01E56000, RUN_LEN = 0x4000, BIG = 0x01E6B000, BIG_LEN = 0xC000;
const MARK = 'UV5R-MINI APPS1';
const CALL = 32, IS_BIG = 128;                  // MOD_F_CALL, MOD_F_BIG
const OWN = [9, 10, 22, 25, 26];                // numbers the system knows some apps by

const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
const text = (b, at, n) => { let s = ''; for (let k = at; k < at + n && b[k]; k++) s += String.fromCharCode(b[k]); return s; };

let table = null;
export function crc32(b) {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xEDB88320 : n >>> 1; return n; });
  let c = ~0;
  for (const x of b) c = table[(c ^ x) & 255] ^ c >>> 8;
  return ~c >>> 0;
}

const ready = ext => text(ext, AREA, 16) === MARK;
const sectorsOf = size => Math.ceil((size + PAGE) / SECTOR);

// A built app (a module for the run slot): what it says of itself, or an Error with why it can't be used
export function look(bin) {
  const v = view(bin);
  if (bin.length < 64 || text(bin, 0, 4) !== 'MOD1' || v.getUint32(12, true) !== bin.length) throw new Error('not-an-app');
  const def = v.getUint32(8, true), base = def >= BIG ? BIG : RUN;
  if (def < RUN || def - base + 32 > bin.length || bin.length > (base === BIG ? BIG_LEN : RUN_LEN)) throw new Error('not-for-shelf');
  const name = text(bin, v.getUint32(def - base, true) - base, 13);
  if (!/^[\x20-\x60\x7b-\x7e]{1,12}$/.test(name)) throw new Error('not-an-app');
  const ver = v.getUint16(40, true);
  return { name, id: bin[32], ver: `${ver >> 8}.${ver & 255}`, major: v.getUint16(4, true), count: v.getUint16(6, true), layout: v.getUint32(36, true),
    flags: bin[33] | (bin[def - base + 21] ? CALL : 0) | (base === BIG ? IS_BIG : 0), rawVer: ver };
}

export function list(ext) {
  const out = [];
  if (!ready(ext)) return out;
  for (let s = 1; s <= SECTORS && out.length < MOST;) {
    const h = ext.subarray(AREA + s * SECTOR, AREA + s * SECTOR + 44), v = view(h);
    if (text(h, 0, 4) === 'XAP1' && v.getUint32(40, true) === crc32(h.subarray(0, 40))) {
      const ver = v.getUint16(16, true);
      out.push({ name: text(h, 24, 16), id: h[12], sectors: h[14], size: v.getUint32(4, true), ver: `${ver >> 8}.${ver & 255}`, sector: s });
      s += Math.max(1, h[14]);
    } else s++;
  }
  return out;
}

export const free = ext => SECTORS - list(ext).reduce((n, a) => n + a.sectors, 0);

export function remove(ext, name) {
  for (const a of list(ext)) if (a.name === name) ext.fill(0xFF, AREA + a.sector * SECTOR, AREA + (a.sector + a.sectors) * SECTOR);
}

// Puts it there, in place of one of the same name. The data the old one kept goes along when it has a place for it.
export function put(ext, image) {
  const m = look(image), bin = image.slice(), size = sectorsOf(bin.length), need = size + DATA;
  const old = list(ext).find(a => a.name === m.name);
  const kept = old && old.sectors === sectorsOf(old.size) + DATA ? ext.slice(AREA + (old.sector + old.sectors - DATA) * SECTOR, AREA + (old.sector + old.sectors) * SECTOR) : null;
  const others = list(ext).filter(a => a.name !== m.name), taken = new Set(others.map(a => a.id));
  if (others.length >= MOST) throw new Error('too-many');
  const used = new Uint8Array(SECTORS + 2);
  for (const a of others) used.fill(1, a.sector, a.sector + a.sectors);
  let at = 0;
  for (let s = 1, run = 0; s <= SECTORS && !at; s++) if ((run = used[s] ? 0 : run + 1) === need) at = s - need + 1;
  if (!at) throw new Error('no-room');
  let id = old ? old.id : OWN.includes(m.id) && !taken.has(m.id) ? m.id : 30;
  if (!old && id === 30) while (taken.has(id)) id = id === 39 ? 64 : id + 1;
  bin[32] = id;

  if (old) remove(ext, m.name);
  if (!ready(ext)) {
    ext.fill(0, AREA, AREA + 16);
    for (let k = 0; k < MARK.length; k++) ext[AREA + k] = MARK.charCodeAt(k);
  }
  const h = new Uint8Array(44), v = view(h);
  h.set([0x58, 0x41, 0x50, 0x31]);              // XAP1
  v.setUint32(4, bin.length, true);
  v.setUint32(8, crc32(bin), true);
  h.set([id, m.flags, need], 12);
  v.setUint16(16, m.rawVer, true);
  v.setUint16(18, m.layout, true);
  v.setUint16(20, m.major, true);
  v.setUint16(22, m.count, true);
  for (let k = 0; k < m.name.length; k++) h[24 + k] = m.name.charCodeAt(k);
  v.setUint32(40, crc32(h.subarray(0, 40)), true);
  const o = AREA + at * SECTOR;
  ext.fill(0xFF, o, o + need * SECTOR);
  ext.set(h, o);
  ext.set(bin, o + PAGE);
  if (kept) ext.set(kept, o + size * SECTOR);
  return m.name;
}
