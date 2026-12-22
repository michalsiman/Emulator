// Recording in the page: in each format, a few seconds with keys, a caption and a signal. The video is played back: its
// size, that the picture changes, and that its sound has the beeps and the signal. Pictures and videos go into build/.
//   node tests/video_test.cjs      (needs Playwright)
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

async function one(browser, url, shape, size) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'cs-CZ' }), errors = [];
  await p.addInitScript(() => localStorage.setItem('emulator.guide', 'seen'));
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(url);
  await p.waitForFunction(() => window.emulator && window.emulator.ms > 3500, null, { timeout: 20000 });
  await p.fill('#title', 'Menu rádia');
  await p.fill('#text', 'Klávesou MENU otevřete nabídku. Šipkami v ní vyberete položku.');
  await p.selectOption('#shape', shape);
  await p.click('#record');
  await p.waitForTimeout(500);
  for (const k of ['MENU', '▼', '▼']) { await p.click(`#keys button:text-is("${k}")`, { delay: 120 }); await p.waitForTimeout(300); }
  await p.click('#keys button:text-is("EXIT")', { delay: 80 });
  await p.click('#keys button:text-is("EXIT")', { delay: 80 });
  await p.check('#signal');
  await p.waitForTimeout(2200);
  check(shape + ': the button counts the seconds', /0:0[3-9]/.test(await p.textContent('#record')));
  await p.click('#record');
  await p.waitForSelector('#result:not([hidden])');
  const got = await p.evaluate(async () => {
    const blob = await (await fetch(document.getElementById('save').href)).blob(), v = document.createElement('video');
    v.muted = true;
    v.src = URL.createObjectURL(blob);
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('the video does not play')); });
    const c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = v.videoWidth; c.height = v.videoHeight;
    const shots = [];
    await v.play();
    for (let n = 0; n < 4; n++) { await new Promise(r => setTimeout(r, 650)); x.drawImage(v, 0, 0); shots.push(c.toDataURL()); }
    const a = await new AudioContext().decodeAudioData(await blob.arrayBuffer()), d = a.getChannelData(0), n = Math.floor(a.sampleRate / 10), loud = [];
    for (let k = 0; k + n <= d.length; k += n) loud.push(Math.sqrt(d.subarray(k, k + n).reduce((s, y) => s + y * y, 0) / n));
    return { type: blob.type, bytes: blob.size, w: v.videoWidth, h: v.videoHeight, different: new Set(shots).size, seconds: a.duration, loud, name: document.getElementById('save').download };
  });
  check(`${shape}: ${got.w} x ${got.h}, ${got.type}, ${(got.bytes / 1024).toFixed(0)} KB, ${got.seconds.toFixed(1)} s`, got.w === size[0] && got.h === size[1] && got.seconds > 3);
  check(shape + ': the picture moves', got.different >= 2);
  const half = Math.floor(got.loud.length * .55);
  check(`${shape}: sound: silence, beeps (${got.loud.slice(0, half).filter(x => x > .01).length} of ${half}), the signal`, got.loud.slice(0, half).some(x => x > .01) && got.loud.slice(0, half).some(x => x < .002) && got.loud.slice(half).some(x => x > .02));
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save')]);
  await d.saveAs(`${out}/video-${shape}${path.extname(got.name)}`);
  await p.evaluate(async shape => {               // one frame of the scene as a picture, with the lights on
    const { Scene } = await import('./scene.js'), c = document.createElement('canvas');
    const s = new Scene(c);
    s.resize(shape);
    s.draw({ lcd: document.getElementById('lcd'), held: 10, ptt: 1, lights: { lamp: true, red: false, green: true }, title: document.getElementById('title').value, text: document.getElementById('text').value, showkeys: true });
    window.picture = c.toDataURL('image/png').split(',')[1];
  }, shape);
  fs.writeFileSync(`${out}/scene-${shape}.png`, Buffer.from(await p.evaluate(() => window.picture), 'base64'));
  check(shape + ': no errors' + errors.join('; '), !errors.length);
  await p.close();
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch(), url = `http://127.0.0.1:${server.address().port}/`;
  for (const [shape, size] of [['wide', [1920, 1080]], ['tall', [1080, 1920]], ['square', [1080, 1080]], ['display', [1024, 1024]]]) await one(browser, url, shape, size);
  await browser.close();
  server.close();
  process.exit(bad ? 1 : 0);
})();
