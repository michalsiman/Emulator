// What is on the air around the emulated radio: your own signal, a busy band of made-up stations, packets and DTMF.
// Frequencies are in 10 Hz, as in the firmware. Nothing here is a real station: see station().

export const OWN = 0;                           // the station you control
const BUSY = 1;                                 // the others start here
const WIRED = 20;                               // sends an SSTV picture or a digital call, for the wire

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
export function fifo(f, twice, before = 8, after = 8) {      // after: as a transmitter does; the modem hands over 8 bytes at a time, and an app may drop the rest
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

// Where made-up stations are: a prefix and a piece of its country, [south, north, west, east]. OK is there more often.
const OK = ['OK', 49.0, 50.6, 13.0, 17.8];
const LANDS = [OK, OK, OK, OK, ['OM', 48.2, 49.2, 17.5, 21.5], ['DL', 49.5, 53.0, 8.0, 12.0], ['SP', 50.5, 53.5, 16.5, 21.5], ['OE', 47.0, 48.2, 13.5, 16.0], ['HA', 46.5, 47.7, 17.5, 21.0], ['S5', 45.8, 46.4, 14.2, 15.8], ['9A', 45.3, 46.0, 15.5, 18.0]];
// [symbol, SSID, comment, does it move]
const KINDS = [['>', 9, 'EMULATED CAR', true], ['>', 9, '145.500 MHZ', true], ['[', 7, 'EMULATED WALK', true], ['b', 7, 'EMULATED BIKE', true], ['k', 9, 'EMULATED TRUCK', true], ['-', 0, 'EMULATED HOME', false], ['-', 1, 'QRV 145.500', false], ['#', 2, 'EMULATED DIGI', false], ['Y', 5, 'EMULATED BOAT', true]];

const any = list => list[Math.floor(Math.random() * list.length)], between = (a, b) => a + Math.random() * (b - a);
const degrees = (x, wide, plus, minus) => {     // 50.0833 -> 5005.00N
  const all = Math.round(Math.abs(x) * 6000), d = Math.floor(all / 6000);
  return String(d).padStart(wide, '0') + ((all - d * 6000) / 100).toFixed(2).padStart(5, '0') + (x < 0 ? minus : plus);
};
const letter = () => String.fromCharCode(65 + Math.floor(Math.random() * 26));

// A station nobody has: a random place, and a call whose suffix begins with Q, which is not given to anybody (OK1QTR)
export function station() {
  const [land, s, n, w, e] = any(LANDS), [symbol, ssid, text, moves] = any(KINDS);
  const call = land + (/\d$/.test(land) ? '' : 1 + Math.floor(Math.random() * 7)) + 'Q' + letter() + letter();
  return { call: call + (ssid ? '-' + ssid : ''), lat: between(s, n), lon: between(w, e), symbol, text, moves };
}
// what it sends: its position, with course and speed when it moves
export function position({ lat, lon, symbol, text, moves }) {
  const three = x => String(Math.floor(x)).padStart(3, '0');
  return `!${degrees(lat, 2, 'N', 'S')}/${degrees(lon, 3, 'E', 'W')}${symbol}${moves ? `${three(between(1, 360))}/${three(between(2, 50))}` : ''}${text}`;
}

export class Air {
  constructor(emu) {
    this.emu = emu;
    this.busy = false;
    this.own = null;
    this.was = [];
    this.sent = 0;
    this.show = null;                           // the picture or call on the air: {what, from, ms}
    this.regulars = Array.from({ length: 9 }, station);      // of the busy band: they are heard again and again
  }

  // Your own signal: {f, dbm, what, tone} or null
  set(own) {
    this.own = own;
    this.emu.station(OWN, own ? own.f : 0, own ? own.dbm : 0, own?.tone || 0);
  }

  // Call it as the radio's time passes: stations come and go
  tick() {
    const s = this.emu.ms / 1000;
    if (this.show && this.emu.ms - this.show.from >= this.show.ms) this.send(null);
    BAND.forEach(([f, dbm, what, every, on, first, tone], k) => {
      const now = this.busy && s >= first && (s - first) % every < on, was = !!this.was[k];
      if (now === was) return;
      this.was[k] = now;
      this.emu.station(BUSY + k, now ? f : 0, dbm, tone);
      if (now && what === 'packet') this.packet(f, this.regulars[this.sent % this.regulars.length]);
    });
  }

  // A sound (24 000 a second) on the frequency the receiver is on; null: no more
  send(samples, dbm = -75, what = 'sstv') {
    const f = this.emu.tuned;
    this.show = samples && f ? { what, from: this.emu.ms, ms: samples.length / 24 } : null;
    this.emu.station(WIRED, this.show ? f : 0, dbm, 0);
    this.emu.sound(WIRED, this.show ? samples : null);
    return !!this.show;
  }

  // After the radio was switched on anew: its chip knows of none
  again() {
    this.show = null;
    this.was = [];
    this.set(this.own);
  }

  // A packet at the modem, of a new station each time or of the one given; only a receiver on f takes it (0: any)
  packet(f, from = station()) {
    this.sent++;
    this.emu.packet(f, x => fifo(frame('APRS', from.call, position(from)), x));
    return from;
  }

  // What the speaker carries now: 'talk', 'morse', 'packet', your own signal's, or '' when nothing is heard
  get heard() {
    const n = this.emu.heardStation;
    return n < 0 ? '' : n === WIRED ? 'sent' : n === OWN ? this.own?.what || '' : BAND[n - BUSY]?.[2] || '';
  }
}
