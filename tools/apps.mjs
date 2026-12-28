// Builds mini apps for the emulator: every app folder with a manifest.json, with the native pi32v2-llvm release, into
// web/apps/ (the images and index.json).
//   node tools/apps.mjs --apps ../UV-5R-Mini-Apps[,../another] --open ../Open-UV5R-Mini --llvm ../pi32v2-llvm [--jobs 4] [--out web/apps] [--skip a,b] [--older DIR] [name ...]
// --older: the apps in this folder are taken from it, also when another folder has a newer version
// Several folders of apps: of an app that is in more than one, the newest; of the same version, the first folder's.
// The page's own builder of Open UV-5R Mini (web/lib/userapp.js) says how; this only runs the tools it asks for, as
// kiss_tnc/tests/nbuild.mjs of UV-5R-Mini-Apps does.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const args = process.argv.slice(2), o = { apps: '../UV-5R-Mini-Apps', open: '../Open-UV5R-Mini', llvm: '../pi32v2-llvm', jobs: '4', out: join(import.meta.dirname, '../web/apps'), skip: '', older: '' }, only = [];
while (args.length) { const a = args.shift(); if (a.startsWith('--')) o[a.slice(2)] = args.shift(); else only.push(a); }
const OPEN = resolve(o.open), LLVM = resolve(o.llvm), APPS = o.apps.split(',').map(d => resolve(d)), OUT = resolve(o.out), SKIP = o.skip.split(','), OLDER = o.older && resolve(o.older);
const lib = n => import(join(OPEN, 'web/lib', n));
const { buildUser } = await lib('userapp.js'), { sourcesOf } = await lib('appfiles.js'), { SDK_LIBS } = await lib('plan.js'), { layoutOf } = await lib('patch.js'), { codeOf, entry } = await lib('ours.js');

const text = f => readFileSync(f, 'utf8').replace(/\r/g, '');
const files = {};
const walk = d => { for (const n of readdirSync(join(OPEN, d))) { const p = `${d}/${n}`; if (statSync(join(OPEN, p)).isDirectory()) walk(p); else if (/\.(c|h|S|s|ld|inc|mk)$/.test(n)) files[p] = text(join(OPEN, p)); } };
walk('src');
for (const n of readdirSync(OPEN)) if (n === 'Makefile' || n.endsWith('.mk')) files[n] = text(join(OPEN, n));
const L = layoutOf(+/#define MAP_LAYOUT\s+(\d+)u/.exec(files['src/module/map.h'])[1]);

function tool(work, name, list) {
  const fix = a => a.startsWith('/tc/') ? join(LLVM, a.slice(4)) : a.startsWith('/') ? join(work, a) : a;
  return new Promise(done => {
    const p = spawn(join(LLVM, 'bin', name), list.map(fix), { cwd: work });
    let log = '';
    p.stdout.on('data', d => log += d);
    p.stderr.on('data', d => log += d);
    p.on('close', code => done({ code, log: log.split('\n').filter(Boolean) }));
  });
}

async function build(code) {
  const work = mkdtempSync(join(tmpdir(), 'app-'));
  const put = (p, d) => { mkdirSync(dirname(join(work, p)), { recursive: true }); writeFileSync(join(work, p), d); };
  for (const [p, d] of Object.entries({ ...files, ...sourcesOf(code) })) put(p, d);
  for (const l of SDK_LIBS) put(l, '');
  const compile = async job => {
    mkdirSync(join(work, dirname(job.obj)), { recursive: true });
    const r = await tool(work, 'clang', ['-fno-color-diagnostics', ...job.args]);
    return { ...r, obj: r.code ? null : readFileSync(join(work, job.obj)) };
  };
  const link = async (plan, objs) => {
    for (const [p, d] of Object.entries(objs)) put(p, d);
    const log = [];
    for (const st of plan.after) {
      const at = st.args.indexOf('-o'), to = at >= 0 ? st.args[at + 1] : st.args.at(-1);
      mkdirSync(dirname(join(work, to)), { recursive: true });
      const r = await tool(work, st.tool, st.args);
      log.push(...r.log);
      if (r.code) return { code: r.code, log };
    }
    return { code: 0, log, bin: readFileSync(join(work, plan.output)), ...(plan.elf ? { elf: readFileSync(join(work, plan.elf)) } : {}) };
  };
  const log = [];
  try {
    const shelf = { run: L.run, len: 0x4000, free: 255, of: 255, max: 64, big: L.big, blen: 0xC000 };
    return await buildUser({ files, code, have: { mods: [], ext: [], all: [], shelf }, log: l => log.push(l), compile, link });
  } catch (e) {
    throw new Error([e.message, ...log].join('\n    '));
  } finally {
    rmSync(work, { recursive: true, force: true });     // the folder made above
  }
}

mkdirSync(OUT, { recursive: true });
const found = new Map(), manifest = d => JSON.parse(text(join(d, 'manifest.json')));
const number = d => { const [a, b = 0] = String(manifest(d).version).split('.').map(Number); return a * 256 + b; };
for (const dir of APPS) for (const n of readdirSync(dir)) {
  const old = OLDER && join(OLDER, n), d = old && existsSync(old) ? old : join(dir, n);
  if (existsSync(join(d, 'manifest.json')) && !SKIP.includes(n) && (!only.length || only.includes(n)) && (!found.has(n) || number(d) > number(found.get(n)))) found.set(n, d);
}
const names = [...found.keys()];
const list = [], bad = [];
await Promise.all(Array.from({ length: +o.jobs }, async () => {
  for (let n; (n = names.shift());) {
    try {
      const m = manifest(found.get(n)), src = m.sources || [m.source];
      const code = codeOf(m.sources ? { manifest: m, files: src.map(f => ({ name: f, text: text(join(found.get(n), f)) })) } : { manifest: m, code: text(join(found.get(n), m.source)) });
      const b = await build(code), e = entry(code, `${n}/${src[0]}`);
      writeFileSync(join(OUT, n + '.bin'), b.data);
      list.push({ file: n + '.bin', name: b.name, title: e.title, ver: `${e.ver >> 8}.${e.ver & 255}`, author: e.author, cat: e.cat, text: e.text, warn: e.warn, size: b.data.length });
    } catch (e) { bad.push(n + ': ' + e.message); }
  }
}));
list.sort((a, b) => a.title.localeCompare(b.title));
if (!only.length) writeFileSync(join(OUT, 'index.json'), JSON.stringify(list, null, 1) + '\n');
// which commits they are from, for the trial builds (.github/workflows/firmware.yml)
const git = (d, ...w) => spawnSync('git', ['-C', d, ...w], { encoding: 'utf8' }).stdout.trim();
const from = Object.fromEntries(APPS.filter(d => existsSync(join(d, '.git'))).map(d => [git(d, 'remote', 'get-url', 'origin').replace(/^.*github\.com\/|\.git$/g, '').toLowerCase(), git(d, 'rev-parse', 'HEAD')]));
if (!only.length) writeFileSync(join(OUT, 'from.json'), JSON.stringify(from, null, 1) + '\n');
for (const b of bad) console.log('NOT BUILT ' + b);
console.log(`${list.length} apps, ${(list.reduce((s, a) => s + a.size, 0) / 1024).toFixed(0)} KB; ${bad.length} not built`);
if (bad.length) process.exitCode = 1;
