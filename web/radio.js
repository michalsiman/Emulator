// How the radio looks: one drawing for the page and for the videos, after photos of the UV-5R Mini. Its display is
// drawn a little larger than it is, so that it can be read. Sizes are units: the radio is 378 wide and 820 high; the
// antenna goes on above the picture. The maker's logo is not copied: the name plate has the firmware's name.

export const W = 378, H = 820, TIP = 330;      // TIP: how far the whole antenna goes above that
const FONT = 'system-ui, "Segoe UI", sans-serif';
const GLASS = [73, 195, 244, 244], LCD = [83, 205, 224, 224];
const LIT = '#ffb02e', ON_LIT = '#1a1204', BLUE = '#3f9be8';

// name on the page, key code, x, y, width, height, what is printed: [white, blue]
export const KEYS = [
  ['V/M', 2, 86, 484, 54, 39, ['V/M']], ['LAMP', 4, 152, 484, 90, 39, []], ['A/B', 3, 253, 484, 54, 39, ['A/B']],
  ['MENU', 5, 86, 596, 50, 34, ['MENU']], ['▲', 6, 144, 596, 53, 34, []], ['▼', 7, 197, 596, 53, 34, []], ['EXIT', 8, 259, 596, 50, 34, ['EXIT']],
  ['1', 9, 86, 640, 50, 32, ['1', '!']], ['2', 10, 144, 640, 50, 32, ['2', 'ABC']], ['3', 11, 201, 640, 50, 32, ['3', 'DEF']], ['*', 12, 259, 640, 50, 32, ['*', 'lock']],
  ['4', 13, 86, 680, 50, 32, ['4', 'GHI']], ['5', 14, 144, 680, 50, 32, ['5', 'JKL']], ['6', 15, 201, 680, 50, 32, ['6', 'MNO']], ['0', 16, 259, 680, 50, 32, ['0', 'space']],
  ['7', 17, 86, 720, 50, 32, ['7', 'PQRS']], ['8', 18, 144, 720, 50, 32, ['8', 'TUV']], ['9', 19, 201, 720, 50, 32, ['9', 'WXYZ']], ['#', 20, 259, 720, 50, 32, ['#', 'shift']],
  ['=', 0, 4, 490, 28, 54, []],                 // at the side, under PTT A and B
];
export const PTT = [['PTT A', 1, 4, 230, 28, 112], ['PTT B', 2, 4, 348, 28, 112]];
export const KNOB = [242, 34, 82, 96];

// The colours it is sold in. face: the front from top to bottom; rim: its bright edge; bed: the hollow of the keypad and
// its line; seam: the gap round keys, glass and plate; plate: left to right; bar and name: what is printed on the plate.
// The camouflage is made up: there was no photo of it to go by.
export const SKINS = {
  green: { face: ['#c4f04a', '#a6df1c', '#9bd413', '#86bd0a'], rim: ['#e4ff94', '#c2ee52', '#6f9f06'], bed: ['#8fc70e', '#a3da1c', '#a9e021', '#7fb307'], seam: '#6c9905', plate: ['#d2f573', '#b0e52b', '#a2d91a'], bar: '#3c5504', name: '#10140a' },
  orange: { face: ['#ffcb5c', '#f8ae2b', '#f2a21c', '#d98a0c'], rim: ['#ffe5a6', '#ffc65a', '#b8730a'], bed: ['#de9413', '#f0a424', '#f6ae32', '#c98410'], seam: '#a86a08', plate: ['#ffdc8d', '#f9b63c', '#efa423'], bar: '#5c3a04', name: '#1a1206' },
  black: { face: ['#4b4e53', '#36383c', '#303236', '#27292c'], rim: ['#7b7f85', '#54575c', '#1d1f21'], bed: ['#26282b', '#2f3135', '#34363a', '#1c1e20'], seam: '#141517', plate: ['#5e6267', '#404348', '#36393d'], bar: '#17181a', name: '#eceef0' },
  grey: { face: ['#b3b7bb', '#94989d', '#8b8f94', '#74787d'], rim: ['#dadde0', '#b4b8bc', '#5d6165'], bed: ['#7c8085', '#8f9398', '#989ca1', '#6b6f74'], seam: '#54585c', plate: ['#cfd2d5', '#a5a9ad', '#94989d'], bar: '#2f3235', name: '#15171a' },
  clear: { clear: true, seam: '#5f686e88', bar: '#30363a', name: '#22272b' },
  camo: { face: ['#98946a', '#85815a', '#7d7953', '#6b6846'], rim: ['#c4c097', '#a39f76', '#4a482f'], bed: ['#6b6846aa', '#7d795366', '#7d795344', '#565439'], seam: '#3f3d28', plate: ['#b7b288', '#959169', '#85815a'], bar: '#2c2b1b', name: '#17170e' },
};
const BLACK = ['#1b1c1e', '#4a4c50', '#26272a', '#26272a', '#46484c', '#17181a'];

const path = (ctx, f) => { ctx.beginPath(); f(ctx); ctx.closePath(); };
function shade(ctx, x0, y0, x1, y1, ...stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(([at, color]) => g.addColorStop(at, color));
  return g;
}
function box(ctx, x, y, w, h, r, fill) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

// the shell between two lines: left and right edges by height, rounded where they turn
function outline(ctx, points, r) {              // points down the left side; the right side is its mirror about x = 195
  const all = [...points, ...points.map(([x, y]) => [390 - x, y]).reverse()], n = all.length;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  path(ctx, c => {
    c.moveTo(...mid(all[n - 1], all[0]));
    all.forEach((p, k) => c.arcTo(...p, ...mid(p, all[(k + 1) % n]), r[k < points.length ? k : n - 1 - k]));
  });
}

// patches of three colours, the same ones each time
function camouflage(ctx) {
  let r = 11;
  const rnd = () => (r = r * 16807 % 2147483647) / 2147483647;
  for (const [color, count, size] of [['#4c5a33', 26, 34], ['#b1a878', 20, 22], ['#352f22', 24, 20]]) {
    ctx.fillStyle = color;
    for (let n = 0; n < count; n++) {
      const x = 50 + rnd() * 290, y = 160 + rnd() * 620, at = Array.from({ length: 9 }, (_, k) => {
        const a = k / 9 * 2 * Math.PI, d = size * (0.45 + rnd() * 0.95);
        return [x + Math.cos(a) * d * 1.5, y + Math.sin(a) * d * 0.8];
      });
      path(ctx, c => at.forEach((p, k) => {
        const q = at[(k + 1) % 9], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        if (k === 0) c.moveTo((at[8][0] + p[0]) / 2, (at[8][1] + p[1]) / 2);
        c.quadraticCurveTo(...p, ...m);
      }));
      ctx.fill();
    }
  }
}

// what shows through the clear shell: the board with its chips, the speaker, a flat cable
function inside(ctx) {
  box(ctx, 56, 168, 278, 606, 12, shade(ctx, 56, 168, 334, 774, [0, '#3f6f86'], [0.5, '#2e5a70'], [1, '#274b5e']));
  ctx.strokeStyle = '#7fb0c455';
  ctx.lineWidth = 1.2;
  for (let k = 0; k < 11; k++) {
    ctx.beginPath();
    ctx.moveTo(62, 452 + k * 5);
    ctx.lineTo(120 + k * 9, 452 + k * 5);
    ctx.lineTo(150 + k * 9, 482 + k * 5);
    ctx.lineTo(328, 482 + k * 5);
    ctx.stroke();
  }
  for (const [x, y, w, h] of [[258, 446, 44, 26], [120, 446, 26, 18], [62, 600, 14, 44], [315, 610, 13, 30], [62, 700, 14, 24]]) {
    box(ctx, x, y, w, h, 2, '#15191c');
    box(ctx, x + 3, y + 3, w - 6, 2, 1, '#ffffff22');
  }
  for (const [x, y] of [[66, 180], [324, 180], [66, 762], [324, 762], [66, 470], [324, 470]]) {
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, 7);
    ctx.fillStyle = '#c9cfd3';
    ctx.fill();
    ctx.fillStyle = '#6b7378';
    ctx.fillRect(x - 4, y - 0.8, 8, 1.6);
  }
  box(ctx, 160, 440, 70, 12, 2, '#d08a2c');
}

function still(ctx, skin, dark, whole) {               // all that never changes
  const { clear } = skin, shell = clear ? ['#e3eaeed0', '#ffffffe0', '#c9d3d99a', '#c9d3d99a', '#fffffff0', '#cdd6dbd0'] : BLACK;
  const black = shade(ctx, 0, 0, W, 0, ...[0, 0.07, 0.13, 0.87, 0.94, 1].map((at, k) => [at, shell[k]]));
  // antenna, thick at its foot
  const round = (a, b) => shade(ctx, a, 0, b, 0, [0, '#0f1011'], [0.2, '#2c2e31'], [0.42, '#6b6e73'], [0.55, '#33353a'], [1, '#0c0d0e']);
  path(ctx, c => {
    c.moveTo(63, 0);
    if (whole) { c.lineTo(79, 16 - TIP); c.quadraticCurveTo(80, 2 - TIP, 95, 2 - TIP); c.lineTo(113, 2 - TIP); c.quadraticCurveTo(128, 2 - TIP, 129, 16 - TIP); }
    c.lineTo(145, 0);
    c.lineTo(156, 62);
    c.lineTo(52, 62);
  });
  ctx.fillStyle = round(52, 156);
  ctx.fill();
  box(ctx, 50, 60, 108, 74, 5, round(50, 158));
  box(ctx, 50, 104, 108, 3, 0, '#0a0b0c');
  // the lamp's dome and the LED's window are in the shoulder; the knob
  const knob = shade(ctx, KNOB[0], 0, KNOB[0] + KNOB[2], 0, [0, '#0e0f10'], [0.18, '#33353a'], [0.3, '#85888d'], [0.4, '#2b2d31'], [0.7, '#3a3c41'], [0.8, '#63666b'], [1, '#0e0f10']);
  box(ctx, ...KNOB, [9, 9, 3, 3], knob);
  ctx.fillStyle = '#0006';
  for (let x = 252; x < 320; x += 9) ctx.fillRect(x, 42, 2.5, 84);
  box(ctx, 246, 34, 74, 5, 3, '#74777c');
  ctx.beginPath();
  ctx.ellipse(202, 132, 40, 15, 0, 0, 7);
  ctx.fillStyle = clear ? '#dfe6ea' : '#1c1d1f';
  ctx.fill();

  // the shell, with the rails at its sides
  outline(ctx, [[42, 126], [32, 160], [30, 205], [15, 226], [15, 575], [32, 612], [32, 808]], [14, 24, 30, 14, 20, 26, 46]);
  ctx.fillStyle = black;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = clear ? '#8d989f' : dark ? '#696f76' : '#0a0b0c';
  ctx.stroke();
  outline(ctx, [[46, 142], [44, 600], [48, 798]], [26, 40, 40]);
  ctx.fillStyle = clear ? '#ffffff30' : shade(ctx, 0, 140, 0, 800, [0, '#3b3d41'], [0.1, '#1d1e20'], [0.9, '#1d1e20'], [1, '#36383c']);
  ctx.fill();
  if (clear) inside(ctx);
  box(ctx, 86, 806, 44, 8, 3, '#17181a');
  box(ctx, 260, 806, 44, 8, 3, '#17181a');
  for (let y = 494; y < 548; y += 9) box(ctx, 366, y, 9, 4, 2, '#3b3d41');

  // the front
  const front = () => outline(ctx, [[55, 162], [55, 505], [66, 580], [66, 781]], [26, 60, 60, 36]);
  const face = clear ? ['#ffffffb8', '#e6edf18c', '#dbe4e98c', '#cbd6dcb0'] : skin.face;
  const rim = clear ? ['#ffffff', '#ffffffb0', '#93a0a8c0'] : skin.rim, bed = clear ? ['#ffffff30', '#ffffff40', '#ffffff50', '#ffffffa0'] : skin.bed;
  front();
  ctx.fillStyle = shade(ctx, 60, 160, 330, 790, [0, face[0]], [0.3, face[1]], [0.75, face[2]], [1, face[3]]);
  ctx.fill();
  ctx.save();
  ctx.clip();
  if (skin === SKINS.camo) camouflage(ctx);
  front();
  ctx.lineWidth = 9;
  ctx.strokeStyle = shade(ctx, 0, 160, 0, 780, [0, rim[0]], [0.5, rim[1]], [1, rim[2]]);
  ctx.stroke();
  // the hollow of the keypad
  ctx.beginPath();
  ctx.roundRect(78, 463, 236, 300, [22, 22, 26, 26]);
  ctx.fillStyle = shade(ctx, 0, 463, 0, 763, [0, bed[0]], [0.08, bed[1]], [1, bed[2]]);
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = bed[3];
  ctx.stroke();
  ctx.restore();

  // glass, microphone, name plate
  box(ctx, GLASS[0] - 3, GLASS[1] - 3, GLASS[2] + 6, GLASS[3] + 6, 17, skin.seam);
  box(ctx, ...GLASS, 14, '#08090a');
  ctx.beginPath();
  ctx.ellipse(91, 474, 3.5, 2.2, -0.7, 0, 7);
  ctx.fillStyle = '#0d0f10';
  ctx.fill();
  const plate = clear ? ['#ffffffd0', '#f1f5f7a0', '#e3eaeea0'] : skin.plate;
  box(ctx, 90, 535, 215, 51, 6, skin.seam);
  box(ctx, 92, 537, 211, 47, 5, shade(ctx, 92, 537, 303, 584, [0, plate[0]], [0.4, plate[1]], [1, plate[2]]));
  box(ctx, 115, 536, 165, 2, 1, skin.bar);
  box(ctx, 115, 583, 165, 2, 1, skin.bar);
  ctx.font = `italic 900 26px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = skin.name;
  ctx.fillText('OPEN UV-5R', 197, 561, 186);
}

function icon(ctx, what, x, y, color) {         // around x, y
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  if (what === 'up' || what === 'down') {
    const s = what === 'up' ? 1 : -1;
    ctx.moveTo(x - 13, y + 6 * s);
    ctx.lineTo(x, y - 6 * s);
    ctx.lineTo(x + 13, y + 6 * s);
    ctx.lineTo(x, y + 2 * s);
    ctx.fill();
  } else if (what === 'frame') {                // four corners and a line: the firmware's flashlight key
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.moveTo(x + 11 * a, y + 4 * b); ctx.lineTo(x + 11 * a, y + 11 * b); ctx.lineTo(x + 4 * a, y + 11 * b); }
    ctx.moveTo(x - 6, y);
    ctx.lineTo(x + 6, y);
    ctx.stroke();
  } else if (what === 'lock') {
    ctx.arc(x, y - 2, 3.2, Math.PI, 0);
    ctx.stroke();
    ctx.fillRect(x - 5, y - 2, 10, 7);
  } else if (what === 'space') {
    ctx.moveTo(x - 6, y);
    ctx.lineTo(x - 6, y + 4);
    ctx.lineTo(x + 6, y + 4);
    ctx.lineTo(x + 6, y);
    ctx.stroke();
  } else if (what === 'shift') {
    ctx.moveTo(x, y - 7);
    ctx.lineTo(x + 5, y - 1);
    ctx.lineTo(x + 2, y - 1);
    ctx.lineTo(x + 2, y + 6);
    ctx.lineTo(x - 2, y + 6);
    ctx.lineTo(x - 2, y - 1);
    ctx.lineTo(x - 5, y - 1);
    ctx.fill();
  }
}

function key(ctx, [name, , x, y, w, h, [white, blue]], down, show, skin) {
  const lit = down && show, d = down ? 1.5 : 0;
  const cap = skin.clear && { 'V/M': '#ee6a2c', 'A/B': '#8cc63a' }[name];     // the clear one has these two in colour
  const r = name === '▲' ? [9, 0, 0, 9] : name === '▼' ? [0, 9, 9, 0] : 9;
  box(ctx, x - 1.5, y - 1.5, w + 3, h + 4.5, r, skin.seam);
  box(ctx, x, y + d, w, h, r, lit ? LIT : cap ? cap : shade(ctx, 0, y, 0, y + h, [0, down ? '#26282b' : '#54575c'], [0.15, '#393b3f'], [1, '#2a2c2f']));
  if (name === '▼') { ctx.fillStyle = '#1a1b1d'; ctx.fillRect(x - 0.75, y, 1.5, h); }
  const ink = lit ? ON_LIT : '#fff', sub = lit ? ON_LIT : skin.clear ? '#ccd3d8' : BLUE, cy = y + d + h / 2 + 0.5;
  ctx.textBaseline = 'middle';
  if (name === '▲' || name === '▼') return icon(ctx, name === '▲' ? 'up' : 'down', x + w / 2, cy, ink);
  if (name === 'LAMP') return icon(ctx, 'frame', x + w / 2, cy, sub);
  ctx.fillStyle = ink;
  if (!blue) {
    ctx.textAlign = 'center';
    ctx.font = `700 ${w > 50 ? 17 : 13.5}px ${FONT}`;
    return ctx.fillText(white, x + w / 2, cy, w - 6);
  }
  ctx.textAlign = 'left';
  ctx.font = `800 ${white === '*' ? 25 : 20}px ${FONT}`;
  ctx.fillText(white, x + 5, cy + (white === '*' ? 4 : 0));
  if (['lock', 'space', 'shift'].includes(blue)) return icon(ctx, blue, x + 36, cy, blue === 'shift' && !lit ? '#fff' : sub);
  ctx.font = `600 11px ${FONT}`;
  ctx.fillStyle = sub;
  ctx.fillText(blue, x + 19, cy + 1, w - 22);
}

function side(ctx, name, x, y, w, h, down, show, skin) {
  const lit = down && show, d = down ? 3 : 0;
  box(ctx, x + d, y, w - d, h, [8, 3, 3, 8], lit ? LIT : skin.clear ? shade(ctx, x, 0, x + w, 0, [0, '#b9c4cb'], [0.3, '#f4f8fa'], [1, '#c2ccd2']) : shade(ctx, x, 0, x + w, 0, [0, '#2a2b2e'], [0.3, '#5b5e63'], [1, '#33353a']));
  const ink = lit ? ON_LIT : skin.clear ? '#3a4349' : '#e8eaec';
  if (name === '=') {                           // two lines, as on the radio
    ctx.fillStyle = ink;
    for (const o of [-5, 3]) ctx.fillRect(x + w / 2 + d / 2 - 6, y + h / 2 + o, 12, 2.5);
    return;
  }
  ctx.save();
  ctx.translate(x + w / 2 + d / 2, y + h / 2);
  ctx.font = `700 19px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink;
  ctx.fillText(name.slice(-1), 0, 1);           // A or B
  ctx.restore();
}

export class Radio {
  // s: {lcd: a canvas of 128 x 128, held: a key code or null, ptt: 1 A, 2 B, lights, showkeys, skin: a name of SKINS, dark: on a dark ground,
  // whole: with all of the antenna, so TIP higher}; its top left at x, y, k times as large
  draw(ctx, x, y, k, s) {
    const skin = SKINS[s.skin] || SKINS.green, up = s.whole ? TIP : 0, now = [k, s.skin, !!s.dark, up].join();
    if (this.now !== now) {
      this.now = now;
      this.layer = document.createElement('canvas');
      this.layer.width = Math.ceil(W * k);
      this.layer.height = Math.ceil((H + up) * k);
      const c = this.layer.getContext('2d');
      c.scale(k, k);
      c.translate(0, up);
      still(c, skin, s.dark, s.whole);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.layer, Math.round(x), Math.round(y));
    ctx.setTransform(k, 0, 0, k, Math.round(x), Math.round(y) + up * k);
    const glow = (color, size, f) => { ctx.save(); if (color) { ctx.shadowColor = color; ctx.shadowBlur = size * k; } f(); ctx.restore(); };
    glow(s.lights.lamp && '#fff6cf', 34, () => {
      ctx.beginPath();
      ctx.ellipse(202, 126, 21, 7, 0, 0, 7);
      ctx.fillStyle = s.lights.lamp ? '#fffdf0' : '#6d7176';
      ctx.fill();
    });
    const led = s.lights.red ? '#ff2d1f' : s.lights.green ? '#19e34f' : null;
    glow(led, 16, () => box(ctx, 262, 131, 42, 13, [3, 3, 7, 7], led || '#b9bdc1'));
    ctx.imageSmoothingEnabled = LCD[2] * k < 190;       // square pixels, unless they would be too small to be even
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(s.lcd, ...LCD);
    // a faint shine over the glass
    path(ctx, c => { c.moveTo(212, 195); c.lineTo(303, 195); c.lineTo(303, 200); c.lineTo(180, 439); c.lineTo(120, 439); });
    ctx.fillStyle = '#ffffff08';
    ctx.fill();
    for (const a of KEYS) if (a[0] === '=') side(ctx, '=', ...a.slice(2, 6), s.held === a[1], s.showkeys, skin); else key(ctx, a, s.held === a[1], s.showkeys, skin);
    for (const [name, bit, ...at] of PTT) side(ctx, name, ...at, !!(s.ptt & bit), s.showkeys, skin);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
}
