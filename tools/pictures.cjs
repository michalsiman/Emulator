// Two pictures made from others. web/card.png, 1200 x 630, is what Facebook and others show for a link to the page: the
// orange radio as the emulator draws it, with the firmware running. web/icon.png is web/icon.svg for an iPhone's home
// screen.
//   node tools/pictures.cjs      (needs Playwright)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const root = path.join(__dirname, '..', 'web');
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => {
  const f = path.join(root, path.normalize(q.url === '/' ? '/index.html' : q.url));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': TYPE[path.extname(f)] || 'application/octet-stream' });
  r.end(fs.readFileSync(f));
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch(), p = await browser.newPage({ viewport: { width: 1200, height: 630 }, locale: 'en-GB' });
  await p.addInitScript(() => localStorage.setItem('emulator.guide', 'seen'));
  await p.goto(`http://127.0.0.1:${server.address().port}/`);
  await p.addStyleTag({ content: `
    :root { --large: 1.12px !important; }
    #stage { height: 630px; justify-content: flex-start; gap: 70px; padding: 0 0 0 90px; }
    #radio { margin-top: -96px; }
    #caption { width: 560px; }
    #caption strong { font-size: 74px; line-height: 1.08; }
    #caption span { font-size: 34px; line-height: 1.35; }` });
  await p.waitForFunction(() => window.emulator && window.emulator.ms > 3500, null, { timeout: 30000 });
  await p.click('#look [name=color][value=orange]');
  await p.fill('#title', 'Open UV\u20115R\u00a0Mini');
  await p.fill('#text', 'Emulator');
  await p.click('#clean');
  await p.evaluate(() => { dispatchEvent(new Event('resize')); document.getElementById('back').remove(); });
  await p.waitForTimeout(600);
  await p.screenshot({ path: path.join(root, 'card.png') });
  const i = await browser.newPage({ viewport: { width: 180, height: 180 } });
  await i.setContent(`<body style="margin:0;background:#dfe5e8;display:grid;place-items:center;height:180px">${fs.readFileSync(path.join(root, 'icon.svg'), 'utf8').replace('<svg', '<svg width="150"')}`);
  await i.screenshot({ path: path.join(root, 'icon.png') });
  await browser.close();
  server.close();
})().catch(e => { console.error(e.message); process.exit(1); });
