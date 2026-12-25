// Текстуры карты на ПК: перевод ETC → BC1/BC3 (www/js/etc.js) не портит картинку и не меняет размер
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { decodeEtc, etcToBc, convert } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(new URL('../../www/js/etc.js', import.meta.url), 'utf8')));

// эталонная распаковка BC1/BC3 по описанию формата
function decodeBc(src, o, s, alpha) {
  const out = new Uint8Array(s * s * 4), u = (c) => [(c >> 11) * 255 / 31, (c >> 5 & 63) * 255 / 63, (c & 31) * 255 / 31];
  for (let by = 0; by < s; by += 4) for (let bx = 0; bx < s; bx += 4) {
    let A = null;
    if (alpha) {
      const a0 = src[o], a1 = src[o + 1], P = [a0, a1]; for (let i = 1; i < 7; i++) P.push(a0 > a1 ? ((7 - i) * a0 + i * a1) / 7 : i < 5 ? ((5 - i) * a0 + i * a1) / 5 : i === 5 ? 0 : 255);
      const h = [src[o + 2] | src[o + 3] << 8 | src[o + 4] << 16, src[o + 5] | src[o + 6] << 8 | src[o + 7] << 16]; A = (i) => P[h[i >> 3] >> (i & 7) * 3 & 7]; o += 8;
    }
    const c0 = src[o] | src[o + 1] << 8, c1 = src[o + 2] | src[o + 3] << 8, a = u(c0), b = u(c1), four = alpha || c0 > c1;
    const P = [a, b, a.map((v, i) => (four ? (2 * v + b[i]) / 3 : (v + b[i]) / 2)), a.map((v, i) => (four ? (v + 2 * b[i]) / 3 : 0))];
    for (let i = 0; i < 16; i++) { const q = P[src[o + 4 + (i >> 2)] >> (i & 3) * 2 & 3], p = ((by + (i >> 2)) * s + bx + (i & 3)) * 4; for (let k = 0; k < 3; k++) out[p + k] = Math.round(q[k]); out[p + 3] = A ? Math.round(A(i)) : 255; }
    o += 8;
  }
  return out;
}
let seed = 7; const rnd = (n) => (seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0, (seed >>> 8) % n);
// блоки, похожие на настоящие: два близких цвета и разброс яркости; оба вида ETC1 и оба поворота
function etc(n, alpha) {
  const b = new Uint8Array(n * (alpha ? 16 : 8));
  for (let i = 0, o = 0; i < n; i++) {
    if (alpha) { b[o] = rnd(256); b[o + 1] = rnd(256); for (let k = 2; k < 8; k++) b[o + k] = rnd(256); o += 8; }
    const diff = rnd(2); for (let k = 0; k < 3; k++) b[o + k] = diff ? 4 + rnd(24) << 3 | [0, 1, 2, 7, 6][rnd(5)] : rnd(15) * 17 + rnd(2);
    b[o + 3] = rnd(5) << 5 | rnd(5) << 2 | diff << 1 | rnd(2); for (let k = 4; k < 8; k++) b[o + k] = rnd(256); o += 8;
  }
  return b;
}
const psnr = (A, B, ch) => { let e = 0, n = 0; for (let i = 0; i < A.length; i += 4) for (const c of ch) { e += (A[i + c] - B[i + c]) ** 2; n++; } return 10 * Math.log10(65025 * n / (e || 1)); };

test('BC1: цвет почти не меняется, все блоки в четырёхцветном режиме', () => {
  const s = 128, b = etc(1024, false), out = new Uint8Array(b.length); assert.equal(etcToBc(b, 0, s, false, out, 0), b.length);
  assert.ok(psnr(decodeEtc(b, 0, s, false), decodeBc(out, 0, s, false), [0, 1, 2]) > 30);
  for (let o = 0; o < out.length; o += 8) { const c0 = out[o] | out[o + 1] << 8, c1 = out[o + 2] | out[o + 3] << 8; assert.ok(c0 > c1 || (c0 === c1 && !(out[o + 4] | out[o + 5] | out[o + 6] | out[o + 7])), 'иначе в текстуре появились бы чёрные точки'); }
});
test('BC3: прозрачность на месте', () => {
  const s = 64, b = etc(256, true), out = convert(b, s, 1, true, 'bc'); assert.equal(out.length, b.length);
  const A = decodeEtc(b, 0, s, true), B = decodeBc(out, 0, s, true); assert.ok(psnr(A, B, [3]) > 32); assert.ok(psnr(A, B, [0, 1, 2]) > 30);
  const full = new Uint8Array(16); full.set([255, 0x0d]); assert.equal(decodeBc(convert(full, 4, 1, true, 'bc'), 0, 4, true)[3], 255);
});
test('все уровни подряд; без сжатия — RGB565 и RGBA8', () => {
  const blocks = 16 * 16 + 8 * 8 + 4 * 4 + 2 * 2 + 1, b = etc(blocks, false), px = 4096 + 1024 + 256 + 64 + 16;
  assert.equal(convert(b, 64, 5, false, 'bc').length, b.length); assert.equal(convert(b, 64, 5, false, 'raw').length, px * 2);
  const a = etc(blocks, true), raw = convert(a, 64, 5, true, 'raw'); assert.equal(raw.length, px * 4); assert.deepEqual(raw.subarray(0, 64 * 64 * 4), decodeEtc(a, 0, 64, true));
});
