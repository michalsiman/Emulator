// Apps from an address: a GitHub repository, one of its folders or files, a built .bin, a source file, or a page that links
// to such files. The addresses are kept, so that a newer version there can be offered. Sources are built here, by the builder
// of Open UV-5R Mini's own page (web/make/, tools/builder.mjs) with the compiler that page publishes.
import { look } from './shelf.js';
import { keep, kept } from './store.js';

const COMPILER = 'https://megathelegend.github.io/Open-UV5R-Mini/toolchain/';
const MOST_FILES = 300, MOST_LINKS = 30, MOST_BYTES = 400000;
const fail = (word, detail = '') => Object.assign(new Error(word), { detail });

// what differs in the single file that opens without a server (tools/bundle.py)
const worker = () => (window.MAKE_WORKER ? new Worker(window.MAKE_WORKER) : new Worker(new URL('./make/build-worker.js', import.meta.url), { type: 'module' }));

async function get(url, options) {
  let r;
  try { r = await fetch(url, options); } catch { throw fail(navigator.onLine === false ? 'offline' : 'nocors'); }
  if (!r.ok) throw fail('nofile', r.status);
  return r;
}

// what was typed -> {git: "owner/repo/..."} or {url}
export function address(text) {
  const s = text.trim(), raw = /^(?:https?:\/\/)?raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/(?:refs\/heads\/)?([^/]+)\/([^?#]+)/i.exec(s);
  const blob = raw || /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(?:refs\/heads\/)?([^/]+)\/([^?#]+)/i.exec(s);
  if (blob) {
    const [, owner, repo, ref, path] = blob;
    if (/\.(c|cpp)$/i.test(path)) return { git: `${owner}/${repo}/blob/${ref}/${path}` };
    return { url: `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${path}` };
  }
  if (/^(?:https?:\/\/)?(?:www\.)?github\.com\/[^/]+\/[^/?#]+\/releases\/download\//i.test(s)) throw fail('nocors');     // GitHub does not let pages read these
  if (/^(?:https?:\/\/)?(?:www\.)?github\.com\/[^/]+\/[^/]/i.test(s) || /^git@github\.com:/i.test(s) || /^[A-Za-z0-9][A-Za-z0-9-]*\/[\w.-]+$/.test(s)) return { git: s };
  let u;
  try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : 'https://' + s); } catch { throw fail('badaddress'); }
  const here = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
  if (!/^https?:$/.test(u.protocol) || !(here || u.hostname.includes('.'))) throw fail('badaddress');
  if (!here) u.protocol = 'https:';             // a page over https may not read http
  return { url: u.href };
}

const version = v => typeof v === 'number' ? `${v >> 8}.${v & 255}` : v;
export const newer = (a, b) => { const [x, y] = [a, b].map(v => String(v).split('.').map(Number)); return x[0] - y[0] || (x[1] || 0) - (y[1] || 0); };

async function fromGit(git, known) {
  const { parseRepo, fetchRepo } = await import('./make/repos.js'), { entry } = await import('./make/ours.js');
  let r;
  try { r = await fetchRepo(parseRepo(git), undefined, known, MOST_FILES); } catch (e) {
    throw /limit/.test(e.message) ? fail('gitlimit') : e instanceof TypeError ? fail('offline') : /no such/.test(e.message) ? fail('nofile', 'GitHub') : /paste|works|does not work/.test(e.message) ? fail('badaddress') : e;
  }
  if (r.same) return null;
  const apps = [];
  for (const a of r.apps) {
    try {
      const x = entry(a.code, a.path);
      apps.push({ name: x.name, title: x.title, ver: version(x.ver), author: x.author, cat: x.cat, text: x.text, warn: x.warn, code: a.code });
    } catch { /* one that is not right does not stop the others */ }
  }
  return { sha: r.sha, apps };
}

const built = (bin, more = {}) => { const m = look(bin); return { name: m.name, title: m.name, author: '', cat: '', text: '', warn: '', ...more, ver: m.ver, bin }; };

async function fromSource(code, path) {
  const { entry } = await import('./make/ours.js'), x = entry(code.replace(/\r/g, ''), path);
  return { name: x.name, title: x.title, ver: version(x.ver), author: x.author, cat: x.cat, text: x.text, warn: x.warn, code: x.code };
}

// one file, whatever it is -> its apps; null: not an app. links: may it be a page whose links are looked at?
async function fromUrl(url, links = true) {
  const r = await get(url, { cache: 'no-cache' });
  if (+r.headers.get('content-length') > 5e6) throw fail('noapps');
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes[0] === 0x4D && bytes[1] === 0x4F && bytes[2] === 0x44 && bytes[3] === 0x31) return [built(bytes)];       // MOD1
  if (bytes.length > MOST_BYTES * 5 || bytes.subarray(0, 1000).includes(0)) return null;
  const text = new TextDecoder().decode(bytes), base = r.url || url;
  if (/^\s*[[{]/.test(text)) {                  // a list such as web/apps/index.json: its files are read when they are wanted
    let list;
    try { list = JSON.parse(text); } catch { return null; }
    if (!Array.isArray(list) || !links) return null;
    return list.filter(a => a && typeof a.file === 'string' && typeof a.name === 'string' && /^\d+\.\d+$/.test(a.ver))
      .map(a => ({ name: a.name, title: String(a.title || a.name), ver: a.ver, author: String(a.author || ''), cat: String(a.cat || ''), text: String(a.text || ''), warn: String(a.warn || ''), from: new URL(a.file, base).href }));
  }
  if (!/^\s*</.test(text)) return /\bUSER_APP(_RX|_FULL)?\s*\(/.test(text) ? [await fromSource(text, new URL(base).pathname)] : null;
  if (!links) return null;
  const page = new DOMParser().parseFromString(text, 'text/html');
  const all = [...new Set([...page.querySelectorAll('a[href]')].map(a => { try { return new URL(a.getAttribute('href'), base).href; } catch { return ''; } }))];
  const out = [];
  await Promise.all(all.filter(u => /\.(bin|c|cpp)$/i.test(u.replace(/[?#].*$/, ''))).slice(0, MOST_LINKS).map(async u => {
    try { const a = address(u); out.push(...(a.git ? (await fromGit(a.git)).apps : await fromUrl(a.url, false)) || []); } catch { /* not an app, or not for us to read */ }
  }));
  if (out.length) return out;
  for (const u of all.filter(x => /^https:\/\/github\.com\/[^/]+\/[^/?#]+\/?$/.test(x)).slice(0, 3)) {
    try { const g = await fromGit(u); if (g.apps.length) return g.apps; } catch (e) { if (e.message === 'gitlimit') throw e; }
  }
  return null;
}

// an address -> {address, at, sha, apps}; before: what is kept of it. Throws an Error whose message is a word of lang.js
export async function read(text, before = null) {
  const a = address(text);
  let got;
  if (a.git) got = await fromGit(a.git, before?.sha ? [before.sha] : []);
  else got = { apps: await fromUrl(a.url) || [] };
  if (!got) return { ...before, at: Date.now() };
  const apps = [...got.apps].sort((x, y) => newer(y.ver, x.ver)).filter((x, k, l) => l.findIndex(y => y.name === x.name) === k);
  if (!apps.length) throw fail('noapps');
  return { address: text.trim(), at: Date.now(), sha: got.sha || '', apps };
}

export const load = async () => { try { return await kept('sources') || []; } catch { return []; } };
export const save = list => keep('sources', list);

/* ---- building ---- */
let tools = null;
const SIZE = 20.6e6;                            // of llvm.wasm.gz, where the server does not say
async function compiler(step) {
  const file = async name => {          // kept by the page itself: 20 MB are not loaded twice
    const url = COMPILER + name;
    let box = null;
    try { box = await caches.open('compiler'); const hit = await box.match(url); if (hit) return hit; } catch { /* opened as a file */ }
    let r = await get(url);
    if (name.endsWith('.gz')) {                 // the big one: how far it is
      const all = +r.headers.get('content-length') || SIZE;
      let n = 0;
      step('getcompiler', 0);
      r = new Response(r.body.pipeThrough(new TransformStream({ transform(b, out) { n += b.length; step('getcompiler', Math.min(1, n / all)); out.enqueue(b); } })));
    }
    if (box) try { await box.put(url, r.clone()); } catch { /* no room */ }
    return r;
  };
  const [gz, inc, rt] = await Promise.all([file('llvm.wasm.gz'), file('clang-include.json'), file('libclang_rt.builtins.a')]);
  const wasm = new Response(gz.body.pipeThrough(new DecompressionStream('gzip')));
  return { module: await WebAssembly.compile(await wasm.arrayBuffer()), clangInclude: await inc.json(), rt: new Uint8Array(await rt.arrayBuffer()) };
}

async function build(code, files, step) {
  const [{ buildUser }, { sourcesOf }, { BUILTINS, SDK_LIBS }, { layoutOf }] = await Promise.all(['userapp', 'appfiles', 'plan', 'patch'].map(n => MODULES[n]()));
  tools ??= compiler(step);
  let tc;
  try { tc = await tools; } catch (e) { tools = null; throw e; }
  step('building');
  const w = worker(), waiting = new Map(), log = [];
  let next = 1, up, down;
  const ready = new Promise((ok, no) => { up = ok; down = no; });
  w.onmessage = e => { if (e.data.type === 'ready') up(); else { waiting.get(e.data.id)?.(e.data); waiting.delete(e.data.id); } };
  w.onerror = e => { down(fail('notbuilt', e.message)); for (const f of waiting.values()) f({ code: 1, log: [e.message] }); };
  const call = (type, m) => new Promise(ok => { waiting.set(next, ok); w.postMessage({ type, id: next++, ...m }); });
  try {
    const libs = Object.fromEntries(SDK_LIBS.map(l => [l, '']));     // an app is not linked with them
    w.postMessage({ type: 'init', module: tc.module, clangInclude: tc.clangInclude, files: { ...files, ...sourcesOf(code), ...libs, [BUILTINS]: tc.rt } });
    await ready;
    const L = layoutOf(+/#define MAP_LAYOUT\s+(\d+)u/.exec(files['src/module/map.h'])[1]);
    const shelf = { run: L.run, len: 0x4000, free: 255, of: 255, max: 64, big: L.big, blen: 0xC000 };
    return (await buildUser({ files, code, have: { mods: [], ext: [], all: [], shelf }, log: l => log.push(l), compile: job => call('compile', { job }), link: (plan, objs) => call('link', { plan, objs }) })).data;
  } catch (e) {
    if (e.needs) throw fail('needsnewer');
    const wrong = log.filter(l => /error/i.test(l)).slice(0, 3).join('\n');
    throw e.message === 'notbuilt' ? e : fail('notbuilt', wrong || e.message);
  } finally { w.terminate(); }
}
const MODULES = { userapp: () => import('./make/userapp.js'), appfiles: () => import('./make/appfiles.js'), plan: () => import('./make/plan.js'), patch: () => import('./make/patch.js') };

// the image of an app of read(). files: reads the sources of the firmware (make/src.json); step(word, part): what is done now,
// a word of lang.js, and how much of it, 0 to 1, when that is known
export async function image(app, files, step = () => {}) {
  if (app.bin) return app.bin;
  if (app.from) return new Uint8Array(await (await get(app.from, { cache: 'no-cache' })).arrayBuffer());
  step('building');
  return build(app.code, await files(), step);
}
