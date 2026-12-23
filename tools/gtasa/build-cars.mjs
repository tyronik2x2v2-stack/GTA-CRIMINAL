// Перенос машин GTA San Andreas (DFF + TXD) в GLB, понятный игре.
//   node tools/gtasa/build-cars.mjs <папка game> <выходная папка> [модель …]
//   node tools/gtasa/build-cars.mjs <папка game> <выходная папка> --fleet [машина …]  — весь транспорт GTA, общие текстуры лежат в tex/
// Узлы и материалы называются как у остальных машин игры: wheel_FL/…_spin, door_L, door_R, Paint, Glass, HeadLight…
// Файлы содержат оригинальные ресурсы: в открытый репозиторий не класть.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { ImgSet, parseTxd, parseDffNodes, decodeTex } from './rw.mjs';

const fleet = process.argv.includes('--fleet');
const [game, outDir, ...only] = process.argv.slice(2).filter((a) => a !== '--fleet');
if (!outDir) { console.error('node tools/gtasa/build-cars.mjs <game> <out> [модель …]'); process.exit(1); }
// модель игры → машина GTA; c2 — второй цвет кузова, если он не совпадает с основным
const CARS = {
  scooter: ['faggio', '#d8d8d4'], moto: ['pcj600'], hatch: ['blistac'], sedan: ['premier'], suv: ['landstal', '#b9b5a8'], sport: ['infernus'], muscle: ['buffalo'],
  taxi: ['taxi'], van: ['burrito'], police: ['copcarla', '#f2f2f0'], pickup: ['bobcat', '#c9c5b8'], lux: ['washing', '#a8a8a8'],
};
const img = new ImgSet([game + '/models/gta3.img']), generic = parseTxd(readFileSync(game + '/models/generic/vehicle.txd'));
const common = new Set(generic.map((t) => t.name));
const ide = readFileSync(game + '/data/vehicles.ide', 'latin1');
mkdirSync(outDir, { recursive: true });

function png(w, h, px) {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) Buffer.from(px.buffer, px.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)) >>> 0, 8 + d.length); return b; };
  const hd = Buffer.alloc(13); hd.writeUInt32BE(w, 0); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const shared = new Set();
const ideLine = (n) => { const a = ide.split('\n').find((l) => new RegExp('^\\d+[\\s,]+' + n + '[\\s,]').test(l)).replace(/#.*/, '').trim().split(/[\s,]+/); return [...a.slice(0, 11), a[11], a[12], a[13], a[14]]; };
// второй цвет кузова из carcols.dat: берём пару, которая встречается первой
const pal = [], pairs = {};
{ let sec = ''; for (const l0 of readFileSync(game + '/data/carcols.dat', 'latin1').split('\n')) { const l = l0.replace(/#.*/, '').trim(); if (!l) continue; if (/^[a-z0-9]+$/i.test(l)) { sec = l; continue; } const a = l.split(/[\s,.]+/); if (sec === 'col') pal.push(a.slice(0, 3).map(Number)); else if (sec === 'car') pairs[a[0]] = a.slice(1).map(Number); } }
const toHex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
const second = (n) => { const a = pairs[n]; if (!a || a[1] === a[0]) return null; const c = pal[a[1]]; return c ? toHex(c) : null; };
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));

// роль материала по его цвету-ключу и текстуре
function role(m, wheel, own) {
  const [r, g, b, a] = m.color, k = `${r},${g},${b}`, t = m.tex || '';
  if (t === 'vehicletyres128') return { n: 'Tire', tex: t };
  if (wheel) return { n: 'Rim', tex: t || null, c: t ? null : [r, g, b] };
  if (t === 'carplate') return { n: 'Plate', uv: 'plate' };
  if (t === 'vehicleshatter128') return { n: 'Shatter', tex: t, blend: 0.95 }; // треснувшее лобовое
  if (a < 200) return { n: 'Glass' };
  const prime = k === '60,255,0', second = k === '255,0,175';
  if (t === 'vehiclepoldecals128') return { n: 'Decal', tex: t, cut: true, c: prime ? [14, 14, 16] : [242, 242, 240] };
  if ((prime || second) && t && own.has(t)) return { n: second ? 'Paint2' : 'Paint', tex: t }; // своя раскраска (самолёты, фургоны)
  if (prime || second) return { n: second ? 'Paint2' : 'Paint', tex: 'vehiclegrunge256', uv: t === 'vehiclegrunge256' ? null : 'white' };
  if (t === 'vehiclelights128') {
    if (k === '255,175,0' || k === '0,255,200') return { n: 'HeadLight', tex: t, glow: 1, lamp: k === '255,175,0' ? 'lamp_FL' : 'lamp_FR' };
    if (k === '185,255,0' || k === '255,60,0') return { n: 'TailLight', tex: t, glow: 1, lamp: k === '185,255,0' ? 'lamp_RL' : 'lamp_RR' };
    return { n: 'Lens', tex: t };
  }
  if (/interior|dash|steering|wood/.test(t)) return { n: /dash|steering/.test(t) ? 'Dash' : 'Interior', tex: t, cut: a < 250 };
  if (t === 'carpback') return { n: 'Trim', c: [40, 40, 42] };
  return { n: 'Trim', tex: t || null, cut: a < 250 && !!t, c: t ? null : [r, g, b] };
}
const LOOK = { Paint: [0.45, 0.25], Paint2: [0.3, 0.3], Glass: [0.1, 0.04], Tire: [0, 0.85], Rim: [0.55, 0.38], Trim: [0.25, 0.45], Interior: [0, 0.85], Dash: [0, 0.7], HeadLight: [0.2, 0.2], TailLight: [0.1, 0.25], Lens: [0.2, 0.25], Shatter: [0, 0.35], Plate: [0, 0.5], Decal: [0, 0.45], SirenRed: [0.1, 0.2], SirenBlue: [0.1, 0.2] };

function build(name, [src, c2]) {
  const nodes = parseDffNodes(img.get(src + '.dff')), mine = img.has(src + '.txd') ? parseTxd(img.get(src + '.txd')) : [], txd = [...mine, ...generic];
  const own = new Set(fleet ? mine.map((t) => t.name).filter((n) => !common.has(n)) : []);
  const line = ideLine(src);
  const type = line[3], bike = type === 'bike' || type === 'bmx', size = +line[12] || 0.7, size2 = +line[13] || size;
  const dummy = (n) => nodes.find((x) => x.name === n)?.world.slice(9);
  // колесо: сетка одна (под правым передним), остальные места заданы метками
  const wheelNode = nodes.find((n) => n.geo && /^wheel$/.test(n.name));
  const spots = {}, spotOf = bike ? { wheel_F: 'wheel_front', wheel_R: 'wheel_rear' } : { wheel_FL: 'wheel_lf_dummy', wheel_FR: 'wheel_rf_dummy', wheel_RL: 'wheel_lb_dummy', wheel_RR: 'wheel_rb_dummy', wheel_ML: 'wheel_lm_dummy', wheel_MR: 'wheel_rm_dummy' };
  if (type === 'train') for (const k of ['lf', 'rf', 'lb', 'rb']) for (const i of [1, 2, 3]) spotOf[`wheel_${k[1] === 'f' ? 'T' : 'B'}${i}${k[0] === 'l' ? 'L' : 'R'}`] = `wheel_${k}${i}_dummy`;
  if (bike || wheelNode) for (const [k, d] of Object.entries(spotOf)) if (dummy(d)) spots[k] = dummy(d);
  const wheelGeo = (n) => (bike ? nodes.find((x) => x.geo && x.name === (n === 'wheel_F' ? 'wheel_front' : 'wheel_rear')) : wheelNode);
  const rawR = (g) => { let r = 0; for (let i = 0; i < g.pos.length; i += 3) r = Math.max(r, Math.hypot(g.pos[i + 1], g.pos[i + 2])); return r; };
  const radius = size / 2, back0 = size2 / 2;
  const radOf = (w) => (/^wheel_(R|B)/.test(w) ? back0 : radius);
  // метки колёс ставим на землю; лодки стоят на своей ватерлинии, вертолёт — на полозьях
  let low = 1e9; for (const n of nodes) if (n.geo && !/_vlo$|_dam$|rotor|prop/.test(n.name)) for (let i = 0; i < n.geo.pos.length; i += 3) low = Math.min(low, n.geo.pos[i] * n.world[2] + n.geo.pos[i + 1] * n.world[5] + n.geo.pos[i + 2] * n.world[8] + n.world[11]);
  const up = type === 'boat' ? 0 : Object.keys(spots).length ? Math.max(...Object.entries(spots).map(([w, s]) => radOf(w) - s[2])) : -low;
  const groups = new Map(); // узел → роль → геометрия
  const put = (node, key, r, P, N, U) => {
    if (!groups.has(node)) groups.set(node, new Map());
    const m = groups.get(node); let g = m.get(key);
    if (!g) m.set(key, (g = { r, p: [], n: [], u: [] }));
    g.p.push(...P); g.n.push(...N); g.u.push(...U);
  };
  const addGeo = (node, g, W, origin, wheel, k = 1, turn = 1) => {
    const M = W || [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
    const at = (i, a, t) => { const x = a[i * 3], y = a[i * 3 + 1], z = a[i * 3 + 2]; return [0, 1, 2].map((q) => x * M[q] + y * M[3 + q] + z * M[6 + q] + (t ? M[9 + q] : 0)); };
    for (let i = 0; i < g.tris.length; i += 4) {
      const id = [g.tris[i], g.tris[i + 1], g.tris[i + 2]], m = g.mats[g.tris[i + 3]];
      let r = role(m, wheel, own);
      if (r.n === 'Paint2' && !c2) r.n = 'Paint'; // машина одного цвета
      const p = id.map((j) => at(j, g.pos, 1).map((v, q) => (v - origin[q]) * k));
      const cr = (a, b, c) => { const u = [0, 1, 2].map((q) => b[q] - a[q]), v = [0, 1, 2].map((q) => c[q] - a[q]); return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; };
      const f = cr(...p), fl = Math.hypot(...f); if (fl < 1e-9) continue;
      const nn = id.map((j) => { if (!g.normal) return f.map((v) => v / fl); const v = at(j, g.normal, 0), l = Math.hypot(...v) || 1; return v.map((q) => q / l); });
      // проблесковый маяк патрульной: верх крыши
      if (name === 'police' && (node === 'body' || node === 'shell') && r.n !== 'Glass') { const zc = (p[0][2] + p[1][2] + p[2][2]) / 3, xc = (p[0][0] + p[1][0] + p[2][0]) / 3; if (zc > BAR && r.n !== 'Paint' && r.n !== 'Paint2') r = { n: xc < 0 ? 'SirenRed' : 'SirenBlue' }; }
      if (r.n === 'Glass' && !bike && /^(car|mtruck)$/.test(type) && !/^(door|wheel|screen)/.test(node) && (p[0][2] + p[1][2] + p[2][2]) / 3 + origin[2] + up < roof * 0.56) r = { n: 'Lens', c: [235, 240, 245], blend: 0.16 }; // стёкла фар — не окна
      const uv = id.map((j) => (r.uv === 'white' || !g.uv ? [0.1, 0.12] : [g.uv[j * 2], g.uv[j * 2 + 1]]));
      // X вправо, Y вперёд, Z вверх → X вправо, Y вверх, нос в −Z (как у остальных машин игры)
      const P = p.flatMap((v) => [v[0] * turn, v[2], -v[1] * turn]), N = nn.flatMap((v) => [v[0] * turn, v[2], -v[1] * turn]);
      put(node === 'shell' && r.lamp ? r.lamp : node, r.n + '|' + (r.tex || '') + '|' + (r.c || ''), r, P, N, uv.flat());
    }
  };
  let BAR = 9, roof = 0;
  const SPIN = /^(static|moving)_(rotor2?|prop)$/;
  for (const n of nodes) if (n.geo && n.name === 'chassis') for (let i = 0; i < n.geo.pos.length; i += 3) roof = Math.max(roof, n.geo.pos[i + 2] + n.world[11] + up);
  if (name === 'police') { const ch = nodes.find((n) => n.name === 'chassis'); let top = -9; for (let i = 0; i < ch.geo.pos.length; i += 3) { const z = ch.geo.pos[i + 2] + ch.world[11]; if (z > top) top = z; } BAR = top - 0.13; }
  const doorNode = (n) => { for (let x = n; x; x = nodes[x.parent]) { if (x.name === 'door_lf_dummy') return 'door_L'; if (x.name === 'door_rf_dummy') return 'door_R'; } return null; };
  for (const n of nodes) {
    if (!n.geo || /_dam$|_vlo$|^ug_|^wheel(?!_[lr][fbm]_dummy)|^extra/.test(n.name)) continue;
    if (SPIN.test(n.name)) { addGeo(n.name, n.geo, n.world, n.world.slice(9), false); continue; }
    const door = doorNode(n), o = door ? dummy(door === 'door_L' ? 'door_lf_dummy' : 'door_rf_dummy') : [0, 0, 0];
    addGeo(door || 'body', n.geo, n.world, o, false);
  }
  // Набор для аварий: кузов без навесных деталей (shell), сами детали целые и битые, фары по одной
  const PANEL = { door_lf_dummy: 'door_L', door_rf_dummy: 'door_R', door_lr_dummy: 'door_RL', door_rr_dummy: 'door_RR', bonnet_dummy: 'hood', boot_dummy: 'trunk', bump_front_dummy: 'bump_F', bump_rear_dummy: 'bump_R', windscreen_dummy: 'screen' };
  const panels = {};
  if (/^(car|mtruck)$/.test(type)) for (const n of nodes) {
    if (!n.geo || /_vlo$|^ug_|^wheel|^extra/.test(n.name)) continue;
    let key = null, dam = false, at = null;
    for (let x = n; x; x = nodes[x.parent]) { if (/_dam$/.test(x.name)) dam = true; if (/^ug_/.test(x.name)) key = 'skip'; if (!key && PANEL[x.name]) { key = PANEL[x.name]; at = x.name; } }
    if (key === 'skip' || (!key && dam)) continue;
    if (!key) { addGeo('shell', n.geo, n.world, [0, 0, 0], false); continue; }
    panels[key] ??= dummy(at);
    if (!dam && /^door_[LR]$/.test(key)) continue; // целые передние двери уже есть
    addGeo(key + (dam ? '_dam' : '_ok'), n.geo, n.world, panels[key], false);
  }
  for (const w of Object.keys(spots)) {
    const g = wheelGeo(w), rr = rawR(g.geo);
    addGeo(w + '_spin', g.geo, null, [0, 0, 0], true, bike ? 1 : radOf(w) / rr, /L$/.test(w) ? -1 : 1);
  }
  // номер: своя развёртка на весь знак
  for (const m of groups.values()) for (const g of m.values()) if (g.r.n === 'Plate') for (let i = 0; i < g.p.length; i += 18) {
    const X = [], Y = []; for (let k = 0; k < 6 && i + k * 3 < g.p.length; k++) { X.push(g.p[i + k * 3]); Y.push(g.p[i + k * 3 + 1]); }
    const x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), back = g.n[i + 2] > 0;
    X.forEach((x, k) => { const u = (x - x0) / (x1 - x0 || 1); g.u[(i / 3 + k) * 2] = back ? u : 1 - u; g.u[(i / 3 + k) * 2 + 1] = 1 - (Y[k] - y0) / (y1 - y0 || 1); });
  }

  // --- запись GLB ---
  const J = { asset: { version: '2.0', generator: 'vexorium build-cars' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [], meshes: [], materials: [], textures: [], images: [], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }], accessors: [], bufferViews: [], buffers: [] };
  const bin = []; let len = 0;
  const view = (b, target) => { bin.push(b); const pad = (4 - (b.length & 3)) & 3; if (pad) bin.push(Buffer.alloc(pad)); J.bufferViews.push({ buffer: 0, byteOffset: len, byteLength: b.length, ...(target ? { target } : {}) }); len += b.length + pad; return J.bufferViews.length - 1; };
  const texId = new Map();
  const texture = (n) => {
    if (texId.has(n)) return texId.get(n);
    const t = txd.find((x) => x.name === n); if (!t) { console.warn('  нет текстуры', n); return null; }
    const px = decodeTex(t);
    if (n === 'vehiclegrunge256') for (let i = 0; i < px.length; i++) px[i] = i % 4 === 3 ? 255 : 255 - (255 - px[i]) * 0.22; // чистая машина с лёгкой дорожной пылью
    J.images.push({ name: n, mimeType: 'image/png', bufferView: view(png(t.w, t.h, px)) });
    J.textures.push({ sampler: 0, source: J.images.length - 1, name: n }); texId.set(n, J.textures.length - 1); return J.textures.length - 1;
  };
  const matId = new Map();
  const material = (key, r) => {
    if (matId.has(key)) return matId.get(key);
    const [metallicFactor, roughnessFactor] = LOOK[r.n], pbr = { metallicFactor, roughnessFactor }, m = { name: r.n, pbrMetallicRoughness: pbr };
    const c = r.c || (r.n === 'Paint2' && hex(c2)) || (/^Siren/.test(r.n) && (r.n === 'SirenRed' ? [150, 8, 8] : [8, 20, 150]));
    if (c) pbr.baseColorFactor = [...c.slice(0, 3).map(lin), 1];
    if (fleet && common.has(r.tex) && !mine.some((x) => x.name === r.tex)) { m.extras = { gt: r.tex, ...(r.glow && { ge: 'vehiclelightson128' }) }; shared.add(r.tex); if (r.glow) shared.add('vehiclelightson128'); }
    const t = r.tex && !m.extras && texture(r.tex); if (r.tex && !m.extras && t != null) pbr.baseColorTexture = { index: t };
    if (r.glow) { m.emissiveFactor = r.n === 'HeadLight' ? [0.55, 0.52, 0.42] : [0.5, 0.05, 0.03]; if (!m.extras) m.emissiveTexture = { index: texture('vehiclelightson128') }; }
    if (/^Siren/.test(r.n)) m.emissiveFactor = r.n === 'SirenRed' ? [1, 0.05, 0.03] : [0.08, 0.2, 1];
    if (r.blend) { m.alphaMode = 'BLEND'; (pbr.baseColorFactor ??= [1, 1, 1, 1])[3] = r.blend; }
    if (r.cut) { m.alphaMode = 'MASK'; m.alphaCutoff = 0.4; }
    if (/^(Trim|Interior|Dash|Rim|Lens)$/.test(r.n)) m.doubleSided = true;
    if (r.n === 'Paint') { m.extensions = { KHR_materials_clearcoat: { clearcoatFactor: 1, clearcoatRoughnessFactor: 0.06 } }; J.extensionsUsed = ['KHR_materials_clearcoat']; }
    J.materials.push(m); matId.set(key, J.materials.length - 1); return J.materials.length - 1;
  };
  const acc = (arr, k, lim) => {
    const a = { bufferView: view(Buffer.from(new Float32Array(arr).buffer), 34962), componentType: 5126, count: arr.length / k, type: k === 3 ? 'VEC3' : 'VEC2' };
    if (lim) { a.min = [0, 1, 2].map((q) => { let v = 1e9; for (let i = q; i < arr.length; i += 3) v = Math.min(v, arr[i]); return Math.fround(v); }); a.max = [0, 1, 2].map((q) => { let v = -1e9; for (let i = q; i < arr.length; i += 3) v = Math.max(v, arr[i]); return Math.fround(v); }); }
    J.accessors.push(a); return J.accessors.length - 1;
  };
  const weld = (g) => { const map = new Map(), p = [], n = [], u = [], ix = []; for (let i = 0; i < g.p.length / 3; i++) { const k = [g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2], g.n[i * 3], g.n[i * 3 + 1], g.n[i * 3 + 2], g.u[i * 2], g.u[i * 2 + 1]].map((v) => v.toFixed(4)).join(); let j = map.get(k); if (j == null) { map.set(k, (j = p.length / 3)); p.push(g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2]); n.push(g.n[i * 3], g.n[i * 3 + 1], g.n[i * 3 + 2]); u.push(g.u[i * 2], g.u[i * 2 + 1]); } ix.push(j); } return { p, n, u, ix }; };
  let tris = 0; const meshCache = new Map();
  const mesh = (node) => {
    const same = size === size2 || type === 'train' ? node.replace(/^wheel_(?:[FRM]|[TB]\d)([LR])_spin$/, 'w$1') : node.replace(/^wheel_[RM]([LR])_spin$/, 'w$1'); if (meshCache.has(same)) return meshCache.get(same);
    const primitives = [...groups.get(node)].map(([key, g]) => {
      const w = weld(g); tris += w.ix.length / 3;
      const attributes = { POSITION: acc(w.p, 3, true), NORMAL: acc(w.n, 3), TEXCOORD_0: acc(w.u, 2) };
      J.accessors.push({ bufferView: view(Buffer.from(new Uint16Array(w.ix).buffer), 34963), componentType: 5123, count: w.ix.length, type: 'SCALAR' });
      return { attributes, indices: J.accessors.length - 1, material: material(key, g.r) };
    });
    J.meshes.push({ name: node, primitives }); meshCache.set(same, J.meshes.length - 1); return J.meshes.length - 1;
  };
  const pos = (d, o = 0) => [d[0], d[2] + up + o, -d[1]].map((v) => +v.toFixed(4));
  const node = (n) => { J.nodes.push(n); return J.nodes.length - 1; };
  const seat = dummy('ped_frontseat'), back = dummy('ped_backseat');
  const box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  for (const [n, m] of groups) if (n === 'body') for (const g of m.values()) for (let i = 0; i < g.p.length; i += 3) for (let k = 0; k < 3; k++) { box[k] = Math.min(box[k], g.p[i + k]); box[k + 3] = Math.max(box[k + 3], g.p[i + k]); }
  const r3 = (v) => +v.toFixed(3);
  const spot = (n) => { const d = dummy(n); return d ? [r3(-d[0]), r3(d[2] + up), r3(d[1])] : undefined; }; // точка в осях игры
  const root = node({ name: 'gta_' + src, rotation: [0, 1, 0, 0], children: [], extras: { gta: src, type, bike, seat: seat && [r3(Math.abs(seat[0])), r3(seat[2] + up), r3(seat[1])], back: back && [r3(Math.abs(back[0])), r3(back[2] + up), r3(back[1])], engine: spot('engine'), cap: spot('petrolcap'), dim: [r3(box[3] - box[0]), r3(box[4] + up), r3(box[5] - box[2])], radius: r3(radius) } });
  const kids = J.nodes[root].children;
  kids.push(node({ name: 'body', translation: [0, +up.toFixed(4), 0], mesh: mesh('body') }));
  for (const d of ['door_L', 'door_R']) if (groups.has(d)) kids.push(node({ name: d, translation: pos(dummy(d === 'door_L' ? 'door_lf_dummy' : 'door_rf_dummy')), mesh: mesh(d) }));
  if (groups.has('shell')) {
    const kit = [];
    for (const k of ['shell', 'lamp_FL', 'lamp_FR', 'lamp_RL', 'lamp_RR']) if (groups.has(k)) kit.push(node({ name: k, translation: [0, +up.toFixed(4), 0], mesh: mesh(k) }));
    for (const [k, d] of Object.entries(panels)) kit.push(node({ name: 'P_' + k, translation: pos(d), children: ['_ok', '_dam'].filter((x) => groups.has(k + x)).map((x) => node({ name: k + x, mesh: mesh(k + x) })) }));
    kids.push(node({ name: 'kit', children: kit }));
  }
  for (const [w, d] of Object.entries(spots)) { const sp = node({ name: w + '_spin', mesh: mesh(w + '_spin') }); kids.push(node({ name: w, translation: pos(d), children: [sp] })); }
  for (const n of ['static_rotor', 'moving_rotor', 'static_rotor2', 'moving_rotor2', 'static_prop', 'moving_prop']) if (groups.has(n)) { const x = nodes.find((q) => q.name === n), rot = x.world; kids.push(node({ name: n, translation: pos(rot.slice(9)), mesh: mesh(n), extras: { axis: /2$/.test(n) ? 'x' : /prop/.test(n) ? 'z' : 'y' } })); }
  J.buffers.push({ byteLength: len });
  let js = Buffer.from(JSON.stringify(J)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length & 3)) & 3, 32)]);
  const head = Buffer.alloc(20); head.write('glTF', 0, 'latin1'); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + js.length + len, 8); head.writeUInt32LE(js.length, 12); head.write('JSON', 16, 'latin1');
  const bh = Buffer.alloc(8); bh.writeUInt32LE(len, 0); bh.write('BIN\0', 4, 'latin1');
  writeFileSync(`${outDir}/${name}.glb`, Buffer.concat([head, js, bh, ...bin]));
  if (fleet) return { type, dim: J.nodes[root].extras.dim, seat: J.nodes[root].extras.seat, back: J.nodes[root].extras.back, tris, kb: (28 + js.length + len) >> 10 };
  console.log(`${name} ← ${src}: ${tris} треугольников, ${((28 + js.length + len) / 1024) | 0} КБ, размеры ${J.nodes[root].extras.dim}, колесо ${radius}, детали: ${Object.keys(panels).map((k) => k + (groups.has(k + '_dam') ? '' : '(без битой)')).join(' ')}`);
}
if (fleet) {
  const list = ide.split('\n').map((l) => l.replace(/#.*/, '').trim().split(/[\s,]+/)).filter((a) => /^\d{3}$/.test(a[0])).map((a) => a[1]).filter((n) => !only.length || only.includes(n));
  mkdirSync(outDir + '/tex', { recursive: true });
  const info = {};
  let kb = 0;
  for (const n of list) try { info[n] = build(n, [n, second(n)]); kb += info[n].kb; } catch (e) { console.warn('!!', n, e.message); }
  for (const n of shared) { const t = generic.find((x) => x.name === n), px = decodeTex(t); if (n === 'vehiclegrunge256') for (let i = 0; i < px.length; i++) px[i] = i % 4 === 3 ? 255 : 255 - (255 - px[i]) * 0.22; writeFileSync(`${outDir}/tex/${n}.png`, png(t.w, t.h, px)); }
  writeFileSync(outDir + '/info.json', JSON.stringify(info));
  console.log('транспорт:', Object.keys(info).length, 'из', list.length, (kb / 1024).toFixed(1), 'МБ; общие текстуры:', [...shared].join(' '));
} else {
  const names = Object.keys(CARS).filter((n) => !only.length || only.includes(n));
  for (const n of names) build(n, CARS[n]);
  writeFileSync(`${outDir}/index.json`, JSON.stringify(Object.keys(CARS)));
}
