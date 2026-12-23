// Открывающиеся двери: проём вырезается из кузова по линиям двери и вешается на петлю.
// Разрез считается один раз на модель, у каждой машины свои только шарниры и меши.
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/addons/utils/BufferGeometryUtils.js';

// Линии передней двери: zf — петля, zr — задний край, y0 — порог; hip/x — где сидит водитель (метры, нос в +Z)
const SPEC = {
  hatch: { zf: 0.48, zr: -0.93, y0: 0.38, hip: -0.42 },
  sedan: { zf: 0.815, zr: -0.06, y0: 0.38, hip: 0 },
  taxi: { zf: 0.815, zr: -0.06, y0: 0.38, hip: 0 },
  police: { zf: 0.815, zr: -0.06, y0: 0.38, hip: 0 },
  suv: { zf: 0.8, zr: -0.19, y0: 0.5, hip: 0 },
  sport: { zf: 0.53, zr: -0.62, y0: 0.27, hip: -0.5 },
  muscle: { zf: 0.58, zr: -0.82, y0: 0.36, hip: -0.52 },
  van: { zf: 1.97, zr: 1.23, y0: 1.0, hip: 1.12 },
  pickup: { zf: 0.87, zr: 0.25, y0: 0.55, hip: 0.1 },
  lux: { zf: 0.95, zr: -0.055, y0: 0.38, hip: 0.14 },
  m5f90: { zf: 0.905, zr: -0.19, y0: 0.35, hip: -0.02, cards: true },
  humvee: { zf: 0.98, zr: -0.13, y0: 0.4, hip: 0.15, side: [0.86, 0.72, 1.16, 1.62] },
};
export const doorSpec = (model) => SPEC[model] || null;
export const OPEN = 1.12; // угол полностью открытой двери

const isGlass = (n) => /glass/i.test(n);
const skipNode = (o, root) => { for (let p = o; p && p !== root; p = p.parent) if (/^wheel_/.test(p.name)) return true; return false; };

// отрезать от многоугольника часть внутри плоскости: [внутри, снаружи]; вершина — массив чисел, x,y,z первые
export function clip(poly, f) {
  const a = [], b = [], n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n], dp = f(p), dq = f(q);
    (dp >= 0 ? a : b).push(p);
    if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) {
      const t = dp / (dp - dq), m = p.map((v, k) => v + (q[k] - v) * t);
      a.push(m); b.push(m);
    }
  }
  return [a.length > 2 ? a : null, b.length > 2 ? b : null];
}

const cache = new Map();
function cut(model, root) {
  if (cache.has(model)) return cache.get(model);
  const S = SPEC[model];
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), M = new THREE.Matrix4(), v = new THREE.Vector3();
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  // линия бокового стекла: у пояса и у крыши
  let side = S.side;
  if (!side) {
    let xb = 0, xt = 0, yb = 9, yt = 0;
    const P = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const o of meshes) {
      if (!isGlass(o.material?.name || '') || skipNode(o, root)) continue;
      M.multiplyMatrices(inv, o.matrixWorld);
      const p = o.geometry.attributes.position, ix = o.geometry.index, cnt = ix ? ix.count : p.count;
      for (let i = 0; i < cnt; i += 3) {
        const at = (k, t) => t.fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).applyMatrix4(M);
        at(0, a); at(1, b); at(2, c);
        n.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
        if (n.x < 0.6) continue;
        for (const q of [a, b, c]) if (q.x > 0 && q.x < 1.0 && q.z < S.zf && q.z > S.zr - 0.1) P.push([q.x, q.y]);
      }
    }
    for (const [x, y] of P) { if (y < yb) { yb = y; xb = x; } if (y > yt) { yt = y; xt = x; } }
    side = P.length ? [xb, xt, yb, yt] : [0.8, 0.65, 0.95, 1.35];
  }
  const [xb, xt, yb, yt] = side, top = yt + 0.035, slope = (xt - xb) / Math.max(0.1, yt - yb);
  // ширина борта снаружи — для петли и точки, где стоит персонаж
  let W = 0;
  for (const o of meshes) {
    if (skipNode(o, root) || isGlass(o.material?.name || '')) continue;
    M.multiplyMatrices(inv, o.matrixWorld);
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(M); if (v.z < S.zf - 0.25 && v.z > S.zr && v.y > S.y0 && v.y < yb && v.x < 1.2) W = Math.max(W, v.x); }
  }
  const inX = (y) => (y < yb ? xb - 0.1 : xb + slope * (y - yb) - 0.055);
  const result = [];
  meshes.forEach((o, index) => {
    const name = o.material?.name || '';
    if (Array.isArray(o.material) || skipNode(o, root) || /^(Plate|HeadLight|TailL|Tail|Reverse|Siren|MediumBlue)/.test(name)) return;
    const g = o.geometry, names = Object.keys(g.attributes).filter((n) => ['position', 'normal', 'uv'].includes(n));
    const p = g.attributes.position, ix = g.index, cnt = ix ? ix.count : p.count;
    M.multiplyMatrices(inv, o.matrixWorld);
    const N = new THREE.Matrix3().getNormalMatrix(M), pos = new Float32Array(p.count * 3), nrm = g.attributes.normal ? new Float32Array(p.count * 3) : null;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(M).toArray(pos, i * 3);
      if (nrm) v.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(N).normalize().toArray(nrm, i * 3);
    }
    const uv = g.attributes.uv, get = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], ...(nrm ? [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]] : [0, 1, 0]), ...(uv ? [uv.getX(i), uv.getY(i)] : [0, 0])];
    const soup = { b: [], 1: [], '-1': [] };
    let any = false;
    const put = (list, poly) => { if (poly) for (let k = 1; k < poly.length - 1; k++) list.push(poly[0], poly[k], poly[k + 1]); };
    for (let i = 0; i < cnt; i += 3) {
      const id = [0, 1, 2].map((k) => (ix ? ix.getX(i + k) : i + k));
      const X = id.map((j) => pos[j * 3]), Y = id.map((j) => pos[j * 3 + 1]), Z = id.map((j) => pos[j * 3 + 2]);
      const s = X[0] + X[1] + X[2] > 0 ? 1 : -1;
      const tri = id.map(get);
      let door = Math.min(...Z) < S.zf && Math.max(...Z) > S.zr && Math.max(...Y) > S.y0 && Math.min(...Y) < top && Math.max(...X.map((x) => x * s)) > xt - 0.12;
      if (door && isGlass(name)) { // лобовое и заднее стекло остаются на кузове
        const ux = X[1] - X[0], uy = Y[1] - Y[0], uz = Z[1] - Z[0], wx = X[2] - X[0], wy = Y[2] - Y[0], wz = Z[2] - Z[0];
        const nx = Math.abs(uy * wz - uz * wy), nz = Math.abs(ux * wy - uy * wx), ny = Math.abs(uz * wx - ux * wz);
        door = nx > nz && nx > ny;
      }
      if (!door) { soup.b.push(...tri); continue; }
      let rest = tri;
      for (const f of [(q) => S.zf - q[2], (q) => q[2] - S.zr, (q) => q[1] - S.y0, (q) => top - q[1]]) {
        const [a, b] = clip(rest, f); put(soup.b, b); rest = a; if (!rest) break;
      }
      if (!rest) continue;
      const low = clip(rest, (q) => yb - q[1]);
      low.forEach((poly, up) => {
        if (!poly) return;
        const [a, b] = clip(poly, (q) => q[0] * s - (up ? inX(Math.max(q[1], yb + 1e-4)) : xb - 0.1));
        put(soup.b, b);
        if (a) { put(soup[s], a); any = true; }
      });
    }
    if (!any) return;
    const make = (list, hx = 0, hz = 0) => {
      if (!list.length) return null;
      const n = list.length, P = new Float32Array(n * 3), Q = new Float32Array(n * 3), U = new Float32Array(n * 2);
      list.forEach((q, i) => { P[i * 3] = q[0] - hx; P[i * 3 + 1] = q[1] - (hx ? S.y0 : 0); P[i * 3 + 2] = q[2] - hz; const l = Math.hypot(q[3], q[4], q[5]) || 1; Q[i * 3] = q[3] / l; Q[i * 3 + 1] = q[4] / l; Q[i * 3 + 2] = q[5] / l; U[i * 2] = q[6]; U[i * 2 + 1] = q[7]; });
      const r = new THREE.BufferGeometry();
      r.setAttribute('position', new THREE.BufferAttribute(P, 3)); r.setAttribute('normal', new THREE.BufferAttribute(Q, 3));
      if (names.includes('uv')) r.setAttribute('uv', new THREE.BufferAttribute(U, 2));
      return r;
    };
    // кузов без дверей — снова в координатах самого меша
    const back = M.clone().invert(), body = make(soup.b); body?.applyMatrix4(back);
    result.push({ index, body, 1: make(soup[1], W, S.zf), '-1': make(soup['-1'], -W, S.zf), inner: /^(Interior|Dash|SeatAccent)/.test(name) });
  });
  // внутренняя сторона двери: та же форма, вывернутая внутрь и сдвинутая на толщину двери
  const inner = {};
  for (const s of [1, -1]) {
    const parts = [];
    for (const r of result) {
      if (!r[s] || r.inner || isGlass(meshes[r.index].material.name)) continue;
      const g = r[s].clone(); g.deleteAttribute('uv');
      const P = g.attributes.position.array, Q = g.attributes.normal.array;
      for (let i = 0; i < P.length; i += 9) for (const A of [P, Q]) for (let k = 0; k < 3; k++) { const t = A[i + 3 + k]; A[i + 3 + k] = A[i + 6 + k]; A[i + 6 + k] = t; }
      for (let i = 0; i < P.length; i += 3) { P[i] -= s * 0.05; Q[i] *= -1; Q[i + 1] *= -1; Q[i + 2] *= -1; }
      parts.push(g);
    }
    inner[s] = parts.length ? mergeGeometries(parts) : null;
  }
  const out = { parts: result, inner, W, S, top };
  cache.set(model, out);
  return out;
}

let cardMat = null;
// Заменить у машины кузов на разрезанный и навесить две передние двери. Вызывается при посадке и при первой аварии.
export function ensureDoors(v) {
  if (v.doors !== undefined) return v.doors;
  v.doors = null;
  if (v.m.gta) return ownDoors(v);
  if (v.spec.kind === 'bike' || !SPEC[v.model] || v.m.assetFallback) return null;
  try {
    const root = v.m.root, D = cut(v.model, root), meshes = [];
    root.traverse((o) => { if (o.isMesh) meshes.push(o); });
    const doors = { S: D.S, W: D.W, top: D.top };
    cardMat ??= new THREE.MeshStandardMaterial({ name: 'Interior', color: '#1c1d20', roughness: 0.85, metalness: 0.05 });
    for (const s of [1, -1]) {
      const pivot = new THREE.Group();
      pivot.name = s > 0 ? 'door_L' : 'door_R';
      pivot.position.set(s * D.W, D.S.y0, D.S.zf);
      pivot.userData = { door: true, open: 0, s };
      root.add(pivot);
      doors[s] = pivot;
    }
    for (const r of D.parts) {
      const o = meshes[r.index];
      if (r.body) o.geometry = r.body; else o.removeFromParent();
      for (const s of [1, -1]) if (r[s]) {
        const m = new THREE.Mesh(r[s], o.material);
        m.name = r.inner ? 'interior' : 'panel';
        m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow;
        doors[s].add(m);
      }
    }
    for (const s of [1, -1]) if (D.inner[s]) { const m = new THREE.Mesh(D.inner[s], cardMat); m.name = 'interior'; doors[s].add(m); }
    v.doors = doors;
  } catch (e) { console.warn('Двери не подготовлены', v.model, e); }
  return v.doors;
}

// У машин GTA двери — отдельные детали: остаётся перевесить их на петли в осях машины
function ownDoors(v) {
  const root = v.m.root, L = root.getObjectByName('door_L'), R = root.getObjectByName('door_R');
  if (!L || !R) return null;
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), doors = {};
  for (const [s, o] of [[1, L], [-1, R]]) {
    const M = inv.clone().multiply(o.matrixWorld), pivot = new THREE.Group();
    pivot.name = s > 0 ? 'hinge_L' : 'hinge_R';
    pivot.userData = { door: true, open: 0, s };
    M.decompose(pivot.position, o.quaternion, o.scale);
    o.position.set(0, 0, 0);
    pivot.add(o); root.add(pivot);
    doors[s] = pivot;
  }
  v.doors = doors;
  return doors;
}

export function setDoor(v, s, k) {
  const p = v.doors?.[s];
  if (!p) return;
  p.userData.open = k;
  p.userData.hold = performance.now(); // дверь в руках у человека — сама не качается
  p.rotation.y = -s * OPEN * k;
}

// Где сидит человек: таз в координатах машины. seat: 0 водитель, 1 рядом, 2–3 сзади
const HIP = { hatch: [0.36, 0.58], sedan: [0.37, 0.58], taxi: [0.37, 0.58], police: [0.37, 0.58], suv: [0.4, 0.84], sport: [0.36, 0.47], muscle: [0.38, 0.51], van: [0.45, 1.0], pickup: [0.4, 0.79], lux: [0.4, 0.57], m5f90: [0.38, 0.56], humvee: [0.45, 0.9] };
export function seatOf(v, seat = 0) {
  const own = v.m.seat;
  if (v.spec.kind === 'bike') return { x: own?.x || 0, y: own?.y ?? 0.9, z: (own?.z ?? -0.2) - (seat ? 0.35 : 0) };
  if (seat > 1 && v.m.back) return { ...v.m.back, x: seat === 3 ? -v.m.back.x : v.m.back.x };
  const [x, y] = own ? [own.x, own.y] : HIP[v.model] || [0.38, 0.52], z = own?.z ?? SPEC[v.model]?.hip ?? 0;
  return { x: seat === 1 || seat === 3 ? -x : x, y, z: z - (seat > 1 ? 0.85 : 0) };
}
