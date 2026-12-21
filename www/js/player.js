// Игрок: ходьба, бег, прыжки, вождение и камера от третьего лица.
import * as THREE from '../lib/three.module.min.js';
import { track } from './daily.js';
import { G, clamp, angleLerp } from './state.js';
import { Ped } from './entities.js';
import { animateHuman } from './models.js';
import { readMove, consumeCam, input } from './input.js';
import { engineSound, sfx } from './audio.js';

// позы, которые прерываются движением
const STILL_ANIMS = new Set(['sit', 'wave', 'beg', 'handsup', 'phone', 'lie', 'dance']);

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
  }

  setSkin(skin, look) {
    this.carryMesh = null;
    super.setSkin(skin, look);
    this.setCarry(this.carry);
  }

  setCarry(kind) {
    if (this.carryMesh) { this.carryMesh.parent?.remove(this.carryMesh); this.carryMesh = null; }
    this.carry = kind;
    if (!kind) return;
    const color = kind === 'box' ? '#a0743c' : kind === 'ore' ? '#c9a24a' : kind === 'bag' ? '#1c1d20' : '#c33';
    const geo = kind === 'box' ? new THREE.BoxGeometry(0.7, 0.55, 0.55) : kind === 'bag' ? new THREE.DodecahedronGeometry(0.38, 1) : new THREE.DodecahedronGeometry(0.35, 0);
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
    if (cdx || cdy) this.lastCamInput = 0;
    this.lastCamInput += dt;
    this.camYaw -= cdx * sens;
    this.camPitch = clamp(this.camPitch + cdy * sens, this.fp ? -0.9 : -0.2, this.fp ? 1.1 : 1.2);
    if (zoom && !this.fp) this.camDist = clamp(this.camDist + zoom * 0.7, 1.8, 12);

    if (this.vehicleTransition) {
      this.updateVehicleTransition(dt); this.updateCamera(dt); return;
    }
    const mv = readMove();
    if (this.vehicle) this.updateDriving(dt, mv);
    else this.updateWalking(dt, mv);
    this.updateCamera(dt);
  }

  updateWalking(dt, mv) {
    if (this.busy > 0 || this.anim === 'cuffed') {
      this.busy = Math.max(0, this.busy - dt);
      this.speed = 0; this.cur = 0;
      this.sync(dt);
      return;
    }
    let { mx, my, run } = mv;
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
      target = (run ? 6.5 : 2.4) * Math.min(1, len) * (this.carry ? 0.8 : 1);
      this.ry = angleLerp(this.ry, Math.atan2(dx, dz), Math.min(1, dt * 10));
      this.mdx = dx; this.mdz = dz;
    }
    // плавный разгон и торможение (инерция шага)
    const acc = target > (this.cur || 0) ? 7 : 10;
    this.cur = (this.cur || 0) + (target - (this.cur || 0)) * Math.min(1, dt * acc);
    if (this.cur < 0.05) this.cur = 0;
    if (this.cur > 0 && this.mdx != null) {
      this.move(this.mdx * this.cur * dt, this.mdz * this.cur * dt);
      track('walk', this.cur * dt);
      if (this.cur > 4) track('run', this.cur * dt);
    }
    target = this.cur;
    this.speed = target;
    // шаги: по пройденному расстоянию (длина шага при беге больше)
    if (target > 0.5 && this.jumpY <= 0.001) {
      this.stepD = (this.stepD || 0) + target * dt;
      const stride = target > 4 ? 2.1 : 1.15;
      if (this.stepD >= stride) { this.stepD -= stride; sfx.step(target > 4); }
    }
    // прыжок
    if (input.jump && this.jumpY <= 0.001 && !this.carry) this.vy = 5.5;
    input.jump = false;
    this.vy -= 15 * dt;
    const wasAir = this.jumpY > 0;
    this.jumpY = Math.max(0, this.jumpY + this.vy * dt);
    if (this.jumpY === 0) { if (wasAir && this.vy < -3) this.landT = 0.25; this.vy = 0; }
    this.h.air = this.jumpY > 0.08;
    // столкновение с машинами
    if (!G.interior) for (const v of G.vehicles) {
      const dx = this.x - v.x, dz = this.z - v.z;
      const d = Math.hypot(dx, dz);
      const r = v.spec.len * 0.45;
      if (d < r && d > 0.01) {
        if (Math.abs(v.speed) > 8 && v.driver !== this) {
          this.hurt(Math.abs(v.speed) * 1.5, 'Вас сбила машина');
          this.x += (dx / d) * 3; this.z += (dz / d) * 3;
        } else {
          this.x += (dx / d) * (r - d) * 0.5; this.z += (dz / d) * (r - d) * 0.5;
        }
      }
    }
    if (this.carry) this.anim = 'carry';
    else if (this.anim === 'carry') this.anim = 'walk';
    this.sync(dt);
    this.group.position.y += this.jumpY;
  }

  // внутри здания — стены интерьера (interiors.js)
  move(dx, dz) {
    if (!G.interior) return super.move(dx, dz);
    const r = G.interiors.collide(this.x + dx, this.z + dz, this.radius);
    this.x = r.x; this.z = r.z;
    return r.hit;
  }

  hurt(v, reason) {
    G.profile.health = Math.max(0, G.profile.health - v);
    if (G.onHurt) G.onHurt(reason);
  }

  vehiclePoint(v,o) {
    const c=Math.cos(v.ry),s=Math.sin(v.ry);
    return new THREE.Vector3(v.x+c*o.x+s*o.z,v.y+(o.y||0),v.z-s*o.x+c*o.z);
  }
  beginVehicleEnter(v) {
    if (this.vehicle || this.vehicleTransition) return;
    const start = this.group.position.clone();
    const side = v.spec.wid / 2 + 0.48;
    const outside = this.vehiclePoint(v, v.spec.driverDoor || { x: side, z: -0.48 });
    const seat = this.vehiclePoint(v, v.spec.driverSeat || { x: 0.32, y: -0.04, z: -0.18 });
    // Обойти кузов по ближайшему торцу, если игрок на другой стороне.
    const local = start.clone().sub(v.group.position).applyAxisAngle(new THREE.Vector3(0, 1, 0), -v.ry);
    const points = [start];
    if (local.x < v.spec.wid / 2) {
      const z = Math.sign(local.z || -1) * (v.spec.len / 2 + 0.4);
      if (Math.abs(local.z) < v.spec.len / 2) points.push(this.vehiclePoint(v, { x: -side, z }));
      points.push(this.vehiclePoint(v, { x: side, z }));
    }
    points.push(outside);
    const path = new THREE.CurvePath();
    for (let i = 1; i < points.length; i++) {
      if (points[i].distanceTo(points[i - 1]) > 0.001)
        path.add(new THREE.LineCurve3(points[i - 1], points[i]));
    }
    const approach = path.curves.length ? path.getLength() / 3.6 : 0;
    this.vehicleTransition = { mode: 'enter', elapsed: 0, duration: approach + 1.36,
      approach, path, outside, end: seat, wasFp: this.fp, yaw: this.group.rotation.y };
    this.fp = false;
    this.vehicle = v;
    v.driver = this;
  }

  updateEntry(tr, dt) {
    const v = this.vehicle;
    const time = tr.elapsed - tr.approach;
    const phase = (a, b) => THREE.MathUtils.smoothstep(time, a, b);
    const pos = this.group.position;
    const sit = phase(0.39, 1.08);
    if (time < 0) {
      const u = tr.elapsed / tr.approach;
      tr.path.getPoint(u, pos);
      const ahead = tr.path.getPoint(Math.min(1, u + 0.04));
      tr.yaw = angleLerp(tr.yaw, Math.atan2(ahead.x - pos.x, ahead.z - pos.z), 1 - Math.exp(-14 * dt));
    } else {
      pos.lerpVectors(tr.outside, tr.end, sit);
      pos.z -= Math.cos(v.ry) * 0.15 * Math.sin(Math.PI * sit);
      pos.x -= Math.sin(v.ry) * 0.15 * Math.sin(Math.PI * sit);
    }
    if (!tr.opened && time >= 0.18) {
      tr.opened = true;
      v.setDoor?.(true);
      sfx.door('open');
    }
    if (!tr.closing && time >= 1.05) {
      tr.closing = true;
      v.setDoor?.(false);
    }
    const facing = angleLerp(tr.yaw, v.ry - 1.25, phase(-Math.min(0.18, tr.approach), 0.2));
    this.ry = angleLerp(facing, v.ry, phase(0.28, 1.04));
    this.group.rotation.set(0, this.ry, 0);
    this.group.visible = true;
    this.x = pos.x; this.y = pos.y; this.z = pos.z;
    this.t += dt;
    if (time < 0) animateHuman(this.h, dt, this.t, 3.6, 'walk');
    else animateHuman(this.h, dt, this.t, 0, 'enter', {
      pedals: v.spec.pedals, reach: phase(0, 0.22), sit, duck: phase(0.26, 0.64) * (1 - phase(0.7, 1.12)),
      right: phase(0.32, 0.76), left: phase(0.65, 1.09), wheel: phase(1.02, 1.34)
    });
  }
  beginVehicleExit(v) {
    if(this.vehicleTransition||this.vehicle!==v)return;
    const wasFp=this.fp;this.fp=false;
    const [x,z]=v.exitPoint();
    const outside=new THREE.Vector3(x,G.world.groundY(x,z),z);
    const seat=this.vehiclePoint(v,v.spec.driverSeat||{x:0.32,y:-0.04,z:-0.18});
    const start=this.group.position.clone();
    v.setDoor?.(true);sfx.door('open');
    this.vehicleTransition={mode:'exit',elapsed:0,duration:0.72,start,outside,end:outside,seat,wasFp,yaw:v.ry};
  }
  updateVehicleTransition(dt) {
    const tr=this.vehicleTransition;if(!tr)return;
    const v=this.vehicle;tr.elapsed+=dt;
    const t = clamp(tr.elapsed / tr.duration, 0, 1);
    if (tr.mode === 'enter') this.updateEntry(tr, dt);
    else {
      const pos = this.group.position.lerpVectors(tr.start, tr.outside, THREE.MathUtils.smoothstep(t, 0, 0.52));
      this.group.visible = true;
      this.group.rotation.set(0, v.ry, 0);
      this.x = pos.x; this.y = pos.y; this.z = pos.z; this.t += dt;
      animateHuman(this.h, dt, this.t, 0, 'exit');
    }
    if(t<1)return;
    this.vehicleTransition = null;
    if (!tr.closing) v.setDoor?.(false);
    sfx.door('close');
    if(tr.mode==='enter'){
      animateHuman(this.h, 0, this.t, 0, 'ride', { pedals: v.spec.pedals });
      this.x=v.x;this.y=v.y;this.z=v.z;this.ry=v.ry;
    } else {
      this.vehicle=null;v.driver=null;v.speed=0;
      this.x=tr.end.x;this.y=tr.end.y;this.z=tr.end.z;this.ry=tr.yaw;
      engineSound(false);
    }
    this.fp=tr.wasFp;
    this.anim='walk';
  }
  updateDriving(dt, mv) {
    const v = this.vehicle;
    const throttle = mv.my;
    const steer = mv.mx;
    v.drive(dt, throttle, steer, mv.brake);
    this.x = v.x; this.z = v.z;
    this.sync(dt); // модель водителя: на скутере сидит на седле, в машине скрыта
    engineSound(v.engine && v.fuel > 0, v.speed);
    if (Math.abs(v.speed) > 1) track('drive', Math.abs(v.speed) * dt);
    if (Math.abs(v.speed) > 1 && this.lastCamInput > 1.2) {
      // камера плавно уходит за машину
      const behind = v.speed >= 0 ? v.ry + Math.PI : v.ry;
      this.camYaw = angleLerp(this.camYaw, behind, Math.min(1, dt * 2));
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
      const rx = fz, rz = -fx; // вправо от машины
      // Руль BMW F90 расположен со стороны локальной +X — камера тоже должна быть справа.
      const o=v.spec.driverCamera||{x:v.spec?.kind==='bike'?0:0.32,y:v.spec?.kind==='bike'?v.spec.h*1.35:v.spec.h*0.82,z:0.18};
      cam.position.set(v.x+rx*o.x+fx*o.z,v.y+o.y,v.z+rz*o.x+fz*o.z);
      const look = v.ry + (this.camYaw - (v.ry + Math.PI));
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
    cam.lookAt(p.x + dx, p.y + dy, p.z + dz);
    // при ходьбе тело разворачивается туда, куда смотрим
    if (this.speed < 0.1 && !this.vehicle) this.ry = angleLerp(this.ry, Math.atan2(dx, dz), Math.min(1, dt * 3));
  }

  updateCamera(dt) {
    const inCar = !!this.vehicle;
    if (this.fp) { this.updateFirstPerson(dt, inCar); return; }
    if (this.fpHidden) { this.fpHidden = false; this.setHeadVisible(true); G.camera.near = 0.25; G.camera.updateProjectionMatrix(); }
    const dist = inCar ? Math.max(this.camDist, 4) + this.vehicle.spec.len * 0.9 : this.camDist;
    const tx = this.x, tz = this.z;
    this.landT = Math.max(0, (this.landT || 0) - dt);
    const dip = this.landT > 0 ? Math.sin((this.landT / 0.25) * Math.PI) * 0.12 : 0;
    const ty = (inCar ? this.vehicle.y + this.vehicle.spec.h + 0.4 : this.y + 1.6 + this.jumpY - dip);
    // ощущение скорости: камера чуть расширяет угол обзора при беге и быстрой езде
    const fast = inCar ? clamp((Math.abs(this.vehicle.speed) - 15) / 25, 0, 1) : clamp((this.speed - 4) / 2.5, 0, 1);
    const fov = 65 + fast * (inCar ? 10 : 6);
    if (Math.abs(G.camera.fov - fov) > 0.05) { G.camera.fov += (fov - G.camera.fov) * Math.min(1, dt * 4); G.camera.updateProjectionMatrix(); }
    // прицеливание: камера уходит за правое плечо и приближается; отдача трясёт камеру
    const aiming = !inCar && this.anim === 'aim';
    this.aimK = (this.aimK || 0) + ((aiming ? 1 : 0) - (this.aimK || 0)) * Math.min(1, dt * 8);
    this.shake = Math.max(0, (this.shake || 0) - dt * 6);
    const rx = Math.cos(this.camYaw), rz = -Math.sin(this.camYaw);
    const sh = this.shake * 0.06;
    const off = this.aimK * 0.75;
    const tx2 = tx + rx * off + (Math.random() - 0.5) * sh, tz2 = tz + rz * off + (Math.random() - 0.5) * sh;
    const ty2 = ty + this.aimK * 0.05 + (Math.random() - 0.5) * sh;
    const dist2 = dist * (1 - this.aimK * 0.38);
    this.camTarget.set(tx2, ty2, tz2);
    const cx = tx2 + Math.sin(this.camYaw) * Math.cos(this.camPitch) * dist2;
    const cz = tz2 + Math.cos(this.camYaw) * Math.cos(this.camPitch) * dist2;
    let cy = ty2 + Math.sin(this.camPitch) * dist2;
    // простая проверка: камера не должна заходить в здания
    let k = 1;
    for (let s = 0.2; s <= 1; s += 0.2) {
      const px = tx2 + (cx - tx2) * s, pz = tz2 + (cz - tz2) * s;
      const r = (G.interior ? G.interiors : G.world).collide(px, pz, 0.3);
      if (r.hit && (r.x !== px || r.z !== pz)) { k = Math.max(0.15, s - 0.2); break; }
    }
    const fx = tx2 + (cx - tx2) * k, fz = tz2 + (cz - tz2) * k;
    cy = Math.max(ty2 + (cy - ty2) * k, G.interior ? this.y + 0.4 : 0.5);
    if (G.interior) cy = Math.min(cy, G.interiors.ceilY - 0.3);
    const want = new THREE.Vector3(fx, cy, fz);
    if (!this.camInit) { this.camPos.copy(want); this.camInit = true; }
    this.camPos.lerp(want, Math.min(1, dt * 12));
    G.camera.position.copy(this.camPos);
    G.camera.lookAt(this.camTarget);
  }
}
