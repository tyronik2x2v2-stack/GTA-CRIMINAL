// Езда по правилам GTA San Andreas: машина — твёрдое тело с массой, центром масс и моментом инерции из handling.cfg.
// Держат её четыре пружины подвески, разгоняют и поворачивают силы в пятнах контакта колёс, а в полёте вращение ничто не гасит:
// с трамплина нос опускается, машина переворачивается и может упасть на бок или на крышу.
// Скорость по земле хранит сама машина (speed, slx, slz, vy) — ею пользуются аварии, звук и сеть; здесь поворот и вращение.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp } from './state.js';
import { FX } from './fx.js';
import { roadGrip, roadWet } from './roadgrip.js';
import { svcPerf } from './service.js';

const U = 50, GRAVITY = 20;              // шаг движка 1/50 с; 0,008 за шаг = 20 м/с²
const SPRING = 40;                       // 0,016 за шаг: сила пружины на единицу жёсткости, м/с²
const FRICTION = 0.4, BOUNCE = 0.05;     // кузов о землю
const DAMP_MAX = 0.25, DAMP_OF_SPRING = 0.999;
const FLIP_WAIT = 1.5, FLIP_LOSS = 200;  // перевёрнутая машина теряет 4 единицы прочности за шаг
const REST = 0.0045 * U;

// Сцепление резины с дорогой, твёрдым, рыхлым, песком и мокрым (surface.dat); вид каждого из 179 покрытий — из surfinfo.dat
const GRIP = [6, 3.6, 4.5, 3.2, 3.0, 2.8];
const KIND = '22222232233333333333321341224424442111553322211111111111111103011110112112444444333333331222222222222222222223333333333333333332333332222222222223333333333332222222222222222222222';
const gripOf = (mat) => GRIP[KIND[mat] ?? 2];

const f = new THREE.Vector3(), up = new THREE.Vector3(), lf = new THREE.Vector3(), V = new THREE.Vector3(), W = new THREE.Vector3(), com = new THREE.Vector3(), a = new THREE.Vector3(), r = new THREE.Vector3(), q1 = new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, 'YXZ'), Y = new THREE.Vector3(0, 1, 0);
const up2 = new THREE.Vector3(), t = new THREE.Vector3(), hit = new THREE.Vector3(), q2 = new THREE.Quaternion();
const hulls = new Map(), hits = [];

// Крайние точки кузова в 26 направлениях — ими машина касается земли, когда едет не на колёсах
function hullOf(m, spec) {
  const pts = [], M = new THREE.Matrix4(), box = [], p = new THREE.Vector3(), dirs = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) dirs.push([x / spec.wid, y / spec.h, z / spec.len, -1e9, null]);
  const walk = (o, at) => {
    if (!o.visible && o !== m.root || /^wheel_|^kit$/.test(o.name)) return; // root спрятан, когда машина далеко (carfar.js)
    o.updateMatrix(); const w = at.clone().multiply(o.matrix), g = o.isMesh && o.geometry?.attributes.position;
    if (g) for (let i = 0; i < g.count; i++) {
      p.set(g.getX(i), g.getY(i), g.getZ(i)).applyMatrix4(w);
      for (const d of dirs) { const s = p.x * d[0] + p.y * d[1] + p.z * d[2]; if (s > d[3]) { d[3] = s; d[4] = [p.x, p.y, p.z]; } }
    }
    for (const c of o.children) walk(c, w);
  };
  walk(m.root, M);
  // правая сторона — зеркало левой, иначе машину уводило бы вбок
  for (const d of dirs) if (d[0] >= 0 && d[4]) { const x = d[0] ? Math.abs(d[4][0]) : 0, b = [x, Math.max(d[4][1], 0.14), d[4][2]]; if (!box.some((c) => Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]) < 0.12)) box.push(b); } // порожки и выхлоп не цепляют бордюр
  for (const b of box) { pts.push(new THREE.Vector3(...b)); if (b[0] > 0.05) pts.push(new THREE.Vector3(-b[0], b[1], b[2])); }
  if (pts.length < 4) for (let i = 0; i < 8; i++) pts.push(new THREE.Vector3((i & 1 ? 0.5 : -0.5) * spec.wid, i & 2 ? spec.h : 0.2, (i & 4 ? 0.5 : -0.5) * spec.len));
  return pts;
}

// Чьё движение считает этот модуль: всё, что ездит на колёсах по карте GTA, кроме прицепов
export const rides = (v) => !!G.world?.gta && !v.m.blank && (v.spec.kind === 'car' || v.spec.kind === 'van' || v.spec.kind === 'bike') && v.m.wheels.length > 1;

export class CarBody {
  constructor(v) {
    this.v = v; this.m = v.m;
    const s = v.spec, R = s.ride || [2, 0, 0, -0.1, 0.85, 0.5, 'R', 0.5, 1.2, 0.12, 0.28, -0.15, 0.5, 0.3], bike = s.kind === 'bike';
    this.bike = bike; this.solo = bike && v.m.wheels.length < 4; // двухколёсная техника сама держится прямо
    const [mass, , tm] = v.dmg.hand; this.mass = mass; this.tm = tm;
    // колёса по углам: переднее левое, переднее правое, заднее левое, заднее правое
    const at = [[], [], [], []], nodes = v.m.wheels.map((w) => (/_spin$/.test(w.name) && w.parent ? w.parent : w));
    for (const n of nodes) { n.userData.y0 ??= n.position.y; const x = this.wx(n); if (this.solo) { const k = x.z > 0 ? 0 : 2; at[k].push(n); at[k + 1].push(n); } else at[(x.z > 0 ? 0 : 2) + (x.x > 0 ? 0 : 1)].push(n); }
    const mid = nodes.map((n) => this.wx(n).z), z0 = Math.max(...mid), z1 = Math.min(...mid);
    this.w = at.map((l, i) => {
      const far = l.filter((n) => Math.abs(this.wx(n).z - (i < 2 ? z0 : z1)) < 0.9), n = far[0], p = n ? this.wx(n) : { x: (i % 2 ? -0.42 : 0.42) * s.wid, z: i < 2 ? z0 : z1 };
      return { x: this.solo ? (i % 2 ? -0.12 : 0.12) : p.x, z: p.z, nodes: l, c: 0, off: 0, n: new THREE.Vector3(0, 1, 0), p: new THREE.Vector3(), on: false, mat: 0, skid: false, flat: 0, gone: false };
    });
    const body = v.m.root.getObjectByName?.('body'), y0 = body && body.position.y > 0.2 ? body.position.y : v.m.rollingRadius + 0.35;
    this.com = new THREE.Vector3(R[1], Math.max(0.25, y0 + R[3]), clamp(R[2], z1 * 0.5, z0 * 0.5));
    this.drag = R[0] / 2000; this.loss = R[4]; this.tb = R[5]; this.drv = R[6]; this.bb = R[7]; this.damp = R[9]; this.anti = R[13];
    const S = (this.travel = Math.max(0.12, R[10] - R[11])), share = clamp((this.com.z - z1) / Math.max(0.5, z0 - z1), 0.25, 0.75);
    // в покое кузов стоит ровно: прогиб каждой оси по её доле веса
    let F = R[8]; const cf = () => share * GRAVITY / 2 / (SPRING * F * R[12]), cr = () => (1 - share) * GRAVITY / 2 / (SPRING * F * (1 - R[12]));
    while (cf() > 0.75 || cr() > 0.75) F *= 1.1;
    this.kf = SPRING * F * R[12]; this.kr = SPRING * F * (1 - R[12]); this.rest = [cf(), cr()]; this.F = F; this.sb = R[12];
    this.front = this.rest[0] * S; this.rear = this.rest[1] * S; // свободный ход вниз
    this.grip = (s.grip0 || 0.7) * 2.5 * (v.tk?.grip || 1); this.brk = (s.brake || (bike ? 22 : 30)) * (v.tk?.brk || 1); this.base = Math.max(0.8, z0 - z1); this.lock = clamp(s.lock || 30, 20, 45) * Math.PI / 180;
    const key = v.model; if (!hulls.has(key)) hulls.set(key, hullOf(v.m, s)); this.hull = hulls.get(key);
    this.low = this.hull.filter((p) => p.y < s.h * 0.45 && Math.abs(p.z) > s.len * 0.3);
    // длинный автобус или фургон без точек под днищем пропускал бы бугры и бордюры сквозь пол
    this.belly = []; if (s.len > 6.5) { const y = Math.max(0.22, Math.min(...this.hull.map((p) => p.y))), n = Math.ceil(this.base / 1.5); for (let i = 1; i < n; i++) for (const x of [0, -0.3, 0.3]) this.belly.push(new THREE.Vector3(x * s.wid, y, z1 + this.base * i / n)); }
    this.under = this.low.concat(this.belly.filter((p) => !p.x)); this.points = this.hull.concat(this.belly);
    this.q = new THREE.Quaternion(); this.spin = new THREE.Vector3(); this.raw = 0; this.sleep = false; this.still = 0; this.airT = 0; this.flipT = 0; this.boomT = 0;
    this.reset();
  }
  // место колеса в осях машины
  wx(n) { const p = n.position.clone(); for (let o = n.parent; o && o !== this.m.root; o = o.parent) p.applyQuaternion(o.quaternion).add(o.position); return p; }

  // встать так, как стоит машина (появление, перенос, другая модель)
  reset() {
    const v = this.v;
    this.q.setFromEuler(eu.set(v.pitch || 0, v.ry, v.roll || 0)); this.spin.set(0, 0, 0); v.vy = 0; v.spin = v.yawRate = 0;
    this.ry0 = v.ry; this.spin0 = 0; this.airT = this.flipT = this.still = this.gone = 0; this.sleep = false; v.air = false; this.raw = 0;
    this.axes(); this.center(); this.lift(); for (const w of this.w) { w.c = this.rest[0]; w.off = 0; w.on = true; w.skid = false; }
    this.wheels();
  }
  axes() { f.set(0, 0, 1).applyQuaternion(this.q); up.set(0, 1, 0).applyQuaternion(this.q); lf.set(1, 0, 0).applyQuaternion(this.q); }
  center() { com.copy(this.com).applyQuaternion(this.q); }
  // уровень колёс под центром машины: у лежащей на крыше v.y — это днище наверху, а gy — земля
  lift() { const v = this.v; v.gy = v.y + com.y - this.com.y; this.up = up.y; v.tipped = up.y < 0.35; v.reach = Math.hypot(f.x, f.z); if (up.y > 0.3 && v.reach > 0.5) v.camRy = v.ry; else if (Math.hypot(V.x, V.z) > 3) v.camRy = Math.atan2(V.x, V.z); }

  // Скорость точки кузова (r — от центра масс) вдоль n и масса, которую чувствует толчок в ней
  vel(n) { return V.x * n.x + V.y * n.y + V.z * n.z + W.x * (r.y * n.z - r.z * n.y) + W.y * (r.z * n.x - r.x * n.z) + W.z * (r.x * n.y - r.y * n.x); }
  feel(n) { a.crossVectors(r, n); return 1 / (1 / this.mass + a.lengthSq() / this.tm); }
  push(n, J, turn = J) { V.addScaledVector(n, J / this.mass); a.crossVectors(r, n); W.addScaledVector(a, turn / this.tm); }
  // скорость точки вдоль поверхности; направление против неё — в t
  slide(n) { t.set(V.x + W.y * r.z - W.z * r.y, V.y + W.z * r.x - W.x * r.z, V.z + W.x * r.y - W.y * r.x); t.addScaledVector(n, -t.dot(n)); const s = t.length(); if (s > 1e-4) t.divideScalar(-s); return s; }
  // толчок от аварии или взрыва: r — точка от центра машины, J — импульс, кг·м/с
  twist(p, y, l) { this.axes(); this.spin.addScaledVector(lf, p).addScaledVector(up, y).addScaledVector(f, l); this.wake(); }
  wake() { this.sleep = false; this.still = 0; }

  drive(dt, throttle, steer, brake, handbrake) {
    this.v.brakeK = brake ? 1 : 0; this.v.skidK = handbrake ? 1 : 0; // колодки и шины снашиваются быстрее
    const v = this.v, s = v.spec, w = G.world;
    if (v.m !== this.m) { v.rig = null; v.drive(dt, throttle, steer, brake, handbrake); return; }
    v.handbrake = !!handbrake;
    if (!w.loaded(v.x, v.z) || v._sx == null || v._hold || Math.hypot(v.x - v._sx, v.z - v._sz) > 8) { v.speed = v.slx = v.slz = 0; v.sync(dt); if (!v._hold) this.reset(); return; }
    if (Math.abs(v.ry - this.ry0) > 1e-7) { q1.setFromAxisAngle(Y, v.ry - this.ry0); this.q.premultiply(q1); this.spin.applyQuaternion(q1); this.ry0 = v.ry; } // машину повернули извне
    if (v.spin !== this.spin0) { this.spin.y += v.spin - this.spin0; this.wake(); }
    if (this.sleep && (v.driver && (throttle || steer) || v.moving())) this.wake();
    if (this.sleep) { v.sync(dt); return; }
    const pf = v.dmg.perf(), npc = v.driver !== G.player;
    if (!v.engine || v.fuel <= 0 || v.hp <= 0 || v.dmg.state === 'wreck') throttle = 0;
    if (v.engine && !s.noFuel) v.fuel = Math.max(0, v.fuel - dt * (0.015 + Math.abs(v.speed) * 0.0035));
    const T = v.dmg.tires; for (const c of this.w) { c.flat = 0; c.gone = false; }
    for (const t of T) if (t.st) { const c = this.w.find((c) => c.nodes.includes(t.node)); if (c) { if (t.st === 2 && c.nodes.length < 2) c.gone = true; else c.flat = Math.max(c.flat, 0.18 * t.R); } }
    const n = Math.max(1, Math.ceil(dt / (npc ? 0.034 : 0.0201) - 0.02)), h = Math.min(dt, 0.2) / n;
    const st = Math.abs(steer) < 0.04 ? 0 : clamp(steer, -1, 1);
    for (let i = 0; i < n; i++) this.step(h, throttle, st, !!brake, v.handbrake, pf, npc);
    v.sync(dt);
  }

  step(h, throttle, steer, brake, hand, pf, npc) {
    const v = this.v, s = v.spec, C = G.world.col, k = h * U, M = this.mass, was = this.airT, odd = (this.odd = 1 - (this.odd || 0)); // левые и правые колёса по очереди первые
    this.axes(); this.center(); W.copy(this.spin);
    V.set(Math.sin(v.ry) * v.speed + v.slx, v.vy || 0, Math.cos(v.ry) * v.speed + v.slz);
    const vf = V.dot(f), max = s.maxSpeed * pf.top;
    v.crashT = Math.max(0, v.crashT - h); this.boomT = Math.max(0, this.boomT - h);

    // ---------- руль: плавно, на скорости угол меньше, в заносе и на ручнике — полный ----------
    this.raw += (steer - this.raw) * (1 - Math.exp(-10 * h));
    const curve = npc ? this.raw : this.raw * Math.abs(this.raw); let ang = curve * this.lock * pf.steer;
    if (vf > 1 && (!hand || this.solo)) {
      // мотоцикл поворачивает наклоном: не круче, чем держит седок; машина — в пределах сцепления, если не ловит занос
      const slide = -V.dot(lf), lim = this.solo ? Math.atan((hand ? 40 : 24) * this.base / (vf * vf)) : Math.asin(Math.min(1, 1.3 * this.grip * U / (vf * vf)));
      if (this.solo || !(ang < 0 && slide < -2 || ang > 0 && slide > 2)) ang = clamp(ang, -lim, lim);
    }
    v.steer = ang;

    // Обслуживание машины: состояние масла, колодок и шин влияет и на разгон, и на торможение,
    // и на сцепление. У чужих и служебных машин его нет — они всегда исправны.
    const sv = svcPerf(v);
    // ---------- педали ----------
    let gas = 0, stop = brake ? 1 : 0;
    if (!brake) { if (throttle > 0 && vf < -1 || throttle < 0 && vf > 1) stop = Math.abs(throttle); else if (throttle > 0) gas = s.accel * pf.acc * sv.acc * throttle * (1 - 0.7 * Math.max(0, vf) / Math.max(max, 1)) * clamp((max - vf) / 2, 0, 1); else if (throttle < 0) gas = s.accel * 0.6 * throttle * clamp((vf + max * 0.35) / 2, 0, 1); }

    // ---------- опора: луч каждого колеса вниз по кузову ----------
    // Сцепление дороги прямо сейчас: 1 — сухой асфальт, меньше — дождь, снег, гололёд.
    // На скорости по лужам колёса всплывают (аквапланирование) и держат ещё хуже.
    let wgrip = roadGrip();
    const wetRoad = roadWet();
    if (wetRoad > 0.2 && vf > 15) wgrip *= 1 - wetRoad * clamp((vf - 15) / 22, 0, 1) * 0.28;
    v.gripNow = wgrip;
    // передок держит, зад срывается (доли потери сцепления по осям — их можно менять на лету)
    // Подобрано замерами в игре: при таком соотношении на мокром асфальте машину заметно заносит
    // (угол заноса вырастает вчетверо), а тормозной путь становится почти в полтора раза длиннее.
    const slip = 1 - wgrip, wFront = (1 - slip * (this.wetF ?? 0.18)) * sv.grip, wRear = Math.max(0.25, 1 - slip * (this.wetR ?? 1.6)) * sv.grip;
    V.y -= GRAVITY * h;
    const S = this.travel; let on = 0, drv = 0, high = 0, hard = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.w[i], F = i < 2; w.on = false; w.c = 0;
      if (w.gone || up.y < 0.25) continue;
      const droop = F ? this.front : this.rear, low = -droop + w.flat, top = Math.max(s.h * 0.75, S + 0.4), x = w.x - this.com.x, z = w.z - this.com.z;
      const yt = top - this.com.y, ox = v.x + com.x + lf.x * x + up.x * yt + f.x * z, oy = v.y + com.y + lf.y * x + up.y * yt + f.y * z, oz = v.z + com.z + lf.z * x + up.z * yt + f.z * z;
      const d = C.probe(ox, oy, oz, -up.x, -up.y, -up.z, top - low); if (d < 0) continue;
      const N = C.normal; if (N.x * up.x + N.y * up.y + N.z * up.z < 0.35) continue;
      w.on = true; w.mat = C.mat; w.n.set(N.x, N.y, N.z); w.c = (top - d - low) / S; w.p.set(ox - up.x * d - v.x - com.x, oy - up.y * d - v.y - com.y, oz - up.z * d - v.z - com.z);
      on++; if (this.drv === '4' || this.drv === 'F' === F) drv++;
    }
    // пружины и гашение
    for (const w of this.w) if (w.on) { r.copy(w.p); w.vn = this.vel(w.n); if (-w.vn > hard) hard = -w.vn; }
    for (let i = 0; i < 4; i++) {
      const w = this.w[i]; if (!w.on) continue;
      const K = i < 2 ? this.kf : this.kr; r.copy(w.p);
      const J = Math.min(w.c, 1.15) * M * K * h; w.j = J; this.push(w.n, J);
      if (w.c > 1) high = Math.max(high, (w.c - 1) * S);
    }
    for (let j = 0; j < 4; j++) {
      const w = this.w[j ^ odd]; if (!w.on) continue;
      r.copy(w.p); const m = this.feel(w.n), vn = this.vel(w.n); let J = -Math.min(this.damp * k, DAMP_MAX) * w.vn;
      if (w.c > 1 && vn < 0) J = -vn; // пружина сжата до упора
      else if (J > 0 && J + vn > 0) J = vn >= 0 ? 0 : -vn; else if (J < 0 && J + vn < 0) J = vn <= 0 ? 0 : -vn;
      J *= m; if (w.c <= 1 && J > w.j * DAMP_OF_SPRING) J = w.j * DAMP_OF_SPRING;
      this.push(w.n, J);
    }
    // ---------- шины: тяга, тормоз и боковой увод в пределах круга сцепления ----------
    let skid = 0;
    if (on) {
      const c = Math.cos(ang), sn = Math.sin(ang), dive = this.anti;
      for (let i = 0; i < 4; i++) { const w = this.w[i]; if (!w.on) continue; r.copy(w.p); w.sx = V.x + W.y * r.z - W.z * r.y; w.sy = V.y + W.z * r.x - W.x * r.z; w.sz = V.z + W.x * r.y - W.y * r.x; }
      for (let i = 0; i < 4; i++) {
        const w = this.w[i], F = i < 2; if (!w.on) continue;
        const n = w.n; r.copy(w.p);
        // направление качения вдоль земли, у передних — с поворотом руля
        let d = f.dot(n), fx = f.x - n.x * d, fy = f.y - n.y * d, fz = f.z - n.z * d; const l = Math.hypot(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l;
        let rx = fy * n.z - fz * n.y, ry = fz * n.x - fx * n.z, rz = fx * n.y - fy * n.x; // вправо
        if (F) { const x = fx * c + rx * sn, y = fy * c + ry * sn, z = fz * c + rz * sn; rx = rx * c - fx * sn; ry = ry * c - fy * sn; rz = rz * c - fz * sn; fx = x; fy = y; fz = z; }
        const sf = w.sx * fx + w.sy * fy + w.sz * fz, sr = w.sx * rx + w.sy * ry + w.sz * rz, two = F ? 2 * this.tb : 2 - 2 * this.tb;
        // Погода: дождь, снег и гололёд отнимают сцепление у каждого колеса. Из-за этого же
        // упирается в предел и торможение (br = min(br, grip)), поэтому тормозной путь растёт сам
        // собой, а в повороте колёса срываются в скольжение раньше — машину заносит.
        // На скользкой дороге оси держат по-разному: передок теряет сцепление вполовину, а зад —
        // полностью. Поэтому машину не просто «несёт прямо», а разворачивает: зад срывается в занос,
        // и его надо ловить рулём — как в GTA San Andreas и как на настоящей мокрой дороге.
        let grip = this.grip * gripOf(w.mat) * (F ? wFront : wRear) * h * (w.flat ? 0.65 : 1) * (npc ? 1.15 : two * Math.min(2, 4 * w.c * (F ? 2 * this.sb : 2 - 2 * this.sb) * this.F));
        if (w.skid) grip *= this.loss;
        const lockd = hand && !F, driven = this.drv === '4' || this.drv === 'F' === F; let side = -sr / on, fwd = 0, br = stop ? this.brk * sv.brake / 4 * (F ? 2 * this.bb : 2 - 2 * this.bb) * stop * h : 0, thrust = false;
        if (w.flat) side += Math.min(Math.abs(sf), 7.5) * (Math.random() - 0.5) * 0.12;
        if (lockd) fwd = -sf / on;
        else if (br) { br = Math.min(br, grip * 0.92); fwd = clamp(-sf / on, -br, br); }
        else if (gas && driven) { fwd = gas * h / (this.drv === '4' ? 4 : 2); side = clamp(side, -grip, grip); thrust = true; }
        else { const roll = (this.bike ? 27 / (M + 200) : 45 / M) * U * h * (gas ? 0 : 1); fwd = clamp(-sf / on, -roll, roll); }
        const q = Math.hypot(side, fwd); w.skid = q > grip; if (w.skid) { const u = grip / q; side *= u; fwd *= u; if (q > grip * 1.25) skid = Math.max(skid, Math.min(1, (q / grip - 1) * 0.6) * (lockd || Math.abs(sr) > 2.5 || thrust ? 1 : 0.4)); }
        if (!side && !fwd) continue;
        // общий толчок — всей массе, поворачивающий — с учётом плеча; против клевка продольная часть слабее
        const tw = fwd * (1 - dive * (br || lockd ? 1 : thrust ? 0.5 : 0));
        V.x += rx * side + fx * fwd; V.y += ry * side + fy * fwd; V.z += rz * side + fz * fwd;
        a.set(rx * side + fx * tw, ry * side + fy * tw, rz * side + fz * tw); const e = a.length(); if (e < 1e-7) continue;
        a.divideScalar(e); up2.copy(a); const m = this.feel(up2); W.addScaledVector(a, e * m / this.tm);
      }
    }
    // без ручника занос сам собой в волчок не уходит: пальцем на экране его не поймать
    if (on > 2 && !hand && !this.solo) { const o = Math.abs(V.dot(lf)) - 2; if (o > 0) W.y -= W.y * Math.min(0.5, o * 0.9 * h); }
    // двухколёсный поворачивает не резче, чем позволяют руль и наклон, иначе он крутится волчком на месте
    if (on && this.solo) { const o = hand ? 1.9 : Math.abs(vf * Math.tan(ang)) / this.base * 1.2 + 0.35; if (Math.abs(W.y) > o) W.y += (clamp(W.y, -o, o) - W.y) * Math.min(1, 14 * h); }
    v.slip = skid;
    if (skid > 0.35 && (this.smokeT = (this.smokeT || 0) - h) <= 0 && FX.near(v.x, v.z, 70)) { this.smokeT = 0.07; for (let i = 0; i < 4; i++) { const w = this.w[i]; if (w.on && w.skid && KIND[w.mat] === '2') FX.smoke(v.x + com.x + w.p.x, v.y + com.y + w.p.y + 0.15, v.z + com.z + w.p.z, { alpha: 0.12 + 0.12 * skid, size: 0.35, life: 0.9, tone: 0.15, up: 0.5 }); } }

    // ---------- вода ----------
    const wy = C.waterY(v.x, v.z), cy = v.y + com.y; v.sunk = false;
    if (wy != null && cy < wy + 0.2 && cy > wy - 6) {
      const g = C.floor(v.x, v.z, cy, 0.3);
      if (g == null || g < wy - 1.2) { const d = Math.exp(-2.5 * h), to = wy - 1.4 + this.com.y; v.sunk = cy < wy - 0.3; V.multiplyScalar(d); W.multiplyScalar(d); V.y += (GRAVITY + (to - cy) * 14) * h; W.addScaledVector(a.crossVectors(up, Y), 6 * h); if (v.sunk) v.engine = false; }
    }

    // ---------- сопротивление воздуха; вращение гаснет на 1 % за шаг ----------
    V.multiplyScalar(Math.max(0, 1 - V.length() / U * this.drag * k)); W.multiplyScalar(Math.pow(0.99, k));
    if (this.solo) W.addScaledVector(f, -W.dot(f)); // мотоцикл держит седок
    const wl = W.length(); if (wl > 9) W.multiplyScalar(9 / wl);
    // лежащую машину можно раскачать рулём
    if (!on && this.touch && up.y < 0.6 && steer && !npc && Math.abs(W.dot(f)) < 2.6) W.addScaledVector(f, steer * 9 * h);

    // ---------- движение ----------
    const cx = com.x, cz = com.z, y0 = v.y + com.y;
    if (wl > 1e-5) { const l = W.length(); q1.setFromAxisAngle(a.copy(W).divideScalar(l), l * h); this.q.premultiply(q1).normalize(); }
    if (this.solo) { eu.setFromQuaternion(this.q, 'YXZ'); eu.z = 0; eu.x = clamp(eu.x, -1.5, 1.5); this.q.setFromEuler(eu); }
    this.axes(); this.center();
    v.y = y0 + V.y * h - com.y;
    let nx = v.x + V.x * h + cx - com.x, nz = v.z + V.z * h + cz - com.z;
    if (high > 0.01) v.y += high;

    // ---------- кузов о землю ----------
    let big = 0, deep = 0, dx = 0, dy = 0, dz = 0, bp = null, slide = 0, n = 0, squat = 0;
    for (let i = 0; i < 4; i++) if (this.w[i].on) squat = Math.max(squat, this.w[i].c * S - (i < 2 ? this.front : this.rear));
    const flat = up.y > 0.94 && on > 2 && squat - V.y * h < 0.08 && W.lengthSq() < 0.2;
    for (const p of flat ? this.under : this.points) {
      if (flat && p.x && p.z * vf < 0) continue;
      r.copy(p).sub(this.com).applyQuaternion(this.q); if (r.y > 0.3 && up.y > 0.5) continue;
      const px = nx + com.x + r.x, py = v.y + com.y + r.y, pz = nz + com.z + r.z, y = C.floor(px, pz, py, 0.3 + Math.max(0, -V.y) * h * 1.6); if (y == null || y <= py) continue;
      const N = C.normal, d = (y - py) * N.y, c = (hits[n] ??= { r: new THREE.Vector3(), n: new THREE.Vector3(), p: null, J: 0 }); if (d > deep) { deep = d; dx = N.x; dy = N.y; dz = N.z; }
      c.r.copy(r); c.n.set(N.x, N.y, N.z); c.p = p; c.J = 0; n++;
    }
    this.touch = n;
    // удары всех точек считаются разом и делятся поровну, как в движке, — в несколько проходов
    for (let pass = 0; pass < 4 && n; pass++) {
      let m = 0; for (let i = 0; i < n; i++) { const c = hits[i]; r.copy(c.r); c.v = this.vel(c.n); if (c.v < -1e-4) m++; }
      if (!m) break;
      for (let i = 0; i < n; i++) {
        const c = hits[i]; if (c.v >= -1e-4) continue;
        r.copy(c.r); c.s = -(1 + (!pass && c.v < -1 ? BOUNCE : 0)) * c.v * this.feel(c.n) / m; c.J += c.s;
        c.t = this.slide(c.n);
      }
      for (let i = 0; i < n; i++) {
        const c = hits[i]; if (c.v >= -1e-4) continue;
        r.copy(c.r); this.push(c.n, c.s, c.s * 0.9);
        this.slide(c.n); if (c.t > 0.01) { const f0 = this.feel(t); this.push(t, Math.min(FRICTION * c.s, c.t * f0 / m)); slide = Math.max(slide, c.t); } // трение вдоль земли — не больше доли от удара
      }
    }
    for (let i = 0; i < n; i++) if (hits[i].J > big) { big = hits[i].J; bp = hits[i].p; hit.copy(hits[i].n); }
    if (deep > 0.004) { const e = deep - 0.004; nx += dx * e; v.y += dy * e; nz += dz * e; }
    // под центром машины всегда должна быть земля
    if (!on) {
      const cy1 = v.y + com.y, g = C.floor(nx, nz, cy1, 1);
      if (g != null && g > cy1 - 0.12) { v.y += g - cy1 + 0.2; V.y = Math.max(V.y, 0); }
      else if (g == null && !(wy != null && cy1 > wy - 6) && (this.gone = (this.gone || 0) + h) > 0.6) { v.x = nx; v.z = nz; v.y = G.world.resolveY(nx, nz); v.pitch = v.roll = 0; v.speed = v.slx = v.slz = 0; this.reset(); return; }
      else if (g != null) this.gone = 0;
      if (V.y > 1) { const top = C.ceiling(nx, nz, v.gy + 0.3); if (v.gy + s.h > top) { v.y -= v.gy + s.h - top; V.y = -0.1 * V.y; } }
    }

    // ---------- итог шага ----------
    const nose = Math.atan2(f.x, f.z); if (Math.hypot(f.x, f.z) > 0.02) v.ry += Math.atan2(Math.sin(nose - v.ry), Math.cos(nose - v.ry));
    this.ry0 = v.ry; eu.setFromQuaternion(this.q, 'YXZ'); v.pitch = eu.x; v.roll = eu.z;
    if (!gas && on > 2 && !steer && Math.abs(V.x) < REST && Math.abs(V.z) < REST && up.y > 0.9 && (brake || vf < REST && !throttle)) { V.x *= 0.5; V.z *= 0.5; }
    const sx = Math.sin(v.ry), cz2 = Math.cos(v.ry); v.speed = V.x * sx + V.z * cz2; v.slx = V.x - sx * v.speed; v.slz = V.z - cz2 * v.speed; v.vy = V.y;
    this.spin.copy(W); v.spin = v.yawRate = this.spin0 = W.y;
    this.airT = on || this.touch ? 0 : this.airT + h; v.air = this.airT > 0.08; this.lift();
    if (!on && !this.touch) v.fell = Math.max(v.fell || 0, -V.y);

    // ---------- последствия ----------
    if (on && was > 0.2 && hard > 4) v.dmg.land(hard);
    if (big > 0) this.crunch(big * Math.min(n, 2), bp, slide);
    if (this.solo && this.touch && up.y < 0.3) this.throwRider(hard + big / M);
    this.flipped(h);
    if (v.travel(nx, nz, h)) this.wake();
    if (v.spin !== this.spin0) { this.spin.y += v.spin - this.spin0; this.spin0 = v.spin; }

    // стоит и никем не управляется — больше не считать
    const calm = !gas && (on > 2 || this.touch > 1 || this.solo && on) && Math.abs(v.speed) + Math.abs(v.slx) + Math.abs(v.slz) < 0.25 && Math.abs(V.y) < 0.6 && W.lengthSq() < 0.03;
    if (calm && !v.driver && !v.sunk) { if (++this.still > 14 && !(v.tipped && v.dmg.state !== 'wreck')) { this.sleep = true; this.spin.set(0, 0, 0); v.speed = v.slx = v.slz = v.spin = v.yawRate = v.vy = this.spin0 = 0; v.air = false; } } else this.still = 0;
    v._sx = v.x; v._sz = v.z;
  }

  // Удар кузовом о землю. Снизу его гасит днище, крыша, нос и борта мнутся
  crunch(J, p, slide) {
    const v = this.v, dv = J / this.mass; if (dv < 0.6) return;
    const from = hit.dot(up), n = q2.copy(this.q).invert(), d = t.copy(hit).applyQuaternion(n), vis = FX.near(v.x, v.z, 70);
    if (vis && this.boomT <= 0 && (dv > 1.5 || slide > 6)) { this.boomT = 0.12; r.copy(p).applyQuaternion(this.q); FX.sparks(v.x + r.x, v.y + r.y + 0.05, v.z + r.z, Math.min(16, 3 + Math.round(dv * 2)), 0, 0, 3); }
    if (dv > 2.2) { v.playCrashSound(clamp(dv / 16, 0.12, 1)); if (v.driver && v.driver === G.player) G.player.shake = Math.max(G.player.shake || 0, Math.min(3, dv * 0.25)); }
    if (from < 0.6) v.dmg.hit(p.x, p.y, p.z, d.x, d.z, J / U, { roof: from < -0.5 });
  }

  // На крыше: прочность тает, потом пожар и взрыв
  flipped(h) {
    const v = this.v; if (!(up.y < 0 && this.touch) || this.solo || v.dmg.state === 'wreck') { if (up.y > 0.2) this.flipT = 0; return; }
    if (V.lengthSq() > 9) return;
    const was = this.flipT; this.flipT += h;
    if (was < 0.4 && this.flipT >= 0.4 && v.driver && v.driver === G.player) import('./ui.js').then((u) => u.notify('Машина перевернулась! Раскачайте её рулём или выбирайтесь — она загорится', 'err', 4000)).catch(() => {});
    if (this.flipT > FLIP_WAIT && v.dmg.state !== 'fire') v.dmg.lose(FLIP_LOSS * h, false);
  }
  // мотоцикл упал набок или на спину: седок вылетает, машина встаёт на колёса
  throwRider(dv) {
    const v = this.v, pl = G.player; this.q.setFromAxisAngle(Y, v.ry); this.spin.set(0, 0, 0); W.set(0, 0, 0); V.multiplyScalar(0.5); this.axes(); this.center();
    if (v.driver === pl && G.gp && !G.gp.dead) { pl.hurt(clamp(dv * 3, 6, 45), 'Авария'); G.gp.exitVehicle(true); }
  }

  // поставить лежащую машину на колёса; false — над ней нет места
  right() {
    const v = this.v; if (up2.set(0, 1, 0).applyQuaternion(this.q).y > 0.35) return false;
    this.center(); const x = v.x + com.x, z = v.z + com.z, g = G.world.col.floor(x, z, v.y + com.y, 0.5); if (g == null || G.world.col.ceiling(x, z, g + 0.3) < g + v.spec.h) return false;
    const ry = Math.hypot(f.set(0, 0, 1).applyQuaternion(this.q).x, f.z) > 0.2 ? Math.atan2(f.x, f.z) : v.ry;
    this.put(x, g, z, ry); return true;
  }
  // поставить машину на колёса в точку, лицом по ry
  put(x, g, z, ry) {
    const v = this.v; v.x = x; v.z = z; v.y = g + 0.35; v.ry = this.ry0 = ry; v.pitch = v.roll = 0; v.speed = v.slx = v.slz = v.vy = v.spin = v.yawRate = this.spin0 = 0; v._sx = x; v._sz = z;
    this.q.setFromAxisAngle(Y, ry); this.spin.set(0, 0, 0); this.flipT = 0; this.axes(); this.center(); this.lift(); this.wake(); FX.movers.add(v); v.sync(0);
  }

  // Поза: кузов и колёса на своих пружинах
  pose() { const g = this.v.group; g.quaternion.copy(this.q); this.wheels(); }
  wheels(k = 0.5) {
    for (let i = 0; i < 4; i++) {
      const w = this.w[i], to = w.on ? clamp(w.c, 0, 1) * this.travel - (i < 2 ? this.front : this.rear) : -(i < 2 ? this.front : this.rear);
      w.off += (to - w.off) * k; for (const n of w.nodes) n.position.y = n.userData.y0 + w.off;
    }
  }
}
