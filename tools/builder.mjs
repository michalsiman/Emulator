// What the page needs to build an app from its source, into web/make/: the builder of Open UV-5R Mini's own page (its
// web/lib, unchanged) and the headers of the same version as the firmware in web/fw.
//   node tools/builder.mjs --open ../Open-UV5R-Mini
// For a fork's firmware only its headers, and the builder that is here: --open FORK --builder ../Open-UV5R-Mini --sources web/sq3a/src.json
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const option = (name, or) => { const at = process.argv.indexOf('--' + name); return resolve(at < 0 ? or : process.argv[at + 1]); };
const OPEN = option('open', '../Open-UV5R-Mini'), BUILDER = option('builder', OPEN), OUT = resolve(import.meta.dirname, '../web/make'), SOURCES = option('sources', join(OUT, 'src.json'));
mkdirSync(OUT, { recursive: true });
const want = ['userapp.js', 'ours.js', 'repos.js', 'build-worker.js'], done = new Set();
while (want.length) {                           // these and what they import
  const n = want.pop();
  if (done.has(n)) continue;
  done.add(n);
  copyFileSync(join(BUILDER, 'web/lib', n), join(OUT, n));
  for (const m of readFileSync(join(BUILDER, 'web/lib', n), 'utf8').matchAll(/from '\.\/([\w-]+\.js)'/g)) want.push(m[1]);
}
const text = f => readFileSync(f, 'utf8').replace(/\r/g, ''), files = {};
const walk = d => { for (const n of readdirSync(join(OPEN, d))) { const p = `${d}/${n}`; if (statSync(join(OPEN, p)).isDirectory()) walk(p); else if (/\.(c|h|S|s|ld|inc|mk)$/.test(n)) files[p] = text(join(OPEN, p)); } };
walk('src');
for (const n of readdirSync(OPEN)) if (n === 'Makefile' || n.endsWith('.mk')) files[n] = text(join(OPEN, n));
// the builder takes over the plan for WEATHER, which the fork has switched off
if (BUILDER !== OPEN) files['features.mk'] = files['features.mk'].replace(/^(ENABLE_APP_WEATHER\s*\?=) 0/m, '$1 1');
// ... or left out altogether (Bandit from 1.25 on): then how the original links it
if (!files['src/module/modules.mk'].includes('/mod/weather.elf:')) {
  const all = text(join(BUILDER, 'src/module/modules.mk')).split('\n'), rule = all.filter(l => /^\$\(BUILD\)\/mod\/weather\.elf:|^MOD_OBJ_weather/.test(l));
  files['src/module/modules.mk'] += ['', 'MODULE_SRC += src/app/weather.c', 'MODULE_LIST += weather', ...rule, ''].join('\n');
}
// of the firmware's own C files only those an app is built with; the Makefile still wants the names of the others
const { planUser } = await import(join(OUT, 'userapp.js'));
const used = new Set(planUser(files, '').jobs.map(j => j.src));
for (const p of Object.keys(files)) if (p.endsWith('.c') && !used.has(p)) files[p] = '';
writeFileSync(SOURCES, JSON.stringify(files));
console.log(`${done.size} modules; sources ${(statSync(SOURCES).size / 1024).toFixed(0)} KB; built with an app: ${[...used].join(' ')}`);
