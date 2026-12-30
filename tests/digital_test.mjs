// Digital voice for the receive-audio wire: the P25, NXDN and DMR apps say who talks and to whom, and the voice they decode
// comes out of the emulator. Without the wire they say who talks, and are silent.
//   node tests/digital_test.mjs
import { radio, file, json, check, end } from './radio.mjs';
import { Air } from '../web/air.js';
import { call } from '../web/digital.js';
import * as shelf from '../web/shelf.js';

const all = json('digital.json');
async function hear(app, name, wire = true) {
  const e = await radio(), a = new Air(e), run = ms => { let pcm = []; for (const to = e.ms + ms; e.ms < to;) { e.run(16); a.tick(); const v = e.voice(); if (v) pcm = pcm.concat([...v]); } return pcm; };
  e.change(x => shelf.put(x, file(`apps/${app}.bin`)));
  e.pass(4000);
  e.wire = wire;
  e.openApp(app.toUpperCase());
  run(2500);
  const title = (e.ask('!screen') || [''])[0];
  e.tap('MENU');
  run(500);
  const sound = call(all, name, 2), t = e.ms;
  a.send(sound, -75, 'digital');
  const one = run(3000), quiet = e.ears.volume < 0.1, s = (e.ask('!screen') || []).join('\n');
  e.shot('digital-' + app);
  const pcm = one.concat(run(sound.length / 24 - 3000 + 1500));
  return { s, title, quiet, seconds: pcm.length / 8000, loud: Math.sqrt(pcm.reduce((x, y) => x + y * y, 0) / (pcm.length || 1)), on: e.state === 'on' };
}
const p25 = await hear('p25', 'p25'), nxdn = await hear('nxdn', 'nxdn48'), dmr = await hear('dmr', 'dmr'), none = await hear('nxdn', 'nxdn48', false);
check(`P25: the group, and ${p25.seconds.toFixed(1)} of 5.8 s of voice`, /TG 1\b/.test(p25.s) && p25.seconds > 5.2 && p25.loud > 1500 && p25.on);
check(`NXDN: from, to, and ${nxdn.seconds.toFixed(1)} of 5.8 s of voice`, /FROM 1001/.test(nxdn.s) && /TO 100\b/.test(nxdn.s) && nxdn.seconds > 5.2 && nxdn.loud > 1500 && nxdn.on);
check('the raw signal is turned down meanwhile', p25.quiet && nxdn.quiet && dmr.quiet);
check(`DMR: from, to, the name, and ${dmr.seconds.toFixed(1)} of 5.8 s of voice`, /TG 9\b/.test(dmr.s) && /FROM 1234567/.test(dmr.s) && /EMULATOR TEST/.test(dmr.s) && dmr.seconds > 5.2 && dmr.on);
check(`without the wire: who calls, but no voice (${none.seconds.toFixed(1)} s of sound)`, /FROM 1001/.test(none.s) && none.seconds === 0);
check('the apps find out by themselves whether the wire is there', /WIRE RX/.test(p25.title) && /NO VOICE/.test(none.title));
if (none.seconds) console.log(none.s, none.loud);
end();
