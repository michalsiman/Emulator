// Every app of web/apps/ in the emulator: put on the outside flash, opened from the radio's menu, a few keys, left with
// EXIT. An app that stops the emulator, or that does not open, fails. Pictures go into build/apps/.
//   node tests/apps_test.mjs [--fork sq3a] [--part 0/4] [name ...]
// --fork sq3a, --fork bandit: those of that firmware
import fs from 'node:fs';
import { radio, file, json, check, end } from './radio.mjs';
import * as shelf from '../web/shelf.js';

// These stay open by design: a lock, a home screen (MENU answers yes to SET AS HOME?), a game that EXIT only pauses
const STAYS = ['LOCKEE', 'SIMPLE HOME', 'MINI SIEGE'];
const args = process.argv.slice(2);
const fork = args[0] === '--fork' ? args.splice(0, 2)[1] : '', [fw, at] = fork ? [`${fork}/`, `${fork}/apps/`] : ['fw/', 'apps/'];
let part = [0, 1];
if (args[0] === '--part') { part = args[1].split('/').map(Number); args.splice(0, 2); }
const apps = json(at + 'index.json').filter((a, k) => args.length ? args.includes(a.name) : k % part[1] === part[0]);
fs.mkdirSync(new URL('../build/apps/', import.meta.url), { recursive: true });

for (const a of apps) {
  const e = await radio(null, fw);
  e.change(x => shelf.put(x, file(at + a.file)));
  e.pass(4000);
  let why = '';
  if (!shelf.list(e.ext).some(x => x.name === a.name)) why = 'not on the shelf';
  else if (!e.openApp(a.name)) why = 'not in the menu';
  else {
    e.pass(1500);
    const w = e.where();                        // empty: the app has the cable
    if (w && !w.includes('app ' + a.name.replace(/ /g, '_'))) why = 'does not open: ' + w;
    e.shot((fork ? `apps/${fork}-` : 'apps/') + a.file.replace('.bin', ''));
    for (const k of ['5', 'UP', 'DOWN', '2', 'MENU', '6', '*', 'EXIT']) e.tap(k);
    if (fork === 'bandit' && e.transmits) e.tap('MENU');     // its EXIT does not reach an app that transmits (RICKROLL)
    e.pass(3000);
    for (let k = 0; k < 9 && !e.where().includes('screen MAIN'); k++) e.tap('EXIT');
    if (!why && e.state === 'on' && !STAYS.includes(a.name) && !e.where().includes('screen MAIN')) why = 'does not close: ' + e.where();
  }
  if (e.state !== 'on') why = e.state + ' ' + e.message;
  if (e.x.emu_bad_writes()) why += ` ${e.x.emu_bad_writes()} writes to nowhere`;
  check(a.name + (why ? ': ' + why : ''), !why);
}
end();
