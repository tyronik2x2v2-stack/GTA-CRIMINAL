// Физика разрушений транспорта GTA San Andreas (CAutomobile::VehicleDamage, CDamageManager, CDoor, CBouncingPanel).
// Сила удара I = 1,05 × масса в точке удара × скорость сближения, скорость в единицах движка (1 = 50 м/с).
// Кузов не мнётся по вершинам: удар переводит деталь в следующее состояние — целая → битая → болтается → оторвана.
// Прочность 1000: ниже 650 идёт пар, к 250 он чернеет, ниже 250 машина горит и через 5 секунд взрывается.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp, rand } from './state.js';
import { FX } from './fx.js';
import { buildParts, PANELS, LAMPS } from './carparts.js';
import { Body, addBody, bodies, boxPoints, wheelPoints, GRAVITY } from './rigid.js';

export const HP_MAX = 1000;
const STEAM_HP = 650, BLACK_HP = 390, FIRE_HP = 250, FIRE_TIME = 5;
const U = 50;               // скорость 1 в движке = 50 м/с, шаг 1/50 с
const BREAK = 150;          // с этой силы деталь переходит в следующее состояние
// чувствительность деталей (afPanelDamageMultByGroup), у лобового стекла ещё ×0,6
const SOFT = { bump: 2.5, door: 3.2, hood: 1.4, trunk: 2.5, lamp: 2.8, screen: 2.5 * 0.6 };

// handling.cfg: масса, кг, множитель урона от столкновений и момент инерции
export const handling = (v) => { const s = v.spec, m = s.mass || clamp(s.len * s.wid * s.h * 105, 180, 4500); return [m, s.dmg ?? 0.5, s.turnMass || m * 2.5]; };

const _p = new THREE.Vector3(), _q = new THREE.Quaternion();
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

// куда рывок a (в осях машины) крутит деталь на петле: (a × направление детали) вдоль оси петли
function turnOf(p, ax, ay, az) {
  const th = p.sgn * p.a, s = Math.sin(th), c = Math.cos(th), g = p.c;
  if (p.axis === 'y') { const l = Math.hypot(g.x, g.z) || 1; return (az * (g.x * c + g.z * s) - ax * (g.z * c - g.x * s)) / l; }
  const l = Math.hypot(g.y, g.z) || 1; return (ay * (g.y * s + g.z * c) - az * (g.y * c - g.z * s)) / l;
}

export class VehicleDamage {
  constructor(v) {
    this.v = v;
    this.hand = handling(v);        // масса, множитель урона, момент инерции
    this.count = 0;                 // сколько раз машина получала повреждения деталей
    this.ready = false; this.failed = false;
    this.parts = null;              // детали (carparts.js), готовятся при первой аварии
    this.broken = 0;                // биты разбитых фар
    this.tires = [];                // 0 целое, 1 пробито, 2 оторвано
    this.state = 'ok';              // ok | smoke | fire | wreck
    this.fireT = 0; this.wreckT = 0;
    this.loose = false; this.last = null; this.lastRy = v.ry;
    this.acc = { smoke: 0, fire: 0 };
    this.netDirty = true; this.netStr = '';
    this.remote = v.kind === 'remote';
    const e = v.m.engine;
    this.bay = e ? new THREE.Vector3(e.x, e.y + 0.25, e.z) : v.spec.kind === 'bike' ? new THREE.Vector3(0, 0.55, 0.1) : new THREE.Vector3(0, v.spec.h * 0.62, v.spec.len * 0.32);
  }

  // ---------- детали ----------
  prepare() {
    if (this.ready) return true;
    if (this.failed || this.v.m.blank) return false; // модель ещё читается
    try {
      this.parts = buildParts(this.v);
      const m = this.v.m;
      for (const spin of m.wheels || []) {
        const node = spin.parent && spin.parent !== m.root ? spin.parent : spin;
        const at = m.root.worldToLocal(node.getWorldPosition(new THREE.Vector3()));
        this.tires.push({ spin, node, at, base: node.position.clone().setY(node.userData.y0 ?? node.position.y), R: m.rollingRadius, st: 0, left: at.x >= 0, front: at.z >= 0 });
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
    if (!p.o || p.g) { p.a = p.w = 0; p.spring = null; }
    this.pose(p);
  }
  pose(p) {
    if (!p.axis) return;
    if (p.axis === 'z') { const B = p.spring; p.pivot.rotation.set(0, B ? B.rz : 0, B ? -B.ry : 0); return; }
    p.pivot.rotation[p.axis] = p.sgn * p.a;
    if (p.axis === 'y') p.pivot.userData.open = p.a / 1.12;
  }
  // Удар по детали. Двери, капот, багажник: закрыта или открыта → битая (захлопнута) → битая и болтается → оторвана.
  // Бамперы и стекло: битая → болтается → оторвана. Последний шаг случаен: 1 из 8, у стекла 1 из 2
  progress(p) {
    if (!p || p.g) return false;
    if (p.key === 'screen' || p.axis === 'z') {
      if (!p.d) { p.d = 1; if (p.key === 'screen') G.sfx?.glass?.(); }
      else if (!p.o) { p.o = 1; p.lim = rand(-0.5, -0.2); }
      else if (Math.random() < (p.key === 'screen' ? 1 / 2 : 1 / 8)) p.g = 1; else return false;
    } else if (!p.d) { p.d = 1; if (p.o) { p.o = 0; if (FX.near(this.v.x, this.v.z, 40)) G.sfx?.door?.('close'); } }
    else if (!p.o) { p.o = 1; p.a = 0; p.w = p.key === 'hood' ? 0.2 : 0; }
    else if (Math.random() < 1 / 8) p.g = 1; else return false;
    if (p.g) this.fly(p);
    this.touch(p);
    return true;
  }
  touch(p) {
    this.count = Math.max(1, this.count); this.netDirty = true;
    this.swap(true); this.show(p);
    if (p.o && !p.g && p.axis) { if (!this.loose) { this.last = null; this.lastRy = this.v.ry; } this.loose = true; FX.track(this.v); }
  }
  // оторванная деталь становится самостоятельным телом (SpawnFlyingComponent)
  spawn(src, at, box, { flap = false, wheel = null, raw = null } = {}) {
    const v = this.v;
    if (!FX.ready || !FX.near(v.x, v.z, 140)) return null;
    const pos = new THREE.Vector3(), rot = new THREE.Quaternion(), k = new THREE.Vector3(), obj = new THREE.Group(), inner = new THREE.Group();
    at.updateWorldMatrix(true, false); at.matrixWorld.decompose(pos, rot, k); inner.scale.copy(k); obj.add(inner);
    for (const o of src) { const c = o.clone(true); c.visible = true; inner.add(c); }
    obj.position.copy(pos); obj.quaternion.copy(rot);
    const f = Math.sin(v.ry), c = Math.cos(v.ry), sp = [(f * v.speed + (v.slx || 0)) / U, (v.vy || 0) / U, (c * v.speed + (v.slz || 0)) / U];
    const com = wheel ? new THREE.Vector3() : box.getCenter(new THREE.Vector3()).multiply(k), wp = com.clone().applyQuaternion(rot).add(pos);
    const dir = new THREE.Vector3(wp.x - v.x, wp.y - v.y - 0.5, wp.z - v.z).normalize(), vel = new THREE.Vector3(sp[0] * 0.75, sp[1] > 0 ? sp[1] * 1.5 : flap ? 0.04 - sp[1] * 1.5 : sp[1] / 4, sp[2] * 0.75);
    if (flap) { dir.y += 1; obj.position.y += Math.hypot(sp[0], sp[2]); }
    vel.addScaledVector(dir, 1 / 10);
    if (this.state === 'wreck' && G.camera) { // от взрыва детали летят на камеру
      const cam = new THREE.Vector3().copy(G.camera.position).sub(new THREE.Vector3(v.x, v.y, v.z));
      if (dir.dot(cam) > -0.5) { cam.normalize(); cam.y += 0.3; vel.addScaledVector(cam, 5 / 10); }
    }
    if (raw) vel.set(...raw);
    const turn = new THREE.Vector3(0, (v.spin || 0) * 2, 0); if (wheel) turn.set(c, 0, -f).multiplyScalar(0.5 * U);
    FX.scene.add(obj);
    const n = bodies.length + 1;
    return addBody(new Body(obj, {
      m: 10, tm: wheel ? 5 : 25, air: wheel ? 0.99 : 0.97, el: 0.1, com, v: vel.multiplyScalar(U), w: turn, skip: v,
      pts: wheel ? wheelPoints(wheel) : boxPoints(box.min.clone().multiply(k), box.max.clone().multiply(k)),
      life: n <= 10 ? 20 : n <= 20 ? 10 : 4, drop: (B) => { FX.scene.remove(B.obj); }, onHit: (B, h) => { if (FX.near(B.p.x, B.p.z, 50)) { FX.sparks(B.p.x, B.p.y, B.p.z, 2, 0, 0, 1.5); if (h > 3) G.sfx?.sound?.('thud', { gain: clamp(h / 30, 0.05, 0.3), at: B.p }); } },
    }));
  }
  fly(p, raw = null) {
    const v = this.v;
    if (p.key === 'screen') {
      const w = this.world(p.pivot.position.x + p.c.x, p.pivot.position.y + p.c.y, p.pivot.position.z + p.c.z);
      if (FX.near(w.x, w.z, 120)) { FX.shards(w.x, w.y, w.z, 24, Math.sin(v.ry), Math.cos(v.ry)); G.sfx?.glass?.(); }
      return;
    }
    this.spawn(p.dam.length ? p.dam : p.ok, p.pivot, p.box, { flap: p.key === 'hood' || p.key === 'trunk', raw });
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
  // Точка удара и направление внутрь кузова в осях машины, I — сила удара.
  // from: other — во что или в кого врезались, ax/az — рывок машины в мире, м/с
  hit(x, y, z, dx, dz, I, { other = null, ax = 0, az = 0, roof = false } = {}) {
    const v = this.v, [mass, mul] = this.hand, floor = 25 * mass / 1500;
    if (this.state === 'wreck' || this.remote) return;
    if (I > 100) this.pop(ax, az); // от резкого удара распахиваются закрытые двери
    if (I <= floor) return;
    const vis = FX.near(v.x, v.z, 90), w = vis && this.world(x, y, z);
    if (vis) {
      const c = Math.cos(v.ry), s = Math.sin(v.ry);
      FX.sparks(w.x, w.y, w.z, Math.min(40, Math.round(I / 10) + 4), -(c * dx + s * dz) * 2, -(-s * dx + c * dz) * 2, 3.5);
      FX.chunks(w.x, w.y, w.z, Math.min(8, Math.floor(I / 100) + 1), (v.color || '#555').slice(0, 7), 3.5);
      if (I > 150) FX.smoke(w.x, w.y, w.z, { alpha: 0.25, size: 0.5, life: 0.8, tone: 0.3, up: 0.6 });
    }
    if (I * 4 * SOFT.door * mul > BREAK && this.prepare() && this.parts) { if (roof) { this.count++; const p = this.parts.panels.screen; if (p && I * 4 * SOFT.screen * mul > BREAK) this.progress(p); } else this.crash(I, x, z, dx, dz, mass, mul); }
    // своя машина теряет половину, машина, которую протаранил игрок, — две трети, остальные — четверть
    this.lose((I - floor) * mul * 0.6 / (v.driver === G.player ? 2 : other?.driver && other.driver === G.player ? 1.5 : 4));
  }
  // Какой детали достался удар
  crash(I, x, z, dx, dz, mass, mul) {
    const P = this.parts.panels, L = this.v.spec.len, W = this.v.spec.wid;
    const take = (key, k) => { if (P[key] && I * 4 * k * mul > BREAK) this.progress(P[key]); };
    const lamp = (s) => { if (I * 4 * SOFT.lamp * mul > BREAK) this.lamp('lamp_F' + s); };
    // лоб в лоб удар приходит в один из углов бампера, косой — в тот, которым задели
    const side = Math.abs(dx) < 0.35 && Math.abs(x) < W * 0.2 ? (Math.random() < 0.5 ? -0.85 : 0.85) : clamp(x / (W / 2), -1, 1);
    this.count++;
    if (Math.abs(dz) >= Math.abs(dx) || Math.abs(z) > L * 0.44) {
      if (z > 0) {
        take('bump_F', SOFT.bump);
        if (Math.abs(side) > 0.7 || Math.abs(side) > 0.5 && Math.abs(dx) > 0.5 && I > mass * 0.35) lamp(side > 0 ? 'L' : 'R'); // крыло со своей фарой
        const b = P.bump_F, st = !b || b.g ? 3 : b.o ? 2 : b.d;
        if (st && I > mass * 0.2) take('hood', SOFT.hood);
        if (st >= 2 && I > mass * 0.2) take('screen', SOFT.screen);
      } else {
        take('bump_R', SOFT.bump);
        if (P.door_RL && P.door_RL.back && I > mass * 0.35 && Math.abs(side) > 0.1) take(side > 0 ? 'door_RL' : 'door_RR', SOFT.door);
        if (!P.bump_R || !P.bump_R.o && !P.bump_R.g) take('trunk', SOFT.trunk);
      }
    } else {
      const s = x > 0 ? 'L' : 'R';
      if (z > L * 0.24) lamp(s);
      else if (z > -L * 0.32) {
        const near = ['door_' + s, 'door_R' + s].map((q) => P[q]).filter((p) => p && !p.back).sort((a, b) => Math.abs(a.pivot.position.z + a.c.z - z) - Math.abs(b.pivot.position.z + b.c.z - z))[0];
        if (near) take(near.key, SOFT.door);
      }
    }
  }
  // CDoor::ProcessImpact: рывок сильнее 0,1 в сторону открывания распахивает дверь или багажник
  pop(ax, az) {
    if (!this.parts && !(Math.hypot(ax, az) > 4 && this.prepare())) return;
    const v = this.v, c = Math.cos(v.ry), s = Math.sin(v.ry), lx = (ax * c - az * s) / U, lz = (ax * s + az * c) / U;
    for (const p of Object.values(this.parts?.panels || {})) {
      if (p.o || p.g || p.key === 'hood' || p.axis !== 'x' && p.axis !== 'y') continue;
      if (p.sgn * turnOf(p, lx, 0, lz) > 0.1 * rand(0.75, 1.5)) { p.o = 1; p.a = 0.02; p.w = 0; this.touch(p); }
    }
  }
  // задел сбитый предмет или оторванную деталь
  graze(I, body) {
    const v = this.v, c = Math.cos(v.ry), s = Math.sin(v.ry), gx = body.p.x - v.x, gz = body.p.z - v.z, x = clamp(gx * c - gz * s, -v.spec.wid / 2, v.spec.wid / 2), z = clamp(gx * s + gz * c, -v.spec.len / 2, v.spec.len / 2), l = Math.hypot(x, z) || 1;
    this.hit(x, 0.5, z, -x / l, -z / l, I);
  }
  // трение бортом о стену: только искры
  scrape(x, y, z) { const v = this.v; if (FX.near(v.x, v.z, 70)) { const w = this.world(x, y, z); FX.sparks(w.x, w.y, w.z, 6, 0, 0, 2.5); } }
  // приземление: удар снизу кузов не портит, его гасит подвеска
  land(dv) {
    const v = this.v;
    if (this.remote || dv < 4) return;
    if (dv < 9) { if (FX.near(v.x, v.z, 60)) G.sfx?.sound?.('thud', { gain: clamp(dv / 30, 0.08, 0.3), at: v }); return; }
    if (!v.rig) v.tilt.vp += clamp(dv * 0.05, 0, 0.8);
    if (v.driver === G.player) v.playCrashSound(clamp((dv - 6) / 24, 0.15, 0.6));
  }
  // пуля: колесо спускает, лючок бака взрывает машину; true — урон кузову уже не нужен
  shot(at) {
    if (!at || this.state === 'wreck') return false;
    const v = this.v, { x, y, z } = _p.set(at.x - v.x, at.y - v.y, at.z - v.z).applyQuaternion(_q.copy(v.group.quaternion).invert());
    const cap = v.m.cap;
    if (cap && Math.hypot(cap.x - x, cap.y - y, cap.z - z) < 0.25) { this.explode(); return true; }
    if (!this.prepare()) return false;
    const i = this.tires.findIndex((t) => t.st === 0 && Math.sign(t.at.x || x) === Math.sign(x) && Math.hypot(t.at.z - z, t.at.y - y) < t.R * 1.05);
    if (i >= 0) { this.burst(i); return true; }
    return false;
  }
  burst(i) {
    const t = this.tires[i];
    if (!t || t.st) return;
    t.st = 1; this.count = Math.max(1, this.count); this.netDirty = true;
    this.tire(t); this.nudge();
    const w = this.world(t.at.x, t.at.y, t.at.z);
    if (FX.near(w.x, w.z, 60)) { FX.sparks(w.x, w.y, w.z, 5, 0, 0, 2); G.sfx?.tire?.(); }
  }
  tire(t) {
    t.spin.scale.set(1, t.st ? 0.82 : 1, t.st ? 0.82 : 1);
    t.node.position.copy(t.base); if (t.st === 1) t.node.position.y -= 0.18 * t.R;
    t.node.visible = t.st < 2;
  }
  // Взрыв рядом: k = min(1, 2(r − d)/r). Урон 1100·k, толчок только закручивает и кренит машину
  blast(k, x, z, force = 300) {
    if (this.remote || this.state === 'wreck') return;
    const v = this.v, [mass, , tm] = this.hand, F = force * k * Math.min(1, mass / 3000), dx = v.x - x, dz = v.z - z, d = Math.hypot(dx, dz) || 1, c = Math.cos(v.ry), s = Math.sin(v.ry);
    const lx = (dx * c - dz * s) / d, lz = (dx * s + dz * c) / d, px = -clamp(lx * d, -v.spec.wid / 2, v.spec.wid / 2), pz = -clamp(lz * d, -v.spec.len / 2, v.spec.len / 2);
    v.spin = clamp((v.spin || 0) + (pz * lx - px * lz) * F / tm * U, -6, 6);
    v.rock(-clamp(lz * F / tm * 14, -1.6, 1.6), clamp(-lx * F / tm * 14, -1.6, 1.6));
    this.nudge();
    this.lose(1100 * k, true);
  }

  // ---------- прочность, пожар, взрыв ----------
  // от столкновений машина не взрывается сразу: остаётся 1 единица и начинается пожар
  lose(n, blast = false) {
    const v = this.v, was = v.hp;
    if (!(n > 0)) return;
    v.hp = Math.max(0, was - n);
    const dead = v.hp <= 0 && was > 0;
    if (dead) v.hp = 1;
    this.afterHpChange();
    if (dead && blast && this.state === 'fire') this.fireT = Math.min(this.fireT, rand(1, 3)); // добил чужой взрыв — рванёт через 1–3 секунды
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
      v.rock(rand(-1.4, 1.4), rand(-1.6, 1.6)); this.nudge();
    }
    if (this.prepare()) {
      this.char();
      // двери, капот и багажник вылетают, бамперы остаются; левое переднее колесо отрывает. У сетевой машины это приходит от водителя
      if (!this.remote) {
        for (const p of Object.values(this.parts?.panels || {})) if (!p.g && (p.axis === 'x' || p.axis === 'y')) { p.d = p.g = 1; this.fly(p); this.touch(p); }
        const t = this.tires.find((t) => t.front && t.left && t.st < 2);
        if (t && v.spec.kind !== 'bike') this.loseWheel(t);
      }
    }
    FX.explosion(wp.x, wp.y, wp.z, { vehicle: v, quiet });
    FX.track(v);
  }
  loseWheel(t, quiet = false) {
    const v = this.v;
    t.st = 2; this.netDirty = true; this.nudge();
    if (!quiet) this.spawn(t.node.children.length || !t.node.isMesh ? [...t.node.children] : [t.node], t.node, null, { wheel: t.R });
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
    const k = this.v.tk; if (!flat && !gone) return (this.perf0 ??= { top: k?.top || 1, acc: k?.acc || 1, steer: 1, pull: 0, flat: 0, gone: 0 });
    return { top: (k?.top || 1) * clamp(1 - 0.13 * flat - 0.3 * gone, 0.25, 1), acc: (k?.acc || 1) * clamp(1 - 0.08 * flat - 0.2 * gone, 0.3, 1), steer: clamp(1 - 0.1 * flat - 0.3 * gone, 0.4, 1), pull: pull * 0.09, flat, gone };
  }
  // Открытые двери, капот, багажник и сорванный бампер качаются от рывков машины (CDoor::Process, CBouncingPanel)
  swing(dt) {
    const v = this.v, P = this.parts?.panels, s = Math.sin(v.ry), c = Math.cos(v.ry), ts = dt * U, dry = Math.atan2(Math.sin(v.ry - this.lastRy), Math.cos(v.ry - this.lastRy));
    const now = [(s * v.speed + (v.slx || 0)) / U, (v.air ? v.vy || 0 : 0) / U, (c * v.speed + (v.slz || 0)) / U, clamp(dry / ts, -0.2, 0.2)], old = this.last || now, fwd = v.speed / U;
    this.last = now; this.lastRy = v.ry; this.loose = false;
    if (!P) return;
    const T = performance.now();
    for (const p of Object.values(P)) {
      if (!p.o || p.g || !p.axis) continue;
      this.loose = true;
      const h = p.pivot.position, rx = c * h.x + s * h.z, rz = c * h.z - s * h.x, dw = now[3] - old[3];
      const wx = now[0] - old[0] + dw * rz, wz = now[2] - old[2] - dw * rx, lx = wx * c - wz * s, lz = wx * s + wz * c, ly = now[1] - old[1];
      if (p.axis === 'z') { // бампер держится на пружине
        const k = p.lim || (p.lim = rand(-0.5, -0.2)), B = (p.spring ??= { y: 0, z: 0, ry: 0, rz: 0 }), damp = Math.pow(0.95, ts);
        B.y = (B.y + clamp(ly, -0.1, 0.1) * k - 0.1 * B.ry * ts) * damp; B.z = (B.z + clamp(lz, -0.1, 0.1) * k - 0.1 * B.rz * ts) * damp;
        B.ry += B.y * ts; B.rz += B.z * ts;
        this.pose(p); continue;
      }
      const u = p.pivot.userData;
      if (p.axis === 'y' && u.hold && T - u.hold < 250) { // дверь держит человек; закрыл — защёлкнулась
        p.a = (u.open || 0) * 1.12; p.w = 0;
        if (!u.open) { p.o = 0; this.netDirty = true; this.show(p); }
        continue;
      }
      const g = turnOf(p, lx, ly + GRAVITY / U / U * (p.key === 'hood' ? 0.2 : 1) * ts, lz);
      if (Math.abs(g) > 0.001 || Math.abs(p.w) > 0.001) p.w += p.sgn * g;
      if (p.key === 'hood') p.w += Math.sin(p.a + 0.1) * 0.05 * fwd * ts; // встречный поток поднимает капот
      p.w = clamp(p.w * Math.pow(0.97, ts), -0.5, 0.5); p.a += p.w * ts;
      let full = false;
      if (p.a >= p.max) { p.a = p.max; p.w *= -0.8; full = true; }
      else if (p.a <= 0) {
        const slam = p.key !== 'hood' && Math.abs(p.w) > 0.1; p.a = 0; p.w *= p.key === 'hood' ? -0.9 : -0.4;
        if (slam && !this.remote) { p.o = 0; this.netDirty = true; if (FX.near(v.x, v.z, 30)) G.sfx?.door?.('close'); this.show(p); continue; } // захлопнулась
      }
      // распахнутый капот на скорости срывает ветром
      if (p.key === 'hood' && full && fwd > 0.4 && !this.remote) {
        const up = Math.random() < 0.5 ? 0.5 : -0.5; p.g = 1;
        this.fly(p, [now[0] * 0.4 - c * 0.1, Math.max(0.05, now[1] * 0.4 + up), now[2] * 0.4 + s * 0.1]); this.touch(p); continue;
      }
      this.pose(p);
    }
  }

  world(lx, ly, lz) {
    const v = this.v; return new THREE.Vector3(lx, ly, lz).applyQuaternion(v.group.quaternion).add(_p.set(v.x, v.y, v.z)); // вместе с наклоном кузова
  }
  // машину без водителя что-то сдвинуло: её докрутит FX (трафик ведёт ai.js)
  nudge() { const v = this.v; v.rig?.wake(); if (!v.driver && v.kind !== 'traffic' && !this.remote) FX.movers.add(v); }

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
