import { Emulator, LCD } from './emulator.js';

const T = {
  cs: {
    on: 'Zapnout', off: 'Vypnout', clean: 'Čistý záběr', air: 'Okolí rádia', signal: 'Přijímaný signál', battery: 'Baterie',
    captions: 'Titulek pro video', title: 'Nadpis', text: 'Popis', showkeys: 'Zvýraznit stisknuté klávesy', keyboard: 'Ovládání z klávesnice',
    keyhelp: 'Číslice, * a #. Šipky nahoru a dolů, Enter = MENU, Esc = EXIT, A = A/B, V = V/M, L = svítilna, = je klávesa =. Mezerník drží PTT A. F zapne a vypne čistý záběr.',
    about: 'O emulátoru', limits: 'Běží tu skutečný firmware. Rádiová část a Bluetooth jsou jen simulace: nic se nevysílá ani nepřijímá. Časování není přesné, takže emulátor neprokazuje, že je firmware bezpečný pro skutečné rádio.',
    credit: 'Firmware a model instrukcí:', running: 'Běží', tx: 'Vysílá (jen simulace)', isoff: 'Vypnuto', stopped: 'Emulátor se zastavil: ', loading: 'Načítám firmware…',
    failed: 'Nepodařilo se načíst emulátor: ', lang: 'English', firmware: 'Firmware',
  },
  en: {
    on: 'Switch on', off: 'Switch off', clean: 'Clean shot', air: 'Around the radio', signal: 'Signal on the air', battery: 'Battery',
    captions: 'Caption for a video', title: 'Heading', text: 'Text', showkeys: 'Highlight pressed keys', keyboard: 'Keyboard control',
    keyhelp: 'Digits, * and #. Up and down arrows, Enter = MENU, Esc = EXIT, A = A/B, V = V/M, L = lamp, = is the = key. Space holds PTT A. F turns the clean shot on and off.',
    about: 'About', limits: 'This runs the real firmware. The radio part and Bluetooth are only simulated: nothing is sent or received. Timing is not exact, so the emulator does not prove that a firmware is safe on a real radio.',
    credit: 'Firmware and instruction model:', running: 'Running', tx: 'Transmitting (simulated)', isoff: 'Off', stopped: 'The emulator stopped: ', loading: 'Loading the firmware…',
    failed: 'The emulator did not load: ', lang: 'Čeština', firmware: 'Firmware',
  },
};
const KEYS = [['MENU', 5, 'Enter'], ['▲', 6, 'ArrowUp'], ['▼', 7, 'ArrowDown'], ['EXIT', 8, 'Escape'],
  ['1', 9], ['2', 10], ['3', 11], ['*', 12], ['4', 13], ['5', 14], ['6', 15], ['0', 16], ['7', 17], ['8', 18], ['9', 19], ['#', 20],
  ['V/M', 2, 'v'], ['A/B', 3, 'a'], ['LAMP', 4, 'l'], ['=', 0]];

const $ = id => document.getElementById(id);
const store = { get: k => { try { return localStorage.getItem('emulator.' + k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('emulator.' + k, v); } catch { /* private window */ } } };
let lang = store.get('lang') || (/^(cs|sk)/.test(navigator.language) ? 'cs' : 'en');
let emu = null, error = '';
const t = k => T[lang][k];

/* ---- keys: one at a time, as the radio's keypad ---- */
const buttons = new Map(), byKey = new Map();
let held = null;

function press(code) {
  if (!emu || held !== null) return;
  held = code;
  buttons.get(code).classList.add('down');
  emu.key(code);
}
function release(code) {
  if (held !== code || held === null) return;
  buttons.get(code).classList.remove('down');
  held = null;
  emu.keyUp();
}
for (const [label, code, key] of KEYS) {
  const b = document.createElement('button');
  b.textContent = label;
  if (label.length === 1 && code > 8) b.className = 'digit';
  b.onpointerdown = e => { b.setPointerCapture(e.pointerId); press(code); };
  b.onpointerup = b.onpointercancel = () => release(code);
  b.oncontextmenu = e => e.preventDefault();
  b.onkeydown = e => { if (e.key === ' ') e.preventDefault(); };
  buttons.set(code, b);
  byKey.set(key || label, code);
  $('keys').append(b);
}

let ptt = 0;
function setPtt(bit, down) {
  const next = down ? ptt | bit : ptt & ~bit;
  if (next === ptt || !emu) return;
  ptt = next;
  emu.ptt(ptt);
  $(bit === 1 ? 'ptta' : 'pttb').classList.toggle('down', down);
}
for (const [id, bit] of [['ptta', 1], ['pttb', 2]]) {
  $(id).onpointerdown = e => { $(id).setPointerCapture(e.pointerId); setPtt(bit, true); };
  $(id).onpointerup = $(id).onpointercancel = () => setPtt(bit, false);
  $(id).oncontextmenu = e => e.preventDefault();
}

const typing = e => e.target.matches('input:not([type=checkbox]), textarea');
const down = new Map();                         // physical key -> the radio's key, so letting go matches
document.addEventListener('keydown', e => {
  if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest('#panel') && (e.key === 'Enter' || e.key === ' ')) return;
  if (e.key === ' ') { setPtt(1, true); e.preventDefault(); return; }
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'f' && !e.repeat) { clean(); return; }
  if (!byKey.has(k)) return;
  e.preventDefault();
  if (!e.repeat) { down.set(e.code, byKey.get(k)); press(byKey.get(k)); }
});
document.addEventListener('keyup', e => {
  if (e.key === ' ') setPtt(1, false);
  if (down.has(e.code)) { release(down.get(e.code)); down.delete(e.code); }
});
window.addEventListener('blur', () => { setPtt(1, false); setPtt(2, false); if (held !== null) release(held); down.clear(); });

/* ---- the panel ---- */
function clean() { document.body.classList.toggle('clean'); }
function caption() {
  const c = $('caption');
  c.children[0].textContent = $('title').value;
  c.children[1].textContent = $('text').value;
  c.hidden = !$('title').value && !$('text').value;
}
function battery() {
  const v = +$('battery').value;
  $('volts').textContent = v.toLocaleString(lang, { minimumFractionDigits: 1 }) + ' V';
  if (emu) emu.battery(v);
}
function words() {
  document.documentElement.lang = lang;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  $('clean').textContent = t('clean');
  $('lang').textContent = t('lang');
  $('version').textContent = emu ? `${t('firmware')} ${emu.pack.commit}.` : '';
  battery();
}
$('clean').onclick = clean;
$('title').oninput = $('text').oninput = caption;
$('battery').oninput = battery;
$('signal').onchange = () => emu && emu.signal($('signal').checked ? 1 : 0);
$('showkeys').onchange = () => $('radio').classList.toggle('showkeys', $('showkeys').checked);
$('showkeys').onchange();
$('lang').onclick = () => { lang = lang === 'cs' ? 'en' : 'cs'; store.set('lang', lang); words(); };
$('power').onclick = () => { if (emu) { if (emu.state === 'on') emu.powerOff(); else emu.powerOn(); } };

/* ---- the screen and the clock ---- */
const ctx = $('lcd').getContext('2d'), image = ctx.createImageData(LCD, LCD);
let before = 0;
function frame(now) {
  if (emu) {
    emu.run(Math.min(now - before, 100));       // after a pause the radio goes on from where it was
    emu.draw(image.data);
    ctx.putImageData(image, 0, 0);
    const l = emu.lights;
    $('lamp').classList.toggle('on', l.lamp);
    $('led').className = l.red ? 'red' : l.green ? 'green' : '';
  }
  before = now;
  const s = error ? t('failed') + error : !emu ? t('loading') : emu.state === 'off' ? t('isoff') : emu.state === 'stopped' ? t('stopped') + emu.message
    : emu.transmits ? t('tx') : t('running');
  if ($('status').textContent !== s) $('status').textContent = s;
  const p = t(emu && emu.state === 'on' ? 'off' : 'on');
  if ($('power').textContent !== p) $('power').textContent = p;
  requestAnimationFrame(frame);
}

words();
caption();
requestAnimationFrame(frame);
const load = async f => { const r = await fetch(f); if (!r.ok) throw new Error(`${f} (${r.status})`); return new Uint8Array(await r.arrayBuffer()); };
try {
  const [wasm, pack, bin] = await Promise.all(['emu.wasm', 'fw/firmware.json', 'fw/firmware.bin'].map(load));
  emu = await Emulator.create(wasm, JSON.parse(new TextDecoder().decode(pack)), bin);
  window.emulator = emu;                        // for the browser's console and tests/page_test.cjs
  emu.signal($('signal').checked ? 1 : 0);
  words();
} catch (e) { error = e.message; }
