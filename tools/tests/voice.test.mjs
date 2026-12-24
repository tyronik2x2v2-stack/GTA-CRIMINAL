// Голос: сжатие не портит речь, частоты пересчитываются без щелчков, сервер отдаёт звук только тем, кто рядом
import test from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode, Down, up, FRAME, SAMPLES } from '../../www/js/adpcm.js';
import { voiceFrame, RANGE, FRAME as SF } from '../../server/voice.js';

const tone = (n, rate, f = 300, amp = 0.4) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / rate) + 0.1 * Math.sin((2 * Math.PI * f * 4.3 * i) / rate));
const snr = (a, b) => { let s = 0, e = 0; for (let i = 0; i < a.length; i++) { s += a[i] ** 2; e += (a[i] - b[i]) ** 2; } return 10 * Math.log10(s / (e || 1e-12)); };

test('сжатие: 40 мс за 328 байт, речь слышна чисто, кадры независимы', () => {
  assert.equal(FRAME, SF); const x = tone(SAMPLES * 5, 16000), st = { p: 0, i: 0 }, out = []; for (let k = 0; k < 5; k++) { const f = encode(x.subarray(k * SAMPLES, (k + 1) * SAMPLES), st, 2, k); assert.equal(f.length, FRAME); const d = decode(f); assert.equal(d.mode, 2); assert.equal(d.seq, k); out.push(d.pcm); } for (let k = 1; k < 5; k++) assert.ok(snr(x.subarray(k * SAMPLES, (k + 1) * SAMPLES), out[k]) > 20, 'шум слишком громкий');
  assert.equal(decode(new Uint8Array(10)), null); const loud = Float32Array.from({ length: SAMPLES }, (_, i) => (i % 2 ? 9 : -9)); for (const v of decode(encode(loud, { p: 0, i: 88 })).pcm) assert.ok(Math.abs(v) <= 1);
});
test('частоты: 44,1 и 48 кГц туда и обратно, куски любой длины', () => {
  for (const rate of [44100, 48000]) { const x = tone(rate, rate, 440), got = [], d = new Down(rate, (b) => got.push(b)); for (let i = 0; i < x.length; ) { const n = 128 + (i % 5) * 61; d.push(x.subarray(i, i + n)); i += n; } assert.ok(got.length >= 24 && got.length <= 25, `кадров ${got.length}`); const y = got.flatMap((b) => [...b]), ref = tone(y.length, 16000, 440); assert.ok(snr(ref, y) > 25, 'искажение вниз');
    let last = 0; const back = []; for (const b of got) { const o = up(b, last, rate); assert.equal(o.length, rate / 25); back.push(...o); last = b[SAMPLES - 1]; } let jump = 0; for (let i = 1; i < back.length; i++) jump = Math.max(jump, Math.abs(back[i] - back[i - 1])); assert.ok(jump < 0.08, `щелчок на стыке: ${jump}`); }
});
test('сервер: слышат только рядом, в том же помещении и с включённым голосом', () => {
  const mk = (id, x, more = {}) => ({ id, x, z: 0, y: 0, mp: 'sa', i: '', acc: {}, ws: { readyState: 1, bufferedAmount: 0, out: [], send(b) { this.out.push(b); } }, ...more }), me = mk(1, 0), near = mk(2, RANGE[1] - 1), far = mk(3, RANGE[1] + 1), home = mk(4, 1, { i: 'house' }), off = mk(5, 1, { voxOff: true }), slow = mk(6, 1), up2 = mk(7, 1, { y: 40 }); slow.ws.bufferedAmount = 1e6; const all = new Map([me, near, far, home, off, slow, up2].map((p) => [p.id, p])), f = (m = 1) => { const b = Buffer.alloc(SF); b[0] = 1; b[1] = m; return b; };
  assert.equal(voiceFrame(me, f(), all, 1000), 1); assert.equal(near.ws.out[0].readUInt16LE(6), 1); assert.equal(voiceFrame(me, f(2), all, 1040), 2); assert.equal(voiceFrame(me, f(0), all, 1080), 0);
  for (const bad of [Buffer.alloc(5), Buffer.alloc(SF), Buffer.alloc(9000, 1), f(7)]) assert.equal(voiceFrame(me, bad, all, 1100), 0); let n = 0; for (let i = 0; i < 1000; i++) n += voiceFrame(me, f(), all, 2000); assert.ok(n <= 40, 'поток не ограничен'); me.acc.mute = 1e15; assert.equal(voiceFrame(me, f(), all, 90000), 0, 'с баном чата не говорят');
});
