// Личные файлы игры (карта, машины и анимации GTA SA) для ПК и Android: список, который видит только личная сборка с ключом.
//   node tools/private/packs.mjs pack <папка> <файл.bin>        — собрать папку в один файл (формат tools/ios/mappack.h)
//   node tools/private/packs.mjs list <ключ> <список.json>      — записать www/assets/private.enc
// Список: {"legacy": "<manifest.json карты>", "packs": [{"id","file","url","dir","over"}]}, file — путь к .bin, остальное считается само.
// Ключ (64 hex-символа) и сами файлы в репозиторий не класть: в www/assets/private.enc адреса зашифрованы (AES-256-GCM).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash, createCipheriv, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const [mode, a, b] = process.argv.slice(2);

if (mode === 'pack') {
  const list = fs.readdirSync(a, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(a, path.join(e.parentPath, e.name)).split(path.sep).join('/')).sort();
  let id = 0;
  const recs = list.map((p) => {
    const raw = fs.readFileSync(path.join(a, p)), z = zlib.deflateRawSync(raw, { level: 9 }), name = Buffer.from(p), h = Buffer.alloc(14), crc = zlib.crc32(raw);
    id = zlib.crc32(p + crc, id);
    h.writeUInt16LE(name.length); h.writeUInt32LE(raw.length, 2); h.writeUInt32LE(z.length, 6); h.writeUInt32LE(crc, 10);
    return Buffer.concat([h, name, z]);
  });
  const h = Buffer.alloc(24);
  h.write('VXMAP01\n', 'latin1');
  [id, 1, 1, list.length].forEach((v, i) => h.writeUInt32LE(v, 8 + i * 4));
  fs.writeFileSync(b, Buffer.concat([h, ...recs]));
  console.log(b, fs.statSync(b).size, 'байт,', list.length, 'файлов');
} else if (mode === 'list') {
  if (!/^[0-9a-f]{64}$/.test(a || '')) { console.error('Ключ: 64 hex-символа'); process.exit(1); }
  const src = JSON.parse(fs.readFileSync(b, 'utf8'));
  const packs = src.packs.map(({ id, file, url, dir, over }) => {
    const d = fs.readFileSync(file);
    if (d.toString('latin1', 0, 8) !== 'VXMAP01\n') throw new Error('Не файл игры: ' + file);
    let sums = '';
    for (let i = d.readUInt32LE(20), o = 24; i > 0; i--) {
      const nl = d.readUInt16LE(o), z = d.readUInt32LE(o + 6);
      o += 14;
      sums += `${sha(zlib.inflateRawSync(d.subarray(o + nl, o + nl + z)))} ${d.toString('utf8', o, o + nl)}\n`;
      o += nl + z;
    }
    return { id, url, size: d.length, sha: sha(d), list: sha(sums), dir, ...(over && { over: true }) };
  });
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', Buffer.from(a, 'hex'), iv);
  const enc = Buffer.concat([iv, c.update(JSON.stringify({ legacy: src.legacy ? sha(fs.readFileSync(src.legacy)) : '', packs })), c.final(), c.getAuthTag()]);
  fs.writeFileSync(process.env.OUT || path.join(fileURLToPath(new URL('.', import.meta.url)), '../../www/assets/private.enc'), enc);
  console.log('private.enc:', packs.length, 'файлов,', (packs.reduce((s, p) => s + p.size, 0) / 1e6).toFixed(0), 'МБ');
} else { console.error('pack | list'); process.exit(1); }
