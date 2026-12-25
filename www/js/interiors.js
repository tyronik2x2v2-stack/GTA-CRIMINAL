// Интерьеры зданий: у входа точка «Войти», внутри — комната со стойкой/столом, где работают услуги здания.
// Комнаты строятся лениво (при первом входе) из объединённой low-poly геометрии: ~10 вызовов отрисовки на интерьер.
// Интерьер стоит прямо под входом (y = -500) и рисуется в отдельном слое камеры (1): город внутри не рисуется,
// а интерьер не виден снаружи. Координаты x/z игрока остаются возле здания — полиция, задания и расстояния работают как прежде.
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/addons/utils/BufferGeometryUtils.js';
import { G } from './state.js';
import { Ped, makeMarker } from './entities.js';
import { SKINS, makeCar } from './models.js';
import { notify, msgBox } from './ui.js';
import { sfx } from './audio.js';
import { signTexture, gradeTexture } from './textures.js';

export const INT_LAYER = 1;
export const FLOOR_Y = -500;
const TAU = Math.PI * 2;
const R90 = Math.PI / 2;

// ---------------- Текстуры (canvas, кэш) ----------------
const TC = {};
function ctex(key, size, draw) {
  if (TC[key]) return TC[key];
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return (TC[key] = gradeTexture(t, 'inside'));
}
// детерминированный шум, чтобы текстуры не «прыгали» между запусками
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function speck(g, S, n, cols, sz = 2) {
  for (let i = 0; i < n; i++) { g.fillStyle = cols[i % cols.length]; g.fillRect(rnd() * S, rnd() * S, sz, sz); }
}
const TX = {
  // плитка: 4x4 на текстуру
  tiles: (a, b, grout = 'rgba(0,0,0,0.25)') => ctex('tiles' + a + b + grout, 256, (g, S) => {
    seed = 7;
    const s = S / 4;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      g.fillStyle = (i + j) % 2 ? a : b; g.fillRect(i * s, j * s, s, s);
      const gr = g.createLinearGradient(i * s, j * s, i * s + s, j * s + s);
      gr.addColorStop(0, 'rgba(255,255,255,0.07)'); gr.addColorStop(1, 'rgba(0,0,0,0.05)');
      g.fillStyle = gr; g.fillRect(i * s, j * s, s, s);
    }
    speck(g, S, 900, ['rgba(0,0,0,0.05)', 'rgba(255,255,255,0.06)']);
    g.strokeStyle = grout; g.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, S); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(S, i * s); g.stroke(); }
  }),
  marble: (base, vein) => ctex('marble' + base + vein, 512, (g, S) => {
    seed = 11;
    g.fillStyle = base; g.fillRect(0, 0, S, S);
    speck(g, S, 2500, ['rgba(0,0,0,0.04)', 'rgba(255,255,255,0.05)'], 3);
    g.strokeStyle = vein;
    for (let i = 0; i < 18; i++) {
      g.globalAlpha = 0.12 + rnd() * 0.25; g.lineWidth = 0.6 + rnd() * 2.2;
      g.beginPath();
      let x = rnd() * S, y = rnd() * S; g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (rnd() - 0.3) * 120; y += (rnd() - 0.5) * 90; g.lineTo(x, y); }
      g.stroke();
    }
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(0,0,0,0.16)'; g.lineWidth = 2;
    for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * S / 2, 0); g.lineTo(i * S / 2, S); g.stroke(); g.beginPath(); g.moveTo(0, i * S / 2); g.lineTo(S, i * S / 2); g.stroke(); }
  }),
  // паркет/доски: 8 досок на текстуру
  wood: (a, b) => ctex('wood' + a + b, 256, (g, S) => {
    seed = 3;
    const h = S / 8;
    for (let r = 0; r < 8; r++) {
      let x = -rnd() * S;
      while (x < S) {
        const len = S * (0.45 + rnd() * 0.6);
        g.fillStyle = rnd() < 0.5 ? a : b; g.fillRect(x, r * h, len, h);
        g.globalAlpha = 0.18;
        for (let k = 0; k < 6; k++) { g.fillStyle = rnd() < 0.5 ? '#000' : '#fff'; g.fillRect(x, r * h + rnd() * h, len, 1); }
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, r * h, 1.5, h);
        x += len;
      }
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, r * h, S, 1.5);
    }
  }),
  carpet: (a, b) => ctex('carpet' + a + b, 256, (g, S) => {
    seed = 5;
    g.fillStyle = a; g.fillRect(0, 0, S, S);
    speck(g, S, 9000, [b, 'rgba(0,0,0,0.1)', 'rgba(255,255,255,0.06)'], 1.5);
    g.strokeStyle = b; g.globalAlpha = 0.35; g.lineWidth = 2;
    for (let i = -S; i < S * 2; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + S, S); g.stroke(); g.beginPath(); g.moveTo(i + S, 0); g.lineTo(i, S); g.stroke(); }
    g.globalAlpha = 1;
  }),
  concrete: (a) => ctex('conc' + a, 256, (g, S) => {
    seed = 9;
    g.fillStyle = a; g.fillRect(0, 0, S, S);
    speck(g, S, 6000, ['rgba(0,0,0,0.07)', 'rgba(255,255,255,0.06)', 'rgba(0,0,0,0.12)'], 2);
    for (let i = 0; i < 8; i++) { g.fillStyle = `rgba(0,0,0,${0.03 + rnd() * 0.04})`; g.beginPath(); g.arc(rnd() * S, rnd() * S, 20 + rnd() * 50, 0, TAU); g.fill(); }
    g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 2; g.strokeRect(0, 0, S, S);
  }),
  // стена на всю высоту: штукатурка сверху, панели снизу, плинтус
  plaster: (top, low, trim) => ctex('pl' + top + low + trim, 256, (g, S) => {
    seed = 13;
    g.fillStyle = top; g.fillRect(0, 0, S, S);
    speck(g, S, 1500, ['rgba(0,0,0,0.035)', 'rgba(255,255,255,0.04)'], 2);
    if (low) {
      const y0 = S * 0.66;
      g.fillStyle = low; g.fillRect(0, y0, S, S - y0);
      for (let i = 0; i < 4; i++) {
        g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 2; g.strokeRect(i * S / 4 + 8, y0 + 12, S / 4 - 16, S * 0.22);
        g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 1; g.strokeRect(i * S / 4 + 10, y0 + 14, S / 4 - 20, S * 0.22 - 4);
      }
      g.fillStyle = trim; g.fillRect(0, y0 - 4, S, 6);
    }
    g.fillStyle = trim; g.fillRect(0, S - 10, S, 10);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, S - 11, S, 1.5);
  }),
  brick: (a, mortar) => ctex('br' + a + mortar, 256, (g, S) => {
    seed = 17;
    g.fillStyle = mortar; g.fillRect(0, 0, S, S);
    const bh = S / 16, bw = S / 4;
    for (let r = 0; r < 16; r++) for (let c = -1; c < 5; c++) {
      const x = c * bw + (r % 2 ? bw / 2 : 0);
      const k = 0.82 + rnd() * 0.3;
      const col = new THREE.Color(a).multiplyScalar(k);
      g.fillStyle = '#' + col.getHexString();
      g.fillRect(x + 1.5, r * bh + 1.5, bw - 3, bh - 3);
    }
    speck(g, S, 1500, ['rgba(0,0,0,0.12)', 'rgba(255,255,255,0.06)'], 2);
  }),
  ceil: () => ctex('ceil', 256, (g, S) => {
    seed = 19;
    g.fillStyle = '#f2f0ea'; g.fillRect(0, 0, S, S);
    speck(g, S, 2500, ['rgba(0,0,0,0.06)'], 1.5);
    g.strokeStyle = '#b8b4aa'; g.lineWidth = 3;
    for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * S / 2, 0); g.lineTo(i * S / 2, S); g.stroke(); g.beginPath(); g.moveTo(0, i * S / 2); g.lineTo(S, i * S / 2); g.stroke(); }
  }),
  // граффити для штабов банд
  graffiti: (col) => ctex('gr' + col, 512, (g, S) => {
    seed = 23;
    g.clearRect(0, 0, S, S / 2);
    g.font = 'bold 150px Impact, Arial Black, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 16; g.strokeStyle = '#111'; g.strokeText('STREET', S / 2, S * 0.3);
    g.fillStyle = col; g.fillText('STREET', S / 2, S * 0.3);
    g.font = 'bold 110px Impact, Arial Black, sans-serif';
    g.lineWidth = 12; g.strokeText('KINGS', S / 2, S * 0.62);
    g.fillStyle = '#fff'; g.fillText('KINGS', S / 2, S * 0.62);
    for (let i = 0; i < 40; i++) { g.fillStyle = col; g.fillRect(S * 0.1 + rnd() * S * 0.8, S * 0.75 + rnd() * 50, 3, 10 + rnd() * 30); }
  }),
};

// ---------------- Материалы по «слотам» ----------------
// uv-масштаб (м на повтор текстуры) для слотов с текстурами
function slotMaterial(slot, def) {
  const m = def.mats || {};
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, ...o });
  switch (slot) {
    case 'floor': return std({ map: m.floor || TX.tiles('#d8d3c6', '#c4bdae'), roughness: def.floorRough ?? 0.45 });
    case 'floor2': return std({ map: m.floor2 || TX.carpet('#5a6270', '#6b7482'), roughness: 0.9 });
    case 'wall': return std({ map: m.wall || TX.plaster('#e8e1d3', '#8a6a4a', '#5a4230'), roughness: 0.92 });
    case 'wall2': return std({ map: m.wall2 || TX.plaster('#c9d3dc', null, '#59636e'), roughness: 0.92 });
    case 'ceil': return std({ map: TX.ceil(), roughness: 0.95 });
    case 'wood': return std({ map: m.wood || TX.wood('#8b5e3c', '#7a5133'), roughness: 0.55 });
    case 'gloss': return std({ roughness: 0.28, metalness: 0.05 });
    case 'metal': return std({ roughness: 0.32, metalness: 0.75 });
    case 'glass': return std({ roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false });
    case 'emis': return new THREE.MeshBasicMaterial({ vertexColors: true });
    case 'deco': return new THREE.MeshBasicMaterial({ map: m.deco, transparent: true, depthWrite: false });
    default: return std({});
  }
}
const UVS = { floor: [2, 2], floor2: [2, 2], wall: [2.4, 0], wall2: [2.4, 0], ceil: [2.4, 2.4], wood: [1.6, 1.6] };
const _c = new THREE.Color();

// ---------------- Построитель комнаты ----------------
class Builder {
  constructor(def) {
    this.def = def;
    this.H = def.H || 3.3;
    this.slots = {};
    this.cols = [];
    this.pts = [];
    this.npcs = [];
    this.objs = [];
    this.lightPos = [];
  }
  add(slot, geo, color = '#ffffff', shade = false) {
    if (geo.index) geo = geo.toNonIndexed();
    const pos = geo.attributes.position, nrm = geo.attributes.normal, n = pos.count;
    const col = new Float32Array(n * 3);
    _c.set(color);
    const uvs = UVS[slot];
    const uv = uvs ? new Float32Array(n * 2) : null;
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const k = shade ? 0.74 + 0.26 * Math.min(1, y / this.H) : 1;
      col[i * 3] = _c.r * k; col[i * 3 + 1] = _c.g * k; col[i * 3 + 2] = _c.b * k;
      if (uv) {
        const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i)), az = Math.abs(nrm.getZ(i));
        const su = uvs[0], sv = uvs[1] || this.H;
        if (ay >= ax && ay >= az) { uv[i * 2] = x / su; uv[i * 2 + 1] = -z / su; }
        else if (ax >= az) { uv[i * 2] = z / su; uv[i * 2 + 1] = y / sv; }
        else { uv[i * 2] = x / su; uv[i * 2 + 1] = y / sv; }
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    (this.slots[slot] || (this.slots[slot] = [])).push(geo);
    return geo;
  }
  // y — низ объекта
  box(slot, x, y, z, w, h, d, color, o = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (o.rx) g.rotateX(o.rx);
    if (o.rz) g.rotateZ(o.rz);
    if (o.ry) g.rotateY(o.ry);
    g.translate(x, y + h / 2, z);
    this.add(slot, g, color, o.shade);
    if (o.solid) this.solid(x, z, w, d, o.ry);
  }
  cyl(slot, x, y, z, r1, r2, h, color, seg = 12, o = {}) {
    const g = new THREE.CylinderGeometry(r1, r2, h, seg);
    if (o.rx) g.rotateX(o.rx);
    if (o.rz) g.rotateZ(o.rz);
    if (o.ry) g.rotateY(o.ry);
    g.translate(x, y + (o.rx || o.rz ? 0 : h / 2), z);
    this.add(slot, g, color);
    if (o.solid) this.solid(x, z, Math.max(r1, r2) * 2, Math.max(r1, r2) * 2);
  }
  ball(slot, x, y, z, r, color, detail = 1, sy = 1) {
    const g = new THREE.IcosahedronGeometry(r, detail);
    g.scale(1, sy, 1);
    g.translate(x, y, z);
    this.add(slot, g, color);
  }
  solid(x, z, w, d, ry = 0) {
    if (ry && Math.abs(Math.sin(ry)) > 0.7) [w, d] = [d, w];
    this.cols.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  }
  // объект в своей системе координат (перед — к +z), повёрнутый на ry
  at(x, z, ry = 0) { return new Sub(this, x, z, ry); }
  floor(x0, z0, x1, z1, slot = 'floor', color = '#ffffff') {
    this.box(slot, (x0 + x1) / 2, -0.1, (z0 + z1) / 2, x1 - x0, 0.1, z1 - z0, color);
  }
  ceil(x0, z0, x1, z1, color = '#ffffff', h = this.H) {
    this.box('ceil', (x0 + x1) / 2, h, (z0 + z1) / 2, x1 - x0, 0.12, z1 - z0, color);
  }
  // стена вдоль оси с проёмами gaps: [[центр, ширина], ...]
  wall(x1, z1, x2, z2, gaps = [], slot = 'wall', color = '#ffffff', t = 0.22) {
    const horiz = Math.abs(z1 - z2) < 1e-6;
    const a = horiz ? Math.min(x1, x2) : Math.min(z1, z2), b = horiz ? Math.max(x1, x2) : Math.max(z1, z2);
    const c = horiz ? z1 : x1;
    const H = this.H;
    const seg = (p, q, y0 = 0, h = H, solid = true) => {
      if (q - p < 0.01) return;
      const m = (p + q) / 2, len = q - p + (solid ? t : 0);
      if (horiz) this.box(slot, m, y0, c, len, h, t, color, { solid, shade: true });
      else this.box(slot, c, y0, m, t, h, len, color, { solid, shade: true });
    };
    let cur = a;
    for (const [gc, gw] of [...gaps].sort((u, v) => u[0] - v[0])) {
      const s = gc - gw / 2, e = gc + gw / 2;
      seg(cur, s);
      if (H > 2.6) seg(s, e, 2.45, H - 2.45, false);
      // дверная коробка
      const fc = '#5a4535';
      if (horiz) { this.box('wood', s - 0.04, 0, c, 0.08, 2.45, t + 0.06, fc); this.box('wood', e + 0.04, 0, c, 0.08, 2.45, t + 0.06, fc); this.box('wood', gc, 2.4, c, gw + 0.16, 0.08, t + 0.06, fc); }
      else { this.box('wood', c, 0, s - 0.04, t + 0.06, 2.45, 0.08, fc); this.box('wood', c, 0, e + 0.04, t + 0.06, 2.45, 0.08, fc); this.box('wood', c, 2.4, gc, t + 0.06, 0.08, gw + 0.16, fc); }
      cur = e;
    }
    seg(cur, b);
  }
  // прямоугольная комната: gaps = { n: [], s: [], w: [], e: [] } (n — сторона -z)
  room(x0, z0, x1, z1, gaps = {}, slot = 'wall', color = '#ffffff') {
    this.wall(x0, z0, x1, z0, gaps.n || [], slot, color);
    this.wall(x0, z1, x1, z1, gaps.s || [], slot, color);
    this.wall(x0, z0, x0, z1, gaps.w || [], slot, color);
    this.wall(x1, z0, x1, z1, gaps.e || [], slot, color);
  }
  lamp(x, z, w = 1.2, d = 0.6, color = '#fff5df') {
    this.box('metal', x, this.H - 0.05, z, w + 0.1, 0.05, d + 0.1, '#cfcfcf');
    this.box('emis', x, this.H - 0.07, z, w, 0.03, d, color);
  }
  light(x, z, intensity = 1, y = this.H - 0.5) { this.lightPos.push([x, y, z, intensity]); }
  // точка взаимодействия: key — 'svc' (услуга здания), 'exit' или функция (inst, I) => {}
  pt(x, z, label, key = 'svc', r = 1.5) { this.pts.push({ x, z, label, key, r }); }
  npc(x, z, ry, skin) { this.npcs.push({ x, z, ry, skin }); }
  sign(text, x, y, z, ry = 0, w = 3, h = 0.75, bg = '#0d4fa8', fg = '#fff') {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: signTexture(text, bg, fg, 512, Math.round(512 * h / w)) }));
    m.position.set(x, y, z); m.rotation.y = ry;
    this.objs.push(m);
  }
  // выход: дверь в стене z = zw (смотрит на -z), точка «Выйти» и место появления
  exitDoor(x, zw, glass = false) {
    const z = zw - 0.12;
    if (glass) {
      this.box('metal', x, 0, z, 2.2, 2.5, 0.06, '#3a3d42');
      this.box('glass', x - 0.53, 0.08, z - 0.04, 0.95, 2.34, 0.03, '#bfe0ff');
      this.box('glass', x + 0.53, 0.08, z - 0.04, 0.95, 2.34, 0.03, '#bfe0ff');
      this.box('emis', x, 0.08, z - 0.03, 2.0, 2.3, 0.01, '#6a7e92');
    } else {
      this.box('wood', x, 0, z, 1.5, 2.45, 0.08, '#4a3020');
      this.box('wood', x, 0.15, z - 0.05, 1.3, 2.15, 0.04, '#5e3e28');
      this.box('metal', x + 0.5, 1.0, z - 0.1, 0.16, 0.05, 0.06, '#d6c28a');
    }
    this.box('emis', x, 2.62, z - 0.02, 0.62, 0.22, 0.04, '#1fbf4a');
    this.pt(x, zw - 0.75, 'Выйти на улицу', 'exit', 1.2);
    this.spawn = [x, zw - 2.3];
  }
  finish() {
    const group = new THREE.Group();
    for (const [slot, list] of Object.entries(this.slots)) {
      const geo = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, slotMaterial(slot, this.def));
      if (slot === 'glass' || slot === 'deco') mesh.renderOrder = 2;
      group.add(mesh);
    }
    for (const o of this.objs) group.add(o);
    group.traverse((o) => { o.layers.set(INT_LAYER); o.frustumCulled = false; });
    return group;
  }
}

// объект в локальных координатах с поворотом
class Sub {
  constructor(b, x, z, ry) { this.b = b; this.x = x; this.z = z; this.ry = ry; this.c = Math.cos(ry); this.s = Math.sin(ry); }
  p(lx, lz) { return [this.x + lx * this.c + lz * this.s, this.z - lx * this.s + lz * this.c]; }
  box(slot, lx, y, lz, w, h, d, color, o = {}) { const [x, z] = this.p(lx, lz); this.b.box(slot, x, y, z, w, h, d, color, { ...o, ry: (o.ry || 0) + this.ry }); }
  cyl(slot, lx, y, lz, r1, r2, h, color, seg, o = {}) { const [x, z] = this.p(lx, lz); this.b.cyl(slot, x, y, z, r1, r2, h, color, seg, { ...o, ry: (o.ry || 0) + this.ry }); }
  ball(slot, lx, y, lz, r, color, det, sy) { const [x, z] = this.p(lx, lz); this.b.ball(slot, x, y, z, r, color, det, sy); }
  solid(lx, lz, w, d) { const [x, z] = this.p(lx, lz); this.b.solid(x, z, w, d, this.ry); }
}

// ---------------- Мебель ----------------
const F = {
  desk(b, x, z, ry = 0, w = 1.6, d = 0.8, col = '#ffffff') {
    const s = b.at(x, z, ry);
    s.box('wood', 0, 0.72, 0, w, 0.05, d, col);
    for (const k of [-1, 1]) s.box('wood', k * (w / 2 - 0.04), 0, 0, 0.06, 0.72, d - 0.06, col);
    s.box('wood', 0, 0.18, -d / 2 + 0.05, w - 0.1, 0.52, 0.03, col);
    s.solid(0, 0, w, d);
  },
  pc(b, x, z, ry = 0, y = 0.77) {
    const s = b.at(x, z, ry);
    s.box('furn', 0, y, -0.2, 0.08, 0.16, 0.06, '#1e1e1e');
    s.box('gloss', 0, y + 0.14, -0.2, 0.58, 0.36, 0.04, '#141414');
    s.box('emis', 0, y + 0.165, -0.177, 0.52, 0.3, 0.005, pick3(x + z, ['#4d8fd6', '#3fa37a', '#6a7bd6']));
    s.box('furn', 0, y, 0.08, 0.46, 0.02, 0.15, '#2a2a2a');
    s.box('furn', 0.36, y, 0.1, 0.07, 0.02, 0.11, '#2a2a2a');
  },
  chair(b, x, z, ry = 0, col = '#2b2f36') {
    const s = b.at(x, z, ry);
    s.cyl('metal', 0, 0, 0, 0.26, 0.28, 0.05, '#2a2a2a', 8);
    s.cyl('metal', 0, 0.05, 0, 0.03, 0.03, 0.38, '#444', 6);
    s.box('gloss', 0, 0.43, 0, 0.48, 0.08, 0.46, col);
    s.box('gloss', 0, 0.55, -0.22, 0.46, 0.55, 0.07, col);
  },
  seat(b, x, z, ry = 0, col = '#3a5a8a') {
    const s = b.at(x, z, ry);
    for (const [lx, lz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) s.box('metal', lx, 0, lz, 0.04, 0.44, 0.04, '#555');
    s.box('gloss', 0, 0.44, 0, 0.48, 0.06, 0.48, col);
    s.box('gloss', 0, 0.5, -0.22, 0.48, 0.45, 0.05, col);
  },
  sofa(b, x, z, ry = 0, w = 2.2, col = '#6a4a3a') {
    const s = b.at(x, z, ry);
    const lt = '#' + new THREE.Color(col).multiplyScalar(1.15).getHexString();
    s.box('furn', 0, 0.06, 0, w, 0.36, 0.9, col);
    s.box('furn', 0, 0.42, -0.36, w, 0.48, 0.2, col);
    for (const k of [-1, 1]) s.box('furn', k * (w / 2 - 0.11), 0.06, 0.02, 0.22, 0.58, 0.88, col);
    const n = Math.max(2, Math.round(w / 0.9));
    const cw = (w - 0.44) / n;
    for (let i = 0; i < n; i++) s.box('furn', -w / 2 + 0.22 + cw * (i + 0.5), 0.42, 0.06, cw - 0.04, 0.12, 0.66, lt);
    for (const k of [-1, 1]) s.box('metal', k * (w / 2 - 0.1), 0, 0.3, 0.05, 0.06, 0.05, '#222');
    s.solid(0, 0, w, 0.9);
  },
  bed(b, x, z, ry = 0, col = '#3b5b8a', w = 1.6, L = 2.1) {
    const s = b.at(x, z, ry);
    s.box('wood', 0, 0.05, 0, w, 0.3, L, '#6e4a2e');
    s.box('furn', 0, 0.35, 0.02, w - 0.08, 0.18, L - 0.12, '#f1efe9');
    s.box('furn', 0, 0.5, L * 0.12, w + 0.02, 0.07, L * 0.66, col);
    for (const k of (w > 1.2 ? [-1, 1] : [0])) s.box('furn', k * w / 4, 0.53, -L / 2 + 0.3, w > 1.2 ? w / 2 - 0.15 : w - 0.2, 0.13, 0.36, '#ffffff');
    s.box('wood', 0, 0, -L / 2 + 0.04, w + 0.06, 1.05, 0.08, '#4e3220');
    s.solid(0, 0, w, L);
  },
  hbed(b, x, z, ry = 0) {
    const s = b.at(x, z, ry);
    for (const [lx, lz] of [[-0.42, -0.9], [0.42, -0.9], [-0.42, 0.9], [0.42, 0.9]]) s.box('metal', lx, 0, lz, 0.05, 0.55, 0.05, '#c8ccd0');
    s.box('metal', 0, 0.5, 0, 0.92, 0.08, 2.0, '#d8dde2');
    s.box('furn', 0, 0.58, 0.02, 0.86, 0.14, 1.9, '#f4f6f8');
    s.box('furn', 0, 0.72, 0.25, 0.9, 0.04, 1.2, '#8fb8d8');
    s.box('furn', 0, 0.72, -0.72, 0.6, 0.1, 0.3, '#ffffff');
    s.box('metal', 0, 0.5, -0.98, 0.92, 0.55, 0.04, '#c8ccd0');
    for (const k of [-1, 1]) s.box('metal', k * 0.47, 0.75, 0.1, 0.03, 0.2, 1.1, '#b0b6bc');
    // монитор на стойке
    s.cyl('metal', 0.75, 0, -0.8, 0.02, 0.02, 1.4, '#999', 6);
    s.box('gloss', 0.75, 1.3, -0.8, 0.36, 0.28, 0.08, '#222');
    s.box('emis', 0.75, 1.33, -0.755, 0.3, 0.22, 0.005, '#2aff8a');
    s.solid(0, 0, 1, 2.1);
  },
  shelf(b, x, z, ry = 0, w = 2, h = 1.8, d = 0.45, prod = ['#e03131', '#f08c00', '#2f9e44', '#1971c2', '#f2f2f2', '#ffd43b', '#862e9c']) {
    const s = b.at(x, z, ry);
    for (const k of [-1, 1]) s.box('metal', k * (w / 2 - 0.02), 0, 0, 0.04, h, d, '#cfd4da');
    s.box('metal', 0, 0, -d / 2 + 0.02, w, h, 0.03, '#b8bec5');
    let sd = Math.round((x * 7 + z * 13) * 10) % 97;
    for (let i = 0; i < 4; i++) {
      const y = 0.08 + i * (h - 0.2) / 3.6;
      s.box('metal', 0, y, 0, w - 0.04, 0.03, d - 0.04, '#e9ecef');
      if (!prod) continue;
      let px = -w / 2 + 0.08;
      while (px < w / 2 - 0.16) {
        sd = (sd * 31 + 7) % 97;
        const pw = 0.1 + (sd % 5) * 0.03, ph = 0.14 + (sd % 7) * 0.035;
        s.box('furn', px + pw / 2, y + 0.03, 0.02, pw - 0.015, ph, d * 0.62, prod[sd % prod.length]);
        px += pw;
      }
    }
    s.solid(0, 0, w, d);
  },
  fridge(b, x, z, ry = 0, w = 1.6) {
    const s = b.at(x, z, ry);
    s.box('metal', 0, 0, 0, w, 2.15, 0.75, '#e2e6ea');
    s.box('emis', 0, 0.18, -0.12, w - 0.14, 1.82, 0.36, '#cfe9ff');
    const cols = ['#e03131', '#1971c2', '#2f9e44', '#f59f00', '#ffffff', '#5f3dc4', '#c2255c'];
    for (let r = 0; r < 4; r++) for (let i = 0; i < Math.floor(w / 0.13); i++) {
      s.cyl('gloss', -w / 2 + 0.14 + i * 0.13, 0.22 + r * 0.45, 0.1, 0.045, 0.05, 0.3, cols[(i + r * 3) % cols.length], 6);
    }
    s.box('glass', 0, 0.14, 0.36, w - 0.1, 1.9, 0.02, '#e8f6ff');
    for (const k of [-1, 0, 1]) s.box('metal', k * (w / 2 - 0.05) * (k ? 1 : 0), 0.14, 0.37, 0.04, 1.9, 0.03, '#9aa2aa');
    s.box('emis', 0, 2.0, 0.38, w - 0.2, 0.12, 0.01, '#ff6b6b');
    s.solid(0, 0, w, 0.75);
  },
  counter(b, x, z, ry = 0, w = 2.4, d = 0.7, h = 1.05, col = '#7a5133', top = '#e9e5dc') {
    const s = b.at(x, z, ry);
    s.box('wood', 0, 0, 0, w, h, d, col);
    s.box('furn', 0, 0, d / 2 - 0.02, w - 0.02, 0.1, 0.03, '#222');
    s.box('gloss', 0, h, 0, w + 0.08, 0.05, d + 0.1, top);
    s.solid(0, 0, w, d);
  },
  plant(b, x, z, k = 1) {
    b.cyl('furn', x, 0, z, 0.24 * k, 0.18 * k, 0.45 * k, '#7a5444', 10);
    b.cyl('furn', x, 0.43 * k, z, 0.22 * k, 0.22 * k, 0.03, '#3a2a1e', 10);
    b.ball('furn', x, 0.85 * k, z, 0.38 * k, '#3d7a35', 1, 1.2);
    b.ball('furn', x + 0.15 * k, 1.15 * k, z - 0.08 * k, 0.26 * k, '#4c8f3f', 1);
    b.solid(x, z, 0.5 * k, 0.5 * k);
  },
  rug(b, x, z, w, d, col, border = '#d8c8a0', ry = 0) {
    b.box('furn', x, 0, z, w, 0.012, d, border, { ry });
    b.box('furn', x, 0, z, w - 0.25, 0.018, d - 0.25, col, { ry });
  },
  bench(b, x, z, ry = 0, w = 2) {
    const s = b.at(x, z, ry);
    for (const k of [-1, 1]) s.box('metal', k * (w / 2 - 0.15), 0, 0, 0.06, 0.44, 0.42, '#3a3a3a');
    s.box('wood', 0, 0.44, 0, w, 0.06, 0.46, '#a0703c');
    s.box('wood', 0, 0.62, -0.21, w, 0.36, 0.05, '#a0703c');
    s.solid(0, 0, w, 0.5);
  },
  lockers(b, x, z, ry = 0, n = 4, col = '#5c6f82') {
    const s = b.at(x, z, ry);
    for (let i = 0; i < n; i++) {
      const lx = (i - (n - 1) / 2) * 0.52;
      s.box('metal', lx, 0, 0, 0.5, 1.95, 0.5, col);
      for (let v = 0; v < 3; v++) s.box('furn', lx, 1.55 + v * 0.07, 0.251, 0.3, 0.025, 0.01, '#1e252c');
      s.box('metal', lx + 0.17, 1.0, 0.26, 0.04, 0.14, 0.03, '#ddd');
    }
    s.solid(0, 0, n * 0.52, 0.5);
  },
  // стойка с оружием на стене (смотрит на +z)
  gunRack(b, x, z, ry = 0, w = 2.4, n = 5) {
    const s = b.at(x, z, ry);
    s.box('wood', 0, 0.9, 0, w, 1.4, 0.06, '#3a2a1e');
    for (let i = 0; i < n; i++) {
      const lx = -w / 2 + (i + 0.5) * w / n;
      s.box('metal', lx, 1.0, 0.07, 0.07, 0.95, 0.05, '#1e1f22');
      s.box('wood', lx, 1.0, 0.07, 0.1, 0.3, 0.05, i % 2 ? '#6b4a2e' : '#2a2a2a');
      s.box('metal', lx + 0.05, 1.35, 0.07, 0.06, 0.18, 0.05, '#2a2b2e');
      s.box('metal', lx, 1.95, 0.07, 0.025, 0.3, 0.025, '#111');
    }
    for (const yy of [1.0, 1.75]) s.box('metal', 0, yy, 0.12, w - 0.1, 0.03, 0.03, '#888');
  },
  bookcase(b, x, z, ry = 0, w = 1.6, h = 2.1) {
    const s = b.at(x, z, ry);
    s.box('wood', 0, 0, 0, w, h, 0.38, '#5a3a24');
    const cols = ['#8a2c2c', '#2c4a8a', '#2c6a3c', '#c8a050', '#4a2c6a', '#7a5a3a', '#222'];
    for (let r = 0; r < 4; r++) {
      const y = 0.12 + r * (h - 0.2) / 4;
      s.box('wood', 0, y, 0.02, w - 0.08, 0.03, 0.36, '#6e4a2e');
      let px = -w / 2 + 0.08, i = r * 3;
      while (px < w / 2 - 0.12) {
        const bw = 0.04 + ((i * 7) % 4) * 0.015, bh = 0.24 + ((i * 5) % 4) * 0.04;
        s.box('furn', px + bw / 2, y + 0.03, 0.06, bw, bh, 0.24, cols[i % cols.length]);
        px += bw + 0.005; i++;
      }
    }
    s.solid(0, 0, w, 0.4);
  },
  table(b, x, z, ry = 0, w = 1.4, d = 0.8, h = 0.76, col = '#ffffff') {
    const s = b.at(x, z, ry);
    s.box('wood', 0, h - 0.05, 0, w, 0.05, d, col);
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s.box('wood', lx * (w / 2 - 0.06), 0, lz * (d / 2 - 0.06), 0.06, h - 0.05, 0.06, col);
    s.solid(0, 0, w, d);
  },
  tv(b, x, z, ry = 0, w = 1.6, y = 1.15, col = '#2f5f9a') {
    const s = b.at(x, z, ry);
    s.box('gloss', 0, y, 0, w, w * 0.58, 0.06, '#111');
    s.box('emis', 0, y + 0.04, 0.032, w - 0.08, w * 0.58 - 0.08, 0.005, col);
  },
  board(b, x, z, ry = 0, w = 2.4, col = '#f6f6f2') {
    const s = b.at(x, z, ry);
    s.box('metal', 0, 0.95, 0, w + 0.08, 1.28, 0.04, '#9aa0a6');
    s.box('gloss', 0, 0.99, 0.02, w, 1.2, 0.02, col);
  },
  flag(b, x, z, cols = ['#ffffff', '#1c3d8f', '#d03030']) {
    b.cyl('metal', x, 0, z, 0.03, 0.03, 2.5, '#c8a85a', 6);
    b.ball('metal', x, 2.52, z, 0.06, '#d4b060', 0);
    b.cyl('metal', x, 0, z, 0.22, 0.25, 0.06, '#333', 8);
    for (let i = 0; i < cols.length; i++) b.box('furn', x + 0.42, 2.2 - (i + 1) * 0.6 / cols.length, z, 0.78, 0.6 / cols.length, 0.02, cols[i]);
  },
  // решётка камеры вдоль x
  bars(b, x0, x1, z, gate = null) {
    const H = b.H;
    for (let x = x0 + 0.06; x < x1; x += 0.16) {
      if (gate && x > gate[0] && x < gate[1]) { b.cyl('metal', x, 0, z + 0.25, 0.018, 0.018, 2.3, '#4a4d52', 5); continue; }
      b.cyl('metal', x, 0, z, 0.02, 0.02, H, '#4a4d52', 5);
    }
    for (const y of [0.05, 1.1, 2.3]) b.box('metal', (x0 + x1) / 2, y, z, x1 - x0, 0.05, 0.05, '#3a3d42');
    b.solid((x0 + x1) / 2, z, x1 - x0, 0.12);
  },
  crate(b, x, z, k = 1, ry = 0) {
    b.box('wood', x, 0, z, 0.9 * k, 0.8 * k, 0.9 * k, '#b08850', { ry, solid: true });
    b.box('wood', x, 0.35 * k, z, 0.92 * k, 0.1 * k, 0.92 * k, '#8a6838', { ry });
  },
  plantTall(b, x, z) { F.plant(b, x, z, 1.4); },
  toilet(b, x, z, ry = 0) {
    const s = b.at(x, z, ry);
    s.box('gloss', 0, 0, 0, 0.38, 0.42, 0.55, '#f4f4f2');
    s.box('gloss', 0, 0.42, -0.02, 0.42, 0.04, 0.58, '#ffffff');
    s.box('gloss', 0, 0.42, -0.3, 0.42, 0.42, 0.18, '#f4f4f2');
    s.solid(0, 0, 0.45, 0.65);
  },
  sink(b, x, z, ry = 0) {
    const s = b.at(x, z, ry);
    s.box('wood', 0, 0, 0, 0.7, 0.82, 0.5, '#e8e4dc');
    s.box('gloss', 0, 0.82, 0, 0.6, 0.06, 0.42, '#ffffff');
    s.box('metal', 0, 0.88, -0.17, 0.04, 0.22, 0.04, '#ccc');
    s.box('metal', 0, 1.15, -0.24, 0.6, 0.75, 0.02, '#dfe8ee');
    s.solid(0, 0, 0.7, 0.5);
  },
  picture(b, x, y, z, ry = 0, w = 1, h = 0.7, col = '#4a7aa8') {
    const s = b.at(x, z, ry);
    s.box('wood', 0, y, 0, w, h, 0.04, '#c8a050');
    s.box('emis', 0, y + 0.06, 0.022, w - 0.12, h - 0.12, 0.005, col);
  },
  chandelier(b, x, z, y = b.H) {
    b.cyl('metal', x, y - 0.6, z, 0.015, 0.015, 0.6, '#c8a050', 4);
    b.cyl('metal', x, y - 0.65, z, 0.55, 0.45, 0.06, '#c8a050', 12);
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; b.ball('emis', x + Math.cos(a) * 0.5, y - 0.52, z + Math.sin(a) * 0.5, 0.07, '#fff1c8', 0); }
    b.ball('emis', x, y - 0.8, z, 0.14, '#fff1c8', 1);
  },
  mannequin(b, x, z, col = '#c2255c') {
    b.cyl('metal', x, 0, z, 0.2, 0.22, 0.04, '#222', 10);
    b.cyl('metal', x, 0.04, z, 0.02, 0.02, 0.9, '#333', 5);
    b.cyl('furn', x, 0.9, z, 0.2, 0.16, 0.65, col, 10);
    b.cyl('furn', x, 0.6, z, 0.14, 0.17, 0.32, '#2a2a3a', 10);
    b.ball('gloss', x, 1.75, z, 0.13, '#e8e0d4', 1, 1.2);
    b.solid(x, z, 0.45, 0.45);
  },
  clothesRack(b, x, z, ry = 0, w = 1.8, cols = ['#c2255c', '#1971c2', '#2b8a3e', '#f08c00', '#212529', '#e9ecef', '#5f3dc4']) {
    const s = b.at(x, z, ry);
    for (const k of [-1, 1]) { s.cyl('metal', k * w / 2, 0, 0, 0.02, 0.02, 1.6, '#bbb', 6); s.box('metal', k * w / 2, 0, 0, 0.08, 0.03, 0.5, '#999'); }
    s.cyl('metal', 0, 1.58, 0, 0.018, 0.018, w, '#ccc', 6, { rz: R90 });
    const n = Math.floor(w / 0.12);
    for (let i = 0; i < n; i++) s.box('furn', -w / 2 + 0.1 + i * 0.12, 0.75, 0, 0.05, 0.8, 0.48, cols[(i * 3 + Math.round(x)) % cols.length], { ry: 0.08 * Math.sin(i * 3.1) });
    s.solid(0, 0, w + 0.1, 0.55);
  },
  kitchen(b, x, z, ry = 0, w = 3, top = '#3a3a3a') {
    const s = b.at(x, z, ry);
    s.box('wood', 0, 0, 0, w, 0.88, 0.6, '#f0ece4');
    s.box('gloss', 0, 0.88, 0, w + 0.04, 0.04, 0.64, top);
    for (let i = 0; i < Math.round(w / 0.6); i++) s.box('metal', -w / 2 + 0.3 + i * 0.6, 0.7, 0.305, 0.18, 0.02, 0.02, '#999');
    s.box('wood', 0, 1.5, -0.12, w, 0.7, 0.36, '#f0ece4');
    s.solid(0, 0, w, 0.6);
  },
};
function pick3(v, arr) { return arr[Math.abs(Math.round(v * 3.7)) % arr.length]; }

// ---------------- Описания интерьеров ----------------
// Локальные координаты: вход в стене z = +D, комната уходит в -z. Пол на y = 0.
const DEFS = {
  // ---------- Полицейский участок ----------
  police: {
    H: 3.4, name: 'Полицейский участок', bounds: [-12, -10, 12, 8], bg: '#0c0f16',
    mats: () => ({ floor: TX.tiles('#d6d2c8', '#bdb6a6'), floor2: TX.tiles('#8a97a6', '#7c8998'), wall: TX.plaster('#dfe3e8', '#2f4a7a', '#1d2f52'), wall2: TX.plaster('#cfd6de', null, '#39424e') }),
    build(b) {
      b.floor(-12, 0, 12, 8);
      b.floor(-12, -10, 12, 0, 'floor2');
      b.ceil(-12, -10, 12, 8);
      b.room(-12, -10, 12, 8);
      b.wall(-12, 0, 12, 0, [[-8.5, 1.4], [-3.5, 1.4], [5.5, 1.4], [10, 1.4]]);
      b.wall(-5, -10, -5, 0, [], 'wall2'); b.wall(3, -10, 3, 0, [], 'wall2'); b.wall(8, -10, 8, 0, [], 'wall2');
      b.exitDoor(0, 8, true);
      // приёмная: стойка дежурного
      F.counter(b, 0, 2.7, 0, 6, 0.8, 1.1, '#1f355f', '#d9d4c8');
      F.counter(b, -3.4, 1.7, R90, 1.4, 0.8, 1.1, '#1f355f', '#d9d4c8');
      F.counter(b, 3.4, 1.7, R90, 1.4, 0.8, 1.1, '#1f355f', '#d9d4c8');
      F.pc(b, -1.2, 2.6, Math.PI, 1.15); F.pc(b, 1.3, 2.6, Math.PI, 1.15);
      F.chair(b, -1.2, 1.4, 0); F.chair(b, 1.3, 1.4, 0);
      b.npc(-1.2, 1.5, 0, 'police');
      b.sign('ПОЛИЦИЯ', 0, 2.45, 0.13, 0, 3.4, 0.7, '#1c3d8f');
      F.flag(b, -4.3, 0.6, ['#ffffff', '#1c3d8f', '#d03030']); F.flag(b, 4.3, 0.6, ['#1c3d8f', '#ffd43b', '#1c3d8f']);
      for (const zz of [3.5, 6]) { F.bench(b, -11.4, zz, R90, 2.2); F.bench(b, 11.4, zz, -R90, 2.2); }
      F.plant(b, -11.3, 7.3); F.plant(b, 11.3, 7.3); F.plant(b, -11.3, 0.8); F.plant(b, 11.3, 0.8);
      F.board(b, -11.85, 5, R90, 2.2, '#e8e2c8');
      F.rug(b, 0, 5.2, 2.4, 4.6, '#1f355f', '#c8b070');
      b.pt(0, 3.75, 'Дежурный: полиция', 'svc', 1.6);
      for (const [x, z] of [[-6, 4], [6, 4], [0, 5.5], [-8.5, -4], [-1, -5], [5.5, -5], [10, -5]]) b.lamp(x, z);
      // камеры: решётка z = -6
      b.wall(-8.5, -10, -8.5, -6, [], 'wall2');
      F.bars(b, -12, -5, -6, [-10.9, -9.6]);
      F.bars(b, -12, -5, -6, [-7.4, -6.1]);
      for (const cx of [-10.3, -6.8]) {
        b.box('metal', cx - 0.6, 0, -9.5, 2.0, 0.45, 0.7, '#7a7f86', { solid: true });
        F.toilet(b, cx + 1.0, -9.5, 0);
      }
      F.bench(b, -11.4, -2.5, R90, 2);
      b.sign('КПЗ', -8.5, 2.6, -5.95, 0, 1.4, 0.4, '#333');
      // комната брифинга
      F.board(b, -1, -9.85, 0, 3.2, '#f4f4f0');
      b.box('emis', -1, 1.4, -9.84, 2.4, 0.9, 0.01, '#3a6ea8');
      b.box('wood', -3.6, 0, -8.6, 0.6, 1.1, 0.5, '#5a4030', { solid: true });
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) F.seat(b, -3.4 + c * 1.1, -6.6 + r * 1.5, Math.PI, '#2a3f6a');
      F.flag(b, 2.3, -9.3, ['#ffffff', '#1c3d8f', '#d03030']);
      // кабинет
      F.desk(b, 5.5, -8.2, Math.PI, 1.6, 0.8, '#d8c8b0'); F.pc(b, 5.5, -8.2, Math.PI); F.chair(b, 5.5, -9.1, 0);
      F.desk(b, 5.5, -3.4, 0, 1.6, 0.8, '#d8c8b0'); F.pc(b, 5.5, -3.4, 0); F.chair(b, 5.5, -2.6, Math.PI);
      b.box('metal', 7.5, 0, -6, 0.5, 1.4, 0.9, '#7c8590', { solid: true });
      b.box('metal', 7.5, 0, -7, 0.5, 1.4, 0.9, '#7c8590', { solid: true });
      F.plant(b, 3.5, -0.6);
      // оружейная и раздевалка
      F.gunRack(b, 11.85, -5.5, -R90, 3.6, 7);
      F.gunRack(b, 10, -9.85, 0, 3, 5);
      F.lockers(b, 8.4, -5.2, R90, 5, '#4a5a6e');
      F.counter(b, 10, -2.2, 0, 2.6, 0.6, 1.0, '#3a3f46', '#9aa0a6');
      b.pt(10, -3.2, 'Склад оружия', (inst, I) => I.factionOnly('police', () => G.weapons?.armory('police')), 1.3);
      b.pt(9.1, -6.4, 'Раздевалка', (inst, I) => I.factionOnly('police', () => G.factions.toggleDuty()), 1.2);
      b.light(0, 4, 1.1); b.light(-1, -5, 0.9);
    },
  },
  // ---------- Мэрия ----------
  cityhall: {
    H: 5, name: 'Мэрия', bounds: [-12, -9, 12, 8], bg: '#120e0a',
    mats: () => ({ floor: TX.marble('#e9e3d6', '#8f8576'), floor2: TX.wood('#7a4a2a', '#6a3e22'), wall: TX.plaster('#efe6d2', '#7a5230', '#4a3020'), wall2: TX.plaster('#5e2a2a', '#4a2e1e', '#2a1a10') }),
    build(b) {
      b.floor(-12, -9, 12, 8);
      b.floor(5, -9, 12, -2.5, 'floor2');
      b.ceil(-12, -9, 12, 8, '#f7efe0');
      b.room(-12, -9, 12, 8);
      b.exitDoor(0, 8);
      // стойки обслуживания со стеклом
      F.counter(b, -3.5, -2.5, 0, 17, 0.9, 1.05, '#6b4226', '#efe8d8');
      for (let i = 0; i < 4; i++) {
        const x = -10 + i * 4;
        b.box('glass', x + 1.5, 1.1, -2.6, 2.6, 1.2, 0.04, '#d8ecff');
        b.box('wood', x - 0.5, 1.1, -2.6, 0.1, 1.25, 0.12, '#4a2c18');
        b.sign('ОКНО ' + (i + 1), x + 1.5, 2.55, -2.62, 0, 1.2, 0.3, '#2c4a7a');
        F.chair(b, x + 1.5, -3.6, 0, '#3a2a1e');
        F.pc(b, x + 1.5, -2.95, 0, 1.1);
        F.seat(b, x + 1.5, -1.2, Math.PI, '#7a2a2a');
      }
      b.wall(5, -9, 5, -2.5, []);
      b.wall(5, -2.5, 12, -2.5, [[8.5, 1.4]], 'wall');
      b.npc(-6.5, -3.6, 0, 'gov'); b.npc(1.5, -3.6, 0, 'civ');
      for (let i = 0; i < 5; i++) b.box('metal', -11 + i * 1.2, 0, -8.6, 1.0, 1.9, 0.6, '#7d7262', { solid: true });
      F.board(b, -8, -8.9, 0, 3, '#e8e0c8');
      b.sign('МЭРИЯ ГОРОДА', -3.5, 3.7, -8.87, 0, 5, 0.9, '#8a6d1a');
      // колонны и ожидание
      for (const x of [-7, 7]) for (const z of [1.2, 5.2]) { b.cyl('wall', x, 0, z, 0.45, 0.45, 5, '#ffffff', 16, { solid: true }); b.box('wood', x, 0, z, 1.1, 0.3, 1.1, '#e0d6c0'); }
      for (const z of [2, 4]) { F.bench(b, -3.6, z, 0, 2.6); F.bench(b, 3.6, z, 0, 2.6); }
      F.rug(b, 0, 4, 2.6, 7.6, '#8a1c1c', '#d4af37');
      F.flag(b, -11.3, -1.6, ['#ffffff', '#1c3d8f', '#d03030']); F.flag(b, 4.4, -1.6, ['#ffffff', '#1c3d8f', '#d03030']);
      F.plantTall(b, -11.2, 7.2); F.plantTall(b, 11.2, 7.2); F.plantTall(b, 11.2, -1.6);
      for (const x of [-11.85]) F.picture(b, x, 1.6, 3, R90, 1.6, 1.1, '#6a8a5a');
      F.picture(b, 11.85, 1.6, 3, -R90, 1.6, 1.1, '#8a6a4a');
      F.chandelier(b, -5, 3); F.chandelier(b, 5, 3); F.chandelier(b, 0, -5.5);
      b.pt(-2, -1.4, 'Окно приёма граждан', 'svc', 1.7);
      // кабинет мэра
      F.rug(b, 8.5, -6, 5, 4, '#2a3f6a', '#c8a050');
      F.desk(b, 8.5, -7, 0, 2.4, 1.0, '#7a4a2a');
      F.chair(b, 8.5, -8, 0, '#3a1a10');
      F.pc(b, 8.0, -7, 0);
      F.bookcase(b, 11.6, -6.5, -R90, 2.2);
      F.flag(b, 6, -8.5, ['#ffffff', '#1c3d8f', '#d03030']);
      F.sofa(b, 6.0, -4.3, R90, 2, '#3a2418');
      F.picture(b, 8.5, 2.0, -8.88, 0, 1.4, 1.0, '#b0906a');
      b.sign('МЭР', 8.5, 3.3, -8.87, 0, 1.4, 0.4, '#4a2c18');
      b.pt(8.5, -5.6, 'Кабинет мэра', () => msgBox('Кабинет мэра', 'Секретарь: «Мэр сейчас на совещании. Запишитесь на приём в окне приёма граждан.»'), 1.2);
      b.light(0, 2.5, 1.2); b.light(-3, -6, 0.8);
    },
  },
  // ---------- Больница ----------
  hospital: {
    H: 3.3, name: 'Больница', bounds: [-11, -10, 11, 8], bg: '#0c1014',
    mats: () => ({ floor: TX.tiles('#eef2f4', '#dfe6ea'), floor2: TX.tiles('#cfe0e6', '#c2d6de'), wall: TX.plaster('#f4f7f8', '#8fc3d4', '#4f8a9e'), wall2: TX.plaster('#e6f0f2', null, '#7aa8b8') }),
    build(b) {
      b.floor(-11, 0, 11, 8);
      b.floor(-11, -10, 11, 0, 'floor2');
      b.ceil(-11, -10, 11, 8);
      b.room(-11, -10, 11, 8);
      b.wall(-11, 0, 11, 0, [[-5, 1.8], [6, 1.8]]);
      b.wall(1, -10, 1, 0, [], 'wall2');
      b.exitDoor(0, 8, true);
      // регистратура
      F.counter(b, -4, 3, 0, 4, 0.8, 1.1, '#f1f3f5', '#4f8a9e');
      F.counter(b, -6.4, 2.2, R90, 2, 0.8, 1.1, '#f1f3f5', '#4f8a9e');
      F.pc(b, -4.5, 2.9, Math.PI, 1.15); F.chair(b, -4.5, 1.8, 0, '#4f8a9e');
      b.npc(-3.5, 1.9, 0, 'medic');
      b.sign('РЕГИСТРАТУРА', -4, 2.5, 0.13, 0, 3, 0.6, '#c92a2a');
      b.box('emis', 4.5, 2.05, 0.12, 0.9, 0.3, 0.01, '#ff3b3b'); b.box('emis', 4.5, 1.75, 0.12, 0.3, 0.9, 0.01, '#ff3b3b');
      for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) F.seat(b, 3.5 + c * 0.7, 3.4 + r * 1.6, Math.PI, '#4f8a9e');
      F.plant(b, 10.3, 7.3); F.plant(b, -10.3, 7.3); F.plant(b, 10.3, 0.8);
      b.box('metal', 9.9, 0, 3, 0.8, 1.8, 0.7, '#e0e6ea', { solid: true });
      b.box('emis', 9.5, 0.6, 3, 0.02, 1.0, 0.6, '#9fe0ff');
      b.pt(-4, 4.1, 'Регистратура', 'svc', 1.6);
      // палата
      for (let i = 0; i < 4; i++) {
        const x = -9.5 + i * 2.6;
        F.hbed(b, x, -8.6, 0);
        b.box('metal', x - 1.25, 2.6, -8.6, 0.04, 0.04, 2.6, '#bbb');
        b.box('furn', x - 1.25, 0.25, -8.6, 0.03, 2.3, 2.4, '#bfe0d8');
      }
      F.board(b, -5, -0.15, Math.PI, 2, '#ffffff');
      b.pt(-6.9, -6.4, 'Лечь на койку (лечение)', () => G.gp.heal(), 1.3);
      // процедурная / раздевалка медиков
      b.box('metal', 6, 0, -6.5, 0.9, 0.9, 2.1, '#cdd5db', { solid: true });
      b.box('furn', 6, 0.9, -6.5, 0.8, 0.08, 2.0, '#9fd0e0');
      b.cyl('metal', 6, 2.5, -6.5, 0.4, 0.5, 0.25, '#e6e6e6', 12);
      b.box('emis', 6, 2.48, -6.5, 0.6, 0.02, 0.6, '#ffffff');
      b.cyl('metal', 6, 2.75, -6.5, 0.03, 0.03, 0.55, '#999', 6);
      F.lockers(b, 10.6, -5, -R90, 6, '#7aa8b8');
      F.sink(b, 2, -9.65, 0); F.sink(b, 3, -9.65, 0);
      b.box('metal', 8.5, 0, -9.6, 2.2, 1.9, 0.5, '#e8ecef', { solid: true });
      b.box('glass', 8.5, 0.1, -9.33, 2.1, 1.7, 0.02, '#dff');
      b.pt(9.6, -3.6, 'Раздевалка медиков', (inst, I) => I.factionOnly('medic', () => G.factions.toggleDuty()), 1.2);
      for (const [x, z] of [[-4, 4], [4, 4], [-5, -5], [6, -5], [0, 6.5]]) b.lamp(x, z);
      b.light(0, 4, 1.1); b.light(-2, -5.5, 0.9);
    },
  },
  // ---------- Банк ----------
  bank: {
    H: 4.2, name: 'Банк', bounds: [-10, -9, 10, 8], bg: '#0a0c0a',
    mats: () => ({ floor: TX.marble('#d9d2c2', '#6b6252'), floor2: TX.tiles('#3a3e44', '#2e3238'), wall: TX.plaster('#e8e0cc', '#2d4a36', '#1c2e22'), wall2: TX.concrete('#8a8e94') }),
    build(b) {
      b.floor(-10, -1, 10, 8);
      b.floor(-10, -9, 10, -1, 'floor2');
      b.ceil(-10, -9, 10, 8, '#f6efe0');
      b.room(-10, -9, 10, 8);
      b.exitDoor(0, 8, true);
      F.counter(b, -2, -1, 0, 16, 0.9, 1.05, '#2d4a36', '#e9e1cf');
      b.box('glass', -2, 1.1, -1.15, 16, 1.6, 0.05, '#cfe6ff');
      for (let i = 0; i < 4; i++) {
        const x = -8 + i * 4;
        b.box('metal', x - 2, 1.1, -1.15, 0.08, 1.65, 0.1, '#c8a85a');
        b.sign('КАССА ' + (i + 1), x, 3.0, -1.2, 0, 1.1, 0.3, '#1a5a32');
        F.pc(b, x, -1.6, 0, 1.1);
        F.chair(b, x, -2.3, 0, '#1c2e22');
      }
      b.box('metal', 6.05, 1.1, -1.15, 0.08, 1.65, 0.1, '#c8a85a');
      b.wall(6, -9, 6, -1, []);
      b.npc(-6, -2.4, 0, 'civ'); b.npc(2, -2.4, 0, 'civ');
      // хранилище
      const vx = -3, vz = -8.85;
      b.cyl('metal', vx, 1.6, vz + 0.12, 1.45, 1.45, 0.3, '#9aa0a8', 28, { rx: R90 });
      b.cyl('metal', vx, 1.6, vz + 0.28, 1.15, 1.15, 0.08, '#b8bec6', 28, { rx: R90 });
      b.cyl('metal', vx, 1.6, vz + 0.36, 0.22, 0.22, 0.12, '#d4b060', 12, { rx: R90 });
      for (let i = 0; i < 3; i++) b.box('metal', vx, 1.58, vz + 0.42, 1.3, 0.06, 0.06, '#d4b060', { rz: i * Math.PI / 3 });
      b.box('metal', vx, 0, vz + 0.1, 3.4, 0.1, 0.3, '#555');
      b.sign('ХРАНИЛИЩЕ', vx, 3.55, vz + 0.04, 0, 2.2, 0.45, '#222', '#d4b060');
      b.box('metal', 3, 0, -8.6, 2.4, 1.0, 0.7, '#2e3238', { solid: true });
      F.crate(b, 4, -6.5, 0.6);
      // зал
      F.sofa(b, -8.8, 4, R90, 2.4, '#3a2418'); F.sofa(b, 8.8, 4, -R90, 2.4, '#3a2418');
      F.table(b, -7.6, 4, 0, 0.7, 1.2, 0.45, '#2a1a10');
      F.rug(b, 0, 4.5, 3, 6, '#1c3a2a', '#c8a050');
      F.plantTall(b, -9.2, 7.2); F.plantTall(b, 9.2, 7.2);
      // банкомат
      b.box('metal', 8, 0, 0.3, 0.8, 1.75, 0.6, '#3a3f46', { solid: true });
      b.box('emis', 8, 1.15, 0.61, 0.5, 0.35, 0.01, '#3ddc84');
      b.box('emis', 8, 1.6, 0.61, 0.7, 0.12, 0.01, '#3ddc84');
      b.pt(8, 1.3, 'Банкомат', () => G.gp.bank(true), 1.1);
      b.sign('БАНК ВЕКСОР', 7.5, 3.3, -0.88, 0, 3, 0.6, '#1a7a3a');
      F.chandelier(b, -4, 3.5); F.chandelier(b, 4, 3.5);
      for (const [x, z] of [[-6, -5], [2, -5]]) b.lamp(x, z);
      b.pt(-2, 0.1, 'Касса банка', 'svc', 1.7);
      b.light(0, 3.5, 1.2); b.light(-2, -5, 0.7);
    },
  },
  // ---------- Магазин 24/7 + бутик одежды ----------
  school: {
    H: 3.4, name: 'Автошкола', bounds: [-7, -6, 7, 6],
    build(b) {
      b.floor(-7, -6, 7, 6); b.ceil(-7, -6, 7, 6);
      b.room(-7, -6, 7, 6); b.exitDoor(0, 6, true);
      b.sign('АВТОШКОЛА   /   КАТЕГОРИЯ B', 0, 2.5, -5.85, 0, 6, 0.75, '#10475a');
      F.counter(b, 0, -3.4, 0, 4, 0.8, 1, '#164854', '#e5bc84');
      b.npc(0, -4.5, 0, 'civ');
      b.pt(0, -2.1, 'Сдать экзамен', 'svc', 1.6);
      for (const x of [-3.6, 3.6]) {
        for (const z of [-0.5, 1.8]) {
          F.desk(b, x, z, 0, 2.4);
          F.chair(b, x, z + 0.8, Math.PI);
        }
        F.plantTall(b, x * 1.6, -4.8);
      }
      b.light(0, -3); b.light(0, 2);
    },
  },
  casino: {
    H: 3.8, name: 'Золотая фишка', bounds: [-8, -7, 8, 7],
    mats: () => ({ floor: TX.carpet('#501d32', '#7b3643'), wall: TX.plaster('#342034', '#c79c50', '#241623') }),
    build(b) {
      b.floor(-8, -7, 8, 7); b.ceil(-8, -7, 8, 7);
      b.room(-8, -7, 8, 7); b.exitDoor(0, 7);
      b.sign('ЗОЛОТАЯ ФИШКА', 0, 2.65, -6.85, 0, 6, 1, '#321627', '#ffdd85');
      for (const x of [-3.4, 3.4]) {
        b.cyl('wood', x, 0, -2, 0.6, 0.8, 0.9, '#48261c', 16);
        b.cyl('metal', x, 0.9, -2, 1.65, 1.65, 0.12, '#d7a755', 32);
        b.cyl('furn', x, 1.02, -2, 1.56, 1.56, 0.04, '#136349', 32);
        b.solid(x, -2, 3.2, 3.2);
        b.npc(x, -4.2, 0, 'civ');
        b.pt(x, 0.6, 'Выбрать игру', 'svc', 1.6);
        F.sofa(b, x, 5.6, Math.PI, 3, '#9b3547');
        F.plantTall(b, x * 2, 5.4);
        b.light(x, -2);
      }
      b.light(0, 4);
    },
  },
  shop: {
    H: 3.2, name: 'Магазин 24/7', bounds: [-8, -6, 15, 6], bg: '#0b0b0d',
    mats: () => ({ floor: TX.tiles('#efefea', '#d9d9d2'), floor2: TX.wood('#c89a6a', '#b48858'), wall: TX.plaster('#f2f0ea', '#c0392b', '#7a1f17'), wall2: TX.plaster('#f3e8ec', null, '#c8a0b0') }),
    build(b) {
      b.floor(-8, -6, 6, 6);
      b.floor(6, -6, 15, 6, 'floor2');
      b.ceil(-8, -6, 15, 6);
      b.room(-8, -6, 15, 6);
      b.wall(6, -6, 6, 6, [[0.5, 2.2]]);
      b.exitDoor(0, 6, true);
      // стеллажи
      for (const z of [-2.6, 0.4]) { F.shelf(b, -4.2, z - 0.23, Math.PI, 3.6, 1.7); F.shelf(b, -4.2, z + 0.23, 0, 3.6, 1.7); }
      F.shelf(b, -7.7, 2.5, R90, 3.6, 1.9);
      for (let i = 0; i < 4; i++) F.fridge(b, -6.6 + i * 1.7, -5.55, 0, 1.6);
      F.shelf(b, 1.2, -5.7, 0, 2.2, 1.8);
      F.shelf(b, 3.6, -5.7, 0, 2.2, 1.8, 0.45, ['#e64980', '#fab005', '#74c0fc', '#ffffff']);
      // касса
      F.counter(b, 3.6, 2.4, R90, 2.8, 0.75, 1.0, '#c0392b', '#e9ecef');
      b.box('furn', 3.5, 1.05, 1.6, 0.4, 0.12, 0.35, '#222'); b.box('emis', 3.5, 1.17, 1.6, 0.3, 0.16, 0.02, '#3ddc84');
      F.shelf(b, 5.6, 2.4, -R90, 2.2, 1.6, 0.4, ['#495057', '#fab005', '#e03131', '#f8f9fa']);
      b.npc(4.6, 2.2, -R90, 'civ');
      b.sign('24/7', 0, 2.6, -5.85, 0, 1.6, 0.6, '#c0392b');
      b.pt(2.5, 2.4, 'Касса магазина', 'svc', 1.5);
      for (const [x, z] of [[-4, -1], [0, -1], [-4, 3], [1, 3], [-4, -4.5]]) b.lamp(x, z, 2.2, 0.35, '#ffffff');
      // бутик одежды
      F.clothesRack(b, 9, -3.5, 0, 2.4); F.clothesRack(b, 9, -0.8, 0, 2.4, ['#212529', '#495057', '#868e96', '#f8f9fa']);
      F.clothesRack(b, 12.8, 3.2, R90, 2);
      for (const x of [8, 10, 12]) b.box('metal', x, 1.2, -5.95, 0.7, 1.6, 0.04, '#e8eef2');
      for (const x of [8, 10, 12]) b.box('wood', x, 1.15, -5.96, 0.8, 1.7, 0.02, '#c8a050');
      // примерочные
      for (const z of [-4.6, -2.6]) {
        b.box('wood', 14.0, 0, z - 0.95, 1.9, 2.3, 0.08, '#e0d0c0', { solid: true });
        b.box('furn', 13.06, 0.25, z, 0.04, 2.05, 1.8, z < -3 ? '#8a1c3a' : '#2a3f6a');
        b.cyl('metal', 13.06, 2.32, z, 0.02, 0.02, 1.9, '#c8a050', 5, { rx: R90 });
      }
      b.box('wood', 14.0, 0, -1.65, 1.9, 2.3, 0.08, '#e0d0c0', { solid: true });
      F.mannequin(b, 7.4, 4.6, '#c2255c'); F.mannequin(b, 8.6, 4.8, '#1971c2');
      F.table(b, 10.5, 2.6, 0, 1.4, 0.8, 0.8, '#f3efe8');
      for (let i = 0; i < 4; i++) b.box('furn', 10 + i * 0.32, 0.8, 2.6, 0.28, 0.06 + i * 0.01, 0.34, ['#e64980', '#228be6', '#fab005', '#212529'][i]);
      F.plant(b, 14.3, 5.3);
      b.sign('ОДЕЖДА', 10.5, 2.55, -5.9, 0, 2, 0.5, '#c2255c');
      b.pt(10.5, 1.4, 'Магазин одежды', () => G.gp.clothes(), 1.5);
      for (const [x, z] of [[9, -2], [11, 2.5]]) b.lamp(x, z, 1.6, 0.6, '#fff0e0');
      b.light(-1.5, 0, 1.1); b.light(10.5, 0, 0.9);
    },
  },
  // ---------- Оружейный «Калибр» ----------
  gunshop: {
    H: 3.2, name: 'Оружейный магазин «Калибр»', bounds: [-6, -5, 6, 5], bg: '#0b0a09',
    mats: () => ({ floor: TX.concrete('#5d5a55'), wall: TX.brick('#7a3d2a', '#3a2a22'), wall2: TX.plaster('#3a3d42', '#24272b', '#111') }),
    build(b) {
      b.floor(-6, -5, 6, 5);
      b.ceil(-6, -5, 6, 5, '#b8b4aa');
      b.room(-6, -5, 6, 5);
      b.exitDoor(0, 5);
      // витрина-прилавок
      F.counter(b, 0, -1.2, 0, 8.6, 0.8, 0.95, '#2a2b2e', '#2a2b2e');
      b.box('glass', 0, 0.98, -1.2, 8.6, 0.25, 0.8, '#e6f4ff');
      for (let i = 0; i < 9; i++) b.box('metal', -3.8 + i * 0.95, 0.99, -1.2, 0.45, 0.04, 0.16, '#1a1a1a');
      F.counter(b, -4.9, -3, R90, 2.8, 0.7, 0.95, '#2a2b2e', '#2a2b2e');
      b.npc(0.5, -2.4, 0, 'civ');
      F.gunRack(b, -2.2, -4.85, 0, 3.4, 7); F.gunRack(b, 2.2, -4.85, 0, 3.4, 7);
      b.sign('КАЛИБР', 0, 2.65, -4.83, 0, 2.4, 0.55, '#e8590c');
      for (const zz of [-2.6, 0.2, 2.6]) F.shelf(b, 5.65, zz, -R90, 2.0, 1.8, 0.45, ['#6b5a2a', '#2f3b2a', '#8a6a2a', '#4a4a4a']);
      F.crate(b, -5.2, 3.9, 0.8); F.crate(b, -5.2, 2.9, 0.6, 0.4);
      // мишени
      for (const z of [1.2, 3]) { b.box('furn', -5.88, 0.9, z, 0.02, 1.2, 0.8, '#f1ece0'); b.cyl('emis', -5.86, 1.5, z, 0.25, 0.25, 0.01, '#c92a2a', 16, { rz: R90 }); b.cyl('emis', -5.85, 1.5, z, 0.12, 0.12, 0.01, '#f1ece0', 16, { rz: R90 }); }
      F.rug(b, 0, 2.2, 3, 2.6, '#3a2a1e', '#7a5a3a');
      for (const x of [-3, 0, 3]) b.lamp(x, -1.2, 1.6, 0.3, '#fff4e0');
      b.lamp(0, 2.5, 1.2, 0.5);
      b.pt(0, -0.1, 'Прилавок «Калибр»', 'svc', 1.6);
      b.light(0, 0.5, 1.0);
    },
  },
  // ---------- Автосалон ----------
  dealer: {
    H: 5.5, name: 'Автосалон', bounds: [-14, -10, 14, 8], bg: '#0b0c0e',
    mats: () => ({ floor: TX.tiles('#e9eaec', '#dcdee1', 'rgba(0,0,0,0.12)'), wall: TX.plaster('#f4f5f6', '#2a2d33', '#111'), wall2: TX.plaster('#1d2027', null, '#000') }),
    floorRough: 0.18,
    build(b) {
      b.floor(-14, -10, 14, 8);
      b.ceil(-14, -10, 14, 8, '#ffffff');
      b.room(-14, -10, 14, 8);
      b.wall(-14, -9.8, 14, -9.8, [], 'wall2');
      b.exitDoor(0, 8, true);
      // «окна» с видом на город (светящиеся панели)
      for (const x of [-9, -4.5, 4.5, 9]) b.box('emis', x, 0.4, 7.86, 3.6, 3.6, 0.02, '#9cc4e4');
      // настоящие модели машин дорогие по вызовам отрисовки — на витрине две
      const cars = [['sport', '#d00000', -6, -5, 0.6], ['lux', '#1b1b1b', 6, -5, -0.6]];
      for (const [m, c, x, z, ry] of cars) {
        b.cyl('gloss', x, 0, z, 3, 3, 0.12, '#cfd3d8', 32);
        b.cyl('emis', x, 0.02, z, 3.05, 3.05, 0.04, '#6ab0ff', 32);
        b.solid(x, z, 4.6, 4.6);
        b.objs.push({ car: m, color: c, x, z, ry });
      }
      // стойка продаж
      F.desk(b, 6, 2.6, Math.PI, 2.2, 0.9, '#2a2d33'); F.pc(b, 6, 2.6, Math.PI); F.chair(b, 6, 1.6, 0);
      F.chair(b, 5.4, 3.7, Math.PI, '#d00000'); F.chair(b, 6.6, 3.7, Math.PI, '#d00000');
      b.npc(6.4, 1.7, 0, 'civ');
      F.sofa(b, 12.8, 3, -R90, 2.6, '#222'); F.table(b, 11.6, 3, 0, 0.8, 1.4, 0.42, '#111');
      F.plantTall(b, 13.2, 7.2); F.plantTall(b, -13.2, 7.2); F.plantTall(b, 13.2, -9);
      b.sign('АВТОСАЛОН', 0, 4.1, -9.66, 0, 6, 1.0, '#111', '#ffffff');
      for (let i = 0; i < 5; i++) b.lamp(-10 + i * 5, -4, 3, 0.25, '#ffffff');
      for (let i = 0; i < 3; i++) b.lamp(-6 + i * 6, 3.5, 3, 0.25, '#ffffff');
      b.pt(6, 3.9, 'Менеджер автосалона', 'svc', 1.6);
      b.light(0, -4, 1.4); b.light(2, 4, 1.0);
    },
  },
  // ---------- Дом игрока ----------
  house: {
    H: 3, name: 'Дом', bounds: [-8, -6, 8, 6], bg: '#0d0b09',
    mats: () => ({ floor: TX.wood('#a8784a', '#93683e'), floor2: TX.tiles('#e8e4dc', '#d0c8b8'), wall: TX.plaster('#efe4d0', '#b89a78', '#7a5a3a'), wall2: TX.plaster('#d8e4ec', null, '#8aa0b0') }),
    build(b) {
      b.floor(-8, -6, 2, 6);
      b.floor(2, -6, 8, 6, 'floor2');
      b.ceil(-8, -6, 8, 6, '#fffaf0');
      b.room(-8, -6, 8, 6);
      b.wall(-8, -1, 8, -1, [[-3, 1.2], [5, 1.1]]);
      b.wall(2, -6, 2, -1, [], 'wall2');
      b.exitDoor(0, 6);
      // гостиная
      F.rug(b, -3.5, 2.5, 3.6, 2.6, '#7a2e2e', '#d8c8a0');
      F.sofa(b, -3.5, 4.6, Math.PI, 2.6, '#4a5a6a');
      F.table(b, -3.5, 2.6, 0, 1.3, 0.7, 0.42, '#5a3a22');
      b.box('wood', -3.5, 0, -0.6, 2.2, 0.5, 0.45, '#3a2a1e', { solid: true });
      F.tv(b, -3.5, -0.82, 0, 1.7, 1.0);
      F.sofa(b, -7.2, 2.4, R90, 1.4, '#6a4a3a');
      F.bookcase(b, -7.75, 5, R90, 1.4);
      F.plant(b, -0.6, 5.3);
      F.picture(b, -7.87, 1.5, 0.5, R90, 1.0, 0.7, '#7aa0c8');
      b.box('emis', -6.6, 0, 0, 0.05, 0.05, 0.05, '#000');
      b.cyl('metal', -0.8, 0, 0, 0.15, 0.2, 0.04, '#333', 8); b.cyl('metal', -0.8, 0.04, 0, 0.02, 0.02, 1.5, '#333', 6); b.cyl('emis', -0.8, 1.5, 0, 0.18, 0.25, 0.3, '#ffe8b8', 12);
      // кухня
      F.kitchen(b, 7.65, 2.5, -R90, 4.6);
      b.box('metal', 7.55, 0, -0.35, 0.8, 2.0, 0.7, '#e8ecef', { solid: true });
      b.box('metal', 7.1, 0.9, 1.5, 0.02, 0.02, 0.5, '#111');
      for (let i = 0; i < 4; i++) b.cyl('furn', 7.55, 0.93, 3.0 + (i % 2) * 0.35 - 0.2, 0.1, 0.1, 0.01, '#111', 12);
      F.table(b, 4, 3, 0, 1.4, 0.9, 0.76, '#f3efe8');
      F.seat(b, 4, 2.2, 0, '#7a5a3a'); F.seat(b, 4, 3.8, Math.PI, '#7a5a3a');
      // спальня
      F.bed(b, -5.5, -4.6, 0, '#3b5b8a', 1.8, 2.1);
      for (const k of [-1, 1]) { b.box('wood', -5.5 + k * 1.3, 0, -5.6, 0.5, 0.5, 0.45, '#5a3a22', { solid: true }); b.cyl('emis', -5.5 + k * 1.3, 0.5, -5.6, 0.12, 0.15, 0.25, '#ffe2a8', 10); }
      b.box('wood', -0.4, 0, -5.6, 1.6, 2.2, 0.65, '#6e4a2e', { solid: true });
      b.box('metal', -0.4, 1.0, -5.27, 0.02, 0.3, 0.02, '#ccc');
      F.rug(b, -4.5, -2.4, 3, 1.6, '#4a6a5a', '#e0d8c0');
      F.picture(b, -5.5, 1.7, -5.88, 0, 1.2, 0.7, '#c8906a');
      b.pt(-3.8, -3.6, 'Дом: меню', 'svc', 1.4);
      b.pt(-0.4, -4.5, 'Шкаф: вещи', () => G.bag.open('all', 'home'), 1.2);
      // ванная
      b.box('gloss', 6.7, 0, -4.9, 1.6, 0.6, 0.85, '#ffffff', { solid: true });
      b.box('emis', 6.7, 0.5, -4.9, 1.4, 0.05, 0.65, '#bfe6ff');
      F.toilet(b, 3, -5.55, 0); F.sink(b, 4.3, -5.7, 0);
      b.lamp(-3.5, 2.5, 0.8, 0.8); b.lamp(5, 2.5, 0.8, 0.8); b.lamp(-4, -3.5, 0.8, 0.8); b.lamp(5, -3.5, 0.6, 0.6);
      b.light(-2, 2.5, 0.9); b.light(-4, -3.5, 0.7);
    },
  },
};

// ---------- Штабы организаций (общий кабинет с темой) ----------
function officeDef(o) {
  return {
    H: 3.4, name: o.name, bounds: [-10, -8, 10, 8], bg: '#0b0c10',
    mats: () => ({ floor: o.floor, floor2: o.floor2, wall: o.wall, wall2: o.wall2 }),
    build(b) {
      b.floor(-10, -8, 10, 8);
      b.floor(-10, -8, -2, -1, 'floor2');
      b.ceil(-10, -8, 10, 8);
      b.room(-10, -8, 10, 8);
      b.exitDoor(0, 8, true);
      // переговорная за стеклом
      b.box('glass', -6, 0, -1, 8, 3.4, 0.05, '#cfe6ff'); b.solid(-6.5, -1, 7, 0.1);
      b.box('glass', -2, 0, -4.5, 0.05, 3.4, 7, '#cfe6ff'); b.solid(-2, -4.5, 0.1, 7);
      F.table(b, -6, -4.6, 0, 4, 1.4, 0.76, o.table);
      for (let i = 0; i < 4; i++) { F.chair(b, -7.5 + i, -5.7, 0, o.chair); F.chair(b, -7.5 + i, -3.5, Math.PI, o.chair); }
      F.tv(b, -9.9, -4.6, R90, 2.2, 1.1, o.screen);
      // рабочие места
      for (const x of [1.5, 4.5, 7.5]) for (const z of [-6.5, -3.5]) { F.desk(b, x, z, 0, 1.6, 0.8, o.desk); F.pc(b, x, z, 0); F.chair(b, x, z + 0.85, Math.PI, o.chair); }
      // ресепшен
      F.counter(b, 0, 2.6, 0, 3.6, 0.8, 1.05, o.accent, '#e9ecef');
      F.pc(b, 0.5, 2.5, Math.PI, 1.1); F.chair(b, 0.5, 1.6, 0, o.chair);
      b.npc(-0.6, 1.7, 0, o.skin);
      b.sign(o.sign, 0, 2.45, -7.86, 0, 4, 0.8, o.accent);
      F.flag(b, -3, 1, o.flag); F.flag(b, 3, 1, o.flag);
      F.sofa(b, -8.9, 4.5, R90, 2.4, o.sofa); F.sofa(b, 8.9, 4.5, -R90, 2.4, o.sofa);
      F.plantTall(b, -9.3, 7.3); F.plantTall(b, 9.3, 7.3); F.plantTall(b, 9.3, 0.5);
      F.rug(b, 0, 5.2, 2.6, 4.4, o.accent, '#c8b070');
      if (o.extra) o.extra(b);
      for (const [x, z] of [[-6, -4.5], [3, -5], [6, -5], [0, 3.5], [-6, 4], [6, 4]]) b.lamp(x, z);
      b.pt(0, 3.75, o.label, 'svc', 1.6);
      b.light(0, 3.5, 1.1); b.light(3, -4.5, 0.9);
    },
  };
}
DEFS.fbi = officeDef({
  name: 'Штаб ФБР', sign: 'ФБР', label: 'ФБР: дежурный агент', skin: 'fbi', accent: '#0b1b3a', table: '#2a2d33', desk: '#3a3f46', chair: '#15171c', sofa: '#1d2433', screen: '#2a5aa8',
  floor: TX.carpet('#1d2433', '#2a3346'), floor2: TX.carpet('#2a2d33', '#3a3f46'), wall: TX.plaster('#c8ccd2', '#1d2433', '#0b1b3a'), wall2: TX.plaster('#aab0b8', null, '#333'), flag: ['#ffffff', '#0b1b3a', '#ffd43b'],
  extra(b) { F.board(b, 9.85, -5, -R90, 3, '#e8eef4'); for (let i = 0; i < 6; i++) b.box('furn', 9.82, 1.3 + (i % 2) * 0.4, -6.2 + i * 0.45, 0.02, 0.3, 0.22, '#c8a050'); },
});
DEFS.gov = officeDef({
  name: 'Правительство штата', sign: 'ПРАВИТЕЛЬСТВО', label: 'Приёмная правительства', skin: 'gov', accent: '#6b4a10', table: '#5a3a22', desk: '#7a4a2a', chair: '#3a1a10', sofa: '#4a2418', screen: '#c8a050',
  floor: TX.wood('#7a4a2a', '#6a3e22'), floor2: TX.carpet('#5a1c1c', '#6a2a2a'), wall: TX.plaster('#efe6d2', '#6b4226', '#3a2414'), wall2: TX.plaster('#e0d6c0', null, '#5a4030'), flag: ['#ffffff', '#1c3d8f', '#d03030'],
  extra(b) { F.bookcase(b, 9.75, -5, -R90, 2); F.bookcase(b, 9.75, -2.6, -R90, 2); F.chandelier(b, 0, 5); },
});
DEFS.news = officeDef({
  name: 'Редакция СМИ', sign: 'VEXORIUM NEWS', label: 'Редакция: стойка', skin: 'news', accent: '#7a1fa2', table: '#222', desk: '#f1f3f5', chair: '#7a1fa2', sofa: '#3a2a4a', screen: '#cc5de8',
  floor: TX.concrete('#6a6a6e'), floor2: TX.carpet('#2a2238', '#3a2f4e'), wall: TX.plaster('#2a2a30', '#7a1fa2', '#cc5de8'), wall2: TX.plaster('#e8e8ec', null, '#333'), flag: ['#cc5de8', '#ffffff', '#cc5de8'],
  extra(b) {
    // студия: камера, прожекторы, «В ЭФИРЕ»
    b.sign('В ЭФИРЕ', 6, 3.0, -0.2, Math.PI, 1.6, 0.4, '#e03131');
    for (const [x, z] of [[8, 0.8], [4.5, 0.8]]) { b.cyl('metal', x, 0, z, 0.3, 0.3, 0.04, '#222', 6); b.cyl('metal', x, 0, z, 0.03, 0.03, 1.4, '#333', 6); b.box('gloss', x, 1.4, z, 0.35, 0.35, 0.6, '#1a1a1a'); }
  },
});
DEFS.army = officeDef({
  name: 'Воинская часть', sign: 'ВОИНСКАЯ ЧАСТЬ', label: 'Дежурный по части', skin: 'army', accent: '#3d4a22', table: '#4b5a32', desk: '#5a6a3a', chair: '#2a3018', sofa: '#3d4a22', screen: '#82c91e',
  floor: TX.concrete('#6a6e5e'), floor2: TX.concrete('#5a5e4e'), wall: TX.plaster('#b8bca0', '#4b5a32', '#2a3018'), wall2: TX.plaster('#a8ac90', null, '#2a3018'), flag: ['#ffffff', '#82c91e', '#2a3018'],
  extra(b) {
    F.gunRack(b, 9.85, -5, -R90, 3, 6);
    F.crate(b, 9.2, -1.5, 0.9); F.crate(b, 9.2, -0.5, 0.7, 0.3);
  },
});
DEFS.fire = officeDef({
  name: 'Пожарная часть', sign: 'ПОЖАРНАЯ ЧАСТЬ', label: 'Диспетчер пожарной части', skin: 'fire', accent: '#a51111', table: '#3a3a3a', desk: '#d8d8d8', chair: '#a51111', sofa: '#5a1a1a', screen: '#ff6b6b',
  floor: TX.concrete('#7a7672'), floor2: TX.tiles('#c8c8c8', '#b0b0b0'), wall: TX.brick('#9a3a2a', '#5a3a30'), wall2: TX.plaster('#e8e0d8', null, '#a51111'), flag: ['#ffffff', '#a51111', '#ffffff'],
  extra(b) {
    F.lockers(b, 9.6, -5, -R90, 6, '#a51111');
    for (let i = 0; i < 6; i++) b.ball('gloss', 9.25, 2.1, -6.3 + i * 0.52, 0.16, '#ffd43b', 1, 0.7);
    b.cyl('metal', 7.5, 0, 0.4, 0.06, 0.06, 3.4, '#d8d8d8', 8);
    b.cyl('furn', -9.6, 1.0, 1.6, 0.5, 0.5, 0.3, '#a51111', 16, { rz: R90 });
  },
});

// ---------- Штабы банд и мафии ----------
function gangDef(col, name, label, skin) {
  return {
    H: 3.2, name, bounds: [-9, -7, 9, 7], bg: '#0a0908',
    mats: () => ({ floor: TX.concrete('#5a5550'), floor2: TX.carpet('#3a3028', '#4a3e32'), wall: TX.brick('#7a4a36', '#3a2e28'), wall2: TX.plaster('#4a4642', null, '#222'), deco: TX.graffiti(col) }),
    build(b) {
      b.floor(-9, -7, 9, 7);
      b.ceil(-9, -7, 9, 7, '#8a8680');
      b.room(-9, -7, 9, 7);
      b.exitDoor(0, 7);
      // граффити
      const gm = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.5), null);
      gm.position.set(-3.5, 1.7, -6.87); b.objs.push(Object.assign(gm, { deco: true }));
      F.sofa(b, -4.5, -4.5, 0, 2.6, '#5a3a2a'); F.sofa(b, -7.9, -2, R90, 2, '#3a2a22');
      F.rug(b, -4.5, -2.6, 3.2, 2.4, col, '#222');
      F.table(b, -4.5, -2.6, 0, 1.2, 0.7, 0.42, '#3a2a1e');
      b.box('wood', -4.5, 0, 0.4, 2, 0.5, 0.45, '#2a1e16', { solid: true });
      F.tv(b, -4.5, 0.2, Math.PI, 1.5, 0.95, '#4a6a3a');
      // бильярд
      b.box('wood', 4.2, 0, -3.4, 2.4, 0.78, 1.4, '#4a2a16', { solid: true });
      b.box('furn', 4.2, 0.78, -3.4, 2.2, 0.03, 1.2, '#1f6b3a');
      for (let i = 0; i < 6; i++) b.ball('gloss', 3.6 + (i % 3) * 0.12, 0.85, -3.5 + Math.floor(i / 3) * 0.12, 0.04, ['#ffd43b', '#e03131', '#1971c2', '#111', '#f08c00', '#fff'][i], 0);
      b.box('emis', 4.2, 2.6, -3.4, 1.6, 0.06, 0.35, '#ffe8b8');
      // ящики, бочка, матрас
      F.crate(b, 8.2, -6.2, 0.9); F.crate(b, 7.2, -6.3, 0.7, 0.4); F.crate(b, 8.2, -5.2, 0.6, 0.2);
      b.cyl('metal', 8.2, 0, 2, 0.32, 0.32, 0.9, '#4a3a2a', 12, { solid: true });
      b.box('furn', 6.5, 0, 4.8, 2, 0.22, 1.4, '#7a7060', { solid: true });
      // стол главаря
      F.table(b, 3.5, 2.6, 0, 1.8, 0.9, 0.78, '#3a2a1e');
      F.chair(b, 3.5, 1.7, 0, '#222');
      for (let i = 0; i < 4; i++) b.box('emis', 3 + i * 0.25, 0.78, 2.6, 0.2, 0.02, 0.1, '#51cf66');
      b.box('furn', -8.86, 1.0, 4, 0.02, 1.2, 1.8, col);
      b.npc(2.6, 1.6, Math.PI * 0.8, skin); b.npc(-6.5, -2.8, R90, skin);
      for (const [x, z] of [[-4.5, -2.5], [4, 2.5], [0, 5]]) b.lamp(x, z, 0.9, 0.5, '#ffd8a0');
      b.pt(3.5, 3.6, label, 'svc', 1.5);
      b.light(-2, -2, 0.8); b.light(3, 3, 0.8);
    },
  };
}
DEFS.gang_north = gangDef('#40c057', 'Штаб «Северных»', 'Штаб банды', 'gang_north');
DEFS.gang_south = gangDef('#be4bdb', 'Штаб «Южных»', 'Штаб банды', 'gang_south');
DEFS.gang_east = gangDef('#339af0', 'Штаб «Восточных»', 'Штаб банды', 'gang_east');
DEFS.mafia = {
  H: 4, name: 'Особняк семьи', bounds: [-10, -8, 10, 8], bg: '#0a0706',
  mats: () => ({ floor: TX.wood('#5a3420', '#4a2a18'), floor2: TX.marble('#8a7466', '#e0d0c0'), wall: TX.plaster('#5a1e1e', '#3a2416', '#c8a050'), wall2: TX.plaster('#3a2416', null, '#c8a050') }),
  build(b) {
    b.floor(-10, -8, 10, 8);
    b.floor(-10, 2, 10, 8, 'floor2');
    b.ceil(-10, -8, 10, 8, '#e8dcc0');
    b.room(-10, -8, 10, 8);
    b.exitDoor(0, 8);
    F.chandelier(b, 0, 0); F.chandelier(b, 0, 5);
    // камин
    b.box('wood', -3, 0, -7.7, 2.6, 1.6, 0.6, '#c8b8a0', { solid: true });
    b.box('furn', -3, 0.15, -7.4, 1.4, 1.0, 0.05, '#111');
    b.box('emis', -3, 0.2, -7.38, 1.0, 0.45, 0.02, '#ff8a2a');
    b.box('wood', -3, 1.6, -7.7, 2.9, 0.1, 0.7, '#a89880');
    F.picture(b, -3, 2.1, -7.86, 0, 1.6, 1.0, '#8a5a3a');
    F.rug(b, -3, -5.2, 4.4, 3, '#6a1414', '#c8a050');
    F.sofa(b, -3, -3.6, Math.PI, 2.6, '#2a1a12'); F.sofa(b, -5.8, -5.6, R90, 2, '#2a1a12'); F.sofa(b, -0.2, -5.6, -R90, 2, '#2a1a12');
    F.table(b, -3, -5.4, 0, 1.2, 0.7, 0.42, '#1a0e08');
    // стол дона
    F.rug(b, 6, -5, 4, 3.2, '#14284a', '#c8a050');
    F.desk(b, 6, -5.6, 0, 2.4, 1.0, '#3a1e10');
    F.chair(b, 6, -6.6, 0, '#1a0e08');
    F.seat(b, 5.4, -4.2, Math.PI, '#5a1414'); F.seat(b, 6.6, -4.2, Math.PI, '#5a1414');
    F.bookcase(b, 9.75, -5.5, -R90, 2.4, 2.4);
    b.box('emis', 5.6, 0.77, -5.6, 0.3, 0.02, 0.2, '#51cf66');
    // бар
    F.counter(b, 7, 3.5, R90, 3.6, 0.7, 1.05, '#3a1e10', '#1a1a1a');
    b.box('wood', 9.8, 0.9, 3.5, 0.3, 1.8, 3.4, '#2a160c');
    for (let i = 0; i < 12; i++) b.cyl('gloss', 9.75, 1.0 + Math.floor(i / 6) * 0.8, 2.1 + (i % 6) * 0.55, 0.05, 0.05, 0.32, ['#3a6a2a', '#7a2a1a', '#c8a050', '#e8e0d0'][i % 4], 8);
    for (const z of [2.4, 3.5, 4.6]) { b.cyl('metal', 6.1, 0, z, 0.03, 0.03, 0.75, '#aaa', 6); b.cyl('gloss', 6.1, 0.75, z, 0.2, 0.2, 0.08, '#5a1414', 12); }
    F.plantTall(b, -9.2, 7.2); F.plantTall(b, 9.2, 7.2); F.plantTall(b, -9.2, 1.2);
    F.picture(b, -9.87, 2, 4.5, R90, 1.4, 1.0, '#5a7a4a');
    F.mannequin(b, -8.6, 4.5, '#111');
    b.npc(7.6, 3.5, -R90, 'mafia'); b.npc(5, -6.5, 0.3, 'mafia');
    b.pt(6, -3.4, 'Дон семьи', 'svc', 1.5);
    b.light(-2, -3, 1.0); b.light(4, 3, 0.9);
  },
,,
  bar: {
    H: 3.2, name: 'Бар', bounds: [-9, -8, 9, 7], bg: '#120d0a',
    mats: () => ({ floor: TX.wood('#6b4a2f', '#4a2f1c'), floor2: TX.tiles('#3a2a20', '#241812'), wall: TX.plaster('#4a3826', '#2b1d12', '#1c130c'), wall2: TX.plaster('#5d4630', null, '#33241a') }),
    build(b) {
      b.floor(-9, -8, 9, 7); b.ceil(-9, -8, 9, 7);
      b.room(-9, -8, 9, 7); b.exitDoor(0, 7);
      b.sign('БАР', 0, 2.55, -7.85, 0, 4, 0.7, '#2b1a0e', '#ffd9a0');
      F.counter(b, 0, -3.6, 0, 7.2, 0.8, 1.1, '#4a2c17', '#d8c9a8');
      for (let i = -3; i <= 3; i += 1.5) F.seat(b, i, -2.3, Math.PI, '#7a3b2e');
      b.npc(0, -5.1, 0, 'civ');
      b.pt(0, -2.2, 'Заказать выпивку', 'svc', 1.7);
      F.shelf(b, 0, -7.6, 0, 6, 1.9, 0.4);
      for (const x of [-5.4, 5.4]) {
        F.table(b, x, 0.5, 0, 1.3, 0.9);
        F.chair(b, x - 0.95, 0.5, Math.PI / 2); F.chair(b, x + 0.95, 0.5, -Math.PI / 2);
        F.sofa(b, x, 3.6, Math.PI, 2.4, '#5d2f23');
      }
      F.tv(b, 0, -7.75, 0, 2.4, 1.9);
      F.chandelier(b, 0, -1);
      F.plantTall(b, -7.8, 5.6); F.plantTall(b, 7.8, 5.6);
      b.light(0, -4); b.light(-5, 2); b.light(5, 2);
    },
  },
  food: {
    H: 3.2, name: 'Закусочная', bounds: [-8, -7, 8, 6], bg: '#140f0a',
    mats: () => ({ floor: TX.tiles('#e8e2d2', '#cfc4a8'), floor2: TX.tiles('#b7ab8e', '#9a8d6e'), wall: TX.plaster('#f2ead8', '#d8c9a8', '#8a7a58'), wall2: TX.plaster('#e2d6ba', null, '#8a7a58') }),
    build(b) {
      b.floor(-8, -7, 8, 6); b.ceil(-8, -7, 8, 6);
      b.room(-8, -7, 8, 6); b.exitDoor(0, 6, true);
      b.sign('ЗАКУСОЧНАЯ', 0, 2.55, -6.85, 0, 5.5, 0.7, '#7a2d12', '#ffe9c9');
      F.counter(b, 0, -3.8, 0, 5.6, 0.8, 1.05, '#8a4a26', '#f0e6d2');
      F.kitchen(b, 0, -6.4, 0, 5);
      b.npc(0, -5.2, 0, 'civ');
      b.pt(0, -2.4, 'Заказать еду', 'svc', 1.7);
      for (const x of [-4.6, 4.6]) for (const z of [-0.6, 2.4]) {
        F.table(b, x, z, 0, 1.3, 0.9, 0.76, '#a86436');
        F.chair(b, x - 0.95, z, Math.PI / 2); F.chair(b, x + 0.95, z, -Math.PI / 2);
      }
      F.fridge(b, 6.6, -6.4, 0, 1.8);
      F.plantTall(b, -7, 4.8); F.plantTall(b, 7, 4.8);
      b.light(0, -3); b.light(-4, 2); b.light(4, 2);
    },
  },
  clothes: {
    H: 3.4, name: 'Магазин одежды', bounds: [-9, -7, 9, 7], bg: '#101014',
    mats: () => ({ floor: TX.tiles('#ddd6c8', '#b8b0a0'), wall: TX.plaster('#efe8da', '#cbbfa5', '#6e6250'), wall2: TX.plaster('#d9d2c2', null, '#4a4438') }),
    build(b) {
      b.floor(-9, -7, 9, 7); b.ceil(-9, -7, 9, 7);
      b.room(-9, -7, 9, 7); b.exitDoor(0, 7, true);
      b.sign('МОДА', 0, 2.7, -6.85, 0, 4.5, 0.7, '#222222', '#ffffff');
      F.counter(b, 4.6, -4.6, 0, 3, 0.8, 1.05, '#3a3a3a', '#e5e0d2');
      b.npc(4.6, -5.9, 0, 'civ');
      b.pt(4.6, -3.2, 'Переодеться', 'svc', 1.7);
      for (const x of [-6.4, -3.2, 0, 3.2]) F.clothesRack(b, x, -4.6, 0, 2.4);
      for (const x of [-5, 5]) for (const z of [-0.5, 2.2]) F.mannequin(b, x, z, '#c2255c');
      F.mannequin(b, 0, 0.8, '#1971c2');
      F.shelf(b, 0, -6.6, 0, 5, 1.9, 0.45);
      F.rug(b, 0, 1.4, 7, 3.4, '#8a3049', '#d8c8a0');
      F.sofa(b, -6.8, 4.6, Math.PI / 2, 2.2, '#5d5d68');
      F.plantTall(b, 7.8, 5.6);
      b.light(0, -3); b.light(-5, 2); b.light(5, 2);
    },
  },
  gym: {
    H: 3.6, name: 'Спортзал', bounds: [-11, -9, 11, 8], bg: '#0c0e12',
    mats: () => ({ floor: TX.tiles('#3c4148', '#2c3036'), floor2: TX.tiles('#565d66', '#42474f'), wall: TX.plaster('#cdd3da', '#7d8894', '#39424e'), wall2: TX.plaster('#aab3bd', null, '#39424e') }),
    build(b) {
      b.floor(-11, -9, 11, 8); b.ceil(-11, -9, 11, 8);
      b.floor(-6, -4, 6, 4, 'floor2');
      b.room(-11, -9, 11, 8); b.exitDoor(0, 8);
      b.sign('СПОРТЗАЛ', 0, 2.8, -8.85, 0, 5, 0.8, '#1c2b3a', '#9fd0ff');
      for (const x of [-8, -4.5, 4.5, 8]) { // скамьи со стойками и штангой
        F.bench(b, x, -6.6, 0, 2);
        b.cyl('metal', x - 0.9, 0, -6.6, 0.05, 0.05, 1.5, '#8a95a0', 8);
        b.cyl('metal', x + 0.9, 0, -6.6, 0.05, 0.05, 1.5, '#8a95a0', 8);
        b.box('metal', x, 1.42, -6.6, 2.2, 0.07, 0.07, '#9aa4ae');
        b.cyl('furn', x - 1.05, 0.32, -6.6, 0.34, 0.34, 0.1, '#22252a', 18);
        b.cyl('furn', x + 1.05, 0.32, -6.6, 0.34, 0.34, 0.1, '#22252a', 18);
        b.solid(x, -6.6, 2.6, 1.2);
      }
      for (const x of [-7, -3.5, 3.5, 7]) { // беговые дорожки
        const s = b.at(x, 1.2, Math.PI);
        s.box('furn', 0, 0.12, 0, 1.1, 0.24, 2.6, '#2b2f36');
        s.box('gloss', 0, 0.26, 0, 0.9, 0.03, 2.2, '#565d66');
        s.box('metal', -0.5, 0.55, -1.2, 0.06, 1.1, 0.06, '#8a95a0');
        s.box('metal', 0.5, 0.55, -1.2, 0.06, 1.1, 0.06, '#8a95a0');
        s.box('furn', 0, 1.05, -1.25, 1.1, 0.3, 0.15, '#22252a');
        s.solid(0, 0, 1.2, 2.8);
      }
      F.shelf(b, 0, -8.5, 0, 6, 1.3, 0.5, ['#22252a', '#39424e', '#5c6670']);
      F.lockers(b, -10.4, -1, Math.PI / 2, 6);
      F.picture(b, 10.85, 2, 0, -Math.PI / 2, 5, 1.6, '#aeb9c4');
      F.tv(b, 0, -8.8, 0, 2.2, 2);
      b.npc(0, -4.6, 0, 'civ');
      b.pt(0, -3.4, 'Тренироваться', 'svc', 1.7);
      b.light(0, -4); b.light(-6, 2); b.light(6, 2);
    },
  },
  service: {
    H: 3.8, name: 'Автосервис', bounds: [-10, -8, 10, 8], bg: '#0e1113',
    mats: () => ({ floor: TX.tiles('#6d7278', '#4c5157'), floor2: TX.tiles('#8a5f2c', '#6e4a22'), wall: TX.plaster('#c9cdd1', '#7d8894', '#39424e') }),
    build(b) {
      b.floor(-10, -8, 10, 8); b.ceil(-10, -8, 10, 8);
      b.room(-10, -8, 10, 8); b.exitDoor(0, 8, true);
      b.sign('АВТОСЕРВИС', 0, 2.9, -7.85, 0, 5.5, 0.8, '#23303a', '#ffd9a0');
      for (const [x, z] of [[-2.2, -3.4], [2.2, -3.4], [-2.2, 0.6], [2.2, 0.6]])
        b.cyl('metal', x, 0, z, 0.16, 0.2, 2.6, '#8a95a0', 10);
      b.box('metal', 0, 1.15, -1.4, 5.2, 0.18, 4.6, '#5c6670');
      b.solid(0, -1.4, 5.2, 4.6);
      F.counter(b, 6.8, -5.4, 0, 3.4, 0.8, 1.05, '#33505e', '#d9d4c8');
      b.npc(6.8, -6.7, 0, 'civ');
      b.pt(6.8, -3.9, 'Ремонт и обслуживание', 'svc', 1.7);
      for (const x of [-8.2, -5.6]) for (let i = 0; i < 3; i++)
        b.cyl('furn', x, 0.2 + i * 0.36, -6.6, 0.42, 0.42, 0.34, '#1c1e20', 18);
      F.shelf(b, -7, -7.7, 0, 4.4, 1.9, 0.45);
      F.crate(b, 8.4, 2.5, 1.2); F.crate(b, 8.4, 2.5, 0.9, 0.4);
      F.desk(b, -6.8, 3.4, 0, 2.4); F.pc(b, -6.8, 3.4, Math.PI, 1.05); F.chair(b, -6.8, 4.3, Math.PI);
      b.light(0, -2); b.light(-6, 3); b.light(6, 3);
    },
  }
};

// тип точки (POI) → интерьер
const TYPE2KEY = { casino: 'casino', school: 'school', police: 'police', cityhall: 'cityhall', hospital: 'hospital', bank: 'bank', shop: 'shop', gunshop: 'gunshop', dealer: 'dealer', fbi: 'fbi', gov: 'gov', news: 'news', army: 'army', fire: 'fire', gang_north: 'gang_north', gang_south: 'gang_south', gang_east: 'gang_east', mafia: 'mafia', bar: 'bar', food: 'food', clothes: 'clothes', gym: 'gym', service: 'service' };
const NPC_SKIN = { police: 11, medic: 14, gov: 21, fbi: 17, army: 18, mafia: 19, news: 20, fire: 23, gang_north: 12, gang_south: 13, gang_east: 22 };

// ================= Менеджер интерьеров =================
export class Interiors {
  constructor(gp) {
    this.gp = gp;
    this.tpl = {};          // построенные шаблоны (по ключу)
    this.insts = [];
    this.staff = [];
    this.markers = [];
    this.busy = false;
    this.layerT = 0;
    G.interiors = this;
    G.interior = null;
    G.sameSpace = (q) => (q?.kind === 'remote' ? (q.int || '') === (G.interior?.id || '') : !G.interior || !!q?.intStaff);
    this.cnt = {};        // сколько зданий каждого типа уже получило вход
    this.scanT = 0;
    for (const pt of [...gp.points]) this.hookPoint(pt);
    // затемнение при входе/выходе
    const f = document.createElement('div');
    f.id = 'int-fade';
    f.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .28s;z-index:60';
    document.body.appendChild(f);
    this.fadeEl = f;
    // свет только для слоя интерьера
    this.hemi = new THREE.HemisphereLight('#fff4e4', '#6a5a4a', 1.5);
    this.lights = [new THREE.PointLight('#ffe3bf', 20, 22, 1.6), new THREE.PointLight('#ffe9cc', 16, 22, 1.6)];
    for (const l of [this.hemi, ...this.lights]) { l.layers.set(INT_LAYER); l.visible = false; G.scene.add(l); }
    this.bg = new THREE.Color('#0b0c10');
  }

  // Подключить вход к одной точке действия. Точки появляются не только на старте: мир достраивает город вокруг игрока,
  // банкоматы и точки организаций добавляются позже. Поэтому вход цепляется и к тем точкам, что пришли после старта игры.
  hookPoint(pt) {
    if (!pt || pt.door || pt.int) return null;
    if (pt.house) { if (!pt.houseHooked) { pt.houseHooked = true; this.hookHouse(pt); } return null; }
    const key = TYPE2KEY[pt.type];
    if (!key || pt.car) return null;
    const cnt = this.cnt, n = (cnt[pt.type] = (cnt[pt.type] || 0) + 1);
    const inst = { id: pt.type + n, key, x: pt.x, z: pt.z, name: pt.poi?.name || DEFS[key].name, svc: pt.fn, label: pt.label, pts: null };
    this.insts.push(inst);
    pt.label = 'Войти: ' + (pt.label || inst.name);
    pt.fn = () => this.enterDoor(inst);
    pt.door = inst;
    this.doorStep(pt, inst);
    return inst;
  }

  // раз в полторы секунды проверяем: не появились ли точки зданий без входа (мир достроил квартал, добавилась организация)
  scan() {
    this.scanT = 0;
    let n = 0;
    for (const pt of this.gp.points) if (!pt.door && !pt.int && TYPE2KEY[pt.type] && !pt.car) { if (this.hookPoint(pt)) n++; }
    return n;
  }

  // Вход в здание должен стоять там, где игрок может встать. Точка здания на карте часто лежит внутри дома (это его середина),
  // поэтому вокруг неё ищется свободное место на земле — там и ставится вход, и туда переезжает метка. Радиус входа большой,
  // чтобы действие предлагалось с улицы, а не только в двух шагах от двери.
  doorSpot(x, z, y) {
    const c = G.world?.col;
    if (!c?.floor) return null;
    const y0 = Number.isFinite(y) ? y : (G.world.groundY?.(x, z) ?? 0);
    for (let r = 1.5; r <= 16; r += 1.5) {
      for (let k = 0; k < 12; k++) {
        const a = k * Math.PI / 6, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        const f = c.floor(px, pz, y0 + 2.5);
        if (f == null || Math.abs(f - y0) > 3) continue;
        if (c.collide(px, pz, 0.45, f, 0.62, 1.7).hit) continue;
        return { x: px, y: f, z: pz };
      }
    }
    return null;
  }

  // перенести точку входа и её метку на свободное место у стены
  doorStep(pt, inst) {
    const s = this.doorSpot(pt.x, pt.z, pt.y);
    if (s) {
      pt.x = s.x; pt.z = s.z; pt.y = s.y;
      inst.x = s.x; inst.z = s.z; inst.y = s.y;
      if (pt.poi) { pt.poi.doorX = s.x; pt.poi.doorZ = s.z; }
      // метка входа переезжает туда же — на свободное место у самой двери
      if (pt.marker) pt.marker.position.set(s.x, (G.world.groundY?.(s.x, s.z) ?? s.y) + 0.6, s.z);
    }
    pt.r = Math.max(pt.r || 2.2, 6); // действие предлагается с улицы и из машины, а не в двух шагах от двери
    pt.doorStep = true;
  }

  hookHouse(pt) {
    const h = pt.house;
    const svc = pt.fn;
    const inst = { id: 'house' + h.id, key: 'house', x: h.x, z: h.z, name: 'Дом №' + h.id, svc, label: 'Дом №' + h.id, pts: null, house: h };
    this.insts.push(inst);
    const own = () => G.profile.house === h.id;
    Object.defineProperty(pt, 'label', { get: () => (own() ? 'Войти домой' : 'Дом №' + h.id), set() {}, configurable: true });
    pt.fn = () => (own() ? this.enterDoor(inst) : svc());
    pt.door = inst;
    this.doorStep(pt, inst);
  }

  // вход с улицы: если игрок за рулём — сначала выходит из машины, потом входит в здание
  enterDoor(inst) {
    if (this.busy) return;
    if (G.player.vehicle) this.gp.exitVehicle(true);
    this.enter(inst);
  }

  fade(on) {
    this.fadeEl.style.opacity = on ? '1' : '0';
    return new Promise((r) => setTimeout(r, 300));
  }

  factionOnly(f, fn) {
    if (G.profile.faction !== f) { notify('Только для сотрудников', 'err'); return; }
    fn();
  }

  template(key) {
    if (this.tpl[key]) return this.tpl[key];
    const def = DEFS[key];
    const d = { ...def, mats: def.mats ? def.mats() : {} };
    const b = new Builder(d);
    def.build(b);
    // машины в автосалоне и граффити — отдельные объекты
    const objs = [];
    b.objs = b.objs.filter((o) => {
      if (o.car) { objs.push(o); return false; }
      if (o.deco) o.material = slotMaterial('deco', d);
      return true;
    });
    const group = b.finish();
    for (const o of objs) {
      const car = makeCar(o.car, o.color);
      car.group.position.set(o.x, 0.12, o.z);
      car.group.rotation.y = o.ry;
      car.group.traverse((q) => { q.layers.set(INT_LAYER); q.castShadow = false; });
      group.add(car.group);
    }
    group.visible = false;
    G.scene.add(group);
    const t = { key, def, group, cols: b.cols, pts: b.pts, npcs: b.npcs, spawn: b.spawn || [0, 0], lights: b.lightPos, H: b.H, bounds: def.bounds, staff: null };
    this.tpl[key] = t;
    return t;
  }

  points(inst, T) {
    if (inst.pts) return inst.pts;
    inst.pts = T.pts.map((p) => {
      let fn;
      if (p.key === 'svc') fn = () => inst.svc();
      else if (p.key === 'exit') fn = () => this.leave();
      else fn = () => p.key(inst, this);
      const label = p.key === 'svc' && inst.key !== 'house' ? (p.label || inst.label) : p.label;
      return { x: inst.x + p.x, z: inst.z + p.z, r: p.r, label, fn, int: inst.id, exit: p.key === 'exit' };
    });
    this.gp.points.push(...inst.pts);
    return inst.pts;
  }

  async enter(inst) {
    const pl = G.player;
    if (this.busy || G.interior || pl.vehicle || this.gp.dead) return;
    if (!G.online && (G.crime?.wanted || 0) > 0 && inst.key !== 'police') { notify('Вы в розыске — сюда не пускают. Оторвитесь от полиции!', 'err'); return; }
    if (pl.carry) { notify('Сначала отнесите груз', 'err'); return; }
    this.busy = true;
    sfx.door?.();
    await this.fade(true);
    try {
      const T = this.template(inst.key);
      T.group.position.set(inst.x, FLOOR_Y, inst.z);
      T.group.visible = true;
      this.points(inst, T);
      G.interior = inst;
      inst.T = T;
      if (G.street?.begging) G.street.stopBeg(true);
      pl.floorY = FLOOR_Y;
      pl.x = inst.x + T.spawn[0]; pl.z = inst.z + T.spawn[1];
      pl.ry = Math.PI; pl.camYaw = 0; pl.camPitch = 0.28; pl.camInit = false;
      pl.cur = 0; pl.speed = 0;
      this.savedDist = pl.camDist;
      if (!pl.fp) pl.camDist = Math.min(pl.camDist, 3.2);
      G.camera.layers.set(INT_LAYER);
      this.hemi.visible = true;
      T.lights.forEach(([x, y, z, k], i) => {
        const l = this.lights[i];
        if (!l) return;
        l.visible = true; l.position.set(inst.x + x, FLOOR_Y + y, inst.z + z); l.intensity = 22 * k;
      });
      this.spawnStaff(inst, T);
      this.placeMarkers(inst);
      this.layersOn(pl.group);
      pl.sync(0);
      pl.updateCamera?.(1);
    } catch (e) {
      console.error(e);
      G.interior = null; G.camera.layers.set(0); pl.floorY = null;
    }
    await this.fade(false);
    this.busy = false;
    notify(inst.name, 'info', 2000);
  }

  async leave(instant = false, teleport = true) {
    const inst = G.interior;
    if (!inst || (this.busy && !instant)) return;
    const pl = G.player;
    if (!instant) { this.busy = true; sfx.door?.(); await this.fade(true); }
    G.interior = null;
    G.camera.layers.set(0);
    pl.floorY = null;
    if (this.savedDist != null && !pl.fp) pl.camDist = this.savedDist;
    this.savedDist = null;
    if (teleport) { pl.x = inst.x; pl.z = inst.z; pl.camInit = false; pl.cur = 0; }
    if (inst.T) inst.T.group.visible = false;
    for (const l of [this.hemi, ...this.lights]) l.visible = false;
    for (const s of this.staff) s.group.visible = false;
    for (const m of this.markers) m.visible = false;
    if (!instant) { await this.fade(false); this.busy = false; }
  }

  spawnStaff(inst, T) {
    for (const s of this.staff) s.group.visible = false;
    this.staff = [];
    if (G.online) return;   // на сервере только живые игроки
    if (!T.staff) {
      T.staff = T.npcs.map((n) => {
        let skin = NPC_SKIN[n.skin];
        if (skin == null) {
          const civ = SKINS.filter((s) => !s.hidden && !s.start);
          skin = civ[(Math.abs(Math.round(n.x * 13 + n.z * 7))) % civ.length].id;
        }
        const p = new Ped(skin, { kind: 'npc' });
        p.intStaff = true; p.onDress = () => this.layersOn(p.group);
        p.local = n;
        p.anim = 'walk';
        this.layersOn(p.group);
        return p;
      });
    }
    for (const p of T.staff) {
      p.x = inst.x + p.local.x; p.z = inst.z + p.local.z; p.ry = p.local.ry;
      p.floorY = FLOOR_Y; p.speed = 0;
      p.sync(0);
      this.layersOn(p.group);
      this.staff.push(p);
    }
  }

  placeMarkers(inst) {
    for (const m of this.markers) m.visible = false;
    inst.pts.forEach((p, i) => {
      let m = this.markers[i];
      if (!m) {
        m = makeMarker('#ffcc00', 0.7);
        m.traverse((o) => o.layers.set(INT_LAYER));
        this.markers.push(m);
        this.gp.markers.push(m);
      }
      const c = p.exit ? '#51cf66' : '#ffcc00';
      m.material.color.set(c); m.userData.arrow.material.color.set(c);
      m.position.set(p.x, FLOOR_Y + 0.6, p.z);
      m.visible = true;
    });
  }

  layersOn(obj) { obj?.traverse((o) => o.layers.enable(INT_LAYER)); }

  // столкновения внутри (вызывает игрок и камера)
  collide(x, z, r) {
    const I = G.interior;
    if (!I?.T) return G.world.collide(x, z, r);
    let lx = x - I.x, lz = z - I.z, hit = false;
    for (const c of I.T.cols) {
      const px = Math.max(c.minX, Math.min(lx, c.maxX)), pz = Math.max(c.minZ, Math.min(lz, c.maxZ));
      const dx = lx - px, dz = lz - pz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      hit = true;
      if (d2 > 1e-6) { const d = Math.sqrt(d2); lx = px + (dx / d) * r; lz = pz + (dz / d) * r; }
      else {
        const l = lx - c.minX, rr = c.maxX - lx, t = lz - c.minZ, bb = c.maxZ - lz, m = Math.min(l, rr, t, bb);
        if (m === l) lx = c.minX - r; else if (m === rr) lx = c.maxX + r; else if (m === t) lz = c.minZ - r; else lz = c.maxZ + r;
      }
    }
    const [x0, z0, x1, z1] = I.T.bounds;
    if (lx < x0 + r) { lx = x0 + r; hit = true; } if (lx > x1 - r) { lx = x1 - r; hit = true; }
    if (lz < z0 + r) { lz = z0 + r; hit = true; } if (lz > z1 - r) { lz = z1 - r; hit = true; }
    return { x: lx + I.x, z: lz + I.z, hit };
  }

  get ceilY() { return G.interior?.T ? FLOOR_Y + G.interior.T.H : Infinity; }

  // каждый кадр после неба: фон, слои, сетевые игроки, персонал
  frame(dt) {
    if ((this.scanT = (this.scanT || 0) + dt) > 1.5) this.scan(); // точки зданий могли появиться уже после старта игры
    const I = G.interior, pl = G.player;
    const my = I?.id || '';
    for (const r of G.remotes.values()) {
      const ri = r.int || '';
      if (ri) {
        if (ri === my) { r.floorY = FLOOR_Y; this.layersOn(r.group); }
        else { r.group.visible = false; r.floorY = null; }
      } else r.floorY = null;
    }
    if (!I) return;
    const T = I.T;
    G.scene.background = this.bg.set(T.def.bg || '#0b0c10');
    G.renderer.toneMappingExposure = 1.0;
    G.scene.environmentIntensity = 0.35;
    this.layerT -= dt;
    if (this.layerT <= 0) { this.layerT = 0.3; this.layersOn(pl.group); }
    for (const s of this.staff) {
      // персонал смотрит на игрока, когда тот рядом
      const dx = pl.x - s.x, dz = pl.z - s.z;
      if (dx * dx + dz * dz < 16) s.ry += Math.atan2(Math.sin(Math.atan2(dx, dz) - s.ry), Math.cos(Math.atan2(dx, dz) - s.ry)) * Math.min(1, dt * 3);
      else s.ry += Math.atan2(Math.sin(s.local.ry - s.ry), Math.cos(s.local.ry - s.ry)) * Math.min(1, dt * 2);
      s.sync(dt);
    }
    // игрока телепортировали (смерть, тюрьма, админ) — интерьер закрывается без перемещения
    const [x0, z0, x1, z1] = T.bounds;
    const lx = pl.x - I.x, lz = pl.z - I.z;
    if (!this.busy && (lx < x0 - 4 || lx > x1 + 4 || lz < z0 - 4 || lz > z1 + 4 || pl.vehicle)) this.leave(true, false);
  }

  // мини-карта внутри: план комнаты
  paintMini(g, k) {
    const I = G.interior;
    if (!I?.T) return;
    const [x0, z0, x1, z1] = I.T.bounds;
    g.fillStyle = '#15171c'; g.fillRect(I.x - 60, I.z - 60, 120, 120);
    g.fillStyle = '#3a3e46'; g.fillRect(I.x + x0, I.z + z0, x1 - x0, z1 - z0);
    g.fillStyle = '#9aa0a8';
    for (const c of I.T.cols) g.fillRect(I.x + c.minX, I.z + c.minZ, Math.max(0.15, c.maxX - c.minX), Math.max(0.15, c.maxZ - c.minZ));
    for (const p of I.pts || []) {
      g.fillStyle = p.exit ? '#51cf66' : '#ffcc00';
      g.beginPath(); g.arc(p.x, p.z, 4 / k, 0, TAU); g.fill();
    }
  }
}
