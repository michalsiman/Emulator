// The page in Chromium: loads, takes the mouse and the keyboard, shows a caption. Pictures go into build/.
//   node tests/page_test.cjs      (needs Playwright)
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

(async () => {
  fs.mkdirSync(out, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];
  const open = async (size, locale) => {
    const p = await browser.newPage({ viewport: size, deviceScaleFactor: 2, locale });
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => m.type() === 'error' && !/favicon/.test(m.location().url) && errors.push(m.text()));
    await p.goto(url);
    await p.waitForFunction(() => window.emulator && window.emulator.ms > 3500, null, { timeout: 20000 });
    return p;
  };
  const p = await open({ width: 1280, height: 800 }, 'cs-CZ');
  const lcd = () => p.evaluate(() => document.getElementById('lcd').toDataURL());
  const key = async k => { await p.keyboard.press(k, { delay: 80 }); await p.waitForTimeout(350); };
  await p.screenshot({ path: out + '/page.png' });
  let a = await lcd();
  await key('4');
  check('the keyboard types on the radio', a !== (a = await lcd()));
  await key('Escape');
  a = await lcd();
  await p.click('#keys button:has-text("MENU")', { delay: 80 });
  await p.waitForTimeout(350);
  check('the mouse opens the menu', a !== (a = await lcd()));
  await p.fill('#title', 'Menu rádia');
  await p.fill('#text', 'Klávesou MENU otevřete nabídku.\nŠipkami v ní vyberete položku.');
  check('typing a caption does not reach the radio', a === await lcd());
  await p.click('#clean');
  await p.keyboard.down('ArrowDown');
  await p.waitForTimeout(150);
  await p.screenshot({ path: out + '/clean.png' });
  await p.keyboard.up('ArrowDown');
  check('the clean shot hides the panel', !(await p.isVisible('#panel')));
  await p.keyboard.press('f');
  await key('Escape'); await key('Escape');
  await p.keyboard.down(' ');
  await p.waitForTimeout(700);
  check('the space bar transmits, with the red LED', (await p.evaluate(() => window.emulator.transmits)) && (await p.getAttribute('#led', 'class')) === 'red');
  await p.keyboard.up(' ');
  await p.waitForTimeout(500);
  check('and lets go', !(await p.evaluate(() => window.emulator.transmits)));
  await p.click('#power');
  await p.waitForTimeout(100);
  check('it switches off', (await p.textContent('#status')) === 'Vypnuto');
  const m = await open({ width: 390, height: 844 }, 'en-US');
  await m.screenshot({ path: out + '/phone.png' });
  check('a phone has no sideways scroll', await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  check('no errors in the page' + (errors.length ? ': ' + errors.join('; ') : ''), !errors.length);
  await browser.close();
  server.close();
  process.exit(bad ? 1 : 0);
})();
