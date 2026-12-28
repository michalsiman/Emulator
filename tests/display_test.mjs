// The firmware in each language of its display: it starts with what the English one kept, its menu has its own words, and
// an app is found and opened. Pictures go into build/.
//   node tests/display_test.mjs
import fs from 'node:fs';
import { radio, file, check, end } from './radio.mjs';
import * as shelf from '../web/shelf.js';

const WORDS = { es: 'EMISION', de: 'SENDEN', pl: 'NADAJ', cs: 'APLIKACE', ru: 'PEREDACA', it: 'TRASMETTI', fr: 'EMETTRE', tr: 'UYGULAMA' };
let e = await radio();
e.change(x => shelf.put(x, file('apps/okfreq.bin')));
e.pass(4000);
for (const k of '145650') e.tap(k);
e.pass(2000);
const kept = e.flash(), there = fs.readdirSync(new URL('../web/fw/', import.meta.url), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort().join();
check('the languages: ' + there, there === Object.keys(WORDS).sort().join());
for (const [lang, word] of Object.entries(WORDS)) {
  e = await radio(kept, `fw/${lang}/`);
  e.pass(4000);
  const main = e.ask('!screen').join('\n');
  e.tap('MENU');
  e.pass(500);
  const menu = e.ask('!screen').join('\n');
  e.shot('display-' + lang);
  check(`${lang}: the frequency is kept, the menu says ${word}, an app opens`, /1 4 5 \. 6 5/.test(main) && menu.includes(word) && e.openApp('OK FREQS') && e.where().includes('app OK_FREQS'));
}
end();
