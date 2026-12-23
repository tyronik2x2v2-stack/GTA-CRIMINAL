// Персонажи (игрок, NPC, боты, сетевые игроки) и транспорт с аркадной физикой.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp, angleLerp } from './state.js';
import { sfx } from './audio.js';
import { makeHuman, missingModel, animateHuman, makeNametag, makeCar, CAR_MODELS } from './models.js';
import { A, loadFleet, loadChar, freeCharacter } from './assets.js';
import { special, driveSpecial, syncSpecial } from './crafts.js';
import { VehicleDamage, handling } from './vehicledamage.js';
import { seated, canAnimate, remoteEntry } from './carentry.js';
import { FX } from './fx.js';

let nextId = 1;
export const allocId = () => nextId++;

// Пространственная сетка: физика проверяет машины только в соседних ячейках.
const VEHICLE_GRID_CELL = 18;
const vehicleGrid = new Map();
let vehicleGridDirty = true;
const vehicleCellKey = (x, z) => Math.floor(x / VEHICLE_GRID_CELL) + ":" + Math.floor(z / VEHICLE_GRID_CELL);

function rebuildVehicleGrid() {
  vehicleGrid.clear();
  for (const v of G.vehicles) {
    const key = vehicleCellKey(v.x, v.z);
    let bucket = vehicleGrid.get(key);
    if (!bucket) vehicleGrid.set(key, bucket = []);
    bucket.push(v);
    v._gridCell = key;
  }
  vehicleGridDirty = false;
}

function moveVehicleInGrid(v, x = v.x, z = v.z) {
  if (vehicleGridDirty) rebuildVehicleGrid();
  const key = vehicleCellKey(x, z);
  if (v._gridCell === key) return;
  if (v._gridCell) {
    const old = vehicleGrid.get(v._gridCell);
    if (old) {
      const i = old.indexOf(v);
      if (i >= 0) old.splice(i, 1);
      if (!old.length) vehicleGrid.delete(v._gridCell);
    }
  }
  let bucket = vehicleGrid.get(key);
  if (!bucket) vehicleGrid.set(key, bucket = []);
  bucket.push(v);
  v._gridCell = key;
}

export function beginVehicleFrame() {
  if (vehicleGridDirty) rebuildVehicleGrid();
}

export function nearbyVehicles(x, z, radius = 18) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return [];
  if (vehicleGridDirty) rebuildVehicleGrid();
  const span = Math.max(1, Math.ceil(Math.max(0, radius) / VEHICLE_GRID_CELL) + 1);
  const cx = Math.floor(x / VEHICLE_GRID_CELL), cz = Math.floor(z / VEHICLE_GRID_CELL);
  const found = [];
  for (let ix = cx - span; ix <= cx + span; ix++) {
    for (let iz = cz - span; iz <= cz + span; iz++) {
      const bucket = vehicleGrid.get(ix + ":" + iz);
      if (!bucket) continue;
      for (const v of bucket) {
        if (Math.abs(v.x - x) <= radius && Math.abs(v.z - z) <= radius) found.push(v);
      }
    }
  }
  return found;
}

export class Ped {
  constructor(skin, opts = {}) {
    this.h = makeHuman(skin, opts.look || { random: opts.kind === 'npc' });
    this.group = this.h.group;
    this.x = opts.x || 0; this.z = opts.z || 0; this.y = opts.y || 0; if (opts.y != null) this.hintY = opts.y;
    this.ry = opts.ry || 0;
    this.speed = 0;
    this.anim = 'walk';
    this.t = Math.random() * 10;
    this.name = opts.name || null;
    this.id = opts.id ?? allocId();
    this.vehicle = null;
    this.vehicleSeat = null;
    this.health = 100;
    this.kind = opts.kind || 'npc';  // npc | bot | remote | player | cop | gang
    this.radius = 0.4;
    this.skin = skin;
    this.lookOpts = opts.look || { random: opts.kind === 'npc' };
    this.onceT = 0;       // таймер одноразовой анимации (удар, дубинка)
    if (this.name) this.setTag(this.name, opts.tagColor || '#ffffff', opts.sub || '');
    G.scene.add(this.group);
    this.wear();
  }
  // Своя модель читается, когда персонаж появился; до этого на нём замена. Прохожие берут то, что уже в памяти.
  wear() {
    const skin = this.skin, key = missingModel(skin); if (!key || this.lookOpts?.random) return false;
    const ready = (n = 0) => {
      if (this.disposed || this.skin !== skin) return;
      if (this.act && n < 40) { setTimeout(() => ready(n + 1), 250); return; } // садится в машину — переодеть после
      this.dress();
    };
    loadChar(key, this.kind === 'player').then(() => ready(), (e) => {
      if (this.kind === 'player') console.warn('[персонаж]', e.message || e);
      if (!this.wearing) ready();
      if (e.busy) { this.wearing = true; setTimeout(() => { if (!this.disposed && this.skin === skin) this.wear(); }, 20000); } // место освободится, когда соседи уйдут
    });
    return true;
  }
  setTag(name, color = '#fff', sub = '') {
    if (this.tag) { this.group.remove(this.tag); this.tag.material.map.dispose(); this.tag.material.dispose(); }
    this.tag = makeNametag(name, this.id, color, sub);
    this.tag.visible = G.settings?.nametags !== false;
    this.group.add(this.tag);
  }
  // Смена скина на лету (магазин одежды, форма фракции, сетевые игроки)
  setSkin(skin, look) {
    if (look) this.lookOpts = look;
    this.skin = skin;
    if (!this.wear()) this.dress(); // пока модель читается, остаётся прежняя одежда
  }
  dress() {
    this.wearing = false;
    const vis = this.group.visible, skin = this.skin;
    G.scene.remove(this.group); freeCharacter(this.h);
    this.h = makeHuman(skin, this.lookOpts);
    this.group = this.h.group;
    this.group.visible = vis;
    if (this.tag) this.group.add(this.tag);
    G.scene.add(this.group);
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.ry;
    if (this.propName) this.h.setProp?.(this.propName);
    this.onDress?.();
  }
  // Предмет в руке: 'sign' | 'baton' | 'phone' | null
  setProp(name) {
    this.propName = name || null;
    this.h.setProp?.(this.propName);
  }
  // Одноразовая анимация (удар, взмах дубинкой) на dur секунд
  playOnce(anim, dur = 0.5) {
    if (this.onceT <= 0) this.onceBack = this.anim;
    if (anim === 'punch') this.h.punchSide = this.h.punchSide === 1 ? -1 : 1; // руки чередуются: джеб — кросс
    this.anim = anim;
    this.onceT = dur;
    this.onceDur = dur;
  }
  sync(dt) {
    // посадка, выход, водителя вытаскивают — движением управляет carentry.js
    if (this.act && this.kind !== 'player') { if (this.vehicle) this.act.finish(false); else if (this.act.update(dt)) return; }
    if (this.kind === 'remote' && this.anim !== this.wasAnim) {
      const a = this.wasAnim = this.anim;
      if ((a === 'enterCar' || a === 'exitCar') && !this.vehicle && !this.act && remoteEntry(this, a === 'exitCar')) return;
    }
    this.walkSync(dt);
  }
  walkSync(dt) {
    this.t += dt;
    this.h.isPlayer = this.kind === 'player' || this.kind === 'remote' || this.kind === 'bot';
    this.h.onceP = this.onceT > 0 && this.onceDur ? 1 - this.onceT / this.onceDur : undefined;
    if (this.onceT > 0) {
      this.onceT -= dt;
      if (this.onceT <= 0) { this.onceT = 0; this.anim = (this.onceBack && this.onceBack !== 'punch' && this.onceBack !== 'baton') ? this.onceBack : 'walk'; }
    }
    if (this.vehicle) {
      const v = this.vehicle;
      this.y = v.y; this._sx = this.x; this._sz = this.z; this.fall = 0;
      // люди сидят в машине на своих местах, водитель держит руль
      if (canAnimate(this, v)) {
        const cam = G.camera.position;
        if (this.kind === 'player' || (cam.x - v.x) ** 2 + (cam.z - v.z) ** 2 < 2500) seated(this, v, dt, this.vehicleSeat || 0);
        else this.group.visible = false;
        this.inCar = true;
        return;
      }
      // на скутере водителя видно: сидит на седле
      if (v.spec?.kind === 'bike' && v.driver === this) {
        this.group.visible = true;
        const lean = v.m.body ? v.m.body.rotation.z : 0;
        this.group.position.set(v.x - Math.sin(v.ry) * 0.12, v.y + 0.32, v.z - Math.cos(v.ry) * 0.12);
        this.group.rotation.set(0, v.ry, 0);
        this.group.rotation.z = lean;
        animateHuman(this.h, dt, this.t, 0, 'ride');
        return;
      }
      this.group.visible = false;
      return;
    }
    // крен в поворотах: чем быстрее разворот на скорости, тем сильнее наклон внутрь
    let dr = this.ry - (this.prevRy ?? this.ry);
    dr = Math.atan2(Math.sin(dr), Math.cos(dr));
    this.prevRy = this.ry;
    const want = dt > 0 ? clamp((-dr / dt) * this.speed * 0.012, -0.2, 0.2) : 0;
    this.lean = (this.lean || 0) + (want - (this.lean || 0)) * Math.min(1, dt * 8);
    if (this.inCar) { this.inCar = false; this.group.rotation.set(0, this.ry, 0); }
    this.group.rotation.z = this.lean;
    this.group.visible = true;
    this.y = this.floorY ?? (G.world.gta ? G.world.settle(this, dt) : G.world.groundY(this.x, this.z)); // floorY — пол интерьера (interiors.js)
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.ry;
    // дальние персонажи анимируются реже
    this.animAcc = (this.animAcc || 0) + dt;
    const cam = G.camera.position;
    const d2 = (cam.x - this.x) ** 2 + (cam.z - this.z) ** 2;
    const every = d2 < 900 ? 0 : d2 < 6400 ? 0.06 : 0.15;
    if (this.animAcc >= every) {
      animateHuman(this.h, this.animAcc, this.t, this.speed, this.anim);
      this.animAcc = 0;
    }
  }
  // Движение с коллизиями
  move(dx, dz) {
    const r = G.world.collide(this.x + dx, this.z + dz, this.radius, this.y + (this.jumpY || 0));
    this.x = r.x; this.z = r.z;
    return r.hit;
  }
  dispose() {
    if (this.disposed) return; this.disposed = true;
    G.scene.remove(this.group); freeCharacter(this.h);
    if (this.tag) { this.tag.material.map?.dispose(); this.tag.material.dispose(); }
    const i = G.peds.indexOf(this);
    if (i >= 0) G.peds.splice(i, 1);
  }
}

export class Vehicle {
  constructor(model, color, x, z, ry = 0, opts = {}) {
    this.model = model;
    this.color = color;
    this.spec = CAR_MODELS[model];
    if (!this.spec) throw new Error('Неизвестная модель транспорта: ' + model);
    this.m = makeCar(model, color);
    if (!this.m || !this.m.group) throw new Error('Не удалось создать 3D-модель транспорта: ' + model);
    this.group = this.m.group;
    this.braking = false;
    this.x = x; this.z = z; this.ry = ry; this.y = opts.y || 0; if (opts.y != null) this.hintY = opts.y;
    this.speed = 0;
    this.steer = 0;
    this.wheelRot = 0;
    this.driver = null;
    this.passengers = new Map();
    this.networkDriverId = null;
    this.engine = false;
    this.locked = !!opts.locked;
    this.fuel = opts.fuel ?? this.spec.tank;
    this._hp = 1000;
    this.damageLevel = 0;
    this.lastCrashSound = -1;
    this.kind = opts.kind || 'traffic'; // traffic | owned | job | rent | parked
    this.owner = opts.owner || null;
    this.id = allocId();
    this.ai = null;
    this.lights = false;
    this.emergency = false;
    this.hasSiren = !!this.m.sirenMats?.length;
    this.slx = 0; this.slz = 0; this.spin = 0; this.crashT = 0; this.scrapeT = 0;
    this.tilt = { p: 0, r: 0, vp: 0, vr: 0 }; this.tiltStatic = null;
    // Упругая подвеска кузова: продольный клевок и крен сглаживаются пружиной.
    this.suspension = { p: 0, r: 0, vp: 0, vr: 0, targetP: 0, targetR: 0 };
    this.handbrake = false;
    this.dmg = new VehicleDamage(this);
    FX.init(G.scene);
    G.scene.add(this.group);
    G.vehicles.push(this);
    vehicleGridDirty = true;
    if (this.m.blank) this.loadModel();
    this.sync();
  }
  // модель парка GTA читается по мере надобности: сначала заготовка, потом сама машина
  loadModel() {
    loadFleet(this.model).then(() => this.remodel()).catch((e) => { console.warn('[транспорт]', this.model, e); if (this.disposed) return; this.model0 = this.model; A.fleet?.delete(this.model); this.remodel(); });
  }
  remodel() {
    if (this.disposed) return;
    const vis = this.group.visible, net = this.dmg?.netStr;
    G.scene.remove(this.group); this.dmg?.dispose();
    this.m = makeCar(this.model, this.color); this.group = this.m.group; this.group.visible = vis;
    this.doors = null; this.hasSiren = !!this.m.sirenMats?.length;
    this.dmg = new VehicleDamage(this); if (this.kind === 'remote' && net) this.dmg.importNet(net);
    if (this.tuning) this.onModel?.(this);
    G.scene.add(this.group); this.sync();
  }
  // та же машина становится другой моделью (трафик под район)
  recast(model, color) { this.model = model; this.color = color; this.spec = CAR_MODELS[model]; this.fuel = this.spec.tank; this.remodel(); if (this.m.blank) this.loadModel(); }
  get hp() { return this._hp; }
  set hp(x) {
    this._hp = clamp(Number(x) || 0, 0, 1000);
    if (this._hp >= 1000 && !this._fixing && this.dmg && (this.dmg.count || this.dmg.state !== 'ok')) {
      this._fixing = true; this.dmg.repair(); this._fixing = false;
    }
  }
  get driver() { return this._driver; }
  set driver(d) {
    this._driver = d;
    if (d && d === G.player && this.dmg && !this.dmg.ready && !this.dmg.failed) setTimeout(() => { if (this._driver === d) this.dmg.prepare(); }, 120);
  }
  get mass() { return handling(this)[0]; }
  moving() { return Math.abs(this.speed) > 0.01 || Math.abs(this.slx) + Math.abs(this.slz) > 0.05 || Math.abs(this.spin) > 0.02; }
  repair() { this._fixing = true; this.dmg.repair(); this._fixing = false; this.tilt.vp = this.tilt.vr = 0; }

  get radius() { return this.spec.wid / 2 + 0.15; }

  // Физика по вводу: throttle -1..1, steer -1..1, brake bool
  drive(dt, throttle, steerIn, brake, handbrake = false, fly = null) {
    if (special(this)) { driveSpecial(this, dt, throttle, steerIn, brake, fly); return; }
    const oldSpeed = this.speed;
    this.handbrake = !!handbrake;
    const sp = this.spec;
    const pf = this.dmg.perf();
    const max = sp.maxSpeed * pf.top;
    // Повреждённые/спущенные шины уменьшают сцепление в повороте.
    this.tireGrip = clamp(1 - (pf.flat || 0) * 0.35 - (pf.gone || 0) * 0.55, 0.35, 1);
    if (!this.engine || this.fuel <= 0 || this.hp <= 0) throttle = 0;
    if (brake) {
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), (sp.brake || 30) * dt);
    } else if (handbrake) {
      // Ручник блокирует заднюю ось, не останавливая машину мгновенно.
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 10 * dt);
    } else if (throttle > 0) {
      if (this.speed < 0) this.speed += 25 * dt * throttle;
      else this.speed += sp.accel * pf.acc * dt * throttle * (1 - this.speed / Math.max(max, 1) * 0.7);
    } else if (throttle < 0) {
      if (this.speed > 0) this.speed += 25 * dt * throttle;
      else this.speed += sp.accel * 0.6 * dt * throttle;
    } else {
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 4 * dt);
    }
    if (G.world.gta && this.pitch && !this.air && this.driver) this.speed += Math.sin(this.pitch) * 5 * dt; // уклон дороги
    if (this.speed > max) this.speed -= (this.speed - max) * Math.min(1, dt * 2);
    else if (this.speed < -max * 0.35) this.speed = -max * 0.35;
    const steerAbs = Math.abs(steerIn);
    const steerFiltered = steerAbs < 0.10 ? 0 : Math.sign(steerIn) * ((steerAbs - 0.10) / 0.90);
    this.steer = angleLerp(this.steer, steerFiltered * 0.48 * pf.steer, 1 - Math.exp(-dt * 9));
    const turn = (sp.turn || 1) * this.steer * clamp(this.speed / 6, -1, 1) * (1.6 - Math.min(1, Math.abs(this.speed) / 40) * 0.6);
    this.ry -= turn * dt * (handbrake ? 1.48 : 1.3);
    if (pf.pull) this.ry += pf.pull * clamp(Math.abs(this.speed) / 20, 0, 1.2) * Math.sign(this.speed) * dt;
    // Перенос веса при разгоне, торможении и повороте.
    const safeDt = Math.max(dt, 1 / 240);
    const longAccel = clamp((this.speed - oldSpeed) / safeDt, -18, 18);
    const lateralAccel = clamp(turn * this.speed * (handbrake ? 1.2 : 1), -18, 18);
    this.suspension.targetP = clamp(-longAccel * 0.006, -0.11, 0.11);
    this.suspension.targetR = this.spec.kind === 'bike' ? 0 : clamp(lateralAccel * 0.0045, -0.09, 0.09);
    if (handbrake && Math.abs(this.speed) > 3) {
      const drift = clamp(this.steer * this.speed * 0.18, -4.5, 4.5) * dt;
      this.slx += Math.cos(this.ry) * drift;
      this.slz -= Math.sin(this.ry) * drift;
    }
    if (this.engine && !sp.noFuel) this.fuel = Math.max(0, this.fuel - dt * (0.015 + Math.abs(this.speed) * 0.0035));
    this.integrate(dt);
  }

  integrate(dt) {
    const fx = Math.sin(this.ry), fz = Math.cos(this.ry);
    let nx = this.x + (fx * this.speed + this.slx) * dt;
    let nz = this.z + (fz * this.speed + this.slz) * dt;
    this.crashT = Math.max(0, this.crashT - dt);
    // Раздельное сцепление по продольной и поперечной осям.
    const slipFx = Math.sin(this.ry), slipFz = Math.cos(this.ry);
    const rightX = Math.cos(this.ry), rightZ = -Math.sin(this.ry);
    const forwardSlip = this.slx * slipFx + this.slz * slipFz;
    const sideSlip = this.slx * rightX + this.slz * rightZ;
    const sideGrip = (this.handbrake ? 1.8 : clamp(10 - Math.abs(this.speed) * 0.09, 4.5, 10)) * (this.tireGrip || 1) * (this.spec.grip || 1);
    const forwardNext = forwardSlip * Math.exp(-dt * 0.45);
    const sideNext = sideSlip * Math.exp(-dt * sideGrip);
    this.slx = slipFx * forwardNext + rightX * sideNext;
    this.slz = slipFz * forwardNext + rightZ * sideNext;
    if (Math.abs(this.slx) + Math.abs(this.slz) < 0.05) this.slx = this.slz = 0;
    // Пружинная подвеска кузова с демпфированием.
    const su = this.suspension;
    su.vp += ((su.targetP - su.p) * 42 - su.vp * 10) * dt;
    su.vr += ((su.targetR - su.r) * 38 - su.vr * 9) * dt;
    su.p += su.vp * dt;
    su.r += su.vr * dt;
    if (this.spin) { this.ry += this.spin * dt; this.spin *= Math.exp(-dt * 2.4); if (Math.abs(this.spin) < 0.02) this.spin = 0; }
    const off = this.spec.len * 0.28;
    let hit = false, px = 0, pz = 0, moment = 0, weight = 0;
    if (G.world.gta) {
      const w = G.world.sweep(this, nx, nz);
      if (w.hold) { this.speed = 0; this.slx = this.slz = 0; nx = this.x; nz = this.z; }
      else if (w.hit) { hit = true; nx = w.x; nz = w.z; this.wallHit(w.px, w.pz, dt, w.end); }
    } else for (const s of [1, -1]) {
      const cx = nx + fx * off * s, cz = nz + fz * off * s;
      const r = G.world.collide(cx, cz, this.radius);
      if (r.hit) {
        hit = true;
        const dx = r.x - cx, dz = r.z - cz;
        px += dx; pz += dz;
        const depth = Math.hypot(dx, dz);
        moment += s * depth;
        weight += depth;
      }
    }
    nx += px; nz += pz;
    if (hit && !G.world.gta) this.wallHit(px, pz, dt, moment / (weight || 1));
    moveVehicleInGrid(this, nx, nz);
    for (const o of nearbyVehicles(nx, nz, Math.max(18, this.spec.len * 0.6 + 8))) {
      // Сетевые машины — только визуальные копии. Их нельзя включать в локальную физику:
      // иначе копия пассажира/водителя может толкать настоящую машину владельца.
      if (o === this || o.kind === 'remote' || this.kind === 'remote' || o.spec.kind === 'train') continue;
      const dx = nx - o.x, dz = nz - o.z;
      const min = (this.spec.len + o.spec.len) * 0.3 + 0.4;
      if (Math.abs(dx) >= min || Math.abs(dz) >= min || Math.abs(this.y - o.y) > 2.5) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min || d2 <= 0.0001) continue;
      const d = Math.sqrt(d2);
        const ux = dx / d, uz = dz / d;
        const mine = o.kind !== 'remote' && o.kind !== 'parked' ? 0.5 : 0.5;
        const push = min - d;
        nx += ux * push * (1 - mine); nz += uz * push * (1 - mine);
        if (mine && o.kind !== 'remote') {
          o.x -= ux * push * mine; o.z -= uz * push * mine;
          moveVehicleInGrid(o, o.x, o.z);
        }
        const ofx = Math.sin(o.ry), ofz = Math.cos(o.ry);
        const rvx = fx * this.speed + this.slx - (ofx * o.speed + (o.slx || 0));
        const rvz = fz * this.speed + this.slz - (ofz * o.speed + (o.slz || 0));
        const vn = -(rvx * ux + rvz * uz);
        if (vn > 0.4) {
          const mA = this.mass, mB = o.mass, e = 0.25;
          const j = (1 + e) * vn / (1 / mA + 1 / mB);
          const dvA = j / mA, dvB = j / mB;
          if (this.crashT <= 0) { this.impact(ux, uz, dvA, dt, o); this.crashT = 0.2; } else this.addVel(ux * dvA, uz * dvA);
          if (o.kind !== 'remote') {
            if (o.crashT <= 0) { o.impact(-ux, -uz, dvB, dt, this); o.crashT = 0.2; } else o.addVel(-ux * dvB, -uz * dvB);
          }
        }
      hit = true;
    }
    this.x = nx; this.z = nz;
    moveVehicleInGrid(this, nx, nz);
    const t = this.tilt;
    t.vp += (-60 * t.p - 7 * t.vp) * dt; t.p += t.vp * dt;
    t.vr += (-60 * t.r - 7 * t.vr) * dt; t.r += t.vr * dt;
    this.wheelRot = (this.wheelRot + this.speed * dt / this.m.rollingRadius) % (Math.PI * 2);
    this.sync(dt);
    return hit;
  }

  playCrashSound(severity = 0.5) {
    const t = G.time ?? (typeof performance !== 'undefined' ? performance.now() / 1000 : 0);
    if (t - this.lastCrashSound < 0.22) return;
    this.lastCrashSound = t;
    sfx.crash(severity);
  }

  addVel(dvx, dvz) {
    const fx = Math.sin(this.ry), fz = Math.cos(this.ry);
    const along = dvx * fx + dvz * fz;
    this.speed += along;
    this.slx += dvx - fx * along; this.slz += dvz - fz * along;
    if (!this.driver && this.kind !== 'traffic' && this.kind !== 'remote') FX.movers.add(this);
  }

  wallHit(px, pz, dt, end = 0) {
    const l = Math.hypot(px, pz);
    if (l < 1e-5) return;
    const ux = px / l, uz = pz / l;
    const vx = Math.sin(this.ry) * this.speed + this.slx, vz = Math.cos(this.ry) * this.speed + this.slz;
    const vn = -(vx * ux + vz * uz);
    if (vn > 1.2) {
      const j = 1.25 * vn;
      const tx = vx + ux * vn, tz = vz + uz * vn, tl = Math.hypot(tx, tz);
      const ft = Math.min(tl, 0.35 * j);
      if (this.crashT <= 0) { this.impact(ux, uz, j, dt, null, end); this.crashT = 0.2; } else this.addVel(ux * j, uz * j);
      if (tl > 0.01) this.addVel(-tx / tl * ft, -tz / tl * ft);
    } else if (this.scrapeT <= 0) {
      const ts = Math.hypot(vx + ux * vn, vz + uz * vn);
      if (ts > 4) {
        this.scrapeT = 0.3;
        const c = this.localContact(-ux, -uz);
        this.dmg.scrape(c.x, c.y, c.z);
        const k = Math.min(1, ts / 20); this.speed *= 1 - 0.04 * k;
      }
    }
    this.scrapeT = Math.max(0, this.scrapeT - dt);
  }

  localContact(wx, wz) {
    const c = Math.cos(this.ry), s = Math.sin(this.ry);
    const lx = c * wx - s * wz, lz = s * wx + c * wz;
    const hw = this.spec.wid / 2, hl = this.spec.len / 2;
    const t = Math.min(hw / (Math.abs(lx) + 1e-6), hl / (Math.abs(lz) + 1e-6)) * 0.97;
    const dl = Math.hypot(lx, lz) || 1;
    return { x: lx * t, y: this.spec.h * 0.5, z: lz * t, dx: -lx / dl, dz: -lz / dl };
  }

  impact(ux, uz, dv, dt, other, end = 0) {
    const dvx = ux * dv, dvz = uz * dv;
    this.addVel(dvx, dvz);
    const c = this.localContact(-ux, -uz);
    const cs = Math.cos(this.ry), sn = Math.sin(this.ry);
    // Contact on the swept capsule, not a radial line through the centre of mass.
    // For vehicle pairs project the opposite centre onto our longitudinal axis.
    const offset = this.spec.len * 0.28;
    const along = other
      ? clamp((other.x - this.x) * sn + (other.z - this.z) * cs, -offset, offset)
      : end * offset;
    c.x = -c.dx * this.spec.wid * 0.49;
    c.z = along - c.dz * (this.spec.len * 0.49 - offset);
    const rx = cs * c.x + sn * c.z, rz = -sn * c.x + cs * c.z, k = this.spec.len * 0.3;
    this.spin = clamp(this.spin + clamp((rz * dvx - rx * dvz) / (k * k) * 0.5, -2.5, 2.5), -3, 3);
    const sev = clamp((dv - 3.5) / 18, 0, 1.45);
    const bike = this.spec.kind === 'bike';
    this.tilt.vp += clamp(-c.dz * 0.6 * sev, -0.8, 0.8);
    this.tilt.vr += clamp(c.dx * 0.5 * sev, -0.8, 0.8);
    if (this.kind !== 'remote') this.dmg.hit(c.x, c.y, c.z, c.dx, c.dz, dv);
    const pl = G.player;
    if (dv > 3 && pl && Math.hypot(pl.x - this.x, pl.z - this.z) < 60) this.playCrashSound(clamp(dv / 22, 0.15, 1));
    if (this.driver && this.driver === pl) {
      pl.shake = Math.max(pl.shake || 0, 0.5 + sev * 2.5);
      const thr = bike ? 5 : 9;
      if (dv > thr && !G.gp?.dead) pl.hurt((dv - thr) * (bike ? 3.5 : 2), 'Авария');
    }
  }

  damage(v) {
    const amount = Math.max(0, Number(v) || 0);
    if (!amount) return;
    this.hp = Math.max(0, this.hp - amount);
    this.damageLevel = 1 - this.hp / 1000;
    this.dmg.afterHpChange();
    if (this.driver === G.player && this.onDamage) this.onDamage(amount);
  }

  sync(dt = 0) {
    moveVehicleInGrid(this, this.x, this.z);
    if (special(this)) syncSpecial(this, dt);
    else if (G.world.gta) { G.world.settleCar(this, dt); this.group.rotation.order = 'YXZ'; this.group.rotation.x = this.pitch || 0; this.group.rotation.z = this.roll || 0; }
    else this.y = G.world.groundY(this.x, this.z);
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.ry;
    for (const w of this.m.wheels) w.rotation.x = -this.wheelRot;
    const flash = Math.sin(performance.now() * 0.014) > 0;
    for (const m of this.m.sirenMats || []) { const red = /Red/i.test(m.name || ''), blue = /Blue/i.test(m.name || ''); const active = this.emergency && (red ? flash : blue ? !flash : flash); if (m.emissive) m.emissiveIntensity = active ? 8 : 0; }
    for (const f of this.m.front) f.rotation.y = -this.steer;
    if (this.spec.kind === 'bike') this.m.body.rotation.z = this.steer * clamp(this.speed / 15, -1, 1) * 0.4;
    else {
      const st = this.tiltStatic, su = this.suspension;
      this.m.body.rotation.set(this.tilt.p + (st ? st.p : 0) + su.p, 0, this.tilt.r + (st ? st.r : 0) + su.r);
    }
  }

  // Точки выхода: водитель слева, пассажир справа, задний ряд — со смещением назад.
  exitPoint(seat = 0, dry = false) {
    if (dry && special(this) && G.world.gta) { // с лодки — на причал или берег, если он рядом
      const c = G.world.col, R = this.spec.wid / 2 + 0.9;
      for (const r of [R, R + 1.5, R + 3]) for (let i = 0; i < 12; i++) {
        const a = this.ry + Math.PI / 2 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * Math.PI / 6, x = this.x + Math.sin(a) * r, z = this.z + Math.cos(a) * r, f = c.floor(x, z, this.y + 1.2, 1), w = c.waterY(x, z);
        if (f != null && Math.abs(f - this.y) < 2.4 && (w == null || f > w - 0.8) && !c.collide(x, z, 0.35, f).hit) return [x, z];
      }
    }
    const rightX = Math.cos(this.ry), rightZ = -Math.sin(this.ry);
    const forwardX = Math.sin(this.ry), forwardZ = Math.cos(this.ry);
    const side = seat === 1 || seat === 3 ? -1 : 1;
    const back = seat >= 2 ? this.spec.len * 0.24 : seat === 1 ? -this.spec.len * 0.12 : 0;
    const d = this.spec.wid / 2 + 0.8;
    return [this.x + rightX * d * side - forwardX * back, this.z + rightZ * d * side - forwardZ * back];
  }

  dispose() {
    this.disposed = true; this.dmg?.dispose();
    for (const occupant of this.passengers?.values?.() || []) {
      if (occupant?.vehicle === this) { occupant.vehicle = null; occupant.vehicleSeat = null; }
    }
    this.passengers?.clear?.();
    G.scene.remove(this.group);
    vehicleGridDirty = true;
    const i = G.vehicles.indexOf(this);
    if (i >= 0) G.vehicles.splice(i, 1);
  }
}

// Маркер (кольцо-цилиндр как в RP-серверах)
const markerGeo = new THREE.CylinderGeometry(1.2, 1.2, 1.2, 24, 1, true);
export function makeMarker(color = '#ffcc00', size = 1) {
  const m = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
  m.scale.set(size, 1, size);
  m.renderOrder = 5;
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.8, 4), new THREE.MeshBasicMaterial({ color }));
  arrow.rotation.x = Math.PI;
  arrow.position.y = 2.4;
  m.add(arrow);
  m.userData.arrow = arrow;
  G.scene.add(m);
  return m;
}
