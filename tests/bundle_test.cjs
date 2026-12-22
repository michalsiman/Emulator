// build/emulator.html (tools/bundle.py) opened as a file: the radio starts and takes a key.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch();
  const p = await browser.newPage();
  await p.addInitScript(() => localStorage.setItem('emulator.guide', 'seen'));
  await p.goto('file://' + path.join(__dirname, '..', 'build', 'emulator.html'));
  await p.waitForFunction(() => window.emulator && window.emulator.ms > 3500, null, { timeout: 20000 });
  const lcd = () => p.evaluate(() => document.getElementById('lcd').toDataURL());
  const a = await lcd();
  await p.keyboard.press('4', { delay: 80 });
  await p.waitForTimeout(350);
  const ok = a !== await lcd();
  console.log(ok ? 'ok    the single file runs' : 'FAIL  the single file');
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
