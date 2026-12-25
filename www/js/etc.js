// Текстуры карты GTA SA лежат в ETC (формат телефонов). Видеокарты ПК его не понимают, поэтому здесь они переводятся
// в BC1/BC3 — родной сжатый формат ПК: видеопамяти нужно в 6–8 раз меньше, чем распакованным. Работает в texworker.js, вне главного потока.
const MOD = [[2, 8], [5, 17], [9, 29], [13, 42], [18, 60], [24, 80], [33, 106], [47, 183]];
const EAC = [[-3, -6, -9, -15, 2, 5, 8, 14], [-3, -7, -10, -13, 2, 6, 9, 12], [-2, -5, -8, -13, 1, 4, 7, 12], [-2, -4, -6, -13, 1, 3, 5, 12], [-3, -6, -8, -12, 2, 5, 7, 11], [-3, -7, -9, -11, 2, 6, 8, 10], [-4, -7, -8, -11, 3, 6, 7, 10], [-3, -5, -8, -11, 2, 4, 7, 10], [-2, -6, -8, -10, 1, 5, 7, 9], [-2, -5, -8, -10, 1, 4, 7, 9], [-2, -4, -8, -10, 1, 3, 7, 9], [-2, -5, -7, -10, 1, 4, 6, 9], [-3, -4, -7, -10, 2, 3, 6, 9], [-1, -2, -3, -10, 0, 1, 2, 9], [-4, -6, -8, -9, 3, 5, 7, 8], [-3, -5, -7, -9, 2, 4, 6, 8]];
const c8 = (v) => v < 0 ? 0 : v > 255 ? 255 : v;
export function decodeEtc(src, o, s, alpha) {
  const out = new Uint8Array(s * s * 4), q = new Uint8Array(6);
  for (let by = 0; by < s; by += 4) for (let bx = 0; bx < s; bx += 4) {
    const a = o; if (alpha) o += 8;
    const f = src[o + 3];
    for (let k = 0; k < 3; k++) {
      const v = src[o + k];
      if (f & 2) { const b = v >> 3; let d = v & 7; if (d > 3) d -= 8; const e = b + d; q[k] = b << 3 | b >> 2; q[k + 3] = e << 3 | e >> 2; } else { q[k] = (v >> 4) * 17; q[k + 3] = (v & 15) * 17; }
    }
    const t0 = MOD[f >> 5], t1 = MOD[f >> 2 & 7], msb = src[o + 4] << 8 | src[o + 5], lsb = src[o + 6] << 8 | src[o + 7]; o += 8;
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
      const i = x * 4 + y, half = (f & 1 ? y : x) > 1 ? 1 : 0, t = half ? t1 : t0, m = t[lsb >> i & 1] * (msb >> i & 1 ? -1 : 1), p = ((by + y) * s + bx + x) * 4;
      out[p] = c8(q[half * 3] + m); out[p + 1] = c8(q[half * 3 + 1] + m); out[p + 2] = c8(q[half * 3 + 2] + m); out[p + 3] = 255;
      if (alpha) { const bit = i * 3 + 16, B = bit >> 3, w = (src[a + B] << 8 | (B < 7 ? src[a + B + 1] : 0)) >> (13 - (bit & 7)) & 7; out[p + 3] = c8(src[a] + EAC[src[a + 1] & 15][w] * (src[a + 1] >> 4)); }
    }
  }
  return out;
}

const PR = new Float64Array(8), PG = new Float64Array(8), PB = new Float64Array(8), CN = new Int32Array(8), PI = new Uint8Array(16), CODE = new Int32Array(8), AV = new Uint8Array(8), AI = new Uint8Array(16), AC = new Uint8Array(8), E = new Int32Array(2);
const U5 = new Float64Array(32), U6 = new Float64Array(64); for (let i = 0; i < 64; i++) { U6[i] = i * 255 / 63; if (i < 32) U5[i] = i * 255 / 31; }
const S5 = 31 / 255, S6 = 63 / 255, cl = (v) => v < 0 ? 0 : v > 255 ? 255 : v;
const to565 = (r, g, b) => (cl(r) * S5 + 0.5 | 0) << 11 | (cl(g) * S6 + 0.5 | 0) << 5 | (cl(b) * S5 + 0.5 | 0);
const EXT = new Uint8Array(32), DIF = new Uint8Array(256); for (let i = 0; i < 32; i++) EXT[i] = i << 3 | i >> 2; for (let v = 0; v < 256; v++) DIF[v] = EXT[(v >> 3) + ((v & 7) > 3 ? (v & 7) - 8 : v & 7) & 31];
const ROW = Uint8Array.from({ length: 16 }, (_, i) => ((i & 3) * 4 + (i >> 2)) * 2); // пиксель ETC (по столбцам) → сдвиг его кода в BC (по строкам)
const BC = [1, 3, 2, 0]; // доля первого цвета 0, 1/3, 2/3, 1 → код BC1

// коды 0…3 для восьми цветов блока при концах a, b (565); возвращает ошибку
function codes(a, b) {
  const r1 = U5[b >> 11], g1 = U6[b >> 5 & 63], b1 = U5[b & 31], dr = U5[a >> 11] - r1, dg = U6[a >> 5 & 63] - g1, db = U5[a & 31] - b1, L = dr * dr + dg * dg + db * db, k = L ? 3 / L : 0; let err = 0;
  for (let i = 0; i < 8; i++) {
    const n = CN[i]; if (n === 0) continue;
    const r = PR[i] - r1, g = PG[i] - g1, z = PB[i] - b1; let t = (r * dr + g * dg + z * db) * k + 0.5 | 0; if (t < 0) t = 0; else if (t > 3) t = 3;
    CODE[i] = t; const q = t / 3, x = r - dr * q, y = g - dg * q, w = z - db * q; err += (x * x + y * y + w * w) * n;
  }
  return err;
}
// главная ось цветов блока и крайние точки на ней
function ends() {
  let mr = 0, mg = 0, mb = 0; for (let i = 0; i < 8; i++) { const n = CN[i]; mr += PR[i] * n; mg += PG[i] * n; mb += PB[i] * n; } mr /= 16; mg /= 16; mb /= 16;
  let rr = 0, rg = 0, rb = 0, gg = 0, gb = 0, bb = 0;
  for (let i = 0; i < 8; i++) { const n = CN[i]; if (n === 0) continue; const r = PR[i] - mr, g = PG[i] - mg, b = PB[i] - mb, rn = r * n, gn = g * n; rr += r * rn; rg += rn * g; rb += rn * b; gg += g * gn; gb += gn * b; bb += b * b * n; }
  let x = rr + rg + rb, y = rg + gg + gb, z = rb + gb + bb, X = x * rr + y * rg + z * rb, Y = x * rg + y * gg + z * gb, Z = x * rb + y * gb + z * bb;
  x = X * rr + Y * rg + Z * rb; y = X * rg + Y * gg + Z * gb; z = X * rb + Y * gb + Z * bb; let L = x * x + y * y + z * z; if (!(L > 1e-9)) { x = rr; y = rg || gg; z = rb || bb; L = x * x + y * y + z * z || 1; }
  let lo = 1e9, hi = -1e9; for (let i = 0; i < 8; i++) if (CN[i] !== 0) { const d = (PR[i] - mr) * x + (PG[i] - mg) * y + (PB[i] - mb) * z; if (d < lo) lo = d; if (d > hi) hi = d; } lo /= L; hi /= L;
  E[0] = to565(mr + x * hi, mg + y * hi, mb + z * hi); E[1] = to565(mr + x * lo, mg + y * lo, mb + z * lo);
}
// концы по наименьшим квадратам при уже выбранных кодах
function refine() {
  let aa = 0, ab = 0, bb = 0, ar = 0, ag = 0, az = 0, br = 0, bg = 0, bz = 0;
  for (let i = 0; i < 8; i++) { const n = CN[i]; if (n === 0) continue; const a = CODE[i] / 3, b = 1 - a, an = a * n, bn = b * n; aa += a * an; ab += a * bn; bb += b * bn; ar += an * PR[i]; ag += an * PG[i]; az += an * PB[i]; br += bn * PR[i]; bg += bn * PG[i]; bz += bn * PB[i]; }
  let D = aa * bb - ab * ab; if (Math.abs(D) < 1e-3) return false; D = 1 / D;
  E[0] = to565((ar * bb - br * ab) * D, (ag * bb - bg * ab) * D, (az * bb - bz * ab) * D); E[1] = to565((br * aa - ar * ab) * D, (bg * aa - ag * ab) * D, (bz * aa - az * ab) * D); return true;
}

// один уровень s×s: ETC из src с места o → BC в out с места p; alpha — BC3. Возвращает, сколько байт прочитано (столько же и записано)
export function etcToBc(src, o, s, alpha, out, p) {
  const o0 = o, n = (s >> 2) * (s >> 2);
  for (let k = 0; k < n; k++) {
    if (alpha) { alphaBlock(src, o, out, p); o += 8; p += 8; }
    const f = src[o + 3], T0 = MOD[f >> 5], T1 = MOD[f >> 2 & 7], msb = src[o + 4] << 8 | src[o + 5], lsb = src[o + 6] << 8 | src[o + 7], R = src[o], G = src[o + 1], B = src[o + 2]; o += 8;
    let r0, g0, b0, r1, g1, b1;
    if (f & 2) { r0 = EXT[R >> 3]; g0 = EXT[G >> 3]; b0 = EXT[B >> 3]; r1 = DIF[R]; g1 = DIF[G]; b1 = DIF[B]; } else { r0 = (R >> 4) * 17; g0 = (G >> 4) * 17; b0 = (B >> 4) * 17; r1 = (R & 15) * 17; g1 = (G & 15) * 17; b1 = (B & 15) * 17; }
    for (let i = 0; i < 8; i++) CN[i] = 0;
    const flip = f & 1;
    for (let i = 0; i < 16; i++) { const q = (flip ? i << 1 : i >> 1) & 4 | (msb >> i & 1) << 1 | lsb >> i & 1; PI[i] = q; CN[q]++; }
    let same = -1, solid = true;
    for (let i = 0; i < 8; i++) {
      if (CN[i] === 0) continue; const T = i > 3 ? T1 : T0, m = i & 2 ? -T[i & 1] : T[i & 1];
      if (i > 3) { PR[i] = cl(r1 + m); PG[i] = cl(g1 + m); PB[i] = cl(b1 + m); } else { PR[i] = cl(r0 + m); PG[i] = cl(g0 + m); PB[i] = cl(b0 + m); }
      if (same < 0) same = i; else if (PR[i] !== PR[same] || PG[i] !== PG[same] || PB[i] !== PB[same]) solid = false;
    }
    let bits = 0, c0, c1;
    if (solid) c0 = c1 = to565(PR[same], PG[same], PB[same]);
    else {
      ends(); c0 = E[0]; c1 = E[1]; const e = codes(c0, c1); if (e > 160 && refine()) { if (codes(E[0], E[1]) < e) { c0 = E[0]; c1 = E[1]; } else codes(c0, c1); }
      if (c0 !== c1) { const less = c0 < c1; for (let i = 0; i < 8; i++) CODE[i] = BC[less ? 3 - CODE[i] : CODE[i]]; for (let i = 0; i < 16; i++) bits |= CODE[PI[i]] << ROW[i]; if (less) { const q = c0; c0 = c1; c1 = q; } }
    }
    out[p] = c0; out[p + 1] = c0 >> 8; out[p + 2] = c1; out[p + 3] = c1 >> 8; out[p + 4] = bits; out[p + 5] = bits >> 8; out[p + 6] = bits >> 16; out[p + 7] = bits >>> 24; p += 8;
  }
  return o - o0;
}
function alphaBlock(src, o, out, p) {
  const base = src[o], mul = src[o + 1] >> 4, T = EAC[src[o + 1] & 15]; let lo = 255, hi = 0, used = 0;
  const h = src[o + 2] << 16 | src[o + 3] << 8 | src[o + 4], l = src[o + 5] << 16 | src[o + 6] << 8 | src[o + 7];
  for (let i = 0; i < 8; i++) { used |= 1 << (AI[i] = h >> (21 - i * 3) & 7); used |= 1 << (AI[i + 8] = l >> (21 - i * 3) & 7); }
  for (let i = 0; i < 8; i++) if (used >> i & 1) { const v = cl(base + T[i] * mul); AV[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  let a = 0, b = 0;
  if (hi > lo) {
    for (let i = 0; i < 8; i++) if (used >> i & 1) { const q = Math.round((AV[i] - lo) * 7 / (hi - lo)); AC[i] = q === 7 ? 0 : q === 0 ? 1 : 8 - q; }
    for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) { const c = (y * 4 + x) * 3; a |= AC[AI[x * 4 + y]] << c; b |= AC[AI[x * 4 + y + 2]] << c; }
  }
  out[p] = hi; out[p + 1] = lo; out[p + 2] = a; out[p + 3] = a >> 8; out[p + 4] = a >> 16; out[p + 5] = b; out[p + 6] = b >> 8; out[p + 7] = b >> 16;
}

// весь файл текстуры со всеми уровнями. how: 'bc' — BC1/BC3, 'raw' — RGB565/RGBA8 для видеокарт без сжатия
export function convert(b, size, levels, alpha, how) {
  if (how === 'bc') { const out = new Uint8Array(b.length); for (let l = 0, n = size, o = 0; l < levels; l++, n >>= 1) o += etcToBc(b, o, n, alpha, out, o); return out; }
  let all = 0; for (let l = 0, n = size; l < levels; l++, n >>= 1) all += n * n * (alpha ? 4 : 2);
  const out = new Uint8Array(all); let o = 0, p = 0;
  for (let l = 0, n = size; l < levels; l++, n >>= 1) {
    const px = decodeEtc(b, o, n, alpha); o += (n >> 2) * (n >> 2) * (alpha ? 16 : 8);
    if (alpha) { out.set(px, p); p += n * n * 4; } else { const q = new Uint16Array(out.buffer, p, n * n); for (let i = 0; i < q.length; i++) q[i] = px[i * 4] >> 3 << 11 | px[i * 4 + 1] >> 2 << 5 | px[i * 4 + 2] >> 3; p += n * n * 2; }
  }
  return out;
}
