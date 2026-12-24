// The guide: by itself on the first visit and only then, each step in view with its light in every language, on a desk
// and on a phone; the radio works under it. Pictures go into build/.
//   node tests/guide_test.cjs      (needs Playwright)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const root = path.join(__dirname, '..', 'web'), out = path.join(__dirname, '..', 'build');
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' };
const server = http.createServer((q, r) => {
  const f = path.join(root, path.normalize(q.url === '/' ? '/index.html' : q.url));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] || 'application/octet-stream' });
  r.end(fs.readFileSync(f));
});
let bad = 0;
const check = (what, ok) => { console.log((ok ? 'ok    ' : 'FAIL  ') + what); bad += !ok; };

async function tour(browser, url, name, view, langs) {
  const { T } = await import('../web/lang.js'), { STEPS } = await import('../web/guide.js');
  const p = await browser.newPage({ viewport: view, locale: 'cs-CZ', reducedMotion: 'reduce' });
  p.on('pageerror', e => check(`${name}: ${e.message}`, false));
  await p.goto(url);
  await p.waitForSelector('#guide:not([hidden])', { timeout: 20000 });
  check(`${name}: it opens by itself on the first visit`, (await p.textContent('#guidehead')) === T.cs.welcome);
  const wrong = [];
  for (const id of langs) {
    await p.selectOption('#lang', id, { force: true });
    for (let n = 0; n < STEPS.length; n++) {
      if ((await p.textContent('#guide [data-g=text]')) !== T[id][STEPS[n][1]] + (STEPS[n][1] === 'g4' ? ' ' + T[id].g4url : '')) wrong.push(`${id} ${n}: text`);
      await p.waitForTimeout(90);
      const at = await p.evaluate(() => { const c = document.getElementById('guide'), a = c.getBoundingClientRect(), r = document.getElementById('ring').getBoundingClientRect();
        return { in: a.left >= 0 && a.top >= 0 && a.right <= innerWidth && a.bottom <= innerHeight && c.scrollWidth <= c.clientWidth, lit: Math.min(innerHeight, r.bottom) - Math.max(0, r.top), free: a.top - Math.max(0, r.top), over: a.left < r.right && a.right > r.left }; });
      if (!at.in) wrong.push(`${id} ${n}: the card is not all in view`);
      if (n && (at.lit < 40 || (at.over && at.free < 40))) wrong.push(`${id} ${n}: what is lit cannot be seen`);
      if (id === langs[0]) await p.screenshot({ path: `${out}/guide-${name}-${n}.png` });
      if (n === 1 && id === langs[0]) {
        await p.keyboard.press('ArrowUp');
        await p.click('#keys button:text-is("MENU")', { delay: 80 });
        await p.waitForTimeout(300);
        check(`${name}: the radio works under it`, (await p.evaluate(() => (window.emulator.ask('!state') || []).join())).includes('screen MENU'));
      }
      if (n < STEPS.length - 1) await p.click('#guide [data-g=next]');
    }
    await p.click('#guide [data-g=next]');
    if (await p.isVisible('#guide')) wrong.push(id + ': it does not end');
    await p.click('#help');
  }
  check(`${name}: ${langs.length} languages, ${STEPS.length} steps ${wrong.join('; ')}`, !wrong.length);
  await p.click('#guide [data-g=next]');
  await p.click('#guide [data-g=prev]');
  await p.click('#guide [data-g=skip]');
  check(`${name}: back, and skipped`, !(await p.isVisible('#guide')) && !(await p.isVisible('#ring')));
  await p.reload();
  await p.waitForFunction(() => window.emulator && window.emulator.ms > 1000);
  check(`${name}: not again on the next visit`, !(await p.isVisible('#guide')));
  await p.close();
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch(), url = `http://127.0.0.1:${server.address().port}/`, all = Object.keys((await import('../web/lang.js')).T);
  const order = ['cs', ...all.filter(x => x !== 'cs')];
  await Promise.all([tour(browser, url, 'desk', { width: 1280, height: 800 }, order), tour(browser, url, 'phone', { width: 390, height: 844 }, order)]);
  await browser.close();
  server.close();
  process.exit(bad ? 1 : 0);
})();
