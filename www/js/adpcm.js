// Звук голоса: 16 кГц, IMA ADPCM, 4 бита на отсчёт. Кадр 40 мс = 640 отсчётов = 320 байт, каждый кадр разбирается сам по себе.
export const RATE = 16000, SAMPLES = 640, HEAD = 8, FRAME = HEAD + SAMPLES / 2;
const STEP = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
const NEXT = [-1, -1, -1, -1, 2, 4, 6, 8];
function step(s, code) { const q = STEP[s.i]; let d = q >> 3; if (code & 4) d += q; if (code & 2) d += q >> 1; if (code & 1) d += q >> 2; s.p = Math.max(-32768, Math.min(32767, s.p + (code & 8 ? -d : d))); s.i = Math.max(0, Math.min(88, s.i + NEXT[code & 7])); return s.p; }

// кадр: [1, дальность, номер, ступень, уровень(2), кто говорит(2, ставит сервер), звук…]; st — { p, i } между кадрами
export function encode(pcm, st, mode = 1, seq = 0) {
  const b = new Uint8Array(FRAME), v = new DataView(b.buffer); b[0] = 1; b[1] = mode; b[2] = seq & 255; b[3] = st.i; v.setInt16(4, st.p, true);
  for (let n = 0; n < SAMPLES; n++) { const x = Math.max(-32768, Math.min(32767, Math.round(pcm[n] * 32767))), q = STEP[st.i]; let d = x - st.p, c = 0; if (d < 0) { c = 8; d = -d; } if (d >= q) { c |= 4; d -= q; } if (d >= q >> 1) { c |= 2; d -= q >> 1; } if (d >= q >> 2) c |= 1; step(st, c); b[HEAD + (n >> 1)] |= n & 1 ? c << 4 : c; }
  return b;
}
export function decode(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf); if (b.length !== FRAME || b[0] !== 1) return null; const v = new DataView(b.buffer, b.byteOffset, b.length), st = { p: v.getInt16(4, true), i: Math.min(88, b[3]) }, pcm = new Float32Array(SAMPLES);
  for (let n = 0; n < SAMPLES; n++) pcm[n] = step(st, n & 1 ? b[HEAD + (n >> 1)] >> 4 : b[HEAD + (n >> 1)] & 15) / 32768; return { mode: b[1], seq: b[2], id: v.getUint16(6, true), pcm };
}
// частота микрофона → 16 кГц кусками любой длины. Работает и в потоке звука (код класса уходит туда текстом), поэтому без внешних имён.
export class Down {
  constructor(rate, out) { this.k = rate / 16000; this.p = 0; this.last = 0; this.b = new Float32Array(640); this.n = 0; this.out = out; }
  push(a) { let p = this.p; for (;;) { const i = Math.floor(p); if (i + 1 >= a.length) break; const s = i < 0 ? this.last : a[i]; this.b[this.n++] = s + (a[i + 1] - s) * (p - i); if (this.n === 640) { this.out(this.b); this.b = new Float32Array(640); this.n = 0; } p += this.k; } this.p = p - a.length; this.last = a[a.length - 1]; }
}
// 16 кГц → частота колонок; last — последний отсчёт прошлого кадра, чтобы кадры стыковались без щелчка
export function up(pcm, last, rate) { const n = Math.round((SAMPLES * rate) / RATE), o = new Float32Array(n), k = RATE / rate; for (let j = 0; j < n; j++) { const x = (j + 1) * k - 1, i = Math.min(SAMPLES - 1, Math.floor(x + 1e-9)), a = i < 0 ? last : pcm[i], b = pcm[Math.min(SAMPLES - 1, i + 1)]; o[j] = a + (b - a) * Math.max(0, x - i); } return o; }
