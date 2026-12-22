// The page's languages: each has every word, the browser's language is taken by itself, a choice is kept, and nothing in
// the panel is wider than it. Pictures go into build/.
//   node tests/lang_test.cjs      (needs Playwright)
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
const check = (what, ok) => { if (!ok) console.log('FAIL  ' + what); bad += !ok; };

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const { T, best } = await import('../web/lang.js'), keys = Object.keys(T.en).sort().join();
  for (const [id, words] of Object.entries(T)) {
    check(`${id}: the same words as English`, Object.keys(words).sort().join() === keys && Object.values(words).every(w => w.trim()));
    if (id !== 'en') check(`${id}: translated`, Object.keys(T.en).filter(k => words[k] === T.en[k]).length < 8);
  }
  check('Slovak, Portuguese, Chinese, an unknown one', best(['sk-SK']) === 'cs' && best(['pt-PT']) === 'pt-BR' && best(['zh-TW']) === 'zh' && best(['fi', 'sv']) === 'sv' && best(['fi']) === 'en');
  check('Montenegrin, Serbian, Bosnian', best(['sr-ME']) === 'cnr' && best(['sr-Latn-ME']) === 'cnr' && best(['cnr']) === 'cnr' && best(['sr-RS']) === 'sr' && best(['sr']) === 'sr' && best(['bs']) === 'hr');
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch();
  await Promise.all(Object.keys(T).map(async id => {
    const c = await browser.newContext({ locale: { en: 'en-GB', cs: 'cs-CZ', zh: 'zh-CN', cnr: 'sr-ME' }[id] || id, viewport: { width: 1280, height: 800 } }), p = await c.newPage();
    p.on('pageerror', e => check(`${id}: ${e.message}`, false));
    await p.goto(url);
    await p.waitForFunction(() => window.emulator && window.emulator.ms > 1000, null, { timeout: 40000 });
    check(`${id} by itself`, await p.evaluate(() => document.documentElement.lang) === id && (await p.textContent('legend[data-t=air]')) === T[id].air);
    await p.click('#applist button');
    await p.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
    const wide = await p.evaluate(() => { const b = document.getElementById('panel'); return b.scrollWidth > b.clientWidth ? 'the panel' : [...b.querySelectorAll('button, select, label')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.id || e.textContent).join(); });
    check(`${id}: too wide: ${wide}`, !wide);
    await p.screenshot({ path: `${out}/lang-${id}.png` });
    await p.setViewportSize({ width: 1920, height: 950 });
    const two = await p.evaluate(() => { const b = document.getElementById('panel'); return b.scrollWidth > b.clientWidth ? 'the panel' : [...b.querySelectorAll('button, select, label, header')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.id || e.textContent).join(); });
    check(`${id}: too wide in two columns: ${two}`, !two);
    await p.screenshot({ path: `${out}/lang2-${id}.png` });
    await c.close();
  }));
  const p = await browser.newPage({ locale: 'cs-CZ' });
  await p.goto(url);
  await p.selectOption('#lang', 'ja');
  await p.reload();
  check('a choice is kept', (await p.textContent('legend[data-t=air]')) === T.ja.air);
  await p.selectOption('#lang', 'auto');
  check('and given back', (await p.textContent('legend[data-t=air]')) === T.cs.air);
  await browser.close();
  server.close();
  console.log(bad ? bad + ' FAILED' : `ok    ${Object.keys(T).length} languages`);
  process.exit(bad ? 1 : 0);
})();
