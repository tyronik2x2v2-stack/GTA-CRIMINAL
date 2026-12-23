// Навесные детали машин, как в GTA San Andreas: у каждой есть целый и битый вариант и своя петля.
// У машин GTA оба варианта взяты из их моделей (узлы *_ok и *_dam, набор «kit» в GLB).
// У остальных машин кузов один раз делится на такие же детали, а битый вариант — мятая копия.
import * as THREE from '../lib/three.module.min.js';
import { A } from './assets.js';
import { ensureDoors, clip } from './cardoors.js';

export const PANELS = ['hood', 'trunk', 'bump_F', 'bump_R', 'screen', 'door_L', 'door_R', 'door_RL', 'door_RR'];
export const LAMPS = ['lamp_FL', 'lamp_FR', 'lamp_RL', 'lamp_RR'];
const isGlass = (n) => /glass/i.test(n);
const under = (o, root, re) => { for (let p = o; p && p !== root; p = p.parent) if (re.test(p.name) || p.userData.door) return true; return false; };

// Деталь: pivot — петля в осях машины, ok/dam — что показывать; d мятая, o болтается, g оторвана
function panel(key, pivot, ok, dam) {
  const p = { key, pivot, ok, dam, d: 0, o: 0, g: 0, a: 0, w: 0, tear: 0, axis: null, sgn: 1, max: 0, min: 0 };
  pivot.updateMatrixWorld(true);
  const inv = pivot.matrixWorld.clone().invert(), box = new THREE.Box3(), b = new THREE.Box3(), M = new THREE.Matrix4();
  for (const o of ok.length ? ok : dam) o.traverse((m) => { if (m.isMesh) { m.geometry.boundingBox || m.geometry.computeBoundingBox(); box.union(b.copy(m.geometry.boundingBox).applyMatrix4(M.multiplyMatrices(inv, m.matrixWorld))); } });
  p.box = box; p.c = box.getCenter(new THREE.Vector3());
  const c = p.c;
  if (/^door/.test(key)) {
    // боковая дверь открывается наружу, задние створки фургона — назад
    const side = Math.abs(c.z) > Math.abs(c.x);
    p.axis = 'y'; p.sgn = side ? Math.sign(pivot.position.x * c.z) || 1 : Math.sign(c.x) || 1; p.max = 1.2;
  } else if (key === 'hood') { p.axis = 'x'; p.sgn = -1; p.max = 1.2; p.min = 0.06; }
  else if (key === 'trunk') { // крышка вверх или откидной борт вниз
    const tail = c.y > Math.abs(c.z); p.axis = 'x'; p.sgn = tail ? -1 : 1; p.max = tail ? 1.55 : 1.1; p.min = 0.05;
  } else if (/^bump/.test(key)) { p.axis = 'z'; p.sgn = c.x > 0 ? -1 : 1; p.max = 0.26; }
  return p;
}

// → { whole, kit, panels, lamps } или null: whole — целый кузов, kit — он же из отдельных деталей
export function buildParts(v) {
  if (v.spec.kind === 'bike') return null;
  const doors = ensureDoors(v), was = doors && [1, -1].map((s) => doors[s].rotation.y);
  if (doors) for (const s of [1, -1]) doors[s].rotation.y = 0;
  try { return (v.m.gta && ownParts(v, doors)) || cutParts(v, doors); }
  finally { if (doors) [1, -1].forEach((s, i) => { doors[s].rotation.y = was[i]; }); }
}

function ownParts(v, doors) {
  const root = v.m.root, src = root.getObjectByName('kit'), body = root.getObjectByName('body');
  if (!src || !body) return null;
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), panels = {}, lamps = {}, hang = new THREE.Group();
  hang.visible = false; root.add(hang);
  for (const g of [...src.children]) {
    if (/^lamp_/.test(g.name)) { lamps[g.name] = g; continue; }
    if (!/^P_/.test(g.name)) continue;
    const key = g.name.slice(2), M = inv.clone().multiply(g.matrixWorld), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const door = key === 'door_L' ? doors?.[1] : key === 'door_R' ? doors?.[-1] : null;
    const pivot = door || new THREE.Group(), at = new THREE.Vector3();
    M.decompose(at, q, s);
    const ok = door ? [...door.children] : [], dam = [];
    for (const o of [...g.children]) { o.quaternion.copy(q); o.scale.copy(s); pivot.add(o); (/_dam$/.test(o.name) ? dam : ok).push(o); o.visible = !/_dam$/.test(o.name); }
    if (!door) { pivot.position.copy(at); hang.add(pivot); }
    panels[key] = panel(key, pivot, ok, dam);
  }
  return { whole: [body], kit: [src, hang], panels, lamps };
}

// ---------- машины без готовых деталей ----------
const cache = new Map();
let shatter = null, scratch = null, dark = null, engine = null;
function shatterMat() {
  if (shatter) return shatter;
  for (const g of Object.values(A.cars)) g.scene.traverse((o) => { if (!shatter && o.isMesh && o.material?.name === 'Shatter') shatter = o.material; });
  if (shatter) return shatter;
  const c = document.createElement('canvas'), n = c.width = c.height = 128, x = c.getContext('2d');
  x.fillStyle = 'rgba(190,205,210,.35)'; x.fillRect(0, 0, n, n); x.strokeStyle = 'rgba(245,250,252,.9)';
  for (let i = 0; i < 26; i++) { const a = i / 26 * 6.283 + Math.sin(i * 7) * 0.1; x.beginPath(); x.moveTo(64, 64); for (let r = 14; r < 96; r += 14) x.lineTo(64 + Math.cos(a + Math.sin(i * r) * 0.1) * r, 64 + Math.sin(a + Math.sin(i * r) * 0.1) * r); x.stroke(); }
  for (let r = 10; r < 90; r += 13) { x.beginPath(); for (let i = 0; i <= 26; i++) { const a = i / 26 * 6.283, k = r * (0.9 + 0.2 * Math.abs(Math.sin(i * 5 + r))); x.lineTo(64 + Math.cos(a) * k, 64 + Math.sin(a) * k); } x.stroke(); }
  return (shatter = new THREE.MeshStandardMaterial({ name: 'Shatter', map: new THREE.CanvasTexture(c), transparent: true, roughness: 0.3, side: THREE.DoubleSide }));
}

const geo = (P, N, U) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(U), 2)); return g; };

// мятая копия детали; [металл с краской, места, где краска содрана]
function crumple(g, key) {
  const src = g.attributes.position.array, P = new Float32Array(src), hard = [];
  g.computeBoundingBox();
  const b = g.boundingBox, L = b.max.z - b.min.z || 1, W = b.max.x - b.min.x || 1;
  const wave = (x, y, z) => Math.sin(x * 6.1 + 1.3) * 0.5 + Math.sin(z * 7.3 + y * 5.1) * 0.3 + Math.sin((x + y - z) * 13.7) * 0.2;
  for (let i = 0; i < P.length; i += 3) {
    const x = src[i], y = src[i + 1], z = src[i + 2], n = wave(x, y, z);
    if (/^bump/.test(key)) { const e = Math.abs(x) / (W / 2); P[i + 2] -= Math.sign(z) * (0.03 + 0.1 * Math.max(0, n) + 0.05 * e); P[i + 1] += n * 0.03; }
    else if (key === 'hood' || key === 'trunk') { const t = (z - b.min.z) / L; P[i + 1] += (1 - Math.abs(t * 2 - 1)) * 0.09 + n * 0.035; P[i] += n * 0.02; }
    else { const s = Math.sign(x) || 1; P[i] -= s * (0.02 + 0.07 * Math.max(0, n)) * (y < b.max.y - 0.35 ? 1 : 0.3); P[i + 1] += n * 0.02; }
  }
  const out = [[[], [], []], [[], [], []]], a = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(), U = g.attributes.uv.array;
  for (let i = 0; i < P.length; i += 9) {
    a.fromArray(P, i); c.fromArray(P, i + 3).sub(a); d.fromArray(P, i + 6).sub(a); c.cross(d).normalize();
    const cx = (src[i] + src[i + 3] + src[i + 6]) / 3, cy = (src[i + 1] + src[i + 4] + src[i + 7]) / 3, cz = (src[i + 2] + src[i + 5] + src[i + 8]) / 3;
    const o = out[wave(cx * 3.7, cy * 5.3, cz * 3.1) > 0.7 ? 1 : 0];
    for (let k = 0; k < 9; k++) o[0].push(P[i + k]);
    for (let k = 0; k < 3; k++) o[1].push(c.x, c.y, c.z);
    for (let k = 0; k < 6; k++) o[2].push(U[i / 3 * 2 + k]);
  }
  return out.map((o) => (o[0].length ? geo(...o) : null));
}

function split(v, meshes) {
  if (cache.has(v.model)) return cache.get(v.model);
  const root = v.m.root, inv = root.matrixWorld.clone().invert(), M = new THREE.Matrix4(), N = new THREE.Matrix3(), t = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const list = meshes.map((o) => {
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    M.multiplyMatrices(inv, o.matrixWorld); N.getNormalMatrix(M);
    const P = new Float32Array(p.count * 3), Q = new Float32Array(p.count * 3), U = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { t.fromBufferAttribute(p, i).applyMatrix4(M).toArray(P, i * 3); if (n) t.fromBufferAttribute(n, i).applyMatrix3(N).normalize().toArray(Q, i * 3); if (u) { U[i * 2] = u.getX(i); U[i * 2 + 1] = u.getY(i); } }
    return { name: o.material.name || '', P, Q, U, inside: under(o, root, /^(interior|plate)$/) || /^(Interior|Dash|SeatAccent|Screen|Plate|Siren|MediumBlue)/i.test(o.material.name || '') };
  });
  // линии кузова: лобовое стекло, заднее стекло, колёсные арки
  const h = v.spec.h, wheels = v.m.wheels.map((w) => { const q = w.parent === root ? w : w.parent; return root.worldToLocal(q.getWorldPosition(new THREE.Vector3())); });
  const R = v.m.rollingRadius, wf = Math.max(...wheels.map((w) => w.z), v.spec.len * 0.28), wr = Math.min(...wheels.map((w) => w.z), -v.spec.len * 0.28);
  let cowl = -1e9, back = 1e9, zf = 0, zr = 0, hw = 0;
  const tri = (m, f) => { for (let i = 0; i < m.P.length; i += 9) { const P = m.P; e1.set(P[i + 3] - P[i], P[i + 4] - P[i + 1], P[i + 5] - P[i + 2]); e2.set(P[i + 6] - P[i], P[i + 7] - P[i + 1], P[i + 8] - P[i + 2]); e1.cross(e2).normalize(); f(i, (P[i] + P[i + 3] + P[i + 6]) / 3, (P[i + 1] + P[i + 4] + P[i + 7]) / 3, (P[i + 2] + P[i + 5] + P[i + 8]) / 3, e1); } };
  for (const m of list) if (!m.inside) tri(m, (i, x, y, z, n) => {
    if (z > zf) zf = z; if (z < zr) zr = z; if (Math.abs(x) > hw && y < h * 0.6) hw = Math.abs(x);
    if (isGlass(m.name) && y > h * 0.58 && Math.abs(x) < 0.5 && Math.abs(n.z) > Math.abs(n.x)) { if (n.z > 0) cowl = Math.max(cowl, z); else back = Math.min(back, z); }
  });
  if (cowl < 0) cowl = wf - R; if (back > 0) back = wr;
  let yh = 0, yn = 0; // высота капота у стекла
  for (const m of list) if (!m.inside && !isGlass(m.name)) tri(m, (i, x, y, z, n) => { if (n.y > 0.8 && Math.abs(x) < 0.4 && z > cowl + 0.1 && z < cowl + 0.5 && y > h * 0.4) { yh += y; yn++; } });
  yh = yn ? yh / yn : h * 0.65;
  // разрезать треугольники по линиям деталей, чтобы края были ровными
  const F = wf + R + 0.07, B = wr - R - 0.07, Y = yh * 0.68, side = hw * 0.86, upper = (q) => q[1] > yh - 0.4 && q[1] < yh + 0.25;
  const lines = [[(q) => q[2] - F], [(q) => B - q[2]], [(q) => q[1] - Y, (q) => q[2] > F || q[2] < B], [(q) => q[2] - cowl + 0.03, upper], [(q) => back + 0.03 - q[2], upper], [(q) => q[0] - side, upper], [(q) => -side - q[0], upper]];
  for (const m of list) {
    if (m.inside || isGlass(m.name)) continue;
    const P = [], Q = [], U = [];
    for (let i = 0; i < m.P.length; i += 9) {
      let polys = [[0, 1, 2].map((k) => [...m.P.subarray(i + k * 3, i + k * 3 + 3), ...m.Q.subarray(i + k * 3, i + k * 3 + 3), m.U[(i / 3 + k) * 2], m.U[(i / 3 + k) * 2 + 1]])];
      for (const [f, near] of lines) polys = polys.flatMap((q) => { if (near && !q.some(near)) return [q]; let a = 0, b = 0; for (const t of q) { const d = f(t); if (d > 1e-4) a = 1; else if (d < -1e-4) b = 1; } return a && b ? clip(q, f).filter(Boolean) : [q]; });
      for (const q of polys) for (let k = 1; k < q.length - 1; k++) for (const t of [q[0], q[k], q[k + 1]]) { P.push(t[0], t[1], t[2]); Q.push(t[3], t[4], t[5]); U.push(t[6], t[7]); }
    }
    m.P = new Float32Array(P); m.Q = new Float32Array(Q); m.U = new Float32Array(U);
  }
  const zone = (m, x, y, z, n) => {
    if (m.inside) return 'shell';
    if (/^(HeadLight|TailLight|TailLens|Indicator|Reverse)$/.test(m.name)) return `lamp_${z > 0 ? 'F' : 'R'}${x > 0 ? 'L' : 'R'}`;
    if (isGlass(m.name)) return y > h * 0.56 && n.z > Math.abs(n.x) && z > 0 ? 'screen' : 'shell';
    if (z > F && y < Y) return 'bump_F';
    if (z < B && y < Y) return 'bump_R';
    if (n.y > 0.35 && Math.abs(x) < side && y > yh - 0.4 && y < yh + 0.25) { if (z > cowl - 0.03 && zf - cowl > 0.5) return 'hood'; if (z < back + 0.03 && back - zr > 0.35 && v.model !== 'pickup') return 'trunk'; }
    return 'shell';
  };
  const out = list.map((m) => {
    const b = {};
    tri(m, (i, x, y, z, n) => { const o = b[zone(m, x, y, z, n)] ??= [[], [], []]; for (let k = 0; k < 9; k++) { o[0].push(m.P[i + k]); o[1].push(m.Q[i + k]); } for (let k = 0; k < 6; k++) o[2].push(m.U[i / 3 * 2 + k]); });
    const r = {};
    for (const [k, o] of Object.entries(b)) r[k] = { ok: geo(...o) };
    return r;
  });
  // петли по габаритам деталей
  const hinge = {}, box = {};
  for (const r of out) for (const k in r) { r[k].ok.computeBoundingBox(); (box[k] ??= new THREE.Box3()).union(r[k].ok.boundingBox); }
  for (const k in box) { const b = box[k]; hinge[k] = k === 'hood' ? [0, yh, b.min.z] : k === 'trunk' ? [0, b.max.y, b.max.z] : /^bump/.test(k) ? [b.min.x + 0.1, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2] : [0, 0, 0]; }
  for (const r of out) for (const k in r) if (k === 'screen') {
    const g = r[k].ok.clone(), P = g.attributes.position.array, U = g.attributes.uv.array, b = box[k];
    for (let i = 0; i < P.length / 3; i++) { U[i * 2] = (P[i * 3] - b.min.x) / (b.max.x - b.min.x); U[i * 2 + 1] = (P[i * 3 + 1] - b.min.y) / (b.max.y - b.min.y); }
    r[k].dam = [g];
  } else if (hinge[k] && PANELS.includes(k)) { r[k].dam = crumple(r[k].ok, k); for (const g of [r[k].ok, ...r[k].dam]) g?.translate(...hinge[k].map((q) => -q)); }
  const res = { out, hinge, box };
  cache.set(v.model, res);
  return res;
}

function cutParts(v, doors) {
  const root = v.m.root, meshes = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (o.isMesh && !Array.isArray(o.material) && !under(o, root, /^wheel_/)) meshes.push(o); });
  const S = split(v, meshes), kit = new THREE.Group(), panels = {}, lamps = {}, piv = {};
  scratch ??= new THREE.MeshStandardMaterial({ name: 'Scratch', color: '#4b4a48', roughness: 0.75, metalness: 0.5 });
  dark ??= new THREE.MeshStandardMaterial({ name: 'Bay', color: '#0c0c0e', roughness: 0.95 });
  engine ??= new THREE.MeshStandardMaterial({ name: 'Engine', color: '#3a3c40', roughness: 0.5, metalness: 0.7 });
  kit.name = 'kit'; kit.visible = false; root.add(kit);
  const put = (to, g, mat, o) => { const m = new THREE.Mesh(g, mat); m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; to.add(m); return m; };
  meshes.forEach((o, i) => {
    for (const [k, r] of Object.entries(S.out[i])) {
      if (/^lamp/.test(k)) { put(lamps[k] ??= new THREE.Group(), r.ok, o.material, o); continue; }
      if (!r.dam) { put(kit, r.ok, o.material, o); continue; }
      const p = piv[k] ??= { g: new THREE.Group(), ok: [], dam: [] };
      p.g.position.set(...S.hinge[k]);
      p.ok.push(put(p.g, r.ok, o.material, o));
      r.dam.forEach((g, j) => { if (g) { const m = put(p.g, g, k === 'screen' ? shatterMat() : j ? scratch : o.material, o); m.visible = false; p.dam.push(m); } });
    }
  });
  for (const k in lamps) kit.add(lamps[k]);
  for (const [k, p] of Object.entries(piv)) {
    kit.add(p.g); panels[k] = panel(k, p.g, p.ok, p.dam);
    if (k === 'screen') continue;
    // тёмная ниша под деталью: видна, когда деталь открыта или оторвана
    const b = S.box[k], sx = (b.max.x - b.min.x) * 0.84, sz = (b.max.z - b.min.z) * 0.86, f = new THREE.Group(), z = (b.max.z + b.min.z) / 2;
    if (/^bump/.test(k)) { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, (b.max.y - b.min.y) * 0.7, sz * 0.6), dark); m.position.set(0, (b.max.y + b.min.y) / 2, z - Math.sign(z) * sz * 0.22); f.add(m); }
    else {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.2, sz), dark); m.position.set(0, b.min.y - 0.12, z); f.add(m);
      if (k === 'hood') { const e = new THREE.Mesh(new THREE.BoxGeometry(sx * 0.5, 0.2, sz * 0.5), engine); e.position.set(0, b.min.y - 0.06, z); f.add(e); }
    }
    f.visible = false; kit.add(f); panels[k].fill = f;
  }
  // двери уже вырезаны cardoors.js: битый вариант — мятая копия наружных панелей
  if (doors) for (const s of [1, -1]) {
    const pivot = doors[s], ok = [...pivot.children], dam = [];
    for (const o of ok) {
      if (!o.isMesh) continue;
      const key = `${v.model}|${s}|${o.geometry.uuid}`;
      if (!cache.has(key)) { const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); g.translate(s * 0.9, 0, 0); const r = isGlass(o.material.name || '') || o.name === 'interior' ? [g] : crumple(g, 'door'); for (const q of r) q?.translate(-s * 0.9, 0, 0); cache.set(key, r); }
      cache.get(key).forEach((g, j) => { if (g) { const m = put(pivot, g, isGlass(o.material.name || '') ? shatterMat() : j ? scratch : o.material, o); m.name = o.name; m.visible = false; dam.push(m); } });
    }
    const k = s > 0 ? 'door_L' : 'door_R';
    panels[k] = panel(k, pivot, ok, dam);
  }
  return { whole: meshes, kit: [kit], panels, lamps };
}
