// How the radio looks on the page: its colours, half the size, the dark ground; keys still work there and the choice is
// kept. build/looks.png has all of them.
//   node tests/look_test.cjs      (needs Playwright)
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
  const browser = await chromium.launch(), p = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'cs-CZ', deviceScaleFactor: 2 });
  await p.addInitScript(() => localStorage.setItem('emulator.guide', 'seen'));
  p.on('pageerror', e => check(e.message, false));
  const ready = () => p.waitForFunction(() => window.emulator && window.emulator.ms > 3500, null, { timeout: 20000 });
  await p.goto(`http://127.0.0.1:${server.address().port}/`);
  await ready();
  const box = () => p.locator('#radio').boundingBox(), shot = () => p.evaluate(() => document.getElementById('picture').toDataURL());
  const pick = (name, value) => p.click(`#look [name=${name}][value=${value}]`);
  check('the choices have no words to see, and names for a screen reader', (await p.evaluate(() => [...document.querySelectorAll('#look label')].every(l => !l.textContent.trim() && l.title && l.firstElementChild.ariaLabel === l.title))) && await p.locator('#look label').count() === 10);
  await p.locator('#look').screenshot({ path: out + '/look-panel.png' });
  const order = () => p.evaluate(() => [...document.querySelectorAll('#look, #apps, #air, #captions, #video, #more')].map(e => e.id).join());
  const where = id => p.locator(id).boundingBox();
  check('a narrow window: one column', await order() === 'look,apps,air,captions,video,more' && (await where('#look')).x === (await where('#apps')).x);
  await p.setViewportSize({ width: 1920, height: 950 });
  await p.waitForTimeout(200);
  check('a wide one: two, Tab goes through one and then the other', await order() === 'look,air,more,apps,captions,video' && (await where('#look')).x + (await where('#look')).width < (await where('#apps')).x);
  const tall = await p.evaluate(() => { const b = document.getElementById('panel'); return [b.scrollHeight, b.clientHeight]; });
  check(`and nothing to scroll in 1920 x 950 (${tall})`, tall[0] <= tall[1]);
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.waitForTimeout(200);
  check('and back', await order() === 'look,apps,air,captions,video,more');
  const seen = new Set();
  for (const c of ['green', 'orange', 'black', 'grey', 'clear', 'camo']) { await pick('color', c); await p.waitForTimeout(120); seen.add(await shot()); }
  check('six colours', seen.size === 6);
  const big = await box();
  const places = [];
  for (const [w, h] of [[1280, 800], [1920, 1080], [2560, 1300], [3840, 2160]]) {      // the large one in windows of all sizes
    await p.setViewportSize({ width: w, height: h });
    const b = await box(), s = await p.locator('#stage').boundingBox(), v = await p.locator('#picture').boundingBox();
    const fits = v.height + 32 < h, across = b.x + b.width / 2 - s.x - s.width / 2, below = h - b.y - b.height;
    places.push(`${w} x ${h}: ${Math.round(v.y)} above, ${Math.round(below)} below`);
    check(`the large one in ${places.at(-1)}`, Math.abs(across) < 2 && (fits ? Math.abs(v.y - below) < 3 : v.y <= 0 && Math.abs(below - 16) < 2));
  }
  await p.setViewportSize({ width: 1280, height: 800 });
  await pick('size', 'small');
  const small = await box();
  check(`small is half: ${big.width.toFixed(1)} x ${big.height.toFixed(1)}, ${small.width.toFixed(1)} x ${small.height.toFixed(1)}`, Math.abs(big.width / small.width - 2) < 0.01 && Math.abs(big.height / small.height - 2) < 0.01);
  const at = await p.locator('#picture').boundingBox(), stage = await p.locator('#stage').boundingBox();
  const off = [at.x + at.width / 2 - stage.x - stage.width / 2, at.y + at.height / 2 - stage.y - stage.height / 2];
  check(`and in the middle, all of it in view (off by ${off.map(v => v.toFixed(0))})`, off.every(v => Math.abs(v) < 12) && at.y >= 0 && at.y + at.height <= 800);
  await p.click('#keys button:text-is("MENU")', { delay: 80 });
  await p.waitForTimeout(300);
  check('its keys work', (await p.evaluate(() => (window.emulator.ask('!state') || []).join())).includes('screen MENU'));
  await pick('ground', 'dark');
  await p.fill('#title', 'Menu');
  await p.waitForTimeout(150);
  await p.screenshot({ path: out + '/look-small.png' });
  await p.reload();
  await ready();
  check('kept after a reload', await p.evaluate(() => [...['color', 'size', 'ground'].map(x => document.querySelector(`[name=${x}]:checked`).value), document.body.className].join()) === 'camo,small,dark,small dark');
  const all = await p.evaluate(async () => {      // all of them side by side, light above, dark below
    const { Radio, SKINS, W, H } = await import('./radio.js'), c = document.createElement('canvas'), x = c.getContext('2d'), k = 0.9;
    c.width = 6 * 370; c.height = 2 * 760;
    [['#dfe4e7', false], ['#343e46', true]].forEach(([ground, dark], row) => {
      x.fillStyle = ground;
      x.fillRect(0, row * 760, c.width, 760);
      Object.keys(SKINS).forEach((skin, n) => new Radio().draw(x, n * 370 + 15, row * 760, k, { lcd: document.getElementById('lcd'), held: null, ptt: 0, lights: {}, showkeys: true, skin, dark }));
    });
    return c.toDataURL().split(',')[1];
  });
  fs.writeFileSync(out + '/looks.png', Buffer.from(all, 'base64'));
  await browser.close();
  server.close();
  process.exit(bad ? 1 : 0);
})();
