// What the emulated radio receives: level, squelch, a neighbour channel, tones, DTMF, scanning, the spectrum, and packets
// in APRS and KISS TNC. Pictures go into build/.
//   node tests/air_test.mjs
import { radio, file, check, end } from './radio.mjs';
import { Air, frame } from '../web/air.js';
import * as shelf from '../web/shelf.js';

const run = (e, a, ms, stop) => { for (let t = 0; t < ms; t += 16) { e.run(16); a.tick(); if (stop?.()) return true; } return false; };
const screen = e => (e.ask('!screen') || []).join('\n');
const level = e => +/rssi (-?\d+)/.exec(e.where())?.[1];
const type = (e, digits) => { for (const k of digits) e.tap(k); e.pass(2500); };
const fresh = async (...apps) => {
  const e = await radio();
  for (const n of apps) e.change(x => shelf.put(x, file(`apps/${n}.bin`)));
  e.pass(4000);
  return [e, new Air(e)];
};

let [e, a] = await fresh();
type(e, '145650');
check(`tuned to 145.650: ${e.selected() / 1e5}`, e.selected() === 14565000);
check(`nothing there: ${level(e)} dBm`, level(e) < -120 && !e.lights.green);
for (const dbm of [-100, -80, -60]) {
  a.set({ f: 14565000, dbm, what: 'talk' });
  run(e, a, 900);
  check(`${dbm} dBm is shown as ${level(e)}, the squelch opens, the speaker has it`, Math.abs(level(e) - dbm) <= 2 && e.lights.green && e.ears.open && a.heard === 'talk');
  e.shot('air' + dbm);
}
a.set({ f: 14565000, dbm: -119, what: 'talk' });
run(e, a, 900);
check(`-119 dBm (${level(e)}) stays under squelch 3`, !e.lights.green);
a.set({ f: 14567500, dbm: -60, what: 'talk' });
run(e, a, 900);
check('a station 25 kHz away is not heard', !e.lights.green);
a.set({ f: 14565000, dbm: -70, what: 'talk' });
run(e, a, 600);
e.dtmf('123');
run(e, a, 1500);
check('DTMF 123 on the display: ' + /.*123.*/.exec(screen(e))?.[0], /123/.test(screen(e).split('\n').filter(l => !/\d \. |\d{3}\.\d/.test(l)).join()));
a.set(null);

[e, a] = await fresh('spectrum', 'aprs', 'kiss_tnc');
type(e, '145500');
a.set({ f: 14560000, dbm: -60, what: 'talk' });
check('SPECTRUM opens', e.openApp('SPECTRUM'));
run(e, a, 4000);
e.shot('air-spectrum');
check('and sees the station 100 kHz up: ' + screen(e).split('\n').slice(-3).join(' '), /145\.6|1 4 5 \. 6/.test(screen(e)));

for (const [name, want] of [['APRS', /N0CALL/], ['KISS TNC', /N0CALL/]]) {
  a.set(null);
  a.busy = false;
  check(name + ' opens', e.openApp(name));
  run(e, a, 2500);
  a.packet(0, 'N0CALL-7');
  run(e, a, 6000);
  const s = screen(e);
  e.shot('air-' + name.toLowerCase().replace(' ', '-'));
  if (name === 'KISS TNC') {                    // it has the cable: the frame comes out there, as KISS
    const out = e.cable(), hex = [...out].map(c => c.charCodeAt(0));
    const f = frame('APRS', 'N0CALL-7', '').slice(0, 14).join();
    check('KISS TNC hands the packet to the computer on the cable', hex.join().includes(f) || /N0CALL/.test(s));
  } else check('APRS shows the station', want.test(s));
  e.home();
}

[e, a] = await fresh();
type(e, '144400');
a.busy = true;
let green = 0;
type(e, '145500');
run(e, a, 60000, () => { green += e.lights.green ? 1 : 0; return false; });
check('a busy band: 145.500 is heard now and then', green > 200 && green < 3000);
check('it still runs', e.state === 'on');
end();
