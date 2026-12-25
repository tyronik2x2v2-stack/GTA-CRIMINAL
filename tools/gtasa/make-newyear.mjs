#!/usr/bin/env node
// Новогодние украшения на карте GTA SA: ищет свободные места для ёлок и снеговиков у точек игры и домов, а также места подарков.
// Пишет www/js/newyear-places.js (большие ёлки в нём правятся руками и сохраняются) и server/gifts.json.
// node tools/gtasa/make-newyear.mjs --package <папка пакета>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Collision } from '../../www/js/gtasa-col.js';
import { Paths } from '../../www/js/gtasa-paths.js';
const i = process.argv.indexOf('--package'), root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), pkg = i > 0 ? process.argv[i + 1] : path.join(root, 'www/assets/gtasa');
const m = JSON.parse(fs.readFileSync(path.join(pkg, 'manifest.json'))), buf = (f) => { const b = fs.readFileSync(path.join(pkg, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const P = new Paths(buf('paths.bin')), C = new Collision('', m.cell, new Set(m.col), m.water);
C.at = function (x, z) { const k = this.key(x, z); if (!this.cells.has(k) && this.keys.has(k)) { this.cells.set(k, this.index(k, buf(`col/${k}.bin`))); if (this.cells.size > 60) this.cells.delete(this.cells.keys().next().value); } return this.cells.get(k); };
const r2 = (v) => Math.round(v * 100) / 100, file = path.join(root, 'www/js/newyear-places.js');
const { PLACES } = await import(pathToFileURL(path.join(root, 'www/js/gtasa-places.js'))), { BIG } = await import(pathToFileURL(file));
let seed = 20261231; const rnd = () => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0; return ((seed ^ (seed >>> 14)) >>> 0) / 4294967296; };
const taken = BIG.map((b) => [b.x, b.z, b.h * 0.33 + 2]), marks = [...PLACES.pois, ...PLACES.houses, ...PLACES.spawns.map((s) => s[1])];
const onRoad = (x, z, y, pad) => { for (const n of P.around(x, z, 40)) { if (!P.car(n) || Math.abs(P.y(n) - y) > 5) continue; const r = P.road(x, z, y, 40); return !!r && r.d < r.half + pad; } return false; };
// свободно ли место: ровная земля на высоте y, рядом нет стен, над головой небо, не дорога и не метка игры
function free(x, z, y, r, tall, pad = 1.2) {
  const f = C.floor(x, z, y + 0.7); if (f == null || Math.abs(f - y) > 0.9) return null; if (C.waterY(x, z) != null && C.waterY(x, z) > f - 0.3) return null;
  for (const [a, b] of [[r, 0], [-r, 0], [0, r], [0, -r]]) { const g = C.floor(x + a, z + b, f + 0.5); if (g == null || Math.abs(g - f) > 0.18) return null; }
  if (C.collide(x, z, r, f, 0.25, 2.4).hit || C.ceiling(x, z, f + 0.3) < f + tall || onRoad(x, z, f, pad)) return null;
  if (taken.some(([a, b, q]) => Math.hypot(a - x, b - z) < q + r)) return null; return f;
}
const small = [], men = [];
function spot(p, r, tall, lo, hi, gap, put) {
  const a0 = rnd() * 6.28; for (let d = lo; d <= hi; d += 0.7) for (let k = 0; k < 14; k++) { const a = a0 + (k / 14) * Math.PI * 2, x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d; if (marks.some((q) => Math.hypot(q.x - x, q.z - z) < 2 + r)) continue; const y = free(x, z, p.y, r, tall); if (y == null) continue; taken.push([x, z, gap]); put(r2(x), r2(y), r2(z), a); return true; } return false;
}
const MAIN = ['cityhall', 'hospital', 'police', 'casino', 'dealer', 'station', 'bank', 'gov', 'news'];
for (const p of PLACES.pois) { if (['arena', 'jail', 'loader', 'miner'].includes(p.type)) continue; const big = MAIN.includes(p.type), h = big ? 3.6 : p.type === 'atm' ? 2 : 2.6; for (let n = big ? 2 : 1; n--;) spot(p, h * 0.3, h + 0.4, 2.6, 13, 1.2, (x, y, z) => small.push([x, y, z, r2(h * (0.92 + rnd() * 0.16))])); if (p.type === 'shop' || p.type === 'hospital') spot(p, 0.6, 2, 3, 12, 1, (x, y, z, a) => men.push([x, y, z, r2(a + Math.PI), r2(0.9 + rnd() * 0.2)])); }
PLACES.houses.forEach((h, k) => { spot(h, 0.6, 2.4, 2.6, 9, 0.8, (x, y, z) => small.push([x, y, z, r2(1.9 + rnd() * 0.4)])); if (k % 3 === 0) spot(h, 0.6, 2, 3, 11, 0.8, (x, y, z, a) => men.push([x, y, z, r2(a), r2(0.85 + rnd() * 0.25)])); });
for (const b of BIG) for (let n = 0; n < 3; n++) spot(b, 0.6, 2, b.h * 0.33 + 1.5, b.h * 0.33 + 12, 0.8, (x, y, z, a) => men.push([x, y, z, r2(a), r2(0.95 + rnd() * 0.25)]));
// подарки: по тротуарам городов, не ближе 45 м друг к другу
const gifts = [], ped = []; for (let n = 0; n < P.n; n++) if (!P.car(n) && !(P.f[n] & 2) && P.s[n] !== P.s[n + 1]) ped.push(n);
const towns = [[...[1480, 1700], 900, 70], [-1990, -200, 800, 45], [2080, -1500, 900, 45]];
for (const [cx, cz, R, N] of towns) { let have = 0; for (let t = 0; t < 9000 && have < N; t++) { const n = ped[Math.floor(rnd() * ped.length)], x = P.x(n) + (rnd() - 0.5) * 5, z = P.z(n) + (rnd() - 0.5) * 5; if (Math.hypot(x - cx, z - cz) > R || gifts.some((g) => Math.hypot(g[0] - x, g[2] - z) < 45)) continue; if (P.y(n) > 800) continue; /* помещения игры */ const y = free(x, z, P.y(n), 0.45, 3, 0.5); if (y == null) continue; gifts.push([r2(x), r2(y), r2(z)]); have++; } }
const row = (l) => '[\n' + l.map((q) => '  ' + JSON.stringify(q)).join(',\n') + ',\n]', old = fs.readFileSync(file, 'utf8');
fs.writeFileSync(file, old.slice(0, old.indexOf('export const SMALL')) + `export const SMALL = ${row(small)};\nexport const SNOWMEN = ${row(men)};\n`);
fs.writeFileSync(path.join(root, 'server/gifts.json'), `{"trees":${JSON.stringify(BIG.map((b) => [b.x, b.z, b.name]))},\n"gifts":[${gifts.map((g) => JSON.stringify(g)).join(',\n')}]}\n`);
console.log('ёлок', small.length, 'снеговиков', men.length, 'мест подарков', gifts.length);
