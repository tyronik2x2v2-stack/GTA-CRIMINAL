// Повреждения транспорта по правилам GTA San Andreas.
// Кузов не мнётся по вершинам: у каждой детали есть состояния «целая → битая → болтается → оторвана».
// Сила удара = масса × потеря скорости, стойкость машины — из handling.cfg (масса и множитель урона).
// Прочность 1000: ниже 650 идёт пар, к 250 он чернеет, ниже 250 машина горит и через 5 секунд взрывается.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp, rand } from './state.js';
import { FX } from './fx.js';
import { buildParts, PANELS, LAMPS } from './carparts.js';

export const HP_MAX = 1000;
const STEAM_HP = 650, BLACK_HP = 390, FIRE_HP = 250, FIRE_TIME = 5;
const MIN_FORCE = 25;      // слабее — без последствий
const BREAK_FORCE = 150;   // с этой силы деталь переходит в следующее состояние
// чувствительность деталей к удару
const SOFT = { bump: 2.5, door: 3.2, hood: 1.4, trunk: 1.6, lamp: 1.7, screen: 0.7 };

// handling.cfg: масса, кг, и множитель урона от столкновений
const HANDLING = {
  scooter: [350, 0.11], moto: [500, 0.15], hatch: [1000, 0.5], sedan: [1600, 0.24], suv: [1700, 0.23], sport: [1400, 0.72],
  muscle: [1500, 0.5], taxi: [1450, 0.51], van: [1900, 0.5], police: [1600, 0.24], pickup: [1700, 0.2], lux: [1850, 0.6],
  humvee: [2500, 0.25], m5f90: [1900, 0.5], // Patriot и своя машина: масса M5 настоящая, стойкость как у Buffalo
};
export const handling = (v) => HANDLING[v.model] || (v.spec.fleet ? [v.spec.mass, v.spec.dmg] : null) || [clamp(v.spec.len * v.spec.wid * v.spec.h * 105, 180, 4500), 0.5];

let lampMats = null, charMat = null;
const brokenLamp = (rear) => {
  lampMats ??= { f: new THREE.MeshStandardMaterial({ color: '#25282b', roughness: 0.3, metalness: 0.6 }), r: new THREE.MeshStandardMaterial({ color: '#2e0c0c', roughness: 0.35, metalness: 0.4 }) };
  return rear ? lampMats.r : lampMats.f;
};
// обугленный остов: та же текстура, но чёрная
const burnt = new WeakMap();
function burntMat(m) {
  if (m.name === 'Burnt') return m;
  if (!m.map) return (charMat ??= new THREE.MeshStandardMaterial({ name: 'Burnt', color: '#15120f', roughness: 1, metalness: 0.1, side: THREE.DoubleSide }));
  if (!burnt.has(m)) burnt.set(m, new THREE.MeshStandardMaterial({ name: 'Burnt', map: m.map, color: '#1d1915', roughness: 1, metalness: 0, alphaTest: m.alphaTest, side: m.side }));
  return burnt.get(m);
}
const flags = (p) => p.d | (p.o << 1) | (p.g << 2);

export class VehicleDamage {
  constructor(v) {
    this.v = v;
    this.count = 0;                 // сколько раз машина получала повреждения деталей
    this.ready = false; this.failed = false;
    this.parts = null;              // детали (carparts.js), готовятся при первой аварии
    this.broken = 0;                // биты разбитых фар
    this.tires = [];                // 0 целое, 1 пробито, 2 оторвано
    this.state = 'ok';              // ok | smoke | fire | wreck
    this.fireT = 0; this.wreckT = 0;
    this.loose = false; this.lastSp = 0; this.lastRy = v.ry;
    this.acc = { smoke: 0, fire: 0 };
    this.netDirty = true; this.netStr = '';
    this.remote = v.kind === 'remote';
    const e = v.m.engine;
    this.bay = e ? new THREE.Vector3(e.x, e.y + 0.25, e.z) : v.spec.kind === 'bike' ? new THREE.Vector3(0, 0.55, 0.1) : new THREE.Vector3(0, v.spec.h * 0.62, v.spec.len * 0.32);
  }

  // ---------- детали ----------
  prepare() {
    if (this.ready) return true;
    if (this.failed) return false;
    try {
      this.parts = buildParts(this.v);
      const m = this.v.m;
      for (const spin of m.wheels || []) {
        const node = spin.parent && spin.parent !== m.root ? spin.parent : spin;
        const at = m.root.worldToLocal(node.getWorldPosition(new THREE.Vector3()));
        this.tires.push({ spin, node, at, base: node.position.clone(), R: m.rollingRadius, st: 0, left: at.x >= 0, front: at.z >= 0 });
      }
      this.ready = true;
    } catch (e) { console.warn('Повреждения: детали не подготовлены', this.v.model, e); this.failed = true; }
    return this.ready;
  }
  // показать целый кузов или набор деталей
  swap(broken) {
    const P = this.parts;
    if (!P || P.on === broken) return;
    P.on = broken;
    for (const o of P.whole) o.visible = !broken;
    for (const o of P.kit) o.visible = broken;
  }
  show(p) {
    const glass = p.key === 'screen';
    for (const o of p.ok) o.visible = !p.d;
    for (const o of p.dam) o.visible = !!p.d;
    if (!p.dam.length && !glass) for (const o of p.ok) o.visible = true;
    p.pivot.visible = !p.g;
    if (p.fill) p.fill.visible = !!(p.o || p.g);
    if (!p.o || p.g) { p.a = p.w = p.tear = 0; }
    this.pose(p);
  }
  pose(p) {
    if (!p.axis) return;
    p.pivot.rotation[p.axis] = p.sgn * p.a;
    if (p.axis === 'y') p.pivot.userData.open = p.a / 1.12;
  }
  // деталь переходит в следующее состояние: битая → болтается → оторвана
  progress(p, n = 1) {
    if (!p || p.g) return false;
    for (let i = 0; i < n && !p.g; i++) {
      if (p.key === 'screen') { if (!p.d) p.d = 1; else p.g = 1; }
      else if (!p.d) p.d = 1;
      else if (!p.o) { p.o = 1; p.w = p.axis === 'z' ? 1 : rand(3, 6); }
      else p.g = 1;
    }
    if (p.g) this.fly(p);
    this.touch(p);
    return true;
  }
  touch(p) {
    this.count = Math.max(1, this.count); this.netDirty = true;
    this.swap(true); this.show(p);
    if (p.o && !p.g) { this.loose = true; FX.track(this.v); }
  }
  // оторванная деталь улетает с машины
  fly(p) {
    const v = this.v, sc = p.key === 'screen';
    const w = this.world(p.pivot.position.x + p.c.x, p.pivot.position.y + p.c.y, p.pivot.position.z + p.c.z);
    if (!FX.near(w.x, w.z, 120)) return;
    if (sc) { FX.shards(w.x, w.y, w.z, 24, Math.sin(v.ry), Math.cos(v.ry)); G.sfx?.glass?.(); return; }
    if (!FX.ready) return;
    const obj = new THREE.Group(), src = p.dam.length ? p.dam : p.ok, f = Math.sin(v.ry), k = Math.cos(v.ry);
    for (const o of src) { const c = o.clone(true); c.visible = true; c.position.sub(p.c); obj.add(c); }
    const side = Math.sign(p.pivot.position.x + p.c.x) * (/^door/.test(p.key) ? 1 : 0), out = p.key === 'trunk' || p.key === 'bump_R' ? -1 : 1;
    const vx = f * v.speed + (v.slx || 0), vz = k * v.speed + (v.slz || 0), s = rand(2, 4);
    FX.part(obj, {
      x: w.x, y: w.y + 0.15, z: w.z, yaw: v.ry, lie: /^door/.test(p.key) ? (p.box.max.x - p.box.min.x < p.box.max.z - p.box.min.z ? [0, Math.PI / 2] : [Math.PI / 2, 0]) : [0, 0],
      vx: vx * 0.85 + (side ? k * side : f * out) * s, vy: rand(2.5, 5), vz: vz * 0.85 + (side ? -f * side : k * out) * s, ax: rand(-6, 6), az: rand(-6, 6),
    });
  }
  lamp(key, quiet = false) {
    const i = LAMPS.indexOf(key), o = this.parts?.lamps[key];
    if (this.broken & (1 << i)) return;
    this.broken |= 1 << i; this.count = Math.max(1, this.count); this.netDirty = true;
    if (!o) return;
    this.swap(true);
    o.traverse((m) => { if (m.isMesh) { m.userData.vxLamp ??= m.material; m.material = brokenLamp(i > 1); } });
    if (!quiet) { const s = this.v.spec, w = this.world(s.wid * 0.36 * (i % 2 ? -1 : 1), s.h * 0.45, s.len * 0.48 * (i > 1 ? -1 : 1)); if (FX.near(w.x, w.z, 60)) FX.shards(w.x, w.y, w.z, 6); }
  }

  // ---------- столкновения ----------
  // точка удара и направление (внутрь кузова) в осях машины, dv — потеря скорости, м/с
  hit(x, y, z, dx, dz, dv) {
    const v = this.v, [mass, mul] = handling(v), imp = mass * dv / 50;
    if (this.state === 'wreck' || imp <= MIN_FORCE) return;
    const k = mul * 2000 / mass;
    this.lose((imp - MIN_FORCE) * k * 0.6 * (v.driver === G.player ? 0.5 : 0.25));
    const force = imp * k;
    if (force * SOFT.door > BREAK_FORCE && this.prepare() && this.parts) this.crash(force, x, z, dx, dz);
    if (FX.near(v.x, v.z, 90) && dv > 3) {
      const w = this.world(x, y, z), c = Math.cos(v.ry), s = Math.sin(v.ry), hard = clamp(dv / 18, 0, 1.4);
      FX.sparks(w.x, w.y, w.z, Math.round(4 + hard * 14), -(c * dx + s * dz) * 2, -(-s * dx + c * dz) * 2, 3.5);
    }
  }
  // какие детали получают удар
  crash(force, x, z, dx, dz) {
    const P = this.parts.panels, steps = (f) => (f > 600 ? 2 + (Math.random() < 0.35 ? 1 : 0) : f > 400 ? 2 : f > BREAK_FORCE ? 1 : 0);
    const take = (key, k) => { const n = steps(force * k); if (n && P[key]) this.progress(P[key], n); };
    const lamps = (e) => { if (force * SOFT.lamp > BREAK_FORCE) for (const s of ['L', 'R']) if ((s === 'L' ? x : -x) > 0.2 || force > 260 || Math.random() < 0.35) this.lamp('lamp_' + e + s); };
    this.count++;
    if (Math.abs(dz) >= Math.abs(dx)) {
      const front = dz < 0, bump = P[front ? 'bump_F' : 'bump_R'], bare = !bump || bump.d;
      take(front ? 'bump_F' : 'bump_R', SOFT.bump);
      // за сбитым бампером удар принимают капот или багажник
      take(front ? 'hood' : 'trunk', (front ? SOFT.hood : SOFT.trunk) * (bare ? 1 : 0.8));
      lamps(front ? 'F' : 'R');
      if (front) take('screen', SOFT.screen);
      if (!front && this.parts.panels.door_RL && this.v.spec.kind === 'van') take(x > 0 ? 'door_RL' : 'door_RR', SOFT.door * 0.6);
    } else {
      const s = x > 0 ? 'L' : 'R', L = this.v.spec.len;
      const doors = ['door_' + s, 'door_R' + s].map((q) => P[q]).filter((p) => p && p.axis === 'y' && Math.abs(p.c.z) > Math.abs(p.c.x));
      const near = doors.sort((a, b) => Math.abs(a.pivot.position.z + a.c.z - z) - Math.abs(b.pivot.position.z + b.c.z - z))[0];
      if (z > L * 0.3) { take('bump_F', SOFT.bump * 0.7); lamps('F'); } else if (z < -L * 0.3) { take('bump_R', SOFT.bump * 0.7); lamps('R'); }
      else if (near) take(near.key, SOFT.door);
    }
  }
  // трение бортом о стену: только искры
  scrape(x, y, z) { const v = this.v; if (FX.near(v.x, v.z, 70)) { const w = this.world(x, y, z); FX.sparks(w.x, w.y, w.z, 6, 0, 0, 2.5); } }
  // приземление после прыжка; часть удара съедает подвеска
  land(dv) {
    const v = this.v, [mass, mul] = handling(v), f = mass * (dv - 7) / 50 * (mul * 2000 / mass);
    if (this.remote || f <= 0) return;
    this.lose(f * 0.6 * (v.driver === G.player ? 0.5 : 0.25));
    v.tilt.vp += clamp(dv * 0.05, 0, 0.8);
    if (f > 120 && this.prepare() && this.parts) for (const k of ['bump_F', 'bump_R']) if (Math.random() < 0.5) this.progress(this.parts.panels[k]);
    if (v.driver === G.player) v.playCrashSound(clamp(dv / 24, 0.2, 1));
  }
  // пуля: колесо спускает, лючок бака взрывает машину; true — урон кузову уже не нужен
  shot(at) {
    if (!at || this.state === 'wreck') return false;
    const v = this.v, c = Math.cos(v.ry), s = Math.sin(v.ry), dx = at.x - v.x, dz = at.z - v.z, x = dx * c - dz * s, y = at.y - v.y, z = dx * s + dz * c;
    const cap = v.m.cap;
    if (cap && Math.hypot(cap.x - x, cap.y - y, cap.z - z) < 0.2) { this.explode(); return true; }
    if (!this.prepare()) return false;
    const i = this.tires.findIndex((t) => t.st === 0 && Math.sign(t.at.x || x) === Math.sign(x) && Math.hypot(t.at.z - z, t.at.y - y) < t.R * 1.05);
    if (i >= 0) { this.burst(i); return true; }
    return false;
  }
  burst(i) {
    const t = this.tires[i];
    if (!t || t.st) return;
    t.st = 1; this.count = Math.max(1, this.count); this.netDirty = true;
    this.tire(t);
    const w = this.world(t.at.x, t.at.y, t.at.z);
    if (FX.near(w.x, w.z, 60)) { FX.sparks(w.x, w.y, w.z, 5, 0, 0, 2); G.sfx?.tire?.(); }
  }
  tire(t) {
    t.spin.scale.set(1, t.st ? 0.82 : 1, t.st ? 0.82 : 1);
    t.node.position.copy(t.base); if (t.st === 1) t.node.position.y -= 0.18 * t.R;
    t.node.visible = t.st < 2;
  }
  // взрыв рядом
  blast(k) {
    if (this.remote || this.state === 'wreck') return;
    const v = this.v;
    this.lose(650 * k, true);
    if (G.world.gta && k > 0.3) v.vy = Math.max(v.vy || 0, 4.5 * k);
    if (k > 0.3 && this.prepare() && this.parts) for (const p of Object.values(this.parts.panels)) if (Math.random() < k) this.progress(p, Math.random() < k ? 2 : 1);
  }

  // ---------- прочность, пожар, взрыв ----------
  // от столкновений машина не взрывается сразу: остаётся 1 единица и начинается пожар
  lose(n) {
    const v = this.v, was = v.hp;
    if (n <= 0) return;
    v.hp = Math.max(0, was - n);
    if (v.hp <= 0 && was > 0) v.hp = 1;
    this.afterHpChange();
  }
  afterHpChange() {
    const v = this.v;
    this.netDirty = true; v.damageLevel = 1 - v.hp / HP_MAX;
    if (this.state === 'wreck') return;
    if (v.hp < FIRE_HP) this.ignite();
    else if (v.hp < STEAM_HP && this.state === 'ok') { this.state = 'smoke'; FX.track(v); }
  }
  ignite() {
    const v = this.v;
    if (this.state === 'fire' || this.state === 'wreck') return;
    this.state = 'fire'; this.fireT = FIRE_TIME; this.netDirty = true;
    FX.track(v);
    if (v.driver && v.driver === G.player) import('./ui.js').then((u) => u.notify('Машина горит! Выпрыгивайте — сейчас взорвётся!', 'err', 4500)).catch(() => {});
  }
  explode(quiet = false) {
    const v = this.v;
    if (this.state === 'wreck') return;
    this.state = 'wreck'; this.wreckT = 0; this.netDirty = true; this.count = Math.max(1, this.count);
    v.hp = 0; v.engine = false; v.damageLevel = 1;
    const wp = this.world(0, 0.6, 0);
    if (!this.remote) {
      // машину подбрасывает
      if (G.world.gta) v.vy = 6.5;
      v.slx = (v.slx || 0) + rand(-1.5, 1.5); v.slz = (v.slz || 0) + rand(-1.5, 1.5); v.spin = rand(-1.2, 1.2);
      FX.movers.add(v);
    }
    if (this.prepare()) {
      this.char();
      // у сетевой машины детали приходят от её водителя
      const P = (!this.remote && this.parts?.panels) || {};
      for (const p of Object.values(P)) this.progress(p, p.key === 'screen' ? 2 : Math.random() < 0.55 ? 3 : 2);
      const front = this.tires.filter((t) => t.front && t.st < 2), t = front[(Math.random() * front.length) | 0];
      if (t && !this.remote && v.spec.kind !== 'bike') this.loseWheel(t);
    }
    FX.explosion(wp.x, wp.y, wp.z, { vehicle: v, quiet });
    FX.track(v);
  }
  loseWheel(t, quiet = false) {
    const v = this.v;
    t.st = 2; this.netDirty = true;
    if (!quiet && FX.ready && FX.near(v.x, v.z, 120)) {
      const o = t.node.clone(true), w = this.world(t.at.x, t.at.y, t.at.z), s = t.left ? 1 : -1, c = Math.cos(v.ry), f = Math.sin(v.ry);
      o.traverse((m) => { if (m.isMesh) m.material = burntMat(m.material); });
      FX.part(o, { x: w.x, y: w.y + 0.2, z: w.z, yaw: v.ry, vx: c * s * rand(4, 8) + f * rand(-3, 4), vy: rand(4, 7), vz: -f * s * rand(4, 8) + c * rand(-3, 4), wheel: true, r: t.R });
    }
    this.tire(t);
  }
  // сгоревший остов: всё чёрное, без стёкол и фар
  char() {
    this.swap(true);
    this.v.m.root.traverse((o) => {
      if (!o.isMesh || Array.isArray(o.material) || o.userData.vxMat) return;
      o.userData.vxMat = o.userData.vxLamp || o.material;
      if (/glass|shatter|lens/i.test(o.material.name || '')) { o.userData.vxHid = true; o.layers.disable(0); return; }
      o.material = burntMat(o.material);
    });
    this.v.tiltStatic = this.v.spec.kind === 'bike' ? null : { p: 0.03, r: rand(-0.04, 0.04) };
  }

  // ---------- езда ----------
  // в GTA битый кузов не мешает ехать; мешают пробитые и потерянные колёса
  perf() {
    let flat = 0, gone = 0, pull = 0;
    for (const t of this.tires) { const s = t.left ? 1 : -1; if (t.st === 2) { gone++; pull += s; } else if (t.st === 1) { flat++; pull += s * 0.5; } }
    if (!flat && !gone) return (this.perf0 ??= { top: 1, acc: 1, steer: 1, pull: 0, flat: 0, gone: 0 });
    return { top: clamp(1 - 0.13 * flat - 0.3 * gone, 0.25, 1), acc: clamp(1 - 0.08 * flat - 0.2 * gone, 0.3, 1), steer: clamp(1 - 0.1 * flat - 0.3 * gone, 0.4, 1), pull: pull * 0.09, flat, gone };
  }
  // открытые двери, капот и бампер качаются от разгона, торможения, поворота и ветра
  swing(dt) {
    const v = this.v, P = this.parts?.panels;
    const sp = v.speed, dry = Math.atan2(Math.sin(v.ry - this.lastRy), Math.cos(v.ry - this.lastRy));
    const Fx = clamp(-sp * dry / dt, -30, 30), acc = clamp((sp - this.lastSp) / dt, -50, 50);
    this.lastSp = sp; this.lastRy = v.ry;
    this.loose = false;
    if (!P) return;
    const now = performance.now(), wind = -sp * Math.abs(sp) * 0.025, lift = sp * sp * 0.03;
    for (const p of Object.values(P)) {
      if (!p.o || p.g || !p.axis) continue;
      this.loose = true;
      if (p.axis === 'z') { // бампер висит на одном креплении и бьётся об асфальт
        p.w += ((0.12 - p.a) * 90 - p.w * 5) * dt + rand(-1, 1) * Math.min(1, Math.abs(sp) / 12) * 14 * dt;
        p.a = clamp(p.a + p.w * dt, 0.03, p.max);
        if (Math.abs(sp) > 7 && Math.random() < dt * 14) { const f = p.key === 'bump_F' ? 1 : -1, w = this.world(-p.sgn * v.spec.wid * 0.4, 0.08, f * v.spec.len * 0.48); if (FX.near(w.x, w.z, 45)) FX.sparks(w.x, w.y, w.z, 2, 0, 0, 1.6); }
        this.pose(p);
        continue;
      }
      const u = p.pivot.userData;
      if (p.axis === 'y' && u.hold && now - u.hold < 250) { // дверь держит человек; закрыл — защёлкнулась
        p.a = (u.open || 0) * 1.12; p.w = 0;
        if (!u.open) { p.o = 0; this.netDirty = true; this.show(p); }
        continue;
      }
      const th = p.sgn * p.a, s = Math.sin(th), c = Math.cos(th), g = p.c;
      let q;
      if (p.axis === 'y') { const x = g.x * c + g.z * s, z = g.z * c - g.x * s; q = 1.5 * (z * Fx - x * (wind - acc)) / (g.x * g.x + g.z * g.z); }
      else { const y = g.y * c - g.z * s, z = g.y * s + g.z * c; q = 1.5 * (-z * (lift - 9.8) + y * (wind - acc)) / (g.y * g.y + g.z * g.z); }
      p.w += (q * p.sgn - p.w * 0.9) * dt; p.a += p.w * dt;
      if (p.a > p.max) { p.a = p.max; p.w *= -0.35; }
      if (p.a < p.min) {
        const slam = p.w < -2.5; p.a = p.min; p.w *= -0.3;
        if (slam && p.axis === 'y' && Math.random() < 0.4) { p.o = 0; this.netDirty = true; if (FX.near(v.x, v.z, 30)) G.sfx?.door?.('close'); this.show(p); continue; }
      }
      // на большой скорости встречный ветер срывает поднятый капот
      p.tear = p.axis === 'x' && p.a > 0.8 && sp > 20 ? p.tear + dt : 0;
      if (p.tear > 1.2 && !this.remote) { this.progress(p); continue; }
      this.pose(p);
    }
  }

  world(lx, ly, lz) {
    const v = this.v, c = Math.cos(v.ry), s = Math.sin(v.ry);
    return new THREE.Vector3(v.x + c * lx + s * lz, v.y + ly, v.z - s * lx + c * lz);
  }

  // ---------- каждый кадр, пока машина дымит, горит или болтает деталями ----------
  fxUpdate(dt) {
    const v = this.v;
    if (this.loose) this.swing(dt);
    if (this.state === 'ok') return this.loose;
    const wp = this.world(this.bay.x, this.bay.y, this.bay.z), vis = FX.ready && FX.near(wp.x, wp.z, 150);
    if (this.state === 'smoke') {
      if (v.hp >= STEAM_HP) { this.state = 'ok'; return this.loose; }
      if (vis) {
        // 650 — лёгкий пар, 390 — серый дым, 250 — чёрный
        const k = clamp((STEAM_HP - v.hp) / (STEAM_HP - FIRE_HP), 0, 1), tone = clamp((BLACK_HP + 70 - v.hp) / (BLACK_HP + 70 - FIRE_HP), 0, 1);
        this.acc.smoke += dt * (5 + k * 15);
        while (this.acc.smoke >= 1) { this.acc.smoke--; FX.smoke(wp.x, wp.y, wp.z, { tone, alpha: 0.18 + 0.45 * k, size: 0.3 + k * 0.3, life: 1.3 + k }); }
      }
      return true;
    }
    if (this.state === 'fire') {
      if (!this.remote) { this.fireT -= dt; if (this.fireT <= 0) { this.explode(); return true; } }
      if (vis) {
        const k = clamp(1 - this.fireT / FIRE_TIME, 0, 1);
        this.acc.fire += dt * (24 + 26 * k); this.acc.smoke += dt * 14;
        while (this.acc.fire >= 1) { this.acc.fire--; FX.flame(wp.x + rand(-0.4, 0.4), wp.y - 0.1, wp.z + rand(-0.4, 0.4), rand(0.4, 0.7 + 0.5 * k)); }
        while (this.acc.smoke >= 1) { this.acc.smoke--; FX.smoke(wp.x, wp.y + 0.5, wp.z, { tone: 1, alpha: 0.7, size: 0.6, life: 2.4, up: 2.4 }); }
      }
      return true;
    }
    // остов догорает
    this.wreckT += dt;
    if (v.kind === 'traffic' && this.wreckT > 30 && v.driver !== G.player && G.ai?.placeCar) { G.ai.placeCar(v, false); return false; }
    if (vis && this.wreckT < 60) {
      const k = 1 - this.wreckT / 60;
      this.acc.smoke += dt * (3 + 9 * k); this.acc.fire += dt * (this.wreckT < 30 ? 14 * (1 - this.wreckT / 30) : 0);
      while (this.acc.smoke >= 1) { this.acc.smoke--; FX.smoke(wp.x, wp.y + 0.3, wp.z, { tone: 1, alpha: 0.6, size: 0.7, life: 2.8, up: 2.2 }); }
      while (this.acc.fire >= 1) { this.acc.fire--; FX.flame(wp.x + rand(-0.8, 0.8), wp.y, wp.z + rand(-1.2, 1.2), rand(0.4, 0.8)); }
    }
    return this.wreckT < 60 || this.loose;
  }

  // ---------- ремонт ----------
  repair() {
    const v = this.v;
    v.hp = HP_MAX; v.tiltStatic = null; v.damageLevel = 0;
    this.count = 0; this.netDirty = true; this.broken = 0; this.loose = false;
    this.state = 'ok'; this.fireT = this.wreckT = 0;
    if (!this.ready) return;
    v.m.root.traverse((o) => {
      const u = o.userData;
      if (u.vxHid) { o.layers.enable(0); u.vxHid = false; }
      if (u.vxMat || u.vxLamp) { o.material = u.vxLamp || u.vxMat; u.vxMat = u.vxLamp = undefined; }
    });
    for (const t of this.tires) { t.st = 0; this.tire(t); }
    if (!this.parts) return;
    for (const p of Object.values(this.parts.panels)) { p.d = p.o = p.g = 0; this.show(p); }
    this.swap(false);
  }

  // ---------- сеть: «счётчик|прочность|состояние|детали|фары|колёса» ----------
  exportNet() {
    if (!this.netDirty) return this.netStr;
    const f = this.state === 'fire' ? 1 : this.state === 'wreck' ? 2 : this.state === 'smoke' ? 4 : 0, P = this.parts?.panels;
    this.netStr = `${this.count}|${Math.round(this.v.hp / 10)}|${f}|p${PANELS.map((k) => (P?.[k] ? flags(P[k]) : 0)).join('')}|${this.broken}|${this.tires.map((t) => t.st).join('')}`;
    this.netDirty = false;
    return this.netStr;
  }
  importNet(str) {
    if (typeof str !== 'string' || str.length > 900 || str === this.netIn) return;
    this.netIn = str;
    const [n, hp, fl, ps = '', lm = '0', tr = ''] = str.split('|'), v = this.v, count = parseInt(n, 10) || 0, f = parseInt(fl, 10) || 0;
    if (count < this.count || (this.state === 'wreck' && !(f & 2))) this.repair();
    if (count > 0 && ps[0] === 'p' && this.prepare()) {
      PANELS.forEach((k, i) => {
        const p = this.parts?.panels[k], b = +ps[i + 1] || 0;
        if (!p || flags(p) === (b & 7)) return;
        const flew = !p.g && b & 4;
        p.d = b & 1; p.o = (b >> 1) & 1; p.g = (b >> 2) & 1;
        if (flew) this.fly(p);
        this.touch(p);
      });
      const L = parseInt(lm, 10) || 0;
      LAMPS.forEach((k, i) => { if (L & (1 << i)) this.lamp(k); });
      this.tires.forEach((t, i) => { const s = +tr[i] || 0; if (s === 2 && t.st < 2) this.loseWheel(t, !(f & 2)); else if (s === 1 && !t.st) this.burst(i); });
      this.count = count;
    }
    v._fixing = true; v.hp = clamp((parseInt(hp, 10) || 0) * 10, 0, HP_MAX); v._fixing = false; // полная прочность при битых деталях — не ремонт
    if (f & 2) this.explode();
    else if (f & 1) { if (this.state !== 'fire') { this.state = 'fire'; this.fireT = FIRE_TIME; FX.track(v); } }
    else if (f & 4) { if (this.state !== 'smoke') { this.state = 'smoke'; FX.track(v); } }
    else this.state = 'ok';
  }
  dispose() { FX.emitters.delete(this.v); FX.movers.delete(this.v); }
}
