// The emulated radio: web/emu.wasm (core/) with a firmware image in it. No page here, so Node can run it too.

export const LCD = 128;
const STRIDE = 162, LEFT = 32;                  // the panel's picture memory; the glass shows columns 32..159

export class Emulator {
  // wasm: the bytes of emu.wasm; pack: firmware.json; image: firmware.bin
  static async create(wasm, pack, image) {
    const { instance } = await WebAssembly.instantiate(wasm, {});
    return new Emulator(instance.exports, pack, image);
  }

  constructor(x, pack, image) {
    this.x = x;
    this.pack = pack;
    const ids = {};
    for (let k = 0; k < x.emu_hook_count(); k++) ids[this.text(x.emu_hook_name(k))] = k;
    for (const [at, name, system] of [...pack.hooks, ...pack.page]) {
      if (!(name in ids) || !x.emu_hook(at, ids[name], system)) throw new Error('firmware.json: ' + name);
    }
    pack.ramfuncEnd.forEach((end, k) => x.emu_ramfunc_end(k, end));
    this.bytes.fill(0xFF, x.emu_ext(), x.emu_ext() + 0x200000);
    this.bytes.set(image, x.emu_nor() + 0x4100);
    x.emu_install(image.length);
    this.powerOn();
  }

  get bytes() { return new Uint8Array(this.x.memory.buffer); }

  text(at) {
    const b = this.bytes.subarray(at);
    return new TextDecoder().decode(b.subarray(0, b.indexOf(0)));
  }

  powerOn() {
    this.x.emu_power_on(1);
    this.state = 'on';
  }

  powerOff() { this.state = 'off'; }

  // Lets `ms` of the radio's time pass. At most `most` instructions at once, so that a slow machine falls behind
  // instead of freezing the page.
  run(ms, most = 40e6) {
    if (this.state !== 'on') return;
    const r = this.x.emu_run(this.x.emu_clock() + ms, most);
    if (r === 2) this.powerOn();                // the firmware restarted the chip
    if (r === 3) this.state = 'stopped';
    if (r === 4) this.state = 'off';            // it let go of its own power latch
  }

  get message() { return this.text(this.x.emu_message()); }
  get ms() { return this.x.emu_clock(); }

  key(code) { this.x.emu_key(code, 0); }
  keyUp() { this.x.emu_key_up(6); }             // the firmware must see it a few times before it counts
  ptt(mask) { this.x.emu_ptt(mask); }           // 1: PTT-A, 2: PTT-B
  signal(f) { this.x.emu_signal(f); }           // 0: none, 1: on every frequency, else in 10 Hz
  battery(volts) { this.x.emu_battery(Math.round(volts / 0.010875)); }

  get lights() {
    const b = this.x.emu_port_b(), on = this.state === 'on';
    return { lamp: on && !!(b & 1 << 6), back: on && !!(b & 1 << 7), green: on && !!(b & 1 << 9), red: on && !!(this.x.emu_port_r() & 1) };
  }

  get transmits() { return this.state === 'on' && !!(this.x.emu_bk(0x30) & 2); }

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
