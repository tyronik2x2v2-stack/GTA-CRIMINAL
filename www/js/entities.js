// Персонажи (игрок, NPC, боты, сетевые игроки) и транспорт с аркадной физикой.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp, angleLerp } from './state.js';
import { nameTexture } from './textures.js';
import { sfx } from './audio.js';
import { wearThings, thingsInCar } from './accessories.js';
import { makeHuman, missingModel, animateHuman, makeNametag, makeCar, CAR_MODELS } from './models.js';
import { A, loadFleet, loadChar, freeCharacter } from './assets.js';
import { carKey } from './gtafiles.js';
import { special, driveSpecial, syncSpecial } from './crafts.js';
import { CarBody, rides } from './carbody.js';
import { VehicleDamage, handling } from './vehicledamage.js';
import { roadGrip, roadWet } from './roadgrip.js';
import { svcPerf } from './service.js';
import { seated, canAnimate, remoteEntry } from './carentry.js';
import { FX } from './fx.js';
import { dressCar } from './cartune.js';
import { tuneK } from './tunes.js';
import { tickFight } from './fight.js';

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

export function invalidateVehicleGrid() { vehicleGridDirty = true; }

// Сетку перестраивают заново, когда состав машин изменился (машина появилась или убрана — invalidateVehicleGrid) или когда это
// случилось больше VEHICLE_GRID_KEEP секунд назад. Машины переставляются и без неё (moveVehicleInGrid), так что каждый
// кадр строить её заново незачем: при 26 машинах это 7.6 мкс на кадр вместо 0.1 мкс, при 60 — вдвое больше
const VEHICLE_GRID_KEEP = 2;
let vehicleGridAt = -1e9;
export function beginVehicleFrame() {
  if (vehicleGridDirty || performance.now() - vehicleGridAt > VEHICLE_GRID_KEEP * 1000) { rebuildVehicleGrid(); vehicleGridAt = performance.now(); }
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
    this.h = makeHuman(skin);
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
    this.onceT = 0;       // таймер одноразовой анимации
    if (this.name) this.setTag(this.name, opts.tagColor || '#ffffff', opts.sub || '');
    G.scene.add(this.group);
    this.wear();
  }
  // Своя модель читается, когда персонаж появился; до этого на нём обычный горожанин
  wear() {
    const skin = this.skin, key = missingModel(skin); if (!key) return false;
    const ready = (n = 0) => {
      if (this.disposed || this.skin !== skin) return;
      if (this.act && n < 40) { setTimeout(() => ready(n + 1), 250); return; } // садится в машину — переодеть после
      this.dress();
    };
    loadChar(key).then(() => ready(), (e) => { console.warn('[персонаж]', e.message || e); ready(); });
    return true;
  }
  setTag(name, color = '#fff', sub = '') {
    if (this.tag) { this.group.remove(this.tag); this.tag.material.map.dispose(); this.tag.material.dispose(); }
    this.tag = makeNametag(name, this.id, color, sub);
    this.tag.visible = G.settings?.nametags !== false;
    this.group.add(this.tag);
  }
  // Смена скина на лету (магазин одежды, форма фракции, сетевые игроки)
  setSkin(skin) {
    this.skin = skin;
    if (!this.wear()) this.dress(); // пока модель читается, остаётся прежняя одежда
  }
  dress() {
    const vis = this.group.visible, skin = this.skin;
    G.scene.remove(this.group); freeCharacter(this.h);
    this.h = makeHuman(skin);
    this.group = this.h.group;
    this.group.visible = vis;
    if (this.tag) this.group.add(this.tag);
    G.scene.add(this.group);
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.ry;
    if (this.propName) this.h.setProp?.(this.propName);
    if (this.things?.length) { wearThings(this.h, this.things); if (this.inCar) thingsInCar(this.h, this.vehicle?.spec?.kind !== 'bike'); }
    this.onDress?.();
  }
  // Вещи из доната: корона, крылья, очки (accessories.js)
  setThings(list) { const l = Array.isArray(list) ? list : []; if (l.join() === (this.things || []).join()) return; this.things = l; wearThings(this.h, l); this.fpHidden = false; }
  // Предмет в руке: 'sign' | 'baton' | 'phone' | null
  setProp(name) {
    this.propName = name || null;
    this.h.setProp?.(this.propName);
  }
  // Одноразовая анимация на dur секунд; удары — в fight.js
  playOnce(anim, dur = 0.5) {
    if (this.onceT <= 0) this.onceBack = this.sw ? 'walk' : this.anim; // удар не возобновляется с середины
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
    tickFight(this, dt);
    this.h.isPlayer = this.kind === 'player' || this.kind === 'remote' || this.kind === 'bot';
    this.h.onceP = this.onceT > 0 && this.onceDur ? 1 - this.onceT / this.onceDur : undefined;
    if (this.onceT > 0) {
      this.onceT -= dt;
      if (this.onceT <= 0) { this.onceT = 0; this.anim = this.onceBack || 'walk'; }
    }
    if (this.vehicle) {
      const v = this.vehicle;
      this.y = v.y; this._sx = this.x; this._sz = this.z; this.fall = 0;
      // люди сидят в машине на своих местах, водитель держит руль
      if (canAnimate(this, v)) {
        const cam = G.camera.position;
        if (this.kind === 'player' || (cam.x - v.x) ** 2 + (cam.z - v.z) ** 2 < 2500) seated(this, v, dt, this.vehicleSeat || 0);
        else this.group.visible = false;
        if (!this.inCar) thingsInCar(this.h, v.spec?.kind !== 'bike');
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
    const want = dt > 0 ? clamp((-dr / dt) * this.speed * 0.005, -0.07, 0.07) : 0; // пешеход чуть наклоняется, а не заваливается
    this.lean = (this.lean || 0) + (want - (this.lean || 0)) * Math.min(1, dt * 8);
    if (this.inCar) { this.inCar = false; thingsInCar(this.h, false); this.group.rotation.set(0, this.ry, 0); }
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

// Ближайшие точки осей двух машин: (x, z) — вектор от чужой к своей, d — расстояние, a и b — места на осях
function axisGap(x, z, A, B) {
  const ha = Math.max(0, (A.spec.len - A.spec.wid) / 2), hb = Math.max(0, (B.spec.len - B.spec.wid) / 2), ax = Math.sin(A.ry), az = Math.cos(A.ry), bx = Math.sin(B.ry), bz = Math.cos(B.ry), wx = x - B.x, wz = z - B.z;
  const k = ax * bx + az * bz, p = ax * wx + az * wz, q = bx * wx + bz * wz, D = 1 - k * k;
  let a = D > 1e-3 ? clamp((k * q - p) / D, -ha, ha) : clamp(-p, -ha, ha), b = clamp(k * a + q, -hb, hb); a = clamp(k * b - p, -ha, ha);
  const gx = wx + ax * a - bx * b, gz = wz + az * a - bz * b;
  return { x: gx, z: gz, d: Math.hypot(gx, gz), a, b };
}

const _up = new THREE.Vector3(), poseQ = new THREE.Quaternion(), poseE = new THREE.Euler(0, 0, 0, 'YXZ');

export class Vehicle {
  constructor(model, color, x, z, ry = 0, opts = {}) {
    this.model = model;
    this.color = color;
    this.spec = CAR_MODELS[model];
    if (!this.spec) throw new Error('Неизвестная модель транспорта: ' + model);
    this.tn = opts.tn || null; this.pl = opts.pl || ''; this.tk = this.tn && tuneK(this.tn); // тюнинг и номер
    this.m = dressCar(makeCar(model, color), this);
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
    this.slx = 0; this.slz = 0; this.spin = 0; this.crashT = 0; this.scrapeT = 0; this.yawRate = 0;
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
    loadFleet(this.model).then(() => this.remodel()).catch((e) => { console.warn('[транспорт]', this.model, e); if (this.disposed) return; this.model0 = this.model; A.fleet?.delete(carKey(this.model)); this.remodel(); });
  }
  remodel() {
    if (this.disposed) return;
    const vis = this.group.visible, net = this.dmg?.netStr;
    G.scene.remove(this.group); this.dmg?.dispose();
    this.m = dressCar(makeCar(this.model, this.color), this); this.group = this.m.group; this.group.visible = vis;
    this.doors = undefined; this.hasSiren = !!this.m.sirenMats?.length;
    this.dmg = new VehicleDamage(this); if (this.kind === 'remote' && net) this.dmg.importNet(net);
    if (this.tuning) this.onModel?.(this);
    G.scene.add(this.group); this.sync();
  }
  setTune(tn, pl, color) { if (JSON.stringify([tn || {}, pl || '', color || this.color]) === JSON.stringify([this.tn || {}, this.pl, this.color])) return; this.tn = tn || null; this.pl = pl || ''; this.tk = tn && tuneK(tn); if (color) this.color = color; if (!this.m.blank) this.remodel(); }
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
  // без водителя: ещё катится, летит или лежит на крыше
  awake() { return this.moving() || this.air || !!this.rig && !this.rig.sleep; }
  moving() { return Math.abs(this.speed) > 0.01 || Math.abs(this.slx) + Math.abs(this.slz) > 0.05 || Math.abs(this.spin) > 0.02; }
  repair() { this._fixing = true; this.dmg.repair(); this._fixing = false; this.tilt.vp = this.tilt.vr = 0; }

  get radius() { return this.spec.wid / 2 + 0.15; }

  // Физика по вводу: throttle -1..1, steer -1..1, brake bool
  drive(dt, throttle, steerIn, brake, handbrake = false, fly = null) {
    this.brakeK = brake ? 1 : 0; this.skidK = handbrake ? 1 : 0; // колодки и шины снашиваются быстрее
    if (special(this)) { driveSpecial(this, dt, throttle, steerIn, brake, fly); return; }
    if (rides(this)) { (this.rig ??= new CarBody(this)).drive(dt, throttle, steerIn, brake, handbrake); return; }
    const oldSpeed = this.speed;
    this.handbrake = !!handbrake;
    const sp = this.spec;
    const pf = this.dmg.perf();
    // Обслуживание машины: старое масло не даёт тянуть, стёртые колодки удлиняют тормозной путь,
    // лысые шины хуже держат дорогу. У чужих и служебных машин обслуживания нет — они всегда целы.
    const sv = svcPerf(this);
    const max = sp.maxSpeed * pf.top * sv.top;
    // Повреждённые/спущенные шины уменьшают сцепление в повороте.
    this.tireGrip = clamp((1 - (pf.flat || 0) * 0.35 - (pf.gone || 0) * 0.55) * sv.grip, 0.3, 1);
    // Погода и дорога: 1 — сухой асфальт, меньше — дождь, снег, гололёд. На скорости по лужам
    // колёса почти перестают держать (аквапланирование), поэтому сцепление падает ещё сильнее.
    let grip = roadGrip();
    const wetRoad = roadWet(), vAbs = Math.abs(this.speed);
    if (wetRoad > 0.2 && vAbs > 15) grip *= 1 - wetRoad * clamp((vAbs - 15) / 22, 0, 1) * 0.28;
    this.gripNow = grip;
    if (!this.engine || this.fuel <= 0 || this.hp <= 0) throttle = 0;
    if (brake) {
      // На мокрой и обледеневшей дороге тормоза берут слабее — тормозной путь длиннее.
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), (sp.brake || 30) * dt * (0.35 + 0.65 * grip) * sv.brake);
    } else if (handbrake) {
      // Ручник блокирует заднюю ось, не останавливая машину мгновенно.
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 10 * dt);
    } else if (throttle > 0) {
      if (this.speed < 0) this.speed += 25 * dt * throttle;
      else this.speed += sp.accel * pf.acc * sv.acc * dt * throttle * (1 - this.speed / Math.max(max, 1) * 0.7) * (0.78 + 0.22 * grip); // на скользкой дороге колёса буксуют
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
      const drift = clamp(this.steer * this.speed * 0.18, -4.5, 4.5) * dt * (1 + (1 - grip) * 0.8);
      this.slx += Math.cos(this.ry) * drift;
      this.slz -= Math.sin(this.ry) * drift;
    } else if (grip < 0.95 && Math.abs(this.speed) > 5 && Math.abs(this.steer) > 0.08) {
      // На скользкой дороге машину сносит в повороте тем сильнее, чем хуже сцепление и выше скорость.
      const slide = clamp(this.steer * this.speed * 0.16, -3.2, 3.2) * (1 - grip) * dt * 3;
      this.slx += Math.cos(this.ry) * slide;
      this.slz -= Math.sin(this.ry) * slide;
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
    // сцепление с дорогой: на мокром асфальте, снегу и льде занос гаснет медленнее — машина скользит
    const sideGrip = (this.handbrake ? 1.8 : clamp(10 - Math.abs(this.speed) * 0.09, 4.5, 10)) * (this.tireGrip || 1) * (this.spec.grip || 1) * (0.35 + 0.65 * (this.gripNow ?? 1));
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
    if (this.spin) { this.ry += this.spin * dt; this.spin *= Math.exp(-dt * 2.4 * (this.air ? 0.2 : 1)); if (Math.abs(this.spin) < 0.02) this.spin = 0; }
    this.yawRate = clamp(Math.atan2(Math.sin(this.ry - (this.ryWas ?? this.ry)), Math.cos(this.ry - (this.ryWas ?? this.ry))) / Math.max(dt, 1 / 240), -6, 6); this.ryWas = this.ry;
    const hit = this.travel(nx, nz, dt);
    const t = this.tilt;
    t.vp += (-60 * t.p - 7 * t.vp) * dt; t.p += t.vp * dt;
    t.vr += (-60 * t.r - 7 * t.vr) * dt; t.r += t.vr * dt;
    this.wheelRot = (this.wheelRot + this.speed * dt / this.m.rollingRadius) % (Math.PI * 2);
    this.sync(dt);
    return hit;
  }

  // Перейти в точку, не проходя сквозь стены и другие машины; true — был удар
  travel(nx, nz, dt) {
    const off = this.spec.len * 0.28 * (this.reach ?? 1), fx = Math.sin(this.ry), fz = Math.cos(this.ry);
    let hit = false, px = 0, pz = 0, moment = 0, weight = 0;
    if (G.world.gta) {
      const w = G.world.sweep(this, nx, nz);
      if (w.hold) { this.speed = 0; this.slx = this.slz = 0; nx = this.x; nz = this.z; }
      else if (w.hit) { hit = true; nx = w.x; nz = w.z; this.wallHit(w.px, w.pz, dt, w.end); }
      if (w.slow) { nx = w.x; nz = w.z; } // сбил предмет: скорость уже другая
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
      const dy = (this.gy ?? this.y) - (o.gy ?? o.y);
      if (dy > o.spec.h * 0.8 || -dy > this.spec.h * 0.8 || Math.hypot(nx - o.x, nz - o.z) > (this.spec.len + o.spec.len) / 2 + 1) continue;
      // машины — вытянутые капсулы: ищем ближайшие точки их осей
      const N = axisGap(nx, nz, this, o), min = this.spec.wid / 2 + o.spec.wid / 2;
      if (N.d >= min) continue;
      const ux = N.d > 1e-3 ? N.x / N.d : fz, uz = N.d > 1e-3 ? N.z / N.d : -fx, push = min - N.d;
      nx += ux * push * 0.5; nz += uz * push * 0.5;
      o.x -= ux * push * 0.5; o.z -= uz * push * 0.5; moveVehicleInGrid(o, o.x, o.z);
      this.ram(o, ux, uz, N.a, N.b, dt);
      hit = true;
    }
    this.x = nx; this.z = nz;
    moveVehicleInGrid(this, nx, nz);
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

  // ---------- удары по правилам движка: импульс через массу и момент инерции из handling.cfg ----------
  // скорость кузова в точке (rx, rz) от центра
  speedAt(rx, rz) { const w = this.yawRate || 0; return [Math.sin(this.ry) * this.speed + this.slx + w * rz, Math.cos(this.ry) * this.speed + this.slz - w * rx]; }
  // 1 / масса, которую «чувствует» удар в этой точке: удар в угол тратится и на разворот
  invMass(ux, uz, rx, rz) { const [m, , tm] = this.dmg.hand, a = rz * ux - rx * uz; return 1 / m + a * a / tm; }
  kick(jx, jz, rx, rz) {
    const [m, , tm] = this.dmg.hand;
    this.addVel(jx / m, jz / m);
    const w = (rz * jx - rx * jz) / tm;
    this.spin = clamp(this.spin + w, -6, 6); this.yawRate = (this.yawRate || 0) + w;
  }
  // качнуть кузов: p — нос вниз, r — крен влево, рад/с
  rock(p, r) { if (rides(this) && this.kind !== 'remote') (this.rig ??= new CarBody(this)).twist(p, 0, r); else { this.tilt.vp += p; this.tilt.vr += r; } }
  // точка касания капсулы: along — где вдоль оси, (ux, uz) — от препятствия к машине
  contact(ux, uz, along) { const r = this.spec.wid / 2; return [Math.sin(this.ry) * along - ux * r, Math.cos(this.ry) * along - uz * r]; }

  wallHit(px, pz, dt, end = 0) {
    const l = Math.hypot(px, pz);
    if (l < 1e-5) return;
    const ux = px / l, uz = pz / l, [rx, rz] = this.contact(ux, uz, end * this.spec.len * 0.28), [vx, vz] = this.speedAt(rx, rz), vn = -(vx * ux + vz * uz);
    this.scrapeT = Math.max(0, this.scrapeT - dt);
    if (vn <= 0) return;
    const J = 1.05 * vn / this.invMass(ux, uz, rx, rz), tx = vx + ux * vn, tz = vz + uz * vn, ts = Math.hypot(tx, tz);
    this.kick(ux * J, uz * J, rx, rz);
    if (ts > 0.01) { const F = Math.min(0.35 * J, ts * this.mass); this.addVel(-tx / ts * F / this.mass, -tz / ts * F / this.mass); }
    if (vn > 1.2) this.impact(ux, uz, rx, rz, J, null);
    else if (this.scrapeT <= 0 && ts > 4) {
      this.scrapeT = 0.3;
      const c = this.toLocal(rx, rz); this.dmg.scrape(c.x, this.spec.h * 0.45, c.z);
      this.speed *= 1 - 0.04 * Math.min(1, ts / 20);
    }
  }
  // удар двух машин: одна и та же сила достаётся обеим
  ram(o, ux, uz, a, b, dt) {
    const [rx, rz] = this.contact(ux, uz, a), [qx, qz] = o.contact(-ux, -uz, b), A = this.speedAt(rx, rz), B = o.speedAt(qx, qz), vn = -((A[0] - B[0]) * ux + (A[1] - B[1]) * uz);
    if (vn <= 0.05) return;
    const J = 1.05 * vn / (this.invMass(ux, uz, rx, rz) + o.invMass(ux, uz, qx, qz));
    this.kick(ux * J, uz * J, rx, rz); o.kick(-ux * J, -uz * J, qx, qz);
    if (vn > 0.4) { this.impact(ux, uz, rx, rz, J, o); o.impact(-ux, -uz, qx, qz, J, this); }
  }
  // толчок от того, что намного тяжелее (поезд): dv — сколько скорости получила машина
  shove(x, z, dv) { const l = Math.hypot(x, z) || 1, ux = x / l, uz = z / l, [rx, rz] = this.contact(ux, uz, 0), J = dv * this.mass; this.kick(ux * J, uz * J, rx, rz); this.impact(ux, uz, rx, rz, J, null); }
  toLocal(wx, wz) { const c = Math.cos(this.ry), s = Math.sin(this.ry); return { x: wx * c - wz * s, z: wx * s + wz * c }; }

  // Последствия удара: повреждения, крен кузова, звук, тряска. J — импульс, кг·м/с
  impact(ux, uz, rx, rz, J, other) {
    const dv = J / this.mass, c = this.toLocal(rx, rz), d = this.toLocal(ux, uz), sev = clamp((dv - 3.5) / 18, 0, 1.45), bike = this.spec.kind === 'bike', pl = G.player;
    this.rock(clamp(-d.z * 0.6 * sev, -0.8, 0.8), clamp(d.x * 0.5 * sev, -0.8, 0.8));
    if (this.kind !== 'remote') this.dmg.hit(c.x, this.spec.h * 0.45, c.z, d.x, d.z, J / 50, { other, ax: ux * dv, az: uz * dv });
    if (dv > 3 && pl && Math.hypot(pl.x - this.x, pl.z - this.z) < 60) this.playCrashSound(clamp(dv / 22, 0.15, 1));
    if (this.driver && this.driver === pl) {
      pl.shake = Math.max(pl.shake || 0, 0.5 + sev * 2.5);
      if (bike && dv > 5 && !G.gp?.dead) pl.hurt((dv - 5) * 3.5, 'Авария'); // в машине водителя бережёт кузов, с мотоцикла он падает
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
    else if (this.kind === 'remote' && this.pose && G.world.gta) this.follow(dt);
    else if (this.rig && this.rig.m === this.m && this._sx != null && !this._hold && Math.hypot(this.x - this._sx, this.z - this._sz) < 8) { this._sx = this.x; this._sz = this.z; this.rig.pose(); }
    else if (G.world.gta) { G.world.settleCar(this, dt); this.group.rotation.order = 'YXZ'; this.group.rotation.set(this.pitch || 0, this.ry, this.roll || 0); this.gy = this.y; if (this.rig) { if (this.rig.m === this.m) this.rig.reset(); else this.rig = null; } }
    else this.y = G.world.groundY(this.x, this.z);
    this.group.position.set(this.x, this.y, this.z);
    const rig = this.kind !== 'remote' && this.rig;
    if (!rig && !(this.kind === 'remote' && this.pose)) this.group.rotation.y = this.ry;
    if (rig && dt) this.wheelRot = (this.wheelRot + this.speed * (rig.up < 0 ? -1 : 1) * dt / this.m.rollingRadius) % (Math.PI * 2);
    for (const w of this.m.wheels) w.rotation.x = -this.wheelRot;
    const flash = Math.sin(performance.now() * 0.014) > 0;
    for (const m of this.m.sirenMats || []) { const red = /Red/i.test(m.name || ''), blue = /Blue/i.test(m.name || ''); const active = this.emergency && (red ? flash : blue ? !flash : flash); if (m.emissive) m.emissiveIntensity = active ? 8 : 0; }
    for (const f of this.m.front) f.rotation.y = -this.steer;
    if (rig) { // кузов наклоняет подвеска, мотоцикл в повороте наклоняет седок
      if (rig.solo) this.m.body.rotation.z += (clamp(-this.speed * (this.yawRate || 0) / 20, -0.8, 0.8) - this.m.body.rotation.z) * Math.min(1, dt * 8);
      else this.m.body.rotation.set(0, 0, 0);
    } else if (this.spec.kind === 'bike') this.m.body.rotation.z = this.steer * clamp(this.speed / 22, -1, 1) * 0.17; // крен небольшой, как в GTA SA
    else {
      const st = this.tiltStatic, su = this.suspension;
      this.m.body.rotation.set(this.tilt.p + (st ? st.p : 0) + su.p, 0, this.tilt.r + (st ? st.r : 0) + su.r);
    }
  }

  // Машина другого игрока: высоту и наклон прислал водитель
  follow(dt) {
    const p = this.pose, g = this.group, k = dt ? Math.min(1, dt * 12) : 1; poseQ.setFromEuler(poseE.set(p.p, this.tr ?? this.ry, p.r));
    this.y += (p.y - this.y) * (Math.abs(p.y - this.y) > 6 ? 1 : k); if (dt) g.quaternion.slerp(poseQ, k); else g.quaternion.copy(poseQ);
    this.gy = this.y - (Math.cos(p.p) * Math.cos(p.r) < 0 ? this.spec.h * 0.6 : 0); this._sx = this.x; this._sz = this.z; this._hold = false; this.pitch = p.p; this.roll = p.r; this.tipped = Math.cos(p.p) * Math.cos(p.r) < 0.35;
  }

  // Место машины на земле: у лежащей на боку оно шире и сдвинуто от колёс
  print() {
    const s = this.spec, q = this.group.quaternion; _up.set(0, 1, 0).applyQuaternion(q);
    if (special(this) || _up.y > 0.94) return { x: this.x, z: this.z, y: this.y, w: s.wid, l: s.len, h: s.h };
    const h = s.h * 0.5, side = Math.sqrt(Math.max(0, 1 - _up.y * _up.y)), a = Math.abs(_up.x * Math.cos(this.ry) - _up.z * Math.sin(this.ry));
    return { x: this.x + _up.x * h, z: this.z + _up.z * h, y: this.gy ?? this.y, w: s.wid * Math.abs(_up.y) + s.h * a, l: s.len * Math.max(0.4, this.reach ?? 1), h: s.h * Math.abs(_up.y) + s.wid * side };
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
    const P = this.print(), d = P.w / 2 + 0.8;
    if (this.tipped) return [P.x + rightX * d * side - forwardX * back, P.z + rightZ * d * side - forwardZ * back];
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
  const m = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false })); // цвет ровный: второй проход дал бы то же самое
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
const POI_ICON = { bank: '🏦', atm: '🏧', shop: '🛒', gas: '⛽', dealer: '🚗', tuning: '🔧', school: '🎓', hospital: '🏥', police: '🚓', rent: '🔑', casino: '🎰', race: '🏁', bar: '🍺', food: '🍔', clothes: '👕', gym: '🏋️', service: '🔧', market: '🏪', warehouse: '🏭', rental: '🚗', loader: '📦', miner: '⛏️', taxi: '🚕', courier: '🚚', garbage: '🗑️', bus: '🚌', gardener: '🌿', porter: '🧳', pizza: '🍕', thief: '🥷', truck: '🚛', guard: '🛡️', cityhall: '🏛️', station: '🚉', park: '🌳' };
const iconTex = new Map();
function poiIconTex(type, color) {
  const k = type + '|' + color;
  if (iconTex.has(k)) return iconTex.get(k);
  const c = document.createElement('canvas'); c.width = c.height = 160;
  const g = c.getContext('2d');
  g.beginPath(); g.arc(80, 80, 72, 0, 7); g.fillStyle = 'rgba(8,10,16,0.78)'; g.fill();
  g.lineWidth = 9; g.strokeStyle = color; g.stroke();
  g.font = '82px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(POI_ICON[type] || '📍', 80, 86);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  iconTex.set(k, t); return t;
}
const beamGeo = new THREE.CylinderGeometry(0.34, 0.34, 9, 12, 1, true);
// Декор точки на карте как на RP-серверах: столб света, круглая иконка типа и название сверху.
export function poiDeco(m, type, name, color, size = 1, sub = '') {
  if (!document.documentElement.classList.contains('lite')) {
    const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.15, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 4.5; beam.renderOrder = 6; m.add(beam);
  }
  const ic = new THREE.Sprite(new THREE.SpriteMaterial({ map: poiIconTex(type, color), transparent: true, depthWrite: false }));
  ic.scale.set(1.7 / size, 1.7 / size, 1); ic.position.y = 4.3; ic.renderOrder = 7; m.add(ic); m.userData.icon = ic;
  if (name) {
    const nm = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTexture(name, '#ffffff', sub || undefined), transparent: true, depthWrite: false }));
    nm.scale.set(4.6 / size, 1.15 / size, 1); nm.position.y = 5.9; nm.renderOrder = 7; m.add(nm);
  }
}

