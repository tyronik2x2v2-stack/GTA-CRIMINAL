// Оружие GTA SA → один файл guns.glb: узел на модель, рукоять в начале координат, ствол вдоль +Z, верх +Y.
//   node tools/gtasa/build-guns.mjs <папка game> <выход .glb>
// Файл содержит оригинальные ресурсы: в открытый репозиторий не класть.
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { ImgSet, parseDffNodes, parseTxd, decodeTex } from './rw.mjs';
const [game, out] = process.argv.slice(2);
if (!out) { console.error('node tools/gtasa/build-guns.mjs <game> <out.glb>'); process.exit(1); }
const G3 = new ImgSet([game + '/models/gta3.img']);
const LIST = 'colt45 silenced desert_eagle chromegun sawnoff shotgspa micro_uzi tec9 mp5lng ak47 m4 cuntgun sniper rocketla flame minigun grenade molotov nitestick bat knifecur katana golfclub shovel poolcue brassknuckle chnsaw spraycan fire_ex camera gun_para'.split(' ');
function png(w, h, px) {
  const raw = Buffer.alloc(h * (w * 4 + 1)); for (let y = 0; y < h; y++) Buffer.from(px.buffer, px.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const ch = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)) >>> 0, 8 + d.length); return b; };
  const hd = Buffer.alloc(13); hd.writeUInt32BE(w, 0); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 6; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', hd), ch('IDAT', deflateSync(raw, { level: 9 })), ch('IEND', Buffer.alloc(0))]);
}
const J = { asset: { version: '2.0', generator: 'vexorium' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], textures: [], images: [], samplers: [{ magFilter: 9729, minFilter: 9987 }], accessors: [], bufferViews: [], buffers: [{}] }, bin = []; let len = 0;
const view = (b) => { bin.push(b); const p = (4 - (b.length & 3)) & 3; if (p) bin.push(Buffer.alloc(p)); J.bufferViews.push({ buffer: 0, byteOffset: len, byteLength: b.length }); len += b.length + p; return J.bufferViews.length - 1; };
const acc = (a, type, mm) => { const n = { VEC3: 3, VEC2: 2 }[type], o = { bufferView: view(Buffer.from(Float32Array.from(a).buffer)), componentType: 5126, count: a.length / n, type }; if (mm) { o.min = [0, 1, 2].map((k) => Math.min(...a.filter((_, i) => i % 3 === k))); o.max = [0, 1, 2].map((k) => Math.max(...a.filter((_, i) => i % 3 === k))); } J.accessors.push(o); return J.accessors.length - 1; };
const mats = new Map();
for (const name of LIST) {
  let nodes, txd = []; try { nodes = parseDffNodes(G3.get(name + '.dff')).nodes ?? parseDffNodes(G3.get(name + '.dff')); } catch (e) { console.warn('нет', name, e.message); continue; }
  try { txd = parseTxd(G3.get(name + '.txd')); } catch { /* без текстур */ }
  const G = new Map(); const lo = [9, 9, 9], hi = [-9, -9, -9];
  for (const n of nodes) {
    if (!n.geo || /flash|_vlo/i.test(n.name)) continue; const g = n.geo, M = n.world, at = (j, a, t) => { const x = a[j * 3], y = a[j * 3 + 1], z = a[j * 3 + 2]; const v = [0, 1, 2].map((q) => x * M[q] + y * M[3 + q] + z * M[6 + q] + (t ? M[9 + q] : 0)); return [v[1], v[2], v[0]]; };
    for (let i = 0; i < g.tris.length; i += 4) {
      const m = g.mats[g.tris[i + 3]] || {}, tx = String(m.tex || m.texture || '').toLowerCase(), k = tx || 'c' + (m.color || ''), o = G.get(k) || G.set(k, { p: [], n: [], u: [], tx, c: m.color }).get(k), id = [g.tris[i], g.tris[i + 1], g.tris[i + 2]], p = id.map((j) => at(j, g.pos, 1));
      const a = p[1].map((v, q) => v - p[0][q]), b = p[2].map((v, q) => v - p[0][q]), f = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...f); if (l < 1e-10) continue;
      id.forEach((j, q) => { o.p.push(...p[q]); p[q].forEach((v, w) => { lo[w] = Math.min(lo[w], v); hi[w] = Math.max(hi[w], v); }); const nn = g.normal ? at(j, g.normal, 0) : f, L = Math.hypot(...nn) || 1; o.n.push(...nn.map((v) => v / L)); o.u.push(...(g.uv ? [g.uv[j * 2], g.uv[j * 2 + 1]] : [0, 0])); });
    }
  }
  const prims = [];
  for (const o of G.values()) {
    const key = o.tx + '|' + (o.tx ? '' : o.c); if (!mats.has(key)) {
      const t = o.tx && txd.find((x) => x.name.toLowerCase() === o.tx), pbr = { baseColorFactor: [0.42, 0.42, 0.42, 1], metallicFactor: 0, roughnessFactor: 0.62 };
      if (t) { const d = decodeTex(t); J.images.push({ mimeType: 'image/png', bufferView: view(png(t.w, t.h, d.rgba ?? d)) }); J.textures.push({ source: J.images.length - 1, sampler: 0 }); pbr.baseColorTexture = { index: J.textures.length - 1 }; } else if (o.c) pbr.baseColorFactor = [...o.c.slice(0, 3).map((v) => (v / 255) ** 2.2), 1];
      J.materials.push({ pbrMetallicRoughness: pbr, doubleSided: true, alphaMode: 'MASK', alphaCutoff: 0.4 }); mats.set(key, J.materials.length - 1);
    }
    prims.push({ attributes: { POSITION: acc(o.p, 'VEC3', 1), NORMAL: acc(o.n, 'VEC3'), TEXCOORD_0: acc(o.u, 'VEC2') }, material: mats.get(key) });
  }
  if (!prims.length) { console.warn('пусто', name); continue; }
  J.meshes.push({ primitives: prims }); J.nodes.push({ name, mesh: J.meshes.length - 1 }); J.scenes[0].nodes.push(J.nodes.length - 1);
  console.log(name.padEnd(13), lo.map((v) => v.toFixed(2)).join(' '), '|', hi.map((v) => v.toFixed(2)).join(' '), prims.length);
}
J.buffers[0].byteLength = len; const js = Buffer.from(JSON.stringify(J)), pj = Buffer.alloc((4 - (js.length & 3)) & 3, 32), h = Buffer.alloc(20), h2 = Buffer.alloc(8);
h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + pj.length + len, 8); h.writeUInt32LE(js.length + pj.length, 12); h.writeUInt32LE(0x4e4f534a, 16); h2.writeUInt32LE(len, 0); h2.writeUInt32LE(0x4e4942, 4);
writeFileSync(out, Buffer.concat([h, js, pj, h2, ...bin])); console.log(out, 28 + js.length + pj.length + len);
