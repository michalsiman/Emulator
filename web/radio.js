// How the radio looks: one drawing for the page and for the videos, after a photo of the green UV-5R Mini. Its display is
// drawn a little larger than it is, so that it can be read. Sizes are units: the radio is 378 wide and 820 high; the
// antenna goes on above the picture. The maker's logo is not copied: the name plate has the firmware's name.

export const W = 378, H = 820;
const FONT = 'system-ui, "Segoe UI", sans-serif';
const GLASS = [73, 195, 244, 244], LCD = [83, 205, 224, 224];
const LIT = '#ffb02e', ON_LIT = '#1a1204', BLUE = '#3f9be8';

// name on the page, key code, x, y, width, height, what is printed: [white, blue]
export const KEYS = [
  ['V/M', 2, 86, 484, 54, 39, ['V/M']], ['=', 0, 152, 484, 90, 39, []], ['A/B', 3, 253, 484, 54, 39, ['A/B']],
  ['MENU', 5, 86, 596, 50, 34, ['MENU']], ['▲', 6, 144, 596, 53, 34, []], ['▼', 7, 197, 596, 53, 34, []], ['EXIT', 8, 259, 596, 50, 34, ['EXIT']],
  ['1', 9, 86, 640, 50, 32, ['1', '!']], ['2', 10, 144, 640, 50, 32, ['2', 'ABC']], ['3', 11, 201, 640, 50, 32, ['3', 'DEF']], ['*', 12, 259, 640, 50, 32, ['*', 'lock']],
  ['4', 13, 86, 680, 50, 32, ['4', 'GHI']], ['5', 14, 144, 680, 50, 32, ['5', 'JKL']], ['6', 15, 201, 680, 50, 32, ['6', 'MNO']], ['0', 16, 259, 680, 50, 32, ['0', 'space']],
  ['7', 17, 86, 720, 50, 32, ['7', 'PQRS']], ['8', 18, 144, 720, 50, 32, ['8', 'TUV']], ['9', 19, 201, 720, 50, 32, ['9', 'WXYZ']], ['#', 20, 259, 720, 50, 32, ['#', 'shift']],
  ['LAMP', 4, 4, 490, 28, 54, []],
];
export const PTT = [['PTT A', 1, 4, 230, 28, 112], ['PTT B', 2, 4, 348, 28, 112]];
export const KNOB = [242, 34, 82, 96];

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

function still(ctx) {                           // all that never changes
  const black = shade(ctx, 0, 0, W, 0, [0, '#1b1c1e'], [0.07, '#4a4c50'], [0.13, '#26272a'], [0.87, '#26272a'], [0.94, '#46484c'], [1, '#17181a']);
  // antenna, thick at its foot
  const round = (a, b) => shade(ctx, a, 0, b, 0, [0, '#0f1011'], [0.2, '#2c2e31'], [0.42, '#6b6e73'], [0.55, '#33353a'], [1, '#0c0d0e']);
  path(ctx, c => { c.moveTo(63, 0); c.lineTo(145, 0); c.lineTo(156, 62); c.lineTo(52, 62); });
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
  ctx.fillStyle = '#1c1d1f';
  ctx.fill();

  // the black shell, with the rails at its sides
  outline(ctx, [[42, 126], [32, 160], [30, 205], [15, 226], [15, 575], [32, 612], [32, 808]], [14, 24, 30, 14, 20, 26, 46]);
  ctx.fillStyle = black;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#0a0b0c';
  ctx.stroke();
  outline(ctx, [[46, 142], [44, 600], [48, 798]], [26, 40, 40]);
  ctx.fillStyle = shade(ctx, 0, 140, 0, 800, [0, '#3b3d41'], [0.1, '#1d1e20'], [0.9, '#1d1e20'], [1, '#36383c']);
  ctx.fill();
  box(ctx, 86, 806, 44, 8, 3, '#17181a');
  box(ctx, 260, 806, 44, 8, 3, '#17181a');
  for (let y = 494; y < 548; y += 9) box(ctx, 366, y, 9, 4, 2, '#3b3d41');

  // the green front
  const green = () => outline(ctx, [[55, 162], [55, 505], [66, 580], [66, 781]], [26, 60, 60, 36]);
  green();
  ctx.fillStyle = shade(ctx, 60, 160, 330, 790, [0, '#c4f04a'], [0.3, '#a6df1c'], [0.75, '#9bd413'], [1, '#86bd0a']);
  ctx.fill();
  ctx.save();
  ctx.clip();
  green();
  ctx.lineWidth = 9;
  ctx.strokeStyle = shade(ctx, 0, 160, 0, 780, [0, '#e4ff94'], [0.5, '#c2ee52'], [1, '#6f9f06']);
  ctx.stroke();
  // the hollow of the keypad
  ctx.beginPath();
  ctx.roundRect(78, 463, 236, 300, [22, 22, 26, 26]);
  ctx.fillStyle = shade(ctx, 0, 463, 0, 763, [0, '#8fc70e'], [0.08, '#a3da1c'], [1, '#a9e021']);
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#7fb307';
  ctx.stroke();
  ctx.restore();

  // glass, microphone, name plate
  box(ctx, GLASS[0] - 3, GLASS[1] - 3, GLASS[2] + 6, GLASS[3] + 6, 17, '#74a406');
  box(ctx, ...GLASS, 14, '#08090a');
  ctx.beginPath();
  ctx.ellipse(91, 474, 3.5, 2.2, -0.7, 0, 7);
  ctx.fillStyle = '#1a2404';
  ctx.fill();
  box(ctx, 90, 535, 215, 51, 6, '#82b608');
  box(ctx, 92, 537, 211, 47, 5, shade(ctx, 92, 537, 303, 584, [0, '#d2f573'], [0.4, '#b0e52b'], [1, '#a2d91a']));
  box(ctx, 115, 536, 165, 2, 1, '#3c5504');
  box(ctx, 115, 583, 165, 2, 1, '#3c5504');
  ctx.font = `italic 900 26px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#10140a';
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
  } else if (what === 'frame') {                // the key with four corners and a line: the firmware's = key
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
  } else if (what === 'torch') {
    ctx.fillRect(x - 2.5, y + 1, 5, 10);
    ctx.moveTo(x - 5.5, y - 5);
    ctx.lineTo(x + 5.5, y - 5);
    ctx.lineTo(x + 2.5, y);
    ctx.lineTo(x - 2.5, y);
    ctx.fill();
    ctx.beginPath();
    for (const a of [-4, 0, 4]) { ctx.moveTo(x + a, y - 8); ctx.lineTo(x + a * 1.5, y - 12); }
    ctx.stroke();
  }
}

function key(ctx, [name, , x, y, w, h, [white, blue]], down, show) {
  const lit = down && show, d = down ? 1.5 : 0;
  const r = name === '▲' ? [9, 0, 0, 9] : name === '▼' ? [0, 9, 9, 0] : 9;
  box(ctx, x - 1.5, y - 1.5, w + 3, h + 4.5, r, '#6c9905');
  box(ctx, x, y + d, w, h, r, lit ? LIT : shade(ctx, 0, y, 0, y + h, [0, down ? '#26282b' : '#54575c'], [0.15, '#393b3f'], [1, '#2a2c2f']));
  if (name === '▼') { ctx.fillStyle = '#1a1b1d'; ctx.fillRect(x - 0.75, y, 1.5, h); }
  const ink = lit ? ON_LIT : '#fff', sub = lit ? ON_LIT : BLUE, cy = y + d + h / 2 + 0.5;
  ctx.textBaseline = 'middle';
  if (name === '▲' || name === '▼') return icon(ctx, name === '▲' ? 'up' : 'down', x + w / 2, cy, ink);
  if (name === '=') return icon(ctx, 'frame', x + w / 2, cy, sub);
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

function side(ctx, name, x, y, w, h, down, show) {
  const lit = down && show, d = down ? 3 : 0;
  box(ctx, x + d, y, w - d, h, [8, 3, 3, 8], lit ? LIT : shade(ctx, x, 0, x + w, 0, [0, '#2a2b2e'], [0.3, '#5b5e63'], [1, '#33353a']));
  const ink = lit ? ON_LIT : '#e8eaec';
  if (name === 'LAMP') return icon(ctx, 'torch', x + w / 2 + d / 2, y + h / 2, ink);
  ctx.save();
  ctx.translate(x + w / 2 + d / 2, y + h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.font = `700 14px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink;
  ctx.fillText(name, 0, 1);
  ctx.restore();
}

export class Radio {
  // s: {lcd: a canvas of 128 x 128, held: a key code or null, ptt: 1 A, 2 B, lights, showkeys}; its top left at x, y, k times as large
  draw(ctx, x, y, k, s) {
    if (this.k !== k) {
      this.k = k;
      this.layer = document.createElement('canvas');
      this.layer.width = Math.ceil(W * k);
      this.layer.height = Math.ceil(H * k);
      const c = this.layer.getContext('2d');
      c.scale(k, k);
      still(c);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.layer, Math.round(x), Math.round(y));
    ctx.setTransform(k, 0, 0, k, Math.round(x), Math.round(y));
    const glow = (color, size, f) => { ctx.save(); if (color) { ctx.shadowColor = color; ctx.shadowBlur = size * k; } f(); ctx.restore(); };
    glow(s.lights.lamp && '#fff6cf', 34, () => {
      ctx.beginPath();
      ctx.ellipse(202, 126, 21, 7, 0, 0, 7);
      ctx.fillStyle = s.lights.lamp ? '#fffdf0' : '#6d7176';
      ctx.fill();
    });
    const led = s.lights.red ? '#ff2d1f' : s.lights.green ? '#19e34f' : null;
    glow(led, 16, () => box(ctx, 262, 131, 42, 13, [3, 3, 7, 7], led || '#b9bdc1'));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(s.lcd, ...LCD);
    // a faint shine over the glass
    path(ctx, c => { c.moveTo(212, 195); c.lineTo(303, 195); c.lineTo(303, 200); c.lineTo(180, 439); c.lineTo(120, 439); });
    ctx.fillStyle = '#ffffff08';
    ctx.fill();
    for (const a of KEYS) if (a[0] === 'LAMP') side(ctx, 'LAMP', ...a.slice(2, 6), s.held === a[1], s.showkeys); else key(ctx, a, s.held === a[1], s.showkeys);
    for (const [name, bit, ...at] of PTT) side(ctx, name, ...at, !!(s.ptt & bit), s.showkeys);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
}
