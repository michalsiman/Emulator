// What is on the air around the emulated radio: your own signal, a busy band of made-up stations, packets and DTMF.
// Frequencies are in 10 Hz, as in the firmware. Nothing here is a real station: the call sign in packets is N0CALL.

export const OWN = 0;                           // the station you control
const BUSY = 1;                                 // the others start here

// [frequency, dBm, what it carries, seconds between starts, seconds on, first start, CTCSS in 0.1 Hz]
export const BAND = [
  [14480000, -84, 'packet', 9, 0.9, 3, 0],
  [14550000, -93, 'talk', 17, 6, 1, 0],
  [14556250, -109, 'talk', 29, 8, 12, 0],
  [14565000, -76, 'talk', 23, 9, 7, 885],
  [14572500, -101, 'morse', 37, 6, 5, 0],
  [14578750, -88, 'talk', 41, 7, 21, 1230],
  [43350000, -97, 'talk', 19, 5, 9, 0],
  [43357500, -106, 'morse', 31, 6, 2, 0],
  [43880000, -86, 'talk', 27, 8, 14, 0],
  [43915000, -79, 'talk', 33, 10, 18, 770],
];

function fcs(b) {
  let c = 0xFFFF;
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? c >> 1 ^ 0x8408 : c >> 1; }
  return ~c & 0xFFFF;
}

// An AX.25 UI frame (without its check): calls as 'N0CALL-9', the information as text
export function frame(to, from, text, via = ['WIDE1-1']) {
  const all = [to, from, ...via], call = (c, k) => {
    const [name, ssid = 0] = c.split('-');
    return [...name.padEnd(6)].map(x => x.charCodeAt(0) << 1).concat(0x60 | (k === 0 ? 0x80 : 0) | ssid << 1 | (k === all.length - 1 ? 1 : 0));
  };
  return [...all.flatMap(call), 0x03, 0xF0, ...new TextEncoder().encode(text)];
}

// What the BK4819's FIFO holds of it: flags, stuffing, NRZI; one sample of the line a bit, or two (twice: 2400 a second)
export function fifo(f, twice, before = 8, after = 3) {
  const bits = [], flag = () => { for (let k = 0; k < 8; k++) bits.push(0x7E >> k & 1); }, c = fcs(f);
  for (let k = 0; k < before; k++) flag();
  let ones = 0;
  for (const x of [...f, c & 255, c >> 8]) for (let k = 0; k < 8; k++) {
    const b = x >> k & 1;
    bits.push(b);
    ones = b ? ones + 1 : 0;
    if (ones === 5) { bits.push(0); ones = 0; }
  }
  for (let k = 0; k < after; k++) flag();
  let level = 0;
  const line = bits.flatMap(b => { if (!b) level ^= 1; return twice ? [level, level] : [level]; });
  while (line.length % 16) line.push(level);
  const out = new Uint8Array(line.length / 8);
  line.forEach((b, k) => { if (b) out[k >> 3] |= twice ? 0x80 >> (k & 7) : 1 << (k & 7); });
  return out;
}

const NEWS = ['!5005.00N/01425.00E>OPEN UV-5R MINI EMULATOR', '>TEST OF THE EMULATOR', '!5012.40N/01550.10E-HOME', '>73'];

export class Air {
  constructor(emu) {
    this.emu = emu;
    this.busy = false;
    this.own = null;
    this.was = [];
    this.sent = 0;
  }

  // Your own signal: {f, dbm, what, tone} or null
  set(own) {
    this.own = own;
    this.emu.station(OWN, own ? own.f : 0, own ? own.dbm : 0, own?.tone || 0);
  }

  // Call it as the radio's time passes: stations come and go
  tick() {
    const s = this.emu.ms / 1000;
    BAND.forEach(([f, dbm, what, every, on, first, tone], k) => {
      const now = this.busy && s >= first && (s - first) % every < on, was = !!this.was[k];
      if (now === was) return;
      this.was[k] = now;
      this.emu.station(BUSY + k, now ? f : 0, dbm, tone);
      if (now && what === 'packet') this.packet(f, `N0CALL-${1 + this.sent % 9}`);
    });
  }

  // After the radio was switched on anew: its chip knows of none
  again() {
    this.was = [];
    this.set(this.own);
  }

  // A packet at the modem; only a receiver on f takes it (0: any)
  packet(f, from = 'N0CALL-7', text = NEWS[this.sent % NEWS.length]) {
    this.sent++;
    this.emu.packet(f, x => fifo(frame('APRS', from, text), x));
  }

  // What the speaker carries now: 'talk', 'morse', 'packet', your own signal's, or '' when nothing is heard
  get heard() {
    const n = this.emu.heardStation;
    return n < 0 ? '' : n === OWN ? this.own?.what || '' : BAND[n - BUSY]?.[2] || '';
  }
}
