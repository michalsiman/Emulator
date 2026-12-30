import { Emulator, LCD } from './emulator.js';
import * as shelf from './shelf.js';
import * as store from './store.js';
import * as sources from './sources.js';
import { Speaker } from './audio.js';
import { Air } from './air.js';
import { encode, MODES } from './sstv.js';
import { call } from './digital.js';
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

// The firmwares: where each one is, and where its two chips are kept. The others are forks with settings, menus and
// functions for apps of their own, so each is like another radio: nothing of the one gets into the other.
const FIRMWARES = {
  open: { name: 'Open UV-5R Mini', at: 'fw/', apps: 'apps/', headers: 'make/src.json', chips: 'flash', source: 'https://github.com/MegaTheLEGEND/Open-UV5R-Mini' },
  sq3a: { name: 'SQ3A Edition', at: 'sq3a/', apps: 'sq3a/apps/', headers: 'sq3a/src.json', chips: 'flash-sq3a', source: 'https://github.com/kosonowski/Open-UV5R-Mini-SQ3A' },
  bandit: { name: 'Bandit', at: 'bandit/', apps: 'bandit/apps/', headers: 'bandit/src.json', chips: 'flash-bandit', source: 'https://github.com/cvhviz/Open-UV5R-Mini' },
  hacked: { name: 'Hacked Edition', at: 'hacked/', apps: 'hacked/apps/', headers: 'hacked/src.json', chips: 'flash-hacked', source: 'https://github.com/fernandofatech/uv5r-mini-hacked' },
  ditos: { name: 'DitOS', at: 'ditos/', apps: 'ditos/apps/', headers: 'ditos/src.json', chips: 'flash-ditos', source: 'https://github.com/tylr-r/DitOS' },
  simple: { name: 'Chicago simple', at: 'simple/', apps: 'simple/apps/', headers: 'simple/src.json', chips: 'flash-simple', source: 'https://github.com/Chicago-Offline/Open-UV5R-Mini' },
};
let which = 'open';                             // the one that runs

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
let apps = [], from = [], chosen = null, busy = false;       // from: what sources.js read, by address
const note = s => { $('appnote').textContent = s; $('appnote').hidden = !s; };
const plain = s => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');      // [a link](its address): only its words
const why = e => (t(e.message) || e.message) + (e.detail ? ` (${e.detail})` : '');

// The newest of each name: those from an address first, then the page's own
function known() {
  const best = new Map();
  for (const a of from.flatMap(s => s.apps)) if (!best.has(a.name) || sources.newer(a.ver, best.get(a.name).ver) > 0) best.set(a.name, a);
  for (const a of apps) if (best.has(a.name) && sources.newer(a.ver, best.get(a.name).ver) >= 0) best.delete(a.name);
  return [...best.values(), ...apps.filter(a => !best.has(a.name))];
}
const stale = (a, here) => !!here && sources.newer(a.ver, here.ver) > 0;
function updates() {                            // those in the radio that there is a newer version of
  const here = new Map(shelf.list(emu.ext).map(a => [a.name, a]));
  return known().filter(a => stale(a, here.get(a.name)));
}

function showApps() {
  if (!emu) return;
  const here = new Map(shelf.list(emu.ext).map(a => [a.name, a]));
  // those added from a file are not in the list the page came with
  const ours = known(), all = [...ours, ...[...here.values()].filter(a => !ours.some(b => b.name === a.name)).map(a => ({ name: a.name, title: a.name, ver: a.ver, text: '', warn: '' }))];
  const q = $('find').value.trim().toLowerCase();
  $('applist').replaceChildren(...all.filter(a => !q || `${a.name} ${a.title} ${a.text} ${a.cat}`.toLowerCase().includes(q)).map(a => {
    const li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span');
    b.append(a.title, s);
    if (stale(a, here.get(a.name))) { s.textContent = t('hasnew'); s.className = 'new'; } else if (here.has(a.name)) { s.textContent = t('installed'); s.className = 'in'; }
    b.setAttribute('aria-pressed', a.name === chosen?.name);
    b.onclick = () => { chosen = a; note(''); showApps(); if (/^(SSTV|P25|NXDN|DMR)$/.test(a.name)) $('hw').open = true; };
    li.append(b);
    return li;
  }));
  chosen = all.find(a => a.name === chosen?.name) || null;
  $('app').hidden = !chosen;
  $('sources').hidden = $('check').hidden = !from.length;
  $('sources').replaceChildren(...from.map(s => {
    const li = document.createElement('li'), a = document.createElement('span'), x = document.createElement('button');
    a.title = s.address;
    a.textContent = s.address.replace(/^https?:\/\/(www\.)?(github\.com\/)?/i, '');
    x.textContent = '×';
    x.title = t('forget');
    x.setAttribute('aria-label', `${t('forget')}: ${s.address}`);
    x.onclick = () => { from = from.filter(y => y !== s); sources.save(from).catch(() => {}); note(''); showApps(); };
    li.append(a, x);
    return li;
  }));
  const n = updates().length;
  $('updateall').hidden = !n;
  $('updateall').textContent = `${t('update')} (${n})`;
  for (const id of ['urladd', 'check', 'updateall', 'appopen', 'appupdate', 'appremove', 'appfile', 'lcdlang', 'which']) $(id).disabled = busy;
  if (!chosen) return;
  $('appname').textContent = chosen.title;
  const old = here.get(chosen.name), fresh = stale(chosen, old);
  $('appupdate').hidden = !fresh;
  $('appver').textContent = [fresh ? `${old.ver} → ${chosen.ver}` : chosen.ver, chosen.author].filter(Boolean).join(', ');
  $('apptext').textContent = plain(chosen.text);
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
// What is being done, in a box over the radio: text, and how much of it (0 to 1) when that is known. '': nothing
let doingNow = '', doingLater = 0;
function doing(text, part = null) {
  const box = $('doing'), bar = box.querySelector('progress');
  note(text);
  bar.hidden = part === null;
  if (part !== null) bar.value = Math.round(part * 100);
  box.querySelector('strong').textContent = text + (part === null ? '' : ` ${Math.round(part * 100)} %`);
  if (!!text === !!doingNow) return;
  doingNow = text;
  clearTimeout(doingLater);
  if (text) doingLater = setTimeout(() => { box.hidden = false; }, 250); else box.hidden = true;     // not for what is done at once
}

// One thing at a time: reading an address or building an app takes a while, and the radio runs on meanwhile
async function work(word, f) {
  if (busy || !emu) return;
  busy = true;
  doing(word && t(word));
  showApps();
  let end = '';
  try { end = await f() || ''; } catch (e) { end = why(e); }
  busy = false;
  doing('');
  note(end);
  showApps();
}
const firmware = async () => JSON.parse(new TextDecoder().decode(await load(FIRMWARES[which].headers)));
async function install(...list) {               // all of them are there before the radio is touched
  const bins = [];
  for (const a of list) bins.push(await binOf(a));
  let wrong = null;
  const names = emu.change(x => bins.map(b => { try { return shelf.put(x, b); } catch (e) { wrong = e; return ''; } }));
  start();                                      // also when one of several had no room
  if (wrong) throw wrong;
  return names[0];
}
async function binOf(a) {
  const bin = a.file ? await load(FIRMWARES[which].apps + a.file) : await sources.image(a, firmware, (word, part) => doing(word === 'building' ? `${a.title}: ${t(word)}` : t(word), part));
  fits(bin);
  return bin;
}
// A built app is for this firmware: a fork (tools/fork.py) shares only its first functions for apps with the original
function fits(bin) {
  const { count } = shelf.look(bin), { common, functions } = emu.pack;
  if (common && count > common && count !== functions) throw new Error('otherfirmware');
}
$('updateall').onclick = () => work('', async () => { const all = updates(); await install(...all); return all.map(a => `${a.title} ${a.ver}`).join('\n'); });
$('appupdate').onclick = () => { const a = chosen; work('', async () => { await install(a); return `${a.title} ${a.ver}`; }); };
$('urlform').onsubmit = e => {
  e.preventDefault();
  const typed = $('url').value.trim();
  if (typed) work('reading', async () => {
    const s = await sources.read(typed);
    from = [s, ...from.filter(x => x.address !== s.address)];
    await sources.save(from).catch(() => {});
    $('url').value = $('find').value = '';
    chosen = s.apps[0];
    if (s.apps.length > 1) return `${t('found')} ${s.apps.length}`;
    const name = await install(s.apps[0]);      // one app: that is the one that was wanted
    return emu.openApp(name) ? t('added') + name : t('cannotopen');
  });
};
// Is there something newer at the addresses? Asked with the button, and once a day when the page opens
async function askAgain() {
  const now = [];
  let wrong = null;
  for (const s of from) try { now.push(await sources.read(s.address, s)); } catch (e) { now.push(s); wrong = e; }
  from = now;
  await sources.save(from).catch(() => {});
  if (wrong) throw wrong;
}
$('check').onclick = () => work('reading', async () => {
  await askAgain();
  const all = updates();
  return all.length ? `${t('hasnew')}: ${all.map(a => a.title).join(', ')}` : t('uptodate');
});
$('appopen').onclick = () => { const a = chosen; work('', async () => {
    if (!shelf.list(emu.ext).some(b => b.name === a.name)) await install(a);
    else if (emu.state !== 'on') { emu.powerOn(); emu.pass(4000); }
    if (!emu.openApp(a.name)) return t('cannotopen');
  });
};
$('appremove').onclick = () => { note(''); emu.change(x => shelf.remove(x, chosen.name)); start(); };
$('appcaption').onclick = () => { $('title').value = chosen.title; $('text').value = plain(chosen.text).slice(0, 240).replace(/([.!?]) [^.!?]*$/, '$1'); caption(); };
$('appfile').onclick = () => $('appfileinput').click();
$('appfileinput').onchange = async () => {
  const f = $('appfileinput').files[0];
  $('appfileinput').value = '';
  if (!f || !emu) return;
  try {
    const bin = new Uint8Array(await f.arrayBuffer());
    fits(bin);                                  // before anything is changed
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
  store.keep(FIRMWARES[which].chips, emu.flash()).then(() => { if (!stored) { stored = true; words(); } }, () => { if (stored) { stored = false; words(); } });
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
const told = {};
function tell(id, s) { $(id).textContent = s; $(id).hidden = false; clearTimeout(told[id]); told[id] = setTimeout(() => { $(id).hidden = true; }, 6000); }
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
  versionWords();
  $('lang').options[0].textContent = `${t('auto')} (${T[best(navigator.languages || [navigator.language])].name})`;
  const version = emu ? `${which === 'open' ? t('firmware') : FIRMWARES[which].name} ${emu.pack.name} (${emu.pack.commit})` : '';
  $('version').textContent = version && version + '.';
  $('sstvpic').setAttribute('aria-label', t('picture'));
  $('sstvmode').setAttribute('aria-label', 'SSTV');
  $('digitalkind').setAttribute('aria-label', t('digitalkind'));
  $('url').placeholder = 'https://github.com/…';
  $('fw').textContent = version;
  if (emu) $('fw').href = `${FIRMWARES[which].source}/commit/${emu.pack.commit}`;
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
/* ---- the audio wire, and SSTV pictures for it ---- */
const card = $('card').getContext('2d', { willReadFrequently: true });
let own = null;                                 // the picture somebody chose, an ImageBitmap
function drawCard(c, w, h) {                     // the test card or that one, filling w x h
  c.fillStyle = '#000';
  c.fillRect(0, 0, w, h);
  if (own && $('sstvpic').value === 'file') {
    const k = Math.max(w / own.width, h / own.height);
    c.drawImage(own, (w - own.width * k) / 2, (h - own.height * k) / 2, own.width * k, own.height * k);
    return;
  }
  const bars = ['#fff', '#ff0', '#0ff', '#0f0', '#f0f', '#f00', '#00f', '#000'], k = w / 320;
  bars.forEach((b, n) => { c.fillStyle = b; c.fillRect(n * w / 8, 0, w / 8 + 1, h * 0.42); });
  const grey = c.createLinearGradient(0, 0, w, 0);
  grey.addColorStop(0, '#000');
  grey.addColorStop(1, '#fff');
  c.fillStyle = grey;
  c.fillRect(0, h * 0.42, w, h * 0.12);
  c.fillStyle = '#12324a';
  c.fillRect(0, h * 0.54, w, h);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#ffc531';
  c.font = `700 ${34 * k}px system-ui, sans-serif`;
  c.fillText('OPEN UV-5R MINI', w / 2, h * 0.67);
  c.fillStyle = '#fff';
  c.font = `600 ${26 * k}px system-ui, sans-serif`;
  c.fillText('SSTV TEST', w / 2, h * 0.84);
}
const preview = () => drawCard(card, 320, 240);
$('wire').checked = prefs.get('wire') === 'on';
$('wire').onchange = () => { prefs.set('wire', $('wire').checked ? 'on' : 'off'); if (emu) emu.wire = $('wire').checked; };
$('sstvpic').onchange = () => { if ($('sstvpic').value === 'file') { $('sstvinput').click(); if (!own) $('sstvpic').value = 'card'; } preview(); };
$('sstvinput').onchange = async () => {
  const f = $('sstvinput').files[0];
  $('sstvinput').value = '';
  if (!f) return;
  try { own = await createImageBitmap(f); $('sstvpic').value = 'file'; preview(); } catch { alert(t('badpicture')); }
};
let sending = false;
$('sstv').onclick = () => {
  if (!air) return;
  if (air.show) { const was = air.show.what; air.send(null); if (was === 'sstv') return; }
  const mode = $('sstvmode').value, { w, h } = MODES[mode], c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = w;
  c.height = h;
  drawCard(x, w, h);
  const sound = encode(x.getImageData(0, 0, w, h).data, mode);
  if (air.send(sound, +$('level').value)) speaker.sent(sound);
};
const soldered = () => { if (!$('wire').checked) { $('wire').checked = true; $('wire').onchange(); } };        // without it the apps say who calls, and are silent
let calls = null;
$('digital').onclick = async () => {
  if (!air) return;
  if (air.show) { const was = air.show.what; air.send(null); if (was === 'digital') return; }
  soldered();
  calls ??= JSON.parse(new TextDecoder().decode(await load('digital.json')));
  const sound = call(calls, $('digitalkind').value);
  if (air.send(sound, +$('level').value, 'digital')) speaker.sent(sound);
};
function sentLabels() {
  const s = air?.show, clock = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
  for (const [id, stop] of [['sstv', 'sstvstop'], ['digital', 'digitalstop']]) {
    const now = s?.what === id ? `${t(stop)} ${clock(emu.ms - s.from)} / ${clock(s.ms)}` : t(id);
    if ($(id).textContent !== now) $(id).textContent = now;
  }
  if (sending && !s) speaker.sent(null);
  sending = !!s;
}
preview();

$('busy').onchange = () => { if (air) air.busy = $('busy').checked; };
$('packet').onclick = () => {
  if (!air) return;
  const s = air.packet(0);                      // somebody else each time
  tell('packetnote', `${s.call}: ${s.lat.toFixed(3)}° N, ${s.lon.toFixed(3)}° E`);
};
$('dtmf').onclick = () => { if (!emu) return; if (!$('signal').checked) { $('signal').checked = true; $('signal').onchange(); } setTimeout(() => emu.dtmf('123'), 400); };
for (const [id, { name }] of [['auto', { name: '' }], ...Object.entries(T)]) { const o = new Option(name, id); if (id !== 'auto') o.lang = id; $('lang').add(o); }
$('lang').value = choice;
// the languages of the radio's own display (tools/firmware.py); in the single file only the first is there
const SPEAKS = { en: 'English', cs: 'Čeština', de: 'Deutsch', es: 'Español', fr: 'Français', it: 'Italiano', pl: 'Polski', ru: 'Русский', tr: 'Türkçe' };
$('lcdlang').append(...Object.entries(SPEAKS).map(([id, name]) => new Option(name, id)));
$('which').append(...Object.entries(FIRMWARES).map(([id, f]) => new Option(f.name, id)));
// the list says the version of each; a branch without versions has the day of its last change
async function versions() {
  await Promise.all(Object.entries(FIRMWARES).map(async ([id, f]) => { f.version ??= await load(f.at + 'firmware.json').then(b => read(b).name, () => undefined); }));
  versionWords();
}
function versionWords() {
  for (const o of $('which').options) {
    const f = FIRMWARES[o.value], day = /^\d{4}-\d\d-\d\d$/.test(f.version);
    o.textContent = f.version ? `${f.name} ${day ? new Date(f.version + 'T12:00').toLocaleDateString(lang) : f.version}` : f.name;
  }
}
$('whichline').hidden = !!window.FILES;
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
    const voice = emu.voice();
    if (voice) speaker.voice(voice, 0.8);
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
  sentLabels();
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
const read = b => JSON.parse(new TextDecoder().decode(b));
// The radio with that firmware, and with these chips. speaks: the language of the display of Open UV-5R Mini ('en': the one in
// fw/ itself); SQ3A Edition and Hacked Edition have theirs in the radio's own menu, the others only English
async function turnOn(kind, speaks, flash) {
  const f = FIRMWARES[kind], at = kind !== 'open' || speaks === 'en' ? f.at : `${f.at}${speaks}/`;
  const [wasm, pack, bin] = await Promise.all(['emu.wasm', at + 'firmware.json', at + 'firmware.bin'].map(load));
  const list = read(await load(f.apps + 'index.json'));
  emu = await Emulator.create(wasm, read(pack), bin, flash);
  if (which !== kind) chosen = null;
  which = kind;
  apps = list;
  $('which').value = kind;
  $('lcdlang').value = emu.pack.lang || 'en';
  $('lcdline').hidden = !!window.FILES || kind !== 'open';
  seen = emu.writes;
  power = null;
  air = new Air(emu);
  air.busy = $('busy').checked;
  emu.wire = $('wire').checked;
  emu.battery(+$('battery').value);             // before it starts: Bandit takes its time to believe another voltage
  window.emulator = emu;                        // for the browser's console and tests/page_test.cjs
}
$('lcdlang').onchange = () => {
  const wanted = $('lcdlang').value;
  $('lcdlang').blur();                          // the keyboard is the radio's again
  work('loading', async () => {
    try {
      await turnOn('open', wanted, emu.flash());     // settings, channels and apps stay
      prefs.set('lcdlang', wanted);
      start();
    } finally { $('lcdlang').value = emu.pack.lang || 'en'; words(); }
  });
};
const chips = async kind => { try { return await store.kept(FIRMWARES[kind].chips) || null; } catch { stored = false; return null; } };
const speaks = () => !window.FILES && prefs.get('lcdlang') in SPEAKS ? prefs.get('lcdlang') : 'en';
$('which').onchange = () => {
  const wanted = $('which').value;
  $('which').blur();
  work('loading', async () => {
    try {
      if (stored) await store.keep(FIRMWARES[which].chips, emu.flash());      // what this one has, before the other comes
      await turnOn(wanted, speaks(), await chips(wanted));
      prefs.set('firmware', wanted);
      start();
    } finally { $('which').value = which; words(); }
  });
};
try {
  const kind = !window.FILES && prefs.get('firmware') in FIRMWARES ? prefs.get('firmware') : 'open', flash = await chips(kind);
  try { await turnOn(kind, speaks(), flash); } catch (e) { if (kind === 'open' && speaks() === 'en') throw e; await turnOn('open', 'en', await chips('open')); }
  from = await sources.load();
  if (prefs.get('guide') !== 'seen') guide.go(0);
  words();
  if (!window.FILES) versions();
  const add = new URLSearchParams(location.search).get('add');     // a link that fills in the box: ?add=someone/apps
  if (add) { $('url').value = add; $('apps').scrollIntoView(); }
  if (from.some(s => Date.now() - s.at > 86400e3)) askAgain().catch(() => {}).then(showApps);
} catch (e) { error = e.message; }
