// A radio for the tests in Node: the page's own emulator, with short ways to press keys, ask the firmware over its
// cable (lines that start with !) and write pictures.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Emulator } from '../web/emulator.js';

const at = f => new URL('../web/' + f, import.meta.url);
export const file = f => new Uint8Array(fs.readFileSync(at(f)));
export const json = f => JSON.parse(fs.readFileSync(at(f), 'utf8'));
export const KEY = { EQ: 0, VM: 2, AB: 3, LAMP: 4, MENU: 5, UP: 6, DOWN: 7, EXIT: 8, 1: 9, 2: 10, 3: 11, '*': 12, 4: 13, 5: 14, 6: 15, 0: 16, 7: 17, 8: 18, 9: 19, '#': 20 };

export function png(rgba) {
  const rows = Buffer.alloc(128 * 385);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) for (let k = 0; k < 3; k++) rows[y * 385 + 1 + x * 3 + k] = rgba[(y * 128 + x) * 4 + k];
  const chunk = (t, d) => {
    const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4);
    n.writeUInt32BE(d.length);
    c.writeUInt32BE(zlib.crc32(b));
    return Buffer.concat([n, b, c]);
  };
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.from([0, 0, 0, 128, 0, 0, 0, 128, 8, 2, 0, 0, 0])), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

export async function radio(flash = null, from = 'fw/') {
  const e = await Emulator.create(file('emu.wasm'), json(from + 'firmware.json'), file(from + 'firmware.bin'), flash);
  e.battery(8.1);
  e.tap = (k, held) => e.press(KEY[k], held);
  e.shot = name => {
    const rgba = new Uint8ClampedArray(128 * 128 * 4);
    e.draw(rgba);
    if (name) { fs.mkdirSync(new URL('../build/', import.meta.url), { recursive: true }); fs.writeFileSync(new URL(`../build/${name}.png`, import.meta.url), png(rgba)); }
    return Buffer.from(rgba).toString('base64');
  };
  e.where = () => (e.ask('!state') || []).join(' ');
  return e;
}

let bad = 0;
export const check = (what, ok) => { console.log((ok ? 'ok    ' : 'FAIL  ') + what); bad += !ok; return ok; };
export const end = () => process.exit(bad ? 1 : 0);
