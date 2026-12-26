// Digital voice on the air: a made-up call in P25, NXDN or DMR as an FM receiver hears it. The symbols come ready from
// digital.json (tools/digital.py says how they are made); here they get their shape.

export const RATE = 24000;

const symbols = ([n, packed]) => {
  const b = atob(packed), out = new Int8Array(n);
  for (let k = 0; k < n; k++) out[k] = (b.charCodeAt(k >> 2) >> 6 - 2 * (k & 3) & 3) * 2 - 3;
  return out;
};

// all: digital.json; times: how often the middle part is sent -> Int16Array at RATE
export function call(all, name, times = 4) {
  const { sps, taps, loud, parts } = all[name], [head, middle, tail] = parts.map(symbols);
  const line = [head, ...Array(times).fill(middle), tail], n = line.reduce((s, p) => s + p.length, 0), half = (taps.length - 1) / 2;
  const sum = new Float32Array(n * sps + taps.length);
  let at = 0;
  for (const part of line) for (const s of part) { for (let k = 0; k < taps.length; k++) sum[at + k] += s * taps[k]; at += sps; }
  return Int16Array.from({ length: n * sps }, (_, k) => sum[k + half] * sps / 3 * loud);
}
