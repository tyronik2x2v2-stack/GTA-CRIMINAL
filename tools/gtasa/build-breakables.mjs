// Что на карте можно сбить и сломать: фонари, светофоры, гидранты, урны, ящики, заборчики, киоски…
//   node tools/gtasa/build-breakables.mjs --input <папка GTA SA> --pack <готовый пакет карты> --out www/assets/breakables.json
// Свойства — из data/object.dat (масса, сила, с которой предмет срывает с места, что с ним происходит), места — из IPL.
// Геометрии в файле нет: только номера вершин в ячейках пакета, где предмет уже нарисован и где лежит его коллизия.
import fs from 'node:fs';
import path from 'node:path';
import { ImgSet, parseDff, parseBinIpl, parseCols } from './rw.mjs';

const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const input = arg('input'), pack = arg('pack'), out = arg('out');
if (!input || !pack || !out) { console.error('Нужны --input, --pack и --out'); process.exit(1); }
const files = new Map();
(function walk(d, rel) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel + e.name.toLowerCase(); e.isDirectory() ? walk(path.join(d, e.name), r + '/') : files.set(r, path.join(d, e.name)); } })(input, '');
const text = (r) => fs.readFileSync(files.get(r), 'latin1');
const img = new ImgSet([files.get('models/gta3.img'), files.get('models/gta_int.img')]);
const M = JSON.parse(fs.readFileSync(path.join(pack, 'manifest.json'))), CELL = M.cell;
function* section(src) { let s = null; for (let l of src.split(/\r?\n/)) { l = l.replace(/#.*$/, '').trim(); if (!l) continue; if (!s) { s = l.toLowerCase(); continue; } if (/^end$/i.test(l)) { s = null; continue; } yield [s, l.split(',').map((x) => x.trim())]; } }

// ---------- object.dat ----------
const props = new Map();
for (let l of text('data/object.dat').split(/\r?\n/)) {
  l = l.replace(/;.*/, '').trim(); if (!l || l[0] === '*') continue;
  const a = l.split(/[\s,]+/); if (a.length < 11) continue; const n = a.slice(1).map(Number);
  // масса, момент, воздух, упругость, предел срыва, множитель урона, эффект, особый случай, взрыв, тип эффекта, имя эффекта, разлёт
  props.set(a[0].toLowerCase(), { m: n[0], tm: n[1], air: n[2], el: n[3], up: n[5], mul: n[6], eff: n[7], sp: n[8], boom: n[10], fx: n[11], off: [n[12], n[14], -n[13]], fxn: (a[16] || '').toLowerCase(), sm: n[16], bv: n[7] >= 200 ? [n[17], n[19], -n[18], n[20]] : null, gun: n[21] || 0, spk: n[22] || 0 });
}
// ---------- карта: тот же порядок объектов, что в build-package.mjs ----------
const defs = new Map(), inst = [];
const listed = [...text('data/gta.dat').matchAll(/^(IDE|IPL)\s+(\S+)/gmi)].map((m) => [m[1].toUpperCase(), m[2].toLowerCase().replace(/\\/g, '/')]);
for (const f of ['data/default.ide', ...listed.filter((x) => x[0] === 'IDE').map((x) => x[1])]) {
  if (!files.has(f)) continue;
  for (const [s, r] of section(text(f))) {
    if (s !== 'objs' && s !== 'tobj' && s !== 'anim') continue;
    const o = s === 'anim' ? 1 : 0, d = { name: r[1].toLowerCase(), anim: s === 'anim', t: 0 }; if (s === 'tobj') d.t = +r[5] < +r[6] ? 1 : 2; defs.set(+r[0], d);
  }
}
for (const [k, f] of listed) {
  if (k !== 'IPL' || !files.has(f)) continue;
  const base = path.basename(f, '.ipl'), a = [];
  for (const [s, r] of section(text(f))) if (s === 'inst') a.push({ id: +r[0], interior: +r[2] & 255, p: r.slice(3, 6).map(Number), q: r.slice(6, 10).map(Number), lod: +r[10] });
  const all = [a];
  for (const n of img.names('.ipl')) if (n.replace(/_stream\d+\.ipl$/, '') === base) { const b = parseBinIpl(img.get(n)); for (const i of b) i.root = i.lod >= 0 ? a[i.lod] : null; all.push(b); }
  for (const i of a) i.root = i.lod >= 0 ? a[i.lod] : null;
  for (const l of all) for (const i of l) { if (i.root) i.root.isLod = true; inst.push(i); }
}
const exterior = (i) => (i.interior === 0 || i.interior === 13) && i.p[2] < 850;
const work = inst.filter((i) => { i.d = defs.get(i.id); if (!i.d || !img.has(i.d.name + '.dff')) return false; if (/^lod|_lod$|^_lod/.test(i.d.name)) i.isLod = true; return true; });
const rot = (q) => { const l = Math.hypot(...q) || 1, x = q[0] / l, y = q[1] / l, z = q[2] / l, w = -q[3] / l; return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]; };
const key = (x, z) => Math.floor(x / CELL) + '_' + Math.floor(z / CELL);
// двигается или ломается: предел срыва не бесконечный либо есть эффект разрушения. Двери (особые случаи 6 и 7) не трогаем: они только поворачиваются
const can = (i) => { const p = props.get(i.d.name); return p && p.sp !== 6 && p.sp !== 7 && exterior(i) && !i.isLod && i.d.t !== 2 && (p.up < 9999 && p.m < 9999 || p.eff) ? p : null; };
const picked = work.filter((i) => (i.prop = can(i)));
console.log('объектов', work.length, 'подвижных и ломаемых', picked.length, 'моделей', new Set(picked.map((i) => i.d.name)).size);

// ---------- где предмет лежит в ячейках картинки ----------
const cells = new Map(); for (const i of picked) { const r = i.root ? i.root.p : i.p, k = key(r[0], -r[1]); (cells.get(k) || cells.set(k, []).get(k)).push(i); }
const dffs = new Map(), dff = (d) => { let g = dffs.get(d.name); if (!g) dffs.set(d.name, g = parseDff(img.get(d.name + '.dff'), d.anim)); return g; };
let lost = 0;
for (const [k, list] of cells) {
  const f = path.join(pack, 'hd', k + '.bin'); if (!fs.existsSync(f)) { lost += list.length; continue; }
  const b = fs.readFileSync(f), hl = b.readUInt32LE(0), h = JSON.parse(b.subarray(4, 4 + hl)), at = new Map(), inv = 1 / h.s;
  list.forEach((i, n) => {
    const R = rot(i.q); i.runs = []; i.box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; i.want = 0;
    for (const g of dff(i.d)) {
      const nv = g.pos.length / 3, P = new Float32Array(3), used = new Map();
      for (let t = 0; t < g.tris.length; t += 4) { const mi = g.tris[t + 3]; if ((g.mats[mi]?.color[3] ?? 255) < 6) continue; let u = used.get(mi); if (!u) used.set(mi, u = new Set()); if (g.tris[t] < nv && g.tris[t + 1] < nv && g.tris[t + 2] < nv) for (let q = 0; q < 3; q++) u.add(g.tris[t + q]); }
      for (const u of used.values()) i.want += u.size;
      for (const s of new Set([...used.values()].flatMap((u) => [...u]))) {
        const x = g.pos[s * 3], y = g.pos[s * 3 + 1], z = g.pos[s * 3 + 2];
        for (let q = 0; q < 3; q++) { const w = [x, z, -y][q]; i.box[q] = Math.min(i.box[q], w); i.box[q + 3] = Math.max(i.box[q + 3], w); }
        P[0] = R[0] * x + R[1] * y + R[2] * z + i.p[0]; P[1] = R[6] * x + R[7] * y + R[8] * z + i.p[2]; P[2] = -(R[3] * x + R[4] * y + R[5] * z + i.p[1]);
        const w = [0, 1, 2].map((q) => Math.round((P[q] - h.o[q]) / h.s)).join(); let l = at.get(w); if (!l) at.set(w, l = []); if (!l.includes(n)) l.push(n);
      }
    }
  });
  h.g.forEach((G, gi) => {
    const V = new Uint16Array(b.buffer, b.byteOffset + 4 + hl + G.v, G.n * 8); let open = new Map();
    for (let v = 0; v <= G.n; v++) {
      const l = v < G.n ? at.get(V[v * 8] + ',' + V[v * 8 + 1] + ',' + V[v * 8 + 2]) || [] : [], next = new Map();
      for (const n of l) next.set(n, open.get(n) ?? v);
      for (const [n, s] of open) if (!next.has(n)) list[n].runs.push([gi, s, v - s]);
      open = next;
    }
  });
  for (const i of list) {
    // лишние совпадения: чужая вершина попала в ту же точку — отбрасываются самые короткие отрезки
    let sum = i.runs.reduce((a, r) => a + r[2], 0); i.runs.sort((a, r) => a[2] - r[2]);
    while (sum > i.want && i.runs.length && sum - i.runs[0][2] >= i.want) sum -= i.runs.shift()[2];
    if (sum !== i.want) { i.runs = null; lost++; continue; }
    i.cell = k;
  }
}
console.log('не найдено в ячейках', lost);

// ---------- где его коллизия: порядок вершин такой же, как при сборке ----------
const cols = new Map(); for (const n of img.names('.col')) parseCols(img.get(n), cols);
const len = new Map();
for (const i of work) {
  if (i.isLod || i.d.t === 2) continue; const c = cols.get(i.d.name); if (!c) continue;
  const R = rot(i.q), n = c.v.length / 3, X = new Float32Array(n), Z = new Float32Array(n);
  for (let v = 0; v < n; v++) { const x = c.v[v * 3], y = c.v[v * 3 + 1], z = c.v[v * 3 + 2]; X[v] = R[0] * x + R[1] * y + R[2] * z + i.p[0]; Z[v] = -(R[3] * x + R[4] * y + R[5] * z + i.p[1]); }
  const per = new Map();
  for (let t = 0; t < c.mat.length; t++) {
    const a = c.idx[t * 3], b = c.idx[t * 3 + 1], e = c.idx[t * 3 + 2];
    const x0 = Math.floor((Math.min(X[a], X[b], X[e]) - 3) / CELL), x1 = Math.floor((Math.max(X[a], X[b], X[e]) + 3) / CELL), z0 = Math.floor((Math.min(Z[a], Z[b], Z[e]) - 3) / CELL), z1 = Math.floor((Math.max(Z[a], Z[b], Z[e]) + 3) / CELL);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = x + '_' + z; let mp = per.get(k); if (!mp) per.set(k, mp = new Set()); mp.add(a); mp.add(b); mp.add(e); }
  }
  for (const [k, s] of per) { const o = len.get(k) || 0; len.set(k, o + s.size); if (i.cell) (i.col ??= []).push([k, o, s.size]); }
}
let bad = 0; for (const [k, n] of len) { const f = path.join(pack, 'col', k + '.bin'), b = Buffer.alloc(4), h = fs.openSync(f, 'r'); fs.readSync(h, b, 0, 4, 0); fs.closeSync(h); if (b.readUInt32LE(0) !== n) bad++; }
if (bad) { console.error('Пакет собран из других файлов: не сошлось ячеек коллизий', bad); process.exit(1); }

// ---------- запись ----------
const names = [], models = [], cellsOut = {}, r2 = (x) => +x.toFixed(2);
for (const i of picked) {
  if (!i.cell) continue; let m = names.indexOf(i.d.name);
  if (m < 0) { m = names.push(i.d.name) - 1; const p = i.prop; models.push({ n: i.d.name, m: p.m, tm: p.tm, air: p.air, el: p.el, up: p.up, mul: p.mul, eff: p.eff, sp: p.sp, ...(p.boom && { boom: 1 }), ...(p.fx && { fx: p.fx, fxn: p.fxn, off: p.off[0] < -500 ? null : p.off }), ...(p.bv && { bv: p.bv, sm: p.sm }), ...(p.gun && { gun: p.gun }), ...(p.spk && { spk: 1 }), box: i.box.map(r2) }); }
  const q = i.q, l = Math.hypot(...q) || 1; // поворот в осях игры: y вверх, z = −y GTA
  (cellsOut[i.cell] ??= []).push([m, r2(i.p[0]), r2(i.p[2]), r2(-i.p[1]), ...[q[0] / l, q[2] / l, -q[1] / l, -q[3] / l].map((x) => +x.toFixed(4)), i.runs.flat(), (i.col || []).flat()]);
}
fs.writeFileSync(out, JSON.stringify({ v: 1, pack: [M.report.vertices, M.report.triangles], models, cells: cellsOut }));
const by = {}; for (const i of picked) if (i.cell) by[i.d.name] = (by[i.d.name] || 0) + 1;
console.log('записано', Object.values(cellsOut).reduce((a, l) => a + l.length, 0), 'моделей', models.length, 'КБ', fs.statSync(out).size >> 10);
console.log(Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([n, c]) => { const p = props.get(n); return `${n}:${c} up${p.up} eff${p.eff} sp${p.sp} m${p.m}`; }).join('\n'));
