// Разрушение автомобилей как на GTA RP: вмятины и сминание кузова, царапины краски,
// трещины и выбитые стёкла, пробитые шины и отлетающие колёса, капот и багажник,
// разбитые фары, дым, пожар и взрыв. Состояние компактно передаётся по сети.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp, rand } from './state.js';
import { FX } from './fx.js';
import { ensureDoors, setDoor } from './cardoors.js';

export const HP_MAX = 1000;
const MAX_DENT = 0.75;          // максимальное смещение вершины от исходной позиции, м
const HP_PER_SEV = 520;         // потеря прочности при ударе силой 1.0
const SMOKE_HP = 500;           // ниже — из-под капота идёт дым
const SKIP_NODE = /^(wheel_|interior$|tub$|VX_BMW_WHEEL)/;
const SKIP_MAT = /^(Tire|Rim|Brake|Caliper|Interior|Dash|SeatAccent|Screen|Rim_|M_Rim|EXT_Tyre|sticker)/i;
const GLASS = /glass/i;
const PAINT = /^(Paint|Carpaint)$/;
const LAMP = /^(HeadLight|TailLight|TailLens|Indicator|Reverse)$/;

// ---------- вспомогательное ----------
export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };

// Квантование удара: одинаково для локального применения и для передачи по сети
export function quantize(e) {
  const q = (v, k) => Math.round(v * k) / k;
  const o = { x: q(e.x, 20), y: q(e.y, 20), z: q(e.z, 20), dx: q(e.dx, 100), dy: q(e.dy, 100), dz: q(e.dz, 100), sev: q(e.sev, 100), scrape: e.scrape ? 1 : 0, seed: (e.seed >>> 0) % 1000000 };
  const l = Math.hypot(o.dx, o.dy, o.dz) || 1;
  o.dx /= l; o.dy /= l; o.dz /= l;
  return o;
}

// геометрия -> без индекса, со всеми нужными атрибутами
function flatten(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') g.deleteAttribute(n);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
// одно деление треугольников на 4 — больше вершин, чтобы вмятина получалась гладкой
function subdivide(geo) {
  const names = Object.keys(geo.attributes);
  const tris = geo.attributes.position.count / 3;
  const out = new THREE.BufferGeometry();
  for (const nm of names) {
    const a = geo.attributes[nm], k = a.itemSize, src = a.array, dst = new Float32Array(tris * 12 * k);
    let o = 0;
    const mid = (i, j) => { const r = []; for (let c = 0; c < k; c++) r.push((src[i * k + c] + src[j * k + c]) * 0.5); if (nm === 'normal') { const l = Math.hypot(r[0], r[1], r[2]) || 1; r[0] /= l; r[1] /= l; r[2] /= l; } return r; };
    const put = (v) => { for (let c = 0; c < k; c++) dst[o++] = v[c]; };
    const get = (i) => { const r = []; for (let c = 0; c < k; c++) r.push(src[i * k + c]); return r; };
    for (let t = 0; t < tris; t++) {
      const i0 = t * 3, i1 = t * 3 + 1, i2 = t * 3 + 2;
      const A = get(i0), B = get(i1), C = get(i2), AB = mid(i0, i1), BC = mid(i1, i2), CA = mid(i2, i0);
      put(A); put(AB); put(CA); put(AB); put(B); put(BC); put(CA); put(BC); put(C); put(AB); put(BC); put(CA);
    }
    out.setAttribute(nm, new THREE.BufferAttribute(dst, k));
  }
  return out;
}
// разбить геометрию по ключу треугольника: pred(cx,cy,cz,nx,ny,nz) -> строка/ключ
function splitGeo(geo, pred) {
  const P = geo.attributes.position.array, names = Object.keys(geo.attributes);
  const buckets = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let t = 0; t < P.length / 9; t++) {
    a.fromArray(P, t * 9); b.fromArray(P, t * 9 + 3); c.fromArray(P, t * 9 + 6);
    n.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
    const key = pred((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3, n.x, n.y, n.z);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(t);
  }
  const res = new Map();
  for (const [key, ids] of buckets) {
    const g = new THREE.BufferGeometry();
    for (const nm of names) {
      const at = geo.attributes[nm], k = at.itemSize, dst = new Float32Array(ids.length * 3 * k);
      ids.forEach((t, i) => dst.set(at.array.subarray(t * 3 * k, t * 3 * k + 3 * k), i * 3 * k));
      g.setAttribute(nm, new THREE.BufferAttribute(dst, k));
    }
    res.set(key, g);
  }
  return res;
}

// Деформируемая часть кузова
class Part {
  constructor(mesh, kind, origin) {
    this.mesh = mesh; this.kind = kind;
    const g = mesh.geometry;
    this.pos = g.attributes.position; this.nor = g.attributes.normal; this.col = g.attributes.color || null;
    this.orig = new Float32Array(this.pos.array);
    this.origN = new Float32Array(this.nor.array);
    this.ox = origin?.x || 0; this.oy = origin?.y || 0; this.oz = origin?.z || 0;
    this.touched = new Uint8Array(this.pos.count);
  }
}

// Вмятина: смещает вершины вокруг точки удара в сторону удара, сминает и затемняет краску
export function dentPart(pt, ev, S = 1) {
  const pos = pt.pos.array, orig = pt.orig, col = pt.col ? pt.col.array : null, n = pt.pos.count;
  const sc = !!ev.scrape;
  const R = sc ? 0.45 + 0.35 * ev.sev : clamp(0.5 + 0.85 * Math.pow(ev.sev, 0.7), 0.5, 1.8) * S;
  const depth = sc ? 0.015 + 0.05 * ev.sev : clamp(0.06 + 0.4 * ev.sev, 0.05, 0.6) * S;
  let ax = 1, ay = 1.25, az = 1;
  if (sc) { if (Math.abs(ev.dx) > Math.abs(ev.dz)) az = 0.45; else ax = 0.45; }
  const R2 = R * R, { x: cx, y: cy, z: cz, dx, dy, dz } = ev;
  let any = false;
  for (let i = 0; i < n; i++) {
    const k = i * 3;
    const px = pos[k] + pt.ox, py = pos[k + 1] + pt.oy, pz = pos[k + 2] + pt.oz;
    const qx = (px - cx) * ax, qy = (py - cy) * ay, qz = (pz - cz) * az;
    const d2 = qx * qx + qy * qy + qz * qz;
    if (d2 >= R2) continue;
    const t = 1 - Math.sqrt(d2) / R, w = t * t * (3 - 2 * t);
    const gx = orig[k] + pt.ox, gy = orig[k + 1] + pt.oy, gz = orig[k + 2] + pt.oz;
    const n1 = hash3(gx, gy, gz), n2 = hash3(gy + 3.1, gz + 1.7, gx + 5.3), n3 = hash3(gz + 7.3, gx + 2.9, gy + 4.1);
    const amp = depth * w * (0.8 + 0.2 * n1);
    let mx = dx * amp, my = dy * amp * 0.9, mz = dz * amp;
    if (!sc) {
      const lat = depth * w * 0.3;
      let jx = n1 * lat, jy = n2 * lat, jz = n3 * lat;
      const jd = (jx * dx + jy * dy + jz * dz) * 0.7;
      jx -= dx * jd; jy -= dy * jd; jz -= dz * jd;
      const rx = px - cx, ry = py - cy, rz = pz - cz, rd = rx * dx + ry * dy + rz * dz, sq = 0.14 * w;
      mx += jx - (rx - dx * rd) * sq; my += jy - (ry - dy * rd) * sq; mz += jz - (rz - dz * rd) * sq;
    }
    pos[k] += mx; pos[k + 1] += my; pos[k + 2] += mz;
    const ex = pos[k] - orig[k], ey = pos[k + 1] - orig[k + 1], ez = pos[k + 2] - orig[k + 2], el = Math.hypot(ex, ey, ez);
    if (el > MAX_DENT) { const f = MAX_DENT / el; pos[k] = orig[k] + ex * f; pos[k + 1] = orig[k + 1] + ey * f; pos[k + 2] = orig[k + 2] + ez * f; }
    if (col) {
      const a = clamp(w * (sc ? 0.9 : 0.35 + 0.5 * ev.sev), 0, 0.88);
      col[k] = col[k] * (1 - a) + a * 0.14; col[k + 1] = col[k + 1] * (1 - a) + a * 0.14; col[k + 2] = col[k + 2] * (1 - a) + a * 0.14;
    }
    pt.touched[i] = 1; any = true;
  }
  if (!any) return;
  // у смятых треугольников — плоские нормали (рваный металл)
  const nor = pt.nor.array;
  for (let t = 0; t < n; t += 3) {
    if (!(pt.touched[t] | pt.touched[t + 1] | pt.touched[t + 2])) continue;
    const a = t * 3, b = a + 3, c = a + 6;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const o of [a, b, c]) { nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz; }
    pt.touched[t] = pt.touched[t + 1] = pt.touched[t + 2] = 0;
  }
  pt.pos.needsUpdate = true; pt.nor.needsUpdate = true;
  if (pt.col) pt.col.needsUpdate = true;
}

// Текстура трещин для эмиссии на стекле
const crackCache = {};
function crackTexture(dense) {
  if (typeof document === 'undefined') return null;
  const key = dense ? 'd' : 's';
  if (crackCache[key]) return crackCache[key];
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#fff'; g.lineCap = 'round';
  const arms = dense ? 22 : 11, reach = dense ? 64 : 40;
  const r = rng(dense ? 7 : 3);
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * 6.283 + r() * 0.3;
    let x = 64, y = 64, len = reach * (0.55 + r() * 0.45);
    g.lineWidth = dense ? 1.4 : 1.8;
    g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 4; s++) { const aa = a + (r() - 0.5) * 0.35; x += Math.cos(aa) * len / 4; y += Math.sin(aa) * len / 4; g.lineTo(x, y); }
    g.stroke();
  }
  for (let ring = 1; ring <= (dense ? 5 : 3); ring++) {
    const rr = ring * (dense ? 11 : 10);
    g.lineWidth = 1; g.beginPath();
    for (let i = 0; i <= arms; i++) { const a = (i / arms) * 6.283, rj = rr * (0.85 + r() * 0.3); const x = 64 + Math.cos(a) * rj, y = 64 + Math.sin(a) * rj; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  return (crackCache[key] = t);
}
let lampMats = null;
function brokenLamp(rear) {
  lampMats ??= { f: new THREE.MeshStandardMaterial({ color: '#25282b', roughness: 0.3, metalness: 0.6 }), r: new THREE.MeshStandardMaterial({ color: '#2e0c0c', roughness: 0.35, metalness: 0.4 }) };
  return rear ? lampMats.r : lampMats.f;
}

export class VehicleDamage {
  constructor(v) {
    this.v = v;
    this.events = []; this.count = 0;
    this.zones = { front: 0, rear: 0, left: 0, right: 0 };
    this.ready = false; this.failed = false;
    this.parts = []; this.glass = []; this.lamps = []; this.tires = [];
    this.hood = null; this.trunk = null; this.bay = null;
    this.state = 'ok';              // ok | smoke | fire | wreck
    this.fireT = 0; this.wreckT = 0;
    this.stallT = 3 + Math.random() * 4; this.stalled = false;
    this.acc = { smoke: 0, fire: 0 };
    this.netDirty = true; this.netStr = '';
    this.S = clamp(v.spec.len / 4.6, 0.55, 1.3);
    this.bayPos = new THREE.Vector3(0, v.spec.h * 0.6, v.spec.len * 0.28);
    this.remote = v.kind === 'remote';
  }

  // ---------- подготовка кузова (лениво, при первом ударе) ----------
  prepare() {
    if (this.ready) return true;
    if (this.failed) return false;
    try {
      // двери вырезаются до запекания кузова, чтобы открывались и на битой машине
      const D = ensureDoors(this.v), was = D && [1, -1].map((s) => D[s].userData.open);
      if (D) { setDoor(this.v, 1, 0); setDoor(this.v, -1, 0); }
      this.prepGeneric();
      if (D) { setDoor(this.v, 1, was[0]); setDoor(this.v, -1, was[1]); }
      this.prepTires();
      this.ready = true;
    } catch (e) { console.warn('Разрушения: кузов не подготовлен', e); this.failed = true; }
    return this.ready;
  }
  ensurePaint(mesh, count) {
    const g = mesh.geometry;
    if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    if (PAINT.test(mesh.material.name) && !mesh.userData.vxOwnMat && mesh.material.name !== 'Paint') { mesh.material = mesh.material.clone(); mesh.userData.vxOwnMat = true; }
    mesh.material.vertexColors = true; mesh.material.needsUpdate = true;
  }
  prepGeneric() {
    const v = this.v, root = v.m.root;
    const bike = v.spec.kind === 'bike';
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const src = [];
    root.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      let door = null;
      for (let p = o; p && p !== root; p = p.parent) { if (SKIP_NODE.test(p.name)) return; if (p.userData.door) door = p; }
      o.userData.vxDoor = door;
      if (!door && SKIP_MAT.test(o.material.name || '')) return; // обшивка двери мнётся вместе с дверью
      src.push(o);
    });
    // запечь в координаты кузова и отвязать от общей (для всех машин модели) геометрии
    const items = [];
    for (const o of src) {
      let g = flatten(o.geometry);
      g.applyMatrix4(inv.clone().multiply(o.matrixWorld));
      const vertexLimit = G.settings?.graphics === 'low' ? 3200 : 9000;
      if (g.attributes.position.count < vertexLimit) g = subdivide(g);
      items.push({ o, g, door: o.userData.vxDoor, name: o.material.name || '', mat: o.material });
      o.parent.remove(o);
    }
    const add = (g, it, kind, parent = root, origin = null) => {
      const m = new THREE.Mesh(g, it.mat);
      m.castShadow = it.o.castShadow; m.receiveShadow = it.o.receiveShadow; m.frustumCulled = false;
      m.userData.vxOwnGeo = true;
      if (kind === 'paint') this.ensurePaint(m, g.attributes.position.count);
      parent.add(m);
      if (it.door && parent === root) { origin = it.door.position; g.translate(-origin.x, -origin.y, -origin.z); it.door.add(m); }
      const pt = new Part(m, kind, origin);
      this.parts.push(pt);
      return pt;
    };
    // главная панель кузова — самая большая краска
    let main = null;
    for (const it of items) if (PAINT.test(it.name) && (!main || it.g.attributes.position.count > main.g.attributes.position.count)) main = it;
    // окна: перед / зад / левое / правое
    const wins = [];
    for (const it of items.filter((i) => GLASS.test(i.name))) {
      it.skip = true;
      if (bike) { it.skip = false; continue; }
      for (const [key, g] of splitGeo(it.g, (cx, cy, cz, nx, ny, nz) => (Math.abs(nz) >= Math.abs(nx) ? (nz > 0 ? 'F' : 'B') : (nx > 0 ? 'L' : 'R')))) {
        if (g.attributes.position.count < 6) continue;
        g.computeBoundingBox(); const box = g.boundingBox.clone();
        const pt = add(g, it, 'glass');
        g.boundingBox.copy(box); g.computeBoundingSphere();
        const center = g.boundingBox.getCenter(new THREE.Vector3());
        const nrm = new THREE.Vector3(); const na = g.attributes.normal.array;
        for (let i = 0; i < na.length; i += 3) nrm.add(new THREE.Vector3(na[i], na[i + 1], na[i + 2]));
        nrm.normalize();
        const w = { key, pt, center, normal: nrm, dmg: 0, stage: 0, matOrig: it.mat, box: g.boundingBox.clone() };
        wins.push(w);
      }
    }
    this.glass = wins;
    // лампы — левая/правая половина отдельно, чтобы бились по одной
    for (const it of items) {
      if (!LAMP.test(it.name) || it.skip) continue;
      it.skip = true;
      for (const [side, g] of splitGeo(it.g, (cx) => (cx > 0 ? 'L' : 'R'))) {
        const pt = add(g, it, 'lamp');
        const bb = new THREE.Box3().setFromBufferAttribute(g.attributes.position);
        this.lamps.push({ pt, side, rear: /Tail|Reverse/.test(it.name), center: bb.getCenter(new THREE.Vector3()), mat: it.mat, broken: false });
      }
    }
    // капот и багажник: отдельные части с шарниром
    if (main && !bike) {
      const F = wins.filter((w) => w.key === 'F'), B = wins.filter((w) => w.key === 'B');
      main.skip = true;
      let zCowl = null, zTrunk = null, yCowl = 0;
      const sill = v.spec.h * 0.56; // ниже — стёкла фар, а не окна
      for (const w of F) { const a = w.pt.pos.array; for (let i = 0; i < a.length; i += 3) if (a[i + 1] > sill && (zCowl === null || a[i + 2] > zCowl)) { zCowl = a[i + 2]; yCowl = a[i + 1]; } }
      for (const w of B) { const a = w.pt.pos.array; for (let i = 0; i < a.length; i += 3) if (a[i + 1] > sill && (zTrunk === null || a[i + 2] < zTrunk)) zTrunk = a[i + 2]; }
      main.g.computeBoundingBox();
      const hw = main.g.boundingBox.max.x * 0.98, zf = main.g.boundingBox.max.z, zr = main.g.boundingBox.min.z;
      const pred = (cx, cy, cz, nx, ny, nz) => {
        if (ny > 0.35 && Math.abs(cx) < hw) {
          if (zCowl !== null && cz > zCowl - 0.03 && cy > yCowl - 0.5 && zf - zCowl > 0.5) return 'hood';
          if (zTrunk !== null && cz < zTrunk + 0.03 && cy > yCowl - 0.5 && zTrunk - zr > 0.5) return 'trunk';
        }
        return 'body';
      };
      const sp = splitGeo(main.g, pred);
      add(sp.get('body'), main, 'paint');
      for (const key of ['hood', 'trunk']) {
        const g = sp.get(key);
        if (!g || g.attributes.position.count < 24) { if (g) add(g, main, 'paint'); continue; }
        const P = g.attributes.position.array;
        const hinge = new THREE.Vector3(0, 0, key === 'hood' ? zCowl : zTrunk);
        let sy = 0, cnt = 0;
        for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 2] - hinge.z) < 0.35) { sy += P[i + 1]; cnt++; }
        hinge.y = cnt ? sy / cnt : yCowl;
        g.translate(-hinge.x, -hinge.y, -hinge.z);
        const pivot = new THREE.Group(); pivot.position.copy(hinge); root.add(pivot);
        const pt = add(g, main, 'paint', pivot, hinge);
        g.computeBoundingBox();
        const bb = g.boundingBox.clone().translate(hinge);
        this[key] = { pt, pivot, hinge, open: 0, gone: false, bb };
        // заглушка под капотом/багажником, видна когда крышка открыта или оторвана
        const dark = new THREE.MeshStandardMaterial({ color: key === 'hood' ? '#0b0b0d' : '#1a1a1c', roughness: 0.9 });
        const box = new THREE.Mesh(new THREE.BoxGeometry((bb.max.x - bb.min.x) * 0.92, 0.22, (bb.max.z - bb.min.z) * 0.92), dark);
        box.position.set(0, bb.min.y - 0.1, (bb.max.z + bb.min.z) / 2);
        const grp = new THREE.Group(); grp.add(box);
        if (key === 'hood') {
          const eng = new THREE.Mesh(new THREE.BoxGeometry((bb.max.x - bb.min.x) * 0.5, 0.26, (bb.max.z - bb.min.z) * 0.45), new THREE.MeshStandardMaterial({ color: '#3a3c40', metalness: 0.7, roughness: 0.45 }));
          eng.position.set(0, bb.min.y - 0.02, (bb.max.z + bb.min.z) / 2 + 0.05); grp.add(eng);
          this.bayPos.set(0, bb.min.y, (bb.max.z + bb.min.z) / 2);
        }
        grp.visible = false; root.add(grp);
        this[key].fill = grp;
      }
    } else if (main) { add(main.g, main, 'paint'); main.skip = true; }
    // остальное: бамперы, зеркала, пластик, хром
    for (const it of items) {
      if (it.skip) continue;
      add(it.g, it, PAINT.test(it.name) ? 'paint' : 'misc');
    }
    if (bike) this.bayPos.set(0, 0.55, 0.1);
    // любой материал с vertexColors обязан иметь атрибут цвета у всех мешей
    root.traverse((o) => { if (o.isMesh && o.material?.vertexColors && !o.geometry.attributes.color) o.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(o.geometry.attributes.position.count * 3).fill(1), 3)); });
    for (const pt of this.parts) pt.col = pt.mesh.geometry.attributes.color || null;
  }
  prepTires() {
    const m = this.v.m;
    (m.wheels || []).forEach((spin, i) => {
      const node = spin.parent && spin.parent !== m.root ? spin.parent : spin;
      const local = m.root.worldToLocal(node.getWorldPosition(new THREE.Vector3()));
      this.tires.push({ spin, node, local, base: node.position.clone(), R: Math.max(0.22, node.position.y), flat: false, gone: false, left: local.x >= 0, front: local.z >= 0 });
    });
  }

  // ---------- удар ----------
  // p — точка удара в системе координат машины, d — единичное направление, в котором удар сминает кузов
  hit(px, py, pz, dx, dy, dz, sev, scrape = false, seed = (Math.random() * 1e6) | 0) {
    if (sev <= 0.02) return null;
    const ev = quantize({ x: px, y: py, z: pz, dx, dy, dz, sev: Math.min(sev, 1.6), scrape, seed });
    this.apply(ev, false);
    return ev;
  }
  apply(ev, replay) {
    const v = this.v, R = rng(ev.seed + 17);
    this.events.push(ev); if (this.events.length > 10) this.events.shift();
    this.count++; this.netDirty = true;
    const zone = Math.abs(ev.dz) >= Math.abs(ev.dx) ? (ev.dz < 0 ? 'front' : 'rear') : (ev.dx < 0 ? 'left' : 'right');
    this.zones[zone] = Math.min(2.5, this.zones[zone] + ev.sev * (ev.scrape ? 0.25 : 1));
    if (this.prepare()) this.applyVisual(ev, zone, R, replay);
    if (!replay) {
      let loss = ev.sev * HP_PER_SEV * (ev.scrape ? 0.3 : 1) * (zone === 'front' ? 1.2 : 1);
      v.hp = Math.max(0, v.hp - loss);
      // бак: сильный удар сзади на разбитой машине может вызвать пожар
      if (zone === 'rear' && v.hp < 250 && ev.sev > 0.6 && R() < 0.5) v.hp = 0;
      this.afterHpChange();
    }
    if (FX.ready && FX.near(v.x, v.z, 90) && ev.sev > 0.12) {
      const w = this.world(ev.x, ev.y, ev.z), c = Math.cos(v.ry), s = Math.sin(v.ry);
      const wx = c * ev.dx + s * ev.dz, wz = -s * ev.dx + c * ev.dz;
      FX.sparks(w.x, w.y, w.z, Math.round(4 + ev.sev * 14), -wx * 2, -wz * 2, 3.5);
      if (ev.sev > 0.35 && !ev.scrape) FX.chunks(w.x, w.y, w.z, Math.round(ev.sev * 6), '#222426', 3 + ev.sev * 3);
    }
  }
  world(lx, ly, lz) {
    const v = this.v, c = Math.cos(v.ry), s = Math.sin(v.ry);
    return new THREE.Vector3(v.x + c * lx + s * lz, v.y + ly, v.z - s * lx + c * lz);
  }
  applyVisual(ev, zone, R, replay) {
    for (const pt of this.parts) {
      if (pt.mesh.userData.vxGone) continue;
      dentPart(pt, ev, this.S);
    }
    const ip = new THREE.Vector3(ev.x, ev.y, ev.z), dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz);
    // стёкла
    for (const w of this.glass) {
      if (w.stage >= 3) continue;
      const dist = w.center.distanceTo(ip);
      const face = Math.max(0, -dir.dot(w.normal));
      w.dmg += ev.sev * clamp(1.3 - dist / (1.7 * this.S), 0, 1) * (0.7 + 0.5 * face) * (ev.scrape ? 0.2 : 1);
      const st = w.dmg > 0.9 ? 3 : w.dmg > 0.55 ? 2 : w.dmg > 0.22 ? 1 : 0;
      if (st > w.stage) this.breakWindow(w, st, ip, dir, replay);
    }
    // фары
    for (const l of this.lamps) {
      if (l.broken) continue;
      const front = !l.rear;
      if (((front && zone === 'front') || (!front && zone === 'rear')) && ev.sev > 0.25 && (l.center.distanceTo(ip) < 1.1 * this.S || ev.sev > 0.7) && R() < 0.4 + ev.sev) {
        l.broken = true; l.pt.mesh.material = brokenLamp(l.rear);
        if (FX.ready) { const wp = this.world(l.center.x, l.center.y, l.center.z); FX.shards(wp.x, wp.y, wp.z, 5, 0, 0); }
      }
    }
    // шины и колёса
    this.tires.forEach((t, i) => {
      if (t.gone) return;
      const d = t.local.distanceTo(ip);
      if (ev.scrape || ev.sev < 0.22 || d > 1.05 * this.S) return;
      if (ev.sev > 0.85 && d < 0.95 * this.S && R() < 0.4 * ev.sev) this.detachWheel(i, ev, R);
      else if (!t.flat && R() < (ev.sev - 0.12) * 1.1 * (1.25 - d)) this.flatten(i);
    });
    // капот и багажник
    const hh = this.hood, tr = this.trunk;
    if (hh && !hh.gone && this.zones.front > 0.45) {
      if (this.zones.front > 1.35 || (ev.sev > 1.0 && zone === 'front' && R() < 0.6)) this.detachPanel('hood', ev, R);
      else this.setPanel(hh, clamp(0.2 + (this.zones.front - 0.45) * 1.1, 0, 1.15), R, -1);
    }
    if (tr && !tr.gone && this.zones.rear > 0.55) {
      if (this.zones.rear > 1.5 || (ev.sev > 1.1 && zone === 'rear' && R() < 0.5)) this.detachPanel('trunk', ev, R);
      else this.setPanel(tr, clamp(0.15 + (this.zones.rear - 0.55) * 0.9, 0, 0.9), R, 1);
    }
  }
  setPanel(p, ang, R, sign) {
    p.open = ang;
    p.pivot.rotation.set(sign * ang, 0, (R() - 0.5) * 0.12);
    this.showFill(p, sign < 0 ? this.zones.front : this.zones.rear);
  }
  // тёмная «пустота» под крышкой: укорачивается вместе с кузовом, чтобы не торчать из смятого носа
  showFill(p, dmg) {
    if (!p.fill) return;
    const k = clamp(1 - 0.32 * dmg, 0.5, 1), len = p.bb.max.z - p.bb.min.z;
    p.fill.scale.set(0.85, 1, k);
    p.fill.position.z = (p.hinge.z > 0 ? -1 : 1) * (1 - k) * len * 0.5 * (p === this.hood ? 1 : -1) * (p === this.hood ? 1 : -1);
    p.fill.visible = true;
  }
  breakWindow(w, st, ip, dir, replay) {
    w.stage = st;
    const m = w.pt.mesh;
    if (st >= 3) {
      m.visible = false; m.userData.vxGone = true;
      if (FX.ready) {
        const wp = this.world(w.center.x, w.center.y, w.center.z), c = Math.cos(this.v.ry), s = Math.sin(this.v.ry);
        FX.shards(wp.x, wp.y, wp.z, 24, c * dir.x + s * dir.z, -s * dir.x + c * dir.z);
      }
      if (!replay) (G.sfx?.glass ? G.sfx.glass() : G.sfx?.crash?.(0.7));
      return;
    }
    if (m.material === w.matOrig) m.material = w.matOrig.clone();
    const mat = m.material, tex = crackTexture(st >= 2);
    if (tex) { mat.emissiveMap = tex; mat.emissive = new THREE.Color(1, 1, 1); mat.emissiveIntensity = st >= 2 ? 0.85 : 0.6; }
    if (st >= 2) mat.opacity = Math.min(mat.opacity, 0.75) + 0.1;
    mat.needsUpdate = true;
    this.windowUV(w, ip);
    if (FX.ready && !replay) { const wp = this.world(w.center.x, w.center.y, w.center.z); FX.shards(wp.x, wp.y, wp.z, 6, 0, 0); }
    if (!replay) (G.sfx?.glass ? G.sfx.glass() : G.sfx?.crash?.(0.7));
  }
  // плоская UV-проекция окна, центр трещин — в точке удара
  windowUV(w, ip) {
    const g = w.pt.mesh.geometry, n = w.normal;
    const up = Math.abs(n.y) > 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const T = new THREE.Vector3().crossVectors(up, n).normalize(), B = new THREE.Vector3().crossVectors(n, T);
    const size = Math.max(w.box.max.x - w.box.min.x, w.box.max.y - w.box.min.y, w.box.max.z - w.box.min.z) * 1.3 || 1;
    const c = w.box.clampPoint(ip, new THREE.Vector3());
    const P = g.attributes.position.array, uv = new Float32Array((P.length / 3) * 2), t = new THREE.Vector3();
    for (let i = 0; i < P.length / 3; i++) { t.set(P[i * 3] - c.x + w.pt.ox, P[i * 3 + 1] - c.y + w.pt.oy, P[i * 3 + 2] - c.z + w.pt.oz); uv[i * 2] = t.dot(T) / size + 0.5; uv[i * 2 + 1] = t.dot(B) / size + 0.5; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  flatten(i) {
    const t = this.tires[i];
    if (t.flat || t.gone) return;
    t.flat = true; this.netDirty = true;
    t.spin.scale.set(1, 0.8, 0.8);
    t.node.position.y = t.base.y - 0.2 * t.R;
    if (FX.ready) { const w = this.world(t.local.x, t.local.y, t.local.z); FX.sparks(w.x, w.y, w.z, 6, 0, 0, 2); }
    G.sfx?.tire?.();
  }
  detachWheel(i, ev, R) {
    const t = this.tires[i], v = this.v;
    if (t.gone) return;
    t.gone = true; t.flat = false; this.netDirty = true;
    if (FX.ready) {
      v.m.root.updateMatrixWorld(true);
      const clone = t.node.clone(true);
      const wp = new THREE.Vector3(); t.node.getWorldPosition(wp);
      const c = Math.cos(v.ry), s = Math.sin(v.ry);
      const wx = c * ev.dx + s * ev.dz, wz = -s * ev.dx + c * ev.dz;
      const out = t.left ? 1 : -1, sp = 6 + ev.sev * 8;
      FX.part(clone, { x: wp.x, y: wp.y, z: wp.z, yaw: v.ry, vx: (c * out) * 3 + Math.sin(v.ry) * v.speed * 0.8 - wx * sp * 0.3, vy: 3 + R() * 3, vz: (-s * out) * 3 + Math.cos(v.ry) * v.speed * 0.8 - wz * sp * 0.3, wheel: true, r: t.R });
    }
    t.node.visible = false;
  }
  detachPanel(key, ev, R) {
    const p = this[key], v = this.v;
    if (!p || p.gone) return;
    p.gone = true; this.netDirty = true;
    this.showFill(p, key === 'hood' ? this.zones.front : this.zones.rear);
    if (FX.ready) {
      v.m.root.updateMatrixWorld(true);
      const clone = p.pivot.clone(true);
      clone.traverse((o) => { if (o.isMesh) { o.geometry = o.geometry.clone(); o.userData.vxOwnGeo = true; } });
      const wp = new THREE.Vector3(); p.pivot.getWorldPosition(wp);
      const c = Math.cos(v.ry), s = Math.sin(v.ry), sp = 4 + ev.sev * 5;
      FX.part(clone, { x: wp.x, y: wp.y + 0.2, z: wp.z, yaw: v.ry, vx: Math.sin(v.ry) * v.speed * 0.9 + (R() - 0.5) * sp, vy: 4 + R() * 4, vz: Math.cos(v.ry) * v.speed * 0.9 + (R() - 0.5) * sp, ax: (R() - 0.5) * 10, az: (R() - 0.5) * 10 });
    }
    p.pivot.visible = false;
  }

  // ---------- здоровье, огонь, взрыв ----------
  afterHpChange() {
    const v = this.v;
    this.netDirty = true;
    if (this.state === 'wreck') return;
    if (v.hp <= 0) { this.ignite(); return; }
    if (v.hp < SMOKE_HP && this.state === 'ok') { this.state = 'smoke'; FX.track(v); }
  }
  ignite() {
    const v = this.v;
    if (this.state === 'fire' || this.state === 'wreck') return;
    this.state = 'fire'; this.fireT = rand(9, 14); this.netDirty = true;
    v.hp = 0; v.engine = false;
    FX.track(v);
    if (v.driver && v.driver === G.player) import('./ui.js').then((u) => u.notify('Двигатель горит! Выходите из машины — скоро взрыв!', 'err', 5000)).catch(() => {});
  }
  explode(quiet = false) {
    const v = this.v;
    if (this.state === 'wreck') return;
    this.state = 'wreck'; this.wreckT = 0; this.netDirty = true;
    v.hp = 0; v.engine = false;
    const wp = this.world(0, 0.6, 0);
    FX.explosion(wp.x, wp.y, wp.z, { vehicle: v, quiet });
    v.slx = (v.slx || 0) + rand(-2, 2); v.slz = (v.slz || 0) + rand(-2, 2); v.spin = rand(-1.2, 1.2);
    this.burnOut();
    FX.track(v);
  }
  // обугленный остов: чёрная краска, ни стёкол, ни капота, спущенные шины
  burnOut() {
    if (!this.prepare()) return;
    const R = rng(this.count + 5);
    for (const pt of this.parts) if (pt.col) { pt.col.array.fill(0.07); pt.col.needsUpdate = true; }
    for (const w of this.glass) { w.stage = 3; w.pt.mesh.visible = false; w.pt.mesh.userData.vxGone = true; }
    for (const l of this.lamps) if (!l.broken) { l.broken = true; l.pt.mesh.material = brokenLamp(l.rear); }
    for (const k of ['hood', 'trunk']) { const p = this[k]; if (p && !p.gone) this.detachPanel(k, { sev: 1.2 }, R); }
    this.tires.forEach((t, i) => { if (!t.gone && !t.flat) this.flatten(i); });
    this.v.tiltStatic = { p: 0.05, r: (R() - 0.5) * 0.2 };
  }

  // ---------- поведение при езде ----------
  perf() {
    const v = this.v, hp = v.hp;
    let flat = 0, gone = 0, pull = 0;
    for (const t of this.tires) { if (t.gone) { gone++; pull += t.left ? 1 : -1; } else if (t.flat) { flat++; pull += (t.left ? 1 : -1) * 0.5; } }
    const eK = hp <= 0 ? 0 : hp > 600 ? 1 : 0.5 + 0.5 * (hp / 600);
    const wk = clamp(1 - 0.14 * flat - 0.34 * gone, 0.2, 1);
    return { top: eK * wk, acc: eK * clamp(1 - 0.08 * flat - 0.2 * gone, 0.3, 1), steer: clamp(1 - 0.1 * flat - 0.3 * gone, 0.4, 1), pull: pull * 0.09 + (this.zones.left - this.zones.right) * 0.02, flat, gone };
  }
  // вызывается из drive(): глохнет при сильных повреждениях
  tick(dt) {
    const v = this.v;
    if (v.hp > 0 && v.hp < 150 && v.engine) {
      this.stallT -= dt;
      if (this.stallT <= 0) { this.stalled = !this.stalled; this.stallT = this.stalled ? rand(0.8, 1.6) : rand(2.5, 6); }
    } else this.stalled = false;
    if (this.tires.length && (this.tires.some((t) => t.gone))) {
      if (Math.abs(v.speed) > 6 && FX.ready && Math.random() < dt * 12) { const w = this.world(0, 0.1, 0); FX.sparks(w.x, w.y, w.z, 2, 0, 0, 2); }
    }
  }

  // ---------- эффекты дыма/огня; true — продолжать ----------
  fxUpdate(dt) {
    const v = this.v;
    if (this.state === 'ok') return false;
    const wp = this.world(this.bayPos.x, this.bayPos.y + 0.25, this.bayPos.z);
    const vis = FX.ready && FX.near(wp.x, wp.z, 150);
    if (this.state === 'smoke') {
      if (v.hp >= SMOKE_HP + 50) { this.state = 'ok'; return false; }
      if (vis) {
        const k = clamp((SMOKE_HP - v.hp) / SMOKE_HP, 0, 1);
        this.acc.smoke += dt * (4 + k * 18);
        while (this.acc.smoke >= 1) { this.acc.smoke--; FX.smoke(wp.x, wp.y, wp.z, { dark: v.hp < 250, size: 0.35 + k * 0.35, life: 1.8 + k }); }
      }
      return true;
    }
    if (this.state === 'fire') {
      if (!this.remote) { this.fireT -= dt; if (this.fireT <= 0) { this.explode(); return true; } }
      if (vis) {
        this.acc.fire += dt * 36; this.acc.smoke += dt * 14;
        while (this.acc.fire >= 1) { this.acc.fire--; FX.flame(wp.x + rand(-0.5, 0.5), wp.y - 0.1, wp.z + rand(-0.5, 0.5), rand(0.5, 1.0)); }
        while (this.acc.smoke >= 1) { this.acc.smoke--; FX.smoke(wp.x, wp.y + 0.6, wp.z, { dark: true, size: 0.6, life: 2.6, up: 2.4 }); }
      }
      return true;
    }
    // wreck
    this.wreckT += dt;
    if (v.kind === 'traffic' && this.wreckT > 30 && v.driver !== G.player && G.ai?.placeCar) { G.ai.placeCar(v, false); return false; }
    if (vis && this.wreckT < 100) {
      const k = 1 - this.wreckT / 100;
      this.acc.smoke += dt * (3 + 9 * k); this.acc.fire += dt * (this.wreckT < 40 ? 14 * (1 - this.wreckT / 40) : 0);
      while (this.acc.smoke >= 1) { this.acc.smoke--; FX.smoke(wp.x, wp.y + 0.3, wp.z, { dark: true, size: 0.7, life: 3, up: 2.2 }); }
      while (this.acc.fire >= 1) { this.acc.fire--; FX.flame(wp.x + rand(-0.8, 0.8), wp.y, wp.z + rand(-1.2, 1.2), rand(0.4, 0.8)); }
    }
    return this.wreckT < 100;
  }

  // ---------- ремонт ----------
  repair() {
    const v = this.v;
    v.hp = HP_MAX; v.tiltStatic = null;
    this.events = []; this.count = 0; this.netDirty = true;
    this.zones = { front: 0, rear: 0, left: 0, right: 0 };
    this.state = 'ok'; this.fireT = 0; this.wreckT = 0; this.stalled = false;
    if (!this.ready) return;
    for (const pt of this.parts) {
      pt.pos.array.set(pt.orig); pt.nor.array.set(pt.origN); pt.pos.needsUpdate = pt.nor.needsUpdate = true;
      if (pt.col) { pt.col.array.fill(1); pt.col.needsUpdate = true; }
      pt.mesh.userData.vxGone = false;
    }
    for (const w of this.glass) { w.stage = 0; w.dmg = 0; w.pt.mesh.visible = true; w.pt.mesh.material = w.matOrig; }
    for (const l of this.lamps) { l.broken = false; l.pt.mesh.material = l.mat; }
    for (const t of this.tires) { t.flat = t.gone = false; t.spin.scale.set(1, 1, 1); t.node.position.copy(t.base); t.node.visible = true; }
    for (const k of ['hood', 'trunk']) { const p = this[k]; if (p) { p.gone = false; p.open = 0; p.pivot.visible = true; p.pivot.rotation.set(0, 0, 0); p.fill.visible = false; } }
  }

  // ---------- сеть ----------
  exportNet() {
    if (!this.netDirty) return this.netStr;
    const e36 = (x) => Math.round(x).toString(36);
    const f = (this.state === 'fire' ? 1 : 0) | (this.state === 'wreck' ? 2 : 0) | (this.state === 'smoke' ? 4 : 0);
    const evs = this.events.map((e) => [e.x * 20, e.y * 20, e.z * 20, e.dx * 100, e.dy * 100, e.dz * 100, e.sev * 100, e.scrape, e.seed].map(e36).join('.')).join('~');
    this.netStr = `${this.count}|${Math.round(this.v.hp / 10)}|${f}|${evs}`;
    this.netDirty = false;
    return this.netStr;
  }
  importNet(str) {
    if (typeof str !== 'string' || str.length > 900) return;
    const [n, hp, fl, evs = ''] = str.split('|');
    const count = parseInt(n, 10) || 0, v = this.v;
    if (count < this.count) { this.repair(); }
    const list = evs ? evs.split('~') : [];
    const first = count - list.length;
    list.forEach((s, i) => {
      if (first + i < this.count) return;
      const a = s.split('.').map((x) => parseInt(x, 36));
      if (a.length < 9 || a.some((x) => !Number.isFinite(x))) return;
      this.apply(quantize({ x: a[0] / 20, y: a[1] / 20, z: a[2] / 20, dx: a[3] / 100, dy: a[4] / 100, dz: a[5] / 100, sev: a[6] / 100, scrape: a[7], seed: a[8] }), true);
    });
    this.count = Math.max(this.count, count);
    v.hp = clamp((parseInt(hp, 10) || 0) * 10, 0, HP_MAX);
    const f = parseInt(fl, 10) || 0;
    if (f & 2) { if (this.state !== 'wreck') this.explode(false); }
    else if (f & 1) { if (this.state !== 'fire') { this.state = 'fire'; FX.track(v); } }
    else if (f & 4 && this.state === 'ok') { this.state = 'smoke'; FX.track(v); }
    else if (!(f & 7) && this.state !== 'ok' && v.hp > SMOKE_HP) this.state = 'ok';
  }
  dispose() { FX.emitters.delete(this.v); }
}
