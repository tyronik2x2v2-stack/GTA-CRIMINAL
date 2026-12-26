#!/usr/bin/env node
// Сборка приватного пакета карты GTA San Andreas для VEXORIUM.
//   node tools/gtasa/build-package.mjs --input <папка игры с data/ models/ text/> --output <папка пакета>
// Координаты: GTA (x, y, z↑) → игра (x, z↑, −y), 1 единица = 1 метр. Результат нельзя публиковать.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { ImgSet, parseDff, parseTxd, decodeTex, parseCols, parseBinIpl, parseBinCars } from './rw.mjs';
import { pack } from './etc.mjs';

export const CELL = 160;
const SIZES = [64, 128, 256, 512];
const texFile = (i) => `tex/${i >> 8}/${i}.bin`;

if (!isMainThread) {
  const { imgs, jobs, output } = workerData, img = new ImgSet(imgs); let last = null, set = null;
  for (const j of jobs) {
    if (last !== j.txd) { last = j.txd; set = parseTxd(img.get(j.txd + '.txd')); }
    const t = set[j.i], rgba = decodeTex(t); let mid = 0, clear = 0; const n = t.w * t.h;
    for (let i = 3; i < rgba.length; i += 4) { if (rgba[i] < 24) clear++; else if (rgba[i] < 232) mid++; }
    const alpha = clear + mid < n * 0.004 ? 0 : mid > (n - clear) * 0.4 ? 2 : 1;
    if (!alpha) for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
    const m = Math.max(t.w, t.h); let c = m >= 512 ? 3 : m >= 256 ? 2 : m >= 128 ? 1 : 0; if (j.lod) c = Math.min(c, 1);
    fs.writeFileSync(path.join(output, texFile(j.id)), pack(rgba, t.w, t.h, SIZES[c], alpha > 0));
    parentPort.postMessage({ id: j.id, cls: c + (alpha ? 4 : 0), alpha });
  }
  process.exit(0);
}

const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const input = arg('input'), output = arg('output');
if (!input || !output) { console.error('Нужны --input и --output'); process.exit(1); }
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
if (path.resolve(output).startsWith(repo + path.sep) && !path.resolve(output).startsWith(path.join(repo, 'www/assets/gtasa'))) { console.error('Пакет нельзя класть в отслеживаемую часть репозитория (только www/assets/gtasa или папка снаружи).'); process.exit(1); }

// ---------- файлы без учёта регистра ----------
const files = new Map();
(function walk(d, rel) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel + e.name.toLowerCase(); e.isDirectory() ? walk(path.join(d, e.name), r + '/') : files.set(r, path.join(d, e.name)); } })(input, '');
const need = (r) => { if (!files.has(r)) throw new Error('Нет файла: ' + r); return files.get(r); };
const text = (r) => fs.readFileSync(need(r), 'latin1');
// Все .img из models/ (у обычной SA это gta3.img + gta_int.img, у мод-карт может быть свой архив, напр. modfiles.img)
const imgs = [...files.keys()].filter((f) => f.startsWith('models/') && f.endsWith('.img')).map((f) => files.get(f)).sort((a, b) => ((/(^|[\\/])gta3\.img$/i.test(a) ? 0 : 1) - (/(^|[\\/])gta3\.img$/i.test(b) ? 0 : 1)) || a.localeCompare(b));
const img = new ImgSet(imgs);
for (const d of ['hd', 'lod', 'int', 'col', 'tex']) fs.rmSync(path.join(output, d), { recursive: true, force: true });
for (const d of ['hd', 'lod', 'int', 'col']) fs.mkdirSync(path.join(output, d), { recursive: true });
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + ' с', ...a);

function* section(src) { let s = null; for (let l of src.split(/\r?\n/)) { l = l.replace(/#.*$/, '').trim(); if (!l) continue; if (!s) { s = l.toLowerCase(); continue; } if (/^end$/i.test(l)) { s = null; continue; } yield [s, l.split(',').map((x) => x.trim())]; } }

// ---------- IDE / IPL (только то, что перечислено в gta.dat) ----------
const carGens = [], defs = new Map(), parentTxd = new Map(), inst = [], enex = [];
const listed = [...text('data/gta.dat').matchAll(/^(IDE|IPL)\s+(\S+)/gmi)].map((m) => [m[1].toUpperCase(), m[2].toLowerCase().replace(/\\/g, '/')]);
for (const f of ['data/default.ide', ...listed.filter((x) => x[0] === 'IDE').map((x) => x[1])]) {
  if (!files.has(f)) { console.warn('нет', f); continue; }
  for (const [s, r] of section(text(f))) {
    if (s === 'txdp') parentTxd.set(r[0].toLowerCase(), r[1].toLowerCase());
    if (s !== 'objs' && s !== 'tobj' && s !== 'anim') continue;
    const o = s === 'anim' ? 1 : 0, d = { name: r[1].toLowerCase(), txd: r[2].toLowerCase(), dd: +r[3 + o] || 100, flags: +r[4 + o] || 0, anim: s === 'anim', t: 0 };
    if (s === 'tobj') d.t = +r[5] < +r[6] ? 1 : 2;
    defs.set(+r[0], d);
  }
}
for (const [k, f] of listed) {
  if (k !== 'IPL' || !files.has(f)) continue;
  const base = path.basename(f, '.ipl'), a = [];
  for (const [s, r] of section(text(f))) {
    if (s === 'inst') a.push({ id: +r[0], interior: +r[2] & 255, p: r.slice(3, 6).map(Number), q: r.slice(6, 10).map(Number), lod: +r[10] });
    if (s === 'enex') { const n = r.map(Number); enex.push({ p: [n[0], n[2], -n[1]], a: n[3], w: n[4], d: n[5], out: [n[7], n[9], -n[8]], oa: n[10] * Math.PI / 180, int: n[11] & 255, fl: n[12], name: (r[13] || '').replace(/"/g, ''), sky: n[14], on: n[16], off: n[17] }); }
  }
  const all = [a];
  for (const n of img.names('.ipl')) if (n.replace(/_stream\d+\.ipl$/, '') === base) { const raw = img.get(n), b = parseBinIpl(raw); for (const c of parseBinCars(raw)) carGens.push([+c[0].toFixed(2), +c[2].toFixed(2), +(-c[1]).toFixed(2), +c[3].toFixed(3), c[4]]); for (const i of b) { i.root = i.lod >= 0 ? a[i.lod] : null; } all.push(b); }
  for (const i of a) i.root = i.lod >= 0 ? a[i.lod] : null;
  for (const l of all) for (const i of l) { if (i.root) i.root.isLod = true; inst.push(i); }
}
// мусорные баки: координаты для игровых действий
const bins = inst.filter((i) => !i.interior && [1235, 1300, 1328, 1329, 1330, 1331, 1332, 1333, 1334, 1335, 1336, 1337, 1339, 1344, 1345, 1347, 1358, 1359, 1365, 1371, 1372, 1415, 1439, 1574].includes(i.id)).map((i) => [+i.p[0].toFixed(1), +i.p[2].toFixed(1), +(-i.p[1]).toFixed(1)]);
const missing = { defs: new Set(), dff: new Set(), tex: new Set() };
const exterior = (i) => (i.interior === 0 || i.interior === 13) && i.p[2] < 850;
const work = inst.filter((i) => { i.d = defs.get(i.id); if (!i.d) { missing.defs.add(i.id); return false; } if (!img.has(i.d.name + '.dff')) { missing.dff.add(i.d.name); return false; } if (/^lod|_lod$|^_lod/.test(i.d.name)) i.isLod = true; return true; });
log('объектов', work.length, 'входов', enex.length);

// ---------- текстуры ----------
const lodOnly = new Map(); for (const i of work) for (let t = i.d.txd; t; t = parentTxd.get(t)) lodOnly.set(t, (lodOnly.get(t) ?? true) && !!i.isLod);
const txds = new Map(), uniq = new Map(), jobs = [];
for (const [t, lod] of lodOnly) {
  const m = new Map(), b = img.get(t + '.txd'); txds.set(t, m); if (!b) { missing.tex.add(t + '.txd'); continue; }
  parseTxd(b).forEach((x, i) => { const h = crypto.createHash('md5').update(x.raw).update(x.fmt + x.w + x.h + x.rf + (x.pal ? 'p' : '')).digest('hex') + (lod ? 'l' : ''); if (!uniq.has(h)) { uniq.set(h, jobs.length); jobs.push({ id: jobs.length, txd: t, i, lod }); } m.set(x.name, uniq.get(h)); });
}
for (let i = 0; i <= jobs.length >> 8; i++) fs.mkdirSync(path.join(output, 'tex', String(i)), { recursive: true });
log('уникальных текстур', jobs.length);
const cls = new Uint8Array(jobs.length), alphaOf = new Uint8Array(jobs.length), W = Number(arg('workers')) || 2;
await Promise.all(Array.from({ length: W }, (_, k) => new Promise((ok, bad) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { imgs, output, jobs: jobs.slice(jobs.length * k / W | 0, jobs.length * (k + 1) / W | 0) } }); w.on('message', (m) => { cls[m.id] = m.cls; alphaOf[m.id] = m.alpha; }); w.on('error', bad); w.on('exit', ok); })));
log('текстуры сжаты');
const findTex = (txd, name) => { for (let t = txd; t; t = parentTxd.get(t)) { const v = txds.get(t)?.get(name); if (v !== undefined) return v; } const v = anyTex.get(name); if (v !== undefined) { borrowed.add(txd + '/' + name); return v; } return -1; };
// в оригинале 238 материалов ссылаются на текстуру, которой нет в своём TXD: берём одноимённую из другого архива
const anyTex = new Map(), borrowed = new Set(); for (const m of txds.values()) for (const [n, id] of m) if (!anyTex.has(n)) anyTex.set(n, id);

// ---------- геометрия ----------
const dffs = new Map(), dff = (d) => { let g = dffs.get(d.name); if (!g) { g = parseDff(img.get(d.name + '.dff'), d.anim); dffs.set(d.name, g); if (dffs.size > 3000) dffs.delete(dffs.keys().next().value); } return g; };
const rot = (q) => { const l = Math.hypot(...q) || 1, x = q[0] / l, y = q[1] / l, z = q[2] / l, w = -q[3] / l; return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]; };
const c565 = (r, g, b) => (Math.min(255, r) >> 3) << 11 | (Math.min(255, g) >> 2) << 5 | Math.min(255, b) >> 3;
const key = (x, z) => Math.floor(x / CELL) + '_' + Math.floor(z / CELL);
const buckets = { hd: new Map(), lod: new Map(), int: new Map() };
for (const i of work) { const r = !i.isLod && i.root ? i.root.p : i.p, m = buckets[!exterior(i) ? 'int' : i.isLod ? 'lod' : 'hd'], k = key(r[0], -r[1]); if (!m.has(k)) m.set(k, []); m.get(k).push(i); }
let verts = 0, tris = 0;
function bake(list) {
  const groups = new Map(), tex = new Map(), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const i of list) {
    const R = rot(i.q), d = i.d;
    for (const g of dff(d)) {
      const nv = g.pos.length / 3; let rad = 0; for (let v = 0; v < nv; v++) rad = Math.max(rad, Math.hypot(g.pos[v * 3], g.pos[v * 3 + 1])); const P = new Float32Array(nv * 3), shade = new Float32Array(nv);
      for (let v = 0; v < nv; v++) {
        const x = g.pos[v * 3], y = g.pos[v * 3 + 1], z = g.pos[v * 3 + 2];
        const X = R[0] * x + R[1] * y + R[2] * z + i.p[0], Y = R[3] * x + R[4] * y + R[5] * z + i.p[1], Z = R[6] * x + R[7] * y + R[8] * z + i.p[2];
        P[v * 3] = X; P[v * 3 + 1] = Z; P[v * 3 + 2] = -Y;
        if (!g.day) { let s = .7; if (g.normal) { const a = g.normal[v * 3], b = g.normal[v * 3 + 1], c = g.normal[v * 3 + 2]; s = .58 + .3 * Math.max(0, .45 * (R[0] * a + R[1] * b + R[2] * c) + .3 * (R[3] * a + R[4] * b + R[5] * c) + .85 * (R[6] * a + R[7] * b + R[8] * c)); } shade[v] = s; }
      }
      const by = new Map(); for (let t = 0; t < g.tris.length; t += 4) { const m = g.tris[t + 3]; if (!by.has(m)) by.set(m, []); by.get(m).push(t); }
      for (const [mi, ts] of by) {
        const mat = g.mats[mi] || { color: [255, 255, 255, 255], tex: null }; if (mat.color[3] < 6) continue;
        const id = mat.tex ? findTex(d.txd, mat.tex) : -1; if (mat.tex && id < 0) missing.tex.add(d.txd + '/' + mat.tex);
        let va = 255; if (g.day) for (const t of ts) for (let k = 0; k < 3; k++) va = Math.min(va, g.day[g.tris[t + k] * 4 + 3]);
        const c = id < 0 ? 0 : cls[id], blend = mat.color[3] < 250 || va < 250 || (id >= 0 && alphaOf[id] === 2), kind = blend ? 2 : c > 3 ? 1 : 0, far = d.dd >= 140 || rad > 14 ? 0 : 1;
        const gk = c + '|' + kind + '|' + d.t; let G = groups.get(gk); if (!G) groups.set(gk, G = { c, kind, t: d.t, v: [], P: [], idx: [[], []] });
        if (!tex.has(id)) tex.set(id, tex.size); const ti = tex.get(id), map = new Map();
        let u0 = 1e9, v0 = 1e9, u1 = -1e9, v1 = -1e9; if (g.uv) for (const t of ts) for (let k = 0; k < 3; k++) { const q = g.tris[t + k] * 2; u0 = Math.min(u0, g.uv[q]); u1 = Math.max(u1, g.uv[q]); v0 = Math.min(v0, g.uv[q + 1]); v1 = Math.max(v1, g.uv[q + 1]); }
        const big = u1 - u0 > 60 || v1 - v0 > 60, bu = Math.round((u0 + u1) / 2) || 0, bv = Math.round((v0 + v1) / 2) || 0;
        for (const t of ts) {
          const a = g.tris[t], b = g.tris[t + 1], e = g.tris[t + 2]; if (a >= nv || b >= nv || e >= nv) continue;
          let su = bu, sv = bv; if (big && g.uv) { su = Math.round((g.uv[a * 2] + g.uv[b * 2] + g.uv[e * 2]) / 3); sv = Math.round((g.uv[a * 2 + 1] + g.uv[b * 2 + 1] + g.uv[e * 2 + 1]) / 3); }
          const o = [a, b, e].map((s) => {
            const mk = big ? s + '|' + su + '|' + sv : s; let n = map.get(mk); if (n !== undefined) return n;
            n = G.v.length / 5; map.set(mk, n); const x = P[s * 3], y = P[s * 3 + 1], z = P[s * 3 + 2]; G.P.push(x, y, z);
            for (let k = 0; k < 3; k++) { const q = P[s * 3 + k]; if (q < lo[k]) lo[k] = q; if (q > hi[k]) hi[k] = q; }
            const D = g.day ? [g.day[s * 4], g.day[s * 4 + 1], g.day[s * 4 + 2], g.day[s * 4 + 3]] : [shade[s] * 255, shade[s] * 255, shade[s] * 255, 255];
            const N = g.night ? [g.night[s * 4], g.night[s * 4 + 1], g.night[s * 4 + 2]] : [D[0] * .42, D[1] * .42, D[2] * .5], M = mat.color;
            const uq = (q, sh) => Math.max(0, Math.min(65535, Math.round((q - sh) * 1024) + 32768));
            G.v.push(ti | Math.round(D[3] * M[3] / 255 / 17) << 12, g.uv ? uq(g.uv[s * 2], su) : 32768, g.uv ? uq(g.uv[s * 2 + 1], sv) : 32768, c565(D[0] * M[0] / 255, D[1] * M[1] / 255, D[2] * M[2] / 255), c565(N[0] * M[0] / 255, N[1] * M[1] / 255, N[2] * M[2] / 255));
            return n;
          });
          G.idx[far].push(...o); if (d.flags & 0x200000 && kind === 0) G.idx[far].push(o[0], o[2], o[1]);
        }
      }
    }
  }
  if (!groups.size) return null;
  if (tex.size > 4095) throw new Error('Слишком много текстур в ячейке');
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1) / 65535, head = { o: lo, s: span, hi, tex: [...tex.keys()], g: [] }, bufs = []; let off = 0;
  for (const G of groups.values()) {
    const n = G.v.length / 5, V = new Uint16Array(n * 8);
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) V[i * 8 + k] = Math.round((G.P[i * 3 + k] - lo[k]) / span); for (let k = 0; k < 5; k++) V[i * 8 + 3 + k] = G.v[i * 5 + k]; }
    const ix = G.idx[0].concat(G.idx[1]), I = n > 65535 ? Uint32Array.from(ix) : Uint16Array.from(ix), pad = (4 - I.byteLength % 4) % 4;
    head.g.push({ c: G.c, k: G.kind, t: G.t, v: off, n, i: off + V.byteLength, w: n > 65535 ? 4 : 2, far: G.idx[0].length, all: ix.length }); off += V.byteLength + I.byteLength + pad;
    bufs.push(Buffer.from(V.buffer), Buffer.from(I.buffer), Buffer.alloc(pad)); verts += n; tris += ix.length / 3;
  }
  let j = Buffer.from(JSON.stringify(head)); j = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 32)]); const h = Buffer.alloc(4); h.writeUInt32LE(j.length); return Buffer.concat([h, j, ...bufs]);
}
const cells = {};
for (const [name, m] of Object.entries(buckets)) {
  cells[name] = {}; let bytes = 0;
  for (const [k, l] of m) { const b = bake(l); if (!b) continue; const hl = b.readUInt32LE(0), h = JSON.parse(b.subarray(4, 4 + hl)); fs.writeFileSync(path.join(output, name, k + '.bin'), b); cells[name][k] = [...h.o.map(Math.floor), ...h.hi.map(Math.ceil)]; bytes += b.length; }
  log(name, 'ячеек', Object.keys(cells[name]).length, (bytes / 1e6).toFixed(0) + ' МБ, всего вершин', verts, 'треугольников', tris);
}

// ---------- коллизии: каждый треугольник попадает во все ячейки, которых касается ----------
const cols = new Map(); for (const n of img.names('.col')) parseCols(img.get(n), cols);
const colCells = new Map(); let noCol = new Set();
for (const i of work) {
  if (i.isLod || i.d.t === 2) continue; const c = cols.get(i.d.name); if (!c) { noCol.add(i.d.name); continue; }
  const R = rot(i.q), n = c.v.length / 3, V = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) { const x = c.v[v * 3], y = c.v[v * 3 + 1], z = c.v[v * 3 + 2]; V[v * 3] = R[0] * x + R[1] * y + R[2] * z + i.p[0]; V[v * 3 + 1] = R[6] * x + R[7] * y + R[8] * z + i.p[2]; V[v * 3 + 2] = -(R[3] * x + R[4] * y + R[5] * z + i.p[1]); }
  const per = new Map();
  for (let t = 0; t < c.mat.length; t++) {
    const a = c.idx[t * 3] * 3, b = c.idx[t * 3 + 1] * 3, e = c.idx[t * 3 + 2] * 3;
    const x0 = Math.floor((Math.min(V[a], V[b], V[e]) - 3) / CELL), x1 = Math.floor((Math.max(V[a], V[b], V[e]) + 3) / CELL), z0 = Math.floor((Math.min(V[a + 2], V[b + 2], V[e + 2]) - 3) / CELL), z1 = Math.floor((Math.max(V[a + 2], V[b + 2], V[e + 2]) + 3) / CELL);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const k = x + '_' + z; let C = colCells.get(k); if (!C) colCells.set(k, C = { v: [], i: [], m: [] }); let mp = per.get(k); if (!mp) per.set(k, mp = new Map());
      for (const s of [a, b, e]) { let q = mp.get(s); if (q === undefined) { q = C.v.length / 3; mp.set(s, q); C.v.push(V[s], V[s + 1], V[s + 2]); } C.i.push(q); } C.m.push(c.mat[t]);
    }
  }
}
let cb = 0; const colKeys = [];
for (const [k, C] of colCells) { const m = Buffer.concat([Buffer.from(C.m), Buffer.alloc((4 - C.m.length % 4) % 4)]), b = Buffer.concat([Buffer.from(Uint32Array.of(C.v.length / 3, C.m.length).buffer), Buffer.from(Float32Array.from(C.v).buffer), Buffer.from(Uint32Array.from(C.i).buffer), m]); fs.writeFileSync(path.join(output, 'col', k + '.bin'), b); cb += b.length; colKeys.push(k); }
log('коллизии', colKeys.length, 'ячеек', (cb / 1e6).toFixed(0) + ' МБ; без COL', noCol.size);

// ---------- вода ----------
const water = [];
for (const l of text('data/water.dat').split(/\r?\n/)) { const n = l.trim().split(/\s+/).map(Number); if (n.length < 21 || n.some(Number.isNaN)) continue; const v = [], c = n.length >= 28 ? 4 : 3; for (let i = 0; i < c; i++) v.push([n[i * 7], n[i * 7 + 2], -n[i * 7 + 1]]); if (n[c * 7] === 2 || n[c * 7] === 0) continue; water.push(v); }

// ---------- граф дорог и тротуаров ----------
const areas = [], N = []; let base = 0;
for (let a = 0; a < 64; a++) {
  const p = `data/paths/nodes${a}.dat`, b = files.has(p) ? fs.readFileSync(files.get(p)) : Buffer.alloc(20); // у мод-карт часть файлов путей может отсутствовать — пустая область
  const [n, nv, , nn, nl] = [0, 4, 8, 12, 16].map((o) => b.readUInt32LE(o)); areas.push({ b, n, nv, nn, nl, base, navi: 20 + n * 28, link: 20 + n * 28 + nn * 14 }); base += n;
}
const link = { s: new Uint32Array(base + 1), to: [], lane: [] }; let boats = 0;
for (const A of areas) for (let i = 0; i < A.n; i++) {
  const o = 20 + i * 28, b = A.b, fl = b.readUInt32LE(o + 24), car = i < A.nv, boat = car && !!(fl & 0x80); boats += boat; link.s[A.base + i] = link.to.length; const lb = b.readUInt16LE(o + 16), cnt = fl & 15;
  N.push([b.readInt16LE(o + 8) / 8, b.readInt16LE(o + 12) / 8, -b.readInt16LE(o + 10) / 8, b[o + 22] / 16, (car ? 1 : 0) | (boat ? 2 : 0) | (fl & 0x2000 ? 4 : 0) | (fl & 0x100 ? 8 : 0)]);
  for (let k = 0; k < cnt; k++) {
    const p = A.link + (lb + k) * 4, ar = b.readUInt16LE(p), nd = b.readUInt16LE(p + 2); if (!areas[ar] || nd >= areas[ar].n) continue; const to = areas[ar].base + nd; let L = 1, Rr = 1;
    if (car) { const q = A.link + A.nl * 4 + 768 + (lb + k) * 2, v = b.readUInt16LE(q), na = areas[v >> 10]; if (na && (v & 1023) < na.nn) { const f = na.b.readUInt32LE(na.navi + (v & 1023) * 14 + 10), ta = na.b.readUInt16LE(na.navi + (v & 1023) * 14 + 4), tn = na.b.readUInt16LE(na.navi + (v & 1023) * 14 + 6); L = f >> 8 & 7; Rr = f >> 11 & 7; if (areas[ta] && areas[ta].base + tn !== to) [L, Rr] = [Rr, L]; } }
    link.to.push(to); link.lane.push(L | Rr << 3); // полосы: по направлению к узлу navi / против
  }
}
link.s[base] = link.to.length;
{ const F = new Float32Array(base * 4), g = new Uint8Array(base); N.forEach((n, i) => { F.set(n.slice(0, 4), i * 4); g[i] = n[4]; }); const p = (b) => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)]); fs.writeFileSync(path.join(output, 'paths.bin'), Buffer.concat([Buffer.from(Uint32Array.of(base, link.to.length).buffer), Buffer.from(F.buffer), Buffer.from(link.s.buffer), Buffer.from(Uint32Array.from(link.to).buffer), p(Buffer.from(g)), p(Buffer.from(link.lane))])); }
log('узлов дорог', base, 'лодочных', boats, 'связей', link.to.length);

// ---------- железная дорога ----------
const rails = [0, 1, 2, 3].map((i) => { const f = `data/paths/tracks${i ? i + 1 : ''}.dat`; return files.has(f) ? text(f).split(/\r?\n/).slice(1).map((l) => l.trim().split(/\s+/).map(Number)).filter((n) => n.length >= 3).map((n) => [n[0], n[2], -n[1], n[3] || 0]) : []; });

// ---------- радар 12×12 → один PNG ----------
{
  const S = 128, D = S * 12, im = Buffer.alloc((D * 3 + 1) * D);
  for (let i = 0; i < 144; i++) { const b = img.get(`radar${String(i).padStart(2, '0')}.txd`); if (!b) continue; const t = parseTxd(b)[0], px = decodeTex(t), ox = i % 12 * S, oy = (i / 12 | 0) * S; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const s = ((y * t.h / S | 0) * t.w + (x * t.w / S | 0)) * 4, d = (oy + y) * (D * 3 + 1) + 1 + (ox + x) * 3; im[d] = px[s]; im[d + 1] = px[s + 1]; im[d + 2] = px[s + 2]; } }
  const ch = (t, d) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), q = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); c.writeUInt32BE(zlib.crc32(q)); return Buffer.concat([l, q, c]); }, ih = Buffer.alloc(13); ih.writeUInt32BE(D, 0); ih.writeUInt32BE(D, 4); ih[8] = 8; ih[9] = 2;
  fs.writeFileSync(path.join(output, 'radar.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(im, { level: 9 })), ch('IEND', Buffer.alloc(0))]));
}

// ---------- районы (названия из GXT) ----------
const gxt = new Map();
if (files.has('text/american.gxt')) { const b = fs.readFileSync(need('text/american.gxt')), o = b.readUInt32LE(20), n = b.readUInt32LE(o + 4) >> 3, d = o + 8 + n * 8 + 8; for (let i = 0; i < n; i++) { const s = d + b.readUInt32LE(o + 8 + i * 8); let e = s; while (b[e]) e++; gxt.set(b.readUInt32LE(o + 12 + i * 8), b.toString('latin1', s, e)); } }
// шрифт архива: кириллица закодирована похожими латинскими буквами и цифрами
const CYR = { A: 'А', B: 'В', C: 'С', D: 'Д', E: 'Е', F: 'Г', G: 'Ж', H: 'Н', I: 'И', J: 'Ь', K: 'К', L: 'Л', M: 'М', N: 'И', O: 'О', P: 'Р', Q: 'Ц', R: 'Я', S: 'Ы', T: 'Т', U: 'Ю', V: 'Ф', W: 'Ш', X: 'Х', Y: 'У', Z: 'П', 4: 'Ч', 6: 'Б', 3: 'З' };
const cyr = (s) => { let r = [...s.trim().replace(/\s+/g, ' ')].map((c) => CYR[c] || c).join(''); r = r.replace(/([ОЕЫИ])И(?=$|[ -])/g, '$1Й').replace(/(^|[ -])З(?=[БВГКЛМНПРСТФХЦЧШ])/g, '$1Э'); return r.toLowerCase().replace(/(^|[ -])(\S)/g, (_, a, b) => a + b.toUpperCase()); };
const jam = (s) => (zlib.crc32(Buffer.from(s.toUpperCase())) ^ 0xffffffff) >>> 0, zones = [];
for (const f of ['data/map.zon', 'data/info.zon']) for (const [s, r] of section(text(f))) if (s === 'zone') { const n = r.slice(2, 8).map(Number); if (r[9] !== 'UNUSED') zones.push({ n: gxt.has(jam(r[9])) ? cyr(gxt.get(jam(r[9]))) : r[9], k: r[9], b: [Math.min(n[0], n[3]), Math.min(-n[1], -n[4]), Math.max(n[0], n[3]), Math.max(-n[1], -n[4])] }); }

fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify({
  schema: 'vexorium.gtasa.map.v2', ready: true, worldAdapterVersion: 1, cell: CELL, texSizes: SIZES, texClass: Buffer.from(cls).toString('base64'), cells, col: colKeys, water, enex, rails, zones, cars: carGens, bins,
  report: { instances: work.length, textures: jobs.length, vertices: verts, triangles: tris, missingDefinitions: [...missing.defs], missingModels: [...missing.dff], missingTextures: [...missing.tex], borrowedTextures: [...borrowed], noCollision: [...noCol] },
}));
log('готово; нет текстур', missing.tex.size, [...missing.tex].slice(0, 12), 'машин', carGens.length, 'районов', zones.length, zones.slice(0, 3).map((z) => z.n));
