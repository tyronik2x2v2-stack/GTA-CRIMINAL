#!/usr/bin/env node
// Личная сборка VEXORIUM с картой GTA San Andreas на своём компьютере. Ничего никуда не отправляет.
//   node tools/gtasa/make-private.mjs --game <ZIP игры или папка с models/ data/ text/> --ipa <Vexorium-ios.zip или .ipa без карты> --out <папка>
// Результат: <out>/map — пакет карты, <out>/Vexorium-gtasa-PRIVATE.ipa — неподписанный IPA с картой. Публиковать нельзя.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const die = (t) => { console.error('\nОШИБКА: ' + t); process.exit(1); };
const game = arg('game'), base = arg('ipa'), out = path.resolve(arg('out') || 'vexorium-private');
if (!game || !fs.existsSync(game)) die('не найден архив или папка игры (--game)');
if (base && !fs.existsSync(base)) die('не найден IPA без карты (--ipa)');
fs.mkdirSync(out, { recursive: true });

const read = (fd, off, n) => { const b = Buffer.alloc(n); let g = 0; while (g < n) { const k = fs.readSync(fd, b, g, n - g, off + g); if (!k) throw new Error('файл обрезан'); g += k; } return b; };

// Оглавление ZIP (до 4 ГБ, без ZIP64). raw — исходная запись каталога, чтобы сохранить права и имена как есть
function openZip(file) {
  const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size, n = Math.min(size, 65557), t = read(fd, size - n, n);
  const e = t.lastIndexOf(Buffer.from([80, 75, 5, 6])); if (e < 0) die('это не ZIP или файл скачан не до конца: ' + file);
  const count = t.readUInt16LE(e + 10), cs = t.readUInt32LE(e + 12), co = t.readUInt32LE(e + 16);
  if (count === 0xffff || co === 0xffffffff) die('ZIP64 не поддерживается, распакуйте архив и укажите папку');
  const c = read(fd, co, cs), list = [];
  for (let o = 0, i = 0; i < count; i++) {
    const nl = c.readUInt16LE(o + 28), len = 46 + nl + c.readUInt16LE(o + 30) + c.readUInt16LE(o + 32);
    list.push({ name: c.toString('utf8', o + 46, o + 46 + nl), method: c.readUInt16LE(o + 10), csize: c.readUInt32LE(o + 20), size: c.readUInt32LE(o + 24), off: c.readUInt32LE(o + 42), raw: c.subarray(o, o + len) });
    o += len;
  }
  return { fd, list, co };
}
async function unzip(z, e, to) {
  const h = read(z.fd, e.off, 30), start = e.off + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (!e.csize) { fs.writeFileSync(to, ''); return; }
  const src = fs.createReadStream(null, { fd: z.fd, start, end: start + e.csize - 1, autoClose: false });
  await (e.method === 8 ? pipeline(src, zlib.createInflateRaw(), fs.createWriteStream(to)) : pipeline(src, fs.createWriteStream(to)));
  if (fs.statSync(to).size !== e.size) die('повреждён файл в архиве: ' + e.name);
}

// 1. Файлы игры
let input = path.resolve(game);
if (fs.statSync(game).isFile()) {
  const z = openZip(game), m = z.list.find((e) => /(^|\/)models\/gta3\.img$/i.test(e.name) && !/modloader/i.test(e.name));
  if (!m) die('в архиве нет models/gta3.img');
  const root = m.name.slice(0, -'models/gta3.img'.length); input = path.join(out, 'game');
  const want = z.list.filter((e) => { const r = e.name.startsWith(root) ? e.name.slice(root.length).toLowerCase() : ''; return r && !r.endsWith('/') && !r.split('/').includes('..') && (r === 'models/gta3.img' || r === 'models/gta_int.img' || r === 'text/american.gxt' || r.startsWith('data/')); });
  console.log('1/3 Распаковка файлов карты:', want.length);
  for (const e of want) await unzip(z, e, path.join(input, e.name.slice(root.length).toLowerCase()));
  fs.closeSync(z.fd);
} else console.log('1/3 Файлы игры берутся из папки', input);

// 2. Пакет карты
console.log('2/3 Сборка карты, это займёт несколько минут');
const map = path.join(out, 'map'); fs.mkdirSync(map, { recursive: true });
const r = spawnSync(process.execPath, ['--max-old-space-size=3000', path.join(here, 'build-package.mjs'), '--input', input, '--output', map, '--workers', '2'], { stdio: 'inherit' });
if (r.status !== 0 || !fs.existsSync(path.join(map, 'manifest.json'))) die('карта не собралась, пришлите текст выше разработчику');

// 3. IPA: копируем исходный архив и дописываем в него карту
if (!base) { console.log('3/3 IPA не указан — готов только пакет карты:', map); process.exit(0); }
console.log('3/3 Добавляю карту в IPA');
let ipa = path.resolve(base), z = openZip(ipa);
const inner = z.list.find((e) => /\.ipa$/i.test(e.name));
if (inner) { const t = path.join(out, 'base.ipa'); await unzip(z, inner, t); fs.closeSync(z.fd); ipa = t; z = openZip(ipa); }
const app = z.list.map((e) => /^(Payload\/[^/]+\.app\/)www\/index\.html$/.exec(e.name)).find(Boolean)?.[1];
if (!app) die('в IPA нет игры VEXORIUM');
if (!z.list.some((e) => e.name === app + 'www/js/gtasa-map.js')) die('этот IPA старой версии, нужен 4.0.0');
if (z.list.some((e) => e.name.startsWith(app + 'www/assets/gtasa/'))) die('в этом IPA карта уже есть');
const files = []; (function walk(d, rel) { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name), rel + e.name + '/') : files.push(rel + e.name); })(map, '');
const keep = files.filter((f) => /^(hd|lod|int|col|tex)\/|^(manifest\.json|paths\.bin|radar\.png)$/.test(f)).sort();
if (z.list.length + keep.length > 65534) die('слишком много файлов для ZIP');
const T = new Uint32Array(256).map((_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? (i >>> 1) ^ 0xedb88320 : i >>> 1; return i; });
const crc = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const dst = path.join(out, 'Vexorium-gtasa-PRIVATE.ipa'), fd = fs.openSync(dst, 'w'); let pos = 0;
const put = (b) => { let g = 0; while (g < b.length) g += fs.writeSync(fd, b, g, b.length - g, pos + g); pos += b.length; };
for (let o = 0; o < z.co; o += 1 << 24) put(read(z.fd, o, Math.min(1 << 24, z.co - o)));
fs.closeSync(z.fd);
const dir = z.list.map((e) => e.raw), DATE = 0x5d97; // 23.12.2026
for (const f of keep) {
  const b = fs.readFileSync(path.join(map, f)), n = Buffer.from(app + 'www/assets/gtasa/' + f), d = zlib.deflateRawSync(b), zip = d.length < b.length, body = zip ? d : b, off = pos;
  const h = Buffer.alloc(26); h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(zip ? 8 : 0, 4); h.writeUInt16LE(DATE, 8); h.writeUInt32LE(crc(b), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(b.length, 18); h.writeUInt16LE(n.length, 22);
  put(Buffer.concat([Buffer.from([80, 75, 3, 4]), h, n])); put(body);
  const t = Buffer.alloc(14); t.writeUInt32LE((0o100644 << 16) >>> 0, 6); t.writeUInt32LE(off, 10);
  dir.push(Buffer.concat([Buffer.from([80, 75, 1, 2, 20, 3]), h, t, n]));
}
const co = pos, cd = Buffer.concat(dir); put(cd);
const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(dir.length, 8); end.writeUInt16LE(dir.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(co, 16); put(end);
fs.closeSync(fd);
console.log(`\nГОТОВО: ${dst} (${(pos / 1e6).toFixed(0)} МБ). Подпишите файл и установите на iPhone.`);
