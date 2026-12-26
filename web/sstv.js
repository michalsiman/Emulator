// SSTV: a picture as sound, the way radio amateurs and the ISS send it. Brightness is a tone from 1500 to 2300 Hz, 1200 Hz
// starts each line. The timings are those of the modes as published.

export const RATE = 24000;
export const MODES = { robot36: { w: 320, h: 240, vis: 8, seconds: 37 }, pd120: { w: 640, h: 496, vis: 95, seconds: 127 } };

// rgba: the picture, w x h of the mode -> its sound, Int16Array at RATE
export function encode(rgba, mode, loud = 3000) {
  const { w, h, vis } = MODES[mode], out = new Int16Array(Math.ceil((MODES[mode].seconds + 1) * RATE));
  let n = 0, due = 0, phase = 0;
  const tone = (hz, ms) => {                    // the ends of tones are kept in time, not rounded one by one
    due += ms * RATE / 1000;
    for (const step = 2 * Math.PI * hz / RATE; n < due; n++) { phase += step; out[n] = Math.sin(phase) * loud; }
    phase %= 2 * Math.PI;
  };
  const scan = (values, ms) => { for (const v of values) tone(1500 + v * 800 / 255, ms / values.length); };
  // a line's brightness and its two colours, as television has them (ITU-R BT.601)
  const line = y => {
    const Y = new Float64Array(w), R = new Float64Array(w), B = new Float64Array(w);
    for (let x = 0; x < w; x++) {
      const k = (Math.min(y, h - 1) * w + x) * 4, r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
      Y[x] = 16 + (65.738 * r + 129.057 * g + 25.064 * b) / 256;
      R[x] = 128 + (112.439 * r - 94.154 * g - 18.285 * b) / 256;
      B[x] = 128 + (-37.945 * r - 74.494 * g + 112.439 * b) / 256;
    }
    return { Y, R, B };
  };
  const mean = (a, b, to) => Float64Array.from({ length: to }, (_, k) => { const s = a.length / to; let t = 0; for (let j = 0; j < s; j++) t += a[k * s + j] + b[k * s + j]; return t / (2 * s); });

  tone(1900, 300); tone(1200, 10); tone(1900, 300);         // the header: which mode it is
  tone(1200, 30);
  let ones = 0;
  for (let k = 0; k < 7; k++) { const b = vis >> k & 1; ones ^= b; tone(b ? 1100 : 1300, 30); }
  tone(ones ? 1100 : 1300, 30);
  tone(1200, 30);
  for (let y = 0; y < h; y += 2) {
    const a = line(y), b = line(y + 1);
    if (mode === 'robot36') {
      tone(1200, 9); tone(1500, 3); scan(a.Y, 88);
      tone(1500, 4.5); tone(1900, 1.5); scan(mean(a.R, b.R, w / 2), 44);
      tone(1200, 9); tone(1500, 3); scan(b.Y, 88);
      tone(2300, 4.5); tone(1900, 1.5); scan(mean(a.B, b.B, w / 2), 44);
    } else {
      tone(1200, 20); tone(1500, 2.08);
      scan(a.Y, 121.6); scan(mean(a.R, b.R, w), 121.6); scan(mean(a.B, b.B, w), 121.6); scan(b.Y, 121.6);
    }
  }
  tone(1900, 100);
  return out.slice(0, n);
}
