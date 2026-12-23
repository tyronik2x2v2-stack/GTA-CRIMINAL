// Контрольные суммы карты для проверки файлов в лаунчере: node tools/ios/map-sums.mjs map1.bin map2.bin… > map.sum
// Строка: номер части, SHA-256, путь. Самих ресурсов GTA SA в списке нет.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';

const out = [];
for (const f of process.argv.slice(2)) {
  const b = fs.readFileSync(f);
  if (b.toString('latin1', 0, 8) !== 'VXMAP01\n') throw new Error('Не файл карты: ' + f);
  const part = b.readUInt32LE(12), count = b.readUInt32LE(20);
  for (let i = 0, o = 24; i < count; i++) {
    const nl = b.readUInt16LE(o), z = b.readUInt32LE(o + 6), name = b.toString('utf8', o + 14, o + 14 + nl);
    if (/\s/.test(name)) throw new Error('Пробел в имени: ' + name);
    o += 14 + nl;
    out.push(`${part} ${createHash('sha256').update(zlib.inflateRawSync(b.subarray(o, o + z))).digest('hex')} ${name}`);
    o += z;
  }
}
process.stdout.write(out.join('\n'));
