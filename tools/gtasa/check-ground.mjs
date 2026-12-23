// Проверка пакета: под каждым узлом дорог и тротуаров должна быть видимая (обращённая вверх) земля.
// node tools/gtasa/check-ground.mjs --package DIR
import fs from 'node:fs';
const dir = process.argv[process.argv.indexOf('--package') + 1], S = 8, H = new Map();
const m = JSON.parse(fs.readFileSync(dir + '/manifest.json')), { Paths } = await import('data:text/javascript;base64,' + fs.readFileSync(new URL('../../www/js/gtasa-paths.js', import.meta.url)).toString('base64'));
const { PLACES } = await import('data:text/javascript;base64,' + fs.readFileSync(new URL('../../www/js/gtasa-places.js', import.meta.url)).toString('base64'));
const L = [...PLACES.pois, ...PLACES.houses.map((h) => ({ ...h, type: 'дом ' + h.id })), PLACES.spawn, PLACES.jail, PLACES.jail.exit, ...PLACES.rocks, PLACES.loaderPick, PLACES.loaderDrop, PLACES.mineDrop, PLACES.garbageDrop, ...PLACES.spawns.map((q) => q[1])];
const b = fs.readFileSync(dir + '/paths.bin'), P = new Paths(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), n0 = P.n, n = n0 + L.length, at = { x: (i) => (i < n0 ? P.x(i) : L[i - n0].x), y: (i) => (i < n0 ? P.y(i) : L[i - n0].y), z: (i) => (i < n0 ? P.z(i) : L[i - n0].z) }, best = new Float32Array(n).fill(99), back = new Float32Array(n).fill(99);
for (let i = 0; i < n; i++) { const k = Math.floor(at.x(i) / S) * 4096 + Math.floor(at.z(i) / S); (H.get(k) || H.set(k, []).get(k)).push(i); }
for (const c of Object.keys(m.cells.hd)) {
  const f = fs.readFileSync(`${dir}/hd/${c}.bin`), hl = f.readUInt32LE(0), h = JSON.parse(f.toString('utf8', 4, 4 + hl)), o = 4 + hl;
  for (const g of h.g) {
    const V = new Uint16Array(f.buffer.slice(f.byteOffset + o + g.v, f.byteOffset + o + g.v + g.n * 16)), q = f.buffer.slice(f.byteOffset + o + g.i, f.byteOffset + o + g.i + g.all * g.w), I = g.w === 4 ? new Uint32Array(q) : new Uint16Array(q);
    for (let t = 0; t < I.length; t += 3) {
      const p = [0, 1, 2].map((k) => { const j = I[t + k] * 8; return [h.o[0] + V[j] * h.s, h.o[1] + V[j + 1] * h.s, h.o[2] + V[j + 2] * h.s]; }), [A, B, C] = p;
      const ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]); if (Math.abs(ny) < 1e-3) continue;
      const x0 = Math.min(A[0], B[0], C[0]), x1 = Math.max(A[0], B[0], C[0]), z0 = Math.min(A[2], B[2], C[2]), z1 = Math.max(A[2], B[2], C[2]);
      for (let i = Math.floor(x0 / S); i <= Math.floor(x1 / S); i++) for (let j = Math.floor(z0 / S); j <= Math.floor(z1 / S); j++) for (const u of H.get(i * 4096 + j) || []) {
        const x = at.x(u), z = at.z(u); if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        const a = ((B[2] - z) * (C[0] - x) - (B[0] - x) * (C[2] - z)) / ny, d = ((C[2] - z) * (A[0] - x) - (C[0] - x) * (A[2] - z)) / ny, e = 1 - a - d; if (a < -1e-3 || d < -1e-3 || e < -1e-3) continue;
        const dy = Math.abs(a * A[1] + d * B[1] + e * C[1] - at.y(u)), T = ny > 0 || g.k ? best : back; if (dy < T[u]) T[u] = dy;
      }
    }
  }
}
for (let i = n0; i < n; i++) if (best[i] > 0.6) console.log('МЕСТО', L[i - n0].type, L[i - n0].name || '', L[i - n0].x, L[i - n0].z, 'до видимой земли', best[i].toFixed(2));
const bad = []; for (let i = 0; i < n0; i++) if (best[i] > 2.5 && at.y(i) < 850 && !(P.f[i] & 2)) bad.push(i);
// (let i = 0; i < n; i++) if (best[i] > 2.5 && at.y(i) < 850 && !(P.f[i] & 2)) bad.push(i);
const G = {}; for (const i of bad) { const k = Math.round(at.x(i) / 40) * 40 + ',' + Math.round(at.z(i) / 40) * 40; const g = (G[k] ||= { n: 0, back: 0, y: at.y(i) | 0, car: 0 }); g.n++; if (back[i] < 2.5) g.back++; if (P.car(i)) g.car++; }
console.log(`узлов ${n0}, без видимой земли ${bad.length}`); for (const [k, g] of Object.entries(G).sort((a, b) => b[1].n - a[1].n).slice(0, 70)) console.log(k, JSON.stringify(g));
