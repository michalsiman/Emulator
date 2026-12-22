import { Emulator, LCD } from './emulator.js';
import * as shelf from './shelf.js';
import * as store from './store.js';
import { Speaker } from './audio.js';
import { Air } from './air.js';
import { T, best } from './lang.js';
import { Guide } from './guide.js';
import { Scene, Recorder } from './scene.js';
import { Radio, KEYS, PTT, KNOB, W, H, TIP } from './radio.js';

const SHORT = { MENU: 'Enter', '▲': 'ArrowUp', '▼': 'ArrowDown', EXIT: 'Escape', 'V/M': 'v', 'A/B': 'a', LAMP: 'l' };     // the others: their own character

const $ = id => document.getElementById(id);
const prefs = { get: k => { try { return localStorage.getItem('emulator.' + k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('emulator.' + k, v); } catch { /* private window */ } } };
let choice = prefs.get('lang') in T ? prefs.get('lang') : 'auto', lang;      // what was chosen, and what is shown
let emu = null, air = null, power = null, error = '';
const t = k => T[lang][k] ?? T.en[k];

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

const typing = e => e.target.matches('input:not([type=checkbox], [type=range], [type=radio]), textarea, select, video');
const down = new Map();                         // physical key -> the radio's key, so letting go matches
document.addEventListener('keydown', e => {
  if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest('#panel, #guide') && (e.key === 'Enter' || e.key === ' ')) return;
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
// In two columns the surroundings stand under the radio's own settings, with the memory and the texts below; in one
// column they come after the apps, and those at the end. They are moved, not only drawn elsewhere, so that Tab goes through the page in the order it is seen in.
const twoColumns = matchMedia('(min-width: 1360px)');
const columns = () => {
  const [air, more, radio, work] = ['air', 'more', 'colradio', 'colwork'].map(id => document.getElementById(id));
  if (twoColumns.matches) radio.append(air, more);
  else { document.getElementById('apps').after(air); work.append(more, document.getElementById('github')); }
};
twoColumns.onchange = columns;
columns();

let asleep = 0;
function awake() {                              // the button that brings the panel back shows for a while
  if (!document.body.classList.contains('clean')) return;
  document.body.classList.add('awake');
  clearTimeout(asleep);
  asleep = setTimeout(() => document.body.classList.remove('awake'), 2500);
}
function clean() { document.body.classList.toggle('clean'); document.activeElement?.blur(); awake(); }
for (const e of ['pointermove', 'pointerdown']) document.addEventListener(e, awake);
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
let heard = 'talk';
$('heard').onchange = () => {
  if ($('heard').value === 'file') { $('heardinput').click(); if (!speaker.sound) { $('heard').value = heard; return; } }
  heard = $('heard').value;
  onair();
};
$('heardinput').onchange = async () => {
  const f = $('heardinput').files[0];
  $('heardinput').value = '';
  if (!f) return;
  try { await speaker.file(await f.arrayBuffer()); $('heard').value = heard = 'file'; onair(); } catch { alert(t('badsound')); }
};

/* ---- a picture of the display, into the clipboard ---- */
let told = 0;
function tell(id, s) { $(id).textContent = s; $(id).hidden = false; clearTimeout(told); told = setTimeout(() => { $(id).hidden = true; }, 6000); }
$('grab').onclick = async () => {
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = c.height = LCD * 4;                 // each of its dots 4 x 4
  x.imageSmoothingEnabled = false;
  x.drawImage($('lcd'), 0, 0, c.width, c.height);
  const png = new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('png')), 'image/png'));
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    tell('grabnote', t('grabbed'));
  } catch {                                     // not allowed, or the page was opened as a file
    const a = document.createElement('a'), url = URL.createObjectURL(await png);
    a.href = url;
    a.download = `uv5r-mini-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    tell('grabnote', t('grabfile'));
  }
};

/* ---- recording ---- */
let scene = null, recorder = null;
const say = s => { $('recnote').textContent = s; $('recnote').hidden = !s; };
const picked = name => document.querySelector(`[name=${name}]:checked`)?.value;
const looks = () => ({ lcd: $('lcd'), held, ptt, lights: emu ? emu.lights : {}, showkeys: $('showkeys').checked, skin: picked('color'), dark: picked('ground') === 'dark' });
function look() {
  document.body.classList.toggle('small', picked('size') === 'small');
  document.body.classList.toggle('dark', picked('ground') === 'dark');
}
for (const [name, first] of [['color', 'green'], ['size', 'large'], ['ground', 'light']]) {
  const all = [...document.getElementsByName(name)];
  (all.find(o => o.value === prefs.get(name)) || all.find(o => o.value === first)).checked = true;
  for (const o of all) o.onchange = () => { prefs.set(name, o.value); look(); };
}
look();
const draw = () => scene.draw({ ...looks(), title: $('title').value, text: $('text').value });

/* ---- the radio on the page: drawn when something about it changed ---- */
const radio = new Radio(), picture = $('picture');
let drawn = '';
function show() {
  const s = { ...looks(), whole: true }, high = H + TIP, k = picture.clientHeight * devicePixelRatio / high;
  const now = [k, held, ptt, s.showkeys, s.skin, s.dark, ...Object.values(s.lights), emu && emu.state, emu && emu.x.emu_lcd_frames()].join();
  if (now === drawn || !k) return;
  drawn = now;
  const w = Math.round(W * k), h = Math.round(high * k), c = picture.getContext('2d');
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
    say(t($('shape').value === 'display' ? 'recordinglcd' : 'recording'));
    words();
  } catch (e) { recorder = null; say(t('recfailed') + e.message); }
};
function recordLabel() {
  const s = recorder ? `${t('stop')} ${Math.floor(recorder.seconds / 60)}:${String(recorder.seconds % 60).padStart(2, '0')}` : t('record');
  if ($('record').textContent !== s) $('record').textContent = s;
  $('record').classList.toggle('on', !!recorder);
}

/* ---- the guide: by itself the first time, later from its button ---- */
const guide = new Guide($('guide'), $('ring'), t, () => prefs.set('guide', 'seen'));
$('help').onclick = () => guide.go(0);

function words() {
  lang = choice === 'auto' ? best(navigator.languages || [navigator.language]) : choice;
  document.documentElement.lang = lang;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  for (const e of document.querySelectorAll('[data-tip]')) { e.title = t(e.dataset.tip); e.firstElementChild.setAttribute('aria-label', e.title); }
  for (const id of ['color', 'size', 'ground']) $(id).setAttribute('aria-label', t(id));
  $('clean').textContent = t('clean');
  $('lang').options[0].textContent = `${t('auto')} (${T[best(navigator.languages || [navigator.language])].name})`;
  const version = emu ? `${t('firmware')} ${emu.pack.name} (${emu.pack.commit})` : '';
  $('version').textContent = version && version + '.';
  $('fw').textContent = version;
  if (emu) $('fw').href = `https://github.com/MegaTheLEGEND/Open-UV5R-Mini/commit/${emu.pack.commit}`;
  $('sound').textContent = t(speaker.on ? 'soundon' : 'soundoff');
  $('sound').setAttribute('aria-pressed', speaker.on);
  $('save').textContent = t('saveas');
  recordLabel();
  guide.words();
  $('find').placeholder = t('find');
  $('find').setAttribute('aria-label', t('find'));
  $('memorytext').textContent = t(stored ? 'kept' : 'notkept');
  showApps();
  battery();
  onair();
}
$('clean').onclick = $('back').onclick = clean;
$('title').oninput = $('text').oninput = caption;
$('battery').oninput = battery;
/* ---- what is on the air ---- */
const S = dbm => { const s = dbm + 93; return s > 0 ? `S9 +${s} dB` : `S${Math.max(0, Math.round(9 + s / 6))}`; };      // as on 2 m and 70 cm
function onair() {
  const dbm = +$('level').value, mhz = +$('freq').value.replace(',', '.');
  $('dbm').textContent = `${dbm} dBm, ${S(dbm)}`;
  if (air) air.set($('signal').checked && mhz > 0 ? { f: Math.round(mhz * 1e5), dbm, what: heard } : null);
}
function fromradio() { if (emu && emu.state === 'on') $('freq').value = (emu.selected() / 1e5).toFixed(5).replace(/0{1,2}$/, ''); onair(); }
$('fromradio').onclick = fromradio;
$('signal').onchange = () => { if ($('signal').checked && !$('freq').value) fromradio(); else onair(); };
$('freq').oninput = $('level').oninput = onair;
$('busy').onchange = () => { if (air) air.busy = $('busy').checked; };
$('packet').onclick = () => air && air.packet(0);
$('dtmf').onclick = () => { if (!emu) return; if (!$('signal').checked) { $('signal').checked = true; $('signal').onchange(); } setTimeout(() => emu.dtmf('123'), 400); };
for (const [id, { name }] of [['auto', { name: '' }], ...Object.entries(T)]) { const o = new Option(name, id); if (id !== 'auto') o.lang = id; $('lang').add(o); }
$('lang').value = choice;
$('lang').onchange = () => { choice = $('lang').value; prefs.set('lang', choice); words(); };
window.addEventListener('languagechange', words);
$('knob').onclick = $('power').onclick = () => { if (emu) { if (emu.state === 'on') emu.powerOff(); else emu.powerOn(); } };

/* ---- the screen and the clock ---- */
const ctx = $('lcd').getContext('2d'), image = ctx.createImageData(LCD, LCD);
let darkSince = 0;
let before = 0;
function frame(now) {
  if (emu) {
    emu.tones();                                // those of a fast run (opening an app) are not played
    emu.run(Math.min(now - before, 100));       // after a pause the radio goes on from where it was
    if (emu.starts !== power) { power = emu.starts; air.again(); }     // it was switched on anew
    air.tick();
    speaker.play(emu.ears, air.heard, emu.tones());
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
  // the firmware puts its light out after a while, which looks like a radio that is off
  const dark = !error && emu && emu.state === 'on' && !emu.lights.back, dim = $('dim');
  darkSince = dark ? darkSince || performance.now() : 0;
  const tell = dark && performance.now() - darkSince > 700 ? t('dim') : '';
  if (dim.textContent !== tell) dim.textContent = tell;
  dim.hidden = !tell;
  if (tell) dim.classList.toggle('over', $('stage').getBoundingClientRect().right - $('radio').getBoundingClientRect().right < 214);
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
  air = new Air(emu);
  apps = read(await load('apps/index.json'));
  if (prefs.get('guide') !== 'seen') guide.go(0);
  window.emulator = emu;                        // for the browser's console and tests/page_test.cjs
  air.busy = $('busy').checked;
  words();
} catch (e) { error = e.message; }
