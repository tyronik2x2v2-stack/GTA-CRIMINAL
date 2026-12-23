// Жители GTA San Andreas: DFF со скелетом + TXD → GLB, понятный игре (кости названы как у остальных персонажей).
//   node tools/gtasa/build-peds.mjs <папка game> <выходная папка> [модель …]
// Кладёт модели, текстуры (tex/*.png) и index.json. Это оригинальные ресурсы: в открытый репозиторий не класть.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { ImgSet, parseTxd, parseDffNodes, decodeTex } from './rw.mjs';

const [game, out, ...only] = process.argv.slice(2);
if (!out) { console.error('node tools/gtasa/build-peds.mjs <game> <out> [модель …]'); process.exit(1); }
mkdirSync(out + '/tex', { recursive: true });
const img = new ImgSet([game + '/models/gta3.img']);
const BONES = { 0: 'Root', 1: 'Hips', 2: 'Spine', 3: 'Spine1', 4: 'Neck', 5: 'Head', 21: 'RightShoulder', 22: 'RightArm', 23: 'RightForeArm', 24: 'RightHand', 25: 'RightHandIndex1', 26: 'RightHandIndex2',
  31: 'LeftShoulder', 32: 'LeftArm', 33: 'LeftForeArm', 34: 'LeftHand', 35: 'LeftHandIndex1', 36: 'LeftHandIndex2', 41: 'LeftUpLeg', 42: 'LeftLeg', 43: 'LeftFoot', 44: 'LeftToeBase', 51: 'RightUpLeg', 52: 'RightLeg', 53: 'RightFoot', 54: 'RightToeBase' };

function png(w, h, px) {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) Buffer.from(px.buffer, px.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)) >>> 0, 8 + d.length); return b; };
  const hd = Buffer.alloc(13); hd.writeUInt32BE(w, 0); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// скелет и веса: плагины Skin (0x116) и HAnim (0x11E), их нет в общем разборе DFF
function* chunks(b, o, e) { while (o + 12 <= e) { const t = b.readUInt32LE(o), s = b.readUInt32LE(o + 4); yield { t, o: o + 12, e: o + 12 + s }; o += 12 + s; } }
const kid = (b, c, t) => { for (const x of chunks(b, c.o, c.e)) if (x.t === t) return x; return null; };
function rig(b) {
  let clump; for (const c of chunks(b, 0, b.length)) if (c.t === 0x10) { clump = c; break; }
  const ids = [], skins = []; let nodes = null;
  for (const c of chunks(b, clump.o, clump.e)) {
    if (c.t === 0x0e) for (const x of chunks(b, c.o, c.e)) { if (x.t !== 3) continue; const h = kid(b, x, 0x11e); let id = -1; if (h) { id = b.readInt32LE(h.o + 4); const n = b.readInt32LE(h.o + 8); if (n > 0) { nodes = []; for (let i = 0; i < n; i++) nodes.push(b.readInt32LE(h.o + 20 + i * 12)); } } ids.push(id); }
    if (c.t === 0x1a) for (const g of chunks(b, c.o, c.e)) {
      if (g.t !== 0x0f) continue;
      const nv = b.readUInt32LE(kid(b, g, 1).o + 8), s = kid(b, kid(b, g, 3), 0x116); if (!s) { skins.push(null); continue; }
      const nb = b[s.o], used = b[s.o + 1], max = b[s.o + 2]; let o = s.o + 4 + used;
      const J = b.subarray(o, o + nv * 4); o += nv * 4; const W = new Float32Array(nv * 4); for (let i = 0; i < nv * 4; i++, o += 4) W[i] = b.readFloatLE(o);
      const inv = []; for (let i = 0; i < nb; i++) { if (!max) o += 4; const m = []; for (let k = 0; k < 16; k++, o += 4) m.push(b.readFloatLE(o)); inv.push(m); }
      skins.push({ nb, J, W, inv });
    }
  }
  return { ids, nodes, skins };
}
// матрица 3×3 по строкам RenderWare → кватернион
function quat(m) {
  const [a, b, c, d, e, f, g, h, i] = m, t = a + e + i; let x, y, z, w; // строки — оси, поэтому транспонировано
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; w = s / 4; x = (f - h) / s; y = (g - c) / s; z = (b - d) / s; }
  else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; w = (f - h) / s; x = s / 4; y = (b + d) / s; z = (g + c) / s; }
  else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; w = (g - c) / s; x = (b + d) / s; y = s / 4; z = (f + h) / s; }
  else { const s = Math.sqrt(1 + i - a - e) * 2; w = (b - d) / s; x = (g + c) / s; y = (f + h) / s; z = s / 4; }
  const l = Math.hypot(x, y, z, w); return [x / l, y / l, z / l, w / l];
}

const list = readFileSync(game + '/data/peds.ide', 'latin1').split('\n').map((l) => l.replace(/#.*/, '').trim().split(/\s*,\s*/)).filter((a) => a.length > 10 && +a[0] > 0);
const want = only.map((s) => s.toLowerCase()), info = {}; let bytes = 0, bad = 0;
for (const a of list) {
  const name = a[1].toLowerCase(), txd = a[2].toLowerCase(); if (want.length && !want.includes(name)) continue;
  try {
    const dff = img.get(name + '.dff'), frames = parseDffNodes(dff), R = rig(dff);
    const texs = new Map(parseTxd(img.get(txd + '.txd')).map((t) => [t.name, t]));
    const nodes = [], bin = [], views = [], acc = []; let len = 0;
    const put = (arr, type, ct, target, mm) => { const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); while (len % 4) { bin.push(Buffer.alloc(1)); len++; } views.push({ buffer: 0, byteOffset: len, byteLength: buf.length, ...(target ? { target } : {}) }); bin.push(buf); len += buf.length;
      const c = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type]; acc.push({ bufferView: views.length - 1, componentType: ct, count: arr.length / c, type, ...(ct === 5121 && type === 'VEC4' && mm === 'n' ? { normalized: true } : {}), ...(Array.isArray(mm) ? { min: mm[0], max: mm[1] } : {}) }); return acc.length - 1; };
    const at = new Map();
    frames.forEach((f, i) => { const id = R.ids[i], m = f.m, nm = BONES[id] || (id >= 0 ? 'bone_' + id : 'n' + i); at.set(id, i); nodes.push({ name: nm, rotation: quat(m), translation: m.slice(9, 12), children: [] }); });
    frames.forEach((f, i) => { if (f.parent >= 0) nodes[f.parent].children.push(i); });
    const roots = frames.flatMap((f, i) => (f.parent < 0 ? [i] : []));
    const mats = [], images = [], texIdx = new Map(), meshes = [], skins = [], skinned = []; let tris = 0;
    const gi = frames.flatMap((f, i) => (f.geo ? [i] : []));
    gi.forEach((fi, k) => {
      const g = frames[fi].geo, S = R.skins[k]; if (!S) return;
      const nv = g.pos.length / 3, J = new Uint8Array(S.J), W = new Uint8Array(nv * 4);
      for (let i = 0; i < nv; i++) { let s = 0, b = 0; for (let q = 0; q < 4; q++) { const v = Math.round(S.W[i * 4 + q] * 255); W[i * 4 + q] = v; s += v; if (v > W[i * 4 + b]) b = q; if (!v) J[i * 4 + q] = 0; } W[i * 4 + b] += 255 - s; }
      const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; g.pos.forEach((v, i) => { mn[i % 3] = Math.min(mn[i % 3], v); mx[i % 3] = Math.max(mx[i % 3], v); });
      const A = { POSITION: put(g.pos, 'VEC3', 5126, 34962, [mn, mx]) };
      if (g.normal) A.NORMAL = put(g.normal, 'VEC3', 5126, 34962);
      if (g.uv) A.TEXCOORD_0 = put(g.uv, 'VEC2', 5126, 34962);
      A.JOINTS_0 = put(J, 'VEC4', 5121, 34962); A.WEIGHTS_0 = put(W, 'VEC4', 5121, 34962, 'n');
      const by = new Map(); for (let i = 0; i < g.tris.length; i += 4) { const m = g.tris[i + 3]; let l = by.get(m); if (!l) by.set(m, l = []); l.push(g.tris[i], g.tris[i + 1], g.tris[i + 2]); }
      const prims = [];
      for (const [m, l] of by) {
        const M = g.mats[m] || { color: [255, 255, 255, 255] }, t = texs.get(M.tex); tris += l.length / 3;
        let ti = null, cut = false;
        if (t) {
          const px = decodeTex(t); cut = px.some((v, i) => i % 4 === 3 && v < 128);
          if (!texIdx.has(t.name)) { const file = `${txd}_${t.name.replace(/[^a-z0-9_]/g, '_')}.png`; if (!cut) for (let i = 3; i < px.length; i += 4) px[i] = 255; writeFileSync(`${out}/tex/${file}`, png(t.w, t.h, px)); texIdx.set(t.name, images.length); images.push({ uri: 'tex/' + file, name: file }); }
          ti = texIdx.get(t.name);
        }
        mats.push({ name: 'Ped', pbrMetallicRoughness: { ...(ti != null ? { baseColorTexture: { index: ti } } : { baseColorFactor: [...M.color.slice(0, 3).map((v) => v / 255), 1] }), metallicFactor: 0, roughnessFactor: 0.9 }, ...(cut ? { alphaMode: 'MASK', alphaCutoff: 0.5 } : {}), doubleSided: true });
        prims.push({ attributes: A, indices: put(new Uint16Array(l), 'SCALAR', 5123, 34963), material: mats.length - 1 });
      }
      const inv = new Float32Array(S.nb * 16); S.inv.forEach((m, i) => { const q = [...m]; q[3] = q[7] = q[11] = 0; q[15] = 1; inv.set(q, i * 16); });
      const joints = R.nodes.slice(0, S.nb).map((id) => at.get(id));
      skins.push({ joints, inverseBindMatrices: put(inv, 'MAT4', 5126), skeleton: joints[0] });
      meshes.push({ name: 'body', primitives: prims }); nodes.push({ name: 'body' + k, mesh: meshes.length - 1, skin: skins.length - 1 }); skinned.push(nodes.length - 1);
    });
    if (!meshes.length) throw new Error('нет сетки со скелетом');
    for (const n of nodes) if (n.children && !n.children.length) delete n.children;
    nodes.push({ name: 'ped', translation: [0, 1, 0], children: [...roots, ...skinned] });
    while (len % 4) { bin.push(Buffer.alloc(1)); len++; }
    const js = { asset: { version: '2.0', generator: 'vexorium' }, scene: 0, scenes: [{ nodes: [nodes.length - 1] }], nodes, meshes, skins, materials: mats, images, textures: images.map((_, i) => ({ source: i, sampler: 0 })), samplers: [{ wrapS: 10497, wrapT: 10497, magFilter: 9729, minFilter: 9987 }], accessors: acc, bufferViews: views, buffers: [{ byteLength: len }] };
    let j = Buffer.from(JSON.stringify(js)); j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]);
    const hd = Buffer.alloc(20); hd.write('glTF', 0); hd.writeUInt32LE(2, 4); hd.writeUInt32LE(28 + j.length + len, 8); hd.writeUInt32LE(j.length, 12); hd.write('JSON', 16); const bh = Buffer.alloc(8); bh.writeUInt32LE(len, 0); bh.write('BIN\0', 4, 'latin1');
    const file = Buffer.concat([hd, j, bh, ...bin]); writeFileSync(`${out}/${name}.glb`, file); bytes += file.length;
    info[name] = { id: +a[0], type: a[3], anim: a[5].toLowerCase(), tris };
  } catch (e) { bad++; console.warn(name, e.message); }
}
if (!want.length) writeFileSync(out + '/index.json', JSON.stringify(Object.keys(info)));
writeFileSync(out + '/info.json', JSON.stringify(info));
console.log('жителей:', Object.keys(info).length, 'из', list.length, 'ошибок', bad, 'МБ', (bytes / 1e6).toFixed(1));
