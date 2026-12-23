// Разница между двумя сборками IPA: node tools/pc/delta.mjs старая.ipa новая.ipa delta.gz
// Vexorium.exe с этим файлом собирает новую сборку из уже скачанной старой — карту заново качать не нужно.
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const [oldF, newF, out] = process.argv.slice(2);
function open(f) {
  const b = fs.readFileSync(f);
  let e = b.length - 22;
  while (b.readUInt32LE(e) !== 0x06054b50) e--;
  const n = b.readUInt16LE(e + 10), cd = b.readUInt32LE(e + 16), files = new Map();
  for (let i = 0, p = cd; i < n; i++) {
    const nl = b.readUInt16LE(p + 28), at = b.readUInt32LE(p + 42);
    const data = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
    files.set(b.toString('utf8', p + 46, p + 46 + nl), { at, data, end: data + b.readUInt32LE(p + 20) });
    p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return { b, cd, files };
}
const A = open(oldF), B = open(newF);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
// ops: [откуда, длина]; откуда = −1 — байты из этого файла
const ops = [], lit = [];
let pos = 0;
const add = (src, from, len) => {
  if (!len) return;
  const l = ops[ops.length - 1];
  if (src < 0) { lit.push(B.b.subarray(from, from + len)); if (l && l[0] < 0) l[1] += len; else ops.push([-1, len]); }
  else if (l && l[0] >= 0 && l[0] + l[1] === src) l[1] += len;
  else ops.push([src, len]);
};
for (const [name, f] of [...B.files].sort((x, y) => x[1].at - y[1].at)) {
  add(-1, pos, f.at - pos);
  pos = f.at;
  const o = A.files.get(name);
  for (const [from, end, of, oe] of o ? [[f.at, f.data, o.at, o.data], [f.data, f.end, o.data, o.end]] : [[f.at, f.end, 0, 0]]) {
    const same = end - from === oe - of && B.b.subarray(from, end).equals(A.b.subarray(of, oe));
    add(same ? of : -1, from, end - from);
  }
  pos = f.end;
}
add(-1, pos, B.b.length - pos);
const head = Buffer.from(JSON.stringify({ oldSize: A.b.length, oldDir: A.cd, oldDirHash: sha(A.b.subarray(A.cd)), size: B.b.length, hash: sha(B.b), ops }));
const len = Buffer.alloc(4);
len.writeUInt32LE(head.length);
fs.writeFileSync(out, zlib.gzipSync(Buffer.concat([len, head, ...lit]), { level: 9 }));
console.log(`${out}: ${fs.statSync(out).size} байт, кусков ${ops.length}, новых байт ${lit.reduce((s, x) => s + x.length, 0)}`);
