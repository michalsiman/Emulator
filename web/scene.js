// The radio (radio.js) and its caption on a canvas, for a video, and the recorder.
import { Radio, W, H } from './radio.js';

export const SIZES = { wide: [1920, 1080], tall: [1080, 1920], square: [1080, 1080], display: [1024, 1024] };
const FONT = 'system-ui, "Segoe UI", sans-serif';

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
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.radio = new Radio();
    this.resize('wide');
  }

  resize(size) {
    this.size = size;
    [this.canvas.width, this.canvas.height] = SIZES[size];
  }

  // s: what Radio.draw takes, with title and text. The antenna goes on above the upper edge.
  draw(s) {
    const { ctx } = this, [w, h] = SIZES[this.size], said = s.title || s.text;
    if (this.size === 'display') {              // nothing but the display, each of its points 8 x 8
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(s.lcd, 0, 0, w, h);
      return;
    }
    const back = ctx.createLinearGradient(0, 0, w * 0.4, h);
    back.addColorStop(0, s.dark ? '#4a555e' : '#f3f5f6');
    back.addColorStop(1, s.dark ? '#232b31' : '#c9d1d6');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, w, h);
    if (this.size === 'tall') {                 // the caption below
      const box = said ? this.caption(s, 90, 0, w - 180, 62, 40, true) : 0, k = Math.min(2, (h - 60 - (box ? box + 110 : 0)) / H);
      if (box) this.caption(s, 90, H * k + 50 + (h - H * k - 50 - box) / 2 - 20, w - 180, 62, 40);
      this.radio.draw(ctx, (w - W * k) / 2, 0, k, s);
      return;
    }
    const k = (h - 30) / H, wide = this.size === 'wide', room = wide ? 760 : w - W * k - 100, gap = wide ? 120 : 40;
    const x = said ? (w - W * k - gap - room) / 2 : (w - W * k) / 2;
    if (said) {
      const [big, small] = wide ? [68, 40] : [46, 30], box = this.caption(s, 0, 0, room, big, small, true);
      this.caption(s, x + W * k + gap, (h - box) / 2, room, big, small);
    }
    this.radio.draw(ctx, x, 0, k, s);
  }

  caption(s, x, y, most, big, small, measure = false) {
    const { ctx } = this;
    let at = y;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (const [text, size, font, color] of [[s.title, big, '700', s.dark ? '#f2f5f7' : '#12171b'], [s.text, small, '400', s.dark ? '#ccd5db' : '#38434b']]) {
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
