// Посадка в транспорт и выход по анимациям GTA San Andreas: дойти до двери, открыть, сесть, закрыть.
// Весь путь считается в координатах машины, поэтому персонаж не отстаёт от неё на склоне и при толчке.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp, angleLerp } from './state.js';
import { animateHuman } from './models.js';
import { gtaReady, clipLen, hasClip, rootAt, hipHeight } from './gtaanim.js';
import { ensureDoors, setDoor, seatOf } from './cardoors.js';
import { sfx } from './audio.js';

const _v = new THREE.Vector3(), _h = new THREE.Vector3(), _e = new THREE.Vector3(), _q = new THREE.Quaternion();
const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
export const canAnimate = (ped, v) => gtaReady() && !!v?.m && hipHeight(ped.h) > 0;

// место персонажа: таз в координатах машины; s: +1 водительская (левая) сторона, −1 правая
function place(ped, v, hip, tilt, turn = 0) {
  const body = tilt ? v.m.body : v.group;
  v.group.updateWorldMatrix(true, false); body.updateWorldMatrix(false, false);
  _v.copy(hip); body.localToWorld(_v);
  ped.group.position.copy(_v);
  body.getWorldQuaternion(_q);
  ped.group.quaternion.copy(_q);
  if (turn) ped.group.rotateY(turn);
  ped.group.visible = true;
}
const local = (v, x, z) => { const dx = x - v.x, dz = z - v.z, s = Math.sin(v.ry), c = Math.cos(v.ry); return [dx * c - dz * s, dx * s + dz * c]; };
const world = (v, x, z) => { const s = Math.sin(v.ry), c = Math.cos(v.ry); return [v.x + x * c + z * s, v.z - x * s + z * c]; };

// Посадка на двухколёсных и квадроцикле — своя у каждого типа, как в оригинале
const RIDE = { bmx: 'bmx', mtbike: 'bmx', bike: 'bmx', quad: 'quad', freeway: 'bikeh', sanchez: 'biked', wayfarer: 'wf', moto: 'bikes', pcj600: 'bikes', nrg500: 'bikes', fcr900: 'bikes', bf400: 'bikes', copbike: 'bikes' };
export function ridePose(v) {
  const r = RIDE[v.model] || 'bikev';
  if (r === 'bmx' && hasClip('bmx_ride')) return v.speed > 1.2 ? (v.speed > v.spec.maxSpeed * 0.75 ? 'bmx_sprint' : 'bmx_pedal') : 'bmx_ride';
  return hasClip(r + '_ride') ? r + '_ride' : 'bikes_ride';
}

// посадка и спуск: у каждого типа свои клипы
function mountClip(v, off) {
  const r = RIDE[v.model] || 'bikev', c = r === 'quad' ? (off ? 'quad_getoff_lhs' : 'quad_geton_lhs') : r + (off ? '_getofflhs' : '_jumponl');
  return hasClip(c) ? c : off ? 'bikes_getofflhs' : 'bikes_jumponl';
}

// Сидит в машине: руль, взгляд назад при заднем ходе
export function seated(ped, v, dt, seat = 0) {
  const S = seatOf(v, seat), bike = v.spec.kind === 'bike', h = ped.h;
  h.clip = null; h.clipT = undefined;
  const st = v.steer || 0;
  h.pose = bike ? ridePose(v, ped) : seat ? 'car_sitp' : v.speed < -1.5 ? 'car_lb' : st > 0.12 ? 'drive_r' : st < -0.12 ? 'drive_l' : 'car_sit';
  rootAt(h.pose, 0, _e);
  place(ped, v, _h.set(S.x, S.y - hipHeight(h), S.z), true);
  animateHuman(h, dt, ped.t, 0, bike ? 'ride' : 'drive');
}

class Act {
  constructor(ped, v, seat, steps, opt = {}) {
    this.ped = ped; this.v = v; this.seat = seat; this.opt = opt;
    this.S = seatOf(v, seat);
    this.s = this.S.x >= 0 ? 1 : -1;
    this.bike = v.spec.kind === 'bike';
    this.side = this.s > 0 ? '_lhs' : '_rhs';
    this.door = !this.bike && seat < 2;
    if (this.door) ensureDoors(v);
    this.steps = steps; this.i = -1; this.t = 0; this.rate = opt.rate || 1.12;
    this.H = hipHeight(ped.h); this.k = this.H / 0.9994;
    // где стоять у двери: место на сиденье минус путь таза в анимации посадки
    const e = rootAt(this.bike ? mountClip(v) : 'car_getin' + this.side, 1).multiplyScalar(this.k);
    this.end = e.clone();
    this.stand = [this.S.x - e.x, this.S.z - e.z];
    if (this.bike) this.s = this.stand[0] >= 0 ? 1 : -1; // подходить с той стороны, с которой садятся
    ped.act = this;
    this.next();
  }
  get step() { return this.steps[this.i]; }
  next() {
    this.i++; this.t = 0;
    const st = this.step, h = this.ped.h;
    h.clipFade = 0.13;
    if (!st) return this.finish(true);
    if (st === 'open') this.from = this.pose();
    if (st === 'open' && this.door) sfx.door('open');
    if (st === 'pull') this.opt.onPull?.(this);
    if (st === 'getout') { if (this.door) sfx.door('open'); }
    return true;
  }
  pose() { const [x, z] = local(this.v, this.ped.x, this.ped.z); return [x, z, this.ped.ry - this.v.ry, this.ped.y - this.v.y]; }
  // → true, пока действие идёт
  update(dt) {
    const { ped, v, step: st, bike } = this, h = ped.h;
    if (v.disposed || ped.disposed) return this.finish(false);
    ped.t += dt;
    if (st === 'walk') return this.walk(dt);
    this.t += dt * this.rate;
    const jump = this.end, S = this.S;
    let clip, len, hip, turn = 0, tilt = false, door = null;
    const ground = 0;
    if (st === 'open' || st === 'pull') {
      clip = st === 'pull' ? 'car_pullout' + this.side : bike ? 'idle_stance' : 'car_open' + this.side;
      len = bike ? 0.12 : clipLen(clip);
      const k = st === 'open' ? ease(this.t / 0.16) : 1, f = this.from;
      const a = Math.atan2(Math.sin(f[2]), Math.cos(f[2])) * (1 - k);
      hip = _h.set(f[0] + (this.stand[0] - f[0]) * k, ground + (f[3] || 0) * (1 - k), f[1] + (this.stand[1] - f[1]) * k); turn = a;
      if (st === 'open') door = ease((this.t / len - 0.38) / 0.42);
    } else if (st === 'getin') {
      clip = bike ? mountClip(v) : 'car_getin' + this.side; len = clipLen(clip);
      const k = ease(this.t / len);
      // высота сиденья у машин игры своя: разница с анимацией набирается по ходу посадки
      hip = _h.set(this.stand[0], (S.y - this.H - jump.y) * k, this.stand[1]); tilt = k > 0.5;
      door = 1;
    } else if (st === 'shut') {
      clip = 'car_closedoor' + this.side; len = clipLen(clip);
      const a = rootAt(clip, 0).multiplyScalar(this.k);
      hip = _h.set(S.x - a.x, S.y - this.H - a.y, S.z - a.z); tilt = true;
      door = 1 - ease((this.t / len - 0.2) / 0.6);
    } else if (st === 'getout') {
      clip = bike ? mountClip(v, true) : 'car_getout' + this.side; len = clipLen(clip);
      const a = rootAt(clip, 0).multiplyScalar(this.k), k = ease(this.t / len);
      hip = _h.set(S.x - a.x, (S.y - this.H - a.y) * (1 - k), S.z - a.z); tilt = k < 0.5;
      this.stand = [S.x - a.x, S.z - a.z];
      door = this.door && !this.shutT ? ease(this.t / len / 0.32) : null;
    } else if (st === 'close') {
      clip = 'car_close' + this.side; len = clipLen(clip);
      hip = _h.set(this.stand[0], ground, this.stand[1]);
      door = 1 - ease((this.t / len - 0.3) / 0.35);
      if (this.opt.skipClose?.()) return this.finish(true);
    }
    const k = clamp(this.t / len, 0, 1);
    if (door != null && this.door && !(st === 'open' && v.doors?.[this.s]?.userData.open > door)) setDoor(v, this.s, door);
    if (st === 'shut' && !this.shutDone && k > 0.7) { this.shutDone = true; sfx.door('close'); }
    if (st === 'close' && !this.shutDone && k > 0.6) { this.shutDone = true; sfx.door('close'); }
    h.clip = clip; h.clipT = k * clipLen(clip);
    place(ped, v, hip, tilt, turn);
    // координаты персонажа едут за тазом: на них смотрят камера и сеть
    const r = rootAt(clip, k).multiplyScalar(this.k);
    [ped.x, ped.z] = world(v, hip.x + r.x, hip.z + r.z);
    ped.y = v.y; ped.ry = v.ry + turn; ped._sx = ped.x; ped._sz = ped.z; ped.fall = 0; ped.speed = 0;
    animateHuman(h, dt, ped.t, 0, 'walk');
    if (k >= 1) return this.next();
    return true;
  }
  // подойти к двери, обходя машину
  walk(dt) {
    const { ped, v } = this, [x, z] = local(v, ped.x, ped.z), [sx, sz] = this.stand;
    const W = v.spec.wid / 2 + 0.55, L = v.spec.len / 2 + 0.5;
    this.wt = (this.wt || 0) + dt;
    let tx = sx, tz = sz;
    const across = x * this.s, end = (z >= 0 ? 1 : -1) * (L + 0.1);
    if (Math.abs(z) < L - 0.1) { if (across < 0.2) { tx = -this.s * W; tz = end; } } // с другой стороны: сначала к углу
    else if (across < W - 0.15) { tx = this.s * (W + 0.1); tz = end; } // перед капотом или за багажником
    const d = Math.hypot(tx - x, tz - z), left = Math.hypot(sx - x, sz - z);
    if (left < 0.22 || this.wt > 6) {
      if (this.wt > 6 && left > 2.5) return this.finish(false);
      ped.speed = 0;
      return this.next();
    }
    const sp = Math.min(left > 3 ? 5.4 : 2.6, Math.max(1.2, left * 3)), [wx, wz] = world(v, tx, tz), dx = wx - ped.x, dz = wz - ped.z, l = Math.hypot(dx, dz) || 1;
    ped.x += (dx / l) * Math.min(d, sp * dt); ped.z += (dz / l) * Math.min(d, sp * dt);
    ped.ry = angleLerp(ped.ry, Math.atan2(dx, dz), 1 - Math.exp(-dt * 12));
    ped.speed = sp;
    ped.h.clip = null; ped.h.clipT = undefined;
    ped.walkSync(dt);
    return true;
  }
  finish(ok) {
    const { ped, v } = this;
    ped.act = null; ped.h.clip = null; ped.h.clipT = undefined;
    ped.group.rotation.set(0, ped.ry, 0);
    this.ok = ok;
    if (!ok && this.door && !v.disposed) setDoor(v, this.s, 0);
    this.opt.done?.(ok);
    return false;
  }
}

export function enterCar(ped, v, seat = 0, opt = {}) {
  const bike = v.spec.kind === 'bike';
  return new Act(ped, v, seat, ['walk', 'open', ...(opt.onPull && !bike ? ['pull'] : []), 'getin', ...(bike || seat > 1 ? [] : ['shut'])], opt);
}
export function leaveCar(ped, v, seat = 0, opt = {}) {
  return new Act(ped, v, seat, ['getout', ...(v.spec.kind === 'bike' || seat > 1 ? [] : ['close'])], opt);
}
export function cancelAct(ped) { ped.act?.finish(false); }

// Водителя вытаскивают из-за руля: он летит на землю рядом с дверью
export function dragOut(ped, v) {
  const S = seatOf(v, 0), clip = 'car_jackedlhs', H = hipHeight(ped.h), k = H / 0.9994, a = rootAt(clip, 0).multiplyScalar(k), len = clipLen(clip);
  ped.act = {
    t: 0,
    update(dt) {
      this.t += dt * 1.12; ped.t += dt;
      const p = clamp(this.t / len, 0, 1), y = (S.y - H - a.y) * (1 - ease(p / 0.45));
      ped.h.clip = clip; ped.h.clipT = p * len; ped.h.clipFade = 0;
      place(ped, v, _h.set(S.x - a.x, y, S.z - a.z), false);
      const r = rootAt(clip, p).multiplyScalar(k);
      [ped.x, ped.z] = world(v, S.x - a.x + r.x, S.z - a.z + r.z);
      ped.y = v.y; ped._sx = ped.x; ped._sz = ped.z; ped.speed = 0;
      animateHuman(ped.h, dt, ped.t, 0, 'walk');
      if (p < 1 && !v.disposed) return true;
      this.finish(true);
      return false;
    },
    finish() { ped.act = null; ped.h.clip = null; ped.h.clipT = undefined; ped.ry = v.ry + Math.PI; ped.group.rotation.set(0, ped.ry, 0); },
  };
}

// Удалённый игрок садится: показываем то же движение у ближайшей машины
export function remoteEntry(ped, out) {
  let best = null, bd = 5;
  for (const v of G.vehicles) { const d = Math.hypot(v.x - ped.x, v.z - ped.z); if (d < bd && Math.abs(v.y - ped.y) < 3) { bd = d; best = v; } }
  if (!best || !canAnimate(ped, best)) return false;
  const seat = local(best, ped.x, ped.z)[0] < 0 && best.spec.seats > 1 ? 1 : 0;
  (out ? leaveCar : enterCar)(ped, best, seat);
  return true;
}
