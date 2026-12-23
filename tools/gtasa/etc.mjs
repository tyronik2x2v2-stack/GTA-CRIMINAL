// ETC1/ETC2-совместимое сжатие: RGB8 (8 байт на блок 4×4) и RGBA8 (EAC-альфа + цвет, 16 байт). iPhone читает его аппаратно.
const MOD = [[2, 8], [5, 17], [9, 29], [13, 42], [18, 60], [24, 80], [33, 106], [47, 183]];
const EAC = [[-3, -6, -9, -15, 2, 5, 8, 14], [-3, -7, -10, -13, 2, 6, 9, 12], [-2, -5, -8, -13, 1, 4, 7, 12], [-2, -4, -6, -13, 1, 3, 5, 12], [-3, -6, -8, -12, 2, 5, 7, 11], [-3, -7, -9, -11, 2, 6, 8, 10], [-4, -7, -8, -11, 3, 6, 7, 10], [-3, -5, -8, -11, 2, 4, 7, 10], [-2, -6, -8, -10, 1, 5, 7, 9], [-2, -5, -8, -10, 1, 4, 7, 9], [-2, -4, -8, -10, 1, 3, 7, 9], [-2, -5, -7, -10, 1, 4, 6, 9], [-3, -4, -7, -10, 2, 3, 6, 9], [-1, -2, -3, -10, 0, 1, 2, 9], [-4, -6, -8, -9, 3, 5, 7, 8], [-3, -5, -7, -9, 2, 4, 6, 8]];
const clamp = (v) => v < 0 ? 0 : v > 255 ? 255 : v;
const px = new Uint8Array(64);
const SUB = [[[], []], [[], []]]; // [flip][половина] → индексы пикселей y*4+x
for (let i = 0; i < 16; i++) { SUB[0][(i & 3) >> 1].push(i); SUB[1][i >> 3].push(i); }
const lum = new Float32Array(16), res = { t: 0, e: 0, idx: new Uint8Array(16) }, res2 = { t: 0, e: 0, idx: new Uint8Array(16) };

// Подбор таблицы яркости: проекция отклонений на серую ось — одинаковый для всех каналов сдвиг
function fit(set, r, g, b, out) {
  let var2 = 0, mx = 0;
  for (const i of set) { const p = i * 4, d = ((px[p] - r) + (px[p + 1] - g) + (px[p + 2] - b)) / 3; lum[i] = d; const a = d < 0 ? -d : d; if (a > mx) mx = a; }
  out.e = 1e9;
  for (let t = 0; t < 8; t++) {
    const s = MOD[t][0], l = MOD[t][1]; if (t && s > mx * 1.3) break;
    let e = 0; const m = (s + l) / 2;
    for (const i of set) { const a = lum[i] < 0 ? -lum[i] : lum[i], d = a - (a > m ? l : s); e += d * d; }
    if (e < out.e) { out.e = e; out.t = t; }
  }
  const s = MOD[out.t][0], l = MOD[out.t][1], m = (s + l) / 2; var2 = 0;
  for (const i of set) {
    const d = lum[i], a = d < 0 ? -d : d, big = a > m, k = d < 0 ? (big ? -l : -s) : big ? l : s;
    out.idx[i] = (d < 0 ? 2 : 0) | (big ? 1 : 0);
    const p = i * 4, x = clamp(r + k) - px[p], y = clamp(g + k) - px[p + 1], z = clamp(b + k) - px[p + 2]; var2 += x * x + y * y + z * z;
  }
  out.e = var2;
}
const avg = (set) => { let r = 0, g = 0, b = 0; for (const i of set) { r += px[i * 4]; g += px[i * 4 + 1]; b += px[i * 4 + 2]; } return [r / 8, g / 8, b / 8]; };
const best = new Uint8Array(8);
function color(out, o) {
  let be = Infinity;
  for (let flip = 0; flip < 2; flip++) {
    const A = avg(SUB[flip][0]), B = avg(SUB[flip][1]);
    const a5 = A.map((v) => Math.round(v * 31 / 255)), b5 = B.map((v) => Math.round(v * 31 / 255)), d = b5.map((v, i) => v - a5[i]);
    const diff = d.every((v) => v >= -4 && v <= 3); let c1, c2, h0, h1, h2;
    if (diff) { c1 = a5.map((v) => v << 3 | v >> 2); c2 = b5.map((v) => v << 3 | v >> 2); [h0, h1, h2] = a5.map((v, i) => v << 3 | d[i] & 7); }
    else { const a4 = A.map((v) => Math.round(v * 15 / 255)), b4 = B.map((v) => Math.round(v * 15 / 255)); c1 = a4.map((v) => v * 17); c2 = b4.map((v) => v * 17); [h0, h1, h2] = a4.map((v, i) => v << 4 | b4[i]); }
    fit(SUB[flip][0], c1[0], c1[1], c1[2], res); const e1 = res.e, t1 = res.t; fit(SUB[flip][1], c2[0], c2[1], c2[2], res2);
    if (e1 + res2.e >= be) continue;
    be = e1 + res2.e; let msb = 0, lsb = 0;
    for (let i = 0; i < 16; i++) { const v = (SUB[flip][0].includes(i) ? res : res2).idx[i], bit = (i & 3) * 4 + (i >> 2); msb |= (v >> 1) << bit; lsb |= (v & 1) << bit; }
    best[0] = h0; best[1] = h1; best[2] = h2; best[3] = t1 << 5 | res2.t << 2 | (diff ? 2 : 0) | flip; best[4] = msb >> 8; best[5] = msb; best[6] = lsb >> 8; best[7] = lsb;
  }
  out.set(best, o);
}
function alpha(out, o) {
  let mn = 255, mx = 0; for (let i = 0; i < 16; i++) { const a = px[i * 4 + 3]; if (a < mn) mn = a; if (a > mx) mx = a; }
  let be = Infinity, bb = 0, bm = 1, bt = 13;
  if (mn === mx) { bb = mn; be = 0; }
  for (let t = 0; t < 16 && be > 0; t++) {
    const T = EAC[t], m = Math.max(1, Math.min(15, Math.round((mx - mn) / (T[7] - T[3])))), base = clamp(Math.round((mn + mx) / 2 - (T[7] + T[3]) * m / 2)); let e = 0;
    for (let i = 0; i < 16 && e < be; i++) { const a = px[i * 4 + 3]; let q = 1e9; for (let k = 0; k < 8; k++) { const d = clamp(base + T[k] * m) - a; if (d * d < q) q = d * d; } e += q; }
    if (e < be) { be = e; bb = base; bm = m; bt = t; }
  }
  out[o] = bb; out[o + 1] = bm << 4 | bt; let acc = 0, n = 0, w = o + 2; const T = EAC[bt];
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
    const a = px[(y * 4 + x) * 4 + 3]; let q = 1e9, bi = 0; for (let k = 0; k < 8; k++) { const d = Math.abs(clamp(bb + T[k] * bm) - a); if (d < q) { q = d; bi = k; } }
    acc = acc << 3 | bi; n += 3; while (n >= 8) { out[w++] = acc >> (n - 8) & 255; n -= 8; acc &= (1 << n) - 1; }
  }
}
export function encode(rgba, s, withAlpha) {
  const n = s >> 2, bs = withAlpha ? 16 : 8, out = new Uint8Array(n * n * bs); let o = 0;
  for (let y = 0; y < s; y += 4) for (let x = 0; x < s; x += 4, o += bs) {
    for (let j = 0; j < 4; j++) for (let i = 0; i < 16; i++) px[j * 16 + i] = rgba[((y + j) * s + x) * 4 + i];
    if (withAlpha) { alpha(out, o); color(out, o + 8); } else color(out, o);
  }
  return out;
}

// Масштаб до квадрата s×s: усреднение по площади с весом альфы (кромки листвы не темнеют)
export function resize(src, w, h, s) {
  if (w === s && h === s) return src;
  const out = new Uint8Array(s * s * 4), fx = w / s, fy = h / s;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    let r = 0, g = 0, b = 0, a = 0, ww = 0, wa = 0;
    const tap = (sx, sy, k) => { const p = (((sy % h) + h) % h * w + ((sx % w) + w) % w) * 4, al = src[p + 3], q = k * (al + 1); r += src[p] * q; g += src[p + 1] * q; b += src[p + 2] * q; wa += q; a += al * k; ww += k; };
    const X = fx > 1 ? null : (x + .5) * fx - .5, Y = fy > 1 ? null : (y + .5) * fy - .5;
    const xs = X == null ? Array.from({ length: Math.ceil(fx) }, (_, i) => [Math.floor(x * fx) + i, 1]) : [[Math.floor(X), 1 - (X - Math.floor(X))], [Math.floor(X) + 1, X - Math.floor(X)]];
    const ys = Y == null ? Array.from({ length: Math.ceil(fy) }, (_, i) => [Math.floor(y * fy) + i, 1]) : [[Math.floor(Y), 1 - (Y - Math.floor(Y))], [Math.floor(Y) + 1, Y - Math.floor(Y)]];
    for (const [sx, kx] of xs) if (kx) for (const [sy, ky] of ys) if (ky) tap(sx, sy, kx * ky);
    const p = (y * s + x) * 4; out[p] = r / wa + .5; out[p + 1] = g / wa + .5; out[p + 2] = b / wa + .5; out[p + 3] = a / ww + .5;
  }
  return out;
}
const half = (src, s) => {
  const n = s >> 1, out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let r = 0, g = 0, b = 0, a = 0, w = 0;
    for (let k = 0; k < 4; k++) { const p = ((y * 2 + (k >> 1)) * s + x * 2 + (k & 1)) * 4, q = src[p + 3] + 1; r += src[p] * q; g += src[p + 1] * q; b += src[p + 2] * q; a += src[p + 3]; w += q; }
    const p = (y * n + x) * 4; out[p] = r / w + .5; out[p + 1] = g / w + .5; out[p + 2] = b / w + .5; out[p + 3] = a / 4 + .5;
  }
  return out;
};
// Полная цепочка уровней до 4×4 одним буфером
export function pack(rgba, w, h, s, withAlpha) {
  let im = resize(rgba, w, h, s); const parts = [];
  for (let n = s; n >= 4; n >>= 1) { parts.push(encode(im, n, withAlpha)); if (n > 4) im = half(im, n); }
  return Buffer.concat(parts);
}
