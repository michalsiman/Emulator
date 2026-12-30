// The emulated radio: web/emu.wasm (core/) with a firmware image in it. No page here, so Node can run it too.

export const LCD = 128;
const EXT_LEN = 0x200000, NOR_LEN = 0x100000;
const STRIDE = 162, LEFT = 32;                  // the panel's picture memory; the glass shows columns 32..159

// What a new radio has in its outside flash, as far as the firmware needs it: it saves the VFOs only where it finds some.
// Made up here from the layout in src/store/settings.h, not taken from a radio. A: 145.500, B: 433.500 MHz.
function factory(ext) {
  const slot = (at, bytes) => {                 // with the CRC-16/XMODEM of its bytes after them
    let c = 0;
    for (const x of bytes) {
      c ^= x << 8;
      for (let k = 0; k < 8; k++) c = (c & 0x8000 ? c << 1 ^ 0x1021 : c << 1) & 0xFFFF;
    }
    ext.set([...bytes, c & 255, c >> 8], at);
  };
  const vfo = f => { const r = new Array(32).fill(0); [...String(f).padStart(8, '0')].forEach((d, k) => r[k] = +d); r[19] = 4; r[31] = 0xA3; return r; };
  slot(0x8010, [...vfo(14550000), ...vfo(43350000)]);
  const set = new Array(0x5E).fill(0);
  // squelch, power save, backlight, dual watch, transmit limit, beep, scan mode, side, both in VFO mode, menu exit
  for (const [k, v] of [[0, 3], [1, 1], [3, 3], [4, 1], [5, 8], [6, 1], [10, 1], [0x18, 1], [0x1A, 0x11], [0x21, 1]]) set[k] = v;
  slot(0x9010, set);
}

export class Emulator {
  // wasm: the bytes of emu.wasm; pack: firmware.json; image: firmware.bin
  // flash: what flash() gave before, or null for a radio as new
  static async create(wasm, pack, image, flash = null) {
    const { instance } = await WebAssembly.instantiate(wasm, {});
    return new Emulator(instance.exports, pack, image, flash);
  }

  constructor(x, pack, image, flash) {
    this.x = x;
    this.pack = pack;
    const ids = {};
    for (let k = 0; k < x.emu_hook_count(); k++) ids[this.text(x.emu_hook_name(k))] = k;
    for (const [at, name, system] of [...pack.hooks, ...pack.page]) {
      if (!(name in ids) || !x.emu_hook(at, ids[name], system)) throw new Error('firmware.json: ' + name);
    }
    pack.ramfuncEnd.forEach((end, k) => x.emu_ramfunc_end(k, end));
    if (pack.wireclock) x.emu_wire_clock(pack.wireclock);
    if (pack.wirechoice) x.emu_wire_choice(...pack.wirechoice);
    this.image = image;
    this.sum = image.reduce((n, b) => Math.imul(n, 31) + b >>> 0, 0).toString(16);     // the same commit can be built anew
    this.reset(flash);
    this.powerOn();
  }

  // Both flash chips as new, or as they were. The chip inside the processor holds the firmware: it is taken only when it
  // was kept with this same firmware. The outside one holds settings, channels and apps.
  reset(flash = null) {
    const { x } = this;
    this.ext.fill(0xFF);
    if (flash) this.ext.set(flash.ext.subarray(0, EXT_LEN));
    else factory(this.ext);
    if (flash?.nor && flash.firmware === this.firmware) this.nor.set(flash.nor);
    else {
      this.nor.fill(0xFF);
      this.nor.set(this.image, 0x4100);
      x.emu_install(this.image.length);
    }
    this.kept = this.writes;
  }

  get firmware() { return this.pack.commit + '-' + this.sum + (this.pack.lang ? '-' + this.pack.lang : ''); }
  get ext() { return this.bytes.subarray(this.x.emu_ext(), this.x.emu_ext() + EXT_LEN); }
  get nor() { return this.bytes.subarray(this.x.emu_nor(), this.x.emu_nor() + NOR_LEN); }
  get writes() { return this.x.emu_nor_writes() + this.x.emu_ext_writes(); }

  // A copy of both chips, to keep
  flash() { return { firmware: this.firmware, ext: this.ext.slice(), nor: this.nor.slice() }; }

  // Work on the outside flash with the radio off, then on again, as after an update
  change(f) {
    const r = f(this.ext);
    this.powerOn();
    return r;
  }

  // The programming cable: text or bytes in; what the radio sent since the last time comes back
  cable(data = '') {
    const b = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    for (const c of b) this.x.emu_uart_put(c);
    const n = this.x.emu_uart_take(), at = this.x.emu_uart_out();
    return String.fromCharCode(...this.bytes.subarray(at, at + n));
  }

  get bytes() { return new Uint8Array(this.x.memory.buffer); }

  text(at) {
    const b = this.bytes.subarray(at);
    return new TextDecoder().decode(b.subarray(0, b.indexOf(0)));
  }

  powerOn() {
    this.x.emu_power_on(1);
    this.starts = (this.starts || 0) + 1;
    this.goal = undefined;
    this.sound(-1, null);
    this.state = 'on';
    if (this.down >= 0) this.key(this.down);    // held while it was switched on: EXIT is the firmware's safe mode
  }

  powerOff() { this.state = 'off'; }

  // Lets `ms` of the radio's time pass. At most `most` instructions at once, so that a slow machine falls behind
  // instead of freezing the page.
  run(ms, most = 40e6) {
    if (this.state !== 'on') return;
    // The firmware looks at the clock now and then, in heavy work only every 30 ms: what one run went too far, the next waits
    const now = this.x.emu_clock();
    this.goal = Math.max(now - 100, Math.min(now, this.goal ?? now) + ms);
    if (this.goal <= now) return;
    this.feed(this.goal - now);
    const r = this.x.emu_run(this.goal, most);
    if (r === 2) this.powerOn();                // the firmware restarted the chip
    if (r === 3) this.state = 'stopped';
    if (r === 4) this.state = 'off';            // it let go of its own power latch
  }

  // The next ones let the radio's time pass by themselves, faster than real time.
  pass(ms) { for (let t = 0; t < ms && this.state === 'on'; t += 16) this.run(16); }

  press(code, held = 80) {
    this.key(code);
    this.pass(held);
    this.keyUp();
    this.pass(250);
  }

  // A line for the firmware's cable commands ("!state", "!screen"): the lines it answers, or null when it does not
  // answer (an app has the cable)
  ask(line) {
    this.cable();
    this.cable(line + '\r\n');
    let got = '';
    for (let n = 0; n < 100 && !/^@(ok|err)/m.test(got); n++) {
      this.pass(16);
      got += this.cable();
    }
    return /^@ok/m.test(got) ? got.split(/\r?\n/).filter(l => l && !/^@ok/.test(l)).map(l => l.replace(/^@/, '')) : null;
  }

  // Back to the main screen. An app that has the cable does not answer: EXIT alone has to do.
  home() {
    for (let k = 0; k < 8; k++) {
      if (/screen MAIN/.test(this.ask('!state') || '')) return true;
      this.press(8);
    }
    return false;
  }

  // Opens an app from the radio's own menu: under APPS, or BLUETOOTH. false: it is not there, or something is in the way.
  openApp(name) {
    const MENU = 5, DOWN = 7, digit = [16, 9, 10, 11, 13, 14, 15, 17, 18, 19];
    const rows = () => (this.ask('!screen') || []).map(l => /^\w\w\|(.*)\|$/.exec(l)?.[1].trim() || '');
    const menu = () => {                        // DitOS has a quick menu before it, where 6 is ALL SETTINGS
      this.press(MENU);
      if (this.pack.menu === 'ditos') { this.pass(500); this.press(digit[6]); this.pass(1500); }
    };
    const go = number => {                      // the menu from its start, at that item
      if (!this.home()) return;
      menu();
      for (const c of number) this.press(digit[+c]);
      this.pass(1500);
    };
    if (!this.home()) return false;
    menu();
    if (this.pack.menu === 'hacked') return this.openRow(name, rows, digit, [[0, 6], [0, 5]], 1, 7);
    if (rows()[1] === 'MENU') return this.openRow(name, rows, digit, [[4], [7]], 2, 5);
    // APPS and BLUETOOTH are the fourth and the fifth part, whatever they are called in the display's language
    const parts = rows().map(l => / (\d+)-(\d+)$/.exec(l)).filter(Boolean).slice(3, 5);
    if (!parts.length) return this.openIn(name, rows, digit);
    const as = new RegExp(`^(\\d+?)\\s*${name.replace(/[^\w ]/g, '\\$&')}$`);
    for (const [, from, to] of parts) {
      go(from);
      for (let n = +from; n <= +to; n += 6) {
        const at = rows().map(l => as.exec(l)).find(Boolean)?.[1];
        if (at) {
          go(at);
          this.press(MENU);
          return true;
        }
        for (let k = 0; k < 6; k++) this.press(DOWN);
      }
    }
    this.home();
    return false;
  }

  // What an app is called in the menu: its name, or one of the firmware's own translations of it
  called(name) { return [name, ...[this.pack.names?.[name] ?? []].flat()].map(n => n.replace(/[^\w .]/g, '\\$&')).join('|'); }

  // The same in Bandit (part 4 of its menu, UTILITIES, and part 7, BLUETOOTH) and in Hacked Edition (0 and then 6, APPS, or 5):
  // each a list, with that many rows on the display from that one on
  openRow(name, rows, digit, parts, top, many) {
    const as = new RegExp(`^(?:\\d+ )?(?:${this.called(name)})(?:\\s+[A-Z]{3}|\\s*V\\d+\\.\\d+>?|\\s*>)?$`);
    for (const part of parts) {
      if (!this.home()) return false;
      this.press(5);
      this.pass(500);
      for (const c of part) {
        this.press(digit[c]);
        this.pass(1200);
      }
      let start = null;
      for (let at = 0; at < 70; at++) {         // at: the row that is chosen
        const now = rows().slice(top, top + many);
        start ??= now[0];
        if (at > many && now[0] === start) break;    // from the start again
        const k = now.findIndex(l => as.test(l));
        if (k >= 0) {
          for (let to = Math.max(0, at - many + 1) + k; at < to; at++) this.press(7);
          this.press(5);
          return true;
        }
        this.press(7);
      }
    }
    this.home();
    return false;
  }

  // The same in SQ3A Edition: APPS is part 1 of its menu and BLUETOOTH part 8, and in Polish the apps have names of its own
  openIn(name, rows, digit) {
    const as = new RegExp(`^(\\d+) (?:${this.called(name)})$`);
    for (const part of [1, 8]) {
      if (!this.home()) return false;
      for (const c of [5, digit[part]]) this.press(c);
      this.pass(1500);
      let head = '', at = -1;
      for (let n = 0; n < 12; n++) {
        const now = rows(), [, title, where] = /^(.*?)\s+(\d+)\/\d+$/.exec(now[0]) || [];
        if (!title || (head && title !== head) || +where <= at) break;     // the next part, or from the start again
        [head, at] = [title, +where];
        const found = now.map(l => as.exec(l)).find(Boolean)?.[1];
        if (found) {
          for (const c of found) this.press(digit[+c]);
          this.pass(1500);
          this.press(5);
          return true;
        }
        for (let k = 0; k < 6; k++) this.press(7);
      }
    }
    this.home();
    return false;
  }

  get message() { return this.text(this.x.emu_message()); }
  get ms() { return this.x.emu_clock(); }

  key(code) { this.down = code; this.x.emu_key(code, 0); }
  keyUp() { this.down = -1; this.x.emu_key_up(6); }             // the firmware must see it a few times before it counts
  ptt(mask) { this.x.emu_ptt(mask); }           // 1: PTT-A, 2: PTT-B
  signal(f) { this.x.emu_signal(f); }           // 1: a strong one on every frequency, 0: only the stations
  station(k, f, dbm, ctcss = 0) { this.x.emu_station(k, f, dbm, ctcss); }      // f in 10 Hz (0: gone), ctcss in 0.1 Hz
  get heardStation() { return this.state === 'on' ? this.x.emu_heard() : -1; }        // its number, 24 for signal(1), -1 none
  get tuned() { return this.x.emu_bk(0x38) & 0xFFFF | this.x.emu_bk(0x39) << 16; }

  // A packet for the chip's modem. make(twice) gives the FIFO's bytes: with two samples a bit when the firmware listens so
  packet(f, make) {
    const b = make(this.x.emu_bk(0x72) === 24778);
    this.bytes.set(b, this.x.emu_fsk());
    this.x.emu_fsk_put(b.length, f, 4000);
  }

  dtmf(text) { for (const c of text) { const k = '0123456789ABCD*#'.indexOf(c); if (k >= 0) this.x.emu_dtmf(k); } }

  // The frequency on the selected side, in 10 Hz. Dual watch looks at the other side in turns, so this waits for it
  selected() {
    const mhz = +(/freq (\d+\.\d+)/.exec((this.ask('!state') || []).join(' '))?.[1] || 0);
    for (let k = 0; k < 60; k++) {
      if (!mhz || Math.abs(this.tuned / 1e5 - mhz) < 0.001) return this.tuned;
      this.pass(10);
    }
    return Math.round(mhz * 1e5);
  }
  battery(volts) { this.x.emu_battery(Math.round(volts / 0.010875)); }

  // The receive-audio wire, a change to the radio: is it there?
  set wire(on) { this.wired = on; this.x.emu_wire_set(on ? 1 : 0, this.track ? this.track.station : -1); }
  get wire() { return !!this.wired; }
  get tuned() { return this.x.emu_tuned(); }    // where the receiver is, in 10 Hz

  // The sound (24 000 a second, Int16Array) of a station from now on, as the wire carries it; null: no more
  sound(station, samples) {
    this.track = samples && { station, samples, from: this.x.emu_clock() * 24, at: 0 };
    this.x.emu_wire_has(0, 0);
    this.wire = this.wire;
  }

  // the next of it into the core's ring, a little more than the time that is about to pass
  feed(ms) {
    const s = this.track, x = this.x;
    if (!s) return;
    const size = x.emu_wire_size(), ring = new Int16Array(x.memory.buffer, x.emu_wire(), size);
    const to = Math.min(s.samples.length, (x.emu_clock() + Math.min(ms, 1000) + 500) * 24 - s.from);
    for (; s.at < to; s.at++) ring[(s.from + s.at) % size] = s.samples[s.at];
    x.emu_wire_has(Math.max(s.from, s.from + s.at - size), s.from + s.at);
  }

  get lights() {
    const b = this.x.emu_port_b(), on = this.state === 'on';
    return { lamp: on && !!(b & 1 << 6), back: on && !!(b & 1 << 7), green: on && !!(b & 1 << 9), red: on && !!(this.x.emu_port_r() & 1) };
  }

  get transmits() { return this.state === 'on' && !!(this.x.emu_bk(0x30) & 2); }

  // The speaker: open (its amplifier is on and the receiver is heard), how loud (0 to 1), and whether there is a signal
  get ears() {
    const { x } = this;
    return { open: this.state === 'on' && !this.transmits && !!(x.emu_port_b() & 1 << 8) && !!(x.emu_bk(0x47) >> 8 & 15),
      // the gain, and the chip's own DAC gain: apps that decode a signal set that to 0, and it is hardly heard
      volume: (x.emu_bk(0x48) >> 4 & 63) / 63 * (x.emu_bk(0x48) & 15 ? 1 : 0.03), signal: this.heardStation >= 0 };
  }

  // An app's own sound since the last time: decoded voice, 8 000 samples a second
  voice() {
    const n = this.x.emu_pcm_take();
    return n ? new Int16Array(this.x.memory.buffer, this.x.emu_pcm(), n).slice() : null;
  }

  // The tones begun since the last time: {at (ms from now, below 0: ago), hz, hz2, ms}; one ends the one before it
  tones() {
    const n = this.x.emu_tones_take(), v = new Uint32Array(this.x.memory.buffer, this.x.emu_tones(), 4 * n), now = this.ms;
    return Array.from({ length: n }, (_, k) => ({ at: v[4 * k] - now, hz: v[4 * k + 1], hz2: v[4 * k + 2], ms: v[4 * k + 3] }));
  }

  // The picture into an RGBA array of 128 x 128
  draw(rgba) {
    const p = new Uint16Array(this.x.memory.buffer, this.x.emu_lcd(), STRIDE * STRIDE);
    const on = this.state !== 'off' && this.lights.back;
    for (let y = 0, o = 0; y < LCD; y++) {
      for (let x = 0; x < LCD; x++, o += 4) {
        const c = on ? p[y * STRIDE + x + LEFT] : 0;
        rgba[o] = (c >> 11) * 255 / 31;
        rgba[o + 1] = (c >> 5 & 63) * 255 / 63;
        rgba[o + 2] = (c & 31) * 255 / 31;
        rgba[o + 3] = 255;
      }
    }
  }
}
