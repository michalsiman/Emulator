// The other firmwares. SQ3A Edition: chosen on the page, with its own memory and apps; its Polish menu; an app built from
// source for it; an app built for Open UV-5R Mini is not taken; both survive a reload. Bandit: the same in short. The others: they run
// and open an app. Pictures go into build/.
//   node tests/fork_test.cjs      (needs Playwright; the compiler from build/compiler/ if it is there, else from the network)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const root = path.join(__dirname, '..', 'web'), out = path.join(__dirname, '..', 'build');
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => {
  const f = path.join(root, path.normalize(q.url === '/' ? '/index.html' : q.url));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] || 'application/octet-stream' });
  r.end(fs.readFileSync(f));
});
let bad = 0;
const check = (what, ok) => { console.log((ok ? 'ok    ' : 'FAIL  ') + what); bad += !ok; };
const cors = { 'access-control-allow-origin': '*' };
const code = `#include "app/userapp.h"
#include "ui/lang.h"
#define APP_VERSION "1.0"
static void enter(void) { }
static void leave(void) { }
static AppsResult_t key(KEY_Code_t k) { return k == KEY_ACT_EXIT ? APPS_EXIT : APPS_STAY; }
static AppsResult_t tick(bool full) { if (full) { Clear("FORK TEST", ""); Print(5, UI_AppName("SNAKE"), COLOR_TEXT); } return APPS_STAY; }
USER_APP("FORK TEST", enter, key, tick, leave, "TEST");
`;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch(), context = await browser.newContext({ viewport: { width: 1500, height: 950 }, locale: 'cs-CZ' }), errors = [];
  await context.addInitScript(() => localStorage.setItem('emulator.guide', 'seen'));
  await context.route('https://apps.example/**', r => {
    const n = path.basename(new URL(r.request().url()).pathname);
    return r.fulfill({ headers: cors, contentType: n.endsWith('.c') ? 'text/plain' : 'application/octet-stream', body: n === 'plain.c' ? code.replace('UI_AppName("SNAKE")', '"PLAIN"').replace('#include "ui/lang.h"\n', '') : n.endsWith('.c') ? code : fs.readFileSync(path.join(root, 'apps', n)) });
  });
  await context.route('https://megathelegend.github.io/**/toolchain/*', r => {
    const f = path.join(out, 'compiler', path.basename(r.request().url()));
    return fs.existsSync(f) ? r.fulfill({ headers: cors, contentType: 'application/octet-stream', body: fs.readFileSync(f) }) : r.continue();
  });
  const p = await context.newPage();
  p.on('pageerror', e => errors.push(e.message));
  const started = () => p.waitForFunction(() => window.emulator && window.emulator.ms > 3500 && !document.getElementById('which').disabled, null, { timeout: 30000 });
  const screen = () => p.evaluate(() => (window.emulator.ask('!screen') || []).join('\n'));
  const NAME = { open: /^Firmware v1/, sq3a: /^SQ3A Edition v\d/, bandit: /^Bandit \d/, hacked: /^Hacked Edition \d/, ditos: /^DitOS 20/, simple: /^Chicago simple 20/ };
  const to = async kind => { await p.selectOption('#which', kind); await p.waitForFunction(r => new RegExp(r).test(document.getElementById('fw').textContent) && !document.getElementById('which').disabled, NAME[kind].source, { timeout: 30000 }); };
  const type = s => p.evaluate(s => { for (const c of s) window.emulator.press([16, 9, 10, 11, 13, 14, 15, 17, 18, 19][+c]); window.emulator.pass(1500); }, s);
  const add = async address => {
    await p.fill('#url', address);
    await p.click('#urladd');
    await p.waitForFunction(() => !document.getElementById('urladd').disabled && !document.getElementById('appnote').hidden, null, { timeout: 90000 });
    return p.textContent('#appnote');
  };
  await p.goto(`http://127.0.0.1:${server.address().port}/`);
  await started();
  await p.waitForFunction(() => [...document.getElementById('which').options].every(o => /\d/.test(o.textContent.replace('UV-5R', '').replace('SQ3A', ''))));
  const list = await p.locator('#which option').allTextContents();
  check('the list says the versions: ' + list.join(', '), /^Open UV-5R Mini v\d/.test(list[0]) && /^DitOS \d+\. \d+\. \d{4}$/.test(list.find(x => /DitOS/.test(x))));
  await type('145650');
  await to('sq3a');
  check('SQ3A Edition runs: ' + await p.textContent('#fw'), /^SQ3A Edition v\d/.test(await p.textContent('#fw')) && /kosonowski\/Open-UV5R-Mini-SQ3A\/commit/.test(await p.getAttribute('#fw', 'href')));
  check('its language is in its own menu', !(await p.isVisible('#lcdline')));
  check('it does not have what the other one was set to', !/1 4 5 \. 6 5/.test(await screen()) && await p.locator('#applist .in').count() === 0);
  await type('145350');
  await p.fill('#find', 'snake');
  await p.click('#applist button');
  await p.click('#appopen');
  await p.waitForFunction(() => /app SNAKE/.test((window.emulator.ask('!state') || []).join()), null, { timeout: 20000 });
  check('one of its apps opens', true);
  await p.fill('#find', '');
  await p.screenshot({ path: out + '/fork.png' });
  const said = await add('https://apps.example/calc.bin');
  check('an app built for the other firmware is not taken: ' + said, /jiný firmware/.test(said));
  const built = await add('https://apps.example/fork.c');
  check('an app from source is built for this one, with a function only it has: ' + built, /FORK TEST/.test(built) && /SNAKE/.test(await screen()));
  // MENU, 9 SYSTEM, 18 LANGUAGE, the other one, MENU
  await p.evaluate(() => { const e = window.emulator, k = c => e.press(c); e.home(); k(5); k(19); e.pass(1500); k(9); k(18); e.pass(1500); k(5); k(7); k(5); e.pass(800); e.home(); k(5); e.pass(500); });
  const menu = await screen();
  await p.waitForTimeout(200);
  await p.screenshot({ path: out + '/fork-polish.png' });
  check('its menu in Polish', /APLIKACJE/.test(menu));
  check('an app is found by its Polish name', await p.evaluate(() => window.emulator.openApp('SNAKE') && /app SNAKE/.test(window.emulator.ask('!state').join())));
  await p.evaluate(() => { window.emulator.home(); });
  await p.waitForTimeout(1200);
  await p.reload();
  await started();
  check('after a reload it is there again, as it was', await p.inputValue('#which') === 'sq3a' && /1 4 5 \. 3 5/.test(await screen()) && await p.locator('#applist .in').count() >= 1);
  await to('open');
  check('back in Open UV-5R Mini: ' + await p.textContent('#fw'), /1 4 5 \. 6 5/.test(await screen()) && await p.locator('#applist .in').count() === 0 && await p.isVisible('#lcdline'));
  await to('bandit');
  check('Bandit runs, as new: ' + await p.textContent('#fw'), /145\.500/.test(await screen()) && /cvhviz\/Open-UV5R-Mini\/commit/.test(await p.getAttribute('#fw', 'href')) && !(await p.isVisible('#lcdline')));
  await p.screenshot({ path: out + '/bandit.png' });
  await p.fill('#find', 'snake');
  await p.click('#applist button');
  await p.click('#appopen');
  await p.waitForFunction(() => /app SNAKE/.test((window.emulator.ask('!state') || []).join()), null, { timeout: 20000 });
  check('one of its apps opens', true);
  const other = await add('https://apps.example/calc.bin'), again = await add('https://apps.example/plain.c');
  check('an app from source is built for it, one for another firmware is not taken', /jiný firmware/.test(other) && /FORK TEST/.test(again) && /PLAIN/.test(await screen()));
  await p.evaluate(() => { window.emulator.home(); });
  await type('146550');
  await p.waitForTimeout(1200);
  await p.reload();
  await started();
  check('after a reload it is as it was', await p.inputValue('#which') === 'bandit' && /146\.550/.test(await screen()));
  for (const kind of ['hacked', 'ditos', 'simple']) {
    await to(kind);
    const fresh = await p.locator('#applist .in').count() === 0;
    await p.fill('#find', 'snake');
    await p.click('#applist button');
    await p.click('#appopen');
    await p.waitForFunction(() => /app SNAKE/.test((window.emulator.ask('!state') || []).join()), null, { timeout: 20000 });
    await p.evaluate(() => { window.emulator.home(); });
    await p.waitForTimeout(150);
    await p.screenshot({ path: `${out}/${kind}.png` });
    check('it runs, as new, and opens an app: ' + await p.textContent('#fw'), fresh);
  }
  await to('sq3a');
  check('and SQ3A Edition still has its own', /1 4 5 \. 3 5/.test(await screen()));
  check('no errors in the page' + (errors.length ? ': ' + errors.join('; ') : ''), !errors.length);
  await browser.close();
  server.close();
  process.exit(bad ? 1 : 0);
})();
