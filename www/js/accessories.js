// Вещи на персонаже: корона, крылья, очки. Собираются из простых форм и садятся на голову или спину любой модели:
// размеры берутся у неё самой по вершинам, которые ведёт кость головы или спины.
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/addons/utils/BufferGeometryUtils.js';
import { A, createCharacter, freeCharacter } from './assets.js';

export const SLOT = { crown: 'head', halo: 'head', horns: 'head', tophat: 'head', santa: 'head', phones: 'head', cap: 'head', shades: 'face', pixel: 'face', wings: 'back', dwings: 'back', pack: 'back' };
const mats = {}, mat = (k, o) => (mats[k] ??= new THREE.MeshStandardMaterial(o));
const GOLD = () => mat('gold', { color: '#f2b632', metalness: 1, roughness: 0.22, envMapIntensity: 1.3 }), RED = () => mat('red', { color: '#c3142a', roughness: 0.6 }), BLACK = () => mat('black', { color: '#121216', roughness: 0.45, metalness: 0.2 }), WHITE = () => mat('white', { color: '#f3f3f6', roughness: 0.85 });
const at = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
const flat = (g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); return q; };
const mesh = (m, ...gs) => { const o = new THREE.Mesh(gs.length > 1 ? mergeGeometries(gs.map(flat)) : gs[0], m); o.castShadow = true; return o; };
const C = (r1, r2, h, n = 20, open = false) => new THREE.CylinderGeometry(r1, r2, h, n, 1, open), B = (x, y, z) => new THREE.BoxGeometry(x, y, z), S = (r, n = 14) => new THREE.SphereGeometry(r, n, Math.ceil(n * 0.7)), T = (r, t, a = Math.PI * 2) => new THREE.TorusGeometry(r, t, 8, 28, a);
// рог: трубка по дуге, к концу тоньше
function horn(pts, r) {
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 14, r, 8), p = g.attributes.position, n = 9, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= 14; i++) { c.set(0, 0, 0); for (let j = 0; j < n - 1; j++) c.add(v.fromBufferAttribute(p, i * n + j)); c.divideScalar(n - 1); for (let j = 0; j < n; j++) { v.fromBufferAttribute(p, i * n + j).sub(c).multiplyScalar(1 - (i / 14) * 0.94).add(c); p.setXYZ(i * n + j, v.x, v.y, v.z); } }
  g.computeVertexNormals(); return g;
}
const plate = (pts, d = 0.004) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); };
const mirror = (g) => { const m = g.clone().applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1)), q = m.index ? m.toNonIndexed() : m, p = q.attributes.position; for (let i = 0; i < p.count; i += 3) for (const a of Object.values(q.attributes)) { const n = a.itemSize; for (let j = 0; j < n; j++) { const t = a.array[(i + 1) * n + j]; a.array[(i + 1) * n + j] = a.array[(i + 2) * n + j]; a.array[(i + 2) * n + j] = t; } } return q; };
function feather(len, w) { const s = new THREE.Shape(); s.moveTo(0, 0); s.bezierCurveTo(w, len * 0.2, w, len * 0.75, 0, len); s.bezierCurveTo(-w * 0.8, len * 0.75, -w * 0.6, len * 0.2, 0, 0); return new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: false, curveSegments: 5 }); }

// w — половина ширины головы, h — её высота; начало координат — середина макушки (голова), переносица (лицо), между лопаток (спина); вперёд +Z
const MAKE = {
  crown: (w) => { const r = w * 0.98, n = 9, g = [at(C(r, r * 0.96, 0.035, 36, true), 0, 0, 0), at(T(r * 0.965, 0.006), 0, -0.016, 0, Math.PI / 2), at(T(r, 0.006), 0, 0.017, 0, Math.PI / 2)], gem = [], pearl = []; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; g.push(at(new THREE.ConeGeometry(0.021, 0.075, 4), Math.sin(a) * r, 0.05, Math.cos(a) * r, 0, a + Math.PI / 4, 0)); pearl.push(at(S(0.009, 8), Math.sin(a) * r, 0.09, Math.cos(a) * r)); (i % 2 ? pearl : gem).push(at(S(0.01, 8), Math.sin(a) * r * 1.02, 0, Math.cos(a) * r * 1.02)); }
    const o = new THREE.Group(), m = GOLD(); m.side = THREE.DoubleSide; o.add(mesh(m, ...g), mesh(mat('gem', { color: '#d3122c', roughness: 0.1, metalness: 0.3, emissive: '#5a0410' }), ...gem), mesh(mat('pearl', { color: '#fff4dc', roughness: 0.2, metalness: 0.4 }), ...pearl)); o.position.y = -0.028; return o; },
  halo: () => { const o = mesh(mat('halo', { color: '#fff1a8', emissive: '#ffd54a', emissiveIntensity: 2.2, roughness: 0.4 }), at(T(0.115, 0.011), 0, 0.1, -0.01, Math.PI / 2 - 0.12)); o.castShadow = false; return o; },
  horns: (w) => { const g = horn([[w * 0.55, -0.035, 0.03], [w * 1.0, 0.03, 0.04], [w * 1.15, 0.09, 0.02], [w * 0.8, 0.15, 0.03]], 0.022); return mesh(mat('horn', { color: '#6d0b14', roughness: 0.35, metalness: 0.25, emissive: '#2a0206' }), g, mirror(g)); },
  tophat: (w) => { const o = new THREE.Group(), r = w * 0.98; o.add(mesh(BLACK(), at(C(r * 1.08, r * 0.98, 0.17, 28), 0, 0.075, 0), at(C(r * 1.75, r * 1.75, 0.008, 32), 0, -0.012, 0)), mesh(RED(), at(C(r * 1.005, r * 0.995, 0.032, 28, true), 0, 0.008, 0))); o.position.y = -0.03; o.rotation.z = -0.06; return o; },
  santa: (w) => { const o = new THREE.Group(), r = w * 1.02; o.add(mesh(RED(), at(C(r * 0.62, r, 0.09, 22), 0, 0.045, 0), at(C(r * 0.3, r * 0.62, 0.08, 18), 0.012, 0.12, -0.012, -0.18, 0, -0.24), at(C(0.008, r * 0.3, 0.1, 14), 0.055, 0.165, -0.035, -0.35, 0, -1.15)), mesh(WHITE(), at(T(r, 0.021), 0, 0, 0, Math.PI / 2), at(S(0.027), 0.108, 0.176, -0.052))); o.position.y = -0.045; return o; },
  phones: (w, h) => { const o = new THREE.Group(), r = w * 1.1, y = -h * 0.5; o.add(mesh(BLACK(), at(T(r, 0.009, Math.PI), 0, y, 0, 0, 0, 0, 1, (0.012 - y) / r, 1), at(C(0.036, 0.036, 0.028, 18), r, y, 0, 0, 0, Math.PI / 2), at(C(0.036, 0.036, 0.028, 18), -r, y, 0, 0, 0, Math.PI / 2)), mesh(mat('neon', { color: '#ff3045', emissive: '#ff3045', emissiveIntensity: 1.4 }), at(T(0.027, 0.004), r + 0.015, y, 0, 0, Math.PI / 2), at(T(0.027, 0.004), -r - 0.015, y, 0, 0, Math.PI / 2))); return o; },
  cap: (w) => { const o = new THREE.Group(), r = w * 1.07, top = new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), brim = at(C(r * 0.98, r * 0.98, 0.009, 22), 0, 0, 0, 0, 0, 0, 0.86, 1, 0.95); o.add(mesh(BLACK(), at(top, 0, -0.045, -0.004, 0, 0, 0, 1, 0.86, 1.12)), mesh(RED(), at(brim, 0, -0.043, r * 0.95, 0.12), at(S(0.008, 8), 0, r * 0.86 - 0.045, 0))); return o; },
  shades: (w) => { const lens = plate([[0.007, 0.014], [0.03, 0.017], [0.052, 0.012], [0.055, -0.006], [0.044, -0.024], [0.026, -0.03], [0.011, -0.02], [0.005, 0]], 0.003), k = Math.max(0.9, w / 0.075), o = new THREE.Group(), arm = at(B(0.003, 0.004, 0.1), 0.066, 0.009, -0.05); o.add(mesh(mat('lens', { color: '#141014', metalness: 0.9, roughness: 0.08, envMapIntensity: 1.6 }), lens, mirror(lens)), mesh(GOLD(), at(B(0.02, 0.003, 0.004), 0, 0.012, 0.001), at(B(0.014, 0.003, 0.003), 0.06, 0.012, 0), at(B(0.014, 0.003, 0.003), -0.06, 0.012, 0), arm, mirror(arm))); o.scale.set(k, k, 1); return o; },
  pixel: (w) => { const u = Math.max(0.0095, w / 7.2), map = ['###############', ' ###w## ###w## ', ' #w#w## #w#w## ', '  ####   ####  '], b = [], l = []; map.forEach((s, y) => [...s].forEach((c, x) => { if (c !== ' ') (c === 'w' ? l : b).push(at(B(u, u, 0.012), (x - 7) * u, (0.9 - y) * u, 0)); })); const o = new THREE.Group(); o.add(mesh(BLACK(), ...b, at(B(0.004, u, 0.09), 7.2 * u, 0.9 * u, -0.045), at(B(0.004, u, 0.09), -7.2 * u, 0.9 * u, -0.045)), mesh(WHITE(), ...l)); return o; },
  wings: () => { const g = []; for (let row = 0; row < 3; row++) for (let i = 0; i < 9 - row; i++) { const k = i / 8, a = -0.35 - k * 1.75, len = (0.62 - k * 0.24) * (1 - row * 0.27); g.push(at(feather(len, 0.052), 0.05 + Math.sin(k * 1.4) * 0.26 * (1 - row * 0.12), 0.16 + Math.sin(k * 2.6) * 0.1 - row * 0.012, row * 0.009, 0, 0, a)); } const r = at(mergeGeometries(g.map(flat)), 0, 0, 0, 0, 0.42, 0), o = mesh(mat('wing', { color: '#fbfbff', roughness: 0.7, side: THREE.DoubleSide, emissive: '#3a3f4c', emissiveIntensity: 0.35 }), r, mirror(r)); return o; },
  dwings: () => { const web = plate([[0, 0.02], [0.13, 0.27], [0.33, 0.4], [0.62, 0.34], [0.5, 0.2], [0.47, 0.02], [0.35, 0.08], [0.27, -0.13], [0.18, 0], [0.09, -0.16], [0.03, -0.06]], 0.003), bone = (p) => horn(p, 0.011), rot = (x) => at(x, 0.02, 0, 0, 0, 0.42, 0), w = rot(web), bs = [bone([[0, 0, 0], [0.12, 0.25, 0], [0.33, 0.4, 0], [0.36, 0.47, 0.01]]), bone([[0.31, 0.38, 0], [0.45, 0.4, 0], [0.63, 0.34, 0]]), bone([[0.31, 0.38, 0], [0.42, 0.2, 0.004], [0.47, 0.02, 0]]), bone([[0.31, 0.38, 0], [0.3, 0.12, 0.004], [0.27, -0.13, 0]])].map(rot), o = new THREE.Group(); o.add(mesh(mat('web', { color: '#7d0f1c', roughness: 0.6, side: THREE.DoubleSide, emissive: '#2c0308', emissiveIntensity: 0.6 }), w, mirror(w)), mesh(mat('bone', { color: '#1d0c10', roughness: 0.45 }), ...bs, ...bs.map(mirror))); return o; },
  pack: () => { const o = new THREE.Group(), s = (x) => at(B(0.03, 0.32, 0.012), x, 0.02, 0.012); o.add(mesh(mat('pack', { color: '#23262e', roughness: 0.8 }), at(B(0.3, 0.38, 0.13), 0, 0, -0.072), at(B(0.26, 0.06, 0.11), 0, 0.2, -0.066), s(0.1), s(-0.1)), mesh(RED(), at(B(0.22, 0.15, 0.04), 0, -0.07, -0.155), at(B(0.1, 0.02, 0.02), 0, 0.225, -0.07)), mesh(GOLD(), at(B(0.05, 0.02, 0.012), 0, 0.005, -0.176))); return o; },
};
const built = new Map(), thing = (id, w, h) => { const k = `${id}:${Math.round(w * 200)}`; if (!built.has(k)) built.set(k, MAKE[id](w, h)); return built.get(k).clone(); };

// ---------- размеры головы и спины модели ----------
const fits = new Map(), _v = new THREE.Vector3();
function fitOf(key) {
  if (fits.has(key)) return fits.get(key); const ch = createCharacter(key); ch.group.updateMatrixWorld(true);
  const head = new THREE.Box3(), back = new THREE.Box3(), face = new THREE.Box3(), hp = ch.bones.Head.getWorldPosition(new THREE.Vector3()), sp = (ch.bones.Spine2 || ch.bones.Spine1 || ch.bones.Spine), sy = sp.getWorldPosition(new THREE.Vector3()).y, pts = [];
  ch.root.traverse((o) => {
    if (!o.isSkinnedMesh) return; const p = o.geometry.attributes.position, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, own = o.skeleton.bones.map((b) => { let q = b; while (q && q !== ch.bones.Head) q = q.parent; return !!q; });
    for (let i = 0; i < p.count; i++) { let best = 0, k = 0; for (let j = 0; j < 4; j++) { const w = sw.getComponent(i, j); if (w > best) { best = w; k = si.getComponent(i, j); } } o.getVertexPosition(i, _v).applyMatrix4(o.matrixWorld); if (own[k] && best > 0.5) { head.expandByPoint(_v); pts.push(_v.clone()); } else if (_v.y > sy - 0.05 && _v.y < hp.y - 0.08 && Math.abs(_v.x) < 0.16) back.expandByPoint(_v); }
  });
  if (head.isEmpty()) head.setFromCenterAndSize(hp, new THREE.Vector3(0.16, 0.24, 0.2));
  const H = head.max.y - hp.y, eye = hp.y + Math.min(0.08, Math.max(0.062, H * 0.36)); for (const q of pts) if (q.y > eye - 0.012 && q.y < eye + 0.05 && Math.abs(q.x - hp.x) < 0.05) face.expandByPoint(q);
  const r = { headInv: ch.bones.Head.matrixWorld.clone().invert(), backInv: sp.matrixWorld.clone().invert(), top: head.max.y, cx: (head.min.x + head.max.x) / 2, cz: (head.min.z + head.max.z) / 2, w: Math.min(0.13, Math.max(0.07, (head.max.x - head.min.x) / 2)), d: (head.max.z - head.min.z) / 2, h: H, eye, front: face.isEmpty() ? head.max.z : face.max.z, backY: sy + (hp.y - sy) * 0.42, backZ: back.isEmpty() ? hp.z - 0.12 : back.min.z, sp };
  r.sp = undefined; freeCharacter(ch); fits.set(key, r); return r;
}
// h — человек из makeHuman; list — номера вещей
export function wearThings(h, list) {
  for (const o of h.things || []) o.parent?.remove(o); h.things = []; const key = h.type; if (!list?.length || !A.chars[key]) return;
  let f; try { f = fitOf(key); } catch (e) { console.warn('[вещи]', key, e); return; }
  const spine = h.bones.Spine2 || h.bones.Spine1 || h.bones.Spine;
  for (const id of list) {
    const slot = SLOT[id]; if (!slot) continue; const o = new THREE.Group(), g = thing(id, f.w, f.h); o.add(g); if (slot === 'face') g.scale.multiplyScalar(0.9); const m = new THREE.Matrix4();
    if (slot === 'back') m.makeTranslation(0, f.backY, f.backZ - 0.004).premultiply(f.backInv); else { if (slot === 'head' && !['halo', 'phones'].includes(id)) g.scale.z *= Math.min(1.35, Math.max(1, f.d / f.w)); m.makeTranslation(f.cx, slot === 'face' ? f.eye : f.top, slot === 'face' ? f.front - 0.006 : f.cz).premultiply(f.headInv); }
    m.decompose(o.position, o.quaternion, o.scale); (slot === 'back' ? spine : h.bones.Head).add(o); o.userData.slot = slot; if (slot !== 'back') o.traverse((q) => { q.userData.head = true; }); h.things.push(o); // userData.head: от первого лица не видно
  }
}
// в машине спинка и крыша мешают: остаются только очки
export const thingsInCar = (h, inside) => { for (const o of h.things || []) o.visible = !inside || o.userData.slot === 'face'; };
export const newThing = (id) => thing(id, 0.085, 0.24);
