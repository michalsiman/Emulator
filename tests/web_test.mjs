// The page's own radio (web/emulator.js, web/emu.wasm) in Node: it starts, takes keys and PTT, keeps its settings over a
// restart of the page, and its apps can be put in, changed and taken out. Pictures go into build/.
//   node tests/web_test.mjs
import { radio, file, check, end } from './radio.mjs';
import * as shelf from '../web/shelf.js';

let e = await radio(), last = '';
const changed = name => { const s = e.shot(name), c = s !== last; last = s; return c; };
e.pass(4000);
check('it starts and lights its display', e.state === 'on' && e.lights.back && e.where().includes('screen MAIN'));
changed('main');
e.tap('2'); e.tap('3');
check('two digits change the screen', changed('digits'));
e.tap('EXIT');
e.tap('MENU');
check('MENU opens the menu', changed('menu') && e.where().includes('screen MENU'));
e.tap('DOWN');
check('DOWN moves in it', changed('menu-down'));
e.home();
e.signal(1); e.pass(800);
check('a signal opens the squelch: the green LED', e.lights.green);
changed('receive');
e.signal(0); e.pass(800);
check('and it goes out again', !e.lights.green);
e.ptt(1); e.pass(700);
check('PTT-A transmits', e.transmits);
changed('transmit');
e.ptt(0); e.pass(700);
check('and stops', !e.transmits);

const shows = f => (e.ask('!screen') || []).some(l => l.replace(/[ |]/g, '').includes(f));
for (const k of '144800') e.tap(k);
e.pass(3000);
check('a typed frequency is on the display', shows('144.80000'));
e = await radio(e.flash());
e.pass(4000);
check('it is there again after the page was closed', shows('144.80000'));
e = await radio({ ...e.flash(), firmware: 'another' });
e.pass(4000);
check('and with another firmware', shows('144.80000'));
e = await radio();
e.pass(4000);
check('a new radio has the first settings', shows('145.50000') && shows('433.50000') && !shows('144.80000'));

const put = n => e.change(x => shelf.put(x, file(`apps/${n}.bin`)));
const names = () => shelf.list(e.ext).map(a => a.name).join();
for (const n of ['okfreq', 'krystal', 'meener', 'kiss_tnc']) put(n);
check('four apps: ' + names(), names() === 'OK FREQS,KRYSTAL,MEENER,KISS TNC');
put('krystal');
check('the same one again stays one, with its number', shelf.list(e.ext).filter(a => a.name === 'KRYSTAL' && a.id === 31).length === 1 && shelf.list(e.ext).length === 4);
e.pass(4000);
for (const n of ['OK FREQS', 'KRYSTAL', 'MEENER', 'KISS TNC']) {
  const ok = e.openApp(n);
  e.pass(1000);
  const w = e.where();
  check(n + ' opens from the menu', ok && (!w || w.includes('app ' + n.replace(' ', '_'))));
}
e.home();
e.change(x => shelf.remove(x, 'MEENER'));
e.pass(4000);
check('one taken out: ' + names(), names() === 'OK FREQS,KRYSTAL,KISS TNC' && !e.openApp('MEENER') && e.openApp('KISS TNC'));
let refused = 0;
for (const b of [new Uint8Array(10), new Uint8Array(5000), file('fw/firmware.bin')]) try { shelf.put(e.ext, b); } catch { refused++; }
check('what is not an app is refused', refused === 3);

e = await radio();
e.pass(4000);
for (const k of '145650') e.tap(k);
e.pass(2000);
const kept = e.flash();
e = await radio({ ...kept, firmware: 'an older one' });
e.pass(4000);
check('another firmware in it: the frequency is still there', /1 4 5 \. 6 5/.test(e.ask('!screen').join()));
e.powerOff();
e.key(8);
e.powerOn();
e.pass(3000);
e.keyUp();
e.pass(1000);
check('EXIT held at power-on: safe mode', /S A F E/.test(e.ask('!screen').join()));
e.powerOn();
e.pass(4000);
check('and not the next time', !/S A F E/.test(e.ask('!screen').join()));

const t = Date.now(), m = e.ms;
e.pass(20000);
console.log('speed: %f times real time', ((e.ms - m) / (Date.now() - t)).toFixed(1));
check('it still runs', e.state === 'on');
end();
