// Персонажи (игрок, NPC, боты, сетевые игроки) и транспорт с аркадной физикой.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp, angleLerp } from './state.js';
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
      if (v.driver === this) {
        this.group.visible = true;
        if (v.spec?.kind === 'bike') {
          const lean = v.m.body ? v.m.body.rotation.z : 0;
          this.group.position.set(v.x - Math.sin(v.ry) * 0.12, v.y + 0.32, v.z - Math.cos(v.ry) * 0.12);
          this.group.rotation.set(0, v.ry, 0); this.group.rotation.z = lean;
        } else {
          const seat = v.spec.driverSeat || { x: 0.32, y: -0.04, z: -0.18 };
          const c=Math.cos(v.ry),s=Math.sin(v.ry);
          this.group.position.set(v.x+c*seat.x+s*seat.z,v.y+seat.y,v.z-s*seat.x+c*seat.z);
          this.group.rotation.set(0,v.ry,0);
        }
        animateHuman(this.h, dt, this.t, 0, 'ride', { bike: v.spec.kind === 'bike', pedals: v.spec.pedals });
        return;
      }
      this.group.visible=false; return;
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
    this.spec = this.m.spec || CAR_MODELS[model];
    this.group = this.m.group;
    this.braking = false;
    this.x = x; this.z = z; this.ry = ry; this.y = 0;
    this.speed = 0;
    this.steer = 0;
    this.wheelRot = 0;
    this.driver = null;
    this.engine = false;
    this.locked = !!opts.locked;
    this.fuel = opts.fuel ?? this.spec.tank;
    this.hp = 1000;
    this.kind = opts.kind || 'traffic'; // traffic | owned | job | rent | parked
    this.owner = opts.owner || null;
    this.id = allocId();
    this.ai = null;
    this.lights = false;
    this.emergency = false;
    this.hasSiren = !!this.m.sirenMats?.length;
    this.doorAmount = 0; this.doorTarget = 0;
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
    const steerAbs=Math.abs(steerIn);
    const steerFiltered=steerAbs<0.10?0:Math.sign(steerIn)*((steerAbs-0.10)/0.90);
    this.steer = angleLerp(this.steer, steerFiltered * 0.48, 1-Math.exp(-dt*9));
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
        const impact = Math.abs(this.speed);
        if (impact > 8) this.damage(impact * 4, fx, fz);
        this.speed *= 0.5;
        o.speed *= 0.5;
        hit = true;
      }
    }
    if (hit && Math.abs(this.speed) > 3) {
      if (Math.abs(this.speed) > 10) this.damage(Math.abs(this.speed) * 3, fx, fz);
      this.speed *= -0.25;
    }
    this.x = nx; this.z = nz;
    // Визуальная скорость вращения снижена, чтобы колёса не мерцали и не дёргались на высокой скорости.
    // Ограничиваем dt после просадки FPS и держим угол в пределах одного оборота.
    this.rollWheels(dt);
    this.sync();
    return hit;
  }

  damage(v, worldDx = 0, worldDz = 0) {
    this.hp = Math.max(50, this.hp - v);
    if (this.m.damageMeshes?.length) {
      const c=Math.cos(this.ry), s=Math.sin(this.ry);
      const localX=c*worldDx-s*worldDz, localZ=s*worldDx+c*worldDz;
      const useZ=Math.abs(localZ)>=Math.abs(localX), sign=Math.sign(useZ?localZ:localX)||1;
      const total=Math.min(0.30, (this.damageTotal=(this.damageTotal||0)+v)*0.00042);
      for(const mesh of this.m.damageMeshes){
        const pos=mesh.geometry.attributes.position, orig=mesh.userData.vxOriginalPositions;
        const box=mesh.geometry.boundingBox;
        if(!orig||!box)continue;
        const min=useZ?box.min.z:box.min.x, max=useZ?box.max.z:box.max.x;
        const span=Math.max(0.01,max-min);
        for(let i=0;i<pos.count;i++){
          const k=i*3, edge=sign>0?max-orig[k+(useZ?2:0)]:orig[k+(useZ?2:0)]-min;
          if(edge<0.02||edge>Math.min(0.95,span*0.34))continue;
          const y=orig[k+1];
          if(y<box.min.y+0.22||y>box.max.y-0.06)continue;
          const falloff=1-edge/Math.min(0.95,span*0.34);
          const dent=total*falloff;
          if(useZ)pos.setZ(i,orig[k+2]-sign*dent);
          else pos.setX(i,orig[k]-sign*dent);
          pos.setY(i,orig[k+1]-dent*0.28);
        }
        pos.needsUpdate=true;
        mesh.geometry.computeVertexNormals();
        mesh.geometry.computeBoundingSphere();
      }
    }
    if (this.driver === G.player && this.onDamage) this.onDamage(v);
  }

  rollWheels(dt) {
    this.wheelRot = (this.wheelRot + this.speed * Math.min(dt, 1 / 30) / (this.spec.wheelRadius ?? 0.72)) % (Math.PI * 2);
  }

  setDoor(open) { this.doorTarget = open ? 1 : 0; }
  updateDoor(dt) {
    if (!this.m.doorPivot) return;
    this.doorAmount += (this.doorTarget-this.doorAmount)*Math.min(1,dt*10);
    this.m.doorPivot.rotation.y = -0.92*this.doorAmount;
  }

  sync() {
    this.y = G.world.groundY(this.x, this.z);
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.ry;
    for (const w of this.m.wheels) w.rotation.x = -this.wheelRot;
    const flash = Math.sin(performance.now() * 0.014) > 0;
    for (const m of this.m.sirenMats || []) {
      const red = /Red/i.test(m.name || '');
      const blue = /Blue/i.test(m.name || '');
      const active = this.emergency && (red ? flash : blue ? !flash : flash);
      if (m.emissive) m.emissiveIntensity = active ? 8 : 0;
    }
    for (const f of this.m.front) f.rotation.y = -this.steer;
    if (this.spec.kind === 'bike') this.m.body.rotation.z = this.steer * clamp(this.speed / 15, -1, 1) * 0.4;
  }

  // точка выхода водителя (слева)
  exitPoint() {
    const lx = Math.cos(this.ry), lz = -Math.sin(this.ry);
    const d = this.spec.wid / 2 + 0.8;
    return [this.x + lx * d, this.z + lz * d];
  }

  dispose() {
    G.scene.remove(this.group);
    const i = G.vehicles.indexOf(this);
    if (i >= 0) G.vehicles.splice(i, 1);
  }
}

// Объёмный маркер POI: световой столб, вращающееся кольцо, стрелка и подпись.
const markerGeo = new THREE.CylinderGeometry(1.2, 1.2, 1.2, 32, 1, true);
const markerRingGeo = new THREE.TorusGeometry(1.08, 0.075, 8, 32);
const markerLabelCache = new Map();
function markerLabelTexture(label, icon, color) {
  const key = label + '|' + icon + '|' + color;
  if (markerLabelCache.has(key)) return markerLabelCache.get(key);
  const c = document.createElement('canvas'); c.width = 512; c.height = 112;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(9,13,20,0.92)';
  g.beginPath(); g.roundRect(5, 5, 502, 102, 24); g.fill();
  g.strokeStyle = color; g.lineWidth = 7; g.stroke();
  g.textBaseline = 'middle'; g.textAlign = 'left';
  if (icon) { g.font = 'bold 54px Arial'; g.fillStyle = color; g.fillText(icon, 28, 58); }
  g.font = 'bold 35px Arial'; g.fillStyle = '#fff';
  g.fillText(label || 'ВЗАИМОДЕЙСТВИЕ', icon ? 104 : 28, 58, icon ? 380 : 450);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  markerLabelCache.set(key, t); return t;
}
export function makeMarker(color = '#ffcc00', size = 1, label = '', icon = '') {
  const m = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
  m.scale.set(size, 1, size); m.renderOrder = 5;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.48, 2.15, 16, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.y = 0.65; m.add(beam);
  const ring = new THREE.Mesh(markerRingGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, depthWrite: false }));
  ring.rotation.x = Math.PI / 2; ring.position.y = -0.48; m.add(ring);
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.72, 6), new THREE.MeshBasicMaterial({ color }));
  arrow.rotation.x = Math.PI; arrow.position.y = 2.25; m.add(arrow);
  let labelSprite = null;
  if (label) {
    const tex = markerLabelTexture(label, icon, color);
    labelSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true, depthWrite: false }));
    labelSprite.scale.set(5.2, 1.14, 1); labelSprite.position.y = 3.35; labelSprite.renderOrder = 7; m.add(labelSprite);
  }
  m.userData.arrow = arrow; m.userData.ring = ring; m.userData.beam = beam; m.userData.label = labelSprite;
  m.userData.setColor = (c) => {
    m.material.color.set(c); arrow.material.color.set(c); ring.material.color.set(c); beam.material.color.set(c);
    if (labelSprite) { labelSprite.material.map = markerLabelTexture(label, icon, c); labelSprite.material.needsUpdate = true; }
  };
  G.scene.add(m); return m;
}
