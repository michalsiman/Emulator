// What the emulated radio receives: level, squelch, a neighbour channel, tones, DTMF, scanning, the spectrum, and packets
// in APRS and KISS TNC. Pictures go into build/.
//   node tests/air_test.mjs
import { radio, file, check, end } from './radio.mjs';
import { Air, frame, station, position } from '../web/air.js';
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

const made = Array.from({ length: 2000 }, station);
check('made-up stations: nobody\'s calls, places written as APRS has them', made.every(x => /^(OK|OM|DL|SP|OE|HA|S5|9A)\d?Q[A-Z]{2}(-\d)?$/.test(x.call) && /^!\d{4}\.\d\dN\/\d{5}\.\d\dE[^ ]/.test(position(x)) && +position(x).slice(3, 8) < 60 && +position(x).slice(13, 18) < 60));
check('and not the same ones: ' + made.slice(0, 4).map(x => x.call).join(' '), new Set(made.map(x => x.call)).size > 1500);
for (const name of ['APRS', 'KISS TNC']) {
  a.set(null);
  a.busy = false;
  check(name + ' opens', e.openApp(name));
  run(e, a, 2500);
  const from = [];
  for (let k = 0; k < 4; k++) { from.push(a.packet(0).call); run(e, a, 1500); }        // as fast as somebody clicks
  run(e, a, 3000);
  const out = e.cable(), s = screen(e);          // the cable first: screen() asks over it
  e.shot('air-' + name.toLowerCase().replace(' ', '-'));
  if (name === 'KISS TNC') {                    // it has the cable: the frame comes out there, as KISS
    const hex = [...out].map(c => c.charCodeAt(0));
    check('KISS TNC hands each packet to the computer on the cable', from.every(c => hex.join().includes(frame('APRS', c, '').slice(0, 14).join())));
  } else check(`APRS reads ${from.join(' ')}`, from.every(c => out.includes(`#aprs ${c}>`)) || (console.log(out), false));       // it says so on the cable; it draws in letters of its own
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
