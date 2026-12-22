import { Emulator, LCD } from './emulator.js';
import * as shelf from './shelf.js';
import * as store from './store.js';
import { Speaker } from './audio.js';
import { Scene, Recorder } from './scene.js';
import { Radio, KEYS, PTT, KNOB, W, H } from './radio.js';

const T = {
  cs: {
    on: 'Zapnout', off: 'Vypnout', clean: 'Čistý záběr', air: 'Okolí rádia', signal: 'Přijímaný signál', battery: 'Baterie',
    captions: 'Titulek pro video', title: 'Nadpis', text: 'Popis', showkeys: 'Zvýraznit stisknuté klávesy', keyboard: 'Ovládání z klávesnice',
    keyhelp: 'Číslice, * a #. Šipky nahoru a dolů, Enter = MENU, Esc = EXIT, A = A/B, V = V/M, L = svítilna, = je klávesa =. Mezerník drží PTT A. F zapne a vypne čistý záběr.',
    about: 'O emulátoru', limits: 'Běží tu skutečný firmware. Rádiová část a Bluetooth jsou jen simulace: nic se nevysílá ani nepřijímá. Časování není přesné, takže emulátor neprokazuje, že je firmware bezpečný pro skutečné rádio.',
    credit: 'Firmware a model instrukcí:', running: 'Běží', tx: 'Vysílá (jen simulace)', isoff: 'Vypnuto', stopped: 'Emulátor se zastavil: ', loading: 'Načítám firmware…',
    failed: 'Nepodařilo se načíst emulátor: ', lang: 'English', firmware: 'Firmware',
    apps: 'Mini aplikace', find: 'Hledat aplikaci', open: 'Otevřít', install: 'Nainstalovat a otevřít', remove: 'Odebrat', tocaption: 'Do titulku', appfile: 'Přidat ze souboru .bin',
    installed: 'v rádiu', cannotopen: 'Aplikace je v rádiu, ale nepodařilo se ji otevřít. Zkuste MENU, APPS nebo BLUETOOTH.', added: 'Přidáno: ',
    'not-an-app': 'Tohle není přeložená mini aplikace.', 'not-for-shelf': 'Tahle aplikace není přeložená pro externí paměť rádia.', 'no-room': 'V paměti rádia už není místo. Nejdřív nějakou aplikaci odeberte.', 'too-many': 'Rádio už má 64 aplikací, víc jich neumí.',
    memory: 'Paměť rádia', kept: 'Nastavení, kanály a aplikace zůstávají uložené v tomto prohlížeči.', notkept: 'Tento prohlížeč ukládání nedovolil. Po zavření stránky se vše zapomene, zálohujte do souboru.',
    backup: 'Zálohovat', restore: 'Obnovit', wipe: 'Smazat vše', sure: 'Smazat nastavení, kanály a aplikace emulovaného rádia?', 'not-a-backup': 'Tohle není záloha paměti rádia (2 MB).',
    soundon: 'Zvuk zapnutý', soundoff: 'Zvuk vypnutý', heard: 'Co je v signálu slyšet', heardmorse: 'Morseovka VVV TEST', heardquiet: 'Tichá nosná', heardfile: 'Zvukový soubor…', badsound: 'Tenhle zvukový soubor prohlížeč neumí přehrát.',
    video: 'Nahrávání videa', shape: 'Formát', wide: 'Na šířku 1920 × 1080', tall: 'Na výšku 1080 × 1920', square: 'Čtverec 1080 × 1080', record: 'Nahrávat', stop: 'Zastavit', saveas: 'Stáhnout video',
    recording: 'Nahrává se rádio, titulek a zvuk. Nechte tuto stránku viditelnou.', norecord: 'Tento prohlížeč nahrávat video neumí.', recfailed: 'Nahrávání se nepovedlo: ',
  },
  en: {
    on: 'Switch on', off: 'Switch off', clean: 'Clean shot', air: 'Around the radio', signal: 'Signal on the air', battery: 'Battery',
    captions: 'Caption for a video', title: 'Heading', text: 'Text', showkeys: 'Highlight pressed keys', keyboard: 'Keyboard control',
    keyhelp: 'Digits, * and #. Up and down arrows, Enter = MENU, Esc = EXIT, A = A/B, V = V/M, L = lamp, = is the = key. Space holds PTT A. F turns the clean shot on and off.',
    about: 'About', limits: 'This runs the real firmware. The radio part and Bluetooth are only simulated: nothing is sent or received. Timing is not exact, so the emulator does not prove that a firmware is safe on a real radio.',
    credit: 'Firmware and instruction model:', running: 'Running', tx: 'Transmitting (simulated)', isoff: 'Off', stopped: 'The emulator stopped: ', loading: 'Loading the firmware…',
    failed: 'The emulator did not load: ', lang: 'Čeština', firmware: 'Firmware',
    apps: 'Mini apps', find: 'Find an app', open: 'Open', install: 'Install and open', remove: 'Remove', tocaption: 'Use as caption', appfile: 'Add from a .bin file',
    installed: 'installed', cannotopen: 'The app is in the radio but did not open. Try MENU, then APPS or BLUETOOTH.', added: 'Added: ',
    'not-an-app': 'This is not a built mini app.', 'not-for-shelf': 'This app was not built for the outside flash of the radio.', 'no-room': 'No room left in the radio. Remove an app first.', 'too-many': 'The radio has 64 apps already and takes no more.',
    memory: 'Memory of the radio', kept: 'Settings, channels and apps stay in this browser.', notkept: 'This browser did not allow storing. All is forgotten when the page is closed: make a backup file.',
    backup: 'Back up', restore: 'Restore', wipe: 'Erase all', sure: 'Erase the settings, channels and apps of the emulated radio?', 'not-a-backup': 'This is not a backup of the radio\'s memory (2 MB).',
    soundon: 'Sound on', soundoff: 'Sound off', heard: 'What the signal carries', heardmorse: 'Morse code VVV TEST', heardquiet: 'A quiet carrier', heardfile: 'A sound file…', badsound: 'The browser cannot play this sound file.',
    video: 'Record a video', shape: 'Format', wide: 'Wide 1920 × 1080', tall: 'Tall 1080 × 1920', square: 'Square 1080 × 1080', record: 'Record', stop: 'Stop', saveas: 'Download the video',
    recording: 'Recording the radio, the caption and the sound. Keep this page in view.', norecord: 'This browser cannot record video.', recfailed: 'The recording failed: ',
  },
};
const SHORT = { MENU: 'Enter', '▲': 'ArrowUp', '▼': 'ArrowDown', EXIT: 'Escape', 'V/M': 'v', 'A/B': 'a', LAMP: 'l' };     // the others: their own character

const $ = id => document.getElementById(id);
const prefs = { get: k => { try { return localStorage.getItem('emulator.' + k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('emulator.' + k, v); } catch { /* private window */ } } };
let lang = prefs.get('lang') || (/^(cs|sk)/.test(navigator.language) ? 'cs' : 'en');
let emu = null, error = '';
const t = k => T[lang][k];

/* ---- keys: one at a time, as the radio's keypad ---- */
const buttons = new Map(), byKey = new Map();
let held = null;

function press(code) {
  if (!emu || held !== null) return;
  held = code;
  emu.key(code);
}
function release(code) {
  if (held !== code || held === null) return;
  held = null;
  emu.keyUp();
}
function place(b, name, x, y, w, h) {
  b.textContent = b.title = name;
  Object.entries({ left: x, top: y, width: w, height: h }).forEach(([k, v]) => { b.style[k] = `calc(${v} * var(--u))`; });
}
for (const [name, code, ...at] of KEYS) {
  const b = document.createElement('button');
  place(b, name, ...at);
  b.onpointerdown = e => { b.setPointerCapture(e.pointerId); press(code); };
  b.onpointerup = b.onpointercancel = () => release(code);
  b.oncontextmenu = e => e.preventDefault();
  b.onkeydown = e => { if (e.key === ' ') e.preventDefault(); };
  buttons.set(code, b);
  byKey.set(SHORT[name] || name, code);
  $('keys').append(b);
}
place($('ptta'), ...[PTT[0]].flatMap(([n, , ...at]) => [n, ...at]));
place($('pttb'), ...[PTT[1]].flatMap(([n, , ...at]) => [n, ...at]));
place($('knob'), '', ...KNOB);

let ptt = 0;
function setPtt(bit, down) {
  const next = down ? ptt | bit : ptt & ~bit;
  if (next === ptt || !emu) return;
  ptt = next;
  emu.ptt(ptt);
}
for (const [id, bit] of [['ptta', 1], ['pttb', 2]]) {
  $(id).onpointerdown = e => { $(id).setPointerCapture(e.pointerId); setPtt(bit, true); };
  $(id).onpointerup = $(id).onpointercancel = () => setPtt(bit, false);
  $(id).oncontextmenu = e => e.preventDefault();
}

const typing = e => e.target.matches('input:not([type=checkbox], [type=range]), textarea, select, video');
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
/* ---- mini apps ---- */
let apps = [], chosen = null;
const note = s => { $('appnote').textContent = s; $('appnote').hidden = !s; };
const why = e => t(e.message) || e.message;

function showApps() {
  if (!emu) return;
  const here = new Map(shelf.list(emu.ext).map(a => [a.name, a]));
  // those added from a file are not in the list the page came with
  const all = [...apps, ...[...here.values()].filter(a => !apps.some(b => b.name === a.name)).map(a => ({ name: a.name, title: a.name, ver: a.ver, text: '', warn: '' }))];
  const q = $('find').value.trim().toLowerCase();
  $('applist').replaceChildren(...all.filter(a => !q || `${a.name} ${a.title} ${a.text} ${a.cat}`.toLowerCase().includes(q)).map(a => {
    const li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span');
    b.append(a.title, s);
    if (here.has(a.name)) { s.textContent = t('installed'); s.className = 'in'; }
    b.setAttribute('aria-pressed', a.name === chosen?.name);
    b.onclick = () => { chosen = a; note(''); showApps(); };
    li.append(b);
    return li;
  }));
  chosen = all.find(a => a.name === chosen?.name) || null;
  $('app').hidden = !chosen;
  if (!chosen) return;
  $('appname').textContent = chosen.title;
  $('appver').textContent = [chosen.ver, chosen.author].filter(Boolean).join(', ');
  $('apptext').textContent = chosen.text;
  $('appwarn').textContent = chosen.warn;
  $('appopen').textContent = t(here.has(chosen.name) ? 'open' : 'install');
  $('appremove').hidden = !here.has(chosen.name);
}
function start() {                              // on again after a change of the outside flash, up to its main screen
  emu.pass(4000);
  keep(true);
  showApps();
}
$('find').oninput = showApps;
$('appopen').onclick = async () => {
  note('');
  try {
    if (!shelf.list(emu.ext).some(a => a.name === chosen.name)) {
      const bin = await load('apps/' + chosen.file);
      emu.change(x => shelf.put(x, bin));
      start();
    } else if (emu.state !== 'on') { emu.powerOn(); emu.pass(4000); }
    if (!emu.openApp(chosen.name)) note(t('cannotopen'));
  } catch (e) { note(why(e)); }
};
$('appremove').onclick = () => { note(''); emu.change(x => shelf.remove(x, chosen.name)); start(); };
$('appcaption').onclick = () => { $('title').value = chosen.title; $('text').value = chosen.text.slice(0, 240).replace(/([.!?]) [^.!?]*$/, '$1'); caption(); };
$('appfile').onclick = () => $('appfileinput').click();
$('appfileinput').onchange = async () => {
  const f = $('appfileinput').files[0];
  $('appfileinput').value = '';
  if (!f || !emu) return;
  try {
    const bin = new Uint8Array(await f.arrayBuffer());
    shelf.look(bin);                            // before anything is changed
    const name = emu.change(x => shelf.put(x, bin));
    chosen = { name };
    start();
    note(t('added') + name);
  } catch (e) { note(why(e)); }
};

/* ---- the radio's memory in this browser ---- */
let stored = true, seen = 0, changedAt = 0;
function keep(now) {
  const w = emu.writes, time = performance.now();
  if (w !== seen) { seen = w; changedAt = time; }
  if (!now && (!changedAt || time - changedAt < 800)) return;
  changedAt = 0;
  store.save(emu.flash()).then(() => { if (!stored) { stored = true; words(); } }, () => { if (stored) { stored = false; words(); } });
}
$('backup').onclick = async () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await store.toFile(emu.ext));
  a.download = `uv5r-mini-${new Date().toISOString().slice(0, 10)}.bin.gz`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
function replace(flash) { emu.reset(flash); emu.powerOn(); start(); }
$('restore').onclick = () => $('restoreinput').click();
$('restoreinput').onchange = async () => {
  const f = $('restoreinput').files[0];
  $('restoreinput').value = '';
  if (!f || !emu) return;
  try { replace({ ext: await store.fromFile(f) }); } catch (e) { alert(e.message === 'not-a-backup' ? t('not-a-backup') : why(e)); }
};
$('wipe').onclick = () => { if (emu && confirm(t('sure'))) replace(null); };

/* ---- sound ---- */
const speaker = new Speaker();
speaker.mute(prefs.get('sound') === 'off');
for (const e of ['pointerdown', 'keydown']) document.addEventListener(e, () => speaker.wake(), true);
$('sound').onclick = () => { speaker.mute(speaker.on); prefs.set('sound', speaker.on ? 'on' : 'off'); words(); };
let heard = 'morse';
$('heard').onchange = () => {
  if ($('heard').value === 'file') { $('heardinput').click(); if (!speaker.sound) { $('heard').value = heard; return; } }
  speaker.use(heard = $('heard').value);
};
$('heardinput').onchange = async () => {
  const f = $('heardinput').files[0];
  $('heardinput').value = '';
  if (!f) return;
  try { await speaker.file(await f.arrayBuffer()); $('heard').value = heard = 'file'; } catch { alert(t('badsound')); }
};

/* ---- recording ---- */
let scene = null, recorder = null;
const say = s => { $('recnote').textContent = s; $('recnote').hidden = !s; };
const looks = () => ({ lcd: $('lcd'), held, ptt, lights: emu ? emu.lights : {}, showkeys: $('showkeys').checked });
const draw = () => scene.draw({ ...looks(), title: $('title').value, text: $('text').value });

/* ---- the radio on the page: drawn when something about it changed ---- */
const radio = new Radio(), picture = $('picture');
let drawn = '';
function show() {
  const k = picture.clientHeight * devicePixelRatio / H, s = looks();
  const now = [k, held, ptt, s.showkeys, ...Object.values(s.lights), emu && emu.state, emu && emu.x.emu_lcd_frames()].join();
  if (now === drawn || !k) return;
  drawn = now;
  const w = Math.round(W * k), h = Math.round(H * k), c = picture.getContext('2d');
  if (picture.width !== w || picture.height !== h) { picture.width = w; picture.height = h; } else c.clearRect(0, 0, w, h);
  radio.draw(c, 0, 0, k, s);
}
$('record').onclick = async () => {
  if (!emu) return;
  if (recorder) {
    const r = recorder;
    recorder = null;
    $('shape').disabled = false;
    say('');
    words();
    try {
      const video = await r.stop();
      if ($('player').src) URL.revokeObjectURL($('player').src);
      $('player').src = $('save').href = URL.createObjectURL(video);
      $('save').download = `uv5r-mini-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.${video.type.includes('mp4') ? 'mp4' : 'webm'}`;
      $('result').hidden = false;
    } catch (e) { say(t('recfailed') + e.message); }
    return;
  }
  if (!Recorder.type()) { say(t('norecord')); return; }
  try {
    scene ??= new Scene(document.createElement('canvas'));
    scene.resize($('shape').value);
    draw();
    $('result').hidden = true;
    recorder = new Recorder(scene.canvas, speaker.stream());
    $('shape').disabled = true;
    say(t('recording'));
    words();
  } catch (e) { recorder = null; say(t('recfailed') + e.message); }
};
function recordLabel() {
  const s = recorder ? `${t('stop')} ${Math.floor(recorder.seconds / 60)}:${String(recorder.seconds % 60).padStart(2, '0')}` : t('record');
  if ($('record').textContent !== s) $('record').textContent = s;
  $('record').classList.toggle('on', !!recorder);
}

function words() {
  document.documentElement.lang = lang;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  $('clean').textContent = t('clean');
  $('lang').textContent = t('lang');
  $('version').textContent = emu ? `${t('firmware')} ${emu.pack.commit}.` : '';
  $('sound').textContent = t(speaker.on ? 'soundon' : 'soundoff');
  $('sound').setAttribute('aria-pressed', speaker.on);
  $('save').textContent = t('saveas');
  recordLabel();
  $('find').placeholder = t('find');
  $('find').setAttribute('aria-label', t('find'));
  $('memorytext').textContent = t(stored ? 'kept' : 'notkept');
  showApps();
  battery();
}
$('clean').onclick = clean;
$('title').oninput = $('text').oninput = caption;
$('battery').oninput = battery;
$('signal').onchange = () => emu && emu.signal($('signal').checked ? 1 : 0);
$('lang').onclick = () => { lang = lang === 'cs' ? 'en' : 'cs'; prefs.set('lang', lang); words(); };
$('knob').onclick = $('power').onclick = () => { if (emu) { if (emu.state === 'on') emu.powerOff(); else emu.powerOn(); } };

/* ---- the screen and the clock ---- */
const ctx = $('lcd').getContext('2d'), image = ctx.createImageData(LCD, LCD);
let before = 0;
function frame(now) {
  if (emu) {
    emu.tones();                                // those of a fast run (opening an app) are not played
    emu.run(Math.min(now - before, 100));       // after a pause the radio goes on from where it was
    speaker.play(emu.ears, emu.tones());
    keep(false);
    emu.draw(image.data);
    ctx.putImageData(image, 0, 0);
    if (recorder) { draw(); recordLabel(); }
  }
  show();
  before = now;
  const s = error ? t('failed') + error : !emu ? t('loading') : emu.state === 'off' ? t('isoff') : emu.state === 'stopped' ? t('stopped') + emu.message
    : emu.transmits ? t('tx') : t('running');
  if ($('status').textContent !== s) $('status').textContent = s;
  const p = t(emu && emu.state === 'on' ? 'off' : 'on');
  if ($('power').textContent !== p) { $('power').textContent = $('knob').title = p; $('knob').setAttribute('aria-label', p); }
  requestAnimationFrame(frame);
}

words();
caption();
requestAnimationFrame(frame);
const load = async f => { if (window.FILES) return Uint8Array.from(atob(window.FILES[f]), c => c.charCodeAt(0)); const r = await fetch(f); if (!r.ok) throw new Error(`${f} (${r.status})`); return new Uint8Array(await r.arrayBuffer()); };
try {
  const [wasm, pack, bin] = await Promise.all(['emu.wasm', 'fw/firmware.json', 'fw/firmware.bin'].map(load));
  const read = b => JSON.parse(new TextDecoder().decode(b));
  let flash = null;
  try { flash = await store.load(); } catch { stored = false; }
  emu = await Emulator.create(wasm, read(pack), bin, flash);
  seen = emu.writes;
  apps = read(await load('apps/index.json'));
  window.emulator = emu;                        // for the browser's console and tests/page_test.cjs
  emu.signal($('signal').checked ? 1 : 0);
  words();
} catch (e) { error = e.message; }
