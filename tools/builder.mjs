// What the page needs to build an app from its source, into web/make/: the builder of Open UV-5R Mini's own page (its
// web/lib, unchanged) and the headers of the same version as the firmware in web/fw.
//   node tools/builder.mjs --open ../Open-UV5R-Mini
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const OPEN = resolve(process.argv[process.argv.indexOf('--open') + 1] || '../Open-UV5R-Mini'), OUT = resolve(import.meta.dirname, '../web/make');
mkdirSync(OUT, { recursive: true });
const want = ['userapp.js', 'ours.js', 'repos.js', 'build-worker.js'], done = new Set();
while (want.length) {                           // these and what they import
  const n = want.pop();
  if (done.has(n)) continue;
  done.add(n);
  copyFileSync(join(OPEN, 'web/lib', n), join(OUT, n));
  for (const m of readFileSync(join(OPEN, 'web/lib', n), 'utf8').matchAll(/from '\.\/([\w-]+\.js)'/g)) want.push(m[1]);
}
const text = f => readFileSync(f, 'utf8').replace(/\r/g, ''), files = {};
const walk = d => { for (const n of readdirSync(join(OPEN, d))) { const p = `${d}/${n}`; if (statSync(join(OPEN, p)).isDirectory()) walk(p); else if (/\.(c|h|S|s|ld|inc|mk)$/.test(n)) files[p] = text(join(OPEN, p)); } };
walk('src');
for (const n of readdirSync(OPEN)) if (n === 'Makefile' || n.endsWith('.mk')) files[n] = text(join(OPEN, n));
// of the firmware's own C files only those an app is built with; the Makefile still wants the names of the others
const { planUser } = await import(join(OUT, 'userapp.js'));
const used = new Set(planUser(files, '').jobs.map(j => j.src));
for (const p of Object.keys(files)) if (p.endsWith('.c') && !used.has(p)) files[p] = '';
writeFileSync(join(OUT, 'src.json'), JSON.stringify(files));
console.log(`${done.size} modules; sources ${(statSync(join(OUT, 'src.json')).size / 1024).toFixed(0)} KB; built with an app: ${[...used].join(' ')}`);
