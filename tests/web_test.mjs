// The page's own radio (web/emulator.js, web/emu.wasm) in Node: it starts, shows its main screen, takes keys and PTT.
//   node tests/web_test.mjs [folder for the pictures]
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Emulator } from '../web/emulator.js';

const at = f => new URL('../web/' + f, import.meta.url);
const e = await Emulator.create(fs.readFileSync(at('emu.wasm')), JSON.parse(fs.readFileSync(at('fw/firmware.json'))), fs.readFileSync(at('fw/firmware.bin')));
e.battery(8.1);
const out = process.argv[2];
let bad = 0, wall = Date.now(), last = '';
const check = (what, ok) => { console.log((ok ? 'ok    ' : 'FAIL  ') + what); bad += !ok; };

function png(rgba) {
  const rows = Buffer.alloc(128 * 385);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) for (let k = 0; k < 3; k++) rows[y * 385 + 1 + x * 3 + k] = rgba[(y * 128 + x) * 4 + k];
  const chunk = (t, d) => {
    const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4);
    n.writeUInt32BE(d.length); c.writeUInt32BE(zlib.crc32(b));
    return Buffer.concat([n, b, c]);
  };
  const h = Buffer.from([0, 0, 0, 128, 0, 0, 0, 128, 8, 2, 0, 0, 0]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

function shot(name) {
  const rgba = new Uint8ClampedArray(128 * 128 * 4);
  e.draw(rgba);
  if (out) fs.writeFileSync(out + '/' + name + '.png', png(rgba));
  const t = Buffer.from(rgba).toString('base64'), changed = t !== last;
  last = t;
  return { changed, lit: rgba.some((v, k) => k % 4 < 3 && v) };
}

const pass = ms => { for (let t = 0; t < ms; t += 16) e.run(16); };
const press = k => { e.key(k); pass(80); e.keyUp(); pass(250); };

pass(4000);
check('it starts and lights its display', e.state === 'on' && shot('main').lit);
press(10); press(11);
check('two digits change the screen', shot('digits').changed);
press(8);
pass(300);
press(5);
check('MENU opens the menu', shot('menu').changed);
press(7);
check('DOWN moves in it', shot('menu-down').changed);
press(8); press(8);
pass(500);
e.signal(1); pass(800);
check('a signal opens the squelch: the green LED', e.lights.green);
shot('receive');
e.signal(0); pass(800);
check('and it goes out again', !e.lights.green);
e.ptt(1); pass(700);
check('PTT-A transmits', e.transmits);
shot('transmit');
e.ptt(0); pass(700);
check('and stops', !e.transmits);
const t0 = Date.now(), m0 = e.ms;
pass(20000);
console.log('speed: %f times real time; %s', ((e.ms - m0) / (Date.now() - t0)).toFixed(1), e.message || 'no fault');
check('it still runs', e.state === 'on');
console.log('%d s', (Date.now() - wall) / 1000);
process.exit(bad ? 1 : 0);
