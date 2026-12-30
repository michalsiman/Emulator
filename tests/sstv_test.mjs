// The receive-audio wire and SSTV pictures on the air: the SSTV app draws what was sent, in both modes; without the wire
// too, by the internal input; on another frequency it gets nothing. Pictures go into build/.
//   node tests/sstv_test.mjs
import { radio, file, check, end } from './radio.mjs';
import { Air } from '../web/air.js';
import { encode, MODES } from '../web/sstv.js';
import * as shelf from '../web/shelf.js';

const BARS = [[255, 255, 255], [255, 255, 0], [0, 255, 255], [0, 255, 0], [255, 0, 255], [255, 0, 0], [0, 0, 255], [0, 0, 0]];
const card = mode => {
  const { w, h } = MODES[mode], px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set([...BARS[Math.floor(x * 8 / w)], 255], (y * w + x) * 4);
  return encode(px, mode);
};
async function send(mode, { wire = true, off = 0, dbm = -75 } = {}) {
  const e = await radio(), a = new Air(e), run = ms => { for (let t = 0; t < ms; t += 16) { e.run(16); a.tick(); } };
  e.change(x => shelf.put(x, file('apps/sstv.bin')));
  e.pass(4000);
  e.wire = wire;
  if (!e.openApp('SSTV')) return check('SSTV opens', false);
  run(1500);
  const sound = card(mode);
  a.send(sound, dbm);
  if (off) e.x.emu_station(20, e.tuned + off, dbm, 0);
  run(sound.length / 24 / 2);
  const half = (e.ask('!screen') || []).join('\n');
  run(sound.length / 24 / 2 + 2500);
  const rgba = new Uint8ClampedArray(128 * 128 * 4);
  e.draw(rgba);
  e.shot(`sstv-${mode}${wire ? '' : '-nowire'}${off ? '-off' : ''}`);
  // the middle of each bar, 40 points down
  const wrong = BARS.reduce((n, c, k) => n + (c.some((v, j) => Math.abs(v - rgba[(40 * 128 + k * 16 + 8) * 4 + j]) > 70) ? 1 : 0), 0);
  return { half, wrong, on: e.state === 'on', over: !a.show };
}
const [robot, pd, none, away] = [await send('robot36'), await send('pd120'), await send('robot36', { wire: false }), await send('robot36', { off: 5000 })];
check('Robot 36: the app knows the mode, and has all eight colours', /ROBOT36/.test(robot.half) && robot.wrong === 0 && robot.on && robot.over);
check('PD120 too', /PD120/.test(pd.half) && pd.wrong === 0 && pd.on);
check('and without the wire, by the input every radio has inside', /ROBOT36/.test(none.half) && none.wrong === 0 && none.on);
check('nothing 50 kHz away', !/ROBOT36/.test(away.half) && away.wrong >= 6);
end();
