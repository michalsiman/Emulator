// What the radio's speaker plays: its own beeps and tones, and what it "receives" (noise, or a made-up signal).

const MORSE = { V: '...-', T: '-', E: '.', S: '...' };

export class Speaker {
  constructor() {
    this.on = true;
    this.loops = {};                            // what a signal can carry: morse, talk, packet, file (this.sound)
    this.ctx = null;
  }

  // The browser lets a page play only after a click or a key: call this from one
  wake() {
    if (!this.ctx) this.build();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  build() {
    const c = this.ctx = new AudioContext();
    this.master = c.createGain();
    this.master.gain.value = this.on ? 1 : 0;
    this.master.connect(c.destination);
    this.line = c.createGain();                 // a recording has the sound even when the page is muted
    this.line.connect(this.master);
    // the receiver: noise or the signal, through a small speaker's band
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1300;
    band.Q.value = 0.6;
    this.volume = c.createGain();
    this.volume.gain.value = 0;
    band.connect(this.volume).connect(this.line);
    const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = noise.getChannelData(0);
    for (let k = 0; k < d.length; k++) d[k] = Math.random() * 2 - 1;
    this.noise = this.loop(noise, band);
    this.band = band;
    for (const what of ['morse', 'talk', 'packet']) this.loops[what] = this.loop(this[what](), band);
  }

  loop(buffer, to) {
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = buffer;
    s.loop = true;
    g.gain.value = 0;
    s.connect(g).connect(to);
    s.start();
    return { gain: g.gain, end: () => { s.stop(); g.disconnect(); } };
  }

  // "VVV TEST" at 700 Hz: a test signal, nobody's call sign
  morse() {
    const c = this.ctx, unit = 0.07, on = [];
    let t = 0;
    for (const ch of 'VVV TEST') {
      if (ch === ' ') { t += 4 * unit; continue; }
      for (const m of MORSE[ch]) { const n = m === '-' ? 3 : 1; on.push([t, t + n * unit]); t += (n + 1) * unit; }
      t += 2 * unit;
    }
    const b = c.createBuffer(1, Math.ceil((t + 1.2) * c.sampleRate), c.sampleRate), d = b.getChannelData(0);
    for (const [from, to] of on) for (let k = Math.floor(from * c.sampleRate); k < to * c.sampleRate; k++) {
      const s = k / c.sampleRate, edge = Math.min(1, (s - from) / 0.005, (to - s) / 0.005);
      d[k] = Math.sin(2 * Math.PI * 700 * s) * Math.max(0, edge) * 0.7;
    }
    return b;
  }

  // Something like a voice through a wall: buzz with moving vowels in syllables. No words, and nobody's
  talk() {
    const c = this.ctx, b = c.createBuffer(1, c.sampleRate * 7, c.sampleRate), d = b.getChannelData(0);
    let t = 0, r = 5, one = [0, 0, 0, 0];
    const rnd = () => (r = r * 16807 % 2147483647) / 2147483647;
    while (t < 6.6) {
      const len = 0.09 + rnd() * 0.16, pitch = 105 + rnd() * 45, f1 = 300 + rnd() * 500, f2 = 900 + rnd() * 1300;
      for (let k = Math.floor(t * c.sampleRate), n = 0, end = len * c.sampleRate; n < end; k++, n++) {
        const s = n / c.sampleRate, p = s * pitch % 1, w = 2 * Math.PI / c.sampleRate, buzz = p * 2 - 1;
        const res = (o, f, q) => { const g = Math.exp(-w * q), v = buzz * (1 - g) + 2 * g * Math.cos(w * f) * one[o] - g * g * one[o + 1]; one[o + 1] = one[o]; return one[o] = v; };
        d[k] = (res(0, f1, 60) + 0.6 * res(2, f2, 90)) * Math.sin(Math.PI * n / end) * 0.5;
      }
      t += len + (rnd() < 0.18 ? 0.25 + rnd() * 0.3 : 0.015);
    }
    let top = 0;
    for (const x of d) top = Math.max(top, Math.abs(x));
    for (let k = 0; k < d.length; k++) d[k] *= 0.8 / top;
    return b;
  }

  // The two tones of 1200 bit/s packets, in turns at random
  packet() {
    const c = this.ctx, b = c.createBuffer(1, c.sampleRate, c.sampleRate), d = b.getChannelData(0);
    for (let k = 0, p = 0, f = 1200, bit = -1; k < d.length; k++) {
      const n = Math.floor(k / c.sampleRate * 1200);
      if (n !== bit) { bit = n; if (Math.random() < 0.5) f = 3400 - f; }
      p += 2 * Math.PI * f / c.sampleRate;
      d[k] = Math.sin(p) * 0.6;
    }
    return b;
  }

  async file(bytes) {
    this.wake();
    this.sound = await this.ctx.decodeAudioData(bytes);
    this.loops.file?.end();
    this.loops.file = this.loop(this.sound, this.band);
  }

  // The sound of an SSTV picture or a digital signal (Int16Array, 24 000 a second), from now on; null: no more
  sent(samples) {
    this.wake();
    this.loops.sent?.end();
    delete this.loops.sent;
    if (!samples) return;
    const b = this.ctx.createBuffer(1, samples.length, 24000);
    b.getChannelData(0).set(Float32Array.from(samples, x => x / 6000));
    this.loops.sent = this.loop(b, this.band);
  }

  // An app's own sound, decoded voice (Int16Array, 8 000 a second), one piece after the other
  voice(samples, volume) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const b = c.createBuffer(1, samples.length, 8000), s = c.createBufferSource(), g = c.createGain();
    b.getChannelData(0).set(Float32Array.from(samples, x => x / 32768));
    s.buffer = b;
    g.gain.value = volume;
    s.connect(g).connect(this.line);
    if (!(this.next > c.currentTime)) this.next = c.currentTime + 0.08;       // the first: a little to spare
    s.start(this.next);
    this.next += b.duration;
  }

  mute(off) {
    this.on = !off;
    if (this.ctx) this.master.gain.value = this.on ? 1 : 0;
  }

  // ears: emulator.ears; what: what the signal carries (nothing here: a quiet carrier); tones: emulator.tones(), their time in ms from now
  play(ears, what, tones) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const now = c.currentTime, set = (p, v) => p.setTargetAtTime(v, now, 0.008);
    set(this.volume.gain, ears.open ? ears.volume * 0.9 : 0);
    set(this.noise.gain, ears.open ? ears.signal ? 0.015 : 0.35 : 0);
    for (const [name, l] of Object.entries(this.loops)) set(l.gain, ears.open && ears.signal && name === what ? 1 : 0);
    for (const { at, hz, hz2, ms } of tones) {
      const from = now + 0.02 + Math.max(0, at) / 1000, end = from + ms / 1000;
      if (this.beep) { this.beep.gain.cancelScheduledValues(from); this.beep.gain.setTargetAtTime(0, from, 0.002); this.beep.stop(from + 0.03); this.beep = null; }
      if (!ms || !(hz || hz2)) continue;
      const g = c.createGain(), both = [hz, hz2].filter(Boolean).map(f => {
        const o = c.createOscillator();
        o.frequency.value = f;
        o.connect(g);
        o.start(from);
        o.stop(end + 0.05);
        return o;
      });
      g.connect(this.line);
      g.gain.setValueAtTime(0, from);
      g.gain.linearRampToValueAtTime(0.25 / both.length, from + 0.003);
      g.gain.setTargetAtTime(0, end, 0.003);
      this.beep = { gain: g.gain, stop: t => both.forEach(o => o.stop(t)) };
    }
  }

  // The sound as a stream, for a recording
  stream() {
    this.wake();
    const out = this.ctx.createMediaStreamDestination();
    this.line.connect(out);
    return { stream: out.stream, end: () => this.line.disconnect(out) };
  }
}
