// What the radio's speaker plays: its own beeps and tones, and what it "receives" (noise, or a made-up signal).

const MORSE = { V: '...-', T: '-', E: '.', S: '...' };

export class Speaker {
  constructor() {
    this.on = true;
    this.source = 'morse';                      // the signal: quiet, morse, or file (this.sound)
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
    this.use(this.source);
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

  async file(bytes) {
    this.wake();
    this.sound = await this.ctx.decodeAudioData(bytes);
    this.use('file');
  }

  use(what) {
    this.source = what;
    if (!this.ctx) return;
    this.signal?.end();
    const b = what === 'morse' ? this.morse() : what === 'file' ? this.sound : null;
    this.signal = b ? this.loop(b, this.band) : null;
  }

  mute(off) {
    this.on = !off;
    if (this.ctx) this.master.gain.value = this.on ? 1 : 0;
  }

  // ears: emulator.ears; tones: emulator.tones(), their time in ms from now
  play(ears, tones) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const now = c.currentTime, set = (p, v) => p.setTargetAtTime(v, now, 0.008);
    set(this.volume.gain, ears.open ? ears.volume * 0.9 : 0);
    set(this.noise.gain, ears.open ? ears.signal ? 0.015 : 0.35 : 0);
    if (this.signal) set(this.signal.gain, ears.open && ears.signal ? 1 : 0);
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
