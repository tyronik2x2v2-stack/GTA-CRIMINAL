// Персонажи (игрок, NPC, боты, сетевые игроки) и транспорт с аркадной физикой.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp, angleLerp } from './state.js';
import { sfx } from './audio.js';
import { makeHuman, animateHuman, makeNametag, makeCar, CAR_MODELS } from './models.js';

let nextId = 1;
export const allocId = () => nextId++;

export class Ped {
  constructor(skin, opts = {}) {
    this.h = makeHuman(skin, opts.look || { random: opts.kind === 'npc' });
    this.group = this.h.group;
    this.x = opts.x || 0; this.z = opts.z || 0; this.y = 0;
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
    const vis = this.group.visible;
    G.scene.remove(this.group);
    this.h = makeHuman(skin, this.lookOpts);
    this.group = this.h.group;
    this.group.visible = vis;
    this.skin = skin;
    if (this.tag) this.group.add(this.tag);
    G.scene.add(this.group);
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.ry;
    if (this.propName) this.h.setProp?.(this.propName);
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
    this.t += dt;
    this.h.onceP = this.onceT > 0 && this.onceDur ? 1 - this.onceT / this.onceDur : undefined;
    if (this.onceT > 0) {
      this.onceT -= dt;
      if (this.onceT <= 0) { this.onceT = 0; this.anim = (this.onceBack && this.onceBack !== 'punch' && this.onceBack !== 'baton') ? this.onceBack : 'walk'; }
    }
    if (this.vehicle) {
      const v = this.vehicle;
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
    this.group.rotation.z = this.lean;
    this.group.visible = true;
    this.y = this.floorY ?? G.world.groundY(this.x, this.z); // floorY — пол интерьера (interiors.js)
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
    const r = G.world.collide(this.x + dx, this.z + dz, this.radius);
    this.x = r.x; this.z = r.z;
    return r.hit;
  }
  dispose() {
    G.scene.remove(this.group);
    const i = G.peds.indexOf(this);
    if (i >= 0) G.peds.splice(i, 1);
  }
}

export class Vehicle {
  constructor(model, color, x, z, ry = 0, opts = {}) {
    this.model = model;
    this.color = color;
    this.m = makeCar(model, color);
    this.spec = CAR_MODELS[model];
    this.group = this.m.group;
    this.braking = false;
    this.x = x; this.z = z; this.ry = ry; this.y = 0;
    this.speed = 0;
    this.steer = 0;
    this.wheelRot = 0;
    this.driver = null;
    this.passengers = new Map();
    this.networkDriverId = null;
    this.engine = false;
    this.locked = !!opts.locked;
    this.fuel = opts.fuel ?? this.spec.tank;
    this.hp = 1000;
    this.damageLevel = 0;
    this.lastCrashSound = -1;
    this.kind = opts.kind || 'traffic'; // traffic | owned | job | rent | parked
    this.owner = opts.owner || null;
    this.id = allocId();
    this.ai = null;
    this.lights = false;
    this.emergency = false;
    this.sirenMode = 0; // 0 off, 1 lights only, 2 lights + siren
    this.hasSiren = !!this.m.sirenMats?.length;
    G.scene.add(this.group);
    G.vehicles.push(this);
    this.sync();
  }
  get radius() { return this.spec.wid / 2 + 0.15; }

  // Физика по вводу: throttle -1..1, steer -1..1, brake bool
  drive(dt, throttle, steerIn, brake) {
    const sp = this.spec;
    const max = sp.maxSpeed * (this.hp < 300 ? 0.5 : 1);
    if (!this.engine || this.fuel <= 0) throttle = 0;
    if (brake) {
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 30 * dt);
    } else if (throttle > 0) {
      if (this.speed < 0) this.speed += 25 * dt * throttle;
      else this.speed += sp.accel * dt * throttle * (1 - this.speed / max * 0.7);
    } else if (throttle < 0) {
      if (this.speed > 0) this.speed += 25 * dt * throttle;
      else this.speed += sp.accel * 0.6 * dt * throttle;
    } else {
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 4 * dt);
    }
    this.speed = clamp(this.speed, -max * 0.35, max);
    this.steer = angleLerp(this.steer, steerIn * 0.6, Math.min(1, dt * 6));
    const turn = this.steer * clamp(this.speed / 6, -1, 1) * (1.6 - Math.min(1, Math.abs(this.speed) / 40) * 0.6);
    this.ry -= turn * dt * 1.3;
    if (this.engine) this.fuel = Math.max(0, this.fuel - dt * (0.015 + Math.abs(this.speed) * 0.0035));
    this.integrate(dt);
  }

  integrate(dt) {
    const fx = Math.sin(this.ry), fz = Math.cos(this.ry);
    let nx = this.x + fx * this.speed * dt;
    let nz = this.z + fz * this.speed * dt;
    // две окружности: перед и зад
    const off = this.spec.len * 0.28;
    let hit = false;
    let px = 0, pz = 0;
    for (const s of [1, -1]) {
      const cx = nx + fx * off * s, cz = nz + fz * off * s;
      const r = G.world.collide(cx, cz, this.radius);
      if (r.hit) { hit = true; px += r.x - cx; pz += r.z - cz; }
    }
    nx += px; nz += pz;
    // машина-машина
    for (const o of G.vehicles) {
      if (o === this) continue;
      const dx = nx - o.x, dz = nz - o.z;
      const d = Math.hypot(dx, dz);
      const min = (this.spec.len + o.spec.len) * 0.3 + 0.4;
      if (d < min && d > 0.01) {
        const push = (min - d) * 0.5;
        nx += (dx / d) * push; nz += (dz / d) * push;
        if (o.kind !== 'parked') { o.x -= (dx / d) * push; o.z -= (dz / d) * push; }
        const impact = Math.abs(this.speed - o.speed);
        if (impact > 8) {
          const severity = clamp((impact - 5) / 32, 0.15, 1);
          const thisPoint = new THREE.Vector3(
            this.x + Math.sin(this.ry) * this.spec.len * 0.39,
            this.y + 0.55,
            this.z + Math.cos(this.ry) * this.spec.len * 0.39
          );
          const otherPoint = new THREE.Vector3(
            o.x + Math.sin(o.ry) * o.spec.len * 0.39,
            o.y + 0.55,
            o.z + Math.cos(o.ry) * o.spec.len * 0.39
          );
          this.damage(impact * 5.5, thisPoint, severity);
          o.damage(impact * 4.2, otherPoint, severity * 0.85);
          this.playCrashSound(severity);
          o.playCrashSound(severity * 0.85);
        }
        this.speed *= 0.5;
        o.speed *= 0.5;
        hit = true;
      }
    }
    if (hit && Math.abs(this.speed) > 3) {
      if (Math.abs(this.speed) > 10) {
        const impact = Math.abs(this.speed);
        const dir = Math.sign(this.speed) || 1;
        const point = new THREE.Vector3(
          nx + fx * this.spec.len * 0.38 * dir,
          this.y + 0.55,
          nz + fz * this.spec.len * 0.38 * dir
        );
        const severity = clamp((impact - 5) / 34, 0.15, 1);
        this.damage(impact * 3.5, point, severity);
        this.playCrashSound(severity);
      }
      this.speed *= -0.25;
    }
    this.x = nx; this.z = nz;
    this.wheelRot = (this.wheelRot + this.speed * Math.min(dt, 1 / 30) / 0.72) % (Math.PI * 2);
    this.sync();
    return hit;
  }

  playCrashSound(severity = 0.5) {
    const t = G.time ?? (typeof performance !== 'undefined' ? performance.now() / 1000 : 0);
    if (t - this.lastCrashSound < 0.22) return;
    this.lastCrashSound = t;
    sfx.crash(severity);
  }

  damage(v, worldPoint = null, severity = 0.35) {
    const amount = Math.max(0, Number(v) || 0);
    if (!amount) return;
    this.hp = Math.max(0, this.hp - amount);
    this.damageLevel = 1 - this.hp / 1000;
    const point = worldPoint || new THREE.Vector3(this.x, this.y + 0.55, this.z);
    this.group.updateMatrixWorld(true);
    const localPoint = this.group.worldToLocal(point.clone());
    const radius = 0.24 + severity * 0.30;
    const depth = 0.025 + severity * 0.085;
    // Деформируем только копию геометрии этой машины: соседние экземпляры не повреждаются.
    this.m.root?.traverse((mesh) => {
      if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
      const isPaint = /Paint/i.test(mesh.material?.name || '') || /body|hood|bumper|fender|door/i.test(mesh.name);
      if (isPaint) {
        mesh.updateWorldMatrix(true, false);
        const p = mesh.worldToLocal(point.clone());
        const attr = mesh.geometry.attributes.position;
        let changed = false;
        for (let i = 0; i < attr.count; i++) {
          const dx = attr.getX(i) - p.x, dy = attr.getY(i) - p.y, dz = attr.getZ(i) - p.z;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d < radius) {
            const falloff = 1 - d / radius;
            // Вмятина уходит внутрь кузова к точке удара, а не просто сдвигает вершины вниз.
            const inv = depth * falloff * falloff;
            const len = Math.max(0.001, d);
            attr.setXYZ(
              i,
              attr.getX(i) + (p.x - attr.getX(i)) / len * inv,
              attr.getY(i) + (p.y - attr.getY(i)) / len * inv,
              attr.getZ(i) + (p.z - attr.getZ(i)) / len * inv
            );
            changed = true;
          }
        }
        if (changed) {
          attr.needsUpdate = true;
          mesh.geometry.computeVertexNormals();
          mesh.geometry.computeBoundingSphere();
        }
      }
      if (severity > 0.68 && /Glass/i.test(mesh.material?.name || '')) {
        const mat = mesh.material;
        if (mat && !mat.userData?.cracked) {
          mat.userData = mat.userData || {};
          mat.userData.cracked = true;
          mat.opacity = Math.max(0.18, (mat.opacity ?? 0.58) * 0.48);
          mat.color?.set('#68737d');
          mat.needsUpdate = true;
        }
      }
    });
    if (this.hp < 300) this.engine = this.engine && this.hp > 0;
    if (this.driver === G.player && this.onDamage) this.onDamage(amount);
  }

  sync() {
    this.y = G.world.groundY(this.x, this.z);
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.ry;
    for (const w of this.m.wheels) w.rotation.x = -this.wheelRot * (w.userData?.vxSpinSign || 1);
    const flash = Math.sin(performance.now() * 0.014) > 0;
    for (const m of this.m.sirenMats || []) { const red = /Red/i.test(m.name || ''), blue = /Blue/i.test(m.name || ''); const active = this.emergency && (red ? flash : blue ? !flash : flash); if (m.emissive) m.emissiveIntensity = active ? 8 : 0; }
    for (const f of this.m.front) f.rotation.y = -this.steer;
    if (this.spec.kind === 'bike') this.m.body.rotation.z = this.steer * clamp(this.speed / 15, -1, 1) * 0.4;
  }

  // Точки выхода: водитель слева, пассажир справа, задний ряд — со смещением назад.
  exitPoint(seat = 0) {
    const rightX = Math.cos(this.ry), rightZ = -Math.sin(this.ry);
    const forwardX = Math.sin(this.ry), forwardZ = Math.cos(this.ry);
    const side = seat === 1 || seat === 3 ? -1 : 1;
    const back = seat >= 2 ? this.spec.len * 0.24 : seat === 1 ? -this.spec.len * 0.12 : 0;
    const d = this.spec.wid / 2 + 0.8;
    return [this.x + rightX * d * side - forwardX * back, this.z + rightZ * d * side - forwardZ * back];
  }

  dispose() {
    for (const occupant of this.passengers?.values?.() || []) {
      if (occupant?.vehicle === this) { occupant.vehicle = null; occupant.vehicleSeat = null; }
    }
    this.passengers?.clear?.();
    G.scene.remove(this.group);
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
