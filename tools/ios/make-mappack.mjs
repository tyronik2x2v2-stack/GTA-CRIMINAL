// Карта отдельными файлами для iPhone: node tools/ios/make-mappack.mjs <пакет> <папка> [частей=4]
// Личные файлы: содержат ресурсы GTA SA, в репозиторий и публичные релизы не класть.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [pkg, out, n = '4'] = process.argv.slice(2), N = +n;
if (!fs.existsSync(path.join(pkg || '', 'manifest.json')) || !out) { console.error('Нет пакета карты'); process.exit(1); }
const list = [];
const walk = (r) => { for (const e of fs.readdirSync(path.join(pkg, r), { withFileTypes: true })) { const p = r ? r + '/' + e.name : e.name; if (e.isDirectory()) walk(p); else list.push(p); } };
for (const d of ['hd', 'lod', 'int', 'col', 'tex']) walk(d);
list.push('paths.bin', 'radar.png', 'manifest.json');
let id = 0;
const recs = list.map((p) => {
  const raw = fs.readFileSync(path.join(pkg, p)), z = zlib.deflateRawSync(raw, { level: 9 }), name = Buffer.from(p), h = Buffer.alloc(14);
  const crc = zlib.crc32(raw);
  id = zlib.crc32(p + crc, id);
  h.writeUInt16LE(name.length); h.writeUInt32LE(raw.length, 2); h.writeUInt32LE(z.length, 6); h.writeUInt32LE(crc, 10);
  return Buffer.concat([h, name, z]);
});
const total = recs.reduce((s, r) => s + r.length, 0);
const parts = Array.from({ length: N }, () => []);
let k = 0, sum = 0;
for (const r of recs) { if (k < N - 1 && sum >= (total * (k + 1)) / N) k++; parts[k].push(r); sum += r.length; }
fs.mkdirSync(out, { recursive: true });
parts.forEach((p, i) => {
  const h = Buffer.alloc(24);
  h.write('VXMAP01\n', 'latin1');
  [id, i + 1, N, p.length].forEach((v, j) => h.writeUInt32LE(v, 8 + j * 4));
  const f = path.join(out, `map${i + 1}.bin`);
  fs.writeFileSync(f, Buffer.concat([h, ...p]));
  console.log(f, fs.statSync(f).size, 'байт,', p.length, 'файлов');
});
