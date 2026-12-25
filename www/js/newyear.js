// Новый год на улицах: ёлки на площадях и у дверей магазинов, снеговики, огни на фонарях и гирлянды через дорогу.
// Ёлки и снеговики — экземпляры общих моделей, все лампочки — один набор точек, который собирается вокруг игрока.
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/addons/utils/BufferGeometryUtils.js';
import { G } from './state.js';
import { isNewYear, season } from './winter.js';
import { BIG, SMALL, SNOWMEN } from './newyear-places.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), C = (c) => new THREE.Color(c), rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
export const YEAR = () => { const d = new Date(); return d.getFullYear() + (d.getMonth() > 5 ? 1 : 0); };
const LIGHTS = ['#ff2d3f', '#ffb52e', '#2fd96b', '#38a7ff', '#ff5fd0'].map(C), WARM = C('#ffc46b'), ICE = C('#9fd4ff'), GOLD = C('#ffc02e');

// ---------- модели ----------
function paint(g, color, fn) { const c = C(color), n = g.attributes.position.count, a = new Float32Array(n * 3), p = V(0, 0, 0); for (let i = 0; i < n; i++) { const q = fn ? fn(p.fromBufferAttribute(g.attributes.position, i), c) : c; a[i * 3] = q.r; a[i * 3 + 1] = q.g; a[i * 3 + 2] = q.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }
const put = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.rotateX(rx); g.rotateZ(rz); g.rotateY(ry); g.translate(x, y, z); return g; };
const GIFT = ['#d3202f', '#1f8f4a', '#2c6fd6', '#e0a11b', '#8a3bd1'], BOW = ['#ffd24a', '#fff2d0', '#ffdf6b', '#c7172a', '#ffd24a'];
function gift(x, z, s, i) { const w = s * (0.8 + rnd(i) * 0.5), h = s * (0.6 + rnd(i + 9) * 0.6), a = rnd(i + 3) * 3, c = GIFT[i % 5], b = BOW[i % 5], o = []; const at = (g) => put(g, 0, h / 2, 0); o.push(paint(at(new THREE.BoxGeometry(w, h, w)), c), paint(at(new THREE.BoxGeometry(w * 1.02, h * 1.02, w * 0.16)), b), paint(at(new THREE.BoxGeometry(w * 0.16, h * 1.02, w * 1.02)), b)); for (const k of [-1, 1]) o.push(paint(put(new THREE.TorusGeometry(w * 0.16, w * 0.045, 5, 10), k * w * 0.14, h + w * 0.1, 0, 0, 0, k * 0.5), b)); for (const g of o) put(g, x, 0, z, 0, a); return o; }
// Ёлка высотой 1: ярусы веток со снегом на концах, шары, подарки. big — подробная, для площадей
export function fir(big) {
  const T = big ? 11 : 7, K = big ? 30 : 15, R = 0.31, out = [], pos = [], col = [], nor = [], tri = (l, cs) => { const n = V(0, 0, 0).subVectors(l[1], l[0]).cross(V(0, 0, 0).subVectors(l[2], l[0])).normalize(); if (n.y < 0) n.negate(); for (let i = 0; i < 3; i++) { pos.push(l[i].x, l[i].y, l[i].z); col.push(cs[i].r, cs[i].g, cs[i].b); const o = V(l[i].x, 0.12, l[i].z).normalize().lerp(n, 0.45).normalize(); nor.push(o.x, o.y, o.z); } };
  const deep = C('#0a2c18'), mid = C('#1b5a30'), lit = C('#2f7d43'), snow = C('#eaf3fa');
  for (let t = 0; t < T; t++) for (let r = 0; r < (big ? 3 : 2); r++) {
    const u = (t + r * 0.33) / T, y = 0.13 + u * 0.82, len = R * Math.pow(1 - u, 0.92) + 0.022, drop = len * 0.42, n = Math.max(7, Math.round(K * (1 - u * 0.62)));
    for (let i = 0; i < n; i++) {
      const s = t * 91 + r * 37 + i, a = ((i + r * 0.5) / n) * Math.PI * 2 + t * 0.7 + (rnd(s) - 0.5) * 0.12, l = len * (0.86 + rnd(s + 5) * 0.22), w = (Math.PI * 2 * l) / n * 0.62, ca = Math.cos(a), sa = Math.sin(a), at = (d, side, h) => V(ca * d - sa * side, h, sa * d + ca * side);
      const root = at(0.01, 0, y + 0.05), tip = at(l, 0, y - drop), L = at(l * 0.62, w / 2, y - drop * 0.72), Q = at(l * 0.62, -w / 2, y - drop * 0.72), ridge = at(l * 0.6, 0, y - drop * 0.38), cap = rnd(s + 11) < 0.42 ? snow : lit, on = cap === snow ? C('#6f9c84') : mid;
      tri([root, L, ridge], [deep, mid, on]); tri([root, ridge, Q], [deep, on, mid]); tri([ridge, L, tip], [on, mid, cap]); tri([ridge, tip, Q], [on, cap, mid]);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); out.push(g);
  out.push(paint(put(new THREE.ConeGeometry(R * 0.62, 0.8, 12, 1, true), 0, 0.5, 0), '#0a2716'), paint(put(new THREE.CylinderGeometry(0.018, 0.026, 0.16, 8), 0, 0.07, 0), '#4a3220'));
  for (const [i, h] of [[0, 0.03], [1, 0.012]]) out.push(paint(put(new THREE.CylinderGeometry(0.1 + i * 0.09, 0.13 + i * 0.1, h, 18), 0, h / 2, 0), '#eef5fb')); // сугроб
  const N = big ? 74 : 16; for (let i = 0; i < N; i++) { const u = (i + 0.5) / N, y = 0.12 + Math.pow(u, 1.25) * 0.76, a = i * 2.4, r = R * Math.pow(1 - (y - 0.13) / 0.82, 0.92) * 0.93 + 0.008, s = (big ? 0.0115 : 0.021) * (1 - u * 0.35); out.push(paint(put(new THREE.IcosahedronGeometry(s, big ? 1 : 0), Math.cos(a) * r, y - r * 0.36, Math.sin(a) * r), ['#e01f33', '#f2b21c', '#2f7fe0', '#e9e9f2'][i % 4])); }
  for (let i = 0; i < (big ? 16 : 4); i++) { const a = i * 2.4 + 0.5, d = 0.15 + rnd(i + 40) * 0.13; out.push(...gift(Math.cos(a) * d, Math.sin(a) * d, big ? 0.05 : 0.085, i)); }
  return mergeGeometries(out.map((q) => { q = q.index ? q.toNonIndexed() : q; q.deleteAttribute('uv'); return q; }));
}
function star(r = 1, d = 0.22) { const s = new THREE.Shape(); for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, q = i % 2 ? r * 0.42 : r; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.06 * r, bevelThickness: 0.08 * r, bevelSegments: 1 }).translate(0, 0, -d / 2); }
function snowman() {
  const S = (r, x, y, z, c) => paint(put(new THREE.IcosahedronGeometry(r, 2), x, y, z), c), o = [S(0.46, 0, 0.4, 0, '#f2f7fc'), S(0.34, 0, 1.0, 0, '#f4f9fd'), S(0.24, 0, 1.46, 0, '#f7fbff')];
  for (const x of [-0.085, 0.085]) o.push(S(0.027, x, 1.53, 0.215, '#15161a')); for (const [y, z] of [[0.86, 0.315], [1.02, 0.34], [1.17, 0.3]]) o.push(S(0.032, 0, y, z, '#15161a')); for (let i = -2; i <= 2; i++) o.push(S(0.016, i * 0.035, 1.385 + i * i * 0.006, 0.225, '#15161a'));
  o.push(paint(put(new THREE.ConeGeometry(0.035, 0.24, 8), 0, 1.46, 0.33, Math.PI / 2), '#ef7a1a'), paint(put(new THREE.TorusGeometry(0.21, 0.05, 7, 18), 0, 1.25, 0, Math.PI / 2), '#c81e30'), paint(put(new THREE.BoxGeometry(0.1, 0.34, 0.04), 0.13, 1.07, 0.3, 0.1, 0, 0.12), '#c81e30'), paint(put(new THREE.CylinderGeometry(0.15, 0.2, 0.26, 14), 0, 1.76, 0, 0, 0, 0.09), '#39424f'));
  for (const s of [-1, 1]) o.push(paint(put(new THREE.CylinderGeometry(0.014, 0.022, 0.62, 5), s * 0.55, 1.18, 0, 0, 0, -s * 1.0), '#5a3d24'), paint(put(new THREE.CylinderGeometry(0.008, 0.012, 0.18, 4), s * 0.79, 1.4, 0, 0, 0, -s * 0.2), '#5a3d24'));
  return mergeGeometries(o);
}

// ---------- лампочки ----------
const CAP = 7000;
class Bulbs {
  constructor(scene) {
    this.p = new Float32Array(CAP * 3); this.c = new Float32Array(CAP * 3); this.a = new Float32Array(CAP * 2); this.n = 0;
    const g = this.geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.c, 3)); g.setAttribute('a', new THREE.BufferAttribute(this.a, 2)); g.setDrawRange(0, 0);
    this.u = { t: { value: 0 }, h: { value: 390 }, night: { value: 0 } };
    // a.x — фаза мигания (меньше нуля — горит ровно), a.y — размер в метрах
    const m = new THREE.ShaderMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: true, blending: THREE.AdditiveBlending, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...this.u },
      vertexShader: 'attribute vec2 a; uniform float t,h,night; varying vec3 vC; varying float vK;\n#include <fog_pars_vertex>\nvoid main(){ vec4 mvPosition=modelViewMatrix*vec4(position,1.); float b=a.x<0.?1.:.32+.68*smoothstep(-.15,.45,sin(t*2.6+a.x*6.2832)); vC=color*b*mix(1.1,1.75,night); float z=max(-mvPosition.z,.3); vK=min(1.,h*a.y/z/1.6); gl_Position=projectionMatrix*mvPosition; gl_PointSize=clamp(h*a.y/z*mix(1.5,2.5,night),1.6,h*.2);\n#include <fog_vertex>\n}',
      fragmentShader: 'varying vec3 vC; varying float vK;\n#include <common>\n#include <fog_pars_fragment>\nvoid main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard; float core=smoothstep(.42,.2,d), k=(core+pow(1.-d,2.)*.55)*max(vK,.35); vec3 c=mix(vC,vec3(1.),core*.45);\n#ifdef USE_FOG\n k*=1.-smoothstep(fogNear,fogFar,vFogDepth);\n#endif\n gl_FragColor=vec4(c,k);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
    Object.assign(m.uniforms, this.u); this.mesh = new THREE.Points(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; scene.add(this.mesh);
    this.wp = new Float32Array(24000); this.wn = 0; const w = this.wg = new THREE.BufferGeometry(); w.setAttribute('position', new THREE.BufferAttribute(this.wp, 3)); w.setDrawRange(0, 0); this.wire = new THREE.LineSegments(w, new THREE.LineBasicMaterial({ color: '#15181c' })); this.wire.frustumCulled = false; scene.add(this.wire);
  }
  add(x, y, z, c, phase, size) { const i = this.n; if (i >= CAP) return; this.n++; this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z; this.c[i * 3] = c.r; this.c[i * 3 + 1] = c.g; this.c[i * 3 + 2] = c.b; this.a[i * 2] = phase; this.a[i * 2 + 1] = size; }
  line(ax, ay, az, bx, by, bz) { const i = this.wn; if (i + 6 > this.wp.length) return; this.wp.set([ax, ay, az, bx, by, bz], i); this.wn += 6; }
  begin() { this.n = this.wn = 0; }
  end() { this.geo.setDrawRange(0, this.n); this.wg.setDrawRange(0, this.wn / 3); for (const a of Object.values(this.geo.attributes)) a.needsUpdate = true; this.wg.attributes.position.needsUpdate = true; }
}
// точки огней на ёлке высотой 1 (спираль), считаются один раз
const spiral = (n, turns) => Array.from({ length: n }, (_, i) => { const u = (i + 0.5) / n, y = 0.12 + Math.pow(u, 1.12) * 0.79, r = 0.31 * Math.pow(Math.max(0, 1 - (y - 0.13) / 0.82), 0.92) * 0.97 + 0.012, a = u * turns * Math.PI * 2 * (1 + u * 0.4); return [Math.cos(a) * r, y - r * 0.4, Math.sin(a) * r]; });
// надпись из лампочек: точки берём с маленького холста
function letters(text, h) { const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }), H = 15; x.font = `900 ${H}px Arial, sans-serif`; c.width = Math.ceil(x.measureText(text).width) + 4; c.height = H + 5; x.font = `900 ${H}px Arial, sans-serif`; x.textBaseline = 'middle'; x.fillStyle = '#fff'; x.fillText(text, 2, c.height / 2 + 1); const d = x.getImageData(0, 0, c.width, c.height).data, o = [], s = h / H; for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) if (d[(j * c.width + i) * 4 + 3] > 120) o.push([(i - c.width / 2) * s, (c.height / 2 - j) * s]); return o; }

// ---------- всё вместе ----------
const LAMPS = /^(mlamppost|lamppost[123]|streetlamp[12]|vegaslampost|lampost_coast|gay_lamppost|vgsstriptlights1)$/, TREES = /^aw_streettree/, WIDE = /^(mlamppost|lamppost[123])$/;
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P1 = V(0, 0, 0), ONE = V(1, 1, 1), UP = V(0, 1, 0);
class NewYear {
  t = 9; key = '';
  init() {
    const s = G.scene, q = G.settings?.graphics; this.on = true; this.far = { low: 90, medium: 140 }[q] || 190;
    this.group = new THREE.Group(); this.group.name = 'Новый год'; s.add(this.group); const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide });
    this.mat = mat; const inst = (geo, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; this.group.add(m); return m; };
    this.big = inst(fir(true), BIG.length); this.small = inst(fir(false), 46); this.men = inst(snowman(), 16);
    this.stars = new THREE.InstancedMesh(star(), new THREE.MeshStandardMaterial({ color: '#ffb81f', emissive: '#ff9d0a', emissiveIntensity: 1.6, roughness: 0.35, metalness: 0.4 }), BIG.length + 46); this.stars.count = 0; this.stars.frustumCulled = false; this.group.add(this.stars);
    this.bulbs = new Bulbs(this.group); this.hi = spiral(520, 13); this.lo = spiral(46, 5); this.text = letters(`С НОВЫМ ${YEAR()} ГОДОМ!`, 1.5);
    for (const b of BIG) { const r = b.r ?? b.h * 0.13; G.world.col.extra.push({ minX: b.x - r, maxX: b.x + r, minZ: b.z - r, maxZ: b.z + r, y0: b.y - 1, y1: b.y + b.h * 0.7 }); }
    for (const [x, y, z, h] of SMALL) G.world.col.extra.push({ minX: x - h * 0.1, maxX: x + h * 0.1, minZ: z - h * 0.1, maxZ: z + h * 0.1, y0: y - 1, y1: y + h });
    for (const [x, y, z] of SNOWMEN) G.world.col.extra.push({ minX: x - 0.4, maxX: x + 0.4, minZ: z - 0.4, maxZ: z + 0.4, y0: y - 1, y1: y + 1.8 });
    // фонари и уличные деревья карты
    this.lamps = new Map(); const B = G.world.map.breaks; if (B) for (const l of B.cells.values()) for (const o of l) { const n = o.m.n, tree = TREES.test(n); if (!tree && !LAMPS.test(n)) continue; const k = Math.floor(o.x / 64) + '_' + Math.floor(o.z / 64); let a = this.lamps.get(k); if (!a) this.lamps.set(k, a = []); a.push({ o, tree, wide: WIDE.test(n), i: a.length }); }
  }
  // столб стоит не в середине модели: его место — среднее нижних вершин
  pole(L) { if (L.px != null) return true; const o = L.o; if (!o.parts?.length) return false; const lo = o.m.box[1] + 1.2; let x = 0, z = 0, n = 0; const inv = M4.compose(P1.set(o.x, o.y, o.z), Q.set(...o.q), ONE).clone().invert(), v = V(0, 0, 0); for (const p of o.parts) for (let i = 0; i < p.n; i++) { v.set(p.V[i * 8] * p.s + p.o[0], p.V[i * 8 + 1] * p.s + p.o[1], p.V[i * 8 + 2] * p.s + p.o[2]); const wx = v.x, wz = v.z; v.applyMatrix4(inv); if (v.y < lo) { x += wx; z += wz; n++; } } L.px = n ? x / n : o.x; L.pz = n ? z / n : o.z; L.y0 = o.y + o.m.box[1]; L.y1 = o.y + o.m.box[4]; return true; }
  near(x, z, R) { const out = [], a = Math.floor((x - R) / 64), b = Math.floor((x + R) / 64), c = Math.floor((z - R) / 64), d = Math.floor((z + R) / 64); for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) for (const L of this.lamps.get(i + '_' + j) || []) { L.d = Math.hypot(L.o.x - x, L.o.z - z); if (L.d < R && !L.o.gone && this.pole(L)) out.push(L); } return out.sort((p, q) => p.d - q.d); }
  // к каким столбам тянутся гирлянды: через улицу и вдоль тротуара к следующему
  links(L, all) {
    if (L.to) return L.to; const P = G.world.paths, out = []; if (!L.wide || L.y1 - L.y0 < 6.4) return (L.to = out); let cross = null, cd = 36, next = null, nd = 40;
    const r = P.road(L.px, L.pz, L.y0, 40), slow = r && !(P.f[r.i] & 4); if (slow) for (const q of all) {
      if (q === L || !q.wide || q.y1 - q.y0 < 6.4 || Math.abs(q.y0 - L.y0) > 1.8) continue; const dx = q.px - L.px, dz = q.pz - L.pz, d = Math.hypot(dx, dz); if (d < 9 || d > 40) continue; const al = (dx * r.dx + dz * r.dz) / d;
      if (Math.abs(al) < 0.5) { const m = d < cd && d > 12 && P.road((L.px + q.px) / 2, (L.pz + q.pz) / 2, L.y0, 30); if (m && m.d < 9 && !(q.to || []).some((o) => o.cross)) { cross = q; cd = d; } }
      else if (al > 0.93 && d < nd) { next = q; nd = d; }
    }
    if (cross) out.push(Object.assign({ q: cross, cross: true })); if (next && !(next.to || []).some((o) => o.q === L)) out.push({ q: next }); if (L.d < 70) L.to = out; return out; // издалека соседи могли ещё не загрузиться
  }
  build(x, z, y) {
    const B = this.bulbs, R = this.far, q = G.settings?.graphics; B.begin(); let ns = 0, nb = 0, nst = 0; const near = (px, pz, r = R) => Math.hypot(px - x, pz - z) < r; const top = (px, py, pz, s, ry) => this.stars.setMatrixAt(nst++, M4.compose(P1.set(px, py, pz), Q.setFromAxisAngle(UP, ry), V(s, s, s)));
    for (const b of BIG) {
      if (!near(b.x, b.z, 420)) continue; this.big.setMatrixAt(nb++, M4.compose(P1.set(b.x, b.y, b.z), Q.setFromAxisAngle(UP, b.a || 0), V(b.h, b.h, b.h))); top(b.x, b.y + b.h * 1.0, b.z, b.h * 0.045, b.a || 0);
      const step = near(b.x, b.z, 160) ? 1 : 3; for (let i = 0; i < this.hi.length; i += step) { const p = this.hi[i]; B.add(b.x + p[0] * b.h, b.y + p[1] * b.h, b.z + p[2] * b.h, LIGHTS[i % 5], rnd(i), 0.012 * b.h); } B.add(b.x, b.y + b.h, b.z, GOLD, -1, b.h * 0.1);
      if (b.sign && near(b.x, b.z, 220)) { const s = b.sign, a = s.a + ((x - s.x) * Math.sin(s.a) + (z - s.z) * Math.cos(s.a) < 0 ? Math.PI : 0), c = Math.cos(a), n = Math.sin(a); /* надпись читается с любой стороны */ this.text.forEach((p, i) => B.add(s.x + c * p[0], b.y + (s.y || 2.6) + p[1], s.z - n * p[0], i % 7 ? WARM : LIGHTS[0], i % 7 ? -1 : rnd(i), 0.085)); for (const e of [-1, 1]) { const w = (this.text.at(-1)[0] + 0.7) * e; B.line(s.x + c * w, b.y, s.z - n * w, s.x + c * w, b.y + 4.2, s.z - n * w); } }
    }
    for (const [i, [px, py, pz, h]] of SMALL.entries()) { if (ns >= 46 || !near(px, pz)) continue; this.small.setMatrixAt(ns++, M4.compose(P1.set(px, py, pz), Q.setFromAxisAngle(UP, i), V(h, h, h))); top(px, py + h * 0.99, pz, h * 0.06, i); this.lo.forEach((p, k) => { const c = Math.cos(i), s = Math.sin(i); B.add(px + (p[0] * c + p[2] * s) * h, py + p[1] * h, pz + (p[2] * c - p[0] * s) * h, LIGHTS[k % 5], rnd(k + i), 0.05); }); }
    let nm = 0; for (const [px, py, pz, a, s] of SNOWMEN) if (nm < 16 && near(px, pz)) this.men.setMatrixAt(nm++, M4.compose(P1.set(px, py, pz), Q.setFromAxisAngle(UP, a), V(s, s, s)));
    const l = this.near(x, z, R).slice(0, q === 'low' ? 26 : q === 'medium' ? 46 : 80), done = new Set();
    for (const L of l) {
      const id = Math.round(L.px * 7 + L.pz * 13);
      if (L.tree) { const o = L.o.m.box, w = (o[3] - o[0]) / 2, h = o[4] - o[1]; for (let i = 0; i < 44; i++) { const a = i * 2.4, k = rnd(i + id), yy = L.o.y + o[1] + h * (0.42 + 0.5 * k), r = w * 0.8 * Math.sin(Math.PI * (0.18 + 0.72 * k)); B.add(L.px + Math.cos(a) * r, yy, L.pz + Math.sin(a) * r, WARM, i % 3 ? -1 : k, 0.055); } continue; }
      const H = L.y1 - L.y0, tone = id & 1 ? WARM : ICE; for (let i = 0; i < 22; i++) { const u = i / 22, a = u * 5 * Math.PI * 2; B.add(L.px + Math.cos(a) * 0.17, L.y0 + 0.9 + u * Math.min(3.4, H * 0.5), L.pz + Math.sin(a) * 0.17, tone, i % 4 ? -1 : u, 0.045); }
      const to = this.links(L, l), m = to.find((o) => o.cross)?.q, A = L.o.q, ang = m ? Math.atan2(m.px - L.px, m.pz - L.pz) + Math.PI / 2 : Math.atan2(2 * (A[3] * A[1] + A[0] * A[2]), 1 - 2 * (A[1] * A[1] + A[2] * A[2])), sx = Math.cos(ang), sz = -Math.sin(ang), yy = L.y0 + Math.min(4.9, H * 0.68);
      // звезда или снежинка на столбе
      if (id % 3) for (let i = 0; i < 20; i++) { const v = i / 20 * 10, e = Math.floor(v), f = v - e, p = (k) => { const a = (k / 10) * Math.PI * 2 + Math.PI / 2, r = k % 2 ? 0.2 : 0.48; return [Math.cos(a) * r, Math.sin(a) * r]; }, a = p(e), b = p(e + 1), h = a[0] + (b[0] - a[0]) * f; B.add(L.px + sx * h, yy + a[1] + (b[1] - a[1]) * f, L.pz + sz * h, id % 3 === 1 ? GOLD : LIGHTS[0], -1, 0.055); }
      else for (let k = 0; k < 6; k++) for (let i = 1; i <= 4; i++) { const a = (k / 6) * Math.PI * 2, r = i * 0.13; B.add(L.px + sx * Math.cos(a) * r, yy + Math.sin(a) * r, L.pz + sz * Math.cos(a) * r, ICE, -1, 0.05); if (i === 3) for (const e of [-0.32, 0.32]) B.add(L.px + sx * Math.cos(a + e) * r * 1.12, yy + Math.sin(a + e) * r * 1.12, L.pz + sz * Math.cos(a + e) * r * 1.12, ICE, -1, 0.045); }
      for (const { q: m, cross } of to) {
        if (m.o.gone || (cross && done.has(m))) continue; if (cross) done.add(L);
        const d = Math.hypot(m.px - L.px, m.pz - L.pz), n = Math.round(d / 0.75), hang = cross ? 7.6 : 5.6, ya = Math.min(L.y1 - 0.5, L.y0 + hang), yb = Math.min(m.y1 - 0.5, m.y0 + hang); let px = L.px, py = ya, pz = L.pz;
        for (let i = 1; i <= n; i++) { const u = i / n, cx = L.px + (m.px - L.px) * u, cz = L.pz + (m.pz - L.pz) * u, cy = ya + (yb - ya) * u - 4 * u * (1 - u) * d * 0.04; B.line(px, py, pz, cx, cy, cz); if (i < n) B.add(cx, cy - 0.09, cz, cross ? LIGHTS[i % 5] : i % 2 ? WARM : tone, cross ? (i % 5) / 5 : -1, 0.075); px = cx; py = cy; pz = cz; }
      }
    }
    this.big.count = nb; this.small.count = ns; this.men.count = nm; this.stars.count = nst; for (const m of [this.big, this.small, this.men, this.stars]) m.instanceMatrix.needsUpdate = true; B.end(); this.lampsNow = l;
  }
  update(dt) {
    if (!G.world?.gta || !isNewYear()) { if (this.on) this.group.visible = false; return; }
    if (!this.on) this.init(); const pl = G.player, inside = !!G.interior || pl.y > 850; this.group.visible = !inside; if (inside) return;
    const u = this.bulbs.u; u.t.value = (u.t.value + dt) % 6283.2; u.h.value = G.renderer.domElement.height * 1.0; u.night.value = G.world.night || 0;
    if ((this.t += dt) < 0.6) return; this.t = 0; const cell = G.world.map.hdOf, key = Math.round(pl.x / 14) + '|' + Math.round(pl.z / 14) + '|' + (this.lampsNow || []).filter((l) => l.o.gone).length + '|' + [...cell.values()].reduce((n, c) => n + (c.st === 2 ? 1 : 0), 0);
    if (key !== this.key) { this.key = key; this.build(pl.x, pl.z, pl.y); }
  }
}
export const newYear = new NewYear();
export const nyNow = () => season().ny;
