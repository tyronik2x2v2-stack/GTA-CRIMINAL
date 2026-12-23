// Твёрдые тела по правилам GTA San Andreas: оторванные детали машин и сбитые предметы улицы.
// Величины как в движке: шаг 1/50 с, скорость 1 = 50 м/с, притяжение 0,008 за шаг, момент инерции — одно число на тело.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp } from './state.js';

export const STEP = 1 / 50, U = 50;     // длина шага и перевод «за шаг» → «за секунду»
export const GRAVITY = 0.008 * U * U;   // 20 м/с²
const REST = 0.003 * U;                 // медленнее этого 10 шагов подряд — тело замирает
const FRICTION = 0.6, MAX = 40;

const V = () => new THREE.Vector3(), r = V(), vp = V(), n = V(), t = V(), a = V(), b = V(), q = new THREE.Quaternion();
const ground = (x, z, y) => { const w = G.world; if (!w) return 0; return w.gta ? w.col.floor(x, z, y, 0.4) : w.groundY(x, z); };

// точки касания: углы коробки и точки вдоль длинной стороны
export function boxPoints(min, max) {
  const p = [], s = [max.x - min.x, max.y - min.y, max.z - min.z], k = s.indexOf(Math.max(...s)), u = 'xyz'[k], n = Math.min(3, Math.floor(s[k] / 1.6));
  for (let i = 0; i < 8; i++) p.push(new THREE.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z));
  for (let i = 1; i <= n; i++) for (const e of [-1, 1]) { const c = new THREE.Vector3().addVectors(min, max).multiplyScalar(0.5); c[u] = min[u] + s[k] * i / (n + 1); const o = 'xyz'[(k + 1) % 3]; c[o] = e < 0 ? min[o] : max[o]; p.push(c); }
  return p;
}
export function wheelPoints(R, w = 0.1) { const p = []; for (let i = 0; i < 12; i++) p.push(new THREE.Vector3(i & 1 ? w : -w, Math.cos(i * Math.PI / 6) * R, Math.sin(i * Math.PI / 6) * R)); return p; }

// Два тела или тело и стена: импульс по нормали. im — сумма обратных масс в точке, vn — скорость сближения
export const invMass = (body, at, dir) => 1 / body.m + a.crossVectors(at, dir).lengthSq() / body.tm;

export class Body {
  // obj — готовый Object3D в сцене, pts — точки касания в его осях, com — центр масс там же
  constructor(obj, { m = 10, tm = 25, air = 0.97, el = 0.1, pts, com = null, v = null, w = null, life = Infinity, skip = null, drop = null, onHit = null }) {
    this.obj = obj; this.m = m; this.tm = tm; this.air = air; this.el = el; this.life = life; this.drop = drop; this.onHit = onHit;
    this.com = com ? com.clone() : V(); this.pts = pts.map((p) => p.clone().sub(this.com)); this.R = Math.max(...this.pts.map((p) => p.length()));
    this.q = obj.quaternion.clone(); this.p = this.com.clone().applyQuaternion(this.q).add(obj.position);
    this.v = v ? v.clone() : V(); this.w = w ? w.clone() : V();
    this.still = 0; this.asleep = false; this.age = 0; this.gone = false;
    this.skip = skip; this.skipT = skip ? 0.6 : 0; // с этой машиной тело первое время не сталкивается
    this.plane = null; this.k = 0;
    // плоская деталь должна лечь плашмя, столб — на бок: стоя на ребре тело не замирает
    const e = 'xyz'.split('').map((c) => [Math.max(...pts.map((p) => p[c])) - Math.min(...pts.map((p) => p[c])), c]).sort((x, y) => x[0] - y[0]);
    this.flat = e[0][0] < e[1][0] * 0.35 ? [e[0][1], true] : e[1][0] < e[2][0] * 0.35 ? [e[2][1], false] : null; this.nudges = 0;
  }
  velocityAt(at, out) { return out.crossVectors(this.w, at).add(this.v); }
  push(J, dir, at) { this.v.addScaledVector(dir, J / this.m); this.w.addScaledVector(a.crossVectors(at, dir), J / this.tm); this.wake(); }
  wake() { this.asleep = false; this.still = 0; }

  // опора под телом: плоскость по трём замерам, обновляется по мере движения
  support() {
    const P = this.plane, p = this.p;
    if (P && Math.abs(P.x - p.x) + Math.abs(P.z - p.z) < 0.35 && P.y0 - p.y < 1 && --P.t > 0) return P;
    const y = ground(p.x, p.z, p.y + 0.3); if (y == null) return (this.plane = null);
    const e = 0.5, sx = ground(p.x + e, p.z, p.y + 0.5), sz = ground(p.x, p.z + e, p.y + 0.5), gx = sx != null && Math.abs(sx - y) < 0.4 ? (sx - y) / e : 0, gz = sz != null && Math.abs(sz - y) < 0.4 ? (sz - y) / e : 0;
    return (this.plane = { x: p.x, z: p.z, y, y0: y, t: 12, n: V().set(-gx, 1, -gz).normalize() });
  }
  step(h) {
    const k = h / STEP, d = Math.pow(this.air, k), P0 = this.p;
    this.v.y -= GRAVITY * h; this.v.multiplyScalar(d); this.w.multiplyScalar(d);
    P0.addScaledVector(this.v, h);
    const wl = this.w.length(); if (wl > 1e-4) this.q.premultiply(q.setFromAxisAngle(t.copy(this.w).divideScalar(wl), wl * h)).normalize();
    const S = this.support(); let deep = 0, hard = 0;
    if (S) {
      n.copy(S.n);
      for (const pt of this.pts) {
        r.copy(pt).applyQuaternion(this.q);
        const dep = -((P0.x + r.x - S.x) * n.x + (P0.y + r.y - S.y) * n.y + (P0.z + r.z - S.z) * n.z); if (dep <= 0) continue;
        if (dep > deep) deep = dep;
        const vn = this.velocityAt(r, vp).dot(n); if (vn >= 0) continue;
        const J = -(1 + (vn < -1 ? this.el : 0)) * vn / invMass(this, r, n); hard = Math.max(hard, -vn);
        this.v.addScaledVector(n, J / this.m); this.w.addScaledVector(a.crossVectors(r, n), J / this.tm);
        this.velocityAt(r, vp); t.copy(vp).addScaledVector(n, -vp.dot(n)); const s = t.length();
        if (s > 1e-3) { t.divideScalar(-s); const F = Math.min(s / invMass(this, r, t), FRICTION * J); this.v.addScaledVector(t, F / this.m); this.w.addScaledVector(b.crossVectors(r, t), F / this.tm); }
      }
      if (deep > 0.01) P0.y += (deep - 0.01) * (deep > 0.4 ? 1 : 0.5);
    } else if (P0.y < -80) this.gone = true;
    // стены: тело выталкивает и отбрасывает
    if (++this.k % 2 === 0 && this.v.x * this.v.x + this.v.z * this.v.z > 1 && G.world?.gta) {
      const rad = Math.min(0.35, this.R * 0.6), c = G.world.col.collide(P0.x, P0.z, rad, P0.y - 0.25, 0.1, 0.5);
      if (c.hit) { const dx = c.x - P0.x, dz = c.z - P0.z, l = Math.hypot(dx, dz); if (l > 1e-4) { const nx = dx / l, nz = dz / l, vn = this.v.x * nx + this.v.z * nz; P0.x = c.x; P0.z = c.z; if (vn < 0) { this.v.x -= (1 + this.el) * vn * nx; this.v.z -= (1 + this.el) * vn * nz; hard = Math.max(hard, -vn); } } }
    }
    if (hard > 1.5) this.onHit?.(this, hard);
    if (deep > 0 && this.v.lengthSq() < REST * REST * 4 && this.w.lengthSq() < REST * REST * 4) { if ((this.still += k) >= 10) { if (this.tips()) this.still = 0; else { this.asleep = true; this.v.set(0, 0, 0); this.w.set(0, 0, 0); } } } else this.still = 0;
  }
  tips() {
    if (!this.flat || this.nudges > 12) return false;
    const [axis, lie] = this.flat, up = t.set(0, 0, 0); up[axis] = 1; up.applyQuaternion(this.q); const k = Math.abs(up.y);
    if (lie ? k > 0.75 : k < 0.65) return false;
    this.nudges++; b.set(up.z, 0, -up.x); if (b.lengthSq() < 1e-4) b.set(1, 0, 0); this.w.addScaledVector(b.normalize(), (lie ? -Math.sign(up.y || 1) : Math.sign(up.y)) * 0.9); return true;
  }
  place() { this.obj.quaternion.copy(this.q); this.obj.position.copy(this.com).applyQuaternion(this.q).negate().add(this.p); }
  // машина задела тело: обе стороны получают импульс, → сила удара в единицах движка
  car(v) {
    const dx = this.p.x - v.x, dz = this.p.z - v.z, hw = v.spec.wid / 2, hl = v.spec.len / 2, reach = Math.hypot(hw, hl) + this.R;
    if (dx * dx + dz * dz > reach * reach || Math.abs(this.p.y - v.y) > 3 + this.R) return 0;
    const c = Math.cos(v.ry), s = Math.sin(v.ry); let best = null, bd = 1e9;
    for (const pt of [null, ...this.pts]) {
      if (pt) r.copy(pt).applyQuaternion(this.q); else r.set(0, 0, 0);
      const wx = dx + r.x, wz = dz + r.z, lx = wx * c - wz * s, lz = wx * s + wz * c, ly = this.p.y + r.y - v.y;
      if (Math.abs(lx) > hw || Math.abs(lz) > hl || ly > v.spec.h || ly < -0.2) continue;
      const ex = hw - Math.abs(lx), ez = hl - Math.abs(lz), e = Math.min(ex, ez * 0.7); if (e < bd) { bd = e; best = { x: r.x, y: r.y, z: r.z, lx, lz, side: ex < ez * 0.7 }; }
    }
    if (!best) return 0;
    const nx = best.side ? Math.sign(best.lx) * c : Math.sign(best.lz) * s, nz = best.side ? -Math.sign(best.lx) * s : Math.sign(best.lz) * c; // от машины к телу
    r.set(best.x, best.y, best.z); n.set(nx, 0, nz); this.velocityAt(r, vp);
    const kx = dx + r.x, kz = dz + r.z, w = v.yawRate || 0, cx = Math.sin(v.ry) * v.speed + (v.slx || 0) + w * kz, cz = Math.cos(v.ry) * v.speed + (v.slz || 0) - w * kx;
    const vn = (cx - vp.x) * nx + (cz - vp.z) * nz; if (vn <= 0.05) return 0;
    const [mass, , tm] = v.dmg.hand, arm = kz * nx - kx * nz, J = 1.075 * vn / (1 / mass + arm * arm / tm + invMass(this, r, n));
    this.push(J, n, r); this.v.y += clamp(vn * 0.12, 0, 2.5); // капот подбрасывает
    if (v.kind !== 'remote') v.kick(-nx * J, -nz * J, kx, kz);
    return J / U;
  }
}

export const bodies = [];
export function addBody(body) { bodies.push(body); while (bodies.length > MAX) remove(0); return body; }
function remove(i) { const B = bodies[i]; bodies.splice(i, 1); B.gone = true; B.drop?.(B); }
export function dropBodies(test) { for (let i = bodies.length - 1; i >= 0; i--) if (test(bodies[i])) remove(i); }
export function updateBodies(dt) {
  if (!bodies.length) return;
  const n = Math.max(1, Math.ceil(dt / STEP - 0.2)), h = dt / n;
  for (let i = bodies.length - 1; i >= 0; i--) {
    const B = bodies[i]; B.age += dt; B.skipT -= dt;
    if (B.age > B.life || B.gone) { remove(i); continue; }
    for (const v of G.vehicles) {
      if (v.disposed || !(Math.abs(v.speed) > 0.3 || Math.abs(v.slx) + Math.abs(v.slz) > 0.3) || v === B.skip && B.skipT > 0 || v.spec.kind === 'train') continue;
      const I = B.car(v); if (I > 5 && v.kind !== 'remote') v.dmg.graze(I, B);
    }
    if (B.asleep) continue;
    for (let k = 0; k < n; k++) B.step(h);
    B.place();
  }
}
