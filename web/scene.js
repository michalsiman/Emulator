// The radio and its caption drawn on a canvas, for a video. It looks as the page does (style.css); sizes are the page's
// units, in which the radio is 380 wide and 772 high.

export const SIZES = { wide: [1920, 1080], tall: [1080, 1920], square: [1080, 1080] };
const W = 380, H = 772, FONT = 'system-ui, "Segoe UI", sans-serif';
const ACCENT = '#f2a93b', INK = '#e6ebef';

// text into lines no wider than `most`; ctx.font is set
export function wrap(ctx, text, most) {
  const out = [];
  for (const part of text.split('\n')) {
    let line = '';
    for (const word of part.split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > most) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  return out;
}

export class Scene {
  // keys: [[label, code], ...] in rows of four
  constructor(canvas, keys) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.keys = keys;
    this.resize('wide');
  }

  resize(size) {
    this.size = size;
    [this.canvas.width, this.canvas.height] = SIZES[size];
  }

  // s: {lcd: a canvas of 128 x 128, held, ptt, lights, title, text, showkeys}
  draw(s) {
    const { ctx } = this, [w, h] = SIZES[this.size], said = s.title || s.text;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0f13';
    ctx.fillRect(0, 0, w, h);
    let k, x, y;
    if (this.size === 'tall') {
      const box = said ? this.caption(s, 90, 0, w - 180, 62, 40, true) : 0;       // its height, not drawn yet
      k = Math.min(1.9, (h - 180 - (box ? box + 70 : 0)) / H);
      const all = H * k + (box ? box + 70 : 0), top = (h - all) / 2;
      if (box) this.caption(s, 90, top, w - 180, 62, 40);
      x = (w - W * k) / 2;
      y = top + (box ? box + 70 : 0);
    } else {
      k = (h - 80) / H;
      y = 40;
      const room = this.size === 'wide' ? 760 : w - W * k - 60 - 90, gap = this.size === 'wide' ? 120 : 45;
      x = said ? (w - W * k - gap - room) / 2 : (w - W * k) / 2;
      if (said) {
        const [big, small] = this.size === 'wide' ? [68, 40] : [46, 30];
        const box = this.caption(s, 0, 0, room, big, small, true);
        this.caption(s, x + W * k + gap, (h - box) / 2, room, big, small);
      }
    }
    ctx.setTransform(k, 0, 0, k, x, y);
    this.radio(s, k);
  }

  caption(s, x, y, most, big, small, measure = false) {
    const { ctx } = this;
    let at = y;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (const [text, size, font, color] of [[s.title, big, '700', INK], [s.text, small, '400', '#c6d0d8']]) {
      if (!text) continue;
      ctx.font = `${font} ${size}px ${FONT}`;
      if (at > y) at += size * 0.5;
      for (const line of wrap(ctx, text, most)) {
        if (!measure) { ctx.fillStyle = color; ctx.fillText(line, x, at); }
        at += size * 1.35;
      }
    }
    return at - y;
  }

  box(x, y, w, h, r, fill) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
  }

  glow(on, color, size, f) {
    this.ctx.shadowColor = on ? color : 'transparent';
    this.ctx.shadowBlur = on ? size : 0;
    f();
    this.ctx.shadowColor = 'transparent';
    this.ctx.shadowBlur = 0;
  }

  label(text, x, y, size, weight, color) {
    const { ctx } = this;
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  radio(s, k) {
    const { ctx } = this;
    const across = ctx.createLinearGradient(82, 0, 108, 0);
    [[0, '#101214'], [0.45, '#33393f'], [1, '#0d0f10']].forEach(c => across.addColorStop(...c));
    this.box(82, 0, 26, 102, [12, 12, 0, 0], across);
    this.box(52, 100, 316, 26, [10, 10, 0, 0], '#202429');
    this.glow(s.lights.lamp, '#fff3c0', 40 * k, () => {
      ctx.beginPath();
      ctx.ellipse(210, 112, 13, 6, 0, 0, 7);
      ctx.fillStyle = s.lights.lamp ? '#fffbe8' : '#4a5157';
      ctx.fill();
    });
    [['A', 1], ['B', 2]].forEach(([name, bit], n) => {
      const down = s.ptt & bit, y = 180 + n * 94 + (down ? 2 : 0), lit = down && s.showkeys;
      this.box(0, y, 44, 84, [12, 0, 0, 12], lit ? ACCENT : '#41484f');
      this.label('PTT', 21, y + 35, 11, 700, lit ? '#1a1204' : INK);
      this.label(name, 21, y + 50, 11, 700, lit ? '#1a1204' : INK);
    });
    const body = ctx.createLinearGradient(80, 124, 300, 740);
    [[0, '#363c42'], [0.3, '#23272b'], [1, '#202429']].forEach(c => body.addColorStop(...c));
    this.box(42, 124, 338, 648, [20, 20, 34, 34], body);
    const led = s.lights.red ? '#ff3b30' : s.lights.green ? '#35e065' : '';
    this.glow(led, led, 14 * k, () => this.box(194, 142, 34, 7, 4, led || '#0c0e10'));
    this.box(66, 161, 290, 290, 10, '#050607');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(s.lcd, 78, 173, 266, 266);
    this.keys.forEach(([name, code], n) => {
      const x = 66 + n % 4 * 74.5, down = s.held === code, y = 469 + Math.floor(n / 4) * 51 + (down ? 2 : 0), lit = down && s.showkeys;
      if (!down) this.box(x, y + 2, 66.5, 43, 9, '#0b0d0e');
      this.box(x, y, 66.5, 43, 9, lit ? ACCENT : '#30363c');
      this.label(name, x + 33.25, y + 22.5, /^[\d*#]$/.test(name) ? 19 : 13, 600, lit ? '#1a1204' : INK);
    });
    this.label('Open UV-5R Mini', 211, 737, 12, 600, '#aab4bc');
  }
}

// Records a canvas and a sound. mp4 where the browser can, else webm.
export class Recorder {
  static type() {
    return ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      .find(x => window.MediaRecorder?.isTypeSupported(x)) || null;
  }

  constructor(canvas, sound) {
    this.sound = sound;
    this.picture = canvas.captureStream(30);
    const type = Recorder.type(), parts = [];
    this.recorder = new MediaRecorder(new MediaStream([...this.picture.getVideoTracks(), ...sound.stream.getAudioTracks()]), { mimeType: type, videoBitsPerSecond: 8e6 });
    this.recorder.ondataavailable = e => e.data.size && parts.push(e.data);
    this.done = new Promise((ok, no) => {
      this.recorder.onstop = () => ok(new Blob(parts, { type: type.split(';')[0] }));
      this.recorder.onerror = e => no(e.error || new Error('recorder'));
    });
    this.from = performance.now();
    this.recorder.start(1000);
  }

  get seconds() { return Math.floor((performance.now() - this.from) / 1000); }

  async stop() {
    if (this.recorder.state !== 'inactive') this.recorder.stop();
    try { return await this.done; } finally {
      this.picture.getTracks().forEach(x => x.stop());
      this.sound.end();
    }
  }
}
