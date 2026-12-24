// Apps from an address: a repository on GitHub (one app, several), a file, a page with links, what can't be read; a newer
// version there; and the same in the single file. GitHub is played here; the compiler is the real one, from
// build/compiler/ if it is there, else from the network.
//   node tests/sources_test.cjs      (needs Playwright; python3 tools/bundle.py first)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const root = path.join(__dirname, '..', 'web'), out = path.join(__dirname, '..', 'build');
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => {
  const u = q.url.replace(/\?.*/, ''), f = path.join(root, path.normalize(u === '/' ? '/index.html' : u));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] || 'application/octet-stream' });
  r.end(fs.readFileSync(f));
});
const closed = http.createServer((q, r) => r.end('x'));                     // no permission for other pages
let bad = 0;
const check = (what, ok) => { console.log((ok ? 'ok    ' : 'FAIL  ') + what); bad += !ok; };

const app = (name, ver, word) => `// ${name}: says ${word}.
#include "app/userapp.h"
#define APP_VERSION "${ver}"
static void enter(void) { }
static void leave(void) { }
static AppsResult_t key(KEY_Code_t k) { (void)k; return k == KEY_ACT_EXIT ? APPS_EXIT : APPS_STAY; }
static AppsResult_t tick(bool full) { if (full) { Clear("${name}", ""); Print(5, "${word}", COLOR_TEXT); } return APPS_STAY; }
USER_APP("${name}", enter, key, tick, leave, "TEST");
`;
const repo = { 'some/one': { 'one.c': app('ONE TEST', '1.0', 'FIRST') }, 'some/two': { 'a/two.c': app('TWO TEST', '1.0', 'TWO'), 'b/three.c': app('THREE TEST', '1.0', 'THREE'), 'lib.c': 'int x;' }, 'some/bad': { 'bad.c': app('BAD TEST', '1.0', 'X').replace('(void)k;', 'nonsense;') }, 'some/empty': { 'readme.md': 'x' } };
let sha = 1;
const cors = { 'access-control-allow-origin': '*' };

async function world(context) {
  await context.route('https://api.github.com/**', r => {
    const [, name, what] = /repos\/([^/]+\/[^/]+)\/(commits|git\/trees)/.exec(r.request().url()) || [], files = repo[name];
    if (!files) return r.fulfill({ status: 404, headers: cors, json: {} });
    return r.fulfill({ headers: cors, json: what === 'commits' ? { sha: 'sha' + sha, commit: { committer: { date: '2026-12-24T00:00:00Z' } } }
      : { tree: Object.entries(files).map(([p, t]) => ({ type: 'blob', mode: '100644', path: p, size: t.length })) } });
  });
  await context.route('https://raw.githubusercontent.com/**', r => {
    const [, name, p] = /com\/([^/]+\/[^/]+)\/[^/]+\/(.*)$/.exec(r.request().url()), t = repo[name]?.[p];
    return t ? r.fulfill({ headers: cors, contentType: 'text/plain', body: t }) : r.fulfill({ status: 404, headers: cors, body: '' });
  });
  await context.route('https://apps.example/**', r => {
    const u = new URL(r.request().url()).pathname;
    if (u === '/list') return r.fulfill({ headers: cors, contentType: 'text/html', body: '<html><a href="/">home</a><a href="files/calc.bin">CALC</a><a href="files/dodge.bin?x=1">DODGE</a></html>' });
    const f = path.join(root, 'apps', path.basename(u));
    return /\.bin$/.test(u) && fs.existsSync(f) ? r.fulfill({ headers: cors, contentType: 'application/octet-stream', body: fs.readFileSync(f) }) : r.fulfill({ headers: cors, contentType: 'text/html', body: '<html><p>nothing</p></html>' });
  });
  await context.route('https://megathelegend.github.io/**/toolchain/*', r => {
    const f = path.join(out, 'compiler', path.basename(r.request().url()));
    return fs.existsSync(f) ? r.fulfill({ headers: cors, contentType: 'application/octet-stream', body: fs.readFileSync(f) }) : r.continue();
  });
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  await new Promise(r => closed.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch(), context = await browser.newContext({ viewport: { width: 1500, height: 950 }, locale: 'cs-CZ' });
  await context.addInitScript(() => { try { localStorage.setItem('emulator.guide', 'seen'); } catch { /* about:blank */ } });
  await world(context);
  const open = async url => {
    const p = await context.newPage();
    p.on('pageerror', e => check('error in the page: ' + e.message, false));
    p.on('dialog', d => d.accept());
    await p.goto(url);
    await p.waitForFunction(() => window.emulator && window.emulator.ms > 2500, null, { timeout: 30000 });
    p.settled = async () => { await p.waitForTimeout(50); await p.waitForFunction(() => !document.getElementById('urladd').disabled, null, { timeout: 60000 }); return p.textContent('#appnote'); };
    p.add = async a => { await p.fill('#url', a); await p.click('#urladd'); return p.settled(); };
    p.screen = async () => { await p.waitForTimeout(400); return p.evaluate(() => window.emulator.ask('!screen').join('\n') + window.emulator.ask('!state').join(' ')); };
    return p;
  };
  const url = `http://127.0.0.1:${server.address().port}/`;
  let p = await open(url);
  check('no list of addresses yet', !(await p.isVisible('#sources')) && !(await p.isVisible('#check')));

  // the first time: what is done now stands over the radio, with the part of the compiler that is here
  await p.evaluate(() => { window.told = []; const box = document.getElementById('doing'); new MutationObserver(() => { if (!box.hidden) window.told.push(box.innerText.replace(/\s+/g, ' ')); }).observe(box, { subtree: true, childList: true, attributes: true, characterData: true }); });
  let said = await p.add('https://github.com/some/one');
  const told = await p.evaluate(() => window.told);
  check(`told while it waits: ${[...new Set(told.map(x => x.replace(/\d+/, 'N')))].join(' | ')}`, told.some(x => /Stahuji překladač.* \d+ %.*Počkejte/.test(x)) && told.some(x => /Překládám aplikaci….*Počkejte/.test(x)) && !(await p.isVisible('#doing')));
  check('a repository with one app: built, put in, opened: ' + said, /ONE TEST/.test(said) && /FIRST/.test(await p.screen()));
  check('the address is kept', (await p.textContent('#sources')).startsWith('some/one'));
  await p.locator('#apps').screenshot({ path: out + '/sources.png' });
  await p.click('#check');
  check('looked again: ' + (said = await p.settled()), said === 'Všechno je aktuální.');

  repo['some/one']['one.c'] = app('ONE TEST', '1.10', 'SECOND');
  sha++;
  await p.click('#check');
  check('a newer one there: ' + (said = await p.settled()), /ONE TEST/.test(said) && await p.textContent('#updateall') === 'Aktualizovat (1)' && await p.locator('#applist .new').count() === 1);
  check('from which to which: ' + await p.textContent('#appver'), /1\.0 → 1\.10/.test(await p.textContent('#appver')));
  await p.locator('#apps').screenshot({ path: out + '/sources-new.png' });
  await p.click('#updateall');
  said = await p.settled();
  await p.click('#appopen');
  await p.settled();
  check('updated: ' + said, /1\.10/.test(said) && /SECOND/.test(await p.screen()) && !(await p.isVisible('#updateall')));

  said = await p.add('some/two');
  check('several: they are in the list, none is put in by itself: ' + said, /2/.test(said) && await p.locator('#applist button:has-text("THREE TEST")').count() === 1 && await p.locator('#applist .in').count() === 1);
  said = await p.add('https://github.com/some/two/blob/main/b/three.c');
  check('one file of them: ' + said, /THREE TEST/.test(said) && /THREE/.test(await p.screen()));
  said = await p.add('apps.example/files/calc.bin');
  check('a long address leaves room for its button', await p.evaluate(() => { const f = document.getElementById('apps').getBoundingClientRect(); return [...document.querySelectorAll('#sources button')].every(b => b.getBoundingClientRect().right < f.right); }));
  check('a built file: ' + said, /CALC/.test(said));
  said = await p.add('https://apps.example/list');
  check('a page with links to two: ' + said, /2/.test(said));
  for (const [a, want] of [[`http://127.0.0.1:${closed.address().port}/x.bin`, /nedovoluje/], ['https://apps.example/none', /žádná aplikace/], ['some/empty', /žádná aplikace/], ['some/missing', /nic není/], ['nonsense', /není adresa/], ['some/bad', /nepodařilo přeložit[^]*nonsense/]]) {
    said = await p.add(a);
    check(`${a}: ${said.replace(/\s+/g, ' ').slice(0, 130)}`, want.test(said));
  }
  check('the radio still runs', await p.evaluate(() => window.emulator.state) === 'on');
  const n = await p.locator('#sources li').count();
  await p.waitForTimeout(1200);
  await p.goto(url + '?add=some/one');
  await p.waitForFunction(() => window.emulator && window.emulator.ms > 2500);
  check(`${n} addresses are there after a reload, and ?add= fills in the box`, n > 4 && await p.locator('#sources li').count() === n && await p.inputValue('#url') === 'some/one');
  await p.click('#sources li button');
  check('one is forgotten', await p.locator('#sources li').count() === n - 1);
  await p.close();

  p = await open('file://' + path.join(out, 'emulator.html'));
  said = await p.add('some/one');
  check('the single file does it too: ' + said, /ONE TEST/.test(said) && /SECOND/.test(await p.screen()));
  await browser.close();
  server.close();
  closed.close();
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
