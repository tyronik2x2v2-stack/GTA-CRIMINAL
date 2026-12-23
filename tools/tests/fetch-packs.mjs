// Скачать файлы игры GTA SA по открытому списку www/assets/private.json и распаковать в www/assets — как это делает приложение.
//   node tools/tests/fetch-packs.mjs [gta|gtasa …]   (без аргументов — всё)
// Проверяет размер, SHA-256 пакета и каждого файла внутри. Распакованное в репозиторий не попадает (.gitignore).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';

const root = path.resolve(import.meta.dirname, '../../www/assets'), sha = (b) => createHash('sha256').update(b).digest('hex');
const only = process.argv.slice(2), { packs } = JSON.parse(fs.readFileSync(path.join(root, 'private.json'), 'utf8'));
for (const p of packs) {
  if (only.length && !only.includes(p.dir)) continue;
  let d;
  for (let i = 0; ; i++) {
    const r = await fetch(p.url); d = Buffer.from(await r.arrayBuffer());
    if (r.ok && d.length === p.size) break;
    if (i > 3) throw new Error(`${p.id}: HTTP ${r.status}, ${d.length} байт вместо ${p.size}`);
    await new Promise((f) => setTimeout(f, 3000 * (i + 1)));
  }
  if (sha(d) !== p.sha) throw new Error(p.id + ': не та контрольная сумма');
  let sums = '', n = d.readUInt32LE(20);
  for (let i = n, o = 24; i > 0; i--) {
    const nl = d.readUInt16LE(o), z = d.readUInt32LE(o + 6); o += 14;
    const name = d.toString('utf8', o, o + nl), raw = zlib.inflateRawSync(d.subarray(o + nl, o + nl + z)); o += nl + z;
    if (name.split('/').some((c) => !c || c[0] === '.')) throw new Error('Плохое имя: ' + name);
    sums += `${sha(raw)} ${name}\n`;
    const f = path.join(root, p.dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, raw);
  }
  if (sha(sums) !== p.list) throw new Error(p.id + ': не тот список файлов');
  console.log(p.id, (p.size / 1e6).toFixed(1), 'МБ,', n, 'файлов — верно');
}
