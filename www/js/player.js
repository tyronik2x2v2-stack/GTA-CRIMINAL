// Игрок: ходьба, бег, прыжки, вождение и камера от третьего лица.
import * as THREE from '../lib/three.module.min.js';
import { track } from './daily.js';
import { G, clamp, angleLerp } from './state.js';
import { Ped } from './entities.js';
import { readMove, readFly, consumeCam, input } from './input.js';
import { flies } from './crafts.js';
import { engineSound, sfx } from './audio.js';
import { updateFall } from './parachute.js';
import { locked, stopFight } from './fight.js';
import { startJump, endJump, stepJump, landJump, poseOf, DOWN } from './jump.js';
import { setDoor, seatOf } from './cardoors.js';
import { serviceTick } from './service.js';

// позы, которые прерываются движением
const STILL_ANIMS = new Set(['sit', 'wave', 'beg', 'handsup', 'phone', 'lie', 'dance']);

const fpq = new THREE.Quaternion(), fpv = new THREE.Vector3();

const UP_MAX = -0.8; // насколько можно поднять взгляд
export class Player extends Ped {
  constructor(profile) {
    super(profile.skin, { kind: 'player' });
    this.vy = 0;
    this.jumpY = 0;
    this.camYaw = Math.PI;
    this.camPitch = 0.35;
    this.camDist = 3;
    this.applyCamView();
    this.lastCamInput = 0;
    this.carry = null;      // предмет в руках (ящик, руда)
    this.busy = 0;          // время блокировки (анимации действий)
    this.stamina = 100;
    this.camPos = new THREE.Vector3();
    this.camTarget = new THREE.Vector3();
    this.camInit = false;
    this.camY = undefined;   // сглаженная высота камеры
    this.camKS = 1;          // сглаженное прижатие камеры к машине у стены
    this.camWall = 1; this.camWallT = 0;
  }

  dress() {
    this.carryMesh = null;
    super.dress();
    this.setCarry(this.carry);
  }

  setCarry(kind) {
    if (this.carryMesh) { this.carryMesh.parent?.remove(this.carryMesh); this.carryMesh = null; }
    this.carry = kind;
    if (!kind) return;
    const color = kind === 'box' ? '#a0743c' : kind === 'ore' ? '#c9a24a' : kind === 'bag' ? '#1c1d20' : kind === 'case' ? this.caseColor || '#7a3b22' : '#c33';
    const geo = kind === 'box' ? new THREE.BoxGeometry(0.7, 0.55, 0.55) : kind === 'case' ? new THREE.BoxGeometry(0.62, 0.44, 0.24) : kind === 'bag' ? new THREE.DodecahedronGeometry(0.38, 1) : new THREE.DodecahedronGeometry(0.35, 0);
    this.carryMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: kind === 'ore' ? 0.5 : 0.85, metalness: kind === 'ore' ? 0.6 : 0, flatShading: true }));
    this.carryMesh.position.set(0, 1.0, 0.42);
    this.carryMesh.castShadow = true;
    this.h.group.add(this.carryMesh);
  }

  // вид камеры: от первого лица / близко / средне / далеко
  applyCamView() {
    const v = G.settings?.camView || 'close';
    this.fp = v === 'fp';
    this.camDist = { close: 2.8, normal: 4.2, far: 6.5, fp: 2.8 }[v] || 2.8;
    if (this.fp) this.camPitch = clamp(this.camPitch, -0.9, 1.1);
  }

  cycleCamView() {
    const order = ['fp', 'close', 'normal', 'far'];
    const cur = G.settings.camView || 'close';
    G.settings.camView = order[(order.indexOf(cur) + 1) % order.length];
    G.saveSettings?.(G.settings);
    this.applyCamView();
    return { fp: 'От первого лица', close: 'Камера: близко', normal: 'Камера: средне', far: 'Камера: далеко' }[G.settings.camView];
  }

  update(dt) {
    const [cdx, cdy, zoom] = consumeCam();
    const sens = 0.005 * (G.settings.sensitivity || 1);
    // Во время посадки/выхода блокируем управление и проигрываем переходную позу.
    if (this.vehicleAction) {
      const a = this.vehicleAction;
      this.cur = 0; if (this.jump) endJump(this);
      if (a.act) {
        // анимация GTA: длительность зависит от пути до двери. Кнопкой движения подход можно отменить
        const mv = readMove();
        a.push = Math.hypot(mv.mx, mv.my) > 0.4;
        const gone = this.anim !== 'enterCar' && this.anim !== 'exitCar';
        if (gone || (a.push && a.act.step === 'walk')) { a.act.finish(false); a.cancelled = true; }
        else a.time = a.act.update(dt) ? 1 : 0;
        if (a.time > 0) { this.camYaw -= cdx * sens; this.camPitch = clamp(this.camPitch + cdy * sens, UP_MAX, 1.2); }
        if (a.act && !a.act.ok && a.time <= 0) a.cancelled = true;
        if (a.cancelled) {
          a.time = 0;
          if (a.vehicle.entering === this) a.vehicle.entering = null;
          if (a.vehicle.passengers.get(a.seat) === this) a.vehicle.passengers.delete(a.seat);
          this.vehicleAction = null; this.busy = 0;
          if (!gone) this.anim = 'walk';
          this.sync(0); this.updateCamera(dt);
          return;
        }
        this.busy = a.time;
      } else {
        a.time = Math.max(0, a.time - dt);
        this.busy = a.time;
        this.h.actionP = 1 - a.time / a.duration;
        this.speed = 0;
        this.sync(dt);
      }
      if (a.time <= 0) {
        if (a.type === 'enter') {
          this.vehicle = a.vehicle;
          this.vehicleSeat = a.seat || 0;
          if (this.vehicleSeat === 0) {
            a.vehicle.driver = this;
            a.vehicle.networkDriverId = G.playerId || null;
            if (a.vehicle.entering === this) a.vehicle.entering = null;
          } else a.vehicle.passengers.set(this.vehicleSeat, this);
          this.applyCamView?.();
        }
        // Закрываем дверь после завершения посадки/выхода, а не в начале движения.
        if (!a.act) sfx.door('close');
        this.vehicleAction = null;
        this.busy = 0;
        this.h.actionP = undefined;
        this.anim = 'walk';
        this.sync(0);
      }
      this.updateCamera(dt);
      return;
    }
    if (cdx || cdy) this.lastCamInput = 0;
    this.lastCamInput += dt;
    this.camYaw -= cdx * sens;
    this.camPitch = clamp(this.camPitch + cdy * sens, this.fp ? -0.9 : UP_MAX, this.fp ? 1.1 : 1.2);
    if (zoom && !this.fp) this.camDist = clamp(this.camDist + zoom * 0.7, 1.8, 12);

    const mv = readMove();
    if (G.specPed && G.specPed.group?.parent) { mv.mx = 0; mv.my = 0; } // слежка админа: персонаж стоит на месте
    if (this.vehicle) {
      if (this.jump) endJump(this);
      if ((this.vehicleSeat || 0) > 0) this.updatePassenger(dt);
      else this.updateDriving(dt, mv);
    } else this.updateWalking(dt, mv);
    this.updateCamera(dt);
  }

  updateWalking(dt, mv) {
    if (this.chute && updateFall(this, dt)) return;
    if (this.busy > 0 || this.anim === 'cuffed') {
      if (this.jump || this.jumpY) endJump(this);
      this.busy = Math.max(0, this.busy - dt);
      this.speed = 0; this.cur = 0;
      this.sync(dt);
      return;
    }
    let { mx, my, run } = mv;
    if (locked(this)) { mx = my = 0; this.cur = 0; } // пока идёт удар, бойца двигает сам удар
    const len = Math.hypot(mx, my);
    if (this.carry) run = false;
    if (run && len > 0.1 && this.stamina > 0) this.stamina = Math.max(0, this.stamina - dt * 8);
    else this.stamina = Math.min(100, this.stamina + dt * 12);
    if (this.stamina <= 0) run = false;
    let target = 0;
    // одышка: после долгого бега персонаж останавливается и переводит дух
    if (len > 0.1) { if (this.anim === 'tired') this.anim = 'walk'; this.tiredT = 0; }
    else if (this.runT > 7 || (this.runT > 2 && this.stamina < 30)) {
      if (this.anim === 'walk' && !this.carry) { this.anim = 'tired'; this.tiredT = Math.min(6, 2 + this.runT * 0.3); }
      this.runT = 0;
    }
    if (this.anim === 'tired') { this.tiredT -= dt; this.stamina = Math.min(100, this.stamina + dt * 10); if (this.tiredT <= 0) this.anim = 'walk'; }
    if (run && len > 0.1 && this.stamina > 0) this.runT = (this.runT || 0) + dt;
    else if (len > 0.1) this.runT = Math.max(0, (this.runT || 0) - dt * 0.5);
    if (len > 0.1) {
      if (STILL_ANIMS.has(this.anim)) { this.anim = 'walk'; this.onStopEmote?.(); }
      // направление относительно камеры
      const fwdX = -Math.sin(this.camYaw), fwdZ = -Math.cos(this.camYaw);
      const rightX = -fwdZ, rightZ = fwdX;
      let dx = fwdX * my + rightX * mx;
      let dz = fwdZ * my + rightZ * mx;
      const dl = Math.hypot(dx, dz);
      dx /= dl; dz /= dl;
      // с поднятым оружием персонаж идёт боком и спиной, не отворачиваясь от цели
      const strafe = this.anim === 'aim';
      target = (strafe ? (run ? 3.4 : 2.1) : run ? 6.5 : 2.4) * Math.min(1, len) * (this.carry ? 0.8 : 1);
      if (!strafe) this.ry = angleLerp(this.ry, Math.atan2(dx, dz), 1 - Math.exp(-dt * 10));
      this.mdx = dx; this.mdz = dz;
    }
    // прыжок (jump.js)
    if (input.jump && !this.jump && this.jumpY <= 0.001 && (this.fall || 0) < 1 && !this.carry && !this.swim && !locked(this) && !G.gp?.dead) {
      if (STILL_ANIMS.has(this.anim) || this.anim === 'tired') { this.anim = 'walk'; this.onStopEmote?.(); }
      startJump(this, len > 0.1);
    }
    input.jump = false;
    if (this.jump) {
      const j = this.jump; stepJump(this, dt, len > 0.1, target);
      if (!j.aim && j.st !== 'land') this.ry = angleLerp(this.ry, Math.atan2(j.x, j.z), 1 - Math.exp(-dt * 18));
      if (j.st !== 'land') { this.mdx = j.x; this.mdz = j.z; }
    } else {
      // плавный разгон и торможение (инерция шага)
      const currentSpeed = this.cur || 0;
      const blend = 1 - Math.exp(-dt * (target > currentSpeed ? 7 : 10));
      this.cur = currentSpeed + (target - currentSpeed) * blend;
      if (this.cur < 0.05) this.cur = 0;
      if (this.cur > 0 && this.mdx != null) this.move(this.mdx * this.cur * dt, this.mdz * this.cur * dt);
    }
    if (this.cur > 0 && this.mdx != null) {
      track('walk', this.cur * dt);
      if (this.cur > 4) track('run', this.cur * dt);
    }
    target = this.cur;
    this.speed = target;
    if (this.mdx != null) {
      const sr = Math.sin(this.ry), cr = Math.cos(this.ry);
      this.h.moveF = this.cur * (this.mdx * sr + this.mdz * cr);
      this.h.moveS = this.cur * (this.mdx * cr - this.mdz * sr);
    }
    // шаги: по пройденному расстоянию (длина шага при беге больше)
    if (target > 0.5 && this.jumpY <= 0.001 && !this.jump) {
      this.stepD = (this.stepD || 0) + target * dt;
      const stride = target > 4 ? 2.1 : 1.15;
      if (this.stepD >= stride) { this.stepD -= stride; sfx.step(target > 4, this.groundKind()); }
    }
    // высота прыжка
    this.vy -= DOWN * dt;
    const wasAir = this.jumpY > 0;
    this.jumpY = Math.max(0, this.jumpY + this.vy * dt);
    if (this.swim && !this._swam && this.fallV > 4) sfx.splash?.(); this._swam = this.swim; this.fallV = this.fall || 0;
    if (this.swim) { this.jumpY = 0; this.cur = Math.min(this.cur, 2.2); }
    if (this.swim && this.jump) endJump(this);
    const hit = Math.max(wasAir ? -this.vy : 0, this.impact || 0); this.impact = 0;
    if (!this.jump && hit > 10 && !this.swim) this.jump = { st: 'hard', t: 0, x: this.mdx || 0, z: this.mdz || 0, v: 0 }; // сорвался с высоты
    if (this.jumpY === 0) { if (wasAir && this.vy < -3) this.landT = 0.25; this.vy = 0; }
    if (landJump(this, this.jumpY > 0 || this.fall, hit)) sfx.step(true, this.groundKind());
    this.h.jump = poseOf(this); this.h.jumpT = this.jump?.t ?? 0;
    // столкновение с машинами
    if (!G.interior) for (const v of G.vehicles) {
      if (Math.hypot(this.x - v.x, this.z - v.z) > v.spec.len + 1) continue;
      const B = v.print(), dx = this.x - B.x, dz = this.z - B.z, d = Math.hypot(dx, dz);
      if (B.y - this.y > 2 || this.y + this.jumpY - B.y > B.h) continue;
      // кузов — прямоугольник: у двери можно стоять вплотную
      const sn = Math.sin(v.ry), cs = Math.cos(v.ry), lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
      const px = B.w / 2 + 0.3 - Math.abs(lx), pz = B.l / 2 + 0.3 - Math.abs(lz);
      if (px <= 0 || pz <= 0) continue;
      if (Math.abs(v.speed) > 8 && v.driver !== this) {
        if (![...G.remotes.values()].some((r) => r.nb && r.vehicle === v)) this.hurt(Math.abs(v.speed) * 1.5, 'Вас сбила машина'); // новичок под защитой и сам никого не ранит
        this.move((dx / (d || 1)) * 3, (dz / (d || 1)) * 3);
      } else {
        const ox = px < pz ? Math.sign(lx || 1) * px : 0, oz = px < pz ? 0 : Math.sign(lz || 1) * pz;
        this.move(ox * cs + oz * sn, -ox * sn + oz * cs);
      }
    }
    if (this.sw && !this.sw.part && !locked(this) && this.speed > 0.3) stopFight(this);
    if (this.carry) this.anim = 'carry';
    else if (this.anim === 'carry') this.anim = 'walk';
    this.sync(dt);
    this.group.position.y += this.jumpY;
  }

  // под ногами трава, песок или твёрдое покрытие
  groundKind() {
    if (G.interior || !G.world.gta) return 'hard';
    const m = G.world.col.mat; return m >= 9 && m <= 23 && m !== 18 || m >= 80 && m <= 87 || m >= 109 && m <= 133 || m >= 145 && m <= 153 || m === 160 ? 'grass' : m >= 24 && m <= 33 || m >= 74 && m <= 79 || m === 88 ? 'soft' : 'hard';
  }

  // внутри здания — стены интерьера (interiors.js)
  move(dx, dz) {
    if (!G.interior) return super.move(dx, dz);
    const r = G.interiors.collide(this.x + dx, this.z + dz, this.radius);
    this.x = r.x; this.z = r.z;
    return r.hit;
  }

  hurt(v, reason) {
    if (G.nb) v = G.nb.guard(v, reason); if (!(v > 0)) return; // защита новичка
    if (v >= 4 && performance.now() - (this._ouch || 0) > 600) { this._ouch = performance.now(); sfx.pain?.(this); }
    G.profile.health = Math.max(0, G.profile.health - v);
    if (G.onHurt) G.onHurt(reason);
  }

  updatePassenger(dt) {
    const v = this.vehicle;
    if (!v) return;
    this.x = v.x; this.z = v.z; this.ry = v.ry;
    this.speed = v.speed;
    this.sync(dt);
  }

  updateDriving(dt, mv) {
    const v = this.vehicle;
    const throttle = mv.my;
    const steer = mv.mx;
    if (v.spec.kind === 'train') G.trains?.throttle(v, mv.brake ? -Math.sign(v.speed || 1) : throttle, dt);
    else v.drive(dt, throttle, steer, mv.brake, mv.handbrake, flies(v) ? readFly() : null);
    if (v.doors && Math.abs(v.speed) > 1.5) for (const s of [1, -1]) { const k = v.doors[s].userData.open; if (k > 0) setDoor(v, s, Math.max(0, k - dt * 3)); }
    this.x = v.x; this.z = v.z;
    this.sync(dt); // модель водителя: на скутере сидит на седле, в машине скрыта
    engineSound(v.engine && v.fuel > 0, v.speed, v);
    if (Math.abs(v.speed) > 1) track('drive', Math.abs(v.speed) * dt);
    serviceTick(v, dt); // масло, колодки, шины и аккумулятор снашиваются, пока мы едем
    if (Math.abs(v.speed) > 1 && this.lastCamInput > 1.2) {
      // камера плавно уходит за машину и ВСЕГДА держится за её кормой, как в GTA San Andreas.
      // Раньше на заднем ходе она перескакивала вперёд машины, и каждый раз, когда сдаёшь назад
      // (припарковаться, отъехать от стены, просто затормозить до нуля), камеру резко разворачивало —
      // это и было «камера в машине иногда дёргается». Теперь направление одно и то же, а скорость
      // поворота ограничена, так что камера поворачивается мягко, даже если машину занесло.
      const at = v.camRy ?? v.ry;
      const d = angleLerp(this.camYaw, at + Math.PI, Math.min(1, dt * 3)) - this.camYaw;
      this.camYaw += clamp(d, -dt * 3.2, dt * 3.2);
    }
  }

  // голова своего персонажа не мешает обзору от первого лица
  setHeadVisible(on) {
    this.h.group.traverse((o) => {
      if (!o.isMesh) return;
      if (/Head|Hair|Eye|Teeth|Beard|Glasses|Hat|acc_|hood/i.test(o.name) || o.userData.head) o.visible = on && !/Teeth|Beard/.test(o.name);
    });
  }

  updateFirstPerson(dt, inCar) {
    const cam = G.camera;
    if (!this.fpHidden) { this.fpHidden = true; this.setHeadVisible(false); cam.near = 0.06; cam.updateProjectionMatrix(); }
    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    if (inCar) {
      // место водителя: смотрим вперёд по ходу машины, можно оглядываться
      const v = this.vehicle;
      const fx = Math.sin(v.ry), fz = Math.cos(v.ry);
      const rx = fz, rz = -fx; // влево от машины: водитель сидит слева
      // глаза сидящего: над тазом, чуть впереди спинки
      const bike = v.spec?.kind === 'bike', at = seatOf(v, this.vehicleSeat || 0);
      const side = at.x, ahead = at.z + (bike ? 0.3 : 0.1), up = bike ? at.y + 0.72 : v.spec.kind === 'car' || v.spec.kind === 'van' ? Math.min(at.y + 0.68, v.spec.h - 0.12) : at.y + 0.68;
      const look = v.ry + (this.camYaw - (v.ry + Math.PI));
      if (v.rig || v.pose) { // голова наклоняется вместе с кузовом
        const q = v.group.quaternion; cam.position.set(side, up, ahead).applyQuaternion(q).add(v.group.position);
        fpq.setFromAxisAngle(fpv.set(0, 1, 0), this.camYaw - v.ry); cam.quaternion.setFromAxisAngle(fpv.set(1, 0, 0), -this.camPitch * 0.6).premultiply(fpq).premultiply(q);
        return;
      }
      cam.position.set(v.x + rx * side + fx * ahead, v.y + up, v.z + rz * side + fz * ahead);
      cam.lookAt(cam.position.x + Math.sin(look) * cp, cam.position.y - sp * 0.6, cam.position.z + Math.cos(look) * cp);
      return;
    }
    const head = this.h.bones.Head;
    const p = this.camPos;
    if (head) head.getWorldPosition(p); else p.set(this.x, this.y + 1.65, this.z);
    p.y += 0.08;
    const dx = -Math.sin(this.camYaw) * cp, dz = -Math.cos(this.camYaw) * cp, dy = -sp;
    p.x += dx * 0.14; p.z += dz * 0.14;
    cam.position.copy(p);
    cam.lookAt(p.x + dx, p.y + dy + this.kick * 0.16, p.z + dz);
    // при ходьбе тело разворачивается туда, куда смотрим
    if (this.speed < 0.1 && !this.vehicle && this.anim !== 'aim') this.ry = angleLerp(this.ry, Math.atan2(dx, dz), Math.min(1, dt * 3));
  }

  updateCamera(dt) {
    const inCar = !!this.vehicle;
    this.kick = Math.max(0, (this.kick || 0) - dt * 4);
    if (this.fp && !G.specPed) { this.updateFirstPerson(dt, inCar); return; } // при слежке камера всегда сторонняя
    if (this.fpHidden) { this.fpHidden = false; this.setHeadVisible(true); G.camera.near = 0.25; G.camera.updateProjectionMatrix(); }
    // как в GTA San Andreas: камера в машине держится близко за кормой (настройка «далеко» её не уносит) и почти не отъезжает от скорости
    let dist = inCar ? clamp(this.camDist, 3.2, 4.6) + Math.min(2.2, this.vehicle.spec.len * 0.28) : this.camDist;
    let tx = this.x, tz = this.z;
    const sp = G.specPed && G.specPed.group?.parent ? G.specPed : null; // кого-то следим: камера держится за ним
    if (sp) { tx = sp.x; tz = sp.z; dist = Math.max(dist, 6.5); }
    this.landT = Math.max(0, (this.landT || 0) - dt);
    const dip = this.landT > 0 ? Math.sin((this.landT / 0.25) * Math.PI) * 0.12 : 0;
    let ty = (inCar ? (this.vehicle.gy ?? this.vehicle.y) + this.vehicle.spec.h + 0.4 : this.y + 1.6 + this.jumpY - dip);
    if (sp) ty = sp.vehicle ? (sp.vehicle.gy ?? sp.vehicle.y) + sp.vehicle.spec.h + 0.4 : (Number.isFinite(sp.y) ? sp.y + 1.6 : ty);
    // ощущение скорости: камера чуть расширяет угол обзора при беге и быстрой езде
    // угол обзора почти не меняется: раньше он расширялся на беге и на скорости, и от этого укачивало
    const fast = inCar ? clamp((Math.abs(this.vehicle.speed) - 18) / 30, 0, 1) : 0;
    const fov = 65 + fast * 3 - (this.aimZoom || 0) * (this.aimK || 0);
    if (Math.abs(G.camera.fov - fov) > 0.05) {
      G.camera.fov += (fov - G.camera.fov) * (1 - Math.exp(-dt * 4));
      G.camera.updateProjectionMatrix();
    }
    // прицеливание: камера уходит за правое плечо и приближается; отдача трясёт камеру
    const aiming = !inCar && this.anim === 'aim';
    this.aimK = (this.aimK || 0) + ((aiming ? 1 : 0) - (this.aimK || 0)) * (1 - Math.exp(-dt * 8));
    this.shake = Math.max(0, (this.shake || 0) - dt * 6);
    const rx = Math.cos(this.camYaw), rz = -Math.sin(this.camYaw);
    const sh = this.shake * 0.06;
    const off = this.aimK * 0.75;
    const tx2 = tx + rx * off + (Math.random() - 0.5) * sh, tz2 = tz + rz * off + (Math.random() - 0.5) * sh;
    const ty2 = ty + this.aimK * 0.05 + this.kick * 0.12 + (Math.random() - 0.5) * sh;
    const dist2 = dist * (1 - this.aimK * 0.38);
    this.camTarget.set(tx2, ty2, tz2);
    const pit = Math.max(-0.2, this.camPitch), cx = tx2 + Math.sin(this.camYaw) * Math.cos(pit) * dist2; // ниже камера не опускается, дальше она поднимает взгляд в небо
    const cz = tz2 + Math.cos(this.camYaw) * Math.cos(pit) * dist2;
    let cy = ty2 + Math.sin(pit) * dist2;
    // простая проверка: камера не должна заходить в здания
    let k = 1;
    const sa = !G.interior && G.world.gta;
    if (sa) { const hit = G.world.col.ray(tx2, ty2, tz2, cx, cy, cz); if (hit < 1) k = Math.max(0.12, hit - 0.35 / Math.max(0.2, G.world.col.hitCos) / Math.max(0.5, dist2)); } // отступ 0,35 м от стены или потолка
    else for (let s = 0.2; s <= 1; s += 0.2) {
      const px = tx2 + (cx - tx2) * s, pz = tz2 + (cz - tz2) * s;
      const r = (G.interior ? G.interiors : G.world).collide(px, pz, 0.3);
      if (r.hit && (r.x !== px || r.z !== pz)) { k = Math.max(0.15, s - 0.2); break; }
    }
    // Стена, забор, столб или другая машина сзади. Раньше коэффициент менялся скачком: стоило
    // проехать мимо забора, как камера прыгала к машине и обратно на 2–3 метра по несколько раз в
    // секунду — в городе это и было сильное дёрганье. Теперь: упёрлись — прижимаемся быстро, но
    // плавно, и держимся прижатыми ещё 0,3 с, чтобы между прутьями забора не дёргаться; когда
    // препятствие кончилось, камера медленно отъезжает назад на своё место.
    const raw = k;
    if (raw < 0.99) { this.camWall = raw; this.camWallT = 0.3; }
    else if ((this.camWallT = Math.max(0, (this.camWallT || 0) - dt)) > 0) k = Math.min(k, this.camWall ?? 1);
    else this.camWall = 1;
    const ks = Number.isFinite(this.camKS) ? this.camKS : 1;
    this.camKS = ks + (k - ks) * (1 - Math.exp(-dt * (k < ks ? 18 : 2.5)));
    k = Math.min(raw + 0.05, this.camKS); // сквозь стену камера всё равно не заходит
    const fx = tx2 + (cx - tx2) * k, fz = tz2 + (cz - tz2) * k;
    cy = Math.max(ty2 + (cy - ty2) * k, G.interior ? this.y + 0.4 : sa ? -1e9 : 0.5);
    if (sa) { const f = G.world.col.floor(fx, fz, cy, 0.1); if (f != null) cy = Math.max(cy, f + 0.3); const wy = G.world.col.waterY(fx, fz); if (wy != null && cy < wy + 0.3 && ty2 > wy) cy = wy + 0.3; }
    if (G.interior) cy = Math.min(cy, G.interiors.ceilY - 0.3);
    const want = new THREE.Vector3(fx, cy, fz);
    // Высоту сглаживаем отдельно и мягче: под камерой бордюр, эстакада или лестница — и её
    // подбрасывало вверх и вниз. Большие скачки (телепорт, падение с высоты) пропускаем сразу.
    if (!Number.isFinite(this.camY) || Math.abs(want.y - this.camY) > 4) this.camY = want.y;
    else this.camY += (want.y - this.camY) * (1 - Math.exp(-dt * 9));
    want.y = this.camY;
    if (!this.camInit) { this.camPos.copy(want); this.camInit = true; this.camY = want.y; this.camKS = 1; this.camWall = 1; this.camWallT = 0; }
    if (sa && this.camPos.distanceToSquared(want) > 1600) { this.camPos.copy(want); this.camY = want.y; }
    this.camPos.lerp(want, 1 - Math.exp(-dt * 26)); // камера держится за игроком плотно, без раскачки
    G.camera.position.copy(this.camPos);
    G.camera.lookAt(this.camTarget); if (pit !== this.camPitch) G.camera.rotateX(pit - this.camPitch);
  }
}
